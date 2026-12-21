import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Drive, MemoryBackend } from '../src/drive.js';
import { sealSecret, openSecret } from '../src/crypto.js';

const PASS = 'passphrase-uji-123';

test('round-trip multi-chunk terenkripsi', async () => {
  const data = randomBytes(2500);
  const drive = new Drive(new MemoryBackend(), { chunkSize: 1000 });
  const manifest = await drive.upload('uji.bin', data, PASS);
  assert.equal(manifest.chunks.length, 3);
  assert.ok(!JSON.stringify(manifest).includes(data.toString('base64').slice(0, 40)));
  assert.deepEqual(await drive.download(manifest, PASS), data);
});

test('file kosong dan passphrase salah ditolak', async () => {
  const drive = new Drive(new MemoryBackend(), { chunkSize: 1000 });
  const manifest = await drive.upload('kosong', Buffer.alloc(0), PASS);
  assert.equal((await drive.download(manifest, PASS)).length, 0);
  await assert.rejects(() => drive.download(manifest, 'passphrase-salah-999'));
});

test('secret tersegel, bukan teks biasa', () => {
  const sealed = sealSecret('sesi-telegram-rahasia', PASS);
  assert.ok(!sealed.includes('rahasia'));
  assert.equal(openSecret(sealed, PASS), 'sesi-telegram-rahasia');
  assert.throws(() => openSecret(sealed, 'passphrase-salah-999'));
});

test('chunk di atas batas Telegram ditolak', () => {
  assert.throws(() => new Drive(new MemoryBackend(), { chunkSize: 3 * 1024 ** 3 }));
});
