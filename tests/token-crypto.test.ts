import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptToken, decryptToken } from '../src/security/token-crypto.js';

process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

test('encrypts and decrypts a Meta token without storing plaintext', () => {
  const token = 'sample-meta-access-token';
  const encrypted = encryptToken(token);
  assert.notEqual(encrypted, token);
  assert.equal(decryptToken(encrypted), token);
});

test('rejects a modified encrypted token', () => {
  const encrypted = encryptToken('sample-meta-access-token');
  const parts = encrypted.split('.');
  parts[3] = `${parts[3].slice(0, -1)}A`;
  assert.throws(() => decryptToken(parts.join('.')));
});

test('requires a correctly sized encryption key', () => {
  const previous = process.env.TOKEN_ENCRYPTION_KEY;
  process.env.TOKEN_ENCRYPTION_KEY = 'not-a-key';
  assert.throws(() => encryptToken('token'), /64 hexadecimal/);
  process.env.TOKEN_ENCRYPTION_KEY = previous;
});
