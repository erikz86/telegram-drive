#!/usr/bin/env node
// Railway service for telegram-drive: health + one-time Telegram login page.
//
// Security model for the login page (public URL, so it must defend itself):
// - Login is gated by TGDRIVE_PASSPHRASE (set by the owner in Railway
//   Variables). Only someone who knows that passphrase can start a login.
// - Phone number, login code, and 2FA password are posted over HTTPS to this
//   service only. They are never logged, never stored, and held in memory
//   only for the few minutes the flow is open.
// - The resulting Telegram session string is sealed with the passphrase
//   (scrypt + AES-256-GCM, see crypto.js) before it touches the /data volume.
// - Once a sealed session exists, login closes. Re-login requires deleting
//   the sealed session file from the volume first (owner action in Railway).
// - One login flow at a time, 10-minute expiry, per-IP rate limit.
import { createServer } from 'node:http';
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { saveSession, loadSession, connectTelegram } from './telegram.js';
import { Drive } from './drive.js';
import { drivePage } from './drive-ui.js';
import { backupPage } from './backup-ui.js';
import { sha256, encryptChunk, decryptChunk, newFileKey, sealSecret, openSecret } from './crypto.js';

const port = Number(process.env.PORT || 8080);
const dataDir = process.env.TGDRIVE_DATA_DIR || '/data';
const sessionPath = `${dataDir}/session.sealed.json`;
try { mkdirSync(dataDir, { recursive: true, mode: 0o700 }); } catch {}

const configured = () => ({
  apiId: Boolean(process.env.TG_API_ID),
  apiHash: Boolean(process.env.TG_API_HASH),
  passphrase: Boolean(process.env.TGDRIVE_PASSPHRASE),
  backupToken: (process.env.TGDRIVE_BACKUP_TOKEN || '').length >= 32,
  sessionSealed: existsSync(sessionPath),
});
const readyToLogin = () => {
  const c = configured();
  return c.apiId && c.apiHash && c.passphrase && !c.sessionSealed;
};

// --- login flow state (memory only, never persisted, never logged) ---
let flow = null; // { tokenHash, client, phone, phoneCodeHash, stage, expiresAt }
const FLOW_TTL_MS = 10 * 60 * 1000;
const attempts = new Map(); // ip -> [timestamps]
let globalAttempts = []; // anti header-IP-spoof: batas global selain per-IP
function pruneBucket(map, now) {
  if (map.size <= 10000) return;
  for (const [k, v] of map) {
    const live = v.filter((t) => now - t < 10 * 60 * 1000);
    if (live.length) map.set(k, live); else map.delete(k);
  }
  if (map.size > 10000) map.clear();
}
function rateLimited(ip) {
  const now = Date.now();
  pruneBucket(attempts, now);
  globalAttempts = globalAttempts.filter((t) => now - t < 10 * 60 * 1000);
  globalAttempts.push(now);
  const list = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  attempts.set(ip, list);
  return list.length > 20 || globalAttempts.length > 120;
}
function clientIp(req) {
  // X-Forwarded-For bisa dipalsukan pada akses langsung; karena itu
  // rate-limit selalu dipasangkan batas global di atas/bawah.
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || '?';
}

function passphraseOk(given) {
  const expected = process.env.TGDRIVE_PASSPHRASE || '';
  if (!expected || typeof given !== 'string') return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

async function closeFlow() {
  if (flow?.client) { try { await flow.client.disconnect(); } catch {} }
  flow = null;
}
function flowExpired() { return flow && Date.now() > flow.expiresAt; }

function cookieToken(req) {
  const m = /(?:^|;\s*)tgdrive_login=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}
function flowAuthorized(req) {
  if (!flow || flowExpired()) return false;
  const token = cookieToken(req);
  if (!token) return false;
  const given = createHash('sha256').update(token).digest();
  return timingSafeEqual(given, flow.tokenHash);
}

const SAFE_ERRORS = {
  PHONE_NUMBER_INVALID: 'Nomor tidak valid. Pakai format internasional, contoh +62812xxxxxxx.',
  PHONE_NUMBER_BANNED: 'Nomor ini diblokir Telegram.',
  PHONE_CODE_INVALID: 'Kode salah. Cek lagi kode dari Telegram.',
  PHONE_CODE_EXPIRED: 'Kode kedaluwarsa. Ulangi dari langkah 1.',
  PHONE_CODE_EMPTY: 'Kode kosong.',
  PASSWORD_HASH_INVALID: 'Password 2FA salah.',
  API_ID_INVALID: 'TG_API_ID / TG_API_HASH di environment server tidak valid.',
  AUTH_RESTART: 'Telegram minta ulangi. Coba lagi dari langkah 1.',
};
function safeError(err) {
  const msg = String(err?.errorMessage || err?.message || '');
  if (SAFE_ERRORS[msg]) return SAFE_ERRORS[msg];
  const flood = /FLOOD_WAIT_(\d+)/.exec(msg);
  if (flood) return `Telegram membatasi percobaan. Tunggu ${flood[1]} detik lalu coba lagi.`;
  return 'Login gagal. Coba lagi, atau ulangi dari langkah 1.';
}

async function newClient() {
  const gram = await import('telegram');
  const { StringSession } = await import('telegram/sessions/index.js');
  const client = new gram.TelegramClient(
    new StringSession(''),
    Number(process.env.TG_API_ID),
    process.env.TG_API_HASH,
    { connectionRetries: 3, receiveUpdates: false },
  );
  client.setLogLevel?.('error');
  await client.connect();
  return { gram, client };
}

async function finishLogin(client) {
  const me = await client.getMe();
  if (!me?.id) throw new Error('AUTH_FAILED');
  const sessionString = client.session.save();
  if (!sessionString) throw new Error('AUTH_FAILED');
  saveSession(sessionPath, sessionString, process.env.TGDRIVE_PASSPHRASE);
}

// Security headers on EVERY response (HTML, JSON, download, errors) —
// audit 22 Dec 2026: scanner grade B 74/100, HSTS + Permissions-Policy
// missing and JSON/HEAD responses carried no headers at all.
const SECURITY_HEADERS = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), interest-cohort=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'x-permitted-cross-domain-policies': 'none',
};
const HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  ...SECURITY_HEADERS,
  // Inline script/style only (single-file UI, no external assets);
  // uploads/downloads/fetch stay same-origin, image preview via blob:.
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'",
};

