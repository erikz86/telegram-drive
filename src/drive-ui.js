// Full-screen drive UI (Google Drive-style shell). Served at GET /drive
// (owner, passphrase) and GET /backup-ui (backup token). Both share
// this exact shell; BACKUP mode only swaps auth + API scope to /backup/*
// (one fixed backup folder: upload/list/download/delete) and hides every
// owner-only action (rename/favorite/move/trash/folders). The credential
// is held in page memory only, sent per-request over HTTPS, never stored.
// Theme preference (light/dark) is the only thing kept in localStorage.
export function drivePage({ backup = false } = {}) {
  const BACKUP = backup;
  return `<!doctype html><html lang="id" data-theme="light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${BACKUP ? 'telegram-drive · Backup' : 'telegram-drive'}</title>
<style>
:root{--bg:#f4f6fb;--panel:#ffffff;--panel2:#eef2f9;--line:#e2e8f0;--text:#0f172a;--muted:#64748b;
--accent:#2563eb;--accent2:#7c3aed;--danger:#dc2626;--ok:#059669;--shadow:0 10px 30px rgba(15,23,42,.10);
--side:#0b1226;--side2:#16213f;--hover:#f1f5f9;--sel:#dbeafe}
html[data-theme=dark]{--bg:#0b1020;--panel:#131a2e;--panel2:#1a2340;--line:#263154;--text:#e8edf9;
--muted:#94a3c4;--shadow:0 10px 30px rgba(0,0,0,.45);--hover:#1c2747;--sel:#1e3a8a}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--text);height:100dvh;overflow:hidden}
button{font-family:inherit;cursor:pointer;border:0;background:none;color:inherit}
input,select{font-family:inherit;color:var(--text)}
::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-thumb{background:#94a3b866;border-radius:99px;border:2px solid transparent;background-clip:content-box}
.hidden{display:none!important}
#fileInput{position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0}
label[for=fileInput]{cursor:pointer}
#uploadBtn{display:inline-flex;align-items:center;gap:6px;background:linear-gradient(135deg,#0ea5e9,#2563eb);
color:#fff;border:0;border-radius:99px;padding:10px 16px;font-size:13px;font-weight:800;white-space:nowrap;
box-shadow:0 8px 18px rgba(37,99,235,.35)}
#uploadBtn:hover{filter:brightness(1.08)}
@keyframes fadeUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes pop{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:scale(1)}}
@keyframes slideIn{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}

/* ---------- gate ---------- */
#gate{height:100dvh;display:flex;align-items:center;justify-content:center;padding:20px;
background:radial-gradient(900px 500px at 15% 0%,#2563eb33,transparent),radial-gradient(800px 500px at 90% 100%,#7c3aed33,transparent),var(--bg)}
.gateCard{width:100%;max-width:420px;background:var(--panel);border:1px solid var(--line);border-radius:24px;
padding:34px 30px;box-shadow:var(--shadow);animation:pop .35s ease;text-align:center}
.logo{width:58px;height:58px;margin:0 auto 14px;border-radius:17px;display:flex;align-items:center;justify-content:center;
font-size:29px;font-weight:900;color:#fff;background:linear-gradient(135deg,#38bdf8,#2563eb 55%,#7c3aed);
box-shadow:0 14px 30px rgba(37,99,235,.4)}
.gateCard h1{font-size:25px;letter-spacing:-.02em}
.gateCard p{color:var(--muted);font-size:13px;line-height:1.6;margin:8px 0 20px}
.gateCard label{display:block;text-align:left;font-size:13px;font-weight:700;color:var(--muted);margin-bottom:6px}
.gateCard input{width:100%;padding:14px 16px;border-radius:13px;border:1px solid var(--line);background:var(--panel2);font-size:16px}
.gateCard input:focus{outline:2px solid var(--accent);background:var(--panel)}
.btnPrimary{width:100%;margin-top:16px;padding:14px;border-radius:13px;color:#fff;font-size:16px;font-weight:800;
background:linear-gradient(135deg,#0ea5e9,#2563eb);box-shadow:0 12px 24px rgba(37,99,235,.32);transition:.15s}
.btnPrimary:hover{transform:translateY(-1px)} .btnPrimary:disabled{opacity:.55;transform:none}
.gateErr{color:var(--danger);font-size:14px;min-height:20px;margin-top:12px}

/* ---------- shell ---------- */
#app{display:grid;grid-template-columns:252px 1fr;grid-template-rows:minmax(0,1fr);height:100dvh;height:100svh}
#app.detailOpen{grid-template-columns:252px 1fr 320px}
aside{background:linear-gradient(180deg,var(--side),var(--side2) 65%,#1e2a52);color:#e2e8f0;
display:flex;flex-direction:column;padding:18px 14px;gap:4px;overflow-y:auto}
.brand{display:flex;align-items:center;gap:11px;padding:2px 8px 16px}
.brand .logo{width:40px;height:40px;font-size:20px;border-radius:12px;margin:0}
.brand b{font-size:17px;letter-spacing:-.01em;display:block}
.brand span{font-size:11px;color:#93c5fd}
#newBtn{display:flex;align-items:center;gap:10px;background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;
font-weight:800;font-size:15px;padding:13px 16px;border-radius:14px;margin-bottom:16px;box-shadow:0 10px 22px rgba(37,99,235,.4);transition:.15s}
#newBtn:hover{transform:translateY(-1px)}
.navItem{display:flex;align-items:center;gap:11px;width:100%;text-align:left;padding:10px 12px;border-radius:11px;
color:#cbd5e1;font-size:14px;font-weight:600;transition:.12s}
.navItem:hover{background:rgba(255,255,255,.08);color:#fff}
.navItem.on{background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;box-shadow:0 8px 18px rgba(37,99,235,.35)}
.navItem .ic{width:20px;text-align:center;font-size:15px}
.navItem .c{margin-left:auto;background:rgba(255,255,255,.16);border-radius:99px;padding:1px 8px;font-size:11px}
.sideH{margin:16px 10px 7px;font-size:11px;letter-spacing:.14em;color:#93c5fd;text-transform:uppercase;font-weight:800}
.sideFoot{margin-top:auto;padding-top:16px}
.storeMini{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:13px}
.storeMini .bar{height:8px;background:rgba(255,255,255,.15);border-radius:99px;overflow:hidden;margin:9px 0 7px}
.storeMini .bar i{display:block;height:100%;background:linear-gradient(90deg,#38bdf8,#818cf8);border-radius:99px;transition:width .5s}
.storeMini small{color:#a5b4d4;font-size:11px;line-height:1.5;display:block}
.sideBtns{display:flex;gap:8px;margin-top:10px}
.sideBtns button{flex:1;background:rgba(255,255,255,.08);color:#e2e8f0;border-radius:10px;padding:9px 4px;font-size:12px;font-weight:700}
.sideBtns button:hover{background:rgba(255,255,255,.16)}

main{display:flex;flex-direction:column;min-width:0;min-height:0}
.topbar{display:flex;align-items:center;gap:12px;padding:14px 22px;background:var(--panel);
border-bottom:1px solid var(--line);flex-wrap:wrap}
.crumbs{display:flex;align-items:center;gap:6px;font-size:17px;font-weight:800;letter-spacing:-.01em;min-width:0}
.crumbs button{font-size:17px;font-weight:800;padding:4px 6px;border-radius:8px;white-space:nowrap}
.crumbs button:hover{background:var(--hover)} .crumbs .sep{color:var(--muted);font-weight:400}
.crumbs .cur{color:var(--accent)}
.searchWrap{flex:1;min-width:170px;max-width:520px;margin-left:auto;position:relative}
.searchWrap input{width:100%;padding:11px 16px 11px 40px;border-radius:99px;border:1px solid transparent;background:var(--panel2);font-size:14px}
.searchWrap input:focus{outline:2px solid var(--accent);background:var(--panel)}
.searchWrap span{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:var(--muted)}
.topbar select{background:var(--panel2);border:1px solid var(--line);border-radius:99px;padding:10px 12px;font-size:13px;font-weight:600}
.iconBtn{width:40px;height:40px;border-radius:12px;background:var(--panel2);border:1px solid var(--line);font-size:16px;transition:.12s}
.iconBtn:hover{background:var(--hover);transform:translateY(-1px)}
.avatar{width:40px;height:40px;border-radius:50%;background:linear-gradient(135deg,#f59e0b,#dc2626);
color:#fff;font-weight:900;display:flex;align-items:center;justify-content:center}
#bulkBar{display:none;align-items:center;gap:8px;padding:10px 22px;background:var(--sel);border-bottom:1px solid var(--line);flex-wrap:wrap}
#bulkBar.on{display:flex;animation:fadeUp .2s ease}
#bulkBar b{font-size:14px;margin-right:4px}
.chipBtn{background:var(--panel);border:1px solid var(--line);border-radius:99px;padding:8px 14px;font-size:13px;font-weight:700}
.chipBtn:hover{background:var(--hover)} .chipBtn.danger{color:var(--danger)}
#bulkBar select{background:var(--panel);border:1px solid var(--line);border-radius:99px;padding:8px 10px;font-size:13px;font-weight:600}
#content{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:20px 22px 90px}
.secH{font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:20px 0 12px}
.secH:first-child{margin-top:0}
.folderGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:13px}
.folderCard{display:flex;align-items:center;gap:12px;background:var(--panel);border:1px solid var(--line);
border-radius:16px;padding:15px;text-align:left;box-shadow:0 6px 18px rgba(15,23,42,.05);transition:.15s;animation:fadeUp .3s ease}
.folderCard:hover{transform:translateY(-2px);box-shadow:var(--shadow)}
.folderCard .fic{font-size:27px}.folderCard b{font-size:14px;display:block;word-break:break-all}
.folderCard small{color:var(--muted);font-size:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:15px}
.fcard{background:var(--panel);border:1px solid var(--line);border-radius:18px;overflow:hidden;position:relative;
display:flex;flex-direction:column;box-shadow:0 6px 18px rgba(15,23,42,.05);transition:.15s;animation:fadeUp .3s ease}
.fcard:hover{transform:translateY(-3px);box-shadow:var(--shadow)}
.fcard.sel{outline:2px solid var(--accent);background:var(--sel)}
.thumb{height:128px;background:linear-gradient(135deg,#e0f2fe,#ede9fe);display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer}
html[data-theme=dark] .thumb{background:linear-gradient(135deg,#172554,#2e1065)}
.thumb{position:relative}.thumb img,.thumb video{width:100%;height:100%;object-fit:cover}.playIc{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:34px;color:#fff;text-shadow:0 2px 14px #000;pointer-events:none}
.badge{font-size:16px;font-weight:900;padding:15px 19px;border-radius:14px;color:#fff;letter-spacing:.05em;box-shadow:0 10px 22px rgba(15,23,42,.22)}
.check{position:absolute;top:9px;left:9px;width:25px;height:25px;border-radius:8px;background:var(--panel);
border:2px solid var(--line);display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:900;
color:#fff;opacity:0;transition:.12s;z-index:3}
.fcard:hover .check,.fcard.sel .check,.lrow:hover .check,.lrow.sel .check{opacity:1}
.fcard.sel .check,.lrow.sel .check{background:var(--accent);border-color:var(--accent)}
.star{position:absolute;top:9px;right:44px;width:30px;height:30px;border-radius:9px;background:#00000033;color:#fde68a;font-size:15px;z-index:3}
.dots{position:absolute;top:9px;right:9px;width:30px;height:30px;border-radius:9px;background:#00000033;color:#fff;font-size:16px;font-weight:900;z-index:3}
.dots:hover,.star:hover{background:#00000066}
.fbody{padding:13px 14px 15px;display:flex;flex-direction:column;gap:3px}
.fname{font-weight:700;font-size:14px;word-break:break-all;line-height:1.4}
.fmeta{color:var(--muted);font-size:12px;line-height:1.55}
.listview{display:grid;gap:9px}
.lhead,.lrow{display:grid;grid-template-columns:34px 52px 1fr 110px 170px 130px 38px;align-items:center;gap:12px}
.lhead{padding:4px 14px;color:var(--muted);font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
.lrow{background:var(--panel);border:1px solid var(--line);border-radius:15px;padding:9px 14px;position:relative;
box-shadow:0 4px 14px rgba(15,23,42,.04);animation:fadeUp .25s ease}
.lrow.sel{outline:2px solid var(--accent);background:var(--sel)}
.lrow .check{position:static;opacity:0}
.lrow .thumb{width:52px;height:42px;border-radius:9px}
.lrow .badge{padding:7px 8px;font-size:11px;border-radius:9px}
.lrow .fname{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lrow .cell{color:var(--muted);font-size:13px;white-space:nowrap}
.lrow .dots{position:static;background:var(--panel2);color:var(--text)}
.empty{text-align:center;color:var(--muted);padding:60px 18px;background:var(--panel);border:1.5px dashed var(--line);border-radius:20px;animation:fadeUp .3s ease}
.empty .big{font-size:46px;margin-bottom:10px}.empty b{color:var(--text);font-size:17px;display:block;margin-bottom:5px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:14px}
.stat{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:19px;position:relative;overflow:hidden;box-shadow:0 6px 18px rgba(15,23,42,.05);animation:fadeUp .3s ease}
.stat:before{content:"";position:absolute;inset:0 auto 0 0;width:5px;background:linear-gradient(#38bdf8,#2563eb)}
.stat:nth-child(2):before{background:linear-gradient(#34d399,#059669)}
.stat:nth-child(3):before{background:linear-gradient(#fbbf24,#d97706)}
.stat:nth-child(4):before{background:linear-gradient(#c084fc,#7c3aed)}
.stat .n{font-size:27px;font-weight:900;letter-spacing:-.02em}
.stat .l{color:var(--muted);font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-top:3px;line-height:1.5}
.capbar{height:9px;background:var(--panel2);border-radius:99px;overflow:hidden;margin-top:12px}
.capbar i{display:block;height:100%;background:linear-gradient(90deg,#38bdf8,#2563eb,#7c3aed);border-radius:99px;transition:width .5s}
.typeRow{display:flex;align-items:center;gap:12px;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:12px 15px;margin-bottom:9px}
.typeRow .bar{flex:1;height:9px;background:var(--panel2);border-radius:99px;overflow:hidden}
.typeRow .bar i{display:block;height:100%;border-radius:99px}

/* ---------- detail panel ---------- */
#detail{background:var(--panel);border-left:1px solid var(--line);overflow-y:auto;padding:18px;animation:slideIn .25s ease}
#detail .dthumb{height:190px;border-radius:16px;background:linear-gradient(135deg,#e0f2fe,#ede9fe);
display:flex;align-items:center;justify-content:center;overflow:hidden;margin-bottom:15px}
html[data-theme=dark] #detail .dthumb{background:linear-gradient(135deg,#172554,#2e1065)}
#detail .dthumb{position:relative}#detail .dthumb img,#detail .dthumb video{width:100%;height:100%;object-fit:contain;background:#000}
#detail h2{font-size:17px;word-break:break-all;line-height:1.4;margin-bottom:12px}
.drow{display:flex;justify-content:space-between;gap:14px;padding:9px 0;border-top:1px solid var(--line);font-size:13px}
.drow span{color:var(--muted);font-weight:600}.drow b{text-align:right;word-break:break-all;font-weight:600}
.dActions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:16px}
.dActions button{padding:11px 6px;border-radius:11px;background:var(--panel2);border:1px solid var(--line);font-weight:700;font-size:13px}
.dActions button:hover{background:var(--hover)}
.dActions .primary{background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;border:0;grid-column:1/-1}
.dActions .danger{color:var(--danger)}
#detailClose{float:right}

/* ---------- menus, modal, toast, queue ---------- */
#ctx{position:fixed;z-index:90;background:var(--panel);border:1px solid var(--line);border-radius:14px;
box-shadow:var(--shadow);padding:6px;min-width:220px;display:none;animation:pop .15s ease}
#ctx.on{display:block}
#ctx button{display:flex;gap:10px;align-items:center;width:100%;text-align:left;padding:10px 12px;border-radius:9px;font-size:14px;font-weight:600}
#ctx button:hover{background:var(--hover)} #ctx button.danger{color:var(--danger)}
#ctx hr{border:0;border-top:1px solid var(--line);margin:5px 4px}
#ctx .subH{font-size:11px;color:var(--muted);font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:7px 12px 3px}
.modal{position:fixed;inset:0;background:rgba(2,6,23,.88);display:none;align-items:center;justify-content:center;z-index:80;padding:16px}
.modal.on{display:flex}.modal img,.modal video{max-width:100%;max-height:86vh;border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,.5);animation:pop .2s ease;background:#000}.modal .x{z-index:2}
.modal .x{position:absolute;top:14px;right:14px;padding:10px 18px;border-radius:99px;background:#fff;color:#0f172a;font-weight:800}
.dialog{background:var(--panel);border-radius:20px;padding:24px;width:100%;max-width:400px;box-shadow:var(--shadow);animation:pop .2s ease}
.dialog h3{font-size:18px;margin-bottom:14px}
.dialog input{width:100%;padding:13px 15px;border-radius:12px;border:1px solid var(--line);background:var(--panel2);font-size:15px}
.dialog .row{display:flex;gap:9px;margin-top:16px}
.dialog .row button{flex:1;padding:12px;border-radius:12px;font-weight:800;font-size:14px}
.dialog .cancel{background:var(--panel2);border:1px solid var(--line)}
.dialog .ok{background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff}
.dialog .ok.danger{background:linear-gradient(135deg,#ef4444,#b91c1c)}
.dialog p{color:var(--muted);font-size:14px;line-height:1.6}
#toasts{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:100;display:grid;gap:8px;justify-items:center;width:max-content;max-width:92vw}
.toast{background:#0f172a;color:#f1f5f9;padding:12px 20px;border-radius:99px;font-size:14px;font-weight:600;
box-shadow:0 16px 36px rgba(0,0,0,.35);animation:fadeUp .25s ease;max-width:92vw;text-align:center}
.toast.err{background:#991b1b}
#queue{position:fixed;right:18px;bottom:18px;z-index:70;width:min(340px,92vw);display:grid;gap:8px}
.qitem{background:var(--panel);border:1px solid var(--line);border-radius:15px;padding:13px 15px;font-size:13px;box-shadow:var(--shadow);animation:slideIn .25s ease}
.qitem .bar{height:8px;background:var(--panel2);border-radius:99px;overflow:hidden;margin-top:9px}
.qitem .bar i{display:block;height:100%;background:linear-gradient(90deg,#38bdf8,#2563eb);width:0;transition:width .2s}
#dropOverlay{position:fixed;inset:14px;z-index:85;border:3px dashed var(--accent);border-radius:26px;
background:rgba(37,99,235,.14);display:none;align-items:center;justify-content:center;font-size:24px;font-weight:900;color:var(--accent);pointer-events:none}
#dropOverlay.on{display:flex}
#bottomNav{display:none}
@media(max-width:900px){
#app,#app.detailOpen{grid-template-columns:1fr}
aside{display:none}
.topbar{padding:12px 14px}.crumbs{font-size:16px}.searchWrap{order:5;max-width:none;flex-basis:100%}
#content{padding:16px 14px calc(118px + env(safe-area-inset-bottom))}
.grid{grid-template-columns:1fr 1fr;gap:12px}.thumb{height:104px}
.lhead{display:none}.lrow{grid-template-columns:30px 46px 1fr 34px}
.lrow .cell{display:none}
#detail{position:fixed;inset:auto 0 0 0;max-height:82dvh;z-index:75;border-radius:24px 24px 0 0;border-top:1px solid var(--line);box-shadow:0 -18px 44px rgba(0,0,0,.3)}
#bottomNav{display:grid;grid-template-columns:repeat(5,1fr);position:fixed;left:0;right:0;bottom:0;z-index:60;
background:var(--panel);border-top:1px solid var(--line);padding:7px 4px calc(7px + env(safe-area-inset-bottom))}
#bottomNav button,#bottomNav label{display:flex;flex-direction:column;align-items:center;gap:2px;font-size:10px;font-weight:700;color:var(--muted);padding:5px 0;border-radius:12px}
#bottomNav button.on{color:var(--accent)}
#bottomNav .fab{width:46px;height:46px;margin:-20px auto 0;border-radius:50%;color:#fff;font-size:24px;
background:linear-gradient(135deg,#0ea5e9,#2563eb);box-shadow:0 12px 24px rgba(37,99,235,.45);display:flex;align-items:center;justify-content:center}
#queue{bottom:86px}
}
@media(max-width:430px){.grid{grid-template-columns:1fr 1fr}.stats{grid-template-columns:1fr 1fr}.folderGrid{grid-template-columns:1fr}}
</style></head><body>

<div id="gate"><div class="gateCard">
<div class="logo">${BACKUP ? 'B' : 'T'}</div><h1>${BACKUP ? 'telegram-drive · Backup' : 'telegram-drive'}</h1>
<p>${BACKUP
  ? 'Folder <b>backup</b> saja · upload, daftar, unduh, hapus.<br>Token hanya dipakai di halaman ini (memori browser) dan tidak disimpan. Satu file maks 2 GB; lewat proxy/CDN batas upload bisa lebih kecil.'
  : 'Storage terenkripsi AES-256-GCM di channel privat Telegram akun cadangan.<br>Passphrase hanya dipakai di halaman ini, tidak disimpan browser.'}</p>
<label>${BACKUP ? 'Token backup (bukan passphrase pemilik)' : 'Passphrase telegram-drive'}</label>
<input id="pass" type="password" autocomplete="current-password" placeholder="${BACKUP ? 'Token backup' : '••••••••••••'}">
<button class="btnPrimary" id="open">${BACKUP ? 'Buka Folder Backup' : 'Buka Drive'}</button>
<p class="gateErr" id="gateErr"></p>
</div></div>

<div id="app" class="hidden">
<aside>
<div class="brand"><div class="logo">${BACKUP ? 'B' : 'T'}</div><div><b>${BACKUP ? 'telegram-drive · Backup' : 'telegram-drive'}</b><span>${BACKUP ? 'Folder backup saja' : 'Storage terenkripsi'}</span></div></div>
${BACKUP ? '<label id="newBtn" for="fileInput">＋ Baru</label>' : '<button id="newBtn">＋ Baru</button>'}
<div id="nav"></div>
<div class="sideH">Folder</div>
<div id="sideFolders"></div>
<div class="sideFoot">
<div class="storeMini"><b style="font-size:13px">Penyimpanan</b>
<div class="bar"><i id="sideCapFill" style="width:0%"></i></div>
<small id="sideCapText">–</small></div>
<div class="sideBtns">
<button id="themeBtn">🌙 Gelap</button>
<button id="lockBtn">🔒 Kunci</button>
</div></div>
</aside>

<main>
<div class="topbar">
<div class="crumbs" id="crumbs"></div>
<div class="searchWrap"><span>🔍</span><input id="search" type="search" placeholder="${BACKUP ? 'Cari di folder backup…' : 'Cari di telegram-drive…'}"></div>
<label id="uploadBtn" for="fileInput">⬆ Upload file</label>
<select id="sort">
<option value="date-desc">Terbaru</option><option value="date-asc">Terlama</option>
<option value="name-asc">Nama A–Z</option><option value="name-desc">Nama Z–A</option>
<option value="size-desc">Terbesar</option><option value="size-asc">Terkecil</option>
</select>
<button class="iconBtn" id="viewBtn" title="Grid / daftar">☰</button>
<button class="iconBtn" id="themeBtnM" title="Mode gelap/terang">🌙</button>
<div class="avatar" title="${BACKUP ? 'Backup' : 'Pemilik'}">${BACKUP ? 'B' : 'P'}</div>
</div>
<div id="bulkBar"></div>
<div id="content"></div>
</main>
<section id="detail" class="hidden"></section>
</div>

<nav id="bottomNav"></nav>
<div id="ctx"></div>
<div class="modal" id="modal"><button class="x" id="modalX">Tutup</button><img id="modalImg" alt="Pratinjau"><video id="modalVid" controls playsinline preload="auto" style="display:none"></video></div>
<div class="modal" id="dialogWrap"><div class="dialog" id="dialog"></div></div>
<div id="dropOverlay">Lepaskan untuk upload</div>
<div id="queue"></div>
<div id="toasts"></div>
<input id="fileInput" type="file" multiple>
<script>
const $=id=>document.getElementById(id);
const BACKUP=${BACKUP ? 'true' : 'false'};
const API=BACKUP?'/backup':'/drive';
let pass='',allFiles=[],allFolders=[],view='drive',backupFolder='backup',curFolder=BACKUP?backupFolder:'__all__',gridView=true;
let selected=new Set(),detailId=null,totalSize=0;
const VIEWS=BACKUP?{drive:['▦','Backup'],recent:['🕘','Terbaru'],storage:['💾','Penyimpanan']}
  :{drive:['▦','Drive Saya'],recent:['🕘','Terbaru'],fav:['⭐','Favorit'],storage:['💾','Penyimpanan'],trash:['🗑','Sampah']};
const headers=()=>BACKUP?{authorization:'Bearer '+pass}:{'x-tgdrive-passphrase':pass};
const fmt=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':n<1073741824?(n/1048576).toFixed(1)+' MB':(n/1073741824).toFixed(2)+' GB';
const extOf=n=>(n.split('.').pop()||'').toLowerCase();
const IMG=['png','jpg','jpeg','gif','webp','avif','bmp'];
const VID=['mp4','m4v','mov','webm'];
const isImg=f=>IMG.includes(extOf(f.name))&&f.size<=25*1048576;
const isVid=f=>VID.includes(extOf(f.name));
const KINDS={img:['Gambar','#7c3aed'],vid:['Video','#dc2626'],aud:['Audio','#db2777'],doc:['Dokumen','#2563eb'],zip:['Arsip','#d97706'],code:['Kode','#059669'],file:['File','#475569']};
function kindOf(name){const e=extOf(name);
  if(IMG.includes(e)||e==='svg')return KINDS.img;
  if(['mp4','mkv','mov','webm','avi'].includes(e))return KINDS.vid;
  if(['mp3','wav','ogg','m4a','flac'].includes(e))return KINDS.aud;
  if(['pdf','doc','docx','xls','xlsx','ppt','pptx','txt','md','csv','rtf','odt'].includes(e))return KINDS.doc;
  if(['zip','rar','7z','tar','gz','xz'].includes(e))return KINDS.zip;
  if(['js','ts','py','json','html','css','sh','go','rs','java','c','cpp'].includes(e))return KINDS.code;
  return KINDS.file;}
function toast(t,err){const d=document.createElement('div');d.className='toast'+(err?' err':'');d.textContent=t;
  $('toasts').appendChild(d);setTimeout(()=>d.remove(),3600);}
async function api(path,body){
  const r=await fetch(path,{method:'POST',headers:{...headers(),'content-type':'application/json'},body:JSON.stringify(body)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok||!d.ok)throw new Error(d.error||'Permintaan gagal.');
  return d;}
async function refresh(keep){
  const r=await fetch(API+'/list',{headers:headers()});
  const d=await r.json().catch(()=>({}));
  if(!r.ok||!d.ok)throw new Error(d.error||'Gagal membuka daftar file.');
  allFiles=d.files;if(BACKUP&&d.folder){backupFolder=d.folder;curFolder=backupFolder;}allFolders=BACKUP?[backupFolder]:(d.folders||[]);totalSize=d.totalSize;
  selected=new Set([...selected].filter(id=>allFiles.some(f=>f.id===id)));
  $('gate').classList.add('hidden');$('app').classList.remove('hidden');
  renderAll();
  if(!keep){const m=/#file=([^&]+)/.exec(location.hash);
    if(m){const f=allFiles.find(x=>x.id===decodeURIComponent(m[1]));if(f)openDetail(f);}}
}
const active=()=>allFiles.filter(f=>!f.trashedAt);
const trashed=()=>allFiles.filter(f=>f.trashedAt);
function folderCount(f){return active().filter(x=>(x.folder||'')===f).length}
function visibleFiles(){
  const q=$('search').value.trim().toLowerCase();
  let list;
  if(view==='trash')list=trashed();
  else if(view==='fav')list=active().filter(f=>f.favorite);
  else if(view==='recent')list=active().slice().sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).slice(0,60);
  else list=active().filter(f=>curFolder==='__all__'||(f.folder||'')===curFolder);
  if(q)list=list.filter(f=>f.name.toLowerCase().includes(q));
  if(view!=='recent'){const by={
    'date-desc':(a,b)=>new Date(b.createdAt)-new Date(a.createdAt),
    'date-asc':(a,b)=>new Date(a.createdAt)-new Date(b.createdAt),
    'name-asc':(a,b)=>a.name.localeCompare(b.name),
    'name-desc':(a,b)=>b.name.localeCompare(a.name),
    'size-desc':(a,b)=>b.size-a.size,'size-asc':(a,b)=>a.size-b.size}[$('sort').value];
    list=list.slice().sort(by);}
  return list;
}
function renderAll(){renderNav();renderCrumbs();renderBulk();renderContent();renderBottom();
  const pct=Math.min(100,totalSize/(2*1073741824)*100);
  $('sideCapFill').style.width=Math.max(pct,1.5)+'%';
  $('sideCapText').textContent=fmt(totalSize)+' terpakai · '+active().length+' file · kapasitas channel tidak dibatasi kuota total';
  if(detailId){const f=allFiles.find(x=>x.id===detailId);if(f)openDetail(f,true);else closeDetail();}}
function renderNav(){
  const nav=$('nav');nav.textContent='';
  const counts={drive:active().length,recent:'',fav:active().filter(f=>f.favorite).length,storage:'',trash:trashed().length};
  for(const key of Object.keys(VIEWS)){
    const b=document.createElement('button');b.className='navItem'+(view===key?' on':'');
    b.innerHTML='<span class="ic"></span><span></span>';
    b.children[0].textContent=VIEWS[key][0];b.children[1].textContent=VIEWS[key][1];
    if(counts[key]!==''){const c=document.createElement('span');c.className='c';c.textContent=counts[key];b.appendChild(c);}
    b.onclick=()=>{view=key;if(key==='drive')curFolder=BACKUP?backupFolder:'__all__';selected.clear();renderAll();};
    nav.appendChild(b);}
  const sf=$('sideFolders');sf.textContent='';
  const mk=(key,label,count)=>{
    const b=document.createElement('button');b.className='navItem'+(view==='drive'&&curFolder===key?' on':'');
    b.innerHTML='<span class="ic">📁</span><span></span>';
    b.children[1].textContent=label;
    const c=document.createElement('span');c.className='c';c.textContent=count;b.appendChild(c);
    b.onclick=()=>{view='drive';curFolder=key;selected.clear();renderAll();};
    sf.appendChild(b);};
  if(BACKUP)mk(backupFolder,'Backup',folderCount(backupFolder));
  else{mk('','Tanpa folder',folderCount(''));
    for(const f of allFolders)mk(f,f,folderCount(f));}
}
function renderCrumbs(){
  const c=$('crumbs');c.textContent='';
  const root=document.createElement('button');root.textContent=VIEWS[view][1];
  root.onclick=()=>{if(view==='drive'){curFolder=BACKUP?backupFolder:'__all__';renderAll();}};
  c.appendChild(root);
  if(view==='drive'&&curFolder!=='__all__'&&!BACKUP){
    const sep=document.createElement('span');sep.className='sep';sep.textContent='›';c.appendChild(sep);
    const cur=document.createElement('span');cur.className='cur';
    cur.textContent=curFolder===''?'Tanpa folder':curFolder;c.appendChild(cur);}
}
function renderBottom(){
  const nav=$('bottomNav');nav.textContent='';
  const items=BACKUP?[['drive','▦','Backup'],['recent','🕘','Terbaru'],['upload','＋',''],['storage','💾','Simpan'],['lock','🔒','Kunci']]
    :[['drive','▦','Drive'],['recent','🕘','Terbaru'],['upload','＋',''],['fav','⭐','Favorit'],['trash','🗑','Sampah']];
  for(const [key,ic,label] of items){
    const b=document.createElement('button');
    if(key==='upload'){const l=document.createElement('label');l.htmlFor='fileInput';
      l.innerHTML='<span class="fab">＋</span>';l.title='Upload file';nav.appendChild(l);continue;}
    else if(key==='lock'){b.innerHTML='<span style="font-size:18px">🔒</span><span>Kunci</span>';b.onclick=()=>$('lockBtn').click();}
    else{b.className=view===key?'on':'';
      b.innerHTML='<span style="font-size:18px"></span><span></span>';
      b.children[0].textContent=ic;b.children[1].textContent=label;
      b.onclick=()=>{view=key;if(key==='drive')curFolder=BACKUP?backupFolder:'__all__';selected.clear();renderAll();};}
    nav.appendChild(b);}
}
function badge(name){const k=kindOf(name);const d=document.createElement('div');d.className='badge';
  d.style.background=k[1];d.textContent=(extOf(name)||k[0]).toUpperCase().slice(0,5);d.title=k[0];return d;}
const ptCache=new Map();
async function previewUrl(f,thumb){
  let e=ptCache.get(f.id);
  if(!e||e.exp<Date.now()+30000){
    const d=await api(API+'/preview-token',{id:f.id});
    e={token:d.token,exp:Date.now()+9*60*1000};ptCache.set(f.id,e);}
  return API+'/download?inline=1'+(thumb?'&thumb=1':'')+'&id='+encodeURIComponent(f.id)+'&pt='+encodeURIComponent(e.token);}
async function openPreview(f){
  const img=$('modalImg'),vid=$('modalVid');
  try{
    const u=await previewUrl(f,false);
    if(isVid(f)){img.style.display='none';img.removeAttribute('src');
      vid.style.display='block';vid.src=u;$('modal').classList.add('on');
      vid.play().catch(()=>{});}
    else{vid.pause();vid.removeAttribute('src');vid.style.display='none';
      img.style.display='block';img.src=u;$('modal').classList.add('on');}
  }catch(e){toast(e.message,true);}}
function closeModal(){const v=$('modalVid');v.pause();v.removeAttribute('src');v.load();
  $('modal').classList.remove('on');}
const thumbIO=new IntersectionObserver(es=>{for(const e of es){if(e.isIntersecting){
  thumbIO.unobserve(e.target);e.target._load&&e.target._load();}}},{rootMargin:'300px'});
function thumb(f){
  const t=document.createElement('div');t.className='thumb';
  if(isImg(f)||isVid(f)){
    t.appendChild(badge(f.name));
    t._load=async()=>{try{const u=await previewUrl(f,isImg(f));
      if(isVid(f)){const v=document.createElement('video');
        v.muted=true;v.playsInline=true;v.preload='metadata';v.src=u+'#t=0.1';
        const ic=document.createElement('div');ic.className='playIc';ic.textContent='▶';
        t.textContent='';t.appendChild(v);t.appendChild(ic);}
      else{const img=document.createElement('img');img.alt=f.name;img.src=u;
        img.onload=()=>{t.textContent='';t.appendChild(img);};}
    }catch{}};
    thumbIO.observe(t);
    t.onclick=e=>{e.stopPropagation();openPreview(f);};
  }else{t.appendChild(badge(f.name));t.onclick=e=>{e.stopPropagation();openDetail(f);};}
  return t;
}
function checkBtn(f){
  const b=document.createElement('button');b.className='check';b.textContent=selected.has(f.id)?'✓':'';
  b.title='Pilih file';
  b.onclick=e=>{e.stopPropagation();
    selected.has(f.id)?selected.delete(f.id):selected.add(f.id);renderBulk();renderContent();};
  return b;
}
function fileCard(f){
  const card=document.createElement('div');card.className='fcard'+(selected.has(f.id)?' sel':'');
  card.appendChild(checkBtn(f));
  if(f.favorite){const s=document.createElement('button');s.className='star';s.textContent='⭐';s.title='Favorit';
    s.onclick=e=>{e.stopPropagation();toggleFav(f);};card.appendChild(s);}
  const dots=document.createElement('button');dots.className='dots';dots.textContent='⋯';
  dots.onclick=e=>{e.stopPropagation();openCtx(f,e.clientX,e.clientY);};card.appendChild(dots);
  card.appendChild(thumb(f));
  const body=document.createElement('div');body.className='fbody';
  const n=document.createElement('div');n.className='fname';n.textContent=f.name;body.appendChild(n);
  const m=document.createElement('div');m.className='fmeta';
  m.textContent=fmt(f.size)+' · '+new Date(f.createdAt).toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'})
    +(f.folder?' · 📁 '+f.folder:'');
  body.appendChild(m);card.appendChild(body);
  card.onclick=()=>openDetail(f);
  card.oncontextmenu=e=>{e.preventDefault();openCtx(f,e.clientX,e.clientY);};
  return card;
}
function fileRow(f){
  const row=document.createElement('div');row.className='lrow'+(selected.has(f.id)?' sel':'');
  row.appendChild(checkBtn(f));row.appendChild(thumb(f));
  const n=document.createElement('div');n.className='fname';
  n.textContent=(f.favorite?'⭐ ':'')+f.name;row.appendChild(n);
  const c1=document.createElement('div');c1.className='cell';c1.textContent=fmt(f.size);row.appendChild(c1);
  const c2=document.createElement('div');c2.className='cell';
  c2.textContent=new Date(f.createdAt).toLocaleString('id-ID',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
  row.appendChild(c2);
  const c3=document.createElement('div');c3.className='cell';c3.textContent=f.folder||'—';row.appendChild(c3);
  const dots=document.createElement('button');dots.className='dots';dots.textContent='⋯';
  dots.onclick=e=>{e.stopPropagation();openCtx(f,e.clientX,e.clientY);};row.appendChild(dots);
  row.onclick=()=>openDetail(f);
  row.oncontextmenu=e=>{e.preventDefault();openCtx(f,e.clientX,e.clientY);};
  return row;
}
function emptyState(icon,title,sub){
  const e=document.createElement('div');e.className='empty';
  e.innerHTML='<div class="big"></div><b></b><div></div>';
  e.children[0].textContent=icon;e.children[1].textContent=title;e.children[2].textContent=sub;return e;
}
function renderContent(){
  const box=$('content');box.textContent='';
  if(view==='storage')return renderStorage(box);
  if(view==='drive'&&(curFolder==='__all__'||BACKUP)&&!$('search').value.trim()){
    const h=document.createElement('div');h.className='secH';h.textContent='Folder';box.appendChild(h);
    const fg=document.createElement('div');fg.className='folderGrid';
    const mkFolder=(key,label)=>{
      const b=document.createElement('button');b.className='folderCard';
      b.innerHTML='<span class="fic">📁</span><span><b></b><small></small></span>';
      b.querySelector('b').textContent=label;
      b.querySelector('small').textContent=folderCount(key)+' file';
      b.onclick=()=>{curFolder=key;selected.clear();renderAll();};
      fg.appendChild(b);};
    if(BACKUP)mkFolder(backupFolder,'Backup');
    else{mkFolder('','Tanpa folder');
      for(const f of allFolders)mkFolder(f,f);
      const add=document.createElement('button');add.className='folderCard';
      add.innerHTML='<span class="fic">➕</span><span><b>Folder baru</b><small>Buat folder</small></span>';
      add.onclick=newFolder;fg.appendChild(add);}
    box.appendChild(fg);
  }
  const list=visibleFiles();
  const h=document.createElement('div');h.className='secH';
  h.textContent=view==='trash'?'File di sampah — hapus permanen tidak bisa dibatalkan'
    :view==='fav'?'File favorit':view==='recent'?'Terbaru di-upload':'File';
  box.appendChild(h);
  if(view==='trash'&&list.length){
    const row=document.createElement('div');row.style.marginBottom='13px';
    const b=document.createElement('button');b.className='chipBtn danger';b.textContent='🗑 Kosongkan sampah';
    b.onclick=()=>confirmDialog('Kosongkan sampah?',
      list.length+' file dihapus permanen dari Telegram. Tidak bisa dibatalkan.',true,async()=>{
        for(const f of list)await api(API+'/delete',{id:f.id});
        selected.clear();toast('Sampah dikosongkan.');await refresh(true);});
    row.appendChild(b);box.appendChild(row);
  }
  if(!list.length){
    box.appendChild(view==='trash'?emptyState('🗑','Sampah kosong','File yang dibuang muncul di sini sebelum dihapus permanen.')
      :view==='fav'?emptyState('⭐','Belum ada favorit','Klik bintang atau menu ⋯ pada file untuk menandai favorit.')
      :emptyState('📂','Belum ada file',BACKUP?'Tarik file ke mana saja di halaman ini, atau klik tombol Baru. Jangan hapus sumber sebelum SHA-256 cocok dan pemilik konfirmasi.':'Tarik file ke mana saja di halaman ini, atau klik tombol Baru.'));
    return;
  }
  if(gridView){
    const g=document.createElement('div');g.className='grid';
    for(const f of list)g.appendChild(fileCard(f));
    box.appendChild(g);
  }else{
    const head=document.createElement('div');head.className='lhead';
    head.innerHTML='<span></span><span></span><span>Nama</span><span>Ukuran</span><span>Tanggal</span><span>Folder</span><span></span>';
    box.appendChild(head);
    const g=document.createElement('div');g.className='listview';
    for(const f of list)g.appendChild(fileRow(f));
    box.appendChild(g);
  }
}
function renderStorage(box){
  const stats=document.createElement('div');stats.className='stats';
  const pct=Math.min(100,totalSize/(2*1073741824)*100);
  const cards=[
    [fmt(totalSize),'Total terpakai','<div class="capbar"><i style="width:'+Math.max(pct,1.5)+'%"></i></div>'],
    [String(active().length),'Total file',''],
    [String(allFolders.length),'Folder',''],
    ['2 GB','Maks per file','']];
  for(const [n,l,extra] of cards){
    const s=document.createElement('div');s.className='stat';
    s.innerHTML='<div class="n"></div><div class="l"></div>'+extra;
    s.children[0].textContent=n;s.children[1].textContent=l;stats.appendChild(s);}
  box.appendChild(stats);
  const note=document.createElement('p');
  note.style.cssText='color:var(--muted);font-size:13px;margin-top:12px;line-height:1.6';
  note.textContent=BACKUP?'Folder backup saja. Kapasitas channel Telegram tidak dibatasi kuota total — bar di atas hanya porsi dari 2 GB sebagai patokan. Satu file maks 2 GB lewat URL deployment langsung; lewat proxy/CDN batas upload bisa lebih kecil.'
    :'Kapasitas channel Telegram tidak dibatasi kuota total — bar di atas hanya porsi dari 2 GB sebagai patokan. Satu file maks 2 GB; lewat proxy/CDN batas upload bisa lebih kecil, file besar pakai URL deployment langsung.';
  box.appendChild(note);
  const byKind={};
  for(const f of active()){const k=kindOf(f.name);byKind[k[0]]=byKind[k[0]]||{size:0,count:0,color:k[1]};
    byKind[k[0]].size+=f.size;byKind[k[0]].count++;}
  const h=document.createElement('div');h.className='secH';h.textContent='Berdasarkan jenis';box.appendChild(h);
  const kinds=Object.entries(byKind).sort((a,b)=>b[1].size-a[1].size);
  if(!kinds.length)box.appendChild(emptyState('💾','Belum ada file','Upload file pertama dari tombol Baru.'));
  for(const [label,v] of kinds){
    const r=document.createElement('div');r.className='typeRow';
    r.innerHTML='<b style="min-width:92px"></b><div class="bar"><i></i></div><span style="color:var(--muted);font-size:13px;white-space:nowrap"></span>';
    r.querySelector('b').textContent=label;
    const fill=r.querySelector('.bar i');fill.style.background=v.color;
    fill.style.width=(totalSize?Math.max(2,v.size/totalSize*100):0)+'%';
    r.querySelector('span').textContent=v.count+' file · '+fmt(v.size);
    box.appendChild(r);}
  const big=active().slice().sort((a,b)=>b.size-a.size).slice(0,8);
  if(big.length){
    const h2=document.createElement('div');h2.className='secH';h2.textContent='File terbesar';box.appendChild(h2);
    const g=document.createElement('div');g.className='listview';
    for(const f of big)g.appendChild(fileRow(f));
    box.appendChild(g);}
}
function renderBulk(){
  const bar=$('bulkBar');bar.textContent='';
  bar.className=selected.size?'on':'';
  if(!selected.size)return;
  const files=allFiles.filter(f=>selected.has(f.id));
  const b=document.createElement('b');b.textContent=selected.size+' dipilih';bar.appendChild(b);
  const mk=(label,fn,danger)=>{
    const btn=document.createElement('button');btn.className='chipBtn'+(danger?' danger':'');
    btn.textContent=label;btn.onclick=fn;bar.appendChild(btn);return btn;};
  mk('Pilih semua',()=>{visibleFiles().forEach(f=>selected.add(f.id));renderBulk();renderContent();});
  mk('⬇ Unduh',async()=>{for(const f of files)await downloadFile(f);});
  if(BACKUP){
    mk('Hapus permanen',()=>confirmDialog('Hapus permanen?',
      files.length+' file dihapus permanen dari folder backup. Tidak bisa dibatalkan.',true,async()=>{
        for(const f of files)await api(API+'/delete',{id:f.id});
        selected.clear();toast('Terhapus permanen.');await refresh(true);}),true);
  }else if(view==='trash'){
    mk('↩ Pulihkan',async()=>{for(const f of files)await api('/drive/update',{id:f.id,trashed:false});
      selected.clear();toast('Dipulihkan.');await refresh(true);});
    mk('Hapus permanen',()=>confirmDialog('Hapus permanen?',
      files.length+' file dihapus permanen. Tidak bisa dibatalkan.',true,async()=>{
        for(const f of files)await api(API+'/delete',{id:f.id});
        selected.clear();toast('Terhapus permanen.');await refresh(true);}),true);
  }else{
    mk('⭐ Favorit',async()=>{for(const f of files)await api('/drive/update',{id:f.id,favorite:true});
      toast('Ditandai favorit.');await refresh(true);});
    const mv=document.createElement('select');
    mv.innerHTML='<option value="__keep__">Pindah ke…</option><option value="">Tanpa folder</option>';
    for(const fo of allFolders){const o=document.createElement('option');o.value=fo;o.textContent=fo;mv.appendChild(o);}
    mv.onchange=async()=>{if(mv.value==='__keep__')return;
      for(const f of files)await api('/drive/move',{id:f.id,folder:mv.value});
      selected.clear();toast('Dipindah.');await refresh(true);};
    bar.appendChild(mv);
    mk('🗑 Ke sampah',async()=>{for(const f of files)await api('/drive/update',{id:f.id,trashed:true});
      selected.clear();toast('Dipindah ke sampah.');await refresh(true);},true);
  }
  mk('✕ Batal',()=>{selected.clear();renderBulk();renderContent();});
}
async function downloadFile(f){
  toast('Mengunduh '+f.name+'…');
  try{
    const r=await fetch(API+'/download?id='+encodeURIComponent(f.id),{headers:headers()});
    if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||'Unduh gagal.');}
    const blob=await r.blob();const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=f.name;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    toast('Unduh selesai: '+f.name);
  }catch(e){toast(e.message,true);}
}
async function toggleFav(f){
  try{await api('/drive/update',{id:f.id,favorite:!f.favorite});
    toast(f.favorite?'Favorit dilepas.':'Ditandai favorit ⭐');await refresh(true);}
  catch(e){toast(e.message,true);}
}
function copyLink(f){
  const link=location.origin+location.pathname+'#file='+encodeURIComponent(f.id);
  const done=()=>toast(BACKUP?'Link disalin — tetap butuh token backup untuk membuka.':'Link disalin — tetap butuh passphrase untuk membuka.');
  if(navigator.clipboard&&navigator.clipboard.writeText)
    navigator.clipboard.writeText(link).then(done).catch(()=>prompt('Salin link ini:',link));
  else prompt('Salin link ini:',link);
}
function openDialog(html){$('dialog').innerHTML=html;$('dialogWrap').classList.add('on');}
function closeDialog(){$('dialogWrap').classList.remove('on');}
function textDialog(title,value,okLabel,fn){
  openDialog('<h3></h3><input id="dlgInput"><div class="row"><button class="cancel">Batal</button><button class="ok"></button></div>');
  $('dialog').querySelector('h3').textContent=title;
  $('dialog').querySelector('.ok').textContent=okLabel;
  const input=$('dlgInput');input.value=value;input.focus();input.select();
  $('dialog').querySelector('.cancel').onclick=closeDialog;
  const go=async()=>{const v=input.value.trim();if(!v)return;closeDialog();
    try{await fn(v);}catch(e){toast(e.message,true);}};
  $('dialog').querySelector('.ok').onclick=go;
  input.onkeydown=e=>{if(e.key==='Enter')go();if(e.key==='Escape')closeDialog();};
}
function confirmDialog(title,body,danger,fn){
  openDialog('<h3></h3><p></p><div class="row"><button class="cancel">Batal</button><button class="ok'+(danger?' danger':'')+'">Ya, lanjutkan</button></div>');
  $('dialog').querySelector('h3').textContent=title;
  $('dialog').querySelector('p').textContent=body;
  $('dialog').querySelector('.cancel').onclick=closeDialog;
  $('dialog').querySelector('.ok').onclick=async()=>{closeDialog();
    try{await fn();}catch(e){toast(e.message,true);}};
}
function renameFile(f){
  textDialog('Ganti nama file',f.name,'Simpan',async v=>{
    await api('/drive/update',{id:f.id,name:v});toast('Nama diganti.');await refresh(true);});
}
function newFolder(){
  textDialog('Folder baru','','Buat folder',async v=>{
    const d=await api('/drive/folder',{folder:v});
    view='drive';curFolder=d.folder;toast('Folder dibuat: '+d.folder);await refresh(true);});
}
async function trashFile(f,permanent){
  if(permanent){
    confirmDialog('Hapus permanen?','"'+f.name+'" dihapus permanen '+(BACKUP?'dari folder backup':'dari Telegram')+'. Tidak bisa dibatalkan.',true,async()=>{
      await api(API+'/delete',{id:f.id});selected.delete(f.id);
      if(detailId===f.id)closeDetail();toast('Terhapus permanen.');await refresh(true);});
  }else{
    try{await api('/drive/update',{id:f.id,trashed:true});
      selected.delete(f.id);if(detailId===f.id)closeDetail();
      toast('Dipindah ke sampah.');await refresh(true);}
    catch(e){toast(e.message,true);}
  }
}
async function restoreFile(f){
  try{await api('/drive/update',{id:f.id,trashed:false});
    toast('Dipulihkan.');await refresh(true);}catch(e){toast(e.message,true);}
}
function openCtx(f,x,y){
  const ctx=$('ctx');ctx.textContent='';
  const mk=(label,fn,danger)=>{
    const b=document.createElement('button');if(danger)b.className='danger';
    b.textContent=label;b.onclick=()=>{closeCtx();fn();};ctx.appendChild(b);return b;};
  const hr=()=>ctx.appendChild(document.createElement('hr'));
  if(isImg(f)||isVid(f))
    mk(isVid(f)?'▶ Putar video':'👁 Pratinjau',()=>openPreview(f));
  mk('⬇ Unduh',()=>downloadFile(f));
  mk('ℹ Detail',()=>openDetail(f));
  if(BACKUP){hr();mk('🔗 Salin link',()=>copyLink(f));
    hr();mk('🗑 Hapus permanen',()=>trashFile(f,true),true);
    ctx.classList.add('on');
    const r=ctx.getBoundingClientRect();
    ctx.style.left=Math.min(x,innerWidth-r.width-12)+'px';
    ctx.style.top=Math.min(y,innerHeight-r.height-12)+'px';
    return;}
  hr();
  mk('✏ Ganti nama',()=>renameFile(f));
  mk(f.favorite?'☆ Lepas favorit':'⭐ Tandai favorit',()=>toggleFav(f));
  mk('🔗 Salin link',()=>copyLink(f));
  if(!f.trashedAt){
    const h=document.createElement('div');h.className='subH';h.textContent='Pindah ke folder';ctx.appendChild(h);
    const targets=[['','Tanpa folder'],...allFolders.map(fo=>[fo,fo])];
    for(const [key,label] of targets){
      if((f.folder||'')===key)continue;
      mk('📁 '+label,async()=>{try{await api('/drive/move',{id:f.id,folder:key});
        toast('Dipindah ke '+label+'.');await refresh(true);}catch(e){toast(e.message,true);}});}
    hr();
    mk('🗑 Pindah ke sampah',()=>trashFile(f,false),true);
  }else{
    hr();
    mk('↩ Pulihkan',()=>restoreFile(f));
    mk('🗑 Hapus permanen',()=>trashFile(f,true),true);
  }
  ctx.classList.add('on');
  const r=ctx.getBoundingClientRect();
  ctx.style.left=Math.min(x,innerWidth-r.width-12)+'px';
  ctx.style.top=Math.min(y,innerHeight-r.height-12)+'px';
}
function closeCtx(){$('ctx').classList.remove('on');}
document.addEventListener('click',e=>{if(!$('ctx').contains(e.target))closeCtx();});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){closeCtx();closeDialog();closeModal();}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'&&document.activeElement.tagName!=='INPUT'){
    e.preventDefault();visibleFiles().forEach(f=>selected.add(f.id));renderBulk();renderContent();}
});
function closeDetail(){detailId=null;$('detail').classList.add('hidden');$('app').classList.remove('detailOpen');}
function openDetail(f,keep){
  detailId=f.id;
  const d=$('detail');d.classList.remove('hidden');$('app').classList.add('detailOpen');
  d.textContent='';
  const close=document.createElement('button');close.className='iconBtn';close.id='detailClose';
  close.textContent='✕';close.onclick=closeDetail;d.appendChild(close);
  const t=document.createElement('div');t.className='dthumb';
  if(isImg(f)||isVid(f)){
    t.appendChild(badge(f.name));t.style.cursor='pointer';
    previewUrl(f,isImg(f)).then(u=>{
      if(isVid(f)){const v=document.createElement('video');v.muted=true;v.playsInline=true;
        v.preload='metadata';v.src=u+'#t=0.1';
        const ic=document.createElement('div');ic.className='playIc';ic.textContent='▶';
        t.textContent='';t.appendChild(v);t.appendChild(ic);}
      else{const img=document.createElement('img');img.alt=f.name;img.src=u;
        img.onload=()=>{t.textContent='';t.appendChild(img);};}}).catch(()=>{});
    t.onclick=()=>openPreview(f);
  }else t.appendChild(badge(f.name));
  d.appendChild(t);
  const h=document.createElement('h2');h.textContent=f.name;d.appendChild(h);
  const rows=[
    ['Jenis',kindOf(f.name)[0]+' (.'+(extOf(f.name)||'—')+')'],
    ['Ukuran',fmt(f.size)],
    ['Folder',f.folder||'Tanpa folder'],
    ['Di-upload',new Date(f.createdAt).toLocaleString('id-ID')],
    ['Chunk terenkripsi',f.chunks+' × maks 8 MB'],
    ['SHA-256',(f.sha256||'').slice(0,16)+'…'],
    ['Status',f.trashedAt?'Di sampah sejak '+new Date(f.trashedAt).toLocaleDateString('id-ID'):'Aktif']];
  for(const [k,v] of rows){
    const r=document.createElement('div');r.className='drow';
    r.innerHTML='<span></span><b></b>';r.children[0].textContent=k;r.children[1].textContent=v;
    d.appendChild(r);}
  const acts=document.createElement('div');acts.className='dActions';
  const mk=(label,fn,cls)=>{
    const b=document.createElement('button');b.textContent=label;if(cls)b.className=cls;
    b.onclick=fn;acts.appendChild(b);};
  mk('⬇ Unduh',()=>downloadFile(f),'primary');
  if(BACKUP){mk('🔗 Salin link',()=>copyLink(f));
    mk('🗑 Hapus permanen',()=>trashFile(f,true),'danger');
    d.appendChild(acts);
    if(!keep&&innerWidth<=900)d.scrollIntoView({behavior:'smooth'});
    return;}
  mk('✏ Ganti nama',()=>renameFile(f));
  mk(f.favorite?'☆ Lepas favorit':'⭐ Favorit',()=>toggleFav(f));
  mk('🔗 Salin link',()=>copyLink(f));
  if(f.trashedAt){mk('↩ Pulihkan',()=>restoreFile(f));
    mk('🗑 Hapus permanen',()=>trashFile(f,true),'danger');}
  else mk('🗑 Ke sampah',()=>trashFile(f,false),'danger');
  d.appendChild(acts);
  if(!keep&&innerWidth<=900)d.scrollIntoView({behavior:'smooth'});
}
// --- upload: drag-drop di mana saja + tombol Baru, antrean progress ---
async function uploadFiles(files){
  if(!files.length)return;
  const folder=BACKUP?backupFolder:(view==='drive'&&curFolder!=='__all__'?curFolder:'');
  for(const f of files)await uploadOne(f,folder);
  await refresh(true).catch(()=>{});
}
function uploadOne(f,folder){
  return new Promise(resolve=>{
    const item=document.createElement('div');item.className='qitem';
    const label=document.createElement('div');
    label.textContent='Meng-upload '+f.name+' ('+fmt(f.size)+')… 0%';
    const bar=document.createElement('div');bar.className='bar';
    const fill=document.createElement('i');bar.appendChild(fill);
    item.appendChild(label);item.appendChild(bar);$('queue').appendChild(item);
    const xhr=new XMLHttpRequest();
    xhr.open('POST',API+'/upload?name='+encodeURIComponent(f.name)+(BACKUP?'':'&folder='+encodeURIComponent(folder)));
    if(BACKUP)xhr.setRequestHeader('authorization','Bearer '+pass);
    else xhr.setRequestHeader('x-tgdrive-passphrase',pass);
    const t0=Date.now();
    xhr.upload.onprogress=e=>{if(e.lengthComputable){
      const pct=Math.round(e.loaded/e.total*100);fill.style.width=pct+'%';
      const spd=e.loaded/Math.max(1,(Date.now()-t0)/1000);
      label.textContent='Meng-upload '+f.name+'… '+pct+'% · '+fmt(spd)+'/dtk';}};
    xhr.onload=()=>{let d={};try{d=JSON.parse(xhr.responseText);}catch{}
      if(xhr.status===200&&d.ok){fill.style.width='100%';label.textContent='✅ Selesai: '+f.name;
        toast(BACKUP?'BACKUP OK: '+f.name+' — cocokkan SHA-256 sebelum hapus sumber.':'Upload selesai: '+f.name);}
      else{label.textContent='❌ Gagal: '+f.name+' — '+(d.error||'upload gagal');
        toast(d.error||'Upload gagal.',true);}
      setTimeout(()=>item.remove(),6000);resolve();};
    xhr.onerror=()=>{label.textContent='❌ Gagal: '+f.name+' — koneksi putus';
      toast('Upload gagal: koneksi putus.',true);resolve();};
    xhr.send(f);
  });
}
$('fileInput').onchange=()=>{uploadFiles([...$('fileInput').files]);$('fileInput').value='';};
let dragDepth=0;
addEventListener('dragenter',e=>{e.preventDefault();dragDepth++;$('dropOverlay').classList.add('on');});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('dragleave',e=>{dragDepth--;if(dragDepth<=0){dragDepth=0;$('dropOverlay').classList.remove('on');}});
addEventListener('drop',e=>{e.preventDefault();dragDepth=0;$('dropOverlay').classList.remove('on');
  if(pass)uploadFiles([...e.dataTransfer.files]);});
if(!BACKUP)$('newBtn').onclick=e=>{
  e.stopPropagation();
  const ctx=$('ctx');ctx.textContent='';
  const up=document.createElement('label');up.htmlFor='fileInput';
  up.textContent='⬆ Upload file';
  up.style.cssText='display:flex;gap:10px;align-items:center;width:100%;text-align:left;padding:10px 12px;border-radius:9px;font-size:14px;font-weight:600;cursor:pointer';
  up.onclick=()=>closeCtx();ctx.appendChild(up);
  const b=document.createElement('button');b.textContent='📁 Folder baru';
  b.onclick=()=>{closeCtx();newFolder();};ctx.appendChild(b);
  ctx.classList.add('on');
  const r=e.currentTarget.getBoundingClientRect();
  ctx.style.left=r.left+'px';ctx.style.top=(r.bottom+8)+'px';
};
$('search').oninput=()=>{selected.clear();renderBulk();renderContent();};
$('sort').onchange=renderContent;
$('viewBtn').onclick=()=>{gridView=!gridView;$('viewBtn').textContent=gridView?'☰':'▦';renderContent();};
$('modalX').onclick=()=>closeModal();
$('modal').onclick=e=>{if(e.target===$('modal'))closeModal();};
$('dialogWrap').onclick=e=>{if(e.target===$('dialogWrap'))closeDialog();};
function applyTheme(t){
  document.documentElement.dataset.theme=t;
  try{localStorage.setItem('tgdrive-theme',t);}catch{}
  $('themeBtn').textContent=t==='dark'?'☀ Terang':'🌙 Gelap';
  $('themeBtnM').textContent=t==='dark'?'☀':'🌙';
}
const flipTheme=()=>applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
$('themeBtn').onclick=flipTheme;$('themeBtnM').onclick=flipTheme;
try{applyTheme(localStorage.getItem('tgdrive-theme')||'light');}catch{applyTheme('light');}
$('lockBtn').onclick=()=>{pass='';allFiles=[];allFolders=[];selected.clear();ptCache.clear();closeModal();closeDetail();
  $('content').textContent='';$('detail').textContent='';
  $('app').classList.add('hidden');$('gate').classList.remove('hidden');$('pass').value='';
  toast(BACKUP?'Terkunci. Token dibuang dari memori halaman.':'Drive dikunci.');};
async function openDrive(){
  pass=$('pass').value.trim();$('open').disabled=true;$('gateErr').textContent='';
  try{await refresh();$('pass').value='';
    toast(BACKUP?'Login backup berhasil. Hanya folder backup yang tampil.':'Drive terbuka.');}
  catch(e){pass='';$('gateErr').textContent=e.message;}
  finally{$('open').disabled=false;}
}
$('open').onclick=openDrive;
$('pass').addEventListener('keydown',e=>{if(e.key==='Enter')openDrive();});
</script></body></html>`;
}
