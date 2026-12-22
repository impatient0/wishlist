import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, before, beforeEach, describe, it } from 'node:test';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { hashPassword } from '../src/lib/password.js';
import { normalizeRecoveryCode, sha256Hex } from '../src/lib/tokens.js';
import { ReservationsRepository } from '../src/modules/reservations/repository.js';
import {
  VISITOR_SESSION_COOKIE_NAME,
  VISITOR_SESSION_TTL_SECONDS,
} from '../src/modules/reservations/service.js';
import type { PublicItemDto, PublicViewResponse, ViewConfigDto } from '../src/modules/views/schemas.js';
import { buildServer } from '../src/server.js';

const TEST_PASSWORD = 'correct-horse-battery-staple';
const TEST_API_TOKEN = 'test-reservations-bearer-token-high-entropy';
const TEST_API_TOKEN_HASH = sha256Hex(TEST_API_TOKEN);
const TEST_APP_ORIGIN = 'https://wishlist.example.com';
const RECOVERY_CODE_PATTERN =
  /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

const EXPECTED_ADMIN_ITEM_KEYS = [
  'archivedAt',
  'createdAt',
  'description',
  'groupId',
  'id',
  'image',
  'link',
  'name',
  'price',
  'tags',
  'updatedAt',
];

const EXPECTED_VIEW_CONFIG_KEYS = [
  'createdAt',
  'description',
  'excludedItemIds',
  'filterCurrency',
  'filterTags',
  'id',
  'includedItemIds',
  'maxPrice',
  'minPrice',
  'name',
  'selectionMode',
  'shareUrl',
  'slug',
  'updatedAt',
];

const EXPECTED_PREVIEW_ITEM_KEYS = [...EXPECTED_ADMIN_ITEM_KEYS, 'convertedPrice'].sort();

const SPOILER_FIELDS = [
  'reserved',
  'isReserved',
  'reservation',
  'reservations',
  'reservationStatus',
  'reservedAt',
  'visitorSessionId',
  'visitor',
  'hasVisitorSession',
  'recoveryCode',
  'recoveryTokenHash',
];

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

function authBearerHeaders() {
  return { authorization: `Bearer ${TEST_API_TOKEN}` };
}

