import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { hashPassword, isValidPasswordHash, verifyPassword } from '../src/lib/password.js';
import {
  generateRecoveryCode,
  generateSlug,
  generateToken,
  hashRecoveryCode,
  normalizeRecoveryCode,
  sha256Hex,
  timingSafeHexEqual,
  verifyTokenHash,
} from '../src/lib/tokens.js';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function runScript(
  scriptRelativePath: string,
  args: string[],
  stdinText?: string,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [scriptRelativePath, ...args],
      { cwd: REPO_ROOT },
      (error, stdout, stderr) => {
        if (error) {
          reject(Object.assign(error, { stdout, stderr }));
          return;
        }
        resolve({ stdout, stderr });
      },
    );
    if (stdinText !== undefined) {
      child.stdin?.end(stdinText);
    } else {
      child.stdin?.end();
    }
  });
}

describe('password hashing', () => {
  it('hashes with scrypt$<saltHex>$<derivedHex> and verifies with unique salts', async () => {
    const hash1 = await hashPassword('correct-horse-battery-staple');
    const hash2 = await hashPassword('correct-horse-battery-staple');

    assert.notEqual(hash1, hash2);
    assert.equal(isValidPasswordHash(hash1), true);
    assert.match(hash1, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);

    assert.equal(await verifyPassword('correct-horse-battery-staple', hash1), true);
    assert.equal(await verifyPassword('wrong-password', hash1), false);
    assert.equal(await verifyPassword('', hash1), false);
  });

  it('rejects empty passwords on hash and malformed stored hashes on verify', async () => {
    await assert.rejects(() => hashPassword(''), /Password must not be empty/);
    assert.equal(isValidPasswordHash('not-a-hash'), false);
    assert.equal(isValidPasswordHash(`scrypt$${'aa'.repeat(8)}$${'bb'.repeat(64)}`), false);
    assert.equal(isValidPasswordHash(`scrypt$${'aa'.repeat(15)}$${'bb'.repeat(64)}`), false);
    assert.equal(isValidPasswordHash(`scrypt$${'aa'.repeat(17)}$${'bb'.repeat(64)}`), false);
    assert.equal(isValidPasswordHash(`scrypt$${'aa'.repeat(32)}$${'bb'.repeat(64)}`), false);
    assert.equal(isValidPasswordHash(`scrypt$${'aa'.repeat(16)}$${'bb'.repeat(32)}`), false);
    assert.equal(await verifyPassword('pw', `scrypt$${'aa'.repeat(32)}$${'bb'.repeat(64)}`), false);
    assert.equal(await verifyPassword('pw', 'scrypt$bad$hash'), false);
  });
});

describe('tokens and Crockford recovery codes', () => {
  it('generates base64url tokens and 16-byte slugs', () => {
    const token = generateToken(32);
    assert.equal(token.length, 43);
    assert.match(token, /^[A-Za-z0-9_-]+$/);

    const slug = generateSlug();
    assert.equal(slug.length, 22);
    assert.match(slug, /^[A-Za-z0-9_-]+$/);
    assert.notEqual(generateSlug(), generateSlug());
  });

  it('hashes and verifies tokens in constant time', () => {
    const token = 'test-bearer-token';
    const digest = sha256Hex(token);
    assert.equal(digest.length, 64);
    assert.equal(verifyTokenHash(token, digest), true);
    assert.equal(verifyTokenHash(token, digest.toUpperCase()), true);
    assert.equal(verifyTokenHash('wrong-token', digest), false);
    assert.equal(verifyTokenHash(token, 'not-hex'), false);

    assert.equal(timingSafeHexEqual('aabb', 'AABB'), true);
    assert.equal(timingSafeHexEqual('aabb', 'aabc'), false);
    assert.equal(timingSafeHexEqual('aab', 'aab'), false);
    assert.equal(timingSafeHexEqual('', ''), false);
  });

  it('generates 16-char Crockford Base32 recovery codes without I, L, O, U', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRecoveryCode();
      assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
      assert.equal(/[ILOU]/.test(code), false);
    }

    assert.equal(normalizeRecoveryCode(' abcd-efgh  jkmn-pqrs '), 'ABCDEFGHJKMNPQRS');
    assert.equal(
      hashRecoveryCode('abcd-efgh-jkmn-pqrs'),
      hashRecoveryCode('ABCD EFGH JKMN PQRS'),
    );
  });
});

describe('CLI hashing scripts', () => {
  it('scripts/hash-password.mjs produces hashes accepted by verifyPassword', async () => {
    const { stdout } = await runScript('scripts/hash-password.mjs', [], 'my-secret-pass\n');
    const hash = stdout.trim();
    assert.equal(isValidPasswordHash(hash), true);
    assert.equal(await verifyPassword('my-secret-pass', hash), true);
    assert.equal(await verifyPassword('other-pass', hash), false);
  });

  it('scripts/hash-password.mjs exits non-zero on empty stdin', async () => {
    await assert.rejects(() => runScript('scripts/hash-password.mjs', [], '\n'));
  });

  it('scripts/hash-token.mjs hashes piped tokens, exits non-zero on empty stdin, and supports --generate', async () => {
    const piped = await runScript('scripts/hash-token.mjs', [], 'tok-123\n');
    assert.equal(piped.stdout.trim(), sha256Hex('tok-123'));

    await assert.rejects(() => runScript('scripts/hash-token.mjs', [], '\n'));

    const generated = await runScript('scripts/hash-token.mjs', ['--generate']);
    const hash = generated.stdout.trim();
    const tokenMatch = /Generated API token.*: ([A-Za-z0-9_-]+)/.exec(generated.stderr);
    assert.ok(tokenMatch && tokenMatch[1]);
    assert.equal(verifyTokenHash(tokenMatch[1], hash), true);
  });

  it('CLI scripts import shared primitives from src/lib without duplicating node:crypto logic', () => {
    const hashPasswordScript = readFileSync(path.join(REPO_ROOT, 'scripts/hash-password.mjs'), 'utf8');
    assert.match(hashPasswordScript, /from\s+['"]\.\.\/src\/lib\/password\.ts['"]/);
    assert.equal(hashPasswordScript.includes('node:crypto'), false);
    assert.equal(hashPasswordScript.includes('SCRYPT_'), false);

    const hashTokenScript = readFileSync(path.join(REPO_ROOT, 'scripts/hash-token.mjs'), 'utf8');
    assert.match(hashTokenScript, /from\s+['"]\.\.\/src\/lib\/tokens\.ts['"]/);
    assert.equal(hashTokenScript.includes('node:crypto'), false);
  });
});
