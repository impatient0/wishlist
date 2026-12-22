import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, before, beforeEach, describe, it } from 'node:test';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { hashPassword } from '../src/lib/password.js';
import { sha256Hex } from '../src/lib/tokens.js';
import { OWNER_SESSION_COOKIE_NAME } from '../src/modules/auth/service.js';
import { FxRepository } from '../src/modules/fx/repository.js';
import { FxService } from '../src/modules/fx/service.js';
import { GroupsRepository } from '../src/modules/groups/repository.js';
import { GroupsService } from '../src/modules/groups/service.js';
import { ItemsRepository } from '../src/modules/items/repository.js';
import { ItemsService } from '../src/modules/items/service.js';
import { ReservationsRepository } from '../src/modules/reservations/repository.js';
import { createReservationStatusResolver } from '../src/modules/reservations/service.js';
import { ViewsRepository } from '../src/modules/views/repository.js';
import type {
  PublicItemDto,
  PublicItemGroupDto,
  PublicViewResponse,
  ReservationStatus,
  ViewConfigDto,
} from '../src/modules/views/schemas.js';
import { ViewsService, type ReservationStatusResolver } from '../src/modules/views/service.js';
import { buildServer } from '../src/server.js';

const TEST_PASSWORD = 'correct-horse-battery-staple';
const TEST_API_TOKEN = 'test-views-bearer-token-high-entropy';
const TEST_API_TOKEN_HASH = sha256Hex(TEST_API_TOKEN);
const TEST_APP_ORIGIN = 'https://wishlist.example.com';
const SLUG_PATTERN = /^[A-Za-z0-9_-]{22}$/;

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

