import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  AppError,
  ERROR_STATUS_CODES,
  ItemReservedError,
  type ErrorCode,
} from '../src/lib/errors.js';
import { buildServer } from '../src/server.js';

const fixedClock = () => new Date('2026-12-20T12:00:00.000Z');

async function createTestServer() {
  const config = loadConfig({ NODE_ENV: 'test', DB_PATH: ':memory:' });
  const db = openDatabase(config.dbPath);
  runMigrations(db, { clock: fixedClock });
  const app = await buildServer({ config, db, clock: fixedClock });
  return { app, db };
}

describe('server shell and error handling', () => {
  it('serves GET /health and non-disclosing GET /', async () => {
    const { app, db } = await createTestServer();
    try {
      const health = await app.inject({ method: 'GET', url: '/health' });
      assert.equal(health.statusCode, 200);
      assert.deepEqual(health.json(), { ok: true });

      const root = await app.inject({ method: 'GET', url: '/' });
      assert.equal(root.statusCode, 200);
      assert.equal(root.headers['x-robots-tag'], 'noindex, nofollow');
      assert.equal(root.headers['referrer-policy'], 'no-referrer');
      assert.deepEqual(root.json(), { service: 'wishlist' });
    } finally {
      await app.close();
      db.close();
    }
  });

  it('returns uniform NOT_FOUND envelope for unknown routes', async () => {
    const { app, db } = await createTestServer();
    try {
      const res = await app.inject({ method: 'GET', url: '/api/nonexistent' });
      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.json(), {
        error: {
          code: 'NOT_FOUND',
          message: 'Route not found',
        },
      });
    } finally {
      await app.close();
      db.close();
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
  });
});
