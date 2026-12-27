// Telegram backend via MTProto (GramJS), loaded only when the user opts in.
// Rules enforced here, learned from auditing similar tools:
// - api_id/api_hash are the USER'S OWN (my.telegram.org), never embedded.
// - Session string is sealed with a passphrase before it touches disk.
// - Private channel only. Use a spare account; never the main account.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { sealSecret, openSecret } from './crypto.js';

export function saveSession(path, sessionString, passphrase) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify({ sealedSession: sealSecret(sessionString, passphrase) }), { mode: 0o600 });
}

export function loadSession(path, passphrase) {
  const { sealedSession } = JSON.parse(readFileSync(path, 'utf8'));
  return openSecret(sealedSession, passphrase);
}

export async function connectTelegram({ apiId, apiHash, sessionString }) {
  if (!apiId || !apiHash) throw new Error('api_id/api_hash milik sendiri wajib (my.telegram.org)');
  let gram;
  try { gram = await import('telegram'); }
  catch { throw new Error('GramJS belum terpasang: npm install telegram'); }
  const { TelegramClient } = gram;
  const { StringSession } = await import('telegram/sessions/index.js');
  const client = new TelegramClient(new StringSession(sessionString ?? ''), Number(apiId), apiHash, {
    connectionRetries: 5,
    receiveUpdates: false,
  });
  await client.connect();
  return client;
}

export class TelegramChannelBackend {
  constructor(client, channel) { this.client = client; this.channel = channel; }
  async put(name, data) {
    const msg = await this.client.sendFile(this.channel, { file: data, caption: name, forceDocument: true });
    return String(msg.id);
  }
  async get(id) {
    const [msg] = await this.client.getMessages(this.channel, { ids: [Number(id)] });
    if (!msg?.media) throw new Error(`pesan ${id} tidak berisi file`);
    return this.client.downloadMedia(msg, {});
  }
}
