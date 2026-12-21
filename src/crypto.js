// Clean-room implementation. Node built-in crypto only.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, createHash, timingSafeEqual } from 'node:crypto';

const MAGIC = Buffer.from('TGDRIVE1');

export function deriveKey(passphrase, salt = randomBytes(16)) {
  if (!passphrase || passphrase.length < 12) throw new Error('passphrase minimal 12 karakter');
  const key = scryptSync(passphrase, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return { key, salt };
}

// Encrypt any secret (Telegram session, file key) at rest. Never store plaintext.
export function sealSecret(plaintext, passphrase) {
  const { key, salt } = deriveKey(passphrase);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(Buffer.from(plaintext, 'utf8')), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, salt, iv, tag, body]).toString('base64');
}

export function openSecret(sealedB64, passphrase) {
  const buf = Buffer.from(sealedB64, 'base64');
  if (!buf.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('format secret tidak dikenal');
  let off = MAGIC.length;
  const salt = buf.subarray(off, off += 16);
  const iv = buf.subarray(off, off += 12);
  const tag = buf.subarray(off, off += 16);
  const body = buf.subarray(off);
  const { key } = deriveKey(passphrase, salt);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

export function encryptChunk(data, fileKey) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', fileKey, iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), body };
}

export function decryptChunk({ iv, tag, body }, fileKey) {
  const decipher = createDecipheriv('aes-256-gcm', fileKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const newFileKey = () => randomBytes(32);
export function safeEqual(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