const EXPECTED_PREVIEW_ITEM_KEYS = [
  'archivedAt',
  'convertedPrice',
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

const EXPECTED_PUBLIC_VIEW_SUMMARY_KEYS = [
  'description',
  'filterCurrency',
  'maxPrice',
  'minPrice',
  'name',
  'slug',
];

const EXPECTED_PUBLIC_ITEM_KEYS = [
  'convertedPrice',
  'description',
  'groupId',
  'id',
  'image',
  'link',
  'name',
  'price',
  'reservationStatus',
  'tags',
];

const EXPECTED_PUBLIC_GROUP_KEYS = [
  'coverImage',
  'coverItemId',
  'description',
  'id',
  'name',
];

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

function assertNoSpoilerFields(obj: Record<string, unknown>, expectedKeys: string[]) {
  assert.deepEqual(Object.keys(obj).sort(), expectedKeys);
  for (const forbidden of SPOILER_FIELDS) {
    assert.equal(forbidden in obj, false, `Unexpected spoiler field "${forbidden}"`);
  }
}

function assertPublicPrivacyHeaders(headers: Record<string, unknown>) {
  assert.equal(headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal(headers['referrer-policy'], 'no-referrer');
}

function seedReservation(
  db: ReturnType<typeof openDatabase>,
  itemId: string,
  nowIso = '2026-12-20T12:00:00.000Z',
) {
  const visitorId = `visitor-${itemId}`;
  db.prepare(
    `INSERT INTO visitor_sessions (id, recovery_token_hash, created_at, last_seen_at)
     VALUES (?, ?, ?, ?)`,
  ).run(visitorId, sha256Hex(`recovery-${itemId}`), nowIso, nowIso);
  db.prepare(
    `INSERT INTO reservations (item_id, visitor_session_id, reserved_at)
     VALUES (?, ?, ?)`,
  ).run(itemId, visitorId, nowIso);
}

function createStubFxFetch(rates: Record<string, number>) {
  return async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('open.er-api.com')) {
      return new Response(
        JSON.stringify({
          result: 'success',
          base_code: 'USD',
          rates,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('unavailable', { status: 503 });
  };
}

function seedFxSnapshot(
  db: ReturnType<typeof openDatabase>,
  rates: Record<string, number>,
  fetchedAt = '2026-12-20T10:00:00.000Z',
) {
  const repo = new FxRepository(db);
  repo.replaceSnapshot('open.er-api.com', fetchedAt, 'USD', rates);
}

before(async () => {
  testPasswordHash = await hashPassword(TEST_PASSWORD);
});

describe('saved views CRUD, evaluation, and public read', () => {
  let tempDir: string;
  let db: ReturnType<typeof openDatabase>;
  let config: AppConfig;
  let clock: ReturnType<typeof createMutableClock>;
  let app: Awaited<ReturnType<typeof buildServer>>;

  beforeEach(async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'wishlist-views-test-'));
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

  function createViewsService(): ViewsService {
    const reservationsRepository = new ReservationsRepository(db);
    const groupsRepository = new GroupsRepository(db);
    const itemsService = new ItemsService({
      repository: new ItemsRepository(db, {
        isItemReserved: (itemId) => reservationsRepository.isItemReserved(itemId),
        countReservedItems: (itemIds) => reservationsRepository.countReservedItems(itemIds),
        groupExists: (groupId) => groupsRepository.exists(groupId),
        clearGroupCoverItemIfMatches: (groupId, itemId, nowIso) =>
          groupsRepository.clearCoverItemIfMatches(groupId, itemId, nowIso),
      }),
      clock: clock.now,
      uploadsDir: path.join(tempDir, 'uploads'),
      logger: { warn: () => {} },
    });
    const groupsService = new GroupsService({
      repository: groupsRepository,
      itemsService,
      countReservedItems: (itemIds) => reservationsRepository.countReservedItems(itemIds),
      clock: clock.now,
      uploadsDir: path.join(tempDir, 'uploads'),
      logger: { warn: () => {} },
    });
    const fxService = new FxService({
      repository: new FxRepository(db),
      providers: [],
      clock: clock.now,
    });
    return new ViewsService({
      repository: new ViewsRepository(db),
      itemsService,
      groupsService,
      fxService,
      clock: clock.now,
      appOrigin: TEST_APP_ORIGIN,
      reservationStatusResolver: createReservationStatusResolver(
        reservationsRepository,
        itemsService,
      ),
    });
  }

  async function loginAsOwner(): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/session',
      payload: { password: TEST_PASSWORD },
    });
    assert.equal(res.statusCode, 200);
    const cookie = res.cookies.find((c) => c.name === OWNER_SESSION_COOKIE_NAME);
    assert.ok(cookie);
    return cookie.value;
  }

  async function createItem(input: {
    name: string;
    description?: string;
    link?: string | null;
    price?: { amount: number; currency: string } | null;
    tags?: string[];
    imageUrl?: string | null;
    groupId?: string | null;
  }): Promise<{ id: string; name: string; groupId: string | null }> {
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
    coverItemId?: string | null;
    coverImageUrl?: string | null;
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

  it('enforces owner auth and cookie CSRF on all admin view endpoints', async () => {
    const unauthRoutes = [
      { method: 'GET' as const, url: '/api/admin/views' },
      { method: 'POST' as const, url: '/api/admin/views', payload: { name: 'A', selectionMode: 'manual' } },
      { method: 'GET' as const, url: '/api/admin/views/some-id' },
      { method: 'PATCH' as const, url: '/api/admin/views/some-id', payload: { name: 'B' } },
      { method: 'DELETE' as const, url: '/api/admin/views/some-id' },
      { method: 'GET' as const, url: '/api/admin/views/some-id/preview' },
    ];

    for (const route of unauthRoutes) {
      const res = await app.inject(route);
      assert.equal(res.statusCode, 401, `${route.method} ${route.url} should require auth`);
      assert.equal(res.json().error.code, 'UNAUTHORIZED');
    }

    const sessionToken = await loginAsOwner();

    // Missing Origin on cookie-authenticated write -> 403 FORBIDDEN.
    const noOrigin = await app.inject({
      method: 'POST',
      url: '/api/admin/views',
      cookies: { [OWNER_SESSION_COOKIE_NAME]: sessionToken },
      payload: { name: 'Santa', selectionMode: 'manual' },
    });
    assert.equal(noOrigin.statusCode, 403);
    assert.equal(noOrigin.json().error.code, 'FORBIDDEN');

    // Wrong Origin -> 403 FORBIDDEN.
    const wrongOrigin = await app.inject({
      method: 'POST',
      url: '/api/admin/views',
      cookies: { [OWNER_SESSION_COOKIE_NAME]: sessionToken },
      headers: { origin: 'https://evil.example' },
      payload: { name: 'Santa', selectionMode: 'manual' },
    });
    assert.equal(wrongOrigin.statusCode, 403);
    assert.equal(wrongOrigin.json().error.code, 'FORBIDDEN');

    // Matching Origin succeeds.
    const okCreate = await app.inject({
      method: 'POST',
      url: '/api/admin/views',
      cookies: { [OWNER_SESSION_COOKIE_NAME]: sessionToken },
      headers: { origin: TEST_APP_ORIGIN },
      payload: { name: 'Santa', selectionMode: 'manual' },
    });
    assert.equal(okCreate.statusCode, 201);
    const viewId = okCreate.json().view.id as string;

    // PATCH and DELETE enforce CSRF as well.
    const badPatch = await app.inject({
      method: 'PATCH',
      url: `/api/admin/views/${viewId}`,
      cookies: { [OWNER_SESSION_COOKIE_NAME]: sessionToken },
      payload: { name: 'Renamed' },
    });
    assert.equal(badPatch.statusCode, 403);

    const badDelete = await app.inject({
      method: 'DELETE',
      url: `/api/admin/views/${viewId}`,
      cookies: { [OWNER_SESSION_COOKIE_NAME]: sessionToken },
    });
    assert.equal(badDelete.statusCode, 403);
  });

  it('supports full CRUD for dynamic and manual views with unguessable unique slugs', async () => {
    const itemA = await createItem({ name: 'Book A', tags: ['Books'] });
    const itemB = await createItem({ name: 'Game B', tags: ['Games'] });

    const dynamicView = await createView({
      name: '  Secret Santa 2027  ',
      description: 'Budget up to 3,000 RUB',
      selectionMode: 'dynamic',
      filterCurrency: 'RUB',
      minPrice: 100.5,
      maxPrice: 3000,
      filterTags: ['Книги', 'книги', '  Books  ', 'GAMES'],
      includedItemIds: [itemA.id, itemA.id],
      excludedItemIds: [itemB.id],
    });

    assertNoSpoilerFields(dynamicView as unknown as Record<string, unknown>, EXPECTED_VIEW_CONFIG_KEYS);
    assert.match(dynamicView.slug, SLUG_PATTERN);
    assert.equal(dynamicView.shareUrl, `${TEST_APP_ORIGIN}/v/${dynamicView.slug}`);
    assert.equal(dynamicView.name, 'Secret Santa 2027');
    assert.equal(dynamicView.description, 'Budget up to 3,000 RUB');
    assert.equal(dynamicView.selectionMode, 'dynamic');
    assert.equal(dynamicView.filterCurrency, 'RUB');
    assert.equal(dynamicView.minPrice, 100.5);
    assert.equal(dynamicView.maxPrice, 3000);
    assert.deepEqual(dynamicView.filterTags, ['books', 'games', 'книги']);
    assert.deepEqual(dynamicView.includedItemIds, [itemA.id]);
    assert.deepEqual(dynamicView.excludedItemIds, [itemB.id]);
    assert.equal(dynamicView.createdAt, '2026-12-20T12:00:00.000Z');
    assert.equal(dynamicView.updatedAt, '2026-12-20T12:00:00.000Z');

    clock.advanceMs(5_000);
    const manualView = await createView({
      name: 'Birthday Picks',
      selectionMode: 'manual',
      includedItemIds: [itemB.id],
    });
    assert.match(manualView.slug, SLUG_PATTERN);
    assert.notEqual(manualView.slug, dynamicView.slug);
    assert.equal(manualView.description, '');
    assert.equal(manualView.filterCurrency, null);
    assert.equal(manualView.minPrice, null);
    assert.equal(manualView.maxPrice, null);
    assert.deepEqual(manualView.filterTags, []);
    assert.deepEqual(manualView.includedItemIds, [itemB.id]);
    assert.deepEqual(manualView.excludedItemIds, []);

    // List returns newest first.
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/admin/views',
      headers: authBearerHeaders(),
    });
    assert.equal(listRes.statusCode, 200);
    const listedViews = listRes.json().views as ViewConfigDto[];
    assert.deepEqual(
      listedViews.map((v) => v.id),
      [manualView.id, dynamicView.id],
    );
    for (const v of listedViews) {
      assertNoSpoilerFields(v as unknown as Record<string, unknown>, EXPECTED_VIEW_CONFIG_KEYS);
    }

    // Get by ID.
    const getRes = await app.inject({
      method: 'GET',
      url: `/api/admin/views/${dynamicView.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(getRes.statusCode, 200);
    assert.deepEqual(getRes.json().view, dynamicView);

    // PATCH preserves omitted fields, replaces provided arrays, clears nullable fields, keeps slug.
    clock.advanceMs(5_000);
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/views/${dynamicView.id}`,
      headers: authBearerHeaders(),
      payload: {
        name: 'Updated Santa',
        minPrice: null,
        filterTags: ['Игры'],
        excludedItemIds: [],
      },
    });
    assert.equal(patchRes.statusCode, 200, patchRes.body);
    const patched = patchRes.json().view as ViewConfigDto;
    assert.equal(patched.slug, dynamicView.slug);
    assert.equal(patched.name, 'Updated Santa');
    assert.equal(patched.description, 'Budget up to 3,000 RUB');
    assert.equal(patched.filterCurrency, 'RUB');
    assert.equal(patched.minPrice, null);
    assert.equal(patched.maxPrice, 3000);
    assert.deepEqual(patched.filterTags, ['игры']);
    assert.deepEqual(patched.includedItemIds, [itemA.id]);
    assert.deepEqual(patched.excludedItemIds, []);
    assert.equal(patched.createdAt, dynamicView.createdAt);
    assert.equal(patched.updatedAt, '2026-12-20T12:00:10.000Z');

    // Switching dynamic -> manual succeeds when clearing filters and excludes in same PATCH.
    const switchRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/views/${dynamicView.id}`,
      headers: authBearerHeaders(),
      payload: {
        selectionMode: 'manual',
        filterCurrency: null,
        maxPrice: null,
        filterTags: [],
      },
    });
    assert.equal(switchRes.statusCode, 200, switchRes.body);
    assert.equal(switchRes.json().view.selectionMode, 'manual');

    // Delete view does NOT delete wishlist items.
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/views/${manualView.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(delRes.statusCode, 200);
    assert.deepEqual(delRes.json(), { deleted: true, id: manualView.id });

    const itemStillExists = await app.inject({
      method: 'GET',
      url: `/api/admin/items/${itemB.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(itemStillExists.statusCode, 200);

    // Unknown ID returns 404 across GET, PATCH, DELETE, preview.
    for (const req of [
      { method: 'GET' as const, url: '/api/admin/views/missing-view' },
      { method: 'PATCH' as const, url: '/api/admin/views/missing-view', payload: { name: 'X' } },
      { method: 'DELETE' as const, url: '/api/admin/views/missing-view' },
      { method: 'GET' as const, url: '/api/admin/views/missing-view/preview' },
    ]) {
      const res = await app.inject({ ...req, headers: authBearerHeaders() });
      assert.equal(res.statusCode, 404);
      assert.equal(res.json().error.code, 'NOT_FOUND');
    }
  });

  it('rejects invalid manual/dynamic filters, unknown override IDs, and overlapping overrides', async () => {
    const itemA = await createItem({ name: 'Item A' });
    const itemB = await createItem({ name: 'Item B' });

    const invalidCreates = [
      // manual with filterTags
      { name: 'M1', selectionMode: 'manual', filterTags: ['books'] },
      // manual with filterCurrency
      { name: 'M2', selectionMode: 'manual', filterCurrency: 'USD' },
      // manual with minPrice
      { name: 'M3', selectionMode: 'manual', minPrice: 10 },
      // manual with maxPrice
      { name: 'M4', selectionMode: 'manual', maxPrice: 100 },
      // manual with excludedItemIds
      { name: 'M5', selectionMode: 'manual', excludedItemIds: [itemA.id] },
      // dynamic price bound without filterCurrency
      { name: 'D1', selectionMode: 'dynamic', maxPrice: 50 },
      { name: 'D2', selectionMode: 'dynamic', minPrice: 10 },
      // dynamic minPrice > maxPrice
      { name: 'D3', selectionMode: 'dynamic', filterCurrency: 'USD', minPrice: 100, maxPrice: 50 },
      // dynamic invalid filterCurrency
      { name: 'D4', selectionMode: 'dynamic', filterCurrency: 'usd' },
      // negative bound
      { name: 'D5', selectionMode: 'dynamic', filterCurrency: 'USD', minPrice: -5 },
      // blank name
      { name: '   ', selectionMode: 'manual' },
      // invalid tag chars
      { name: 'D6', selectionMode: 'dynamic', filterTags: ['bad tag!'] },
      // unknown included item ID
      { name: 'U1', selectionMode: 'manual', includedItemIds: ['does-not-exist'] },
      // unknown excluded item ID
      { name: 'U2', selectionMode: 'dynamic', excludedItemIds: ['does-not-exist'] },
      // overlap between include and exclude
      {
        name: 'O1',
        selectionMode: 'dynamic',
        includedItemIds: [itemA.id],
        excludedItemIds: [itemA.id, itemB.id],
      },
      // missing selectionMode
      { name: 'E1' },
      // invalid selectionMode
      { name: 'E2', selectionMode: 'auto' },
    ];

    for (const payload of invalidCreates) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/admin/views',
        headers: authBearerHeaders(),
        payload,
      });
      assert.equal(res.statusCode, 400, `Expected 400 for ${JSON.stringify(payload)}, got ${res.statusCode}: ${res.body}`);
      assert.equal(res.json().error.code, 'VALIDATION_ERROR');
    }

    // PATCH validation checks against merged state.
    const dynamicView = await createView({
      name: 'Dyn',
      selectionMode: 'dynamic',
      filterCurrency: 'USD',
      minPrice: 10,
      maxPrice: 100,
      filterTags: ['tech'],
      includedItemIds: [itemA.id],
      excludedItemIds: [itemB.id],
    });

    const invalidPatches = [
      // Switching to manual without clearing filter/exclude fields
      { selectionMode: 'manual' },
      // Clearing filterCurrency while price bounds remain
      { filterCurrency: null },
      // Raising minPrice above existing maxPrice
      { minPrice: 200 },
      // Cross-field overlap: adding existing included ID into excludedItemIds
      { excludedItemIds: [itemA.id] },
      // Unknown item ID on PATCH
      { includedItemIds: ['missing-item'] },
    ];

    for (const payload of invalidPatches) {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/admin/views/${dynamicView.id}`,
        headers: authBearerHeaders(),
        payload,
      });
      assert.equal(res.statusCode, 400, `Expected 400 for PATCH ${JSON.stringify(payload)}, got ${res.statusCode}: ${res.body}`);
      assert.equal(res.json().error.code, 'VALIDATION_ERROR');
    }
  });

  it('evaluates dynamic OR-tags (including Cyrillic), FX price bounds, unpriced exclusion, hybrid overrides, archived hiding, and deterministic ordering', async () => {
    seedFxSnapshot(db, { USD: 1, EUR: 0.9, RUB: 100 }, '2026-12-20T10:00:00.000Z');

    // Create items at distinct timestamps to verify created_at DESC ordering,
    // plus two tied items below to verify id ASC tie-breaking.
    const matchingRub = await createItem({
      name: 'Russian Book',
      price: { amount: 2500, currency: 'RUB' },
      tags: ['Книги'],
    });
    clock.advanceMs(-1_000);
    const matchingUsd = await createItem({
      name: 'Board Game USD',
      price: { amount: 20, currency: 'USD' }, // 2000 RUB
      tags: ['games', 'party'],
    });
    clock.advanceMs(-1_000);
    const tooExpensiveEur = await createItem({
      name: 'Luxury Board Game',
      price: { amount: 50, currency: 'EUR' }, // ~5556 RUB
      tags: ['games'],
    });
    clock.advanceMs(-1_000);
    const excludedMatch = await createItem({
      name: 'Excluded Book',
      price: { amount: 1500, currency: 'RUB' },
      tags: ['книги'],
    });
    clock.advanceMs(-1_000);
    const unpricedTagMatch = await createItem({
      name: 'Unpriced Book',
      price: null,
      tags: ['книги'],
    });
    clock.advanceMs(-1_000);
    const pinnedUnpricedOffTag = await createItem({
      name: 'Pinned Surprise',
      price: null,
      tags: ['other'],
    });
    clock.advanceMs(-1_000);
    const pinnedOverBudget = await createItem({
      name: 'Pinned Expensive',
      price: { amount: 200, currency: 'USD' },
      tags: ['tech'],
    });
    clock.advanceMs(-1_000);
    const pinnedArchived = await createItem({
      name: 'Archived Pinned Item',
      price: { amount: 500, currency: 'RUB' },
      tags: ['книги'],
    });
    clock.advanceMs(-1_000);
    const wrongTagInBudget = await createItem({
      name: 'Cheap Mug',
      price: { amount: 800, currency: 'RUB' },
      tags: ['home'],
    });
    // Reset clock forward before adding view and newer items.
    clock.advanceMs(9_000);

    // Archive one pinned item — archiving hides it from view evaluation while keeping ID valid.
    const archRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${pinnedArchived.id}/archive`,
      headers: authBearerHeaders(),
    });
    assert.equal(archRes.statusCode, 200);

    // Seed reservations on included items to verify zero spoiler leakage on admin preview.
    seedReservation(db, matchingRub.id);
    seedReservation(db, matchingUsd.id);

    const view = await createView({
      name: 'Secret Santa',
      description: 'Up to 3000 RUB',
      selectionMode: 'dynamic',
      filterCurrency: 'RUB',
      minPrice: 1000,
      maxPrice: 3000,
      filterTags: ['Книги', 'GAMES'],
      includedItemIds: [pinnedUnpricedOffTag.id, pinnedOverBudget.id, pinnedArchived.id],
      excludedItemIds: [excludedMatch.id],
    });

    // Add a NEW matching item after view creation -> automatically included in dynamic view!
    clock.advanceMs(10_000);
    const newlyAdded = await createItem({
      name: 'New Matching Game',
      price: { amount: 27, currency: 'EUR' }, // 3000 RUB exactly (inclusive max boundary)
      tags: ['games'],
    });

    // Verify deterministic tie-break ordering (created_at DESC, id ASC) using two items at same timestamp.
    clock.advanceMs(10_000);
    const tieItem1 = await createItem({
      name: 'Tie 1',
      price: { amount: 1000, currency: 'RUB' }, // inclusive min boundary
      tags: ['книги'],
    });
    const tieItem2 = await createItem({
      name: 'Tie 2',
      price: { amount: 1000, currency: 'RUB' },
      tags: ['книги'],
    });
    const expectedTieOrder = [tieItem1.id, tieItem2.id].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    // Confirm preview matches and leaks zero reservation fields.
    const previewRes = await app.inject({
      method: 'GET',
      url: `/api/admin/views/${view.id}/preview`,
      headers: authBearerHeaders(),
    });
    assert.equal(previewRes.statusCode, 200, previewRes.body);
    const preview = previewRes.json();
    assert.equal(preview.fxUpdatedAt, '2026-12-20T10:00:00.000Z');
    assertNoSpoilerFields(preview.view, EXPECTED_VIEW_CONFIG_KEYS);

    const previewItems = preview.items as Array<Record<string, unknown>>;
    for (const item of previewItems) {
      assertNoSpoilerFields(item, EXPECTED_PREVIEW_ITEM_KEYS);
      assert.equal(item['convertedPrice'], null);
    }

    assert.deepEqual(
      previewItems.map((i) => i['id']),
      [
        ...expectedTieOrder,
        newlyAdded.id,
        matchingRub.id,
        matchingUsd.id,
        pinnedUnpricedOffTag.id,
        pinnedOverBudget.id,
      ],
    );

    // Ensure excluded / wrong-tag / over-budget / unpriced / archived items are absent.
    const viewsService = createViewsService();
    const visibleIds = new Set(previewItems.map((i) => i['id']));
    for (const hiddenId of [
      tooExpensiveEur.id,
      excludedMatch.id,
      unpricedTagMatch.id,
      pinnedArchived.id,
      wrongTagInBudget.id,
    ]) {
      assert.equal(visibleIds.has(hiddenId), false);
      assert.equal(viewsService.isItemVisibleInView(view.slug, hiddenId), false);
    }
    assert.equal(viewsService.isItemVisibleInView(view.slug, matchingRub.id), true);
    assert.equal(viewsService.isItemVisibleInView('unknown-slug', matchingRub.id), false);

    // Preview with ?currency=usd converts all priced items (including same-currency USD).
    const previewUsdRes = await app.inject({
      method: 'GET',
      url: `/api/admin/views/${view.id}/preview?currency=usd`,
      headers: authBearerHeaders(),
    });
    assert.equal(previewUsdRes.statusCode, 200, previewUsdRes.body);
    const previewUsdById = new Map<string, { convertedPrice: { amount: number; currency: string } | null }>(
      previewUsdRes.json().items.map((item: { id: string; convertedPrice: { amount: number; currency: string } | null }) => [
        item.id,
        item,
      ]),
    );
    assert.deepEqual(previewUsdById.get(matchingRub.id)?.convertedPrice, { amount: 25, currency: 'USD' });
    assert.deepEqual(previewUsdById.get(matchingUsd.id)?.convertedPrice, { amount: 20, currency: 'USD' });
    assert.deepEqual(previewUsdById.get(newlyAdded.id)?.convertedPrice, { amount: 30, currency: 'USD' });
    assert.equal(previewUsdById.get(pinnedUnpricedOffTag.id)?.convertedPrice, null);

    // Public view returns exact ADR 0006 shape, privacy headers, and real reservation projection.
    const publicRes = await app.inject({
      method: 'GET',
      url: `/api/public/views/${view.slug}?currency=EUR`,
    });
    assert.equal(publicRes.statusCode, 200, publicRes.body);
    assertPublicPrivacyHeaders(publicRes.headers as Record<string, unknown>);

    const publicBody = publicRes.json();
    assert.deepEqual(
      Object.keys(publicBody.view).sort(),
      EXPECTED_PUBLIC_VIEW_SUMMARY_KEYS,
    );
    assert.deepEqual(publicBody.view, {
      slug: view.slug,
      name: 'Secret Santa',
      description: 'Up to 3000 RUB',
      filterCurrency: 'RUB',
      minPrice: 1000,
      maxPrice: 3000,
    });
    assert.equal(publicBody.displayCurrency, 'EUR');
    assert.equal(publicBody.fxUpdatedAt, '2026-12-20T10:00:00.000Z');
    assert.equal(publicBody.hasVisitorSession, false);
    assert.deepEqual(publicBody.groups, []);

    const publicItems = publicBody.items as PublicItemDto[];
    assert.deepEqual(
      publicItems.map((i) => i.id),
      [
        ...expectedTieOrder,
        newlyAdded.id,
        matchingRub.id,
        matchingUsd.id,
        pinnedUnpricedOffTag.id,
        pinnedOverBudget.id,
      ],
    );
    for (const item of publicItems) {
      assert.deepEqual(Object.keys(item).sort(), EXPECTED_PUBLIC_ITEM_KEYS);
      assert.equal(item.groupId, null);
      const expectedStatus =
        item.id === matchingRub.id || item.id === matchingUsd.id
          ? 'reserved_by_other'
          : 'available';
      assert.equal(item.reservationStatus, expectedStatus);
    }
    const pubRub = publicItems.find((i) => i.id === matchingRub.id);
    assert.deepEqual(pubRub?.convertedPrice, { amount: 22.5, currency: 'EUR' });

    // Restoring archived pinned item brings it back automatically.
    const restoreRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${pinnedArchived.id}/restore`,
      headers: authBearerHeaders(),
    });
    assert.equal(restoreRes.statusCode, 200);
    assert.equal(viewsService.isItemVisibleInView(view.slug, pinnedArchived.id), true);

    // Deleting an item cascades its override row from the view config.
    const delItemRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${pinnedOverBudget.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(delItemRes.statusCode, 200);
    const refreshedView = await app.inject({
      method: 'GET',
      url: `/api/admin/views/${view.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(refreshedView.json().view.includedItemIds.includes(pinnedOverBudget.id), false);
  });

  it('evaluates manual views strictly from non-archived included items and supports full dynamic wishlist views', async () => {
    const included = await createItem({ name: 'Included', tags: ['a'] });
    const archivedIncluded = await createItem({ name: 'Archived Included', tags: ['a'] });
    await app.inject({
      method: 'POST',
      url: `/api/admin/items/${archivedIncluded.id}/archive`,
      headers: authBearerHeaders(),
    });

    const manualView = await createView({
      name: 'Manual',
      selectionMode: 'manual',
      includedItemIds: [included.id, archivedIncluded.id],
    });
    const fullDynamicView = await createView({
      name: 'Full Wishlist',
      selectionMode: 'dynamic',
    });

    clock.advanceMs(1_000);
    const laterItem = await createItem({ name: 'Added Later', price: null, tags: [] });

    const manualPub = await app.inject({
      method: 'GET',
      url: `/api/public/views/${manualView.slug}`,
    });
    assert.equal(manualPub.statusCode, 200);
    assertPublicPrivacyHeaders(manualPub.headers as Record<string, unknown>);
    assert.equal(manualPub.json().displayCurrency, null);
    assert.deepEqual(
      manualPub.json().items.map((i: PublicItemDto) => i.id),
      [included.id],
    );

    const fullPub = await app.inject({
      method: 'GET',
      url: `/api/public/views/${fullDynamicView.slug}`,
    });
    assert.equal(fullPub.statusCode, 200);
    assert.deepEqual(
      fullPub.json().items.map((i: PublicItemDto) => i.id),
      [laterItem.id, included.id],
    );
  });

  it('returns 503 FX_UNAVAILABLE when FX rate is missing, skips FX for same-currency/excluded/tag-skipped items, and sets privacy headers on all public view errors', async () => {
    const rubItem = await createItem({
      name: 'RUB Item',
      price: { amount: 1000, currency: 'RUB' },
      tags: ['books'],
    });
    const jpyOtherTag = await createItem({
      name: 'JPY Game',
      price: { amount: 5000, currency: 'JPY' },
      tags: ['games'],
    });

    // Same-currency dynamic filter works with empty FX cache.
    const sameCurrView = await createView({
      name: 'RUB Books Only',
      selectionMode: 'dynamic',
      filterCurrency: 'RUB',
      maxPrice: 2000,
      filterTags: ['books'],
    });
    const sameCurrRes = await app.inject({
      method: 'GET',
      url: `/api/public/views/${sameCurrView.slug}`,
    });
    assert.equal(sameCurrRes.statusCode, 200);
    assert.equal(sameCurrRes.json().fxUpdatedAt, null);
    assert.deepEqual(
      sameCurrRes.json().items.map((i: PublicItemDto) => i.id),
      [rubItem.id],
    );

    // Asking for missing display currency ?currency=USD fails with 503 FX_UNAVAILABLE + privacy headers.
    const missingDisplayFx = await app.inject({
      method: 'GET',
      url: `/api/public/views/${sameCurrView.slug}?currency=USD`,
    });
    assert.equal(missingDisplayFx.statusCode, 503);
    assert.equal(missingDisplayFx.json().error.code, 'FX_UNAVAILABLE');
    assertPublicPrivacyHeaders(missingDisplayFx.headers as Record<string, unknown>);

    // Invalid ?currency= fails with 400 VALIDATION_ERROR + privacy headers.
    const badDisplayCurrency = await app.inject({
      method: 'GET',
      url: `/api/public/views/${sameCurrView.slug}?currency=US`,
    });
    assert.equal(badDisplayCurrency.statusCode, 400);
    assert.equal(badDisplayCurrency.json().error.code, 'VALIDATION_ERROR');
    assertPublicPrivacyHeaders(badDisplayCurrency.headers as Record<string, unknown>);

    // Dynamic filter across currencies without FX snapshot fails with 503 FX_UNAVAILABLE.
    const crossCurrView = await createView({
      name: 'EUR Budget',
      selectionMode: 'dynamic',
      filterCurrency: 'EUR',
      maxPrice: 100,
      excludedItemIds: [jpyOtherTag.id],
    });
    const missingFilterFx = await app.inject({
      method: 'GET',
      url: `/api/public/views/${crossCurrView.slug}`,
    });
    assert.equal(missingFilterFx.statusCode, 503);
    assert.equal(missingFilterFx.json().error.code, 'FX_UNAVAILABLE');
    assertPublicPrivacyHeaders(missingFilterFx.headers as Record<string, unknown>);

    const previewMissingFx = await app.inject({
      method: 'GET',
      url: `/api/admin/views/${crossCurrView.id}/preview`,
      headers: authBearerHeaders(),
    });
    assert.equal(previewMissingFx.statusCode, 503);
    assert.equal(previewMissingFx.json().error.code, 'FX_UNAVAILABLE');

    // Unknown slug returns 404 NOT_FOUND + privacy headers.
    const notFoundSlug = await app.inject({
      method: 'GET',
      url: '/api/public/views/nonexistent-slug',
    });
    assert.equal(notFoundSlug.statusCode, 404);
    assert.equal(notFoundSlug.json().error.code, 'NOT_FOUND');
    assertPublicPrivacyHeaders(notFoundSlug.headers as Record<string, unknown>);

    // Nested unknown subpath under /api/public/views/* also carries privacy headers.
    const nestedNotFound = await app.inject({
      method: 'GET',
      url: '/api/public/views/a/b/c',
    });
    assert.equal(nestedNotFound.statusCode, 404);
    assert.equal(nestedNotFound.json().error.code, 'NOT_FOUND');
    assertPublicPrivacyHeaders(nestedNotFound.headers as Record<string, unknown>);
  });

  it('projects visitor-scoped reservation status through the injected ReservationStatusResolver seam', () => {
    const reservationsRepository = new ReservationsRepository(db);
    const groupsRepository = new GroupsRepository(db);
    const itemsService = new ItemsService({
      repository: new ItemsRepository(db, {
        isItemReserved: (itemId) => reservationsRepository.isItemReserved(itemId),
        countReservedItems: (itemIds) => reservationsRepository.countReservedItems(itemIds),
        groupExists: (groupId) => groupsRepository.exists(groupId),
        clearGroupCoverItemIfMatches: (groupId, itemId, nowIso) =>
          groupsRepository.clearCoverItemIfMatches(groupId, itemId, nowIso),
      }),
      clock: clock.now,
      uploadsDir: path.join(tempDir, 'uploads'),
      logger: { warn: () => {} },
    });
    const groupsService = new GroupsService({
      repository: groupsRepository,
      itemsService,
      countReservedItems: (itemIds) => reservationsRepository.countReservedItems(itemIds),
      clock: clock.now,
      uploadsDir: path.join(tempDir, 'uploads'),
      logger: { warn: () => {} },
    });
    const fxService = new FxService({
      repository: new FxRepository(db),
      providers: [],
      clock: clock.now,
    });
    const seenTokens: Array<string | undefined> = [];
    const resolver: ReservationStatusResolver = {
      resolveForItems: (itemIds, visitorCookieToken) => {
        seenTokens.push(visitorCookieToken);
        const statusesByItemId = new Map<string, ReservationStatus>();
        if (itemIds[0] !== undefined) {
          statusesByItemId.set(itemIds[0], 'reserved_by_me');
        }
        if (itemIds[1] !== undefined) {
          statusesByItemId.set(itemIds[1], 'reserved_by_other');
        }
        if (itemIds[2] !== undefined) {
          statusesByItemId.set(itemIds[2], 'reserved_by_me_sibling');
        }
        return {
          hasVisitorSession: visitorCookieToken !== undefined,
          statusesByItemId,
        };
      },
    };
    const viewsService = new ViewsService({
      repository: new ViewsRepository(db),
      itemsService,
      groupsService,
      fxService,
      clock: clock.now,
      appOrigin: TEST_APP_ORIGIN,
      reservationStatusResolver: resolver,
    });

    const i1 = itemsService.createItem({ name: 'One' });
    const i2 = itemsService.createItem({ name: 'Two' });
    const i3 = itemsService.createItem({ name: 'Three' });
    const i4 = itemsService.createItem({ name: 'Four' });
    const view = viewsService.createView({
      name: 'Seam Test',
      selectionMode: 'manual',
      includedItemIds: [i1.id, i2.id, i3.id, i4.id],
    });

    const res = viewsService.getPublicView(view.slug, {}, 'visitor-cookie-123');
    assert.deepEqual(seenTokens, ['visitor-cookie-123']);
    assert.equal(res.hasVisitorSession, true);
    assert.deepEqual(res.groups, []);
    assert.deepEqual(
      res.items.map((item) => item.reservationStatus),
      ['reserved_by_me', 'reserved_by_other', 'reserved_by_me_sibling', 'available'],
    );
  });

  it('projects groups[] with single-survivor omission, hidden coverItemId redaction, and cross-view/archived sibling reservation statuses', async () => {
    seedFxSnapshot(db, { USD: 1, EUR: 0.9, RUB: 100 }, '2026-12-20T10:00:00.000Z');

    const kbCheap = await createItem({
      name: 'KB Cheap',
      price: { amount: 100, currency: 'USD' },
      tags: ['tech'],
    });
    const kbMid = await createItem({
      name: 'KB Mid',
      price: { amount: 250, currency: 'USD' },
      tags: ['tech'],
    });
    const kbExpensive = await createItem({
      name: 'KB Expensive',
      price: { amount: 500, currency: 'USD' },
      tags: ['tech'],
    });
    const g1 = await createGroup({
      name: 'Mechanical Keyboard',
      description: 'Pick one option',
      itemIds: [kbCheap.id, kbMid.id, kbExpensive.id],
      coverItemId: kbExpensive.id,
    });

    clock.advanceMs(1_000);
    const mugA = await createItem({
      name: 'Mug A',
      price: { amount: 120, currency: 'USD' },
      tags: ['home'],
    });
    const mugB = await createItem({
      name: 'Mug B',
      price: { amount: 150, currency: 'USD' },
      tags: ['home'],
    });
    const g2 = await createGroup({
      name: 'Ceramic Mug',
      description: 'Dedicated cover',
      itemIds: [mugA.id, mugB.id],
      coverImageUrl: 'https://example.com/mug-cover.jpg',
    });

    clock.advanceMs(1_000);
    const lampA = await createItem({
      name: 'Lamp A',
      price: { amount: 130, currency: 'USD' },
      tags: ['home'],
    });
    const lampB = await createItem({
      name: 'Lamp B',
      price: { amount: 160, currency: 'USD' },
      tags: ['home'],
    });
    const g3 = await createGroup({
      name: 'Desk Lamp',
      description: 'Visible item cover',
      itemIds: [lampA.id, lampB.id],
      coverItemId: lampA.id,
    });

    const budgetView = await createView({
      name: 'Budget <= 200',
      selectionMode: 'dynamic',
      filterCurrency: 'USD',
      maxPrice: 200,
    });
    const midRangeView = await createView({
      name: 'Mid <= 300',
      selectionMode: 'dynamic',
      filterCurrency: 'USD',
      maxPrice: 300,
    });
    const fullView = await createView({
      name: 'Full View',
      selectionMode: 'dynamic',
    });

    // Reserve kbExpensive as visitor1 in fullView, and create visitor2 with an unrelated item.
    const unrelated = await createItem({ name: 'Unrelated', price: { amount: 25, currency: 'USD' } });
    const v1Reserve = await app.inject({
      method: 'POST',
      url: `/api/public/views/${fullView.slug}/items/${kbExpensive.id}/reserve`,
    });
    assert.equal(v1Reserve.statusCode, 200, v1Reserve.body);
    const v1Cookie = v1Reserve.cookies.find((c) => c.name === 'visitor_session')!.value;

    const v2Reserve = await app.inject({
      method: 'POST',
      url: `/api/public/views/${fullView.slug}/items/${unrelated.id}/reserve`,
    });
    assert.equal(v2Reserve.statusCode, 200, v2Reserve.body);
    const v2Cookie = v2Reserve.cookies.find((c) => c.name === 'visitor_session')!.value;

    // Budget view: G1 has only 1 survivor (kbCheap) -> omitted from groups[], groupId projected as null,
    // yet reservationStatus still reflects cross-view reservation on filtered-out kbExpensive.
    const budgetV1Res = await app.inject({
      method: 'GET',
      url: `/api/public/views/${budgetView.slug}`,
      cookies: { visitor_session: v1Cookie },
    });
    assert.equal(budgetV1Res.statusCode, 200, budgetV1Res.body);
    const budgetV1 = budgetV1Res.json() as PublicViewResponse;
    assert.deepEqual(
      budgetV1.groups.map((g) => g.id),
      [g3.id, g2.id],
    );
    for (const group of budgetV1.groups) {
      assert.deepEqual(Object.keys(group).sort(), EXPECTED_PUBLIC_GROUP_KEYS);
    }
    assert.deepEqual(budgetV1.groups[0], {
      id: g3.id,
      name: 'Desk Lamp',
      description: 'Visible item cover',
      coverItemId: lampA.id,
      coverImage: null,
    });
    assert.deepEqual(budgetV1.groups[1], {
      id: g2.id,
      name: 'Ceramic Mug',
      description: 'Dedicated cover',
      coverItemId: null,
      coverImage: {
        kind: 'url',
        url: 'https://example.com/mug-cover.jpg',
        width: null,
        height: null,
        bgColor: null,
        contentBox: null,
      },
    });
    const budgetV1ById = new Map(budgetV1.items.map((i) => [i.id, i]));
    assert.equal(budgetV1ById.get(kbCheap.id)?.groupId, null);
    assert.equal(budgetV1ById.get(kbCheap.id)?.reservationStatus, 'reserved_by_me_sibling');
    assert.equal(budgetV1ById.get(mugA.id)?.groupId, g2.id);
    assert.equal(budgetV1ById.get(mugB.id)?.groupId, g2.id);
    assert.equal(budgetV1ById.get(lampA.id)?.groupId, g3.id);
    assert.equal(budgetV1ById.get(lampB.id)?.groupId, g3.id);

    // For visitor2 and anonymous callers, kbCheap shows reserved_by_other with groupId: null.
    for (const cookies of [{ visitor_session: v2Cookie }, {}] as Array<Record<string, string>>) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/public/views/${budgetView.slug}`,
        cookies,
      });
      assert.equal(res.statusCode, 200);
      const body = res.json() as PublicViewResponse;
      const cheapItem = body.items.find((i) => i.id === kbCheap.id);
      assert.equal(cheapItem?.groupId, null);
      assert.equal(cheapItem?.reservationStatus, 'reserved_by_other');
    }

    // Mid-range view: G1 has 2 survivors (kbCheap, kbMid) while coverItemId (kbExpensive) is filtered out ->
    // G1 is included, both visible items keep groupId=g1.id, and coverItemId is redacted to null.
    const midV1Res = await app.inject({
      method: 'GET',
      url: `/api/public/views/${midRangeView.slug}`,
      cookies: { visitor_session: v1Cookie },
    });
    assert.equal(midV1Res.statusCode, 200);
    const midV1 = midV1Res.json() as PublicViewResponse;
    const midG1 = midV1.groups.find((g) => g.id === g1.id) as PublicItemGroupDto;
    assert.deepEqual(midG1, {
      id: g1.id,
      name: 'Mechanical Keyboard',
      description: 'Pick one option',
      coverItemId: null,
      coverImage: null,
    });
    assert.equal(midV1.items.find((i) => i.id === kbCheap.id)?.groupId, g1.id);
    assert.equal(midV1.items.find((i) => i.id === kbMid.id)?.groupId, g1.id);
    assert.equal(midV1.items.find((i) => i.id === kbCheap.id)?.reservationStatus, 'reserved_by_me_sibling');
    assert.equal(midV1.items.find((i) => i.id === kbMid.id)?.reservationStatus, 'reserved_by_me_sibling');

    // Full view: G1 has all 3 survivors -> coverItemId is exposed, statuses differentiate target vs siblings.
    const fullV1Res = await app.inject({
      method: 'GET',
      url: `/api/public/views/${fullView.slug}`,
      cookies: { visitor_session: v1Cookie },
    });
    const fullV1 = fullV1Res.json() as PublicViewResponse;
    assert.equal(fullV1.groups.find((g) => g.id === g1.id)?.coverItemId, kbExpensive.id);
    assert.equal(fullV1.items.find((i) => i.id === kbExpensive.id)?.reservationStatus, 'reserved_by_me');
    assert.equal(fullV1.items.find((i) => i.id === kbMid.id)?.reservationStatus, 'reserved_by_me_sibling');
    assert.equal(fullV1.items.find((i) => i.id === kbCheap.id)?.reservationStatus, 'reserved_by_me_sibling');

    // Archiving kbExpensive (still reserved) and mugB leaves G2 as a single survivor (omitted)
    // while G1 keeps 2 active survivors and still reflects the archived sibling's reservation.
    await app.inject({
      method: 'POST',
      url: `/api/admin/items/${kbExpensive.id}/archive`,
      headers: authBearerHeaders(),
    });
    await app.inject({
      method: 'POST',
      url: `/api/admin/items/${mugB.id}/archive`,
      headers: authBearerHeaders(),
    });

    const afterArchiveV1 = (
      await app.inject({
        method: 'GET',
        url: `/api/public/views/${fullView.slug}`,
        cookies: { visitor_session: v1Cookie },
      })
    ).json() as PublicViewResponse;
    assert.deepEqual(
      afterArchiveV1.groups.map((g) => g.id),
      [g3.id, g1.id],
    );
    assert.equal(afterArchiveV1.groups.find((g) => g.id === g1.id)?.coverItemId, null);
    assert.equal(afterArchiveV1.items.find((i) => i.id === mugA.id)?.groupId, null);
    assert.equal(afterArchiveV1.items.find((i) => i.id === kbCheap.id)?.reservationStatus, 'reserved_by_me_sibling');
    assert.equal(afterArchiveV1.items.find((i) => i.id === kbMid.id)?.reservationStatus, 'reserved_by_me_sibling');

    const afterArchiveAnon = (
      await app.inject({
        method: 'GET',
        url: `/api/public/views/${fullView.slug}`,
      })
    ).json() as PublicViewResponse;
    assert.equal(afterArchiveAnon.items.find((i) => i.id === kbCheap.id)?.reservationStatus, 'reserved_by_other');

    // Admin preview keeps raw groupId and omits groups[] and all reservation state.
    const previewRes = await app.inject({
      method: 'GET',
      url: `/api/admin/views/${budgetView.id}/preview`,
      headers: authBearerHeaders(),
    });
    assert.equal(previewRes.statusCode, 200);
    const previewBody = previewRes.json() as Record<string, unknown>;
    assert.equal('groups' in previewBody, false);
    assert.equal(
      (previewBody['items'] as Array<Record<string, unknown>>).find((i) => i['id'] === kbCheap.id)?.['groupId'],
      g1.id,
    );
    for (const item of previewBody['items'] as Array<Record<string, unknown>>) {
      assertNoSpoilerFields(item, EXPECTED_PREVIEW_ITEM_KEYS);
    }
  });
});
