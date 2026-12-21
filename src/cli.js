#!/usr/bin/env node
// CLI: local round-trip demo without any Telegram login.
// Real Telegram use goes through src/telegram.js with the user's own
// api_id/api_hash and a spare account. See README warnings first.
import { readFileSync, writeFileSync } from 'node:fs';
import { Drive, MemoryBackend } from './drive.js';

const [cmd, file, out] = process.argv.slice(2);
const passphrase = process.env.TGDRIVE_PASSPHRASE;
if (!passphrase) { console.error('Set TGDRIVE_PASSPHRASE (min 12 karakter)'); process.exit(1); }

if (cmd === 'demo' && file) {
  const data = readFileSync(file);
  const drive = new Drive(new MemoryBackend(), { chunkSize: 1024 * 1024 });
  const manifest = await drive.upload(file.split('/').pop(), data, passphrase);
  const back = await drive.download(manifest, passphrase);
  if (!back.equals(data)) { console.error('GAGAL: hasil tidak identik'); process.exit(1); }
  writeFileSync(out ?? `${file}.manifest.json`, JSON.stringify(manifest, null, 2));
  console.log(`OK ${data.length} byte, ${manifest.chunks.length} chunk terenkripsi, hash cocok`);
} else {
  console.log('Pakai: TGDRIVE_PASSPHRASE=... node src/cli.js demo <file> [manifest.json]');
}
