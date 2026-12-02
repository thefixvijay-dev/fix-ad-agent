import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';

function key(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw || !/^[a-fA-F0-9]{64}$/.test(raw)) throw new Error('TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters.');
  return Buffer.from(raw, 'hex');
}

export function encryptToken(value: string): string {
  if (!value) throw new Error('Cannot encrypt an empty token.');
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}

export function decryptToken(payload: string): string {
  const [version, iv, tag, data, ...extra] = payload.split('.');
  if (version !== 'v1' || !iv || !tag || !data || extra.length) throw new Error('Unsupported encrypted token format.');
  const decipher = createDecipheriv(ALGORITHM, key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}