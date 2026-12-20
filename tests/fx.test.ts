import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { FxUnavailableError, ValidationError } from '../src/lib/errors.js';
import { hashPassword } from '../src/lib/password.js';
import { sha256Hex } from '../src/lib/tokens.js';
import { OWNER_SESSION_COOKIE_NAME } from '../src/modules/auth/service.js';
import {
  CBR_DAILY_JSON_URL,
  OPEN_ER_API_URL,
  createCbrProvider,
  createOpenErApiProvider,
  type FxFetch,
} from '../src/modules/fx/providers.js';
import { FxRepository } from '../src/modules/fx/repository.js';
import { FxService, normalizeCurrencyCode } from '../src/modules/fx/service.js';
import { buildServer } from '../src/server.js';

const TEST_PASSWORD = 'correct-horse-battery-staple';
const TEST_API_TOKEN = 'test-fx-static-bearer-token';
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function extractUrl(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

async function createTestApp(
  fxFetch: FxFetch,
  overrides?: Partial<NodeJS.ProcessEnv>,
  initialIso = '2026-12-20T12:00:00.000Z',
) {
  const clock = createMutableClock(initialIso);
  const config: AppConfig = loadConfig({
    NODE_ENV: 'test',
    DB_PATH: ':memory:',
    APP_ORIGIN: TEST_APP_ORIGIN,
    OWNER_PASSWORD_HASH: testPasswordHash,
    API_TOKEN_HASH: TEST_API_TOKEN_HASH,
    FX_REFRESH_INTERVAL_MS: '0',
    ...overrides,
  });
  const db = openDatabase(config.dbPath);
  runMigrations(db, { clock: clock.now });
  const app = await buildServer({ config, db, clock: clock.now, fxFetch, logger: false });
  return { app, db, clock, config };
}

async function loginAndGetCookie(
  app: Awaited<ReturnType<typeof createTestApp>>['app'],
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/admin/session',
    payload: { password: TEST_PASSWORD },
  });
  assert.equal(res.statusCode, 200);
  const header = res.headers['set-cookie'];
  const first = Array.isArray(header) ? header[0] : header;
  assert.ok(first !== undefined);
  return first.split(';')[0] ?? '';
}

before(async () => {
  testPasswordHash = await hashPassword(TEST_PASSWORD);
});

