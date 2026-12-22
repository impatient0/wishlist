import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, before, beforeEach, describe, it } from 'node:test';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { ItemReservedError } from '../src/lib/errors.js';
import { hashPassword } from '../src/lib/password.js';
import { sha256Hex } from '../src/lib/tokens.js';
import { OWNER_SESSION_COOKIE_NAME } from '../src/modules/auth/service.js';
import {
  MAX_IMAGE_BYTES,
  parseImageDimensions,
  UPLOAD_FILENAME_PATTERN,
} from '../src/modules/items/images.js';
import { ItemsRepository } from '../src/modules/items/repository.js';
import { backfillUploadImageDimensions, ItemsService } from '../src/modules/items/service.js';
import { buildServer } from '../src/server.js';

const TEST_PASSWORD = 'correct-horse-battery-staple';
const TEST_API_TOKEN = 'test-items-bearer-token-high-entropy';
const TEST_API_TOKEN_HASH = sha256Hex(TEST_API_TOKEN);
const TEST_APP_ORIGIN = 'https://wishlist.example.com';

// Minimal valid image magic-byte payloads.
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const GIF89_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary');
const GIF87_BYTES = Buffer.from('GIF87a\x01\x00\x01\x00\x00\x00\x00;', 'binary');
const WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);
const SVG_BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML_BYTES = Buffer.from('<!doctype html><html><body>hi</body></html>');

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

function buildMultipartPayload(options: {
  fieldName?: string;
  filename?: string;
  contentType?: string;
  content: Buffer;
  extraFields?: Array<{ name: string; value: string }>;
}): { payload: Buffer; contentType: string } {
  const boundary = '----WishlistTestBoundary7MA4YWxkTrZu0gW';
  const chunks: Buffer[] = [];

  for (const field of options.extraFields ?? []) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\n` +
          `Content-Disposition: form-data; name="${field.name}"\r\n\r\n` +
          `${field.value}\r\n`,
      ),
    );
  }

  chunks.push(
    Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="${options.fieldName ?? 'file'}"; filename="${options.filename ?? 'upload.bin'}"\r\n` +
        `Content-Type: ${options.contentType ?? 'application/octet-stream'}\r\n\r\n`,
    ),
  );
  chunks.push(options.content);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));

  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function authBearerHeaders() {
  return { authorization: `Bearer ${TEST_API_TOKEN}` };
}

