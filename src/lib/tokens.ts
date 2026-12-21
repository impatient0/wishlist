import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// ADR 0004: 16-char Crockford Base32 recovery code (80 bits entropy), omitting I, L, O, U.
// Also imported directly by scripts/hash-token.mjs under Node 24 type stripping; keep erasable TS syntax and node: imports only.
const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const RECOVERY_CODE_LENGTH = 16;
const RECOVERY_GROUP_SIZE = 4;
const HEX_PATTERN = /^[0-9a-fA-F]+$/;
export const SHA256_HEX_PATTERN = /^[0-9a-fA-F]{64}$/;

export function generateToken(byteLength: number): string {
  if (!Number.isInteger(byteLength) || byteLength < 1) {
    throw new Error('byteLength must be a positive integer');
  }
  return randomBytes(byteLength).toString('base64url');
}

// ADR 0003: 16-byte CSPRNG base64url view slug (22 URL-safe chars, 128 bits entropy).
export function generateSlug(): string {
  return generateToken(16);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0 || a.length % 2 !== 0) {
    return false;
  }
  if (!HEX_PATTERN.test(a) || !HEX_PATTERN.test(b)) {
    return false;
  }
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function verifyTokenHash(plaintextToken: string, expectedSha256Hex: string): boolean {
  if (!SHA256_HEX_PATTERN.test(expectedSha256Hex)) {
    return false;
  }
  return timingSafeHexEqual(sha256Hex(plaintextToken), expectedSha256Hex);
}

export function generateRecoveryCode(): string {
  const bytes = randomBytes(RECOVERY_CODE_LENGTH);
  let raw = '';
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i++) {
    const byte = bytes[i];
    if (byte === undefined) {
      throw new Error('Unexpected missing random byte');
    }
    raw += CROCKFORD_ALPHABET[byte & 31];
  }
  const groups: string[] = [];
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i += RECOVERY_GROUP_SIZE) {
    groups.push(raw.slice(i, i + RECOVERY_GROUP_SIZE));
  }
  return groups.join('-');
}

// ADR 0004: strip whitespace/hyphens and uppercase before SHA-256 hashing.
export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[\s-]+/g, '').toUpperCase();
}

export function hashRecoveryCode(code: string): string {
  return sha256Hex(normalizeRecoveryCode(code));
}
