#!/usr/bin/env bash
# Backup folder ke telegram-drive (folder tetap scope backup).
# Token TIDAK ada di script ini. Ambil dari environment / file .env mode 600:
#   TGDRIVE_BACKUP_TOKEN=...   (simpan di secret manager / .env sendiri, mode 600)
# Pakai:
#   TGDRIVE_BACKUP_TOKEN=... ./backup-to-tgdrive.sh <folder> [label]
# Contoh:
#   ./backup-to-tgdrive.sh ~/workspace my-workspace
set -euo pipefail

SRC="${1:?pakai: backup-to-tgdrive.sh <folder> [label]}"
LABEL="${2:-backup}"
LABEL="$(printf %s "$LABEL" | tr -cd 'A-Za-z0-9._-' | cut -c1-40)"
[ -n "$LABEL" ] || LABEL=backup
BASE="${TGDRIVE_BASE:?TGDRIVE_BASE belum diisi (URL deployment operator)}"
case "$BASE" in https://*) ;; *) echo "TGDRIVE_BASE wajib https" >&2; exit 1;; esac
: "${TGDRIVE_BACKUP_TOKEN:?TGDRIVE_BACKUP_TOKEN belum diisi (dari Vault/.env operator)}"
[ -d "$SRC" ] || { echo "folder tidak ada: $SRC" >&2; exit 1; }

STAMP="$(date +%Y%m%d-%H%M%S)"
NAME="backup-${LABEL}-${STAMP}.tar.gz"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Kecualikan secret & sampah: backup data operator, bukan kredensial.
tar -czf "$TMP/$NAME" \
  --exclude='.env' --exclude='.env.*' --exclude='*.pem' --exclude='*.key' \
  --exclude='id_rsa*' --exclude='*.session.json' --exclude='*.sealed.json' \
  --exclude='node_modules' --exclude='.git' --exclude='__pycache__' \
  --exclude='*.token' --exclude='credentials*' --exclude='*secret*' \
  --exclude='files.json' --exclude='channel.json' --exclude='test-run-once.json' \
  --exclude='.backup-token*' --exclude='.envrc' \
  -C "$(dirname "$SRC")" "$(basename "$SRC")"

SHA="$(sha256sum "$TMP/$NAME" | cut -d' ' -f1)"
SIZE="$(stat -c%s "$TMP/$NAME")"
echo "arsip: $NAME ($SIZE byte) sha256=$SHA"

RESP="$(curl -sS -X POST \
  -H "Authorization: Bearer $TGDRIVE_BACKUP_TOKEN" \
  --data-binary "@$TMP/$NAME" \
  "$BASE/backup/upload?name=$NAME")"
echo "respons: $RESP"
echo "$RESP" | grep -q '"ok":true' || { echo "UPLOAD GAGAL" >&2; exit 1; }
echo "$RESP" | grep -q "$SHA" || { echo "SHA TIDAK COCOK di respons server" >&2; exit 1; }
echo "BACKUP OK: $NAME sha256=$SHA"
