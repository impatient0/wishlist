import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.js';

const VALID_PASSWORD_HASH = `scrypt$${'aa'.repeat(16)}$${'bb'.repeat(64)}`;
const VALID_API_TOKEN_HASH = 'c'.repeat(64);

describe('loadConfig', () => {
  it('applies development defaults when env is empty', () => {
    const config = loadConfig({});
    assert.equal(config.nodeEnv, 'development');
    assert.equal(config.port, 3000);
    assert.equal(config.host, '127.0.0.1');
    assert.equal(config.dataDir, path.resolve('./data'));
    assert.equal(config.dbPath, path.join(path.resolve('./data'), 'wishlist.db'));
    assert.equal(config.appOrigin, 'http://localhost:3000');
    assert.equal(config.ownerPasswordHash, null);
    assert.equal(config.apiTokenHash, null);
    assert.equal(config.fxRefreshIntervalMs, 43_200_000);
    assert.equal(config.trustProxy, false);
  });

  it('loads valid production config with production defaults', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://wishlist.example.com/',
      OWNER_PASSWORD_HASH: VALID_PASSWORD_HASH,
      API_TOKEN_HASH: VALID_API_TOKEN_HASH.toUpperCase(),
      FX_REFRESH_INTERVAL_MS: '0',
    });
    assert.equal(config.nodeEnv, 'production');
    assert.equal(config.host, '0.0.0.0');
    assert.equal(config.trustProxy, true);
    assert.equal(config.appOrigin, 'https://wishlist.example.com');
    assert.equal(config.ownerPasswordHash, VALID_PASSWORD_HASH);
    assert.equal(config.apiTokenHash, VALID_API_TOKEN_HASH);
    assert.equal(config.fxRefreshIntervalMs, 0);
  });

  it('supports :memory: DB_PATH without resolving it against cwd', () => {
    const config = loadConfig({ DB_PATH: ':memory:' });
    assert.equal(config.dbPath, ':memory:');
  });

  it('requires APP_ORIGIN in production', () => {
    assert.throws(
      () =>
        loadConfig({
          NODE_ENV: 'production',
          OWNER_PASSWORD_HASH: VALID_PASSWORD_HASH,
        }),
      /APP_ORIGIN is required/,
    );
  });

  it('requires OWNER_PASSWORD_HASH in production', () => {
    assert.throws(
      () =>
        loadConfig({
          NODE_ENV: 'production',
          APP_ORIGIN: 'https://wishlist.example.com',
        }),
      /OWNER_PASSWORD_HASH is required/,
    );
  });

  it('rejects malformed env values', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'staging' }), /Invalid NODE_ENV/);
    assert.throws(() => loadConfig({ PORT: '3000abc' }), /Invalid PORT/);
    assert.throws(() => loadConfig({ PORT: '70000' }), /Invalid PORT/);
    assert.throws(
      () => loadConfig({ APP_ORIGIN: 'https://wishlist.example.com/subpath' }),
      /Invalid APP_ORIGIN/,
    );
    assert.throws(() => loadConfig({ APP_ORIGIN: 'ftp://example.com' }), /Invalid APP_ORIGIN/);
    assert.throws(
      () => loadConfig({ OWNER_PASSWORD_HASH: 'plain-text' }),
      /Invalid OWNER_PASSWORD_HASH/,
    );
    assert.throws(() => loadConfig({ API_TOKEN_HASH: 'abc123' }), /Invalid API_TOKEN_HASH/);
    assert.throws(
      () => loadConfig({ FX_REFRESH_INTERVAL_MS: '-1' }),
      /Invalid FX_REFRESH_INTERVAL_MS/,
    );
    assert.throws(() => loadConfig({ TRUST_PROXY: 'maybe' }), /Invalid TRUST_PROXY/);
  });

  it('allows overriding TRUST_PROXY explicitly in production', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://wishlist.example.com',
      OWNER_PASSWORD_HASH: VALID_PASSWORD_HASH,
      TRUST_PROXY: 'false',
    });
    assert.equal(config.trustProxy, false);
  });
});