describe('FX providers and repository', () => {
  it('fetches primary open.er-api.com snapshot, attaches timeout signal, and filters invalid entries', async () => {
    const calls: Array<{ url: string; hasSignal: boolean }> = [];
    const stubFetch: FxFetch = async (input, init) => {
      const url = extractUrl(input);
      calls.push({ url, hasSignal: init?.signal instanceof AbortSignal });
      assert.equal(url, OPEN_ER_API_URL);
      return jsonResponse({
        result: 'success',
        base_code: 'USD',
        rates: {
          RUB: 92.5,
          EUR: 0.9,
          BAD_CODE: 5,
          GBP: 0,
          CHF: -1,
          CAD: '1.35',
        },
      });
    };

    const clock = createMutableClock('2026-12-20T12:00:00.000Z');
    const db = openDatabase(':memory:');
    runMigrations(db, { clock: clock.now });
    try {
      const repo = new FxRepository(db);
      const service = new FxService({
        repository: repo,
        providers: [createOpenErApiProvider(stubFetch), createCbrProvider(stubFetch)],
        clock: clock.now,
      });

      const result = await service.refresh();
      assert.deepEqual(result, {
        provider: 'open.er-api.com',
        updatedAt: '2026-12-20T12:00:00.000Z',
        count: 3,
      });
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.hasSignal, true);

      assert.deepEqual(service.getAdminCurrencies(), {
        base: 'USD',
        provider: 'open.er-api.com',
        updatedAt: '2026-12-20T12:00:00.000Z',
        currencies: ['EUR', 'RUB', 'USD'],
        rates: {
          EUR: 0.9,
          RUB: 92.5,
          USD: 1,
        },
      });
    } finally {
      db.close();
    }
  });

  it('falls back to CBR on primary failure, derives USD cross rates via RUB, and replaces snapshot atomically', async () => {
    const requestedUrls: string[] = [];
    let primaryShouldFail = false;
    const stubFetch: FxFetch = async (input) => {
      const url = extractUrl(input);
      requestedUrls.push(url);
      if (url === OPEN_ER_API_URL) {
        if (primaryShouldFail) {
          return jsonResponse({ result: 'error' }, 503);
        }
        return jsonResponse({
          result: 'success',
          base_code: 'USD',
          rates: {
            USD: 1,
            TRY: 35,
            EUR: 0.91,
            RUB: 95,
          },
        });
      }
      assert.equal(url, CBR_DAILY_JSON_URL);
      return jsonResponse({
        Valute: {
          USD: { Nominal: 1, Value: 90 },
          EUR: { Nominal: 1, Value: 100 },
          KZT: { Nominal: 100, Value: 18 },
          BAD: { Nominal: 0, Value: 10 },
          invalid: { Nominal: 1, Value: 50 },
        },
      });
    };

    const clock = createMutableClock('2026-12-20T12:00:00.000Z');
    const db = openDatabase(':memory:');
    runMigrations(db, { clock: clock.now });
    try {
      const service = new FxService({
        repository: new FxRepository(db),
        providers: [createOpenErApiProvider(stubFetch), createCbrProvider(stubFetch)],
        clock: clock.now,
      });

      await service.refresh();
      clock.advanceMs(60_000);
      primaryShouldFail = true;
      requestedUrls.length = 0;

      const fallbackResult = await service.refresh();
      assert.deepEqual(requestedUrls, [OPEN_ER_API_URL, CBR_DAILY_JSON_URL]);
      assert.deepEqual(fallbackResult, {
        provider: 'cbr-xml-daily.ru',
        updatedAt: '2026-12-20T12:01:00.000Z',
        count: 4,
      });

      const snapshot = service.getAdminCurrencies();
      assert.equal(snapshot.provider, 'cbr-xml-daily.ru');
      assert.deepEqual(snapshot.currencies, ['EUR', 'KZT', 'RUB', 'USD']);
      // Stale currency TRY from prior primary snapshot must not remain.
      assert.equal(snapshot.rates['TRY'], undefined);
      assert.equal(snapshot.rates['USD'], 1);
      assert.equal(snapshot.rates['RUB'], 90);
      assert.ok(Math.abs((snapshot.rates['EUR'] ?? 0) - 0.9) < 1e-12);
      assert.ok(Math.abs((snapshot.rates['KZT'] ?? 0) - 500) < 1e-12);
    } finally {
      db.close();
    }
  });

  it('rejects malformed primary payloads and falls back to CBR', async () => {
    const invalidPayloads: unknown[] = [
      null,
      { result: 'error', base_code: 'USD', rates: { EUR: 0.9 } },
      { result: 'success', base_code: 'EUR', rates: { EUR: 1 } },
      { result: 'success', base_code: 'USD', rates: { USD: -1, EUR: 0.9 } },
      { result: 'success', base_code: 'USD', rates: { USD: 1 } },
    ];

    for (const payload of invalidPayloads) {
      const stubFetch: FxFetch = async (input) => {
        const url = extractUrl(input);
        if (url === OPEN_ER_API_URL) {
          return jsonResponse(payload);
        }
        return jsonResponse({
          Valute: {
            USD: { Nominal: 1, Value: 90 },
            EUR: { Nominal: 1, Value: 99 },
          },
        });
      };

      const clock = createMutableClock('2026-12-20T12:00:00.000Z');
      const db = openDatabase(':memory:');
      runMigrations(db, { clock: clock.now });
      try {
        const service = new FxService({
          repository: new FxRepository(db),
          providers: [createOpenErApiProvider(stubFetch), createCbrProvider(stubFetch)],
          clock: clock.now,
        });
        const res = await service.refresh();
        assert.equal(res.provider, 'cbr-xml-daily.ru');
        assert.equal(res.count, 3);
      } finally {
        db.close();
      }
    }
  });

  it('throws FxUnavailableError and preserves previously cached rates when both providers fail', async () => {
    let failAll = false;
    const stubFetch: FxFetch = async () => {
      if (failAll) {
        throw new Error('network unreachable');
      }
      return jsonResponse({
        result: 'success',
        base_code: 'USD',
        rates: { USD: 1, RUB: 90, EUR: 0.9 },
      });
    };

    const clock = createMutableClock('2026-12-20T12:00:00.000Z');
    const db = openDatabase(':memory:');
    runMigrations(db, { clock: clock.now });
    try {
      const service = new FxService({
        repository: new FxRepository(db),
        providers: [createOpenErApiProvider(stubFetch), createCbrProvider(stubFetch)],
        clock: clock.now,
      });

      await service.refresh();
      const beforeFailure = service.getAdminCurrencies();

      clock.advanceMs(3_600_000);
      failAll = true;
      await assert.rejects(() => service.refresh(), (err: unknown) => {
        assert.ok(err instanceof FxUnavailableError);
        assert.equal(err.code, 'FX_UNAVAILABLE');
        assert.equal(err.statusCode, 503);
        return true;
      });

      assert.deepEqual(service.getAdminCurrencies(), beforeFailure);
    } finally {
      db.close();
    }
  });

  it('deduplicates concurrent in-flight refresh calls', async () => {
    const gate = createDeferred<Response>();
    let fetchCount = 0;
    const stubFetch: FxFetch = async () => {
      fetchCount += 1;
      return gate.promise;
    };

    const clock = createMutableClock('2026-12-20T12:00:00.000Z');
    const db = openDatabase(':memory:');
    runMigrations(db, { clock: clock.now });
    try {
      const service = new FxService({
        repository: new FxRepository(db),
        providers: [createOpenErApiProvider(stubFetch), createCbrProvider(stubFetch)],
        clock: clock.now,
      });

      const p1 = service.refresh();
      const p2 = service.refresh();
      gate.resolve(
        jsonResponse({
          result: 'success',
          base_code: 'USD',
          rates: { USD: 1, RUB: 91 },
        }),
      );

      const [r1, r2] = await Promise.all([p1, p2]);
      assert.equal(fetchCount, 1);
      assert.deepEqual(r1, r2);
    } finally {
      db.close();
    }
  });
});

