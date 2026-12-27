# Backup terpisah ke telegram-drive

Token backup terpisah dari passphrase pemilik dan hanya berlaku di satu
folder tetap yang ditentukan server. Token tidak ditulis di repo, script,
chat, atau log.

## Batas akses

- Token hanya bisa upload, list, download, preview, dan delete file di
  folder tetapnya. Token tidak bisa membuka file folder lain, memindah
  file, mengubah folder, atau login Telegram.
- Tanpa token atau token salah: `401`. Percobaan salah berulang: `429`.
- File tetap terenkripsi AES-256-GCM per chunk di channel privat Telegram.
- Cabut akses dengan mengganti/menghapus `TGDRIVE_BACKUP_TOKEN` di
  environment server; token lama langsung tidak berlaku.

Halaman browser scope backup: `GET /backup-ui` (login token backup,
hanya folder tetapnya yang tampil).

## Endpoint

Base URL adalah URL deployment milik operator.

| Aksi | Endpoint | Auth |
|---|---|---|
| List | `GET /backup/list` | `Authorization: Bearer <token>` |
| Upload | `POST /backup/upload?name=<nama-file>` (raw body) | sama |
| Download | `GET /backup/download?id=<id dari list>` | sama |
| Preview token | `POST /backup/preview-token` JSON `{"id":"..."}` | sama |
| Delete | `POST /backup/delete` JSON `{"id":"..."}` | sama |

Maks 2 GB per file. Satu upload/delete sekali jalan; `409` berarti tunggu
transfer lain selesai lalu ulangi.

## Script backup

Simpan token di environment atau file `.env` mode `600` milik operator,
lalu jalankan:

```bash
TGDRIVE_BASE='https://deployment-operator.example' \
TGDRIVE_BACKUP_TOKEN='...' \
./scripts/backup-to-tgdrive.sh /path/folder label
```

Script mengarsipkan folder sambil mengecualikan pola secret umum
(`.env`, key, session, token, credentials), upload arsip, lalu
memverifikasi SHA-256 dari respons server. Operator tetap wajib memeriksa
isi arsip: jangan backup seed/private key/password/token, terenkripsi
sekalipun. Ini backup tambahan, bukan satu-satunya salinan.