function assertNoSpoilerFields(item: Record<string, unknown>) {
  assert.deepEqual(Object.keys(item).sort(), EXPECTED_ADMIN_ITEM_KEYS);
  for (const forbidden of [
    'reserved',
    'isReserved',
    'reservation',
    'reservations',
    'reservationStatus',
    'reservedAt',
    'visitorSessionId',
    'visitor',
  ]) {
    assert.equal(forbidden in item, false, `Unexpected spoiler field "${forbidden}" on item DTO`);
  }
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

before(async () => {
  testPasswordHash = await hashPassword(TEST_PASSWORD);
});

describe('items CRUD, tags, archive/restore, image uploads, and delete guard', () => {
  let tempDir: string;
  let uploadsDir: string;
  let clock: ReturnType<typeof createMutableClock>;
  let config: AppConfig;
  let db: ReturnType<typeof openDatabase>;
  let app: Awaited<ReturnType<typeof buildServer>>;

  beforeEach(async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'wishlist-items-test-'));
    uploadsDir = path.join(tempDir, 'uploads');
    clock = createMutableClock('2026-12-20T12:00:00.000Z');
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

  it('requires owner auth (cookie with CSRF on writes, or Bearer) on all /api/admin/items routes', async () => {
    const item = await createItem({ name: 'Protected Item' });
    const id = String(item.id);
    const multipart = buildMultipartPayload({
      filename: 'ok.png',
      contentType: 'image/png',
      content: PNG_BYTES,
    });

    const endpoints: Array<{
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      url: string;
      payload?: Record<string, unknown> | Buffer;
      headers?: Record<string, string>;
    }> = [
      { method: 'GET', url: '/api/admin/items' },
      { method: 'POST', url: '/api/admin/items', payload: { name: 'New' } },
      { method: 'GET', url: `/api/admin/items/${id}` },
      { method: 'PATCH', url: `/api/admin/items/${id}`, payload: { name: 'Renamed' } },
      { method: 'POST', url: `/api/admin/items/${id}/archive` },
      { method: 'POST', url: `/api/admin/items/${id}/restore` },
      { method: 'DELETE', url: `/api/admin/items/${id}` },
      {
        method: 'POST',
        url: `/api/admin/items/${id}/image`,
        payload: multipart.payload,
        headers: { 'content-type': multipart.contentType },
      },
      { method: 'DELETE', url: `/api/admin/items/${id}/image` },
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

    // Cookie-authenticated write requires matching Origin/Referer.
    const cookieHeader = await loginCookieHeader();
    const missingOrigin = await app.inject({
      method: 'POST',
      url: '/api/admin/items',
      headers: { cookie: cookieHeader },
      payload: { name: 'CSRF Test' },
    });
    assert.equal(missingOrigin.statusCode, 403);
    assert.equal(missingOrigin.json().error.code, 'FORBIDDEN');

    const withOrigin = await app.inject({
      method: 'POST',
      url: '/api/admin/items',
      headers: { cookie: cookieHeader, origin: TEST_APP_ORIGIN },
      payload: { name: 'Cookie OK' },
    });
    assert.equal(withOrigin.statusCode, 201);
  });

  it('supports full CRUD for priced and unpriced items, optional fields, and null clearing on PATCH', async () => {
    const priced = await createItem({
      name: '  Mechanical Keyboard  ',
      description: 'Tactile switches, 75% layout',
      link: 'https://example.com/kb?ref=1',
      price: { amount: 12000.5, currency: 'RUB' },
      tags: [' Tech ', 'Desk', 'Книги', 'книги', 'desk'],
      imageUrl: 'https://cdn.example.com/kb.jpg',
    });

    assert.equal(typeof priced.id, 'string');
    assert.equal(priced.name, 'Mechanical Keyboard');
    assert.equal(priced.description, 'Tactile switches, 75% layout');
    assert.equal(priced.link, 'https://example.com/kb?ref=1');
    assert.deepEqual(priced.price, { amount: 12000.5, currency: 'RUB' });
    assert.deepEqual(priced.tags, ['desk', 'tech', 'книги']);
    assert.deepEqual(priced.image, {
      kind: 'url',
      url: 'https://cdn.example.com/kb.jpg',
      width: null,
      height: null,
      bgColor: null,
      contentBox: null,
    });
    assert.equal(priced.archivedAt, null);
    assert.equal(priced.createdAt, '2026-12-20T12:00:00.000Z');
    assert.equal(priced.updatedAt, '2026-12-20T12:00:00.000Z');
    assertNoSpoilerFields(priced);

    // Verify integer minor-unit persistence in SQLite.
    const row = db
      .prepare('SELECT price_minor, price_currency, image_kind, image_value FROM items WHERE id = ?')
      .get(priced.id) as {
      price_minor: number;
      price_currency: string;
      image_kind: string;
      image_value: string;
    };
    assert.equal(row.price_minor, 1200050);
    assert.equal(row.price_currency, 'RUB');
    assert.equal(row.image_kind, 'url');
    assert.equal(row.image_value, 'https://cdn.example.com/kb.jpg');

    const minimal = await createItem({ name: 'Handwritten Letter' });
    assert.equal(minimal.description, '');
    assert.equal(minimal.link, null);
    assert.equal(minimal.price, null);
    assert.deepEqual(minimal.tags, []);
    assert.equal(minimal.image, null);
    assertNoSpoilerFields(minimal);

    // Partial PATCH updates specified fields, rounds price to minor units, and clears nullable fields via null.
    clock.advanceMs(5_000);
    const patchedRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${priced.id}`,
      headers: authBearerHeaders(),
      payload: {
        description: '',
        link: null,
        price: { amount: 19.99, currency: 'USD' },
        tags: ['ПОДАРКИ', 'gifts_2027'],
        imageUrl: null,
      },
    });
    assert.equal(patchedRes.statusCode, 200);
    const patched = patchedRes.json().item as Record<string, unknown>;
    assert.equal(patched.name, 'Mechanical Keyboard');
    assert.equal(patched.description, '');
    assert.equal(patched.link, null);
    assert.deepEqual(patched.price, { amount: 19.99, currency: 'USD' });
    assert.deepEqual(patched.tags, ['gifts_2027', 'подарки']);
    assert.equal(patched.image, null);
    assert.equal(patched.createdAt, '2026-12-20T12:00:00.000Z');
    assert.equal(patched.updatedAt, '2026-12-20T12:00:05.000Z');

    // Clear price to null.
    const clearPrice = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${priced.id}`,
      headers: authBearerHeaders(),
      payload: { price: null },
    });
    assert.equal(clearPrice.statusCode, 200);
    assert.equal(clearPrice.json().item.price, null);

    // GET by id and 404 for unknown id.
    const fetched = await app.inject({
      method: 'GET',
      url: `/api/admin/items/${priced.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(fetched.statusCode, 200);
    assert.deepEqual(fetched.json().item, clearPrice.json().item);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/admin/items/00000000-0000-4000-8000-000000000000',
      headers: authBearerHeaders(),
    });
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.json().error.code, 'NOT_FOUND');

    // PATCH and DELETE unknown id return 404.
    const missingPatch = await app.inject({
      method: 'PATCH',
      url: '/api/admin/items/00000000-0000-4000-8000-000000000000',
      headers: authBearerHeaders(),
      payload: { name: 'Nope' },
    });
    assert.equal(missingPatch.statusCode, 404);

    const missingDelete = await app.inject({
      method: 'DELETE',
      url: '/api/admin/items/00000000-0000-4000-8000-000000000000',
      headers: authBearerHeaders(),
    });
    assert.equal(missingDelete.statusCode, 404);
  });

  it('validates URLs, name, prices, tags, and boolean query params strictly', async () => {
    const invalidPayloads: Array<Record<string, unknown>> = [
      { name: '   ' },
      { name: 'a'.repeat(201) },
      { name: 'Bad link', link: 'javascript:alert(1)' },
      { name: 'Data link', link: 'data:text/html,<script>alert(1)</script>' },
      { name: 'Ftp link', link: 'ftp://example.com/file' },
      { name: 'Empty link', link: '' },
      { name: 'Bad image', imageUrl: 'javascript:void(0)' },
      { name: 'Data image', imageUrl: 'data:image/png;base64,AAAA' },
      { name: 'Bad currency', price: { amount: 10, currency: 'rub' } },
      { name: 'Short currency', price: { amount: 10, currency: 'US' } },
      { name: 'Negative price', price: { amount: -1, currency: 'USD' } },
      { name: 'Huge price', price: { amount: 1e20, currency: 'USD' } },
      { name: 'Blank tag', tags: ['   '] },
      { name: 'Space tag', tags: ['two words'] },
      { name: 'Punctuation tag', tags: ['tag!'] },
      {
        name: 'Too many tags',
        tags: Array.from({ length: 21 }, (_, idx) => `tag${idx}`),
      },
    ];

    for (const payload of invalidPayloads) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/admin/items',
        headers: authBearerHeaders(),
        payload,
      });
      assert.equal(res.statusCode, 400, `Expected 400 for ${JSON.stringify(payload)}: ${res.body}`);
      assert.equal(res.json().error.code, 'VALIDATION_ERROR');
    }

    // Invalid boolean query values rejected.
    const badListQuery = await app.inject({
      method: 'GET',
      url: '/api/admin/items?includeArchived=maybe',
      headers: authBearerHeaders(),
    });
    assert.equal(badListQuery.statusCode, 400);
    assert.equal(badListQuery.json().error.code, 'VALIDATION_ERROR');

    const badDeleteQuery = await app.inject({
      method: 'DELETE',
      url: '/api/admin/items/any-id?force=maybe',
      headers: authBearerHeaders(),
    });
    assert.equal(badDeleteQuery.statusCode, 400);
    assert.equal(badDeleteQuery.json().error.code, 'VALIDATION_ERROR');

    // Direct service check: lowercase currency rejected outside HTTP schema validation.
    const itemsService = new ItemsService({
      repository: new ItemsRepository(db, {
        isItemReserved: () => false,
        countReservedItems: () => 0,
        groupExists: () => false,
        clearGroupCoverItemIfMatches: () => false,
      }),
      clock: clock.now,
      uploadsDir,
      logger: { warn: () => {} },
    });
    assert.throws(() => {
      itemsService.createItem({
        name: 'Valid',
        price: { amount: 10, currency: 'eur' },
      });
    });
  });

  it('orders items deterministically (created_at DESC, id ASC) and filters by Unicode/Cyrillic tag, search, and includeArchived', async () => {
    // Two items with identical created_at test secondary id ASC tie-breaking.
    const sameTimeA = await createItem({
      name: 'Тёплый шарф',
      description: 'Кашемир из Шотландии',
      tags: ['Одежда', 'Зима'],
    });
    const sameTimeB = await createItem({
      name: 'Книга по архитектуре',
      description: 'Подарочное издание',
      tags: ['Книги', 'Подарки'],
    });
    const sortedSameTimeIds = [String(sameTimeA.id), String(sameTimeB.id)].sort();

    clock.advanceMs(10_000);
    const newer = await createItem({
      name: 'Board Game',
      description: 'Strategy game for cosy evenings',
      tags: ['games', 'подарки'],
    });

    clock.advanceMs(10_000);
    const archived = await createItem({
      name: 'Старый плеер',
      description: 'Архивная позиция',
      tags: ['книги'],
    });

    const archiveRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${archived.id}/archive`,
      headers: authBearerHeaders(),
    });
    assert.equal(archiveRes.statusCode, 200);
    const firstArchivedAt = archiveRes.json().item.archivedAt as string;
    assert.equal(firstArchivedAt, '2026-12-20T12:00:20.000Z');

    // Archive is idempotent and keeps original archivedAt/updatedAt.
    clock.advanceMs(5_000);
    const archiveAgain = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${archived.id}/archive`,
      headers: authBearerHeaders(),
    });
    assert.equal(archiveAgain.statusCode, 200);
    assert.equal(archiveAgain.json().item.archivedAt, firstArchivedAt);
    assert.equal(archiveAgain.json().item.updatedAt, '2026-12-20T12:00:20.000Z');

    // Default excludes archived and orders created_at DESC, id ASC.
    const defaultList = await app.inject({
      method: 'GET',
      url: '/api/admin/items',
      headers: authBearerHeaders(),
    });
    assert.equal(defaultList.statusCode, 200);
    assert.deepEqual(
      defaultList.json().items.map((it: { id: string }) => it.id),
      [String(newer.id), ...sortedSameTimeIds],
    );

    // includeArchived=true includes archived item first (newest).
    const withArchived = await app.inject({
      method: 'GET',
      url: '/api/admin/items?includeArchived=true',
      headers: authBearerHeaders(),
    });
    assert.equal(withArchived.statusCode, 200);
    assert.deepEqual(
      withArchived.json().items.map((it: { id: string }) => it.id),
      [String(archived.id), String(newer.id), ...sortedSameTimeIds],
    );

    // Unicode tag filtering normalizes uppercase Cyrillic query parameter.
    const cyrillicTag = await app.inject({
      method: 'GET',
      url: `/api/admin/items?tag=${encodeURIComponent('  ПОДАРКИ  ')}`,
      headers: authBearerHeaders(),
    });
    assert.equal(cyrillicTag.statusCode, 200);
    assert.deepEqual(
      cyrillicTag.json().items.map((it: { id: string }) => it.id),
      [String(newer.id), String(sameTimeB.id)],
    );

    // Unicode case-insensitive search across name and description.
    const cyrillicNameSearch = await app.inject({
      method: 'GET',
      url: `/api/admin/items?search=${encodeURIComponent('тёплый')}`,
      headers: authBearerHeaders(),
    });
    assert.equal(cyrillicNameSearch.statusCode, 200);
    assert.deepEqual(
      cyrillicNameSearch.json().items.map((it: { id: string }) => it.id),
      [String(sameTimeA.id)],
    );

    const cyrillicDescSearch = await app.inject({
      method: 'GET',
      url: `/api/admin/items?search=${encodeURIComponent('ПОДАРОЧНОЕ')}`,
      headers: authBearerHeaders(),
    });
    assert.equal(cyrillicDescSearch.statusCode, 200);
    assert.deepEqual(
      cyrillicDescSearch.json().items.map((it: { id: string }) => it.id),
      [String(sameTimeB.id)],
    );

    // Restore is idempotent and returns item to default listing.
    const restoreRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${archived.id}/restore`,
      headers: authBearerHeaders(),
    });
    assert.equal(restoreRes.statusCode, 200);
    assert.equal(restoreRes.json().item.archivedAt, null);
    assert.equal(restoreRes.json().item.updatedAt, '2026-12-20T12:00:25.000Z');

    clock.advanceMs(5_000);
    const restoreAgain = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${archived.id}/restore`,
      headers: authBearerHeaders(),
    });
    assert.equal(restoreAgain.statusCode, 200);
    assert.equal(restoreAgain.json().item.archivedAt, null);
    assert.equal(restoreAgain.json().item.updatedAt, '2026-12-20T12:00:25.000Z');

    const afterRestore = await app.inject({
      method: 'GET',
      url: '/api/admin/items?includeArchived=false',
      headers: authBearerHeaders(),
    });
    assert.equal(afterRestore.json().items.length, 4);
  });

  it('validates image magic bytes, rejects spoofed/SVG/oversized uploads, cleans up orphans, and serves safe public images', async () => {
    const item = await createItem({ name: 'Camera Lens' });
    const id = String(item.id);

    const formats = [
      { label: 'jpeg', bytes: JPEG_BYTES, ext: 'jpg', contentType: 'image/jpeg' },
      { label: 'png', bytes: PNG_BYTES, ext: 'png', contentType: 'image/png' },
      { label: 'webp', bytes: WEBP_BYTES, ext: 'webp', contentType: 'image/webp' },
      { label: 'gif89', bytes: GIF89_BYTES, ext: 'gif', contentType: 'image/gif' },
      { label: 'gif87', bytes: GIF87_BYTES, ext: 'gif', contentType: 'image/gif' },
    ];

    let lastFilename = '';
    for (const fmt of formats) {
      // Deliberately supply spoofed filename and Content-Type to verify magic-byte authority.
      const mp = buildMultipartPayload({
        filename: 'evil.svg',
        contentType: 'image/svg+xml',
        content: fmt.bytes,
        extraFields: [{ name: 'ignoredNote', value: 'ok' }],
      });
      const upload = await app.inject({
        method: 'POST',
        url: `/api/admin/items/${id}/image`,
        headers: {
          ...authBearerHeaders(),
          'content-type': mp.contentType,
        },
        payload: mp.payload,
      });
      assert.equal(upload.statusCode, 200, `${fmt.label}: ${upload.body}`);
      const image = upload.json().item.image as { kind: string; url: string };
      assert.equal(image.kind, 'upload');
      assert.match(image.url, new RegExp(`^/uploads/[0-9a-f-]+\\.${fmt.ext}$`));
      const filename = image.url.slice('/uploads/'.length);
      assert.match(filename, UPLOAD_FILENAME_PATTERN);

      // Previous uploaded image must have been deleted on replacement.
      if (lastFilename !== '') {
        assert.equal(existsSync(path.join(uploadsDir, lastFilename)), false);
      }
      assert.equal(existsSync(path.join(uploadsDir, filename)), true);
      assert.deepEqual(readdirSync(uploadsDir), [filename]);
      lastFilename = filename;

      // Public GET serves correct Content-Type and anti-sniff/immutable cache headers.
      const served = await app.inject({
        method: 'GET',
        url: image.url,
      });
      assert.equal(served.statusCode, 200);
      assert.equal(served.headers['content-type'], fmt.contentType);
      assert.equal(served.headers['x-content-type-options'], 'nosniff');
      assert.equal(served.headers['cache-control'], 'public, max-age=31536000, immutable');
      assert.deepEqual(served.rawPayload, fmt.bytes);
    }

    // Reject spoofed MIME/extensions carrying SVG, HTML, or empty payload with 415 while preserving existing image.
    for (const bad of [
      { filename: 'fake.png', contentType: 'image/png', content: SVG_BYTES },
      { filename: 'fake.jpg', contentType: 'image/jpeg', content: HTML_BYTES },
      { filename: 'empty.png', contentType: 'image/png', content: Buffer.alloc(0) },
      { filename: 'tiny.gif', contentType: 'image/gif', content: Buffer.from('GIF') },
    ]) {
      const mp = buildMultipartPayload(bad);
      const res = await app.inject({
        method: 'POST',
        url: `/api/admin/items/${id}/image`,
        headers: {
          ...authBearerHeaders(),
          'content-type': mp.contentType,
        },
        payload: mp.payload,
      });
      assert.equal(res.statusCode, 415, `Expected 415 for ${bad.filename}`);
      assert.equal(res.json().error.code, 'UNSUPPORTED_MEDIA_TYPE');
    }
    assert.equal(existsSync(path.join(uploadsDir, lastFilename)), true);

    // Reject non-multipart upload request with 415.
    const nonMultipart = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: authBearerHeaders(),
      payload: { image: 'not-multipart' },
    });
    assert.equal(nonMultipart.statusCode, 415);
    assert.equal(nonMultipart.json().error.code, 'UNSUPPORTED_MEDIA_TYPE');

    // Reject wrong field name and missing file field with 400.
    const wrongField = buildMultipartPayload({
      fieldName: 'avatar',
      filename: 'ok.png',
      contentType: 'image/png',
      content: PNG_BYTES,
    });
    const wrongFieldRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...authBearerHeaders(), 'content-type': wrongField.contentType },
      payload: wrongField.payload,
    });
    assert.equal(wrongFieldRes.statusCode, 400);
    assert.equal(wrongFieldRes.json().error.code, 'VALIDATION_ERROR');

    // Missing item fails fast with 404.
    const validPng = buildMultipartPayload({
      filename: 'ok.png',
      contentType: 'image/png',
      content: PNG_BYTES,
    });
    const missingItemUpload = await app.inject({
      method: 'POST',
      url: '/api/admin/items/00000000-0000-4000-8000-000000000000/image',
      headers: { ...authBearerHeaders(), 'content-type': validPng.contentType },
      payload: validPng.payload,
    });
    assert.equal(missingItemUpload.statusCode, 404);

    // Oversized (> 5 MiB) payload rejected with 413 PAYLOAD_TOO_LARGE via @fastify/multipart.
    const oversized = Buffer.alloc(MAX_IMAGE_BYTES + 1);
    PNG_BYTES.copy(oversized);
    const oversizedMp = buildMultipartPayload({
      filename: 'big.png',
      contentType: 'image/png',
      content: oversized,
    });
    const tooLargeRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...authBearerHeaders(), 'content-type': oversizedMp.contentType },
      payload: oversizedMp.payload,
    });
    assert.equal(tooLargeRes.statusCode, 413);
    assert.equal(tooLargeRes.json().error.code, 'PAYLOAD_TOO_LARGE');

    // Exactly 5 MiB succeeds.
    const exactMax = Buffer.alloc(MAX_IMAGE_BYTES);
    PNG_BYTES.copy(exactMax);
    const exactMaxMp = buildMultipartPayload({
      filename: 'exact.png',
      contentType: 'image/png',
      content: exactMax,
    });
    const exactMaxRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...authBearerHeaders(), 'content-type': exactMaxMp.contentType },
      payload: exactMaxMp.payload,
    });
    assert.equal(exactMaxRes.statusCode, 200);
    const exactFilename = (exactMaxRes.json().item.image.url as string).slice('/uploads/'.length);
    assert.equal(existsSync(path.join(uploadsDir, lastFilename)), false);
    assert.equal(existsSync(path.join(uploadsDir, exactFilename)), true);

    // Switching from upload to external URL cleans up the orphaned local file.
    const switchToUrl = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${id}`,
      headers: authBearerHeaders(),
      payload: { imageUrl: 'https://cdn.example.com/lens.webp' },
    });
    assert.equal(switchToUrl.statusCode, 200);
    assert.deepEqual(switchToUrl.json().item.image, {
      kind: 'url',
      url: 'https://cdn.example.com/lens.webp',
      width: null,
      height: null,
      bgColor: null,
      contentBox: null,
    });
    assert.equal(existsSync(path.join(uploadsDir, exactFilename)), false);

    // Re-upload then DELETE /image removes file and resets image to null (even if file already vanished).
    const reupload = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...authBearerHeaders(), 'content-type': validPng.contentType },
      payload: validPng.payload,
    });
    assert.equal(reupload.statusCode, 200);
    const reuploadFilename = (reupload.json().item.image.url as string).slice('/uploads/'.length);
    assert.equal(existsSync(path.join(uploadsDir, reuploadFilename)), true);

    const deleteImage = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${id}/image`,
      headers: authBearerHeaders(),
    });
    assert.equal(deleteImage.statusCode, 200);
    assert.equal(deleteImage.json().item.image, null);
    assert.equal(existsSync(path.join(uploadsDir, reuploadFilename)), false);

    // Deleting image when already null is idempotent.
    const deleteAgain = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${id}/image`,
      headers: authBearerHeaders(),
    });
    assert.equal(deleteAgain.statusCode, 200);
    assert.equal(deleteAgain.json().item.image, null);

    // Clearing via PATCH imageUrl: null cleans up an already-removed file without crashing.
    const reupload2 = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...authBearerHeaders(), 'content-type': validPng.contentType },
      payload: validPng.payload,
    });
    const reupload2Filename = (reupload2.json().item.image.url as string).slice('/uploads/'.length);
    rmSync(path.join(uploadsDir, reupload2Filename));
    const clearMissing = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${id}`,
      headers: authBearerHeaders(),
      payload: { imageUrl: null },
    });
    assert.equal(clearMissing.statusCode, 200);
    assert.equal(clearMissing.json().item.image, null);

    // GET /uploads/:filename rejects path traversal, bad extensions, uppercase, missing files, and symlinks with 404.
    const secretFile = path.join(tempDir, 'secret.txt');
    writeFileSync(secretFile, 'do-not-leak');
    const symlinkName = '11111111-1111-4111-8111-111111111111.png';
    symlinkSync(secretFile, path.join(uploadsDir, symlinkName));

    const badPaths = [
      '/uploads/../../etc/passwd',
      '/uploads/..%2Fsecret.txt',
      '/uploads/..%2F..%2Fetc%2Fpasswd',
      '/uploads/evil.svg',
      '/uploads/ABCDEF.png',
      '/uploads/not_hex.jpg',
      '/uploads/.tmp-1234.png',
      '/uploads/550e8400-e29b-41d4-a716-446655440000.png',
      `/uploads/${symlinkName}`,
    ];
    for (const url of badPaths) {
      const res = await app.inject({ method: 'GET', url });
      assert.equal(res.statusCode, 404, `Expected 404 for ${url}`);
      assert.equal(res.json().error.code, 'NOT_FOUND');
    }
  });

  it('guards deleting reserved items with 409 ITEM_RESERVED, overrides with ?force=true, and never leaks reservation state', async () => {
    const item = await createItem({ name: 'Secret Gift' });
    const id = String(item.id);

    const mp = buildMultipartPayload({
      filename: 'gift.png',
      contentType: 'image/png',
      content: PNG_BYTES,
    });
    const uploaded = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...authBearerHeaders(), 'content-type': mp.contentType },
      payload: mp.payload,
    });
    assert.equal(uploaded.statusCode, 200);
    const filename = (uploaded.json().item.image.url as string).slice('/uploads/'.length);

    seedReservation(db, id);

    // Owner reads and archive never expose reservation status or visitor data.
    const getRes = await app.inject({
      method: 'GET',
      url: `/api/admin/items/${id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(getRes.statusCode, 200);
    assertNoSpoilerFields(getRes.json().item);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/admin/items',
      headers: authBearerHeaders(),
    });
    assert.equal(listRes.statusCode, 200);
    assertNoSpoilerFields(listRes.json().items[0]);

    const archiveRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/archive`,
      headers: authBearerHeaders(),
    });
    assert.equal(archiveRes.statusCode, 200);
    assertNoSpoilerFields(archiveRes.json().item);
    // Archiving must keep the reservation row intact (ADR 0004).
    const reservationCountBefore = db
      .prepare('SELECT COUNT(*) AS count FROM reservations WHERE item_id = ?')
      .get(id) as { count: number };
    assert.equal(reservationCountBefore.count, 1);

    // Default DELETE and ?force=false fail with 409 ITEM_RESERVED and keep item + image.
    for (const url of [`/api/admin/items/${id}`, `/api/admin/items/${id}?force=false`]) {
      const blocked = await app.inject({
        method: 'DELETE',
        url,
        headers: authBearerHeaders(),
      });
      assert.equal(blocked.statusCode, 409);
      assert.equal(blocked.json().error.code, 'ITEM_RESERVED');
      assert.equal(existsSync(path.join(uploadsDir, filename)), true);
    }

    // ?force=true deletes item, cascades reservation row, and removes local uploaded image.
    const forced = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${id}?force=true`,
      headers: authBearerHeaders(),
    });
    assert.equal(forced.statusCode, 200);
    assert.deepEqual(forced.json(), { deleted: true, id });
    assert.equal(existsSync(path.join(uploadsDir, filename)), false);

    const reservationCountAfter = db
      .prepare('SELECT COUNT(*) AS count FROM reservations WHERE item_id = ?')
      .get(id) as { count: number };
    assert.equal(reservationCountAfter.count, 0);

    // Deleting an unreserved item works without force.
    const unreserved = await createItem({ name: 'Delete Me' });
    const unreservedDel = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${unreserved.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(unreservedDel.statusCode, 200);
    assert.deepEqual(unreservedDel.json(), { deleted: true, id: unreserved.id });
  });

  it('evaluates isItemReserved predicate inside BEGIN IMMEDIATE during ItemsRepository.deleteById', async () => {
    const item = await createItem({ name: 'Atomicity Check' });
    const id = String(item.id);

    const calls: Array<{ itemId: string; inTransaction: boolean }> = [];
    let reserved = true;
    const repo = new ItemsRepository(db, {
      isItemReserved: (itemId) => {
        calls.push({ itemId, inTransaction: db.inTransaction });
        return reserved;
      },
      countReservedItems: () => 0,
      groupExists: () => false,
      clearGroupCoverItemIfMatches: () => false,
    });

    assert.throws(() => repo.deleteById(id, { force: false }), ItemReservedError);
    assert.deepEqual(calls, [{ itemId: id, inTransaction: true }]);
    assert.ok(repo.findById(id) !== null);

    // force: true bypasses the predicate and deletes the item.
    calls.length = 0;
    const deleted = repo.deleteById(id, { force: true });
    assert.equal(deleted.id, id);
    assert.deepEqual(calls, []);
    assert.equal(repo.findById(id), null);

    // When predicate returns false, non-forced delete succeeds inside transaction.
    const second = await createItem({ name: 'Unreserved Check' });
    reserved = false;
    repo.deleteById(String(second.id), { force: false });
    assert.deepEqual(calls, [{ itemId: String(second.id), inTransaction: true }]);
    assert.equal(repo.findById(String(second.id)), null);
  });

  it('logs and swallows post-commit non-ENOENT image unlink failures instead of returning 500', async () => {
    const warnings: Array<{ obj: Record<string, unknown>; msg: string }> = [];
    const unlinkWarnings = () =>
      warnings.filter((entry) => entry.msg === 'Failed to delete orphaned uploaded image');
    const itemsService = new ItemsService({
      repository: new ItemsRepository(db, {
        isItemReserved: () => false,
        countReservedItems: () => 0,
        groupExists: () => false,
        clearGroupCoverItemIfMatches: () => false,
      }),
      clock: clock.now,
      uploadsDir,
      logger: {
        warn(obj, msg) {
          warnings.push({ obj, msg });
        },
      },
    });

    const replaceUploadWithDirectory = (filename: string) => {
      const targetPath = path.join(uploadsDir, filename);
      rmSync(targetPath);
      mkdirSync(targetPath);
    };

    // Direct service checks across post-commit cleanup paths (EISDIR fails unlink even as root).
    const itemA = itemsService.createItem({ name: 'Update Cleanup' });
    const uploadedA = await itemsService.uploadItemImage(itemA.id, PNG_BYTES);
    const filenameA = uploadedA.image!.url.slice('/uploads/'.length);
    replaceUploadWithDirectory(filenameA);

    const cleared = await itemsService.updateItem(itemA.id, { imageUrl: null });
    assert.equal(cleared.image, null);
    assert.equal(unlinkWarnings().length, 1);
    assert.equal(unlinkWarnings()[0]?.obj['filename'], filenameA);
    assert.equal((unlinkWarnings()[0]?.obj['err'] as { code?: string }).code, 'EISDIR');

    const uploadedA2 = await itemsService.uploadItemImage(itemA.id, PNG_BYTES);
    const filenameA2 = uploadedA2.image!.url.slice('/uploads/'.length);
    replaceUploadWithDirectory(filenameA2);

    const replaced = await itemsService.uploadItemImage(itemA.id, JPEG_BYTES);
    assert.notEqual(replaced.image!.url, uploadedA2.image!.url);
    assert.equal(unlinkWarnings().length, 2);
    assert.equal(unlinkWarnings()[1]?.obj['filename'], filenameA2);
    assert.equal((unlinkWarnings()[1]?.obj['err'] as { code?: string }).code, 'EISDIR');

    const filenameA3 = replaced.image!.url.slice('/uploads/'.length);
    replaceUploadWithDirectory(filenameA3);
    const deletedImage = await itemsService.deleteItemImage(itemA.id);
    assert.equal(deletedImage.image, null);
    assert.equal(unlinkWarnings().length, 3);
    assert.equal(unlinkWarnings()[2]?.obj['filename'], filenameA3);
    assert.equal((unlinkWarnings()[2]?.obj['err'] as { code?: string }).code, 'EISDIR');

    const uploadedA4 = await itemsService.uploadItemImage(itemA.id, PNG_BYTES);
    const filenameA4 = uploadedA4.image!.url.slice('/uploads/'.length);
    replaceUploadWithDirectory(filenameA4);
    const deletedService = await itemsService.deleteItem(itemA.id, false);
    assert.deepEqual(deletedService, { deleted: true, id: itemA.id });
    assert.equal(itemsService.listItems({ includeArchived: true }).length, 0);
    assert.equal(unlinkWarnings().length, 4);
    assert.equal(unlinkWarnings()[3]?.obj['filename'], filenameA4);
    assert.equal((unlinkWarnings()[3]?.obj['err'] as { code?: string }).code, 'EISDIR');

    // HTTP DELETE must return 200 rather than 500 when post-commit unlink fails.
    const itemB = await createItem({ name: 'HTTP Delete Cleanup' });
    const idB = String(itemB.id);
    const mp = buildMultipartPayload({
      filename: 'http.png',
      contentType: 'image/png',
      content: PNG_BYTES,
    });
    const uploadedB = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${idB}/image`,
      headers: { ...authBearerHeaders(), 'content-type': mp.contentType },
      payload: mp.payload,
    });
    assert.equal(uploadedB.statusCode, 200);
    const filenameB = (uploadedB.json().item.image.url as string).slice('/uploads/'.length);
    replaceUploadWithDirectory(filenameB);

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${idB}`,
      headers: authBearerHeaders(),
    });
    assert.equal(deleteRes.statusCode, 200);
    assert.deepEqual(deleteRes.json(), { deleted: true, id: idB });

    const remaining = db.prepare('SELECT id FROM items WHERE id = ?').get(idB);
    assert.equal(remaining, undefined);
  });

  it('parses pixel dimensions for PNG, GIF, WebP (VP8/VP8L/VP8X), and JPEG (SOF + EXIF Orientation)', () => {
    const makePng = (width: number, height: number): Buffer => {
      const buf = Buffer.alloc(24);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
      buf.writeUInt32BE(13, 8);
      buf.write('IHDR', 12, 'ascii');
      buf.writeUInt32BE(width, 16);
      buf.writeUInt32BE(height, 20);
      return buf;
    };

    const makeGif = (version: '87a' | '89a', width: number, height: number): Buffer => {
      const buf = Buffer.alloc(14);
      buf.write(`GIF${version}`, 0, 'ascii');
      buf.writeUInt16LE(width, 6);
      buf.writeUInt16LE(height, 8);
      return buf;
    };

    const makeWebpVp8 = (width: number, height: number): Buffer => {
      const buf = Buffer.alloc(30);
      buf.write('RIFF', 0, 'ascii');
      buf.writeUInt32LE(22, 4);
      buf.write('WEBP', 8, 'ascii');
      buf.write('VP8 ', 12, 'ascii');
      buf.writeUInt32LE(10, 16);
      buf[20] = 0x00; // keyframe
      buf[23] = 0x9d;
      buf[24] = 0x01;
      buf[25] = 0x2a;
      buf.writeUInt16LE(width, 26);
      buf.writeUInt16LE(height, 28);
      return buf;
    };

    const makeWebpVp8l = (width: number, height: number): Buffer => {
      const buf = Buffer.alloc(25);
      buf.write('RIFF', 0, 'ascii');
      buf.writeUInt32LE(17, 4);
      buf.write('WEBP', 8, 'ascii');
      buf.write('VP8L', 12, 'ascii');
      buf.writeUInt32LE(5, 16);
      buf[20] = 0x2f;
      const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
      buf.writeUInt32LE(bits >>> 0, 21);
      return buf;
    };

    const makeWebpVp8x = (width: number, height: number): Buffer => {
      const buf = Buffer.alloc(30);
      buf.write('RIFF', 0, 'ascii');
      buf.writeUInt32LE(22, 4);
      buf.write('WEBP', 8, 'ascii');
      buf.write('VP8X', 12, 'ascii');
      buf.writeUInt32LE(10, 16);
      const wMinus1 = width - 1;
      const hMinus1 = height - 1;
      buf[24] = wMinus1 & 0xff;
      buf[25] = (wMinus1 >> 8) & 0xff;
      buf[26] = (wMinus1 >> 16) & 0xff;
      buf[27] = hMinus1 & 0xff;
      buf[28] = (hMinus1 >> 8) & 0xff;
      buf[29] = (hMinus1 >> 16) & 0xff;
      return buf;
    };

    const makeExifApp1 = (orientation: number, littleEndian: boolean): Buffer => {
      const payload = Buffer.alloc(6 + 8 + 2 + 12 + 4);
      payload.write('Exif\0\0', 0, 'ascii');
      const tiff = 6;
      payload.write(littleEndian ? 'II' : 'MM', tiff, 'ascii');
      const writeU16 = (off: number, val: number) =>
        littleEndian ? payload.writeUInt16LE(val, off) : payload.writeUInt16BE(val, off);
      const writeU32 = (off: number, val: number) =>
        littleEndian ? payload.writeUInt32LE(val, off) : payload.writeUInt32BE(val, off);
      writeU16(tiff + 2, 42);
      writeU32(tiff + 4, 8);
      const ifd = tiff + 8;
      writeU16(ifd, 1);
      writeU16(ifd + 2, 0x0112); // Orientation tag
      writeU16(ifd + 4, 3); // SHORT
      writeU32(ifd + 6, 1);
      writeU16(ifd + 10, orientation);
      const seg = Buffer.alloc(4 + payload.length);
      seg[0] = 0xff;
      seg[1] = 0xe1;
      seg.writeUInt16BE(payload.length + 2, 2);
      payload.copy(seg, 4);
      return seg;
    };

    const makeJpeg = (
      width: number,
      height: number,
      options: { sofMarker?: number; exif?: Buffer } = {},
    ): Buffer => {
      const soi = Buffer.from([0xff, 0xd8]);
      const sof = Buffer.alloc(11);
      sof[0] = 0xff;
      sof[1] = options.sofMarker ?? 0xc0;
      sof.writeUInt16BE(9, 2);
      sof[4] = 8;
      sof.writeUInt16BE(height, 5);
      sof.writeUInt16BE(width, 7);
      sof[9] = 3;
      const eoi = Buffer.from([0xff, 0xd9]);
      return options.exif ? Buffer.concat([soi, options.exif, sof, eoi]) : Buffer.concat([soi, sof, eoi]);
    };

    assert.deepEqual(parseImageDimensions(makePng(1200, 800)), { width: 1200, height: 800 });
    assert.deepEqual(parseImageDimensions(makeGif('87a', 640, 480)), { width: 640, height: 480 });
    assert.deepEqual(parseImageDimensions(makeGif('89a', 320, 500)), { width: 320, height: 500 });
    assert.deepEqual(parseImageDimensions(makeWebpVp8(1600, 900)), { width: 1600, height: 900 });
    assert.deepEqual(parseImageDimensions(makeWebpVp8l(1024, 1536)), { width: 1024, height: 1536 });
    assert.deepEqual(parseImageDimensions(makeWebpVp8x(2400, 1200)), { width: 2400, height: 1200 });
    assert.deepEqual(parseImageDimensions(makeJpeg(1400, 933)), { width: 1400, height: 933 });
    assert.deepEqual(parseImageDimensions(makeJpeg(900, 1200, { sofMarker: 0xc2 })), {
      width: 900,
      height: 1200,
    });
    // EXIF Orientation 1 keeps raw dimensions; 6 and 8 swap width and height.
    assert.deepEqual(
      parseImageDimensions(makeJpeg(1600, 1000, { exif: makeExifApp1(1, true) })),
      { width: 1600, height: 1000 },
    );
    assert.deepEqual(
      parseImageDimensions(makeJpeg(1600, 1000, { exif: makeExifApp1(6, true) })),
      { width: 1000, height: 1600 },
    );
    assert.deepEqual(
      parseImageDimensions(makeJpeg(1600, 1000, { exif: makeExifApp1(8, false) })),
      { width: 1000, height: 1600 },
    );

    // Truncated / non-image buffers safely return null.
    assert.equal(parseImageDimensions(PNG_BYTES), null);
    assert.equal(parseImageDimensions(JPEG_BYTES), null);
    assert.equal(parseImageDimensions(WEBP_BYTES), null);
    assert.equal(parseImageDimensions(SVG_BYTES), null);
  });

  it('persists image dimensions on upload, clears them on URL switch or deletion, and backfills legacy uploads idempotently', async () => {
    const makePng = (width: number, height: number): Buffer => {
      const buf = Buffer.alloc(24);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
      buf.writeUInt32BE(13, 8);
      buf.write('IHDR', 12, 'ascii');
      buf.writeUInt32BE(width, 16);
      buf.writeUInt32BE(height, 20);
      return buf;
    };

    const item = await createItem({ name: 'Wide Desk Mat' });
    const id = String(item.id);

    // Upload a 1800x900 PNG -> width & height persisted and returned across admin & public view DTOs.
    const wideMp = buildMultipartPayload({
      filename: 'wide.png',
      contentType: 'image/png',
      content: makePng(1800, 900),
    });
    const uploaded = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...authBearerHeaders(), 'content-type': wideMp.contentType },
      payload: wideMp.payload,
    });
    assert.equal(uploaded.statusCode, 200);
    const uploadedImage = uploaded.json().item.image as {
      kind: string;
      url: string;
      width: number | null;
      height: number | null;
    };
    assert.equal(uploadedImage.kind, 'upload');
    assert.equal(uploadedImage.width, 1800);
    assert.equal(uploadedImage.height, 900);

    // Verify public view returns the persisted width and height.
    const viewRes = await app.inject({
      method: 'POST',
      url: '/api/admin/views',
      headers: authBearerHeaders(),
      payload: { name: 'All', selectionMode: 'dynamic' },
    });
    assert.equal(viewRes.statusCode, 201);
    const slug = String(viewRes.json().view.slug);
    const publicRes = await app.inject({ method: 'GET', url: `/api/public/views/${slug}` });
    assert.equal(publicRes.statusCode, 200);
    assert.deepEqual(publicRes.json().items[0].image, uploadedImage);

    // Switching to external URL clears image_width and image_height to NULL.
    const switched = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${id}`,
      headers: authBearerHeaders(),
      payload: { imageUrl: 'https://cdn.example.com/mat.jpg' },
    });
    assert.equal(switched.statusCode, 200);
    assert.deepEqual(switched.json().item.image, {
      kind: 'url',
      url: 'https://cdn.example.com/mat.jpg',
      width: null,
      height: null,
      bgColor: null,
      contentBox: null,
    });
    const afterUrlRow = db
      .prepare(
        `SELECT image_width, image_height, image_bg_color, image_content_left, image_content_top,
                image_content_right, image_content_bottom, image_analyzed_at
         FROM items WHERE id = ?`,
      )
      .get(id) as {
      image_width: number | null;
      image_height: number | null;
      image_bg_color: string | null;
      image_content_left: number | null;
      image_content_top: number | null;
      image_content_right: number | null;
      image_content_bottom: number | null;
      image_analyzed_at: string | null;
    };
    assert.equal(afterUrlRow.image_width, null);
    assert.equal(afterUrlRow.image_height, null);
    assert.equal(afterUrlRow.image_bg_color, null);
    assert.equal(afterUrlRow.image_content_left, null);
    assert.equal(afterUrlRow.image_content_top, null);
    assert.equal(afterUrlRow.image_content_right, null);
    assert.equal(afterUrlRow.image_content_bottom, null);
    assert.equal(afterUrlRow.image_analyzed_at, null);

    // Re-upload and delete image -> clears columns.
    const tallMp = buildMultipartPayload({
      filename: 'tall.png',
      contentType: 'image/png',
      content: makePng(600, 1200),
    });
    const reuploaded = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...authBearerHeaders(), 'content-type': tallMp.contentType },
      payload: tallMp.payload,
    });
    assert.equal(reuploaded.statusCode, 200);
    assert.equal(reuploaded.json().item.image.width, 600);
    assert.equal(reuploaded.json().item.image.height, 1200);

    const deletedImg = await app.inject({
      method: 'DELETE',
      url: `/api/admin/items/${id}/image`,
      headers: authBearerHeaders(),
    });
    assert.equal(deletedImg.statusCode, 200);
    assert.equal(deletedImg.json().item.image, null);
    const afterDelRow = db
      .prepare(
        `SELECT image_width, image_height, image_bg_color, image_content_left, image_content_top,
                image_content_right, image_content_bottom, image_analyzed_at
         FROM items WHERE id = ?`,
      )
      .get(id) as {
      image_width: number | null;
      image_height: number | null;
      image_bg_color: string | null;
      image_content_left: number | null;
      image_content_top: number | null;
      image_content_right: number | null;
      image_content_bottom: number | null;
      image_analyzed_at: string | null;
    };
    assert.equal(afterDelRow.image_width, null);
    assert.equal(afterDelRow.image_height, null);
    assert.equal(afterDelRow.image_bg_color, null);
    assert.equal(afterDelRow.image_content_left, null);
    assert.equal(afterDelRow.image_content_top, null);
    assert.equal(afterDelRow.image_content_right, null);
    assert.equal(afterDelRow.image_content_bottom, null);
    assert.equal(afterDelRow.image_analyzed_at, null);

    // Legacy backfill: simulate two pre-migration uploads (one readable on disk, one missing).
    const legacyOk = await createItem({ name: 'Legacy Upload OK' });
    const legacyMissing = await createItem({ name: 'Legacy Upload Missing' });
    const legacyFilename = '22222222-2222-4222-8222-222222222222.png';
    const missingFilename = '33333333-3333-4333-8333-333333333333.png';
    mkdirSync(uploadsDir, { recursive: true });
    writeFileSync(path.join(uploadsDir, legacyFilename), makePng(1440, 960));

    db.prepare(
      `UPDATE items SET image_kind = 'upload', image_value = ?, image_width = NULL, image_height = NULL WHERE id = ?`,
    ).run(legacyFilename, legacyOk.id);
    db.prepare(
      `UPDATE items SET image_kind = 'upload', image_value = ?, image_width = NULL, image_height = NULL WHERE id = ?`,
    ).run(missingFilename, legacyMissing.id);

    const warnings: Array<{ obj: Record<string, unknown>; msg: string }> = [];
    const firstBackfill = await backfillUploadImageDimensions({
      db,
      uploadsDir,
      logger: {
        warn(obj, msg) {
          warnings.push({ obj, msg });
        },
      },
    });
    assert.deepEqual(firstBackfill, { scanned: 2, updated: 1, skipped: 1 });
    assert.equal(warnings.length, 1);

    const hydrated = await app.inject({
      method: 'GET',
      url: `/api/admin/items/${legacyOk.id}`,
      headers: authBearerHeaders(),
    });
    assert.equal(hydrated.statusCode, 200);
    assert.deepEqual(hydrated.json().item.image, {
      kind: 'upload',
      url: `/uploads/${legacyFilename}`,
      width: 1440,
      height: 960,
      bgColor: null,
      contentBox: null,
    });
    assert.equal(hydrated.json().item.updatedAt, legacyOk.updatedAt);

    // Re-running backfill does not re-update the hydrated row.
    const secondBackfill = await backfillUploadImageDimensions({
      db,
      uploadsDir,
      logger: { warn: () => {} },
    });
    assert.deepEqual(secondBackfill, { scanned: 1, updated: 0, skipped: 1 });
  });
});
