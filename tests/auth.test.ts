import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { hashPassword } from '../src/lib/password.js';
import { sha256Hex } from '../src/lib/tokens.js';
import { AuthRepository } from '../src/modules/auth/repository.js';
import {
  AuthService,
  OWNER_SESSION_COOKIE_NAME,
  OWNER_SESSION_TTL_MS,
  OWNER_SESSION_TTL_SECONDS,
} from '../src/modules/auth/service.js';
import { buildServer } from '../src/server.js';

const TEST_PASSWORD = 'correct-horse-battery-staple';
const TEST_API_TOKEN = 'test-static-bearer-token-high-entropy';
const TEST_API_TOKEN_HASH = sha256Hex(TEST_API_TOKEN);
const TEST_APP_ORIGIN = 'https://wishlist.example.com';

let testPasswordHash: string;

function createMutableClock(initialIso: string) {
  let current = new Date(initialIso);
  return {
    now: () => new Date(current.getTime()),
    advanceMs(ms: number) {
      current = new Date(current.getTime() + ms);
    },
  };
}

function parseSetCookieHeader(setCookieHeader: string | string[] | undefined): string {
  assert.ok(setCookieHeader !== undefined, 'Expected Set-Cookie header');
  const first = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  assert.ok(first !== undefined, 'Expected non-empty Set-Cookie header');
  return first;
}

function extractCookieToken(setCookieHeader: string): string {
  const prefix = `${OWNER_SESSION_COOKIE_NAME}=`;
  const firstSegment = setCookieHeader.split(';')[0] ?? '';
  assert.ok(firstSegment.startsWith(prefix), `Expected cookie ${OWNER_SESSION_COOKIE_NAME}`);
  return firstSegment.slice(prefix.length);
}

async function createTestApp(overrides?: Partial<NodeJS.ProcessEnv>, initialIso = '2026-12-20T12:00:00.000Z') {
  const clock = createMutableClock(initialIso);
  const config: AppConfig = loadConfig({
    NODE_ENV: 'test',
    DB_PATH: ':memory:',
    APP_ORIGIN: TEST_APP_ORIGIN,
    OWNER_PASSWORD_HASH: testPasswordHash,
    API_TOKEN_HASH: TEST_API_TOKEN_HASH,
    ...overrides,
  });
  const db = openDatabase(config.dbPath);
  runMigrations(db, { clock: clock.now });
  const app = await buildServer({ config, db, clock: clock.now, logger: false });

  app.get('/test/protected', { preHandler: app.requireOwnerAuth }, async (request) => ({
    ok: true,
    authMethod: request.authMethod,
  }));
  app.post('/test/protected', { preHandler: app.requireOwnerAuth }, async (request) => ({
    ok: true,
    authMethod: request.authMethod,
  }));
  app.put('/test/protected', { preHandler: app.requireOwnerAuth }, async (request) => ({
    ok: true,
    authMethod: request.authMethod,
  }));
  app.patch('/test/protected', { preHandler: app.requireOwnerAuth }, async (request) => ({
    ok: true,
    authMethod: request.authMethod,
  }));
  app.delete('/test/protected', { preHandler: app.requireOwnerAuth }, async (request) => ({
    ok: true,
    authMethod: request.authMethod,
  }));

  return { app, db, clock, config };
}

async function loginAndGetCookie(
  app: Awaited<ReturnType<typeof createTestApp>>['app'],
  password = TEST_PASSWORD,
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/admin/session',
    payload: { password },
  });
  assert.equal(res.statusCode, 200);
  const setCookie = parseSetCookieHeader(res.headers['set-cookie']);
  const token = extractCookieToken(setCookie);
  return { res, setCookie, token, cookieHeader: `${OWNER_SESSION_COOKIE_NAME}=${token}` };
}

before(async () => {
  testPasswordHash = await hashPassword(TEST_PASSWORD);
});

