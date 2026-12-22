import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, before, beforeEach, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { GroupReservationConflictError, ValidationError } from '../src/lib/errors.js';
import { hashPassword } from '../src/lib/password.js';
import { sha256Hex } from '../src/lib/tokens.js';
import { OWNER_SESSION_COOKIE_NAME } from '../src/modules/auth/service.js';
import { GroupsRepository } from '../src/modules/groups/repository.js';
import { MAX_IMAGE_BYTES } from '../src/modules/items/images.js';
import { ItemsRepository } from '../src/modules/items/repository.js';
import { ReservationsRepository } from '../src/modules/reservations/repository.js';
import { buildServer } from '../src/server.js';

const TEST_PASSWORD = 'correct-horse-battery-staple';
const TEST_API_TOKEN = 'test-groups-bearer-token-high-entropy';
const TEST_API_TOKEN_HASH = sha256Hex(TEST_API_TOKEN);
const TEST_APP_ORIGIN = 'https://wishlist.example.com';

const EXPECTED_GROUP_KEYS = [
  'coverImage',
  'coverItemId',
  'createdAt',
  'description',
  'id',
  'itemIds',
  'name',
  'updatedAt',
];

const SVG_BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

let testPasswordHash: string;
let validPngBytes: Buffer;
let altPngBytes: Buffer;

function createMutableClock(initialIso: string) {
  let current = new Date(initialIso);
  return {
    now: () => new Date(current.getTime()),
    advanceMs: (ms: number) => {
      current = new Date(current.getTime() + ms);
    },
  };
}

