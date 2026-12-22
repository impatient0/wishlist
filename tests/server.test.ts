import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  AppError,
  ERROR_STATUS_CODES,
  ItemReservedError,
  MethodNotAllowedError,
  type ErrorCode,
} from '../src/lib/errors.js';
import { buildServer } from '../src/server.js';

const fixedClock = () => new Date('2026-12-20T12:00:00.000Z');
const STUB_INDEX_HTML =
  '<!doctype html><html lang="ru"><head><title>Wishlist</title></head><body><div id="root"></div></body></html>';
const STUB_ASSET_JS = 'console.log("wishlist");';

function createFrontendFixture(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), 'wishlist-frontend-'));
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), STUB_INDEX_HTML, 'utf8');
  writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), STUB_ASSET_JS, 'utf8');
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

async function createTestServer(frontendDistDir?: string) {
  const config = loadConfig({ NODE_ENV: 'test', DB_PATH: ':memory:' });
  const db = openDatabase(config.dbPath);
  runMigrations(db, { clock: fixedClock });
  const app = await buildServer({ config, db, clock: fixedClock, frontendDistDir });
  return { app, db };
}

describe('server shell and error handling', () => {
  it('serves GET /health and SPA shell routes with privacy and cache headers', async () => {
    const fixture = createFrontendFixture();
    const { app, db } = await createTestServer(fixture.dir);
    try {
      const health = await app.inject({ method: 'GET', url: '/health' });
      assert.equal(health.statusCode, 200);
      assert.deepEqual(health.json(), { ok: true });

      const root = await app.inject({ method: 'GET', url: '/' });
      assert.equal(root.statusCode, 200);
      assert.match(String(root.headers['content-type']), /^text\/html\b/);
      assert.equal(root.headers['cache-control'], 'no-cache');
      assert.equal(root.headers['x-robots-tag'], 'noindex, nofollow');
      assert.equal(root.headers['referrer-policy'], 'no-referrer');
      assert.equal(root.body, STUB_INDEX_HTML);

      const publicView = await app.inject({ method: 'GET', url: '/v/k8xP2mQ9vL4nR7wT1yZ3aB' });
      assert.equal(publicView.statusCode, 200);
      assert.match(String(publicView.headers['content-type']), /^text\/html\b/);
      assert.equal(publicView.headers['cache-control'], 'no-cache');
      assert.equal(publicView.headers['x-robots-tag'], 'noindex, nofollow');
      assert.equal(publicView.headers['referrer-policy'], 'no-referrer');
      assert.equal(publicView.body, STUB_INDEX_HTML);

      const adminRoot = await app.inject({ method: 'GET', url: '/admin' });
      assert.equal(adminRoot.statusCode, 200);
      assert.match(String(adminRoot.headers['content-type']), /^text\/html\b/);
      assert.equal(adminRoot.headers['cache-control'], 'no-cache');
      assert.equal(adminRoot.headers['referrer-policy'], 'same-origin');
      assert.equal(adminRoot.body, STUB_INDEX_HTML);

      const adminQuery = await app.inject({ method: 'GET', url: '/admin?tab=views' });
      assert.equal(adminQuery.statusCode, 200);
      assert.equal(adminQuery.headers['referrer-policy'], 'same-origin');
      assert.equal(adminQuery.body, STUB_INDEX_HTML);

      const adminNested = await app.inject({ method: 'GET', url: '/admin/views/123' });
      assert.equal(adminNested.statusCode, 200);
      assert.match(String(adminNested.headers['content-type']), /^text\/html\b/);
      assert.equal(adminNested.headers['cache-control'], 'no-cache');
      assert.equal(adminNested.headers['referrer-policy'], 'same-origin');
      assert.equal(adminNested.body, STUB_INDEX_HTML);

      const asset = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
      assert.equal(asset.statusCode, 200);
      assert.equal(asset.headers['cache-control'], 'public, max-age=31536000, immutable');
      assert.equal(asset.headers['referrer-policy'], undefined);
      assert.equal(asset.body, STUB_ASSET_JS);
    } finally {
      await app.close();
      db.close();
      fixture.cleanup();
    }
  });

  it('returns uniform NOT_FOUND envelope for unknown routes and preserves privacy headers on /v/* 404s', async () => {
    const fixture = createFrontendFixture();
    const { app, db } = await createTestServer(fixture.dir);
    try {
      for (const url of ['/api/nonexistent', '/unknown-page', '/assets/missing.js']) {
        const res = await app.inject({ method: 'GET', url });
        assert.equal(res.statusCode, 404, `expected 404 for ${url}`);
        assert.deepEqual(res.json(), {
          error: {
            code: 'NOT_FOUND',
            message: 'Route not found',
          },
        });
      }

      for (const url of ['/v', '/v/slug/extra', '/api/public/views', '/api/public/views?check=1']) {
        const privateMissing = await app.inject({ method: 'GET', url });
        assert.equal(privateMissing.statusCode, 404, `expected 404 for ${url}`);
        assert.equal(privateMissing.headers['x-robots-tag'], 'noindex, nofollow', `X-Robots-Tag for ${url}`);
        assert.equal(privateMissing.headers['referrer-policy'], 'no-referrer', `Referrer-Policy for ${url}`);
        assert.deepEqual(privateMissing.json(), {
          error: {
            code: 'NOT_FOUND',
            message: 'Route not found',
          },
        });
      }

      const adminMissing = await app.inject({ method: 'POST', url: '/admin/unknown' });
      assert.equal(adminMissing.statusCode, 404);
      assert.equal(adminMissing.headers['referrer-policy'], 'same-origin');

      const adminPrefixed = await app.inject({ method: 'GET', url: '/admin-other' });
      assert.equal(adminPrefixed.statusCode, 404);
      assert.equal(adminPrefixed.headers['referrer-policy'], undefined);
    } finally {
      await app.close();
      db.close();
      fixture.cleanup();
    }
  });

  it('maps AppError, validation errors, malformed/empty JSON, 413, 415, and unexpected errors uniformly', async () => {
    const { app, db } = await createTestServer();
    app.get('/test/reserved', async () => {
      throw new ItemReservedError();
    });
    app.post(
      '/test/validate',
      {
        schema: {
          body: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string', minLength: 1 },
            },
          },
        },
      },
      async () => ({ ok: true }),
    );
    app.post('/test/small', { bodyLimit: 10 }, async () => ({ ok: true }));
    app.get('/test/boom', async () => {
      throw new Error('sensitive database detail');
    });

    try {
      const reserved = await app.inject({ method: 'GET', url: '/test/reserved' });
      assert.equal(reserved.statusCode, 409);
      assert.equal(reserved.json().error.code, 'ITEM_RESERVED');

      const invalid = await app.inject({
        method: 'POST',
        url: '/test/validate',
        payload: {},
      });
      assert.equal(invalid.statusCode, 400);
      assert.equal(invalid.json().error.code, 'VALIDATION_ERROR');

      const malformed = await app.inject({
        method: 'POST',
        url: '/test/validate',
        headers: { 'content-type': 'application/json' },
        payload: '{not valid json',
      });
      assert.equal(malformed.statusCode, 400);
      assert.equal(malformed.json().error.code, 'VALIDATION_ERROR');

      const emptyJson = await app.inject({
        method: 'POST',
        url: '/test/validate',
        headers: { 'content-type': 'application/json' },
        payload: '',
      });
      assert.equal(emptyJson.statusCode, 400);
      assert.equal(emptyJson.json().error.code, 'VALIDATION_ERROR');

      const tooLarge = await app.inject({
        method: 'POST',
        url: '/test/small',
        payload: { data: '01234567890123456789' },
      });
      assert.equal(tooLarge.statusCode, 413);
      assert.deepEqual(tooLarge.json(), {
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Payload too large',
        },
      });

      const unsupported = await app.inject({
        method: 'POST',
        url: '/test/validate',
        headers: { 'content-type': 'text/xml' },
        payload: '<name>book</name>',
      });
      assert.equal(unsupported.statusCode, 415);
      assert.deepEqual(unsupported.json(), {
        error: {
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'Unsupported media type',
        },
      });

      const boom = await app.inject({ method: 'GET', url: '/test/boom' });
      assert.equal(boom.statusCode, 500);
      assert.deepEqual(boom.json(), {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Internal server error',
        },
      });
      assert.equal(boom.body.includes('sensitive database detail'), false);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('applies per-route rate limiting without affecting unrelated routes', async () => {
    const { app, db } = await createTestServer();
    app.get(
      '/test/limited',
      { config: { rateLimit: { max: 2, timeWindow: '1 minute' } } },
      async () => ({ ok: true }),
    );

    try {
      assert.equal((await app.inject({ method: 'GET', url: '/test/limited' })).statusCode, 200);
      assert.equal((await app.inject({ method: 'GET', url: '/test/limited' })).statusCode, 200);

      const limited = await app.inject({ method: 'GET', url: '/test/limited' });
      assert.equal(limited.statusCode, 429);
      assert.equal(limited.json().error.code, 'RATE_LIMITED');

      for (let i = 0; i < 5; i++) {
        const health = await app.inject({ method: 'GET', url: '/health' });
        assert.equal(health.statusCode, 200);
      }
    } finally {
      await app.close();
      db.close();
    }
  });

  it('defines all canonical error codes from ADR 0002', () => {
    const expectedCodes: ErrorCode[] = [
      'UNAUTHORIZED',
      'FORBIDDEN',
      'NOT_FOUND',
      'METHOD_NOT_ALLOWED',
      'VALIDATION_ERROR',
      'ITEM_RESERVED',
      'GROUP_RESERVATION_CONFLICT',
      'ALREADY_RESERVED',
      'CONFLICT',
      'RATE_LIMITED',
      'FX_UNAVAILABLE',
      'UNSUPPORTED_MEDIA_TYPE',
      'PAYLOAD_TOO_LARGE',
      'SERVICE_UNAVAILABLE',
      'INTERNAL_ERROR',
    ];
    assert.deepEqual(Object.keys(ERROR_STATUS_CODES).sort(), [...expectedCodes].sort());

    const err = new AppError('FX_UNAVAILABLE', 'Rates missing');
    assert.equal(err.statusCode, 503);
    assert.deepEqual(err.toResponseBody(), {
      error: { code: 'FX_UNAVAILABLE', message: 'Rates missing' },
    });

    const methodErr = new MethodNotAllowedError('Use POST');
    assert.equal(methodErr.statusCode, 405);
    assert.deepEqual(methodErr.toResponseBody(), {
      error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST' },
    });
  });

  it('boots full buildServer stack against file-backed SQLite with production-only decorators', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'wishlist-server-smoke-'));
    const fixture = createFrontendFixture();
    const dbPath = path.join(tempDir, 'wishlist.db');
    const config = loadConfig({
      NODE_ENV: 'test',
      DATA_DIR: tempDir,
      DB_PATH: dbPath,
      APP_ORIGIN: 'https://wishlist.example.com',
      FX_REFRESH_INTERVAL_MS: '0',
    });
    const db = openDatabase(config.dbPath);
    runMigrations(db, { clock: fixedClock });
    const app = await buildServer({
      config,
      db,
      clock: fixedClock,
      fxFetch: async () => new Response('unexpected live fetch', { status: 500 }),
      frontendDistDir: fixture.dir,
    });

    try {
      await app.ready();

      assert.equal(typeof app.requireOwnerAuth, 'function');
      assert.equal(typeof app.fxService.startPeriodicRefresh, 'function');
      assert.equal('itemsService' in app, false);
      assert.equal('groupsService' in app, false);
      assert.equal('viewsService' in app, false);
      assert.equal('reservationsService' in app, false);

      const migrationRow = db
        .prepare('SELECT applied_at FROM schema_migrations LIMIT 1')
        .get() as { applied_at: string } | undefined;
      assert.equal(migrationRow?.applied_at, fixedClock().toISOString());

      const health = await app.inject({ method: 'GET', url: '/health' });
      assert.equal(health.statusCode, 200);
      assert.deepEqual(health.json(), { ok: true });

      const currencies = await app.inject({ method: 'GET', url: '/api/public/currencies' });
      assert.equal(currencies.statusCode, 200);

      const adminItems = await app.inject({ method: 'GET', url: '/api/admin/items' });
      assert.equal(adminItems.statusCode, 401);
      assert.equal(adminItems.json().error.code, 'UNAUTHORIZED');

      const missingView = await app.inject({
        method: 'GET',
        url: '/api/public/views/k8xP2mQ9vL4nR7wT1yZ3aB',
      });
      assert.equal(missingView.statusCode, 404);
      assert.equal(missingView.headers['x-robots-tag'], 'noindex, nofollow');
      assert.equal(missingView.headers['referrer-policy'], 'no-referrer');
      assert.equal(missingView.json().error.code, 'NOT_FOUND');

      const mcpUnconfigured = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: { host: 'wishlist.example.com' },
      });
      assert.equal(mcpUnconfigured.statusCode, 503);
      assert.equal(mcpUnconfigured.json().error.code, 'SERVICE_UNAVAILABLE');
    } finally {
      await app.close();
      db.close();
      fixture.cleanup();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