describe('owner login and session lifecycle', () => {
  it('logs in with valid password, sets HttpOnly cookie, and stores only SHA-256 hash', async () => {
    const { app, db } = await createTestApp();
    try {
      const { res, setCookie, token, cookieHeader } = await loginAndGetCookie(app);
      assert.deepEqual(res.json(), { authenticated: true });
      assert.ok(token.length >= 43);
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Lax/i);
      assert.match(setCookie, /Path=\//i);
      assert.match(setCookie, new RegExp(`Max-Age=${OWNER_SESSION_TTL_SECONDS}`));
      assert.doesNotMatch(setCookie, /;\s*Secure\b/i);

      const rows = db
        .prepare('SELECT id, token_hash, created_at, expires_at FROM owner_sessions')
        .all() as Array<{ id: string; token_hash: string; created_at: string; expires_at: string }>;
      assert.equal(rows.length, 1);
      const row = rows[0];
      assert.ok(row !== undefined);
      assert.equal(row.token_hash, sha256Hex(token));
      assert.notEqual(row.token_hash, token);
      assert.equal(row.created_at, '2026-12-20T12:00:00.000Z');
      assert.equal(
        row.expires_at,
        new Date(Date.parse('2026-12-20T12:00:00.000Z') + OWNER_SESSION_TTL_MS).toISOString(),
      );

      const status = await app.inject({
        method: 'GET',
        url: '/api/admin/session',
        headers: { cookie: cookieHeader },
      });
      assert.equal(status.statusCode, 200);
      assert.deepEqual(status.json(), { authenticated: true, authMethod: 'cookie' });
    } finally {
      await app.close();
      db.close();
    }
  });

  it('sets Secure attribute on session cookie when NODE_ENV=production', async () => {
    const { app, db } = await createTestApp({ NODE_ENV: 'production', TRUST_PROXY: 'true' });
    try {
      const { setCookie, cookieHeader } = await loginAndGetCookie(app);
      assert.match(setCookie, /;\s*Secure\b/i);
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Lax/i);
      assert.match(setCookie, /Path=\//i);
      assert.match(setCookie, new RegExp(`Max-Age=${OWNER_SESSION_TTL_SECONDS}`));

      const logout = await app.inject({
        method: 'DELETE',
        url: '/api/admin/session',
        headers: {
          cookie: cookieHeader,
          origin: TEST_APP_ORIGIN,
        },
      });
      assert.equal(logout.statusCode, 200);
      assert.match(parseSetCookieHeader(logout.headers['set-cookie']), /;\s*Secure\b/i);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('fails closed with identical 401 envelope for wrong password and unset OWNER_PASSWORD_HASH', async () => {
    const configured = await createTestApp();
    const unconfigured = await createTestApp({ OWNER_PASSWORD_HASH: '' });
    try {
      const wrongRes = await configured.app.inject({
        method: 'POST',
        url: '/api/admin/session',
        payload: { password: 'wrong-password' },
      });
      assert.equal(wrongRes.statusCode, 401);

      const unsetRes = await unconfigured.app.inject({
        method: 'POST',
        url: '/api/admin/session',
        payload: { password: TEST_PASSWORD },
      });
      assert.equal(unsetRes.statusCode, 401);

      assert.deepEqual(unsetRes.json(), wrongRes.json());
      assert.equal(wrongRes.json().error.code, 'UNAUTHORIZED');
    } finally {
      await configured.app.close();
      configured.db.close();
      await unconfigured.app.close();
      unconfigured.db.close();
    }
  });

  it('returns 400 VALIDATION_ERROR for invalid login payloads', async () => {
    const { app, db } = await createTestApp();
    try {
      const payloads: unknown[] = [
        {},
        { password: '' },
        { password: null },
        { password: { nested: TEST_PASSWORD } },
      ];
      for (const payload of payloads) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/admin/session',
          payload: payload as Record<string, unknown>,
        });
        assert.equal(res.statusCode, 400);
        assert.equal(res.json().error.code, 'VALIDATION_ERROR');
      }
    } finally {
      await app.close();
      db.close();
    }
  });

  it('rate limits POST /api/admin/session to 10 requests per 15 minutes per IP', async () => {
    const { app, db } = await createTestApp({ OWNER_PASSWORD_HASH: '' });
    try {
      for (let i = 0; i < 10; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/admin/session',
          remoteAddress: '198.51.100.10',
          payload: { password: 'attempt' },
        });
        assert.equal(res.statusCode, 401);
      }

      const blocked = await app.inject({
        method: 'POST',
        url: '/api/admin/session',
        remoteAddress: '198.51.100.10',
        payload: { password: 'attempt' },
      });
      assert.equal(blocked.statusCode, 429);
      assert.equal(blocked.json().error.code, 'RATE_LIMITED');

      const otherIp = await app.inject({
        method: 'POST',
        url: '/api/admin/session',
        remoteAddress: '198.51.100.11',
        payload: { password: 'attempt' },
      });
      assert.equal(otherIp.statusCode, 401);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('expires sessions after 30 days using injected Clock and prunes expired rows on next login', async () => {
    const { app, db, clock } = await createTestApp();
    try {
      const { cookieHeader } = await loginAndGetCookie(app);

      clock.advanceMs(OWNER_SESSION_TTL_MS - 1);
      const stillValid = await app.inject({
        method: 'GET',
        url: '/api/admin/session',
        headers: { cookie: cookieHeader },
      });
      assert.deepEqual(stillValid.json(), { authenticated: true, authMethod: 'cookie' });

      clock.advanceMs(1);
      const expiredStatus = await app.inject({
        method: 'GET',
        url: '/api/admin/session',
        headers: { cookie: cookieHeader },
      });
      assert.deepEqual(expiredStatus.json(), { authenticated: false, authMethod: null });

      const expiredProtected = await app.inject({
        method: 'GET',
        url: '/test/protected',
        headers: { cookie: cookieHeader },
      });
      assert.equal(expiredProtected.statusCode, 401);
      assert.equal(expiredProtected.json().error.code, 'UNAUTHORIZED');

      await loginAndGetCookie(app);
      const count = db.prepare('SELECT COUNT(*) AS count FROM owner_sessions').get() as {
        count: number;
      };
      assert.equal(count.count, 1);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('handles GET /api/admin/session for unauthenticated, cookie, Bearer, and invalid Bearer states', async () => {
    const { app, db } = await createTestApp();
    try {
      const anon = await app.inject({ method: 'GET', url: '/api/admin/session' });
      assert.equal(anon.statusCode, 200);
      assert.deepEqual(anon.json(), { authenticated: false, authMethod: null });

      const bearer = await app.inject({
        method: 'GET',
        url: '/api/admin/session',
        headers: { authorization: `Bearer ${TEST_API_TOKEN}` },
      });
      assert.equal(bearer.statusCode, 200);
      assert.deepEqual(bearer.json(), { authenticated: true, authMethod: 'bearer' });

      const { cookieHeader } = await loginAndGetCookie(app);
      const cookieWithInvalidBearer = await app.inject({
        method: 'GET',
        url: '/api/admin/session',
        headers: {
          cookie: cookieHeader,
          authorization: 'Bearer wrong-token',
        },
      });
      assert.equal(cookieWithInvalidBearer.statusCode, 200);
      assert.deepEqual(cookieWithInvalidBearer.json(), { authenticated: false, authMethod: null });

      const staleCookie = await app.inject({
        method: 'GET',
        url: '/api/admin/session',
        headers: { cookie: `${OWNER_SESSION_COOKIE_NAME}=not-a-real-session` },
      });
      assert.equal(staleCookie.statusCode, 200);
      assert.deepEqual(staleCookie.json(), { authenticated: false, authMethod: null });
    } finally {
      await app.close();
      db.close();
    }
  });

  it('enforces CSRF on DELETE /api/admin/session, revokes session, and clears cookie', async () => {
    const { app, db } = await createTestApp();
    try {
      const { cookieHeader } = await loginAndGetCookie(app);

      const missingOrigin = await app.inject({
        method: 'DELETE',
        url: '/api/admin/session',
        headers: { cookie: cookieHeader },
      });
      assert.equal(missingOrigin.statusCode, 403);
      assert.equal(missingOrigin.json().error.code, 'FORBIDDEN');
      assert.equal(missingOrigin.headers['set-cookie'], undefined);

      const crossOrigin = await app.inject({
        method: 'DELETE',
        url: '/api/admin/session',
        headers: {
          cookie: cookieHeader,
          origin: 'https://evil.example.com',
        },
      });
      assert.equal(crossOrigin.statusCode, 403);
      assert.equal(crossOrigin.json().error.code, 'FORBIDDEN');
      assert.equal(crossOrigin.headers['set-cookie'], undefined);

      const staleCrossOrigin = await app.inject({
        method: 'DELETE',
        url: '/api/admin/session',
        headers: {
          cookie: `${OWNER_SESSION_COOKIE_NAME}=stale-token`,
          origin: 'null',
        },
      });
      assert.equal(staleCrossOrigin.statusCode, 403);
      assert.equal(staleCrossOrigin.headers['set-cookie'], undefined);

      // Session remains active after rejected cross-origin logout attempts.
      const stillActive = await app.inject({
        method: 'GET',
        url: '/api/admin/session',
        headers: { cookie: cookieHeader },
      });
      assert.deepEqual(stillActive.json(), { authenticated: true, authMethod: 'cookie' });

      const logout = await app.inject({
        method: 'DELETE',
        url: '/api/admin/session',
        headers: {
          cookie: cookieHeader,
          origin: TEST_APP_ORIGIN,
        },
      });
      assert.equal(logout.statusCode, 200);
      assert.deepEqual(logout.json(), { authenticated: false });
      const clearCookie = parseSetCookieHeader(logout.headers['set-cookie']);
      assert.match(clearCookie, new RegExp(`^${OWNER_SESSION_COOKIE_NAME}=;`));
      assert.match(clearCookie, /Max-Age=0/);
      assert.match(clearCookie, /HttpOnly/i);
      assert.match(clearCookie, /SameSite=Lax/i);
      assert.match(clearCookie, /Path=\//i);

      const afterLogout = await app.inject({
        method: 'GET',
        url: '/api/admin/session',
        headers: { cookie: cookieHeader },
      });
      assert.deepEqual(afterLogout.json(), { authenticated: false, authMethod: null });

      const protectedAfterLogout = await app.inject({
        method: 'GET',
        url: '/test/protected',
        headers: { cookie: cookieHeader },
      });
      assert.equal(protectedAfterLogout.statusCode, 401);

      // Referer fallback logout on stale cookie succeeds idempotently.
      const refererLogout = await app.inject({
        method: 'DELETE',
        url: '/api/admin/session',
        headers: {
          cookie: cookieHeader,
          referer: `${TEST_APP_ORIGIN}/admin/settings`,
        },
      });
      assert.equal(refererLogout.statusCode, 200);
      assert.deepEqual(refererLogout.json(), { authenticated: false });

      // Logout without cookie succeeds idempotently.
      const noCookieLogout = await app.inject({
        method: 'DELETE',
        url: '/api/admin/session',
      });
      assert.equal(noCookieLogout.statusCode, 200);
      assert.deepEqual(noCookieLogout.json(), { authenticated: false });
    } finally {
      await app.close();
      db.close();
    }
  });
});

describe('requireOwnerAuth middleware and static Bearer verification', () => {
  it('enforces CSRF Origin/Referer checks on state-changing cookie requests only', async () => {
    const { app, db } = await createTestApp();
    try {
      const unauth = await app.inject({ method: 'GET', url: '/test/protected' });
      assert.equal(unauth.statusCode, 401);
      assert.equal(unauth.json().error.code, 'UNAUTHORIZED');

      const { cookieHeader } = await loginAndGetCookie(app);

      // Safe read method does not require Origin or Referer.
      const readRes = await app.inject({
        method: 'GET',
        url: '/test/protected',
        headers: { cookie: cookieHeader },
      });
      assert.equal(readRes.statusCode, 200);
      assert.deepEqual(readRes.json(), { ok: true, authMethod: 'cookie' });

      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        const originOk = await app.inject({
          method,
          url: '/test/protected',
          headers: { cookie: cookieHeader, origin: TEST_APP_ORIGIN },
        });
        assert.equal(originOk.statusCode, 200);
        assert.deepEqual(originOk.json(), { ok: true, authMethod: 'cookie' });

        const refererOk = await app.inject({
          method,
          url: '/test/protected',
          headers: { cookie: cookieHeader, referer: `${TEST_APP_ORIGIN}/admin?tab=items` },
        });
        assert.equal(refererOk.statusCode, 200);
        assert.deepEqual(refererOk.json(), { ok: true, authMethod: 'cookie' });

        const missing = await app.inject({
          method,
          url: '/test/protected',
          headers: { cookie: cookieHeader },
        });
        assert.equal(missing.statusCode, 403);
        assert.equal(missing.json().error.code, 'FORBIDDEN');
      }

      const invalidOrigins = [
        'https://evil.example.com',
        'https://wishlist.example.com.evil.com',
        'http://wishlist.example.com',
        'https://wishlist.example.com/path',
        'null',
        '',
      ];
      for (const origin of invalidOrigins) {
        const res = await app.inject({
          method: 'POST',
          url: '/test/protected',
          headers: {
            cookie: cookieHeader,
            origin,
            referer: `${TEST_APP_ORIGIN}/admin`,
          },
        });
        assert.equal(res.statusCode, 403, `Expected 403 for Origin "${origin}"`);
        assert.equal(res.json().error.code, 'FORBIDDEN');
      }

      const badReferers = ['https://evil.example.com/page', 'not-a-url', 'ftp://wishlist.example.com'];
      for (const referer of badReferers) {
        const res = await app.inject({
          method: 'PATCH',
          url: '/test/protected',
          headers: { cookie: cookieHeader, referer },
        });
        assert.equal(res.statusCode, 403, `Expected 403 for Referer "${referer}"`);
        assert.equal(res.json().error.code, 'FORBIDDEN');
      }
    } finally {
      await app.close();
      db.close();
    }
  });

  it('accepts valid Bearer token without Origin/Referer and rejects malformed or invalid headers', async () => {
    const { app, db } = await createTestApp();
    try {
      const { cookieHeader } = await loginAndGetCookie(app);

      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        const res = await app.inject({
          method,
          url: '/test/protected',
          headers: { authorization: `Bearer ${TEST_API_TOKEN}` },
        });
        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.json(), { ok: true, authMethod: 'bearer' });
      }

      const lowerCaseScheme = await app.inject({
        method: 'POST',
        url: '/test/protected',
        headers: { authorization: `bearer ${TEST_API_TOKEN}` },
      });
      assert.equal(lowerCaseScheme.statusCode, 200);
      assert.deepEqual(lowerCaseScheme.json(), { ok: true, authMethod: 'bearer' });

      const invalidHeaders = [
        'Bearer wrong-token',
        'Bearer ',
        `Bearer ${TEST_API_TOKEN} extra`,
        `Basic ${Buffer.from(`owner:${TEST_API_TOKEN}`).toString('base64')}`,
        TEST_API_TOKEN,
        '',
      ];
      for (const authorization of invalidHeaders) {
        const res = await app.inject({
          method: 'POST',
          url: '/test/protected',
          headers: {
            cookie: cookieHeader,
            origin: TEST_APP_ORIGIN,
            authorization,
          },
        });
        assert.equal(res.statusCode, 401, `Expected 401 for Authorization "${authorization}"`);
        assert.equal(res.json().error.code, 'UNAUTHORIZED');
      }
    } finally {
      await app.close();
      db.close();
    }
  });

  it('fails closed when API_TOKEN_HASH is unset and distinguishes unconfigured vs invalid for /mcp', async () => {
    const { app, db, clock } = await createTestApp({ API_TOKEN_HASH: '' });
    try {
      const status = await app.inject({
        method: 'GET',
        url: '/api/admin/session',
        headers: { authorization: `Bearer ${TEST_API_TOKEN}` },
      });
      assert.equal(status.statusCode, 200);
      assert.deepEqual(status.json(), { authenticated: false, authMethod: null });

      const protectedRes = await app.inject({
        method: 'GET',
        url: '/test/protected',
        headers: { authorization: `Bearer ${TEST_API_TOKEN}` },
      });
      assert.equal(protectedRes.statusCode, 401);
      assert.equal(protectedRes.json().error.code, 'UNAUTHORIZED');

      const repo = new AuthRepository(db);
      const unconfiguredService = new AuthService({
        repository: repo,
        clock: clock.now,
        ownerPasswordHash: testPasswordHash,
        apiTokenHash: null,
      });
      assert.equal(
        unconfiguredService.verifyBearerAuthorization(`Bearer ${TEST_API_TOKEN}`),
        'unconfigured',
      );
      assert.equal(unconfiguredService.verifyBearerAuthorization(undefined), 'unconfigured');

      const configuredService = new AuthService({
        repository: repo,
        clock: clock.now,
        ownerPasswordHash: testPasswordHash,
        apiTokenHash: TEST_API_TOKEN_HASH,
      });
      assert.equal(configuredService.verifyBearerAuthorization(undefined), 'missing');
      assert.equal(configuredService.verifyBearerAuthorization(''), 'invalid');
      assert.equal(configuredService.verifyBearerAuthorization('Basic abc'), 'invalid');
      assert.equal(configuredService.verifyBearerAuthorization('Bearer wrong'), 'invalid');
      assert.equal(
        configuredService.verifyBearerAuthorization(`Bearer ${TEST_API_TOKEN}`),
        'valid',
      );
    } finally {
      await app.close();
      db.close();
    }
  });
});
