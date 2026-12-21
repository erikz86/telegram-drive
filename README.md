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
- Backend hanya channel privat. Tidak ada telemetri, tidak ada server pihak
  ketiga; jaringan keluar hanya Telegram.

## Pakai

```bash
npm test                                   # uji lokal, tanpa login Telegram
TGDRIVE_PASSPHRASE='...' node src/cli.js demo <file>
npm install telegram                       # hanya bila mau backend Telegram
```

Backend Telegram (`src/telegram.js`) memakai GramJS dengan kredensial
pengguna sendiri; login pertama dilakukan pengguna sendiri, sesi hasil
login langsung disegel passphrase.

## Status

Inti chunking + enkripsi + manifest teruji lokal. Backend Telegram belum
diuji live dengan akun sungguhan — uji bertahap dengan akun cadangan dan
file tidak sensitif dulu.

Lisensi MIT.