describe('FX conversion math and currency normalization', () => {
  it('bypasses FX lookup for same-currency conversion even with empty cache', () => {
    const clock = createMutableClock('2026-12-20T12:00:00.000Z');
    const db = openDatabase(':memory:');
    runMigrations(db, { clock: clock.now });
    try {
      const service = new FxService({
        repository: new FxRepository(db),
        providers: [],
        clock: clock.now,
      });

      assert.equal(normalizeCurrencyCode(' rub '), 'RUB');
      assert.equal(service.convertMinor(299950, 'rub', 'RUB'), 299950);
      assert.equal(service.convertMinor(0, 'JPY', 'jpy'), 0);

      assert.throws(
        () => service.convertMinor(1000, 'RUB', 'USD'),
        (err: unknown) => err instanceof FxUnavailableError && err.statusCode === 503,
      );
      assert.throws(
        () => service.convertMinor(1000, 'US', 'USD'),
        (err: unknown) => err instanceof ValidationError && err.statusCode === 400,
      );
      assert.throws(
        () => service.convertMinor(-1, 'USD', 'USD'),
        (err: unknown) => err instanceof ValidationError && err.statusCode === 400,
      );
      assert.throws(
        () => service.convertMinor(12.5, 'USD', 'USD'),
        (err: unknown) => err instanceof ValidationError && err.statusCode === 400,
      );
    } finally {
      db.close();
    }
  });

  it('converts uniform x100 minor units across currencies via USD base rates and throws on uncached currencies', () => {
    const clock = createMutableClock('2026-12-20T12:00:00.000Z');
    const db = openDatabase(':memory:');
    runMigrations(db, { clock: clock.now });
    try {
      const repo = new FxRepository(db);
      repo.replaceSnapshot('open.er-api.com', '2026-12-20T12:00:00.000Z', 'USD', {
        USD: 1,
        RUB: 90,
        EUR: 0.9,
        JPY: 150,
      });
      const service = new FxService({
        repository: repo,
        providers: [],
        clock: clock.now,
      });

      // 9,000.00 RUB (900000 minor) -> 100.00 USD (10000 minor)
      assert.equal(service.convertMinor(900_000, 'RUB', 'USD'), 10_000);
      // 9,000.00 RUB -> 90.00 EUR (9000 minor)
      assert.equal(service.convertMinor(900_000, 'RUB', 'EUR'), 9_000);
      // 100.00 RUB -> 1.11 USD (10000 * 1 / 90 = 111.11 -> 111 minor)
      assert.equal(service.convertMinor(10_000, 'RUB', 'USD'), 111);
      // Uniform x100 minor units apply to JPY per ADR 0003: 10.00 USD -> 1500.00 JPY (150000 minor).
      assert.equal(service.convertMinor(1_000, 'USD', 'JPY'), 150_000);

      assert.throws(
        () => service.convertMinor(10_000, 'RUB', 'KZT'),
        (err: unknown) => err instanceof FxUnavailableError && err.code === 'FX_UNAVAILABLE',
      );
      assert.throws(
        () => service.convertMinor(10_000, 'KZT', 'RUB'),
        (err: unknown) => err instanceof FxUnavailableError && err.code === 'FX_UNAVAILABLE',
      );
    } finally {
      db.close();
    }
  });
});

