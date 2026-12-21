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
      assert.equal(adminRoot.body, STUB_INDEX_HTML);

      const adminNested = await app.inject({ method: 'GET', url: '/admin/views/123' });
      assert.equal(adminNested.statusCode, 200);
      assert.match(String(adminNested.headers['content-type']), /^text\/html\b/);
      assert.equal(adminNested.headers['cache-control'], 'no-cache');
      assert.equal(adminNested.body, STUB_INDEX_HTML);

      const asset = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
      assert.equal(asset.statusCode, 200);
      assert.equal(asset.headers['cache-control'], 'public, max-age=31536000, immutable');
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

      const nestedView = await app.inject({ method: 'GET', url: '/v/slug/extra' });
      assert.equal(nestedView.statusCode, 404);
      assert.equal(nestedView.headers['x-robots-tag'], 'noindex, nofollow');
      assert.equal(nestedView.headers['referrer-policy'], 'no-referrer');
      assert.deepEqual(nestedView.json(), {
        error: {
          code: 'NOT_FOUND',
          message: 'Route not found',
        },
      });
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
});