function buildMultipartPayload(options: {
  fieldname?: string;
  filename: string;
  contentType: string;
  content: Buffer;
}): { payload: Buffer; contentType: string } {
  const boundary = `----wishlist-group-boundary-${randomUUID()}`;
  const fieldname = options.fieldname ?? 'file';
  const header = [
    `--${boundary}`,
    `Content-Disposition: form-data; name="${fieldname}"; filename="${options.filename}"`,
    `Content-Type: ${options.contentType}`,
    '',
    '',
  ].join('\r\n');
  return {
    payload: Buffer.concat([
      Buffer.from(header, 'utf8'),
      options.content,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
    ]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function authBearerHeaders() {
  return { authorization: `Bearer ${TEST_API_TOKEN}` };
}

function assertNoSpoilerFields(group: Record<string, unknown>) {
  assert.deepEqual(Object.keys(group).sort(), EXPECTED_GROUP_KEYS);
  for (const forbidden of [
    'reserved',
    'isReserved',
    'reservation',
    'reservations',
    'reservationStatus',
    'reservedAt',
    'reservedCount',
    'visitorSessionId',
    'visitor',
  ]) {
    assert.equal(forbidden in group, false, `Unexpected spoiler field "${forbidden}" on group DTO`);
  }
}

function seedReservation(
  db: ReturnType<typeof openDatabase>,
  itemId: string,
  nowIso: string,
): { visitorSessionId: string } {
  const visitorSessionId = randomUUID();
  db.prepare(
    `INSERT INTO visitor_sessions (id, recovery_token_hash, created_at, last_seen_at)
     VALUES (?, ?, ?, ?)`,
  ).run(visitorSessionId, sha256Hex(randomUUID()), nowIso, nowIso);
  db.prepare(
    `INSERT INTO reservations (item_id, visitor_session_id, reserved_at)
     VALUES (?, ?, ?)`,
  ).run(itemId, visitorSessionId, nowIso);
  return { visitorSessionId };
}

describe('item groups module (ADR 0009)', () => {
  let tempDir: string;
  let uploadsDir: string;
  let clock: ReturnType<typeof createMutableClock>;
  let config: AppConfig;
  let db: ReturnType<typeof openDatabase>;
  let app: FastifyInstance;

  before(async () => {
    testPasswordHash = await hashPassword(TEST_PASSWORD);
    // White-bordered canvas with centered dark square so sharp framing analysis produces deterministic bgColor & contentBox.
    validPngBytes = await sharp({
      create: { width: 40, height: 30, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 16, height: 12, channels: 4, background: { r: 20, g: 40, b: 80, alpha: 1 } },
          })
            .png()
            .toBuffer(),
          left: 12,
          top: 9,
        },
      ])
      .png()
      .toBuffer();

    altPngBytes = await sharp({
      create: { width: 24, height: 24, channels: 4, background: { r: 240, g: 240, b: 240, alpha: 1 } },
    })
      .png()
      .toBuffer();
  });

  beforeEach(async () => {
    tempDir = mkdtempSync(path.join(tmpdir(), 'wishlist-groups-'));
    uploadsDir = path.join(tempDir, 'uploads');
    clock = createMutableClock('2026-12-22T12:00:00.000Z');
    config = loadConfig({
      NODE_ENV: 'test',
      DATA_DIR: tempDir,
      DB_PATH: ':memory:',
      APP_ORIGIN: TEST_APP_ORIGIN,
      OWNER_PASSWORD_HASH: testPasswordHash,
      API_TOKEN_HASH: TEST_API_TOKEN_HASH,
    });
    db = openDatabase(config.dbPath);
    runMigrations(db, { clock: clock.now });
    app = await buildServer({ config, db, clock: clock.now, logger: false });
  });

  afterEach(async () => {
    await app.close();
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  async function loginCookieHeader(): Promise<string> {
    const login = await app.inject({
      method: 'POST',
      url: '/api/admin/session',
      payload: { password: TEST_PASSWORD },
    });
    assert.equal(login.statusCode, 200);
    const setCookie = login.headers['set-cookie'];
    const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    assert.ok(raw !== undefined);
    const firstSegment = raw.split(';')[0] ?? '';
    assert.ok(firstSegment.startsWith(`${OWNER_SESSION_COOKIE_NAME}=`));
    return firstSegment;
  }

  async function createItem(payload: Record<string, unknown>) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/items',
      headers: authBearerHeaders(),
      payload,
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json().item as Record<string, unknown>;
  }

  async function createGroup(payload: Record<string, unknown>) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/groups',
      headers: authBearerHeaders(),
      payload,
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json().group as Record<string, unknown>;
  }

  it('requires owner auth (cookie with CSRF on writes, or Bearer) on all 7 /api/admin/groups routes', async () => {
    const group = await createGroup({ name: 'Keyboards' });
    const id = String(group.id);
    const multipart = buildMultipartPayload({
      filename: 'cover.png',
      contentType: 'image/png',
      content: validPngBytes,
    });

    const endpoints: Array<{
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      url: string;
      payload?: Record<string, unknown> | Buffer;
      headers?: Record<string, string>;
    }> = [
      { method: 'GET', url: '/api/admin/groups' },
      { method: 'POST', url: '/api/admin/groups', payload: { name: 'New' } },
      { method: 'GET', url: `/api/admin/groups/${id}` },
      { method: 'PATCH', url: `/api/admin/groups/${id}`, payload: { name: 'Renamed' } },
      { method: 'DELETE', url: `/api/admin/groups/${id}` },
      {
        method: 'POST',
        url: `/api/admin/groups/${id}/cover`,
        payload: multipart.payload,
        headers: { 'content-type': multipart.contentType },
      },
      { method: 'DELETE', url: `/api/admin/groups/${id}/cover` },
    ];

    for (const ep of endpoints) {
      const res = await app.inject({
        method: ep.method,
        url: ep.url,
        headers: ep.headers,
        payload: ep.payload,
      });
      assert.equal(res.statusCode, 401, `Expected 401 for ${ep.method} ${ep.url}`);
      assert.equal(res.json().error.code, 'UNAUTHORIZED');
    }

    const cookieHeader = await loginCookieHeader();
    const missingOrigin = await app.inject({
      method: 'POST',
      url: '/api/admin/groups',
      headers: { cookie: cookieHeader },
      payload: { name: 'No Origin' },
    });
    assert.equal(missingOrigin.statusCode, 403);
    assert.equal(missingOrigin.json().error.code, 'FORBIDDEN');

    const withOrigin = await app.inject({
      method: 'POST',
      url: '/api/admin/groups',
      headers: { cookie: cookieHeader, origin: TEST_APP_ORIGIN },
      payload: { name: 'With Origin' },
    });
    assert.equal(withOrigin.statusCode, 201);
    assertNoSpoilerFields(withOrigin.json().group);
  });

  it('supports CRUD lifecycle, deterministic ordering, membership replacement, and cover transitions', async () => {
    const emptyList = await app.inject({
      method: 'GET',
      url: '/api/admin/groups',
      headers: authBearerHeaders(),
    });
    assert.equal(emptyList.statusCode, 200);
    assert.deepEqual(emptyList.json(), { groups: [] });

    const itemA = await createItem({ name: 'Keyboard A', price: { amount: 210, currency: 'USD' } });
    const itemB = await createItem({ name: 'Keyboard B', price: { amount: 340, currency: 'USD' } });
    const itemC = await createItem({ name: 'Keyboard C', price: { amount: 495, currency: 'USD' } });
    const idA = String(itemA.id);
    const idB = String(itemB.id);
    const idC = String(itemC.id);
    const sortedAB = [idA, idB].sort();

    // Create group with duplicate itemIds, trimmed Unicode name, and coverItemId.
    const g1 = await createGroup({
      name: '  Механическая клавиатура  ',
      description: 'Любая из этих моделей.',
      itemIds: [idB, idA, idB],
      coverItemId: idA,
    });
    assertNoSpoilerFields(g1);
    assert.equal(g1.name, 'Механическая клавиатура');
    assert.equal(g1.description, 'Любая из этих моделей.');
    assert.equal(g1.coverItemId, idA);
    assert.equal(g1.coverImage, null);
    assert.deepEqual(g1.itemIds, sortedAB);
    assert.equal(g1.createdAt, '2026-12-22T12:00:00.000Z');
    assert.equal(g1.updatedAt, '2026-12-22T12:00:00.000Z');

    // Items reflect groupId.
    const getItemA = await app.inject({
      method: 'GET',
      url: `/api/admin/items/${idA}`,
      headers: authBearerHeaders(),
    });
    assert.equal(getItemA.json().item.groupId, g1.id);

    // Same timestamp secondary id ASC ordering; later timestamp appears first.
    const gSame = await createGroup({ name: 'Same Time' });
    clock.advanceMs(5_000);
    const gNewer = await createGroup({
      name: 'Newer Group',
      coverImageUrl: 'https://example.com/group-cover.jpg',
    });
    assert.deepEqual(gNewer.coverImage, {
      kind: 'url',
      url: 'https://example.com/group-cover.jpg',
      width: null,
      height: null,
      bgColor: null,
      contentBox: null,
    });

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/admin/groups',
      headers: authBearerHeaders(),
    });
    assert.equal(listRes.statusCode, 200);
    const listedGroups = listRes.json().groups as Array<Record<string, unknown>>;
    for (const g of listedGroups) {
      assertNoSpoilerFields(g);
    }
    const sortedSameIds = [String(g1.id), String(gSame.id)].sort();
    assert.deepEqual(
      listedGroups.map((g) => g.id),
      [String(gNewer.id), ...sortedSameIds],
    );

    // GET single group & 404 on unknown.
    const getRes = await app.inject({
      method: 'GET',
      url: `/api/admin/groups/${g1.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(getRes.statusCode, 200);
    assertNoSpoilerFields(getRes.json().group);
    assert.equal(getRes.json().group.id, g1.id);

    const missingGet = await app.inject({
      method: 'GET',
      url: '/api/admin/groups/missing-id',
      headers: authBearerHeaders(),
    });
    assert.equal(missingGet.statusCode, 404);
    assert.equal(missingGet.json().error.code, 'NOT_FOUND');

    // PATCH replacing coverItemId with external URL clears coverItemId.
    clock.advanceMs(5_000);
    const patchUrl = await app.inject({
      method: 'PATCH',
      url: `/api/admin/groups/${g1.id}`,
      headers: authBearerHeaders(),
      payload: { coverImageUrl: 'https://example.com/override.png' },
    });
    assert.equal(patchUrl.statusCode, 200);
    assert.equal(patchUrl.json().group.coverItemId, null);
    assert.equal(patchUrl.json().group.coverImage.kind, 'url');
    assert.equal(patchUrl.json().group.coverImage.url, 'https://example.com/override.png');

    // PATCH { coverItemId: null } leaves coverImage intact.
    const patchNullCoverItem = await app.inject({
      method: 'PATCH',
      url: `/api/admin/groups/${g1.id}`,
      headers: authBearerHeaders(),
      payload: { coverItemId: null },
    });
    assert.equal(patchNullCoverItem.statusCode, 200);
    assert.equal(patchNullCoverItem.json().group.coverImage.url, 'https://example.com/override.png');

    // PATCH switching back to coverItemId clears coverImage.
    const patchBackToItem = await app.inject({
      method: 'PATCH',
      url: `/api/admin/groups/${g1.id}`,
      headers: authBearerHeaders(),
      payload: { coverItemId: idA },
    });
    assert.equal(patchBackToItem.statusCode, 200);
    assert.equal(patchBackToItem.json().group.coverItemId, idA);
    assert.equal(patchBackToItem.json().group.coverImage, null);

    // PATCH { coverImageUrl: null } leaves coverItemId intact.
    const patchNullUrl = await app.inject({
      method: 'PATCH',
      url: `/api/admin/groups/${g1.id}`,
      headers: authBearerHeaders(),
      payload: { coverImageUrl: null },
    });
    assert.equal(patchNullUrl.statusCode, 200);
    assert.equal(patchNullUrl.json().group.coverItemId, idA);

    // PATCH replacing itemIds without the old coverItemId auto-clears coverItemId and ungroups removed item.
    const patchMembers = await app.inject({
      method: 'PATCH',
      url: `/api/admin/groups/${g1.id}`,
      headers: authBearerHeaders(),
      payload: { itemIds: [idB, idC] },
    });
    assert.equal(patchMembers.statusCode, 200);
    assert.equal(patchMembers.json().group.coverItemId, null);
    assert.deepEqual(patchMembers.json().group.itemIds, [idB, idC].sort());

    const itemAAfter = await app.inject({
      method: 'GET',
      url: `/api/admin/items/${idA}`,
      headers: authBearerHeaders(),
    });
    assert.equal(itemAAfter.json().item.groupId, null);

    // Archive and restore preserve groupId.
    const archived = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${idB}/archive`,
      headers: authBearerHeaders(),
    });
    assert.equal(archived.json().item.groupId, g1.id);
    const restored = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${idB}/restore`,
      headers: authBearerHeaders(),
    });
    assert.equal(restored.json().item.groupId, g1.id);
  });

  it('clears former group cover_item_id across all item exit paths (item PATCH, group PATCH, group POST, item DELETE)', async () => {
    const item1 = await createItem({ name: 'Opt 1' });
    const item2 = await createItem({ name: 'Opt 2' });
    const item3 = await createItem({ name: 'Opt 3' });
    const item4 = await createItem({ name: 'Opt 4' });
    const id1 = String(item1.id);
    const id2 = String(item2.id);
    const id3 = String(item3.id);
    const id4 = String(item4.id);

    const gA = await createGroup({ name: 'Group A', itemIds: [id1], coverItemId: id1 });
    const gB = await createGroup({ name: 'Group B', itemIds: [id2], coverItemId: id2 });
    const gC = await createGroup({ name: 'Group C', itemIds: [id3], coverItemId: id3 });
    const gD = await createGroup({ name: 'Group D', itemIds: [id4], coverItemId: id4 });

    // Path 1: PATCH item with groupId: null clears gA.coverItemId.
    const detach = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${id1}`,
      headers: authBearerHeaders(),
      payload: { groupId: null },
    });
    assert.equal(detach.statusCode, 200);
    assert.equal(detach.json().item.groupId, null);
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${gA.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      null,
    );

    // Path 2: PATCH item with same groupId preserves gB.coverItemId; moving to gA clears gB.coverItemId.
    const noopMove = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${id2}`,
      headers: authBearerHeaders(),
      payload: { groupId: gB.id },
    });
    assert.equal(noopMove.statusCode, 200);
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${gB.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      id2,
    );
    const moveToGA = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${id2}`,
      headers: authBearerHeaders(),
      payload: { groupId: gA.id },
    });
    assert.equal(moveToGA.statusCode, 200);
    assert.equal(moveToGA.json().item.groupId, gA.id);
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${gB.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      null,
    );

    // Path 3: PATCH gA.itemIds pulling id3 from gC clears gC.coverItemId.
    const pullViaPatch = await app.inject({
      method: 'PATCH',
      url: `/api/admin/groups/${gA.id}`,
      headers: authBearerHeaders(),
      payload: { itemIds: [id2, id3] },
    });
    assert.equal(pullViaPatch.statusCode, 200);
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${gC.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      null,
    );

    // Path 4: POST new group pulling id4 from gD clears gD.coverItemId.
    const gE = await createGroup({ name: 'Group E', itemIds: [id4], coverItemId: id4 });
    assert.equal(gE.coverItemId, id4);
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${gD.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      null,
    );

    // Path 5: DELETE item referenced by gE.coverItemId clears gE.coverItemId via FK ON DELETE SET NULL.
    const delItem4 = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${id4}`,
      headers: authBearerHeaders(),
    });
    assert.equal(delItem4.statusCode, 200);
    const gEAfter = await app.inject({
      method: 'GET',
      url: `/api/admin/groups/${gE.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(gEAfter.json().group.coverItemId, null);
    assert.deepEqual(gEAfter.json().group.itemIds, []);
  });

  it('rejects invalid group and groupId inputs with 400 VALIDATION_ERROR', async () => {
    const item = await createItem({ name: 'Item 1' });
    const otherItem = await createItem({ name: 'Item 2' });
    const group = await createGroup({ name: 'Valid Group', itemIds: [String(item.id)] });

    const invalidGroupPosts: Array<Record<string, unknown>> = [
      { name: '   ' },
      { name: 'a'.repeat(121) },
      { name: 'Ok', description: 'd'.repeat(4001) },
      { name: 'Ok', itemIds: ['does-not-exist'] },
      { name: 'Ok', itemIds: ['   '] },
      { name: 'Ok', itemIds: [String(item.id)], coverItemId: String(item.id), coverImageUrl: 'https://example.com/a.jpg' },
      { name: 'Ok', itemIds: [String(item.id)], coverItemId: String(otherItem.id) },
      { name: 'Ok', coverItemId: String(item.id) },
      { name: 'Ok', coverImageUrl: 'javascript:alert(1)' },
    ];

    for (const payload of invalidGroupPosts) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/admin/groups',
        headers: authBearerHeaders(),
        payload,
      });
      assert.equal(res.statusCode, 400, `Expected 400 for ${JSON.stringify(payload)}, got ${res.statusCode}`);
      assert.equal(res.json().error.code, 'VALIDATION_ERROR');
    }

    // PATCH validation checks.
    const patchConflicts = [
      { coverItemId: String(item.id), coverImageUrl: 'https://example.com/a.jpg' },
      { coverItemId: String(otherItem.id) },
      { itemIds: [String(otherItem.id)], coverItemId: String(item.id) },
      { itemIds: ['missing-item'] },
      { coverImageUrl: 'ftp://example.com/file.png' },
    ];
    for (const payload of patchConflicts) {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/admin/groups/${group.id}`,
        headers: authBearerHeaders(),
        payload,
      });
      assert.equal(res.statusCode, 400, `Expected 400 for PATCH ${JSON.stringify(payload)}`);
      assert.equal(res.json().error.code, 'VALIDATION_ERROR');
    }

    // POST/PATCH /api/admin/items with unknown or whitespace groupId.
    for (const badGroupId of ['unknown-group-id', '   ']) {
      const badPost = await app.inject({
        method: 'POST',
        url: '/api/admin/items',
        headers: authBearerHeaders(),
        payload: { name: 'Bad Group Item', groupId: badGroupId },
      });
      assert.equal(badPost.statusCode, 400);
      assert.equal(badPost.json().error.code, 'VALIDATION_ERROR');

      const badPatch = await app.inject({
        method: 'PATCH',
        url: `/api/admin/items/${item.id}`,
        headers: authBearerHeaders(),
        payload: { groupId: badGroupId },
      });
      assert.equal(badPatch.statusCode, 400);
      assert.equal(badPatch.json().error.code, 'VALIDATION_ERROR');
    }
  });

  it('handles cover upload, framing analysis, replacement cleanup, cover delete, and group delete orphan cleanup', async () => {
    const item = await createItem({ name: 'Covered Item' });
    const group = await createGroup({
      name: 'Cover Slot',
      itemIds: [String(item.id)],
      coverItemId: String(item.id),
    });
    const groupId = String(group.id);

    // 404 fail-fast on missing group.
    const missingMp = buildMultipartPayload({
      filename: 'cover.png',
      contentType: 'image/png',
      content: validPngBytes,
    });
    const missingUpload = await app.inject({
      method: 'POST',
      url: '/api/admin/groups/missing-id/cover',
      headers: { ...authBearerHeaders(), 'content-type': missingMp.contentType },
      payload: missingMp.payload,
    });
    assert.equal(missingUpload.statusCode, 404);
    assert.equal(missingUpload.json().error.code, 'NOT_FOUND');

    // Non-multipart -> 415.
    const notMultipart = await app.inject({
      method: 'POST',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: { ...authBearerHeaders(), 'content-type': 'application/json' },
      payload: { file: 'nope' },
    });
    assert.equal(notMultipart.statusCode, 415);
    assert.equal(notMultipart.json().error.code, 'UNSUPPORTED_MEDIA_TYPE');

    // Wrong fieldname -> 400.
    const wrongField = buildMultipartPayload({
      fieldname: 'photo',
      filename: 'cover.png',
      contentType: 'image/png',
      content: validPngBytes,
    });
    const wrongFieldRes = await app.inject({
      method: 'POST',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: { ...authBearerHeaders(), 'content-type': wrongField.contentType },
      payload: wrongField.payload,
    });
    assert.equal(wrongFieldRes.statusCode, 400);
    assert.equal(wrongFieldRes.json().error.code, 'VALIDATION_ERROR');

    // SVG magic bytes -> 415.
    const svgMp = buildMultipartPayload({
      filename: 'evil.png',
      contentType: 'image/png',
      content: SVG_BYTES,
    });
    const svgRes = await app.inject({
      method: 'POST',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: { ...authBearerHeaders(), 'content-type': svgMp.contentType },
      payload: svgMp.payload,
    });
    assert.equal(svgRes.statusCode, 415);
    assert.equal(svgRes.json().error.code, 'UNSUPPORTED_MEDIA_TYPE');

    // Oversized > 5 MiB -> 413.
    const bigMp = buildMultipartPayload({
      filename: 'huge.png',
      contentType: 'image/png',
      content: Buffer.alloc(MAX_IMAGE_BYTES + 1, 0),
    });
    const bigRes = await app.inject({
      method: 'POST',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: { ...authBearerHeaders(), 'content-type': bigMp.contentType },
      payload: bigMp.payload,
    });
    assert.equal(bigRes.statusCode, 413);
    assert.equal(bigRes.json().error.code, 'PAYLOAD_TOO_LARGE');

    // Valid PNG upload clears coverItemId, persists dimensions & sharp analysis, and serves via /uploads/:filename.
    const validMp = buildMultipartPayload({
      filename: 'cover.png',
      contentType: 'image/png',
      content: validPngBytes,
    });
    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: { ...authBearerHeaders(), 'content-type': validMp.contentType },
      payload: validMp.payload,
    });
    assert.equal(uploadRes.statusCode, 200, uploadRes.body);
    const uploadedGroup = uploadRes.json().group as Record<string, unknown>;
    assertNoSpoilerFields(uploadedGroup);
    assert.equal(uploadedGroup.coverItemId, null);
    const coverImg = uploadedGroup.coverImage as {
      kind: string;
      url: string;
      width: number;
      height: number;
      bgColor: string | null;
      contentBox: { left: number; top: number; right: number; bottom: number } | null;
    };
    assert.equal(coverImg.kind, 'upload');
    assert.equal(coverImg.width, 40);
    assert.equal(coverImg.height, 30);
    assert.equal(coverImg.bgColor, '#FFFFFF');
    assert.ok(coverImg.contentBox !== null);
    const firstFilename = coverImg.url.slice('/uploads/'.length);
    assert.equal(existsSync(path.join(uploadsDir, firstFilename)), true);

    const served = await app.inject({ method: 'GET', url: coverImg.url });
    assert.equal(served.statusCode, 200);
    assert.equal(served.headers['content-type'], 'image/png');
    assert.equal(served.headers['x-content-type-options'], 'nosniff');
    assert.equal(served.headers['cache-control'], 'public, max-age=31536000, immutable');
    assert.deepEqual(served.rawPayload, validPngBytes);

    // Replacing upload deletes previous uploaded file.
    const altMp = buildMultipartPayload({
      filename: 'cover2.png',
      contentType: 'image/png',
      content: altPngBytes,
    });
    const replaceRes = await app.inject({
      method: 'POST',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: { ...authBearerHeaders(), 'content-type': altMp.contentType },
      payload: altMp.payload,
    });
    assert.equal(replaceRes.statusCode, 200);
    const secondFilename = String(replaceRes.json().group.coverImage.url).slice('/uploads/'.length);
    assert.notEqual(secondFilename, firstFilename);
    assert.equal(existsSync(path.join(uploadsDir, firstFilename)), false);
    assert.equal(existsSync(path.join(uploadsDir, secondFilename)), true);

    // DELETE /cover clears coverImage and deletes file.
    const delCoverRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: authBearerHeaders(),
    });
    assert.equal(delCoverRes.statusCode, 200);
    assert.equal(delCoverRes.json().group.coverImage, null);
    assert.equal(delCoverRes.json().group.coverItemId, null);
    assert.equal(existsSync(path.join(uploadsDir, secondFilename)), false);

    // DELETE /cover also clears coverItemId when no uploaded cover is set.
    const setItemCover = await app.inject({
      method: 'PATCH',
      url: `/api/admin/groups/${groupId}`,
      headers: authBearerHeaders(),
      payload: { coverItemId: String(item.id) },
    });
    assert.equal(setItemCover.json().group.coverItemId, item.id);
    const clearItemCover = await app.inject({
      method: 'DELETE',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: authBearerHeaders(),
    });
    assert.equal(clearItemCover.statusCode, 200);
    assert.equal(clearItemCover.json().group.coverItemId, null);
    assert.equal(clearItemCover.json().group.coverImage, null);

    // Upload again, reserve member item, then delete group: ungroups item, keeps item & reservation, removes file.
    const thirdMp = buildMultipartPayload({
      filename: 'cover3.png',
      contentType: 'image/png',
      content: altPngBytes,
    });
    const thirdUpload = await app.inject({
      method: 'POST',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: { ...authBearerHeaders(), 'content-type': thirdMp.contentType },
      payload: thirdMp.payload,
    });
    const thirdFilename = String(thirdUpload.json().group.coverImage.url).slice('/uploads/'.length);
    seedReservation(db, String(item.id), clock.now().toISOString());

    const delGroup = await app.inject({
      method: 'DELETE',
      url: `/api/admin/groups/${groupId}`,
      headers: authBearerHeaders(),
    });
    assert.equal(delGroup.statusCode, 200);
    assert.deepEqual(delGroup.json(), { deleted: true, id: groupId });
    assert.equal(existsSync(path.join(uploadsDir, thirdFilename)), false);

    const survivingItem = await app.inject({
      method: 'GET',
      url: `/api/admin/items/${item.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(survivingItem.statusCode, 200);
    assert.equal(survivingItem.json().item.groupId, null);

    const reservationCount = db
      .prepare('SELECT COUNT(*) AS count FROM reservations WHERE item_id = ?')
      .get(String(item.id)) as { count: number };
    assert.equal(reservationCount.count, 1);

    const missingDel = await app.inject({
      method: 'DELETE',
      url: `/api/admin/groups/${groupId}`,
      headers: authBearerHeaders(),
    });
    assert.equal(missingDel.statusCode, 404);
    assert.equal(missingDel.json().error.code, 'NOT_FOUND');

    const missingDelCover = await app.inject({
      method: 'DELETE',
      url: `/api/admin/groups/${groupId}/cover`,
      headers: authBearerHeaders(),
    });
    assert.equal(missingDelCover.statusCode, 404);
    assert.equal(missingDelCover.json().error.code, 'NOT_FOUND');
  });

  it('enforces 409 GROUP_RESERVATION_CONFLICT silently for 0-1 reserved items, blocks >=2 without leaking details, and keeps sibling delete guard scoped', async () => {
    const item1 = await createItem({ name: 'Secret Keyboard 1' });
    const item2 = await createItem({ name: 'Secret Keyboard 2' });
    const item3 = await createItem({ name: 'Unreserved Keyboard 3' });
    const id1 = String(item1.id);
    const id2 = String(item2.id);
    const id3 = String(item3.id);

    const res1 = seedReservation(db, id1, clock.now().toISOString());
    const res2 = seedReservation(db, id2, clock.now().toISOString());

    const assertNoConflictLeak = (bodyText: string) => {
      for (const secret of [id1, id2, 'Secret Keyboard 1', 'Secret Keyboard 2', res1.visitorSessionId, res2.visitorSessionId]) {
        assert.equal(bodyText.includes(secret), false, `Conflict error leaked "${secret}": ${bodyText}`);
      }
    };

    // 1 reserved item + unreserved sibling succeeds silently (duplicate reserved ID counts as 1).
    const g1 = await createGroup({
      name: 'Single Reserved OK',
      itemIds: [id1, id1, id3],
      coverItemId: id1,
    });
    assertNoSpoilerFields(g1);
    assert.deepEqual(g1.itemIds, [id1, id3].sort());

    const g2 = await createGroup({
      name: 'Other Group',
      itemIds: [id2],
      coverItemId: id2,
    });

    // POST creating a new group containing 2 reserved items fails with 409 GROUP_RESERVATION_CONFLICT and rolls back cleanly.
    const conflictPost = await app.inject({
      method: 'POST',
      url: '/api/admin/groups',
      headers: authBearerHeaders(),
      payload: { name: 'Colliding Group', itemIds: [id1, id2] },
    });
    assert.equal(conflictPost.statusCode, 409);
    assert.equal(conflictPost.json().error.code, 'GROUP_RESERVATION_CONFLICT');
    assertNoConflictLeak(conflictPost.body);
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${g1.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      id1,
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${g2.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      id2,
    );

    // PATCH group adding a 2nd reserved item fails with 409 GROUP_RESERVATION_CONFLICT and leaves g2 untouched.
    const conflictPatchGroup = await app.inject({
      method: 'PATCH',
      url: `/api/admin/groups/${g1.id}`,
      headers: authBearerHeaders(),
      payload: { itemIds: [id1, id2] },
    });
    assert.equal(conflictPatchGroup.statusCode, 409);
    assert.equal(conflictPatchGroup.json().error.code, 'GROUP_RESERVATION_CONFLICT');
    assertNoConflictLeak(conflictPatchGroup.body);
    assert.deepEqual(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${g1.id}`, headers: authBearerHeaders() })).json().group.itemIds,
      [id1, id3].sort(),
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${g2.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      id2,
    );

    // PATCH item moving a 2nd reserved item into g1 fails with 409 GROUP_RESERVATION_CONFLICT.
    const conflictPatchItem = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${id2}`,
      headers: authBearerHeaders(),
      payload: { groupId: g1.id },
    });
    assert.equal(conflictPatchItem.statusCode, 409);
    assert.equal(conflictPatchItem.json().error.code, 'GROUP_RESERVATION_CONFLICT');
    assertNoConflictLeak(conflictPatchItem.body);
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/items/${id2}`, headers: authBearerHeaders() })).json().item.groupId,
      g2.id,
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${g2.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      id2,
    );

    // Passing ?force=true or body force: true must NEVER override GROUP_RESERVATION_CONFLICT.
    const forcedPost = await app.inject({
      method: 'POST',
      url: '/api/admin/groups?force=true',
      headers: authBearerHeaders(),
      payload: { name: 'Forced Colliding Group', itemIds: [id1, id2], force: true },
    });
    assert.equal(forcedPost.statusCode, 409);
    assert.equal(forcedPost.json().error.code, 'GROUP_RESERVATION_CONFLICT');
    assertNoConflictLeak(forcedPost.body);

    const forcedPatchGroup = await app.inject({
      method: 'PATCH',
      url: `/api/admin/groups/${g1.id}?force=true`,
      headers: authBearerHeaders(),
      payload: { itemIds: [id1, id2], force: true },
    });
    assert.equal(forcedPatchGroup.statusCode, 409);
    assert.equal(forcedPatchGroup.json().error.code, 'GROUP_RESERVATION_CONFLICT');
    assertNoConflictLeak(forcedPatchGroup.body);

    const forcedPatchItem = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${id2}?force=true`,
      headers: authBearerHeaders(),
      payload: { groupId: g1.id, force: true },
    });
    assert.equal(forcedPatchItem.statusCode, 409);
    assert.equal(forcedPatchItem.json().error.code, 'GROUP_RESERVATION_CONFLICT');
    assertNoConflictLeak(forcedPatchItem.body);

    // POST /api/admin/items joining a group with 1 reserved item succeeds silently (new item is unreserved).
    const addedItem = await createItem({ name: 'New Option', groupId: String(g1.id) });
    assert.equal(addedItem.groupId, g1.id);

    // Deleting an unreserved sibling succeeds silently without affecting reserved item1.
    const delSibling = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${id3}`,
      headers: authBearerHeaders(),
    });
    assert.equal(delSibling.statusCode, 200);
    assert.deepEqual(delSibling.json(), { deleted: true, id: id3 });

    // Deleting the specifically reserved item triggers 409 ITEM_RESERVED unless ?force=true.
    const delReserved = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${id1}`,
      headers: authBearerHeaders(),
    });
    assert.equal(delReserved.statusCode, 409);
    assert.equal(delReserved.json().error.code, 'ITEM_RESERVED');

    const forceDelReserved = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${id1}?force=true`,
      headers: authBearerHeaders(),
    });
    assert.equal(forceDelReserved.statusCode, 200);
    // g1.coverItemId was id1, now cleared via ON DELETE SET NULL.
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/admin/groups/${g1.id}`, headers: authBearerHeaders() })).json().group.coverItemId,
      null,
    );
  });

  it('executes ItemsRepository group checks and cover clearing synchronously inside BEGIN IMMEDIATE', () => {
    const groupsRepo = new GroupsRepository(db);
    const reservationsRepo = new ReservationsRepository(db);
    const events: Array<{ hook: string; inTransaction: boolean }> = [];
    const itemsRepo = new ItemsRepository(db, {
      isItemReserved: (itemId) => {
        events.push({ hook: `isItemReserved:${itemId}`, inTransaction: db.inTransaction });
        return reservationsRepo.isItemReserved(itemId);
      },
      countReservedItems: (itemIds) => {
        events.push({ hook: `countReservedItems:${itemIds.length}`, inTransaction: db.inTransaction });
        return reservationsRepo.countReservedItems(itemIds);
      },
      groupExists: (groupId) => {
        events.push({ hook: `groupExists:${groupId}`, inTransaction: db.inTransaction });
        return groupsRepo.exists(groupId);
      },
      clearGroupCoverItemIfMatches: (groupId, itemId, nowIso) => {
        events.push({ hook: `clearCover:${groupId}:${itemId}`, inTransaction: db.inTransaction });
        return groupsRepo.clearCoverItemIfMatches(groupId, itemId, nowIso);
      },
    });

    const nowIso = clock.now().toISOString();
    groupsRepo.create({
      id: 'grp-1',
      name: 'Alpha',
      description: '',
      coverItemId: null,
      coverImageKind: null,
      coverImageValue: null,
      coverImageWidth: null,
      coverImageHeight: null,
      coverImageBgColor: null,
      coverImageContentLeft: null,
      coverImageContentTop: null,
      coverImageContentRight: null,
      coverImageContentBottom: null,
      coverImageAnalyzedAt: null,
      nowIso,
    });

    const baseItem = {
      name: 'Tx Item',
      description: '',
      link: null,
      priceMinor: null,
      priceCurrency: null,
      imageKind: null,
      imageValue: null,
      imageWidth: null,
      imageHeight: null,
      imageBgColor: null,
      imageContentLeft: null,
      imageContentTop: null,
      imageContentRight: null,
      imageContentBottom: null,
      imageAnalyzedAt: null,
      tags: [],
      nowIso,
    };

    assert.throws(
      () => itemsRepo.create({ ...baseItem, id: 'it-bad', groupId: 'missing' }),
      ValidationError,
    );
    assert.deepEqual(events, [{ hook: 'groupExists:missing', inTransaction: true }]);

    events.length = 0;
    itemsRepo.create({ ...baseItem, id: 'it-1', groupId: 'grp-1' });
    assert.deepEqual(events, [
      { hook: 'groupExists:grp-1', inTransaction: true },
      { hook: 'countReservedItems:1', inTransaction: true },
    ]);

    groupsRepo.update('grp-1', { coverItemId: 'it-1', nowIso });
    seedReservation(db, 'it-1', nowIso);
    itemsRepo.create({ ...baseItem, id: 'it-2', groupId: null });
    seedReservation(db, 'it-2', nowIso);

    events.length = 0;
    assert.throws(
      () => itemsRepo.update('it-2', { groupId: 'grp-1', nowIso }),
      GroupReservationConflictError,
    );
    assert.deepEqual(events, [
      { hook: 'groupExists:grp-1', inTransaction: true },
      { hook: 'countReservedItems:2', inTransaction: true },
    ]);

    events.length = 0;
    itemsRepo.update('it-1', { groupId: null, nowIso });
    assert.deepEqual(events, [{ hook: 'clearCover:grp-1:it-1', inTransaction: true }]);
    assert.equal(groupsRepo.findById('grp-1')?.coverItemId, null);
  });
});