describe('FX periodic refresh scheduler', () => {
  it('skips startup refresh and timer when interval is 0 or cache is fresh', async () => {
    let calls = 0;
    const stubFetch: FxFetch = async () => {
      calls += 1;
      return jsonResponse({
        result: 'success',
        base_code: 'USD',
        rates: { USD: 1, RUB: 90 },
      });
    };

    const clock = createMutableClock('2026-12-20T12:00:00.000Z');
    const db = openDatabase(':memory:');
    runMigrations(db, { clock: clock.now });
    const warnings: Array<{ obj: Record<string, unknown>; msg: string }> = [];
    const logger = {
      warn(obj: Record<string, unknown>, msg: string) {
        warnings.push({ obj, msg });
      },
    };
    try {
      const repo = new FxRepository(db);
      const service = new FxService({
        repository: repo,
        providers: [createOpenErApiProvider(stubFetch)],
        clock: clock.now,
      });

      const stopDisabled = service.startPeriodicRefresh(0, logger);
      stopDisabled();
      assert.equal(calls, 0);

      repo.replaceSnapshot('open.er-api.com', '2026-12-20T11:00:00.000Z', 'USD', {
        USD: 1,
        RUB: 90,
      });
      const stopFresh = service.startPeriodicRefresh(43_200_000, logger);
      stopFresh();
      assert.equal(calls, 0);
      assert.equal(warnings.length, 0);
    } finally {
      db.close();
    }
  });

  it('triggers non-blocking startup refresh when stale, logs warning on failure, and schedules unref interval', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const firstDone = createDeferred<void>();
    const secondDone = createDeferred<void>();
    let calls = 0;
    let shouldFail = false;

    const stubFetch: FxFetch = async () => {
      calls += 1;
      if (shouldFail) {
        throw new Error('upstream down');
      }
      return jsonResponse({
        result: 'success',
        base_code: 'USD',
        rates: { USD: 1, RUB: 90 },
      });
    };

    const clock = createMutableClock('2026-12-20T12:00:00.000Z');
    const db = openDatabase(':memory:');
    runMigrations(db, { clock: clock.now });
    const warnings: Array<{ obj: Record<string, unknown>; msg: string }> = [];
    const logger = {
      warn(obj: Record<string, unknown>, msg: string) {
        warnings.push({ obj, msg });
        secondDone.resolve();
      },
    };
    const repo = new FxRepository(db);
    const originalReplace = repo.replaceSnapshot.bind(repo);
    repo.replaceSnapshot = (...args) => {
      const count = originalReplace(...args);
      firstDone.resolve();
      return count;
    };
    const service = new FxService({
      repository: repo,
      providers: [createOpenErApiProvider(stubFetch)],
      clock: clock.now,
    });

    const stop = service.startPeriodicRefresh(43_200_000, logger);
    try {
      await firstDone.promise;
      // Drain microtasks so refresh().finally() clears inFlightRefresh before the next tick.
      await setImmediate();
      assert.equal(calls, 1);
      assert.equal(service.getUpdatedAt(), '2026-12-20T12:00:00.000Z');

      shouldFail = true;
      clock.advanceMs(43_200_000);
      t.mock.timers.tick(43_200_000);
      await secondDone.promise;
      assert.equal(calls, 2);
      assert.equal(warnings.length, 1);
      assert.equal(service.getUpdatedAt(), '2026-12-20T12:00:00.000Z');

      stop();
      t.mock.timers.tick(43_200_000);
      assert.equal(calls, 2);
    } finally {
      stop();
      db.close();
    }
  });
});

