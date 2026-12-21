import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// Matches ADR 0004: OWNER_PASSWORD_HASH uses format scrypt$<saltHex>$<derivedHex>.
// Also imported directly by scripts/hash-password.mjs under Node 24 type stripping; keep erasable TS syntax and node: imports only.
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

const STORED_HASH_PATTERN = /^scrypt\$([0-9a-fA-F]+)\$([0-9a-fA-F]+)$/;

function deriveKey(password: string, salt: Buffer, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }, (err, derived) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derived);
    });
  });
}

export function isValidPasswordHash(storedHash: string): boolean {
  const match = STORED_HASH_PATTERN.exec(storedHash);
  if (!match) {
    return false;
  }
  const saltHex = match[1];
  const derivedHex = match[2];
  if (!saltHex || !derivedHex) {
    return false;
  }
  return saltHex.length === SALT_LENGTH * 2 && derivedHex.length === KEY_LENGTH * 2;
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length === 0) {
    throw new Error('Password must not be empty');
  }
  const salt = randomBytes(SALT_LENGTH);
  const derived = await deriveKey(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!isValidPasswordHash(storedHash)) {
    return false;
  }
  const match = STORED_HASH_PATTERN.exec(storedHash);
  if (!match || !match[1] || !match[2]) {
    return false;
  }
  const salt = Buffer.from(match[1], 'hex');
  const expected = Buffer.from(match[2], 'hex');
  const actual = await deriveKey(password, salt, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