function createStubFxFetch(rates: Record<string, number>) {
  return async (): Promise<Response> => {
    return new Response(
      JSON.stringify({
        result: 'success',
        base_code: 'USD',
        rates,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
}

function assertPublicPrivacyHeaders(headers: Record<string, unknown>) {
  assert.equal(headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal(headers['referrer-policy'], 'no-referrer');
}

function assertNoSpoilerFields(obj: Record<string, unknown>, expectedKeys: string[]) {
  assert.deepEqual(Object.keys(obj).sort(), expectedKeys);
  for (const forbidden of SPOILER_FIELDS) {
    assert.equal(forbidden in obj, false, `Unexpected spoiler field "${forbidden}"`);
  }
}

function getSetCookieHeader(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie'];
  if (typeof raw === 'string') {
    return raw;
  }
  if (Array.isArray(raw) && typeof raw[0] === 'string') {
    return raw[0];
  }
  assert.fail('Expected Set-Cookie header');
}

function extractVisitorCookie(headers: Record<string, unknown>, cookies: Array<{ name: string; value: string }>) {
  const found = cookies.find((c) => c.name === VISITOR_SESSION_COOKIE_NAME);
  assert.ok(found, `Expected ${VISITOR_SESSION_COOKIE_NAME} cookie`);
  const setCookie = getSetCookieHeader(headers);
  return { token: found.value, setCookie };
}

before(async () => {
  testPasswordHash = await hashPassword(TEST_PASSWORD);
});

describe('no-account visitor reservations and cross-browser recovery', () => {
  let tempDir: string;
  let db: ReturnType<typeof openDatabase>;
  let config: AppConfig;
  let clock: ReturnType<typeof createMutableClock>;
  let app: Awaited<ReturnType<typeof buildServer>>;

  beforeEach(async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'wishlist-reservations-test-'));
    db = openDatabase(':memory:');
    clock = createMutableClock('2026-12-20T12:00:00.000Z');
    runMigrations(db, { clock: clock.now });
    config = loadConfig({
      NODE_ENV: 'test',
      DATA_DIR: tempDir,
      DB_PATH: ':memory:',
      APP_ORIGIN: TEST_APP_ORIGIN,
      OWNER_PASSWORD_HASH: testPasswordHash,
      API_TOKEN_HASH: TEST_API_TOKEN_HASH,
      FX_REFRESH_INTERVAL_MS: '0',
    });
    app = await buildServer({
      config,
      db,
      clock: clock.now,
      fxFetch: createStubFxFetch({ USD: 1, EUR: 0.9, RUB: 100 }),
      logger: false,
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  async function createItem(input: {
    name: string;
    price?: { amount: number; currency: string } | null;
    tags?: string[];
    groupId?: string | null;
  }): Promise<{ id: string; name: string }> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/items',
      headers: authBearerHeaders(),
      payload: input,
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json().item;
  }

  async function createGroup(input: {
    name: string;
    description?: string;
    itemIds?: string[];
  }): Promise<{ id: string; name: string }> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/groups',
      headers: authBearerHeaders(),
      payload: input,
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json().group;
  }

  async function createView(payload: Record<string, unknown>): Promise<ViewConfigDto> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/views',
      headers: authBearerHeaders(),
      payload,
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json().view;
  }

  it('creates visitor session on first reserve with hashed-at-rest credentials, omits recoveryCode on subsequent and idempotent reserves, and rejects conflicts without orphan sessions', async () => {
    const itemA = await createItem({ name: 'Mechanical Keyboard', tags: ['tech'] });
    const itemB = await createItem({ name: 'Pour-over Kettle', tags: ['home'] });
    const view = await createView({
      name: 'Friends View',
      selectionMode: 'manual',
      includedItemIds: [itemA.id, itemB.id],
    });

    // First reservation mints cookie + returns one-time Crockford Base32 recoveryCode.
    const firstRes = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemA.id}/reserve`,
    });
    assert.equal(firstRes.statusCode, 200, firstRes.body);
    assertPublicPrivacyHeaders(firstRes.headers as Record<string, unknown>);

    const firstBody = firstRes.json() as {
      itemId: string;
      reservationStatus: string;
      recoveryCode?: string;
    };
    assert.equal(firstBody.itemId, itemA.id);
    assert.equal(firstBody.reservationStatus, 'reserved_by_me');
    assert.ok(firstBody.recoveryCode);
    assert.match(firstBody.recoveryCode, RECOVERY_CODE_PATTERN);

    const { token: visitor1Token, setCookie } = extractVisitorCookie(
      firstRes.headers as Record<string, unknown>,
      firstRes.cookies,
    );
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.match(setCookie, /Path=\//i);
    assert.match(setCookie, new RegExp(`Max-Age=${VISITOR_SESSION_TTL_SECONDS}`));
    assert.doesNotMatch(setCookie, /;\s*Secure\b/i);

    // SQLite stores SHA-256 digests only — never plaintext cookie tokens or recovery codes.
    const sessionRow = db
      .prepare(`SELECT id, recovery_token_hash, created_at, last_seen_at FROM visitor_sessions`)
      .get() as { id: string; recovery_token_hash: string; created_at: string; last_seen_at: string };
    assert.equal(
      sessionRow.recovery_token_hash,
      sha256Hex(normalizeRecoveryCode(firstBody.recoveryCode)),
    );
    assert.notEqual(sessionRow.recovery_token_hash, firstBody.recoveryCode);
    assert.equal(sessionRow.created_at, '2026-12-20T12:00:00.000Z');
    assert.equal(sessionRow.last_seen_at, '2026-12-20T12:00:00.000Z');

    const cookieRow = db
      .prepare(`SELECT token_hash, visitor_session_id FROM visitor_cookie_tokens`)
      .get() as { token_hash: string; visitor_session_id: string };
    assert.equal(cookieRow.token_hash, sha256Hex(visitor1Token));
    assert.notEqual(cookieRow.token_hash, visitor1Token);
    assert.equal(cookieRow.visitor_session_id, sessionRow.id);

    // Idempotent re-reserve by same visitor returns 200 without recoveryCode, Set-Cookie, or duplicate rows.
    clock.advanceMs(10_000);
    const idempotentRes = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemA.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1Token },
    });
    assert.equal(idempotentRes.statusCode, 200, idempotentRes.body);
    assertPublicPrivacyHeaders(idempotentRes.headers as Record<string, unknown>);
    assert.deepEqual(idempotentRes.json(), {
      itemId: itemA.id,
      reservationStatus: 'reserved_by_me',
    });
    assert.equal('recoveryCode' in idempotentRes.json(), false);
    assert.equal(idempotentRes.headers['set-cookie'], undefined);

    const reservationCountAfterIdempotent = db
      .prepare(`SELECT COUNT(*) AS count FROM reservations`)
      .get() as { count: number };
    assert.equal(reservationCountAfterIdempotent.count, 1);

    // Subsequent reservation by same visitor reuses session and omits recoveryCode.
    clock.advanceMs(10_000);
    const secondRes = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemB.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1Token },
    });
    assert.equal(secondRes.statusCode, 200, secondRes.body);
    assert.deepEqual(secondRes.json(), {
      itemId: itemB.id,
      reservationStatus: 'reserved_by_me',
    });
    assert.equal('recoveryCode' in secondRes.json(), false);
    assert.equal(secondRes.headers['set-cookie'], undefined);

    const updatedSessionRow = db
      .prepare(`SELECT last_seen_at FROM visitor_sessions WHERE id = ?`)
      .get(sessionRow.id) as { last_seen_at: string };
    assert.equal(updatedSessionRow.last_seen_at, '2026-12-20T12:00:20.000Z');

    // Conflicting reserve by second anonymous caller -> 409 ALREADY_RESERVED, no orphan visitor session or cookie.
    const conflictAnon = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemA.id}/reserve`,
    });
    assert.equal(conflictAnon.statusCode, 409);
    assert.equal(conflictAnon.json().error.code, 'ALREADY_RESERVED');
    assertPublicPrivacyHeaders(conflictAnon.headers as Record<string, unknown>);
    assert.equal(conflictAnon.headers['set-cookie'], undefined);

    // Conflicting reserve with a stale/invalid cookie -> 409 ALREADY_RESERVED, no orphan visitor session or cookie.
    const conflictStale = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemA.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: 'stale-unknown-cookie' },
    });
    assert.equal(conflictStale.statusCode, 409);
    assert.equal(conflictStale.json().error.code, 'ALREADY_RESERVED');
    assert.equal(conflictStale.headers['set-cookie'], undefined);

    const visitorCount = db
      .prepare(`SELECT COUNT(*) AS count FROM visitor_sessions`)
      .get() as { count: number };
    assert.equal(visitorCount.count, 1);

    // Invalid cookie on an AVAILABLE item mints a fresh visitor session and returns recoveryCode.
    const itemC = await createItem({ name: 'Notebook' });
    await app.inject({
      method: 'PATCH',
      url: `/api/admin/views/${view.id}`,
      headers: authBearerHeaders(),
      payload: { includedItemIds: [itemA.id, itemB.id, itemC.id] },
    });
    const staleOnAvailable = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemC.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: 'stale-unknown-cookie' },
    });
    assert.equal(staleOnAvailable.statusCode, 200);
    assert.match(staleOnAvailable.json().recoveryCode, RECOVERY_CODE_PATTERN);
    const { token: visitor2Token } = extractVisitorCookie(
      staleOnAvailable.headers as Record<string, unknown>,
      staleOnAvailable.cookies,
    );
    assert.notEqual(visitor2Token, visitor1Token);

    // Conflicting reserve by a different valid visitor also returns 409 ALREADY_RESERVED.
    const conflictOtherVisitor = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemA.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor2Token },
    });
    assert.equal(conflictOtherVisitor.statusCode, 409);
    assert.equal(conflictOtherVisitor.json().error.code, 'ALREADY_RESERVED');
  });

  it('sets Secure attribute on visitor_session cookie in production mode for both reserve and recover', async () => {
    const prodDb = openDatabase(':memory:');
    runMigrations(prodDb, { clock: clock.now });
    const prodConfig = loadConfig({
      NODE_ENV: 'production',
      DATA_DIR: tempDir,
      DB_PATH: ':memory:',
      APP_ORIGIN: TEST_APP_ORIGIN,
      OWNER_PASSWORD_HASH: testPasswordHash,
      API_TOKEN_HASH: TEST_API_TOKEN_HASH,
      FX_REFRESH_INTERVAL_MS: '0',
    });
    const prodApp = await buildServer({
      config: prodConfig,
      db: prodDb,
      clock: clock.now,
      fxFetch: createStubFxFetch({ USD: 1 }),
      logger: false,
    });
    await prodApp.ready();

    try {
      const itemRes = await prodApp.inject({
        method: 'POST',
        url: '/api/admin/items',
        headers: authBearerHeaders(),
        payload: { name: 'Prod Item' },
      });
      const itemId = itemRes.json().item.id as string;

      const viewRes = await prodApp.inject({
        method: 'POST',
        url: '/api/admin/views',
        headers: authBearerHeaders(),
        payload: { name: 'Prod View', selectionMode: 'manual', includedItemIds: [itemId] },
      });
      const slug = viewRes.json().view.slug as string;

      const reserveRes = await prodApp.inject({
        method: 'POST',
        url: `/api/public/views/${slug}/items/${itemId}/reserve`,
      });
      assert.equal(reserveRes.statusCode, 200);
      const { setCookie: reserveCookie } = extractVisitorCookie(
        reserveRes.headers as Record<string, unknown>,
        reserveRes.cookies,
      );
      assert.match(reserveCookie, /HttpOnly/i);
      assert.match(reserveCookie, /SameSite=Lax/i);
      assert.match(reserveCookie, /Path=\//i);
      assert.match(reserveCookie, /;\s*Secure\b/i);
      assert.match(reserveCookie, new RegExp(`Max-Age=${VISITOR_SESSION_TTL_SECONDS}`));

      const recoverRes = await prodApp.inject({
        method: 'POST',
        url: '/api/public/visitor/recover',
        payload: { recoveryCode: reserveRes.json().recoveryCode },
      });
      assert.equal(recoverRes.statusCode, 200);
      const { setCookie: recoverCookie } = extractVisitorCookie(
        recoverRes.headers as Record<string, unknown>,
        recoverRes.cookies,
      );
      assert.match(recoverCookie, /HttpOnly/i);
      assert.match(recoverCookie, /SameSite=Lax/i);
      assert.match(recoverCookie, /Path=\//i);
      assert.match(recoverCookie, /;\s*Secure\b/i);
      assert.match(recoverCookie, new RegExp(`Max-Age=${VISITOR_SESSION_TTL_SECONDS}`));
    } finally {
      await prodApp.close();
      prodDb.close();
    }
  });

  it('projects reservations globally across views and enforces view-membership authorization on reserve and unreserve', async () => {
    const sharedItem = await createItem({ name: 'Shared Espresso Cup', tags: ['kitchen'] });
    const excludedItem = await createItem({ name: 'Excluded Secret Gift', tags: ['kitchen'] });
    const archivedItem = await createItem({ name: 'Archived Gift', tags: ['kitchen'] });
    const offTagItem = await createItem({ name: 'Off-tag Gift', tags: ['tech'] });

    await app.inject({
      method: 'POST',
      url: `/api/admin/items/${archivedItem.id}/archive`,
      headers: authBearerHeaders(),
    });

    const viewA = await createView({
      name: 'View A',
      selectionMode: 'dynamic',
      filterTags: ['kitchen'],
      excludedItemIds: [excludedItem.id],
    });
    const viewB = await createView({
      name: 'View B',
      selectionMode: 'manual',
      includedItemIds: [sharedItem.id],
    });
    const emptyView = await createView({
      name: 'Empty View',
      selectionMode: 'manual',
    });

    // Reserve in View A.
    const reserveRes = await app.inject({
      method: 'POST',
      url: `/api/public/views/${viewA.slug}/items/${sharedItem.id}/reserve`,
    });
    assert.equal(reserveRes.statusCode, 200);
    const { token: visitor1 } = extractVisitorCookie(
      reserveRes.headers as Record<string, unknown>,
      reserveRes.cookies,
    );

    // Create a second independent visitor by reserving offTagItem in another view.
    const viewC = await createView({
      name: 'View C',
      selectionMode: 'manual',
      includedItemIds: [offTagItem.id],
    });
    const visitor2Reserve = await app.inject({
      method: 'POST',
      url: `/api/public/views/${viewC.slug}/items/${offTagItem.id}/reserve`,
    });
    const { token: visitor2 } = extractVisitorCookie(
      visitor2Reserve.headers as Record<string, unknown>,
      visitor2Reserve.cookies,
    );

    // View B reflects reserved_by_me for visitor1, reserved_by_other for anon/invalid/visitor2.
    const viewBForVisitor1 = await app.inject({
      method: 'GET',
      url: `/api/public/views/${viewB.slug}`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1 },
    });
    assert.equal(viewBForVisitor1.statusCode, 200);
    assert.equal(viewBForVisitor1.json().hasVisitorSession, true);
    assert.equal(
      (viewBForVisitor1.json().items as PublicItemDto[])[0]?.reservationStatus,
      'reserved_by_me',
    );

    const viewBAnon = await app.inject({
      method: 'GET',
      url: `/api/public/views/${viewB.slug}`,
    });
    assert.equal(viewBAnon.json().hasVisitorSession, false);
    assert.equal(
      (viewBAnon.json().items as PublicItemDto[])[0]?.reservationStatus,
      'reserved_by_other',
    );

    const viewBInvalidCookie = await app.inject({
      method: 'GET',
      url: `/api/public/views/${viewB.slug}`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: 'bogus-token' },
    });
    assert.equal(viewBInvalidCookie.json().hasVisitorSession, false);
    assert.equal(
      (viewBInvalidCookie.json().items as PublicItemDto[])[0]?.reservationStatus,
      'reserved_by_other',
    );

    const viewBForVisitor2 = await app.inject({
      method: 'GET',
      url: `/api/public/views/${viewB.slug}`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor2 },
    });
    assert.equal(viewBForVisitor2.json().hasVisitorSession, true);
    assert.equal(
      (viewBForVisitor2.json().items as PublicItemDto[])[0]?.reservationStatus,
      'reserved_by_other',
    );

    // Empty view still accurately reports hasVisitorSession.
    const emptyForVisitor1 = await app.inject({
      method: 'GET',
      url: `/api/public/views/${emptyView.slug}`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1 },
    });
    assert.equal(emptyForVisitor1.json().hasVisitorSession, true);
    assert.deepEqual(emptyForVisitor1.json().items, []);

    // Cannot reserve or unreserve excluded, archived, filter-hidden, or unknown-slug items -> 404.
    const hiddenTargets = [
      { slug: viewA.slug, itemId: excludedItem.id },
      { slug: viewA.slug, itemId: archivedItem.id },
      { slug: viewA.slug, itemId: offTagItem.id },
      { slug: viewB.slug, itemId: offTagItem.id },
      { slug: 'unknown-slug', itemId: sharedItem.id },
      { slug: viewA.slug, itemId: 'unknown-item' },
    ];
    for (const target of hiddenTargets) {
      const postRes = await app.inject({
        method: 'POST',
        url: `/api/public/views/${target.slug}/items/${target.itemId}/reserve`,
        cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1 },
      });
      assert.equal(postRes.statusCode, 404, `Expected 404 for POST ${JSON.stringify(target)}`);
      assert.equal(postRes.json().error.code, 'NOT_FOUND');
      assertPublicPrivacyHeaders(postRes.headers as Record<string, unknown>);

      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/public/views/${target.slug}/items/${target.itemId}/reserve`,
        cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1 },
      });
      assert.equal(delRes.statusCode, 404, `Expected 404 for DELETE ${JSON.stringify(target)}`);
      assert.equal(delRes.json().error.code, 'NOT_FOUND');
      assertPublicPrivacyHeaders(delRes.headers as Record<string, unknown>);
    }

    // DELETE on hidden item without cookie still returns 404 (view membership checked first per ADR 0004).
    const unauthHiddenDel = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${viewA.slug}/items/${excludedItem.id}/reserve`,
    });
    assert.equal(unauthHiddenDel.statusCode, 404);
    assert.equal(unauthHiddenDel.json().error.code, 'NOT_FOUND');
    assertPublicPrivacyHeaders(unauthHiddenDel.headers as Record<string, unknown>);
  });

  it('enforces unreserve authorization and idempotency', async () => {
    const reservedItem = await createItem({ name: 'Reserved Lamp' });
    const unreservedItem = await createItem({ name: 'Available Book' });
    const view = await createView({
      name: 'Auth Test View',
      selectionMode: 'manual',
      includedItemIds: [reservedItem.id, unreservedItem.id],
    });

    const v1Res = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${reservedItem.id}/reserve`,
    });
    const { token: visitor1 } = extractVisitorCookie(
      v1Res.headers as Record<string, unknown>,
      v1Res.cookies,
    );

    const otherItem = await createItem({ name: 'Other Item' });
    const otherView = await createView({
      name: 'Other View',
      selectionMode: 'manual',
      includedItemIds: [otherItem.id],
    });
    const v2Res = await app.inject({
      method: 'POST',
      url: `/api/public/views/${otherView.slug}/items/${otherItem.id}/reserve`,
    });
    const { token: visitor2 } = extractVisitorCookie(
      v2Res.headers as Record<string, unknown>,
      v2Res.cookies,
    );

    // No cookie -> 401 UNAUTHORIZED.
    const noCookie = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${view.slug}/items/${reservedItem.id}/reserve`,
    });
    assert.equal(noCookie.statusCode, 401);
    assert.equal(noCookie.json().error.code, 'UNAUTHORIZED');
    assertPublicPrivacyHeaders(noCookie.headers as Record<string, unknown>);

    // Invalid cookie -> 401 UNAUTHORIZED.
    const badCookie = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${view.slug}/items/${reservedItem.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: 'invalid-token' },
    });
    assert.equal(badCookie.statusCode, 401);
    assert.equal(badCookie.json().error.code, 'UNAUTHORIZED');

    // Wrong visitor -> 403 FORBIDDEN and reservation remains intact.
    const wrongVisitor = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${view.slug}/items/${reservedItem.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor2 },
    });
    assert.equal(wrongVisitor.statusCode, 403);
    assert.equal(wrongVisitor.json().error.code, 'FORBIDDEN');
    assertPublicPrivacyHeaders(wrongVisitor.headers as Record<string, unknown>);

    // Unreserving an already available item with valid cookie -> 200 idempotent.
    const idempotentUnreserve = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${view.slug}/items/${unreservedItem.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1 },
    });
    assert.equal(idempotentUnreserve.statusCode, 200);
    assert.deepEqual(idempotentUnreserve.json(), {
      itemId: unreservedItem.id,
      reservationStatus: 'available',
    });

    // Owner visitor unreserves -> 200 and status becomes available.
    const okUnreserve = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${view.slug}/items/${reservedItem.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1 },
    });
    assert.equal(okUnreserve.statusCode, 200);
    assertPublicPrivacyHeaders(okUnreserve.headers as Record<string, unknown>);
    assert.deepEqual(okUnreserve.json(), {
      itemId: reservedItem.id,
      reservationStatus: 'available',
    });

    const viewAfter = await app.inject({
      method: 'GET',
      url: `/api/public/views/${view.slug}`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1 },
    });
    const statusAfter = (viewAfter.json().items as PublicItemDto[]).find(
      (i) => i.id === reservedItem.id,
    )?.reservationStatus;
    assert.equal(statusAfter, 'available');
  });

  it('supports recovery code rotation, multi-device case/hyphen/space-insensitive recovery, and recovery rate limiting', async () => {
    const itemA = await createItem({ name: 'Vinyl Record' });
    const itemB = await createItem({ name: 'Board Game' });
    const view = await createView({
      name: 'Recovery View',
      selectionMode: 'manual',
      includedItemIds: [itemA.id, itemB.id],
    });

    // Rotating without cookie or with invalid cookie -> 401 UNAUTHORIZED.
    const rotateNoCookie = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recovery-code',
    });
    assert.equal(rotateNoCookie.statusCode, 401);
    assert.equal(rotateNoCookie.json().error.code, 'UNAUTHORIZED');

    const rotateBadCookie = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recovery-code',
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: 'not-valid' },
    });
    assert.equal(rotateBadCookie.statusCode, 401);
    assert.equal(rotateBadCookie.json().error.code, 'UNAUTHORIZED');

    // Reserve two items from browser 1.
    const firstReserve = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemA.id}/reserve`,
    });
    const initialCode = firstReserve.json().recoveryCode as string;
    const { token: browser1Cookie } = extractVisitorCookie(
      firstReserve.headers as Record<string, unknown>,
      firstReserve.cookies,
    );
    await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemB.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: browser1Cookie },
    });

    // Rotate recovery code on browser 1.
    clock.advanceMs(5_000);
    const rotateRes = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recovery-code',
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: browser1Cookie },
    });
    assert.equal(rotateRes.statusCode, 200, rotateRes.body);
    const rotatedCode = rotateRes.json().recoveryCode as string;
    assert.match(rotatedCode, RECOVERY_CODE_PATTERN);
    assert.notEqual(rotatedCode, initialCode);

    // Old recovery code is immediately invalidated -> 404 NOT_FOUND.
    const oldCodeRes = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recover',
      payload: { recoveryCode: initialCode },
    });
    assert.equal(oldCodeRes.statusCode, 404);
    assert.equal(oldCodeRes.json().error.code, 'NOT_FOUND');

    // Validation rejects empty string -> 400; whitespace/hyphens-only -> 404.
    const emptyCodeRes = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recover',
      payload: { recoveryCode: '' },
    });
    assert.equal(emptyCodeRes.statusCode, 400);
    assert.equal(emptyCodeRes.json().error.code, 'VALIDATION_ERROR');

    const blankCodeRes = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recover',
      payload: { recoveryCode: '  --  ' },
    });
    assert.equal(blankCodeRes.statusCode, 404);
    assert.equal(blankCodeRes.json().error.code, 'NOT_FOUND');

    // Recover into browser 2 using lowercase + spaces + hyphens.
    const mangledCode = `  ${rotatedCode.toLowerCase().replaceAll('-', ' - ')}  `;
    const recoverRes = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recover',
      payload: { recoveryCode: mangledCode },
    });
    assert.equal(recoverRes.statusCode, 200, recoverRes.body);
    assert.deepEqual(recoverRes.json(), { recovered: true, reservedCount: 2 });

    const { token: browser2Cookie } = extractVisitorCookie(
      recoverRes.headers as Record<string, unknown>,
      recoverRes.cookies,
    );
    assert.notEqual(browser2Cookie, browser1Cookie);

    const tokenCount = db
      .prepare(`SELECT COUNT(*) AS count FROM visitor_cookie_tokens`)
      .get() as { count: number };
    assert.equal(tokenCount.count, 2);

    // BOTH browser 1 and browser 2 see reserved_by_me simultaneously.
    for (const cookie of [browser1Cookie, browser2Cookie]) {
      const pub = await app.inject({
        method: 'GET',
        url: `/api/public/views/${view.slug}`,
        cookies: { [VISITOR_SESSION_COOKIE_NAME]: cookie },
      });
      assert.equal(pub.json().hasVisitorSession, true);
      for (const item of pub.json().items as PublicItemDto[]) {
        assert.equal(item.reservationStatus, 'reserved_by_me');
      }
    }

    // Browser 2 can unreserve an item originally reserved by browser 1; browser 1 sees the update.
    const unreserveFromB2 = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${view.slug}/items/${itemA.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: browser2Cookie },
    });
    assert.equal(unreserveFromB2.statusCode, 200);

    const pubB1 = await app.inject({
      method: 'GET',
      url: `/api/public/views/${view.slug}`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: browser1Cookie },
    });
    const statusMap = new Map(
      (pubB1.json().items as PublicItemDto[]).map((item) => [item.id, item.reservationStatus]),
    );
    assert.equal(statusMap.get(itemA.id), 'available');
    assert.equal(statusMap.get(itemB.id), 'reserved_by_me');

    // Rate limit recovery attempts per IP: 10 allowed per 15 minutes, 11th -> 429 RATE_LIMITED.
    for (let attempt = 1; attempt <= 10; attempt++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/public/visitor/recover',
        remoteAddress: '203.0.113.10',
        payload: { recoveryCode: '0000-0000-0000-0000' },
      });
      assert.equal(res.statusCode, 404, `Attempt ${attempt} should not be rate-limited`);
    }
    const eleventh = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recover',
      remoteAddress: '203.0.113.10',
      payload: { recoveryCode: '0000-0000-0000-0000' },
    });
    assert.equal(eleventh.statusCode, 429);
    assert.equal(eleventh.json().error.code, 'RATE_LIMITED');

    // Different IP is unaffected.
    const otherIp = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recover',
      remoteAddress: '203.0.113.20',
      payload: { recoveryCode: rotatedCode },
    });
    assert.equal(otherIp.statusCode, 200);
  });

  it('preserves owner spoiler protection across all admin read routes and enforces the reserved-item delete guard end-to-end', async () => {
    const itemA = await createItem({ name: 'Surprise Watch' });
    const itemB = await createItem({ name: 'Surprise Mug' });
    const view = await createView({
      name: 'Gift View',
      selectionMode: 'manual',
      includedItemIds: [itemA.id, itemB.id],
    });

    const reserveA = await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemA.id}/reserve`,
    });
    const { token: visitor } = extractVisitorCookie(
      reserveA.headers as Record<string, unknown>,
      reserveA.cookies,
    );
    await app.inject({
      method: 'POST',
      url: `/api/public/views/${view.slug}/items/${itemB.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor },
    });

    // Zero reservation or visitor leakage on every owner read endpoint.
    const listItems = await app.inject({
      method: 'GET',
      url: '/api/admin/items',
      headers: authBearerHeaders(),
    });
    assert.equal(listItems.statusCode, 200);
    for (const item of listItems.json().items as Array<Record<string, unknown>>) {
      assertNoSpoilerFields(item, EXPECTED_ADMIN_ITEM_KEYS);
    }

    const getItem = await app.inject({
      method: 'GET',
      url: `/api/admin/items/${itemA.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(getItem.statusCode, 200);
    assertNoSpoilerFields(getItem.json().item, EXPECTED_ADMIN_ITEM_KEYS);

    const listViews = await app.inject({
      method: 'GET',
      url: '/api/admin/views',
      headers: authBearerHeaders(),
    });
    assert.equal(listViews.statusCode, 200);
    for (const v of listViews.json().views as Array<Record<string, unknown>>) {
      assertNoSpoilerFields(v, EXPECTED_VIEW_CONFIG_KEYS);
    }

    const getView = await app.inject({
      method: 'GET',
      url: `/api/admin/views/${view.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(getView.statusCode, 200);
    assertNoSpoilerFields(getView.json().view, EXPECTED_VIEW_CONFIG_KEYS);

    const preview = await app.inject({
      method: 'GET',
      url: `/api/admin/views/${view.id}/preview`,
      headers: authBearerHeaders(),
    });
    assert.equal(preview.statusCode, 200);
    assertNoSpoilerFields(preview.json().view, EXPECTED_VIEW_CONFIG_KEYS);
    for (const item of preview.json().items as Array<Record<string, unknown>>) {
      assertNoSpoilerFields(item, EXPECTED_PREVIEW_ITEM_KEYS);
    }

    // Archiving a reserved item succeeds without leaking or deleting the reservation row.
    const archiveRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${itemA.id}/archive`,
      headers: authBearerHeaders(),
    });
    assert.equal(archiveRes.statusCode, 200);
    assertNoSpoilerFields(archiveRes.json().item, EXPECTED_ADMIN_ITEM_KEYS);
    const archivedReservation = db
      .prepare(`SELECT 1 AS ok FROM reservations WHERE item_id = ?`)
      .get(itemA.id);
    assert.ok(archivedReservation);

    // Default DELETE refuses reserved item -> 409 ITEM_RESERVED.
    const blockedDelete = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${itemA.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(blockedDelete.statusCode, 409);
    assert.equal(blockedDelete.json().error.code, 'ITEM_RESERVED');

    // ?force=true overrides and cascades the reservation row.
    const forceDelete = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${itemA.id}?force=true`,
      headers: authBearerHeaders(),
    });
    assert.equal(forceDelete.statusCode, 200);
    assert.deepEqual(forceDelete.json(), { deleted: true, id: itemA.id });
    const cascaded = db
      .prepare(`SELECT 1 AS ok FROM reservations WHERE item_id = ?`)
      .get(itemA.id);
    assert.equal(cascaded, undefined);

    // Item B is blocked while reserved, then deletes normally after visitor unreserves.
    const blockedB = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${itemB.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(blockedB.statusCode, 409);
    assert.equal(blockedB.json().error.code, 'ITEM_RESERVED');

    const unreserveB = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${view.slug}/items/${itemB.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor },
    });
    assert.equal(unreserveB.statusCode, 200);

    const deleteB = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${itemB.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(deleteB.statusCode, 200);
    assert.deepEqual(deleteB.json(), { deleted: true, id: itemB.id });
  });

  it('enforces cross-view group reservation exclusivity, atomic sibling swap without snipe window, generic conflict errors, and zero synthetic rows', async () => {
    const optCheap = await createItem({
      name: 'Keyboard 60%',
      price: { amount: 100, currency: 'USD' },
      tags: ['tech'],
    });
    const optMid = await createItem({
      name: 'Keyboard TKL',
      price: { amount: 250, currency: 'USD' },
      tags: ['tech'],
    });
    const optExpensive = await createItem({
      name: 'Keyboard Custom',
      price: { amount: 500, currency: 'USD' },
      tags: ['tech'],
    });
    const unrelated = await createItem({
      name: 'Notebook',
      price: { amount: 15, currency: 'USD' },
    });
    const group = await createGroup({
      name: 'Mechanical Keyboard',
      itemIds: [optCheap.id, optMid.id, optExpensive.id],
    });

    const fullView = await createView({
      name: 'Full Wishlist',
      selectionMode: 'dynamic',
    });
    const budgetView = await createView({
      name: 'Budget View',
      selectionMode: 'dynamic',
      filterCurrency: 'USD',
      maxPrice: 150,
    });

    // First reserve on optExpensive mints session + recoveryCode without switchedFromItemId.
    const firstReserve = await app.inject({
      method: 'POST',
      url: `/api/public/views/${fullView.slug}/items/${optExpensive.id}/reserve`,
    });
    assert.equal(firstReserve.statusCode, 200, firstReserve.body);
    assertPublicPrivacyHeaders(firstReserve.headers as Record<string, unknown>);
    assert.equal('switchedFromItemId' in firstReserve.json(), false);
    const recoveryCode = firstReserve.json().recoveryCode as string;
    assert.match(recoveryCode, RECOVERY_CODE_PATTERN);
    const { token: visitor1B1 } = extractVisitorCookie(
      firstReserve.headers as Record<string, unknown>,
      firstReserve.cookies,
    );

    // No synthetic sibling rows and no auto-archiving.
    const countRows = () =>
      (db.prepare(`SELECT COUNT(*) AS count FROM reservations`).get() as { count: number }).count;
    assert.equal(countRows(), 1);
    const archivedRows = db
      .prepare(`SELECT COUNT(*) AS count FROM items WHERE archived_at IS NOT NULL`)
      .get() as { count: number };
    assert.equal(archivedRows.count, 0);

    // Idempotent re-reserve on optExpensive omits switchedFromItemId and recoveryCode.
    clock.advanceMs(5_000);
    const idempotent = await app.inject({
      method: 'POST',
      url: `/api/public/views/${fullView.slug}/items/${optExpensive.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1B1 },
    });
    assert.equal(idempotent.statusCode, 200);
    assert.deepEqual(idempotent.json(), {
      itemId: optExpensive.id,
      reservationStatus: 'reserved_by_me',
    });
    assert.equal(idempotent.headers['set-cookie'], undefined);

    // Cross-view atomic swap via budgetView where optExpensive is filtered out and optCheap.groupId is null.
    clock.advanceMs(5_000);
    const crossViewSwap = await app.inject({
      method: 'POST',
      url: `/api/public/views/${budgetView.slug}/items/${optCheap.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1B1 },
    });
    assert.equal(crossViewSwap.statusCode, 200, crossViewSwap.body);
    assertPublicPrivacyHeaders(crossViewSwap.headers as Record<string, unknown>);
    assert.deepEqual(crossViewSwap.json(), {
      itemId: optCheap.id,
      reservationStatus: 'reserved_by_me',
      switchedFromItemId: optExpensive.id,
    });
    assert.equal(crossViewSwap.headers['set-cookie'], undefined);
    assert.equal(countRows(), 1);
    const activeReservation = db
      .prepare(`SELECT item_id FROM reservations`)
      .get() as { item_id: string };
    assert.equal(activeReservation.item_id, optCheap.id);

    // Multi-device recovery sees reservedCount === 1 and swaps optCheap -> optMid atomically.
    const recoverRes = await app.inject({
      method: 'POST',
      url: '/api/public/visitor/recover',
      payload: { recoveryCode },
    });
    assert.equal(recoverRes.statusCode, 200);
    assert.deepEqual(recoverRes.json(), { recovered: true, reservedCount: 1 });
    const { token: visitor1B2 } = extractVisitorCookie(
      recoverRes.headers as Record<string, unknown>,
      recoverRes.cookies,
    );

    clock.advanceMs(5_000);
    const sameViewSwap = await app.inject({
      method: 'POST',
      url: `/api/public/views/${fullView.slug}/items/${optMid.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1B2 },
    });
    assert.equal(sameViewSwap.statusCode, 200);
    assert.deepEqual(sameViewSwap.json(), {
      itemId: optMid.id,
      reservationStatus: 'reserved_by_me',
      switchedFromItemId: optCheap.id,
    });

    const lastSeenRow = db
      .prepare(`SELECT last_seen_at FROM visitor_sessions LIMIT 1`)
      .get() as { last_seen_at: string };
    assert.equal(lastSeenRow.last_seen_at, '2026-12-20T12:00:15.000Z');

    // Browser 1 sees updated statuses immediately.
    const fullB1 = (
      await app.inject({
        method: 'GET',
        url: `/api/public/views/${fullView.slug}`,
        cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1B1 },
      })
    ).json() as PublicViewResponse;
    assert.equal(fullB1.groups[0]?.id, group.id);
    assert.equal(fullB1.items.find((i) => i.id === optMid.id)?.reservationStatus, 'reserved_by_me');
    assert.equal(fullB1.items.find((i) => i.id === optCheap.id)?.reservationStatus, 'reserved_by_me_sibling');
    assert.equal(fullB1.items.find((i) => i.id === optExpensive.id)?.reservationStatus, 'reserved_by_me_sibling');

    // Create visitor2 via unrelated item.
    const v2Reserve = await app.inject({
      method: 'POST',
      url: `/api/public/views/${fullView.slug}/items/${unrelated.id}/reserve`,
    });
    assert.equal(v2Reserve.statusCode, 200);
    const { token: visitor2 } = extractVisitorCookie(
      v2Reserve.headers as Record<string, unknown>,
      v2Reserve.cookies,
    );

    // Anonymous, stale-cookie, and visitor2 are all blocked with 409 ALREADY_RESERVED and generic message.
    const blockedAttempts = [
      { slug: budgetView.slug, itemId: optCheap.id, cookies: {} as Record<string, string> },
      {
        slug: budgetView.slug,
        itemId: optCheap.id,
        cookies: { [VISITOR_SESSION_COOKIE_NAME]: 'stale-cookie' },
      },
      {
        slug: budgetView.slug,
        itemId: optCheap.id,
        cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor2 },
      },
      {
        slug: fullView.slug,
        itemId: optExpensive.id,
        cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor2 },
      },
    ];
    for (const attempt of blockedAttempts) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/public/views/${attempt.slug}/items/${attempt.itemId}/reserve`,
        cookies: attempt.cookies,
      });
      assert.equal(res.statusCode, 409, res.body);
      assert.deepEqual(res.json().error, {
        code: 'ALREADY_RESERVED',
        message: 'Item is already reserved',
      });
      assertPublicPrivacyHeaders(res.headers as Record<string, unknown>);
      assert.equal(res.headers['set-cookie'], undefined);
    }

    const visitorCount = db
      .prepare(`SELECT COUNT(*) AS count FROM visitor_sessions`)
      .get() as { count: number };
    assert.equal(visitorCount.count, 2);

    // Archiving reserved optMid still blocks visitor2 and lets visitor1 swap to optCheap.
    await app.inject({
      method: 'POST',
      url: `/api/admin/items/${optMid.id}/archive`,
      headers: authBearerHeaders(),
    });
    const blockedAfterArchive = await app.inject({
      method: 'POST',
      url: `/api/public/views/${budgetView.slug}/items/${optCheap.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor2 },
    });
    assert.equal(blockedAfterArchive.statusCode, 409);
    assert.equal(blockedAfterArchive.json().error.code, 'ALREADY_RESERVED');

    const swapFromArchived = await app.inject({
      method: 'POST',
      url: `/api/public/views/${budgetView.slug}/items/${optCheap.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1B1 },
    });
    assert.equal(swapFromArchived.statusCode, 200);
    assert.deepEqual(swapFromArchived.json(), {
      itemId: optCheap.id,
      reservationStatus: 'reserved_by_me',
      switchedFromItemId: optMid.id,
    });

    // Unreserving an unreserved sibling leaves the reserved option intact.
    const unreserveSiblingV1 = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${fullView.slug}/items/${optExpensive.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1B1 },
    });
    assert.equal(unreserveSiblingV1.statusCode, 200);
    assert.deepEqual(unreserveSiblingV1.json(), {
      itemId: optExpensive.id,
      reservationStatus: 'available',
    });

    const unreserveSiblingV2 = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${fullView.slug}/items/${optExpensive.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor2 },
    });
    assert.equal(unreserveSiblingV2.statusCode, 200);

    const stillReserved = db
      .prepare(`SELECT item_id FROM reservations WHERE item_id = ?`)
      .get(optCheap.id);
    assert.ok(stillReserved);

    // Deleting unreserved sibling succeeds silently while deleting reserved optCheap returns 409 ITEM_RESERVED.
    const delUnreservedSibling = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${optExpensive.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(delUnreservedSibling.statusCode, 200);

    const delReservedItem = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${optCheap.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(delReservedItem.statusCode, 409);
    assert.equal(delReservedItem.json().error.code, 'ITEM_RESERVED');

    // Unreserving optCheap frees the group for visitor2.
    const unreserveOwner = await app.inject({
      method: 'DELETE',
      url: `/api/public/views/${budgetView.slug}/items/${optCheap.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor1B1 },
    });
    assert.equal(unreserveOwner.statusCode, 200);

    // Restore optMid so visitor2 can claim it after group is released.
    await app.inject({
      method: 'POST',
      url: `/api/admin/items/${optMid.id}/restore`,
      headers: authBearerHeaders(),
    });
    const v2ClaimAfterRelease = await app.inject({
      method: 'POST',
      url: `/api/public/views/${fullView.slug}/items/${optMid.id}/reserve`,
      cookies: { [VISITOR_SESSION_COOKIE_NAME]: visitor2 },
    });
    assert.equal(v2ClaimAfterRelease.statusCode, 200);
    assert.deepEqual(v2ClaimAfterRelease.json(), {
      itemId: optMid.id,
      reservationStatus: 'reserved_by_me',
    });
  });

  it('executes getGroupMemberIds synchronously inside BEGIN IMMEDIATE in ReservationsRepository.reserveItem', async () => {
    const itemA = await createItem({ name: 'Tx Group A' });
    const itemB = await createItem({ name: 'Tx Group B' });
    await createGroup({ name: 'Tx Group', itemIds: [itemA.id, itemB.id] });

    const repo = new ReservationsRepository(db);
    const seen: Array<{ itemId: string; inTransaction: boolean }> = [];
    const result = repo.reserveItem({
      itemId: itemA.id,
      existingCookieTokenHash: null,
      nowIso: clock.now().toISOString(),
      getGroupMemberIds: (itemId) => {
        seen.push({ itemId, inTransaction: db.inTransaction });
        return [itemA.id, itemB.id];
      },
      createNewVisitor: () => ({
        visitorSessionId: 'vis-tx-1',
        recoveryTokenHash: sha256Hex('rec-tx-1'),
        cookieTokenHash: sha256Hex('cookie-tx-1'),
      }),
    });

    assert.deepEqual(result, { createdVisitor: true });
    assert.deepEqual(seen, [{ itemId: itemA.id, inTransaction: true }]);
  });
});