function page(body, title = 'telegram-drive', wide = false) {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;padding:20px;background:#0f172a;color:#e2e8f0}
main{max-width:${wide ? '1080px' : '440px'};margin:0 auto}h1{font-size:22px}
.card{background:#1e293b;border-radius:14px;padding:18px;margin:14px 0}
label{display:block;margin:12px 0 4px;font-size:14px;color:#94a3b8}
input{width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:1px solid #334155;background:#0f172a;color:#e2e8f0;font-size:16px}
button{width:100%;margin-top:16px;padding:13px;border:0;border-radius:10px;background:#229ed9;color:#fff;font-size:16px;font-weight:600}
button:disabled{opacity:.5}.msg{min-height:22px;margin-top:12px;font-size:15px}
.ok{color:#4ade80}.err{color:#f87171}.small{font-size:13px;color:#94a3b8;line-height:1.5}
.step{display:none}.step.on{display:block}
a.btn{display:block;text-align:center;margin-top:16px;padding:13px;border-radius:10px;background:#229ed9;color:#fff;font-size:16px;font-weight:600;text-decoration:none}
progress{width:100%;height:14px;margin-top:12px;display:none}
.file{border-top:1px solid #334155;padding:12px 0}.file:first-child{border-top:0}
.file b{word-break:break-all}.file .row{display:flex;gap:8px;margin-top:8px}
.file button{margin-top:0;padding:10px;font-size:14px}
button.danger{background:#b91c1c}button.secondary{background:#334155}
</style></head><body><main>${body}</main></body></html>`;
}

function loginPage() {
  const c = configured();
  if (c.sessionSealed) {
    return page(`<h1>telegram-drive</h1><div class="card">
<p class="ok"><b>Sudah login.</b> Sesi Telegram tersegel aman di volume.</p>
<p class="small">Halaman login ditutup. Upload, daftar, unduh, dan hapus file dari halaman drive.</p>
<a class="btn" href="/drive">Buka telegram-drive</a></div>`);
  }
  if (!c.apiId || !c.apiHash || !c.passphrase) {
    return page(`<h1>telegram-drive</h1><div class="card">
<p class="err">Environment server belum lengkap.</p>
<p class="small">TG_API_ID: ${c.apiId ? 'terisi' : 'BELUM'} · TG_API_HASH: ${c.apiHash ? 'terisi' : 'BELUM'} · TGDRIVE_PASSPHRASE: ${c.passphrase ? 'terisi' : 'BELUM'}</p></div>`);
  }
  return page(`<h1>Login Telegram cadangan</h1>
<p class="small">Kode login dan password hanya masuk ke halaman ini (HTTPS), tidak lewat chat.
Pakai akun <b>cadangan</b>, jangan akun utama.</p>
<div class="card">
<section id="s1" class="step on">
<label>1 · Passphrase telegram-drive (yang operator isi di environment server)</label>
<input id="pass" type="password" autocomplete="current-password">
<label>Nomor HP akun cadangan (format internasional)</label>
<input id="phone" type="tel" inputmode="tel" placeholder="+62812xxxxxxx" autocomplete="tel">
<button id="b1">Kirim kode ke Telegram</button>
</section>
<section id="s2" class="step">
<label>2 · Kode login dari Telegram (aplikasi/SMS)</label>
<input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="12345">
<button id="b2">Masuk</button>
</section>
<section id="s3" class="step">
<label>3 · Password 2FA Telegram (verifikasi dua langkah)</label>
<input id="pw" type="password" autocomplete="current-password">
<button id="b3">Verifikasi</button>
</section>
<section id="s4" class="step">
<p class="ok"><b>Berhasil login.</b> Sesi tersegel di volume server.</p>
<p class="small">Tutup halaman ini. Sesi sudah tersegel; buka halaman drive untuk mulai.</p>
</section>
<p id="msg" class="msg"></p>
</div>
<script>
const $=id=>document.getElementById(id);
const show=n=>{[1,2,3,4].forEach(i=>$('s'+i).classList.toggle('on',i===n))};
const say=(t,ok)=>{const m=$('msg');m.textContent=t;m.className='msg '+(ok?'ok':'err')};
async function post(path,body,btn){
  btn.disabled=true;say('Memproses…',true);
  try{
    const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok||!d.ok)throw new Error(d.error||'Gagal, coba lagi.');
    return d;
  }finally{btn.disabled=false}
}
$('b1').onclick=async()=>{try{
  const d=await post('/login/start',{passphrase:$('pass').value,phone:$('phone').value.trim()},$('b1'));
  $('pass').value='';show(2);say(d.viaApp?'Kode dikirim ke aplikasi Telegram Anda.':'Kode dikirim via SMS.',true);
}catch(e){say(e.message,false)}};
$('b2').onclick=async()=>{try{
  const d=await post('/login/code',{code:$('code').value.trim()},$('b2'));
  $('code').value='';
  if(d.stage==='password'){show(3);say('Akun memakai 2FA. Masukkan password Telegram.',true)}
  else{show(4);say('',true)}
}catch(e){say(e.message,false)}};
$('b3').onclick=async()=>{try{
  await post('/login/password',{password:$('pw').value},$('b3'));
  $('pw').value='';show(4);say('',true);
}catch(e){say(e.message,false)}};
</script>`);
}

// --- one-time live test (owner-approved 21 Dec 2026) ---
// POST /test/run-once, gated by TGDRIVE_PASSPHRASE in the JSON body OR by a
// one-time TGDRIVE_TEST_TOKEN header (set by the operator, removed after).
// Uploads a small non-sensitive file to a private channel of the spare
// account, downloads it back, compares SHA-256, deletes the test messages.
// Locks permanently after one successful run (marker on the /data volume).
const testMarkerPath = `${dataDir}/test-run-once.json`;
const channelPath = `${dataDir}/channel.json`;
let testRunning = false;

function testTokenOk(req) {
  const expected = process.env.TGDRIVE_TEST_TOKEN || '';
  const given = req.headers['x-test-token'] || '';
  if (!expected || typeof given !== 'string' || !given) return false;
  return timingSafeEqual(createHash('sha256').update(given).digest(), createHash('sha256').update(expected).digest());
}

// Shared Telegram connection: sealed session + private channel backend.
async function connectDrive() {
  const passphrase = process.env.TGDRIVE_PASSPHRASE;
  const sessionString = loadSession(sessionPath, passphrase);
  const client = await connectTelegram({
    apiId: process.env.TG_API_ID, apiHash: process.env.TG_API_HASH, sessionString,
  });
  client.setLogLevel?.('error');
  const gram = await import('telegram');
  let CustomFile = null;
  try { ({ CustomFile } = await import('telegram/client/uploads.js')); } catch {}
  const me = await client.getMe();
  if (!me?.id) throw new Error('AUTH_FAILED');
  // Private channel: reuse stored one, else create it on the spare account.
  let peer = null;
  if (existsSync(channelPath)) {
    const saved = JSON.parse(readFileSync(channelPath, 'utf8'));
    peer = new gram.Api.InputPeerChannel({
      channelId: BigInt(saved.channelId), accessHash: BigInt(saved.accessHash),
    });
  } else {
    const updates = await client.invoke(new gram.Api.channels.CreateChannel({
      title: 'telegram-drive',
      about: 'Storage pribadi telegram-drive. Channel privat, jangan dibagikan.',
      broadcast: true, megagroup: false,
    }));
    const chat = updates.chats?.[0];
    if (!chat?.id || chat.accessHash === undefined) throw new Error('CHANNEL_CREATE_FAILED');
    writeFileSync(channelPath, JSON.stringify({
      channelId: String(chat.id), accessHash: String(chat.accessHash),
    }), { mode: 0o600 });
    peer = new gram.Api.InputPeerChannel({ channelId: chat.id, accessHash: chat.accessHash });
  }
  const backend = {
    async put(name, data) {
      const file = CustomFile ? new CustomFile(name, data.length, '', data) : data;
      const msg = await client.sendFile(peer, { file, caption: name, forceDocument: true });
      return String(msg.id);
    },
    async get(id) {
      const [msg] = await client.getMessages(peer, { ids: [Number(id)] });
      if (!msg?.media) throw new Error('pesan tidak berisi file');
      return client.downloadMedia(msg, {});
    },
    async del(ids) {
      await client.deleteMessages(peer, ids.map(Number), { revoke: true });
    },
  };
  return { client, gram, peer, backend, passphrase };
}

async function runLiveTest() {
  const { client, backend, passphrase } = await connectDrive();
  try {
    // Small non-sensitive payload, chunked to exercise the real Drive path.
    const payload = Buffer.concat([
      Buffer.from('telegram-drive live test — file uji tidak sensitif\n'.repeat(64)),
      randomBytes(64 * 1024),
    ]);
    const drive = new Drive(backend, { chunkSize: 32 * 1024 });
    const manifest = await drive.upload('live-test.bin', payload, passphrase);
    const back = await drive.download(manifest, passphrase);
    const hashBefore = sha256(payload);
    const hashAfter = sha256(back);
    const match = hashBefore === hashAfter && back.length === payload.length;
    let deleted = false;
    try {
      await backend.del([manifest.id, ...manifest.chunks.map((c) => c.id)]);
      deleted = true;
    } catch {}
    return {
      ok: match, hashMatch: match, bytes: payload.length,
      chunks: manifest.chunks.length, sha256: hashBefore, testMessagesDeleted: deleted,
    };
  } finally {
    try { await client.disconnect(); } catch {}
  }
}

// --- permanent drive (daily use) ---
// Every /drive/* API call must carry the passphrase in the
// x-tgdrive-passphrase header (HTTPS only, never logged, never stored by
// the page). Files are streamed in 8 MiB chunks, each AES-256-GCM
// encrypted with a random per-file key sealed by the passphrase — the
// same format the live test proved. The index of manifests lives on the
// /data volume (mode 600); chunk + manifest messages live in the private
// Telegram channel. One transfer at a time.
const indexPath = `${dataDir}/files.json`;
const DRIVE_CHUNK = 8 * 1024 * 1024;
const DRIVE_MAX = 2 * 1024 * 1024 * 1024;
let driveBusy = false;
// Preview tokens: short-lived HMAC bound to one file+scope, minted only
// after passphrase/backup-token auth, so <img>/<video> can stream inline
// (incl. Range) without exposing the passphrase. Secret is per-boot.
const previewSecret = randomBytes(32);
const PREVIEW_TTL_MS = 10 * 60 * 1000;
function mintPreviewToken(scope, id) {
  const exp = Date.now() + PREVIEW_TTL_MS;
  const sig = createHmac('sha256', previewSecret).update(`${scope}:${id}:${exp}`).digest('base64url');
  return `${exp}.${sig}`;
}
function previewTokenOk(scope, id, token) {
  const m = /^(\d+)\.([A-Za-z0-9_-]+)$/.exec(String(token || ''));
  if (!m || Number(m[1]) < Date.now()) return false;
  const expected = createHmac('sha256', previewSecret).update(`${scope}:${id}:${m[1]}`).digest('base64url');
  const a = createHash('sha256').update(m[2]).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}
// Downloads/previews queue instead of 409: thumbnails fire many at once.
let dlActive = 0; const dlWaiters = [];
async function dlAcquire() {
  if (dlActive < 3) { dlActive++; return; }
  if (dlWaiters.length >= 30) throw new Error('QUEUE_FULL');
  await new Promise((resolve, reject) => {
    const waiter = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => {
      const i = dlWaiters.indexOf(waiter);
      if (i >= 0) dlWaiters.splice(i, 1);
      reject(new Error('QUEUE_TIMEOUT'));
    }, 30000);
    dlWaiters.push(waiter);
  });
  dlActive++;
}
function dlRelease() { dlActive--; const next = dlWaiters.shift(); if (next) next(); }
// In-memory thumbnail cache (plaintext never touches disk).
const thumbCache = new Map(); let thumbCacheBytes = 0;
const authFails = new Map(); // ip -> [timestamps of failed passphrase tries]
let globalAuthFails = []; // batas global anti spoof X-Forwarded-For

function loadState() {
  try {
    const d = JSON.parse(readFileSync(indexPath, 'utf8'));
    return {
      files: Array.isArray(d.files) ? d.files : [],
      folders: Array.isArray(d.folders) ? d.folders.filter((f) => typeof f === 'string') : [],
    };
  } catch { return { files: [], folders: [] }; }
}
function loadIndex() { return loadState().files; }
function saveState(state) {
  const tmp = `${indexPath}.tmp`;
  writeFileSync(tmp, JSON.stringify({ files: state.files, folders: state.folders }, null, 2), { mode: 0o600 });
  renameSync(tmp, indexPath);
}
function saveIndex(files) { saveState({ files, folders: loadState().folders }); }
function sanitizeFolder(raw) {
  const clean = String(raw || '').replace(/[\u0000-\u001f\u007f/\\]/g, '').trim().slice(0, 60);
  return clean;
}
function publicFile(m) {
  return { id: m.id, name: m.name, size: m.size, sha256: m.sha256, chunks: m.chunks.length, createdAt: m.createdAt, folder: m.folder || '', favorite: Boolean(m.favorite), trashedAt: m.trashedAt || null, source: m.source || 'drive' };
}
function sanitizeName(raw) {
  const base = String(raw || 'file').split(/[\\/]/).pop() || 'file';
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 180);
  return clean || 'file';
}
function requireDrive(req, res) {
  const ip = clientIp(req);
  const now = Date.now();
  pruneBucket(authFails, now);
  globalAuthFails = globalAuthFails.filter((t) => now - t < 10 * 60 * 1000);
  const fails = (authFails.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  authFails.set(ip, fails);
  if (fails.length >= 20 || globalAuthFails.length >= 100) {
    json(res, 429, { ok: false, error: 'Terlalu banyak passphrase salah. Tunggu beberapa menit.' });
    return false;
  }
  if (passphraseOk(req.headers['x-tgdrive-passphrase'])) return true;
  fails.push(now); globalAuthFails.push(now);
  authFails.set(ip, fails);
  json(res, 401, { ok: false, error: 'Passphrase salah atau belum diisi.' });
  return false;
}

// --- backup API (separate token, least privilege) ---
// TGDRIVE_BACKUP_TOKEN is distinct from the owner's passphrase. It can only
// upload/list/download/delete inside one fixed backup folder: no move, no
// access to the owner's other files, no login. Fail-closed when the token
// is unset or too short. Operators with an existing deployment may point
// TGDRIVE_BACKUP_FOLDER / TGDRIVE_BACKUP_UI_PATH at their legacy folder
// name / page path via environment only, so existing data stays reachable
// without hard-coding deployment-specific names in the code.
const BACKUP_FOLDER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(process.env.TGDRIVE_BACKUP_FOLDER || '')
  ? process.env.TGDRIVE_BACKUP_FOLDER : 'backup';
const BACKUP_UI_PATH = /^\/[a-z0-9][a-z0-9-]{0,31}$/.test(process.env.TGDRIVE_BACKUP_UI_PATH || '')
  ? process.env.TGDRIVE_BACKUP_UI_PATH : '/backup-ui';
function backupTokenOk(req) {
  const expected = process.env.TGDRIVE_BACKUP_TOKEN || '';
  if (expected.length < 32) return false;
  const auth = String(req.headers.authorization || '');
  const given = auth.startsWith('Bearer ') ? auth.slice(7)
    : String(req.headers['x-tgdrive-backup-token'] || '');
  if (!given) return false;
  return timingSafeEqual(createHash('sha256').update(given).digest(),
    createHash('sha256').update(expected).digest());
}
function requireBackup(req, res) {
  const ip = clientIp(req);
  const now = Date.now();
  pruneBucket(authFails, now);
  globalAuthFails = globalAuthFails.filter((t) => now - t < 10 * 60 * 1000);
  const fails = (authFails.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  authFails.set(ip, fails);
  if (fails.length >= 20 || globalAuthFails.length >= 100) {
    json(res, 429, { ok: false, error: 'Terlalu banyak token salah. Tunggu beberapa menit.' });
    return false;
  }
  if (backupTokenOk(req)) return true;
  fails.push(now); globalAuthFails.push(now);
  authFails.set(ip, fails);
  json(res, 401, { ok: false, error: 'Token backup salah atau belum diisi.' });
  return false;
}
function requireScope(req, res, scope) {
  return scope === 'backup' ? requireBackup(req, res) : requireDrive(req, res);
}

function handleList(req, res, scope = 'drive') {
  if (!requireScope(req, res, scope)) return;
  const state = loadState();
  if (scope === 'backup') {
    const files = state.files.filter((f) => (f.folder || '') === BACKUP_FOLDER);
    return json(res, 200, {
      ok: true, scope: 'backup', folder: BACKUP_FOLDER,
      files: files.map(publicFile), folders: [BACKUP_FOLDER],
      totalFiles: files.length,
      totalSize: files.reduce((a, f) => a + (f.size || 0), 0),
      maxFileSize: DRIVE_MAX,
    });
  }
  const folders = [...new Set([...state.folders, ...state.files.map((f) => f.folder || '').filter(Boolean)])].sort();
  return json(res, 200, {
    ok: true,
    files: state.files.map(publicFile),
    folders,
    totalFiles: state.files.filter((f) => !f.trashedAt).length,
    totalSize: state.files.filter((f) => !f.trashedAt).reduce((a, f) => a + (f.size || 0), 0),
    maxFileSize: DRIVE_MAX,
  });
}

async function handleFolder(req, res) {
  if (!requireDrive(req, res)) return;
  const body = await readJson(req).catch(() => ({}));
  const folder = sanitizeFolder(body.folder);
  if (!folder) return json(res, 400, { ok: false, error: 'Nama folder kosong.' });
  const state = loadState();
  if (body.action === 'delete') {
    if (state.files.some((f) => (f.folder || '') === folder)) {
      return json(res, 409, { ok: false, error: 'Folder masih berisi file. Pindahkan file dulu.' });
    }
    state.folders = state.folders.filter((f) => f !== folder);
  } else if (!state.folders.includes(folder)) {
    state.folders.push(folder);
  }
  saveState(state);
  return json(res, 200, { ok: true, folder });
}

async function handleMove(req, res) {
  if (!requireDrive(req, res)) return;
  const body = await readJson(req).catch(() => ({}));
  const state = loadState();
  const manifest = state.files.find((m) => m.id === String(body.id || ''));
  if (!manifest) return json(res, 404, { ok: false, error: 'File tidak ditemukan.' });
  manifest.folder = sanitizeFolder(body.folder);
  if (manifest.folder && !state.folders.includes(manifest.folder)) state.folders.push(manifest.folder);
  saveState(state);
  return json(res, 200, { ok: true, file: publicFile(manifest) });
}


async function handleUpdate(req, res) {
  if (!requireDrive(req, res)) return;
  const body = await readJson(req).catch(() => ({}));
  const state = loadState();
  const manifest = state.files.find((m) => m.id === String(body.id || ''));
  if (!manifest) return json(res, 404, { ok: false, error: 'File tidak ditemukan.' });
  if (typeof body.name === 'string') {
    const name = sanitizeName(body.name);
    if (!name) return json(res, 400, { ok: false, error: 'Nama kosong.' });
    manifest.name = name;
  }
  if (typeof body.favorite === 'boolean') manifest.favorite = body.favorite;
  if (typeof body.trashed === 'boolean') {
    manifest.trashedAt = body.trashed ? new Date().toISOString() : null;
  }
  saveState(state);
  return json(res, 200, { ok: true, file: publicFile(manifest) });
}

async function handleUpload(req, res, url, scope = 'drive') {
  if (!requireScope(req, res, scope)) return;
  if (!configured().sessionSealed) return json(res, 409, { ok: false, error: 'Belum login Telegram. Buka /login dulu.' });
  if (driveBusy) return json(res, 409, { ok: false, error: 'Transfer lain sedang berjalan. Tunggu selesai.' });
  driveBusy = true;
  let conn = null;
  const chunks = [];
  try {
    const name = sanitizeName(url.searchParams.get('name'));
    conn = await connectDrive();
    const fileKey = newFileKey();
    const overall = createHash('sha256');
    let size = 0;
    let buf = Buffer.alloc(0);
    let idx = 0;
    const flush = async (part) => {
      const enc = encryptChunk(part, fileKey);
      const payload = Buffer.concat([enc.iv, enc.tag, enc.body]);
      const id = await conn.backend.put(`${name}.part${idx}`, payload);
      chunks.push({ id, size: part.length, sha256: sha256(part) });
      idx++;
    };
    for await (const piece of req) {
      size += piece.length;
      if (size > DRIVE_MAX) throw new Error('File melebihi batas 2 GB.');
      overall.update(piece);
      buf = Buffer.concat([buf, piece]);
      while (buf.length >= DRIVE_CHUNK) {
        const part = buf.subarray(0, DRIVE_CHUNK);
        buf = Buffer.from(buf.subarray(DRIVE_CHUNK));
        await flush(part);
      }
    }
    if (buf.length || chunks.length === 0) await flush(buf);
    const manifest = {
      version: 1, name, size,
      folder: scope === 'backup' ? BACKUP_FOLDER : sanitizeFolder(url.searchParams.get('folder')),
      source: scope === 'backup' ? 'backup' : 'drive',
      sha256: overall.digest('hex'),
      chunkSize: DRIVE_CHUNK, chunks,
      sealedKey: sealSecret(fileKey.toString('base64'), conn.passphrase),
      createdAt: new Date().toISOString(),
    };
    manifest.id = await conn.backend.put(`${name}.manifest.json`, Buffer.from(JSON.stringify(manifest)));
    const state = loadState();
    state.files.unshift(manifest);
    if (manifest.folder && !state.folders.includes(manifest.folder)) state.folders.push(manifest.folder);
    saveState(state);
    return json(res, 200, { ok: true, file: publicFile(manifest) });
  } catch (err) {
    if (conn && chunks.length) { try { await conn.backend.del(chunks.map((c) => c.id)); } catch {} }
    return json(res, 500, { ok: false, error: 'Upload gagal: ' + String(err?.errorMessage || err?.message || 'unknown').slice(0, 120) });
  } finally {
    if (conn) { try { await conn.client.disconnect(); } catch {} }
    driveBusy = false;
  }
}

async function handlePreviewToken(req, res, scope = 'drive') {
  if (!requireScope(req, res, scope)) return;
  const body = await readJson(req).catch(() => ({}));
  const manifest = loadIndex().find((m) => m.id === String(body.id || '')
    && (scope !== 'backup' || (m.folder || '') === BACKUP_FOLDER));
  if (!manifest) return json(res, 404, { ok: false, error: 'File tidak ditemukan.' });
  return json(res, 200, { ok: true, token: mintPreviewToken(scope, manifest.id), expiresIn: PREVIEW_TTL_MS / 1000 });
}

async function handleDownload(req, res, url, scope = 'drive') {
  const manifest = loadIndex().find((m) => m.id === url.searchParams.get('id')
    && (scope !== 'backup' || (m.folder || '') === BACKUP_FOLDER));
  if (!manifest) return json(res, 404, { ok: false, error: 'File tidak ditemukan.' });
  const inlineReq = url.searchParams.get('inline') === '1';
  if (!(inlineReq && previewTokenOk(scope, manifest.id, url.searchParams.get('pt')))
    && !requireScope(req, res, scope)) return;
  try { await dlAcquire(); } catch {
    return json(res, 503, { ok: false, error: 'Antrean unduh penuh. Coba lagi sebentar.' });
  }
  let conn = null;
  try {
    conn = await connectDrive();
    const fileKey = Buffer.from(openSecret(manifest.sealedKey, conn.passphrase), 'base64');
    const ext = (manifest.name.split('.').pop() || '').toLowerCase();
    const mediaTypes = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav' };
    const isImg = ['png','jpg','jpeg','gif','webp','avif','bmp'].includes(ext);
    const inline = inlineReq && mediaTypes[ext] && (!isImg || manifest.size <= 25 * 1024 * 1024);
    const getPart = async (chunk) => {
      const payload = await conn.backend.get(chunk.id);
      const part = decryptChunk({
        iv: payload.subarray(0, 12), tag: payload.subarray(12, 28), body: payload.subarray(28),
      }, fileKey);
      if (sha256(part) !== chunk.sha256) throw new Error('chunk rusak');
      return part;
    };
    // Thumbnail: resized JPEG, cached in memory only.
    if (inline && isImg && url.searchParams.get('thumb') === '1') {
      const hit = thumbCache.get(manifest.id);
      if (hit) { res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': hit.length, 'cache-control': 'private, max-age=300', ...SECURITY_HEADERS }); return res.end(hit); }
      const parts = [];
      for (const chunk of manifest.chunks) parts.push(await getPart(chunk));
      let out = Buffer.concat(parts); let type = mediaTypes[ext];
      try {
        const sharp = (await import('sharp')).default;
        out = await sharp(out, { limitInputPixels: 40000000, failOn: 'error' }).rotate().resize({ width: 420, withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
        type = 'image/jpeg';
        if (thumbCacheBytes + out.length > 64 * 1024 * 1024) { thumbCache.clear(); thumbCacheBytes = 0; }
        thumbCache.set(manifest.id, out); thumbCacheBytes += out.length;
      } catch { /* sharp unavailable: serve original */ }
      res.writeHead(200, { 'content-type': type, 'content-length': out.length, 'cache-control': 'private, max-age=300', ...SECURITY_HEADERS });
      return res.end(out);
    }
    // Range streaming (video seek/play): decrypt only overlapping chunks.
    let start = 0; let end = manifest.size - 1; let ranged = false;
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (inline && range && manifest.size > 0) {
      if (range[1] === '' && range[2] !== '') start = Math.max(0, manifest.size - Number(range[2]));
      else { start = Number(range[1] || 0); if (range[2] !== '') end = Math.min(end, Number(range[2])); }
      if (start > end || start >= manifest.size) {
        res.writeHead(416, { 'content-range': `bytes */${manifest.size}`, ...SECURITY_HEADERS }); return res.end();
      }
      ranged = true;
    }
    res.writeHead(ranged ? 206 : 200, {
      'content-type': inline ? mediaTypes[ext] : 'application/octet-stream',
      'content-length': end - start + 1,
      'accept-ranges': 'bytes',
      ...(ranged ? { 'content-range': `bytes ${start}-${end}/${manifest.size}` } : {}),
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(manifest.name)}`,
      'cache-control': inline ? 'private, max-age=300' : 'no-store',
      ...SECURITY_HEADERS,
    });
    let offset = 0;
    for (const chunk of manifest.chunks) {
      const chunkEnd = offset + chunk.size - 1;
      if (chunkEnd >= start && offset <= end) {
        const part = await getPart(chunk);
        res.write(part.subarray(Math.max(0, start - offset), Math.min(chunk.size, end - offset + 1)));
      }
      offset += chunk.size;
      if (offset > end) break;
    }
    res.end();
  } catch (err) {
    if (res.headersSent) { res.destroy(); }
    else json(res, 500, { ok: false, error: 'Unduh gagal: ' + String(err?.errorMessage || err?.message || 'unknown').slice(0, 120) });
  } finally {
    if (conn) { try { await conn.client.disconnect(); } catch {} }
    dlRelease();
  }
}

async function handleDelete(req, res, scope = 'drive') {
  if (!requireScope(req, res, scope)) return;
  const body = await readJson(req).catch(() => ({}));
  const state = loadState();
  // Backup scope may only delete files inside the fixed backup folder;
  // any other id is indistinguishable from "not found" (404, no leak).
  const manifest = state.files.find((m) => m.id === String(body.id || '')
    && (scope !== 'backup' || (m.folder || '') === BACKUP_FOLDER));
  if (!manifest) return json(res, 404, { ok: false, error: 'File tidak ditemukan.' });
  if (scope !== 'backup' && !manifest.trashedAt) return json(res, 409, { ok: false, error: 'Pindahkan ke sampah dulu sebelum hapus permanen.' });
  if (driveBusy) return json(res, 409, { ok: false, error: 'Transfer lain sedang berjalan. Tunggu selesai.' });
  driveBusy = true;
  let conn = null;
  try {
    conn = await connectDrive();
    await conn.backend.del([manifest.id, ...manifest.chunks.map((c) => c.id)]);
    state.files = state.files.filter((m) => m.id !== manifest.id);
    saveState(state);
    return json(res, 200, { ok: true, deleted: manifest.name });
  } catch (err) {
    return json(res, 500, { ok: false, error: 'Hapus gagal: ' + String(err?.errorMessage || err?.message || 'unknown').slice(0, 120) });
  } finally {
    if (conn) { try { await conn.client.disconnect(); } catch {} }
    driveBusy = false;
  }
}

function json(res, code, obj, extra = {}) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...extra });
  res.end(JSON.stringify(obj));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw new Error('BODY_TOO_LARGE');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/healthz') {
      return json(res, 200, { ok: true, service: 'telegram-drive' });
    }
    // HEAD mirrors GET headers (scanners/uptime checks) without a body.
    if ((req.method === 'GET' || req.method === 'HEAD')
      && ['/', '/login', '/drive', '/backup-ui', BACKUP_UI_PATH].includes(url.pathname)) {
      const body = url.pathname === '/drive' ? drivePage()
        : (url.pathname === '/backup-ui' || url.pathname === BACKUP_UI_PATH) ? backupPage() : loginPage();
      res.writeHead(200, HEADERS);
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (req.method === 'GET' && url.pathname === '/drive/list') return handleList(req, res);
    if (req.method === 'POST' && url.pathname === '/drive/upload') return handleUpload(req, res, url);
    if (req.method === 'GET' && url.pathname === '/drive/download') return handleDownload(req, res, url);
    if (req.method === 'POST' && url.pathname === '/drive/preview-token') return handlePreviewToken(req, res);
    if (req.method === 'POST' && url.pathname === '/drive/delete') return handleDelete(req, res);
    if (req.method === 'POST' && url.pathname === '/drive/move') return handleMove(req, res);
    if (req.method === 'POST' && url.pathname === '/drive/update') return handleUpdate(req, res);
    if (req.method === 'POST' && url.pathname === '/drive/folder') return handleFolder(req, res);
    if (req.method === 'GET' && url.pathname === '/backup/list') return handleList(req, res, 'backup');
    if (req.method === 'POST' && url.pathname === '/backup/upload') return handleUpload(req, res, url, 'backup');
    if (req.method === 'GET' && url.pathname === '/backup/download') return handleDownload(req, res, url, 'backup');
    if (req.method === 'POST' && url.pathname === '/backup/preview-token') return handlePreviewToken(req, res, 'backup');
    if (req.method === 'POST' && url.pathname === '/backup/delete') return handleDelete(req, res, 'backup');
    if (req.method === 'POST' && url.pathname === '/test/run-once') {
      if (process.env.TGDRIVE_ENABLE_TEST !== '1') return json(res, 404, { ok: false, error: 'Tidak ditemukan.' });
      const ip = clientIp(req);
      if (rateLimited(ip)) return json(res, 429, { ok: false, error: 'Terlalu banyak percobaan.' });
      if (existsSync(testMarkerPath)) return json(res, 410, { ok: false, error: 'Uji sekali-jalan sudah terkunci.' });
      if (!configured().sessionSealed) return json(res, 409, { ok: false, error: 'Belum login.' });
      const body = await readJson(req).catch(() => ({}));
      if (!testTokenOk(req) && !passphraseOk(body.passphrase)) {
        return json(res, 401, { ok: false, error: 'Passphrase/token salah.' });
      }
      if (testRunning) return json(res, 409, { ok: false, error: 'Uji sedang berjalan.' });
      testRunning = true;
      try {
        const result = await runLiveTest();
        if (result.hashMatch) {
          writeFileSync(testMarkerPath, JSON.stringify({ ...result, at: new Date().toISOString() }), { mode: 0o600 });
        }
        return json(res, result.hashMatch ? 200 : 500, result);
      } catch (err) {
        return json(res, 500, { ok: false, error: 'Uji gagal: ' + String(err?.errorMessage || err?.message || 'unknown').slice(0, 120) });
      } finally { testRunning = false; }
    }
    if (req.method !== 'POST' || !url.pathname.startsWith('/login/')) {
      return json(res, 404, { ok: false, error: 'Tidak ditemukan.' });
    }
    const ip = clientIp(req);
    if (rateLimited(ip)) return json(res, 429, { ok: false, error: 'Terlalu banyak percobaan. Tunggu beberapa menit.' });
    if (configured().sessionSealed) return json(res, 409, { ok: false, error: 'Sudah login. Halaman login ditutup.' });
    if (!readyToLogin()) return json(res, 503, { ok: false, error: 'Environment server belum lengkap.' });
    const body = await readJson(req);

    if (url.pathname === '/login/start') {
      if (!passphraseOk(body.passphrase)) return json(res, 401, { ok: false, error: 'Passphrase salah.' });
      const phone = String(body.phone || '').replace(/[\s-]/g, '');
      if (!/^\+\d{8,15}$/.test(phone)) return json(res, 400, { ok: false, error: 'Nomor harus format internasional, contoh +62812xxxxxxx.' });
      await closeFlow();
      const { gram, client } = await newClient();
      try {
        const sent = await client.sendCode(
          { apiId: Number(process.env.TG_API_ID), apiHash: process.env.TG_API_HASH },
          phone,
        );
        const token = randomBytes(32).toString('base64url');
        flow = {
          tokenHash: createHash('sha256').update(token).digest(),
          gram, client, phone,
          phoneCodeHash: sent.phoneCodeHash,
          stage: 'code',
          expiresAt: Date.now() + FLOW_TTL_MS,
        };
        return json(res, 200, { ok: true, stage: 'code', viaApp: Boolean(sent.isCodeViaApp) }, {
          'set-cookie': `tgdrive_login=${token}; HttpOnly; Secure; SameSite=Strict; Path=/login; Max-Age=600`,
        });
      } catch (err) {
        try { await client.disconnect(); } catch {}
        return json(res, 400, { ok: false, error: safeError(err) });
      }
    }

    if (!flowAuthorized(req)) {
      if (flowExpired()) await closeFlow();
      return json(res, 401, { ok: false, error: 'Sesi login kedaluwarsa. Ulangi dari langkah 1.' });
    }

    if (url.pathname === '/login/code') {
      if (flow.stage !== 'code') return json(res, 409, { ok: false, error: 'Langkah tidak sesuai. Ulangi dari langkah 1.' });
      const code = String(body.code || '').trim();
      if (!/^\d{4,8}$/.test(code)) return json(res, 400, { ok: false, error: 'Kode harus 4-8 digit angka.' });
      try {
        const result = await flow.client.invoke(new flow.gram.Api.auth.SignIn({
          phoneNumber: flow.phone,
          phoneCodeHash: flow.phoneCodeHash,
          phoneCode: code,
        }));
        if (result instanceof flow.gram.Api.auth.AuthorizationSignUpRequired) {
          await closeFlow();
          return json(res, 400, { ok: false, error: 'Nomor belum terdaftar di Telegram. Daftar dulu di aplikasi, lalu ulangi.' });
        }
        await finishLogin(flow.client);
        await closeFlow();
        return json(res, 200, { ok: true, stage: 'done' });
      } catch (err) {
        if (String(err?.errorMessage || '') === 'SESSION_PASSWORD_NEEDED') {
          flow.stage = 'password';
          flow.expiresAt = Date.now() + FLOW_TTL_MS;
          return json(res, 200, { ok: true, stage: 'password' });
        }
        return json(res, 400, { ok: false, error: safeError(err) });
      }
    }

    if (url.pathname === '/login/password') {
      if (flow.stage !== 'password') return json(res, 409, { ok: false, error: 'Langkah tidak sesuai. Ulangi dari langkah 1.' });
      const password = String(body.password || '');
      if (!password) return json(res, 400, { ok: false, error: 'Password kosong.' });
      try {
        const passwordInfo = await flow.client.invoke(new flow.gram.Api.account.GetPassword());
        const check = await flow.gram.password.computeCheck(passwordInfo, password);
        await flow.client.invoke(new flow.gram.Api.auth.CheckPassword({ password: check }));
        await finishLogin(flow.client);
        await closeFlow();
        return json(res, 200, { ok: true, stage: 'done' });
      } catch (err) {
        return json(res, 400, { ok: false, error: safeError(err) });
      }
    }

    return json(res, 404, { ok: false, error: 'Tidak ditemukan.' });
  } catch {
    return json(res, 500, { ok: false, error: 'Server error. Coba lagi.' });
  }
});
server.headersTimeout = 15000;
server.requestTimeout = 15 * 60 * 1000;
server.keepAliveTimeout = 5000;
server.listen(port, () => console.log(`telegram-drive listening on ${port}`));
