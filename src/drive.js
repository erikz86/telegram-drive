// Chunked, encrypted file store over any message backend.
// Telegram free accounts cap one file at 2 GB; default chunk 512 MiB,
// configurable down for tests. Manifest is JSON, stored as its own message.
import { encryptChunk, decryptChunk, sha256, newFileKey, sealSecret, openSecret } from './crypto.js';

export const DEFAULT_CHUNK = 512 * 1024 * 1024;

export class Drive {
  constructor(backend, { chunkSize = DEFAULT_CHUNK } = {}) {
    if (!backend?.put || !backend?.get) throw new Error('backend wajib put/get');
    if (chunkSize <= 0 || chunkSize > 1900 * 1024 * 1024) throw new Error('chunkSize di luar batas aman Telegram');
    this.backend = backend;
    this.chunkSize = chunkSize;
  }

  async upload(name, data, passphrase) {
    const fileKey = newFileKey();
    const chunks = [];
    for (let i = 0, off = 0; off < data.length || i === 0; i++, off += this.chunkSize) {
      const part = data.subarray(off, off + this.chunkSize);
      const enc = encryptChunk(part, fileKey);
      const payload = Buffer.concat([enc.iv, enc.tag, enc.body]);
      const id = await this.backend.put(`${name}.part${i}`, payload);
      chunks.push({ id, size: part.length, sha256: sha256(part) });
      if (off + this.chunkSize >= data.length) break;
    }
    const manifest = {
      version: 1, name, size: data.length, sha256: sha256(data),
      chunkSize: this.chunkSize, chunks,
      // File key sealed with user passphrase, never plaintext.
      sealedKey: sealSecret(fileKey.toString('base64'), passphrase),
      createdAt: new Date().toISOString(),
    };
    manifest.id = await this.backend.put(`${name}.manifest.json`, Buffer.from(JSON.stringify(manifest)));
    return manifest;
  }

  async download(manifest, passphrase) {
    const fileKey = Buffer.from(openSecret(manifest.sealedKey, passphrase), 'base64');
    const parts = [];
    for (const chunk of manifest.chunks) {
      const payload = await this.backend.get(chunk.id);
      const part = decryptChunk({
        iv: payload.subarray(0, 12), tag: payload.subarray(12, 28), body: payload.subarray(28),
      }, fileKey);
      if (sha256(part) !== chunk.sha256) throw new Error(`chunk rusak: ${chunk.id}`);
      parts.push(part);
    }
    const data = Buffer.concat(parts);
    if (data.length !== manifest.size || sha256(data) !== manifest.sha256) throw new Error('file rusak: hash tidak cocok');
    return data;
  }
}

// Local backend for tests/offline cache. Same interface as Telegram backend.
export class MemoryBackend {
  constructor() { this.store = new Map(); this.seq = 0; }
  async put(name, data) { const id = `mem-${++this.seq}-${name}`; this.store.set(id, Buffer.from(data)); return id; }
  async get(id) { const v = this.store.get(id); if (!v) throw new Error(`tidak ditemukan: ${id}`); return Buffer.from(v); }
}
