# telegram-drive

Storage file terenkripsi memakai channel privat Telegram sebagai backend,
ditulis bersih dari nol (clean-room). Bukan fork, tidak menyalin source
aplikasi sejenis mana pun.

## Peringatan — baca dulu

- **Bukan produk resmi Telegram.** Telegram tidak merilis drive dan tidak
  menjamin kuota berapa pun. Klaim "1000 TB / 1 PB" dari aplikasi sejenis
  adalah marketing dari kata "unlimited", bukan kuota resmi.
- Batas nyata Telegram: total cloud tidak dibatasi kuota, tetapi **satu file
  maks 2 GB (gratis) / 4 GB (Premium)**. File besar dipecah 512 MiB di sini.
- Kecepatan upload terukur aplikasi sejenis hanya ~2–5 MB/s dan turun saat
  data menumpuk. Upload massal bisa kena FloodWait/pembatasan akun.
- **Pakai akun Telegram cadangan**, jangan akun utama. Akun hilang/diblokir
  atau channel terhapus = file hilang.
- **Jangan jadikan satu-satunya backup.** Simpan salinan asli di tempat lain.
- Jangan simpan seed/private key/password di sini, terenkripsi sekalipun.

## Keamanan yang diterapkan

- `api_id`/`api_hash` **milik pengguna sendiri** dari my.telegram.org,
  tidak tertanam di aplikasi.
- Sesi Telegram **disegel** (scrypt + AES-256-GCM) sebelum menyentuh disk,
  file mode 600 — tidak pernah teks biasa.
- Tiap file: kunci acak 32 byte, chunk AES-256-GCM, kunci file disegel
  passphrase pengguna, hash SHA-256 per chunk dan per file diverifikasi
  saat unduh.
- Backend hanya channel privat. Tidak ada telemetri; jaringan keluar server
  hanya ke Telegram.
- Dashboard memakai passphrase/token lewat header HTTPS, rate-limit per IP
  dan global, header keamanan + CSP, dan token preview HMAC berumur
  10 menit yang terikat satu file dan satu scope.
- Scope backup memakai token terpisah dan hanya bisa mengakses satu folder
  tetap; file folder lain tidak terlihat dan tidak bisa dihapus token itu.

## Pakai

```bash
npm ci
npm test                                   # uji lokal, tanpa login Telegram
TGDRIVE_PASSPHRASE='...' node src/cli.js demo <file>
npm start                                  # dashboard + API
```

Environment server: `TG_API_ID`, `TG_API_HASH`, `TGDRIVE_PASSPHRASE`
(minimal 12 karakter, pakai passphrase panjang acak), opsional
`TGDRIVE_BACKUP_TOKEN` (minimal 32 karakter), `TGDRIVE_DATA_DIR`, `PORT`.
Opsional: `TGDRIVE_BACKUP_FOLDER` (nama folder tetap scope backup,
default `backup`) dan `TGDRIVE_BACKUP_UI_PATH` (path halaman backup
tambahan, default `/backup-ui`) — berguna bila deployment lama sudah
memakai nama folder/path lain, tanpa mengubah data yang sudah ada.
Halaman backup generik ada di `/backup-ui`, panduan token di `BACKUP.md`.
Jangan commit `.env`, session, manifest, atau token apa pun.

Backend Telegram (`src/telegram.js`) memakai GramJS dengan kredensial
pengguna sendiri; login pertama dilakukan pengguna sendiri lewat halaman
login berpassphrase, sesi hasil login langsung disegel passphrase.
Dashboard mendukung thumbnail foto dan streaming video inline sesudah
auth; file non-media selalu diunduh sebagai attachment.

## Status

Chunking, enkripsi, manifest, dashboard, thumbnail, dan streaming video
sudah dipakai live oleh operator dengan akun cadangan. Tetap uji bertahap
dengan file tidak sensitif sebelum mempercayakan data penting.

Lisensi MIT.