describe('FX HTTP routes', () => {
  it('serves empty cache on public endpoint, gates admin endpoints, and never auto-fetches inside buildServer', async () => {
    let fetchCalls = 0;
    const stubFetch: FxFetch = async () => {
      fetchCalls += 1;
      return jsonResponse({
        result: 'success',
        base_code: 'USD',
        rates: { USD: 1, RUB: 92, EUR: 0.9 },
      });
    };

    const { app, db } = await createTestApp(stubFetch, { FX_REFRESH_INTERVAL_MS: '43200000' });
    try {
      assert.equal(fetchCalls, 0);

      const pubEmpty = await app.inject({ method: 'GET', url: '/api/public/currencies' });
      assert.equal(pubEmpty.statusCode, 200);
      assert.deepEqual(pubEmpty.json(), {
        base: 'USD',
        updatedAt: null,
        currencies: [],
        rates: {},
      });

      const adminUnauth = await app.inject({ method: 'GET', url: '/api/admin/currencies' });
      assert.equal(adminUnauth.statusCode, 401);
      assert.equal(adminUnauth.json().error.code, 'UNAUTHORIZED');

      const refreshUnauth = await app.inject({
        method: 'POST',
        url: '/api/admin/currencies/refresh',
      });
      assert.equal(refreshUnauth.statusCode, 401);
      assert.equal(refreshUnauth.json().error.code, 'UNAUTHORIZED');

      const cookieHeader = await loginAndGetCookie(app);
      assert.ok(cookieHeader.startsWith(`${OWNER_SESSION_COOKIE_NAME}=`));

      const adminEmpty = await app.inject({
        method: 'GET',
        url: '/api/admin/currencies',
        headers: { cookie: cookieHeader },
      });
      assert.equal(adminEmpty.statusCode, 200);
      assert.deepEqual(adminEmpty.json(), {
        base: 'USD',
        provider: null,
        updatedAt: null,
        currencies: [],
        rates: {},
      });
      assert.equal(fetchCalls, 0);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('enforces CSRF on cookie refresh, accepts Bearer refresh, and returns 503 while preserving cache on double failure', async () => {
    let failAll = false;
    const stubFetch: FxFetch = async (input) => {
      if (failAll) {
        return jsonResponse({ error: 'down' }, 502);
      }
      const url = extractUrl(input);
      if (url === OPEN_ER_API_URL) {
        return jsonResponse({
          result: 'success',
          base_code: 'USD',
          rates: { USD: 1, RUB: 92, EUR: 0.9 },
        });
      }
      return jsonResponse({ error: 'unexpected' }, 500);
    };

    const { app, db, clock } = await createTestApp(stubFetch);
    try {
      const cookieHeader = await loginAndGetCookie(app);

      const missingOrigin = await app.inject({
        method: 'POST',
        url: '/api/admin/currencies/refresh',
        headers: { cookie: cookieHeader },
      });
      assert.equal(missingOrigin.statusCode, 403);
      assert.equal(missingOrigin.json().error.code, 'FORBIDDEN');

      const invalidBearer = await app.inject({
        method: 'POST',
        url: '/api/admin/currencies/refresh',
        headers: {
          cookie: cookieHeader,
          origin: TEST_APP_ORIGIN,
          authorization: 'Bearer wrong-token',
        },
      });
      assert.equal(invalidBearer.statusCode, 401);
      assert.equal(invalidBearer.json().error.code, 'UNAUTHORIZED');

      const cookieRefresh = await app.inject({
        method: 'POST',
        url: '/api/admin/currencies/refresh',
        headers: {
          cookie: cookieHeader,
          origin: TEST_APP_ORIGIN,
        },
      });
      assert.equal(cookieRefresh.statusCode, 200);
      assert.deepEqual(cookieRefresh.json(), {
        provider: 'open.er-api.com',
        updatedAt: '2026-12-20T12:00:00.000Z',
        count: 3,
      });

      clock.advanceMs(120_000);
      const bearerRefresh = await app.inject({
        method: 'POST',
        url: '/api/admin/currencies/refresh',
        headers: {
          authorization: `Bearer ${TEST_API_TOKEN}`,
        },
      });
      assert.equal(bearerRefresh.statusCode, 200);
      assert.deepEqual(bearerRefresh.json(), {
        provider: 'open.er-api.com',
        updatedAt: '2026-12-20T12:02:00.000Z',
        count: 3,
      });

      clock.advanceMs(120_000);
      failAll = true;
      const failedRefresh = await app.inject({
        method: 'POST',
        url: '/api/admin/currencies/refresh',
        headers: {
          authorization: `Bearer ${TEST_API_TOKEN}`,
        },
      });
      assert.equal(failedRefresh.statusCode, 503);
      assert.equal(failedRefresh.json().error.code, 'FX_UNAVAILABLE');

      const pubAfterFailure = await app.inject({ method: 'GET', url: '/api/public/currencies' });
      assert.equal(pubAfterFailure.statusCode, 200);
      assert.deepEqual(pubAfterFailure.json(), {
        base: 'USD',
        updatedAt: '2026-12-20T12:02:00.000Z',
        currencies: ['EUR', 'RUB', 'USD'],
        rates: { EUR: 0.9, RUB: 92, USD: 1 },
      });

      const adminAfterFailure = await app.inject({
        method: 'GET',
        url: '/api/admin/currencies',
        headers: { authorization: `Bearer ${TEST_API_TOKEN}` },
      });
      assert.equal(adminAfterFailure.statusCode, 200);
      assert.deepEqual(adminAfterFailure.json(), {
        base: 'USD',
        provider: 'open.er-api.com',
        updatedAt: '2026-12-20T12:02:00.000Z',
        currencies: ['EUR', 'RUB', 'USD'],
        rates: { EUR: 0.9, RUB: 92, USD: 1 },
      });
    } finally {
      await app.close();
      db.close();
    }
  });

  it('does not fall back to secondary provider or map to 503 when DB persistence fails', async () => {
    const requestedUrls: string[] = [];
    const stubFetch: FxFetch = async (input) => {
      const url = extractUrl(input);
      requestedUrls.push(url);
      if (url === OPEN_ER_API_URL) {
        return jsonResponse({
          result: 'success',
          base_code: 'USD',
          rates: { USD: 1, RUB: 92, EUR: 0.9 },
        });
      }
      return jsonResponse({ error: 'unexpected fallback call' }, 500);
    };

    const { app, db } = await createTestApp(stubFetch);
    try {
      const seedRes = await app.inject({
        method: 'POST',
        url: '/api/admin/currencies/refresh',
        headers: { authorization: `Bearer ${TEST_API_TOKEN}` },
      });
      assert.equal(seedRes.statusCode, 200);
      requestedUrls.length = 0;

      db.exec(
        `CREATE TRIGGER fail_fx_write BEFORE INSERT ON fx_rates
         BEGIN
           SELECT RAISE(ABORT, 'disk full');
         END;`,
      );

      const res = await app.inject({
        method: 'POST',
        url: '/api/admin/currencies/refresh',
        headers: { authorization: `Bearer ${TEST_API_TOKEN}` },
      });
      assert.deepEqual(requestedUrls, [OPEN_ER_API_URL]);
      assert.equal(res.statusCode, 500);
      assert.deepEqual(res.json(), {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Internal server error',
        },
      });
      assert.equal(res.body.includes('disk full'), false);

      // Failed transaction rolled back, preserving previously cached snapshot.
      const pubAfterDbError = await app.inject({ method: 'GET', url: '/api/public/currencies' });
      assert.equal(pubAfterDbError.statusCode, 200);
      assert.deepEqual(pubAfterDbError.json(), {
        base: 'USD',
        updatedAt: '2026-12-20T12:00:00.000Z',
        currencies: ['EUR', 'RUB', 'USD'],
        rates: { EUR: 0.9, RUB: 92, USD: 1 },
      });
    } finally {
      await app.close();
      db.close();
    }
  });
});
