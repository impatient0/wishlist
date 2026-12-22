import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { ValidationError } from '../src/lib/errors.js';
import { hashPassword } from '../src/lib/password.js';
import { sha256Hex } from '../src/lib/tokens.js';
import { analyzeItemImage, parseImageDimensions } from '../src/modules/items/images.js';
import { ItemsRepository } from '../src/modules/items/repository.js';
import type { ItemImageDto } from '../src/modules/items/schemas.js';
import { backfillUploadImageAnalysis } from '../src/modules/items/service.js';
import { buildServer } from '../src/server.js';

const FIXED_NOW = '2026-12-20T12:00:00.000Z';
const LATER_NOW = '2026-12-20T13:30:00.000Z';
const TEST_BEARER_TOKEN = 'image-analysis-test-bearer-token';
const TEST_ORIGIN = 'https://wishlist.example.com';
const TEST_HOST = 'wishlist.example.com';
const MODERN_PROTOCOL_VERSION = '2026-07-28';

type Rgb = readonly [number, number, number];
type Rgba = readonly [number, number, number, number];

function createRgbaCanvas(width: number, height: number, fill: Rgba): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    data[p] = fill[0];
    data[p + 1] = fill[1];
    data[p + 2] = fill[2];
    data[p + 3] = fill[3];
  }
  return data;
}

function fillRect(
  data: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: Rgba,
): void {
  const xEnd = Math.min(width, x + w);
  const yEnd = Math.min(height, y + h);
  for (let py = Math.max(0, y); py < yEnd; py++) {
    for (let px = Math.max(0, x); px < xEnd; px++) {
      const p = (py * width + px) * 4;
      data[p] = color[0];
      data[p + 1] = color[1];
      data[p + 2] = color[2];
      data[p + 3] = color[3];
    }
  }
}

async function encodePng(data: Uint8Array, width: number, height: number): Promise<Buffer> {
  return sharp(Buffer.from(data), { raw: { width, height, channels: 4 } }).png().toBuffer();
}

async function encodeJpeg(
  data: Uint8Array,
  width: number,
  height: number,
  options?: { quality?: number; orientation?: number },
): Promise<Buffer> {
  let pipeline = sharp(Buffer.from(data), { raw: { width, height, channels: 4 } }).removeAlpha();
  if (options?.orientation !== undefined) {
    pipeline = pipeline.withMetadata({ orientation: options.orientation });
  }
  return pipeline.jpeg({ quality: options?.quality ?? 85 }).toBuffer();
}

function makeSolidWithSubject(
  width: number,
  height: number,
  bg: Rgb,
  rect: { x: number; y: number; w: number; h: number },
  fg: Rgb,
): Uint8Array {
  const data = createRgbaCanvas(width, height, [bg[0], bg[1], bg[2], 255]);
  fillRect(data, width, height, rect.x, rect.y, rect.w, rect.h, [fg[0], fg[1], fg[2], 255]);
  return data;
}

function assertBoxClose(
  actual: { left: number; top: number; right: number; bottom: number } | null,
  expected: { left: number; top: number; right: number; bottom: number },
  tolerance: number,
): void {
  assert.ok(actual !== null, 'Expected non-null contentBox');
  assert.ok(
    Math.abs(actual.left - expected.left) <= tolerance,
    `left ${actual.left} vs expected ${expected.left}`,
  );
  assert.ok(
    Math.abs(actual.top - expected.top) <= tolerance,
    `top ${actual.top} vs expected ${expected.top}`,
  );
  assert.ok(
    Math.abs(actual.right - expected.right) <= tolerance,
    `right ${actual.right} vs expected ${expected.right}`,
  );
  assert.ok(
    Math.abs(actual.bottom - expected.bottom) <= tolerance,
    `bottom ${actual.bottom} vs expected ${expected.bottom}`,
  );
}

function buildMultipartUpload(filename: string, contentType: string, content: Buffer) {
  const boundary = '----WishlistAnalysisBoundary';
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    payload: Buffer.concat([head, content, tail]),
  };
}

describe('analyzeItemImage unit behavior (ADR 0003)', () => {
  it('detects uniform white, light-grey, and dark backgrounds with exact normalized content boxes', async () => {
    const cases: Array<{ name: string; bg: Rgb; hex: string; fg: Rgb }> = [
      { name: 'white', bg: [255, 255, 255], hex: '#FFFFFF', fg: [40, 60, 90] },
      { name: 'light-grey', bg: [239, 239, 239], hex: '#EFEFEF', fg: [30, 30, 30] },
      { name: 'dark', bg: [22, 22, 22], hex: '#161616', fg: [215, 195, 160] },
    ];

    for (const c of cases) {
      const pixels = makeSolidWithSubject(128, 128, c.bg, { x: 24, y: 16, w: 64, h: 80 }, c.fg);
      const result = await analyzeItemImage(await encodePng(pixels, 128, 128));
      assert.ok(result !== null, c.name);
      assert.equal(result.bgColor, c.hex, c.name);
      assertBoxClose(
        result.contentBox,
        { left: 24 / 128, top: 16 / 128, right: 88 / 128, bottom: 96 / 128 },
        0.01,
      );
    }
  });

  it('absorbs mild JPEG compression noise on a uniform background', async () => {
    const pixels = makeSolidWithSubject(
      256,
      256,
      [255, 255, 255],
      { x: 64, y: 48, w: 128, h: 160 },
      [180, 45, 30],
    );
    const jpeg = await encodeJpeg(pixels, 256, 256, { quality: 75 });
    const result = await analyzeItemImage(jpeg);
    assert.ok(result !== null);
    assert.equal(result.bgColor, '#FFFFFF');
    assertBoxClose(
      result.contentBox,
      { left: 64 / 256, top: 48 / 256, right: 192 / 256, bottom: 208 / 256 },
      0.03,
    );
  });

  it('frames wide-canvas/tall-subject (centered & off-center) and tall-canvas/wide-subject accurately', async () => {
    const centered = makeSolidWithSubject(
      256,
      128,
      [255, 255, 255],
      { x: 100, y: 12, w: 56, h: 104 },
      [35, 35, 35],
    );
    const centeredRes = await analyzeItemImage(await encodePng(centered, 256, 128));
    assert.equal(centeredRes?.bgColor, '#FFFFFF');
    assertBoxClose(
      centeredRes?.contentBox ?? null,
      { left: 100 / 256, top: 12 / 128, right: 156 / 256, bottom: 116 / 128 },
      0.02,
    );

    const offCenter = makeSolidWithSubject(
      256,
      128,
      [255, 255, 255],
      { x: 180, y: 12, w: 52, h: 104 },
      [35, 35, 35],
    );
    const offCenterRes = await analyzeItemImage(await encodePng(offCenter, 256, 128));
    assert.equal(offCenterRes?.bgColor, '#FFFFFF');
    assertBoxClose(
      offCenterRes?.contentBox ?? null,
      { left: 180 / 256, top: 12 / 128, right: 232 / 256, bottom: 116 / 128 },
      0.02,
    );
    const offCenterMidX = (offCenterRes!.contentBox!.left + offCenterRes!.contentBox!.right) / 2;
    assert.ok(offCenterMidX > 0.75);

    const tallWide = makeSolidWithSubject(
      128,
      256,
      [255, 255, 255],
      { x: 12, y: 96, w: 104, h: 52 },
      [40, 70, 50],
    );
    const tallWideRes = await analyzeItemImage(await encodePng(tallWide, 128, 256));
    assert.equal(tallWideRes?.bgColor, '#FFFFFF');
    assertBoxClose(
      tallWideRes?.contentBox ?? null,
      { left: 12 / 128, top: 96 / 256, right: 116 / 128, bottom: 148 / 256 },
      0.02,
    );
  });

  it('uses 4-connected border flood-fill so interior white highlights are preserved and exterior white is trimmed', async () => {
    const pixels = createRgbaCanvas(128, 128, [255, 255, 255, 255]);
    // Closed dark outline around a large pure-white interior highlight region.
    fillRect(pixels, 128, 128, 28, 20, 72, 88, [20, 20, 20, 255]);
    fillRect(pixels, 128, 128, 32, 24, 64, 80, [255, 255, 255, 255]);
    // Plus a small pure-white gap inside the left/right margins that must be flooded away.
    const result = await analyzeItemImage(await encodePng(pixels, 128, 128));
    assert.equal(result?.bgColor, '#FFFFFF');
    assertBoxClose(
      result?.contentBox ?? null,
      { left: 28 / 128, top: 20 / 128, right: 100 / 128, bottom: 108 / 128 },
      0.01,
    );
  });

  it('handles uniform blank frames cleanly without fabricating a contentBox', async () => {
    const blank = createRgbaCanvas(64, 64, [245, 240, 232, 255]);
    const result = await analyzeItemImage(await encodePng(blank, 64, 64));
    assert.deepEqual(result, { bgColor: '#F5F0E8', contentBox: null });
  });

  it('handles transparent-background PNGs without turning the background black', async () => {
    // Dark opaque subject on transparent background.
    const darkOnAlpha = createRgbaCanvas(100, 100, [0, 0, 0, 0]);
    fillRect(darkOnAlpha, 100, 100, 20, 15, 50, 70, [15, 15, 15, 255]);
    const darkRes = await analyzeItemImage(await encodePng(darkOnAlpha, 100, 100));
    assert.equal(darkRes?.bgColor, null);
    assertBoxClose(
      darkRes?.contentBox ?? null,
      { left: 0.2, top: 0.15, right: 0.7, bottom: 0.85 },
      0.02,
    );

    // Pure white opaque subject on transparent background stays intact.
    const whiteOnAlpha = createRgbaCanvas(100, 100, [0, 0, 0, 0]);
    fillRect(whiteOnAlpha, 100, 100, 30, 25, 40, 50, [255, 255, 255, 255]);
    const whiteRes = await analyzeItemImage(await encodePng(whiteOnAlpha, 100, 100));
    assert.equal(whiteRes?.bgColor, null);
    assertBoxClose(
      whiteRes?.contentBox ?? null,
      { left: 0.3, top: 0.25, right: 0.7, bottom: 0.75 },
      0.02,
    );

    // Fully transparent PNG -> null bgColor and null contentBox.
    const emptyAlpha = createRgbaCanvas(32, 32, [0, 0, 0, 0]);
    const emptyRes = await analyzeItemImage(await encodePng(emptyAlpha, 32, 32));
    assert.deepEqual(emptyRes, { bgColor: null, contentBox: null });
  });

  it('computes Sobel focal contentBox for full-bleed textured images and returns null on near-blank gradients', async () => {
    const striped = createRgbaCanvas(128, 128, [30, 40, 55, 255]);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const stripe = ((Math.floor(x / 8) + Math.floor(y / 8)) & 1) === 0;
        const p = (y * 128 + x) * 4;
        striped[p] = stripe ? 30 : 195;
        striped[p + 1] = stripe ? 45 : 185;
        striped[p + 2] = stripe ? 60 : 170;
        striped[p + 3] = 255;
      }
    }
    const stripedRes = await analyzeItemImage(await encodePng(striped, 128, 128));
    assert.equal(stripedRes?.bgColor, null);
    assert.ok(stripedRes?.contentBox !== null);
    assert.ok(stripedRes.contentBox.left >= 0 && stripedRes.contentBox.left < stripedRes.contentBox.right);
    assert.ok(stripedRes.contentBox.right <= 1);
    assert.ok(stripedRes.contentBox.top >= 0 && stripedRes.contentBox.top < stripedRes.contentBox.bottom);
    assert.ok(stripedRes.contentBox.bottom <= 1);

    // Near-blank low-contrast full-bleed gradient (border spans > tolerance, interior slope < edge threshold) -> bgColor null, contentBox null.
    const subtle = createRgbaCanvas(128, 128, [95, 95, 95, 255]);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const shade = 95 + Math.floor((x / 127) * 50);
        const p = (y * 128 + x) * 4;
        subtle[p] = shade;
        subtle[p + 1] = shade;
        subtle[p + 2] = shade;
        subtle[p + 3] = 255;
      }
    }
    const subtleRes = await analyzeItemImage(await encodePng(subtle, 128, 128));
    assert.deepEqual(subtleRes, { bgColor: null, contentBox: null });
  });

  it('rotates EXIF-oriented JPEGs into display space matching parseImageDimensions', async () => {
    // Raw 160x80 canvas with subject on the raw left side (x in [0, 40)).
    // EXIF orientation 6 rotates 90 degrees clockwise -> display 80x160 with subject near the TOP.
    const pixels = makeSolidWithSubject(
      160,
      80,
      [255, 255, 255],
      { x: 12, y: 16, w: 32, h: 48 },
      [20, 80, 140],
    );
    const jpeg = await encodeJpeg(pixels, 160, 80, { quality: 92, orientation: 6 });
    const dims = parseImageDimensions(jpeg);
    assert.deepEqual(dims, { width: 80, height: 160 });

    const analysis = await analyzeItemImage(jpeg);
    assert.equal(analysis?.bgColor, '#FFFFFF');
    assert.ok(analysis?.contentBox !== null);
    assert.ok(analysis.contentBox.top < 0.2);
    assert.ok(analysis.contentBox.bottom < 0.4);
  });

  it('supports WebP, GIF, tiny images, and gracefully returns null on malformed buffers', async () => {
    const pixels = makeSolidWithSubject(
      64,
      64,
      [255, 255, 255],
      { x: 16, y: 16, w: 32, h: 32 },
      [10, 10, 10],
    );
    const webp = await sharp(Buffer.from(pixels), { raw: { width: 64, height: 64, channels: 4 } })
      .webp({ lossless: true })
      .toBuffer();
    const gif = await sharp(Buffer.from(pixels), { raw: { width: 64, height: 64, channels: 4 } })
      .gif()
      .toBuffer();

    const webpRes = await analyzeItemImage(webp);
    assert.equal(webpRes?.bgColor, '#FFFFFF');
    assertBoxClose(webpRes?.contentBox ?? null, { left: 0.25, top: 0.25, right: 0.75, bottom: 0.75 }, 0.02);

    const gifRes = await analyzeItemImage(gif);
    assert.equal(gifRes?.bgColor, '#FFFFFF');
    assertBoxClose(gifRes?.contentBox ?? null, { left: 0.25, top: 0.25, right: 0.75, bottom: 0.75 }, 0.02);

    const tiny1x1 = await encodePng(createRgbaCanvas(1, 1, [12, 34, 56, 255]), 1, 1);
    assert.deepEqual(await analyzeItemImage(tiny1x1), { bgColor: '#0C2238', contentBox: null });

    const tiny2x2 = await encodePng(
      new Uint8Array([
        255, 0, 0, 255, 0, 255, 0, 255,
        0, 0, 255, 255, 255, 255, 0, 255,
      ]),
      2,
      2,
    );
    assert.deepEqual(await analyzeItemImage(tiny2x2), { bgColor: null, contentBox: null });

    assert.equal(await analyzeItemImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), null);
    assert.equal(await analyzeItemImage(Buffer.from('not-an-image')), null);
  });
});

describe('image analysis repository invariants, HTTP/MCP propagation, and idempotent backfill', () => {
  let tmpDir: string;
  let uploadsDir: string;
  let db: ReturnType<typeof openDatabase>;
  let app: FastifyInstance;
  let currentNow = FIXED_NOW;
  let rpcId = 1;

  before(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'wishlist-img-analysis-'));
    uploadsDir = path.join(tmpDir, 'uploads');
    const dbPath = path.join(tmpDir, 'wishlist.db');
    const config = loadConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmpDir,
      DB_PATH: dbPath,
      APP_ORIGIN: TEST_ORIGIN,
      OWNER_PASSWORD_HASH: await hashPassword('correct-horse-battery-staple'),
      API_TOKEN_HASH: sha256Hex(TEST_BEARER_TOKEN),
    });
    db = openDatabase(dbPath);
    runMigrations(db, { clock: () => new Date(currentNow) });
    app = await buildServer({
      config,
      db,
      clock: () => new Date(currentNow),
      fxFetch: async () => {
        throw new Error('Unexpected live FX fetch');
      },
      logger: false,
    });
  });

  after(async () => {
    await app.close();
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  function bearerHeaders(): Record<string, string> {
    return { authorization: `Bearer ${TEST_BEARER_TOKEN}` };
  }

  async function callMcpTool(name: string, args: Record<string, unknown>) {
    const res = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        host: TEST_HOST,
        authorization: `Bearer ${TEST_BEARER_TOKEN}`,
        'content-type': 'application/json',
        'mcp-protocol-version': MODERN_PROTOCOL_VERSION,
        'mcp-method': 'tools/call',
        'mcp-name': name,
      },
      payload: {
        jsonrpc: '2.0',
        id: rpcId++,
        method: 'tools/call',
        params: {
          name,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
            'io.modelcontextprotocol/clientCapabilities': {},
            'io.modelcontextprotocol/clientInfo': { name: 'test-client', version: '1.0.0' },
          },
        },
      },
    });
    assert.equal(res.statusCode, 200);
    return res.json().result as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
    };
  }

  it('rejects invalid bgColor, partial/inverted content boxes, and analysis metadata on non-uploads in repository', () => {
    const repo = new ItemsRepository(db, {
      isItemReserved: () => false,
      countReservedItems: () => 0,
      groupExists: () => false,
      clearGroupCoverItemIfMatches: () => false,
    });
    const base = {
      name: 'Invalid Analysis',
      description: '',
      link: null,
      priceMinor: null,
      priceCurrency: null,
      imageKind: 'upload' as const,
      imageValue: '11111111-1111-4111-8111-111111111111.png',
      imageWidth: 100,
      imageHeight: 100,
      imageBgColor: null,
      imageContentLeft: null,
      imageContentTop: null,
      imageContentRight: null,
      imageContentBottom: null,
      imageAnalyzedAt: null,
      groupId: null,
      tags: [],
      nowIso: FIXED_NOW,
    };

    assert.throws(
      () => repo.create({ ...base, id: 'inv-hex', imageBgColor: '#ffffff' }),
      ValidationError,
    );
    assert.throws(
      () => repo.create({ ...base, id: 'inv-partial', imageContentLeft: 0.1 }),
      ValidationError,
    );
    assert.throws(
      () =>
        repo.create({
          ...base,
          id: 'inv-inverted',
          imageContentLeft: 0.8,
          imageContentTop: 0.2,
          imageContentRight: 0.2,
          imageContentBottom: 0.8,
        }),
      ValidationError,
    );
    assert.throws(
      () =>
        repo.create({
          ...base,
          id: 'inv-url-bg',
          imageKind: 'url',
          imageValue: 'https://example.com/a.jpg',
          imageWidth: null,
          imageHeight: null,
          imageBgColor: '#FFFFFF',
        }),
      ValidationError,
    );
    assert.throws(
      () =>
        repo.create({
          ...base,
          id: 'inv-url-ts',
          imageKind: 'url',
          imageValue: 'https://example.com/a.jpg',
          imageWidth: null,
          imageHeight: null,
          imageAnalyzedAt: FIXED_NOW,
        }),
      ValidationError,
    );
  });

  it('persists analysis on HTTP upload, propagates across admin/public/MCP routes, replaces cleanly, and clears on URL switch or delete', async () => {
    currentNow = FIXED_NOW;
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/admin/items',
      headers: bearerHeaders(),
      payload: { name: 'Ceramic Mug' },
    });
    assert.equal(createRes.statusCode, 201);
    const id = String(createRes.json().item.id);

    const viewRes = await app.inject({
      method: 'POST',
      url: '/api/admin/views',
      headers: bearerHeaders(),
      payload: { name: 'All Analysis', selectionMode: 'dynamic' },
    });
    assert.equal(viewRes.statusCode, 201);
    const viewId = String(viewRes.json().view.id);
    const slug = String(viewRes.json().view.slug);

    // Upload uniform-white PNG with centered subject.
    const whitePng = await encodePng(
      makeSolidWithSubject(128, 128, [255, 255, 255], { x: 32, y: 16, w: 64, h: 96 }, [40, 40, 40]),
      128,
      128,
    );
    const mp1 = buildMultipartUpload('mug.png', 'image/png', whitePng);
    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...bearerHeaders(), 'content-type': mp1.contentType },
      payload: mp1.payload,
    });
    assert.equal(uploadRes.statusCode, 200);
    const uploadedImage = uploadRes.json().item.image as ItemImageDto;
    assert.equal(uploadedImage.bgColor, '#FFFFFF');
    assertBoxClose(
      uploadedImage.contentBox,
      { left: 0.25, top: 0.125, right: 0.75, bottom: 0.875 },
      0.01,
    );

    // GET /api/admin/items/:id and GET /api/public/views/:slug return the exact same image DTO.
    const getRes = await app.inject({
      method: 'GET',
      url: `/api/admin/items/${id}`,
      headers: bearerHeaders(),
    });
    assert.equal(getRes.statusCode, 200);
    assert.deepEqual(getRes.json().item.image, uploadedImage);

    const publicRes = await app.inject({ method: 'GET', url: `/api/public/views/${slug}` });
    assert.equal(publicRes.statusCode, 200);
    assert.deepEqual(publicRes.json().items[0].image, uploadedImage);

    // MCP get_item, list_items, and get_view pass outputSchema validation and return bgColor/contentBox.
    const mcpItem = await callMcpTool('get_item', { id });
    assert.equal(mcpItem.isError, undefined);
    assert.deepEqual((mcpItem.structuredContent?.['item'] as { image: ItemImageDto }).image, uploadedImage);

    const mcpList = await callMcpTool('list_items', {});
    assert.equal(mcpList.isError, undefined);
    const listed = (mcpList.structuredContent?.['items'] as Array<{ id: string; image: ItemImageDto }>).find(
      (item) => item.id === id,
    );
    assert.deepEqual(listed?.image, uploadedImage);

    const mcpView = await callMcpTool('get_view', { id: viewId });
    assert.equal(mcpView.isError, undefined);
    const previewItem = (
      mcpView.structuredContent?.['items'] as Array<{ id: string; image: ItemImageDto }>
    ).find((item) => item.id === id);
    assert.deepEqual(previewItem?.image, uploadedImage);

    // Replacing with a full-bleed image clears bgColor and updates contentBox + image_analyzed_at.
    currentNow = LATER_NOW;
    const striped = createRgbaCanvas(96, 96, [25, 35, 50, 255]);
    for (let y = 0; y < 96; y++) {
      for (let x = 0; x < 96; x++) {
        const stripe = ((Math.floor(x / 6) + Math.floor(y / 6)) & 1) === 0;
        const p = (y * 96 + x) * 4;
        striped[p] = stripe ? 25 : 210;
        striped[p + 1] = stripe ? 35 : 200;
        striped[p + 2] = stripe ? 50 : 185;
        striped[p + 3] = 255;
      }
    }
    const mp2 = buildMultipartUpload('bleed.png', 'image/png', await encodePng(striped, 96, 96));
    const replaceRes = await app.inject({
      method: 'POST',
      url: `/api/admin/items/${id}/image`,
      headers: { ...bearerHeaders(), 'content-type': mp2.contentType },
      payload: mp2.payload,
    });
    assert.equal(replaceRes.statusCode, 200);
    const replacedImage = replaceRes.json().item.image as ItemImageDto;
    assert.equal(replacedImage.bgColor, null);
    assert.ok(replacedImage.contentBox !== null);
    const replacedRow = db
      .prepare('SELECT image_bg_color, image_analyzed_at FROM items WHERE id = ?')
      .get(id) as { image_bg_color: string | null; image_analyzed_at: string | null };
    assert.equal(replacedRow.image_bg_color, null);
    assert.equal(replacedRow.image_analyzed_at, LATER_NOW);

    // Switching to external URL clears all 6 analysis columns.
    const urlRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/items/${id}`,
      headers: bearerHeaders(),
      payload: { imageUrl: 'https://cdn.example.com/mug.jpg' },
    });
    assert.equal(urlRes.statusCode, 200);
    assert.deepEqual(urlRes.json().item.image, {
      kind: 'url',
      url: 'https://cdn.example.com/mug.jpg',
      width: null,
      height: null,
      bgColor: null,
      contentBox: null,
    });
    const clearedRow = db
      .prepare(
        `SELECT image_bg_color, image_content_left, image_content_top,
                image_content_right, image_content_bottom, image_analyzed_at
         FROM items WHERE id = ?`,
      )
      .get(id) as Record<string, unknown>;
    assert.deepEqual(clearedRow, {
      image_bg_color: null,
      image_content_left: null,
      image_content_top: null,
      image_content_right: null,
      image_content_bottom: null,
      image_analyzed_at: null,
    });

    // Re-upload and DELETE /image clears all 6 columns.
    const mp3 = buildMultipartUpload('mug2.png', 'image/png', whitePng);
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: `/api/admin/items/${id}/image`,
          headers: { ...bearerHeaders(), 'content-type': mp3.contentType },
          payload: mp3.payload,
        })
      ).statusCode,
      200,
    );
    assert.equal(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/admin/items/${id}/image`,
          headers: bearerHeaders(),
        })
      ).statusCode,
      200,
    );
    const afterDeleteRow = db
      .prepare(
        `SELECT image_bg_color, image_content_left, image_content_top,
                image_content_right, image_content_bottom, image_analyzed_at
         FROM items WHERE id = ?`,
      )
      .get(id) as Record<string, unknown>;
    assert.deepEqual(afterDeleteRow, {
      image_bg_color: null,
      image_content_left: null,
      image_content_top: null,
      image_content_right: null,
      image_content_bottom: null,
      image_analyzed_at: null,
    });
  });

  it('backfills unanalyzed uploads idempotently including full-bleed photos while logging and skipping corrupt or missing files', async () => {
    const uniformItemRes = await app.inject({
      method: 'POST',
      url: '/api/admin/items',
      headers: bearerHeaders(),
      payload: { name: 'Legacy Uniform' },
    });
    const fullBleedItemRes = await app.inject({
      method: 'POST',
      url: '/api/admin/items',
      headers: bearerHeaders(),
      payload: { name: 'Legacy Full Bleed' },
    });
    const corruptItemRes = await app.inject({
      method: 'POST',
      url: '/api/admin/items',
      headers: bearerHeaders(),
      payload: { name: 'Legacy Corrupt' },
    });
    const missingItemRes = await app.inject({
      method: 'POST',
      url: '/api/admin/items',
      headers: bearerHeaders(),
      payload: { name: 'Legacy Missing' },
    });

    const uniformId = String(uniformItemRes.json().item.id);
    const fullBleedId = String(fullBleedItemRes.json().item.id);
    const corruptId = String(corruptItemRes.json().item.id);
    const missingId = String(missingItemRes.json().item.id);
    const originalUpdatedAt = String(uniformItemRes.json().item.updatedAt);

    const uniformFile = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png';
    const fullBleedFile = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png';
    const corruptFile = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc.png';
    const missingFile = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd.png';

    mkdirSync(uploadsDir, { recursive: true });
    writeFileSync(
      path.join(uploadsDir, uniformFile),
      await encodePng(
        makeSolidWithSubject(80, 80, [239, 239, 239], { x: 16, y: 16, w: 48, h: 48 }, [20, 20, 20]),
        80,
        80,
      ),
    );
    const bleedPixels = createRgbaCanvas(80, 80, [20, 30, 40, 255]);
    for (let y = 0; y < 80; y++) {
      for (let x = 0; x < 80; x++) {
        const stripe = ((Math.floor(x / 5) + Math.floor(y / 5)) & 1) === 0;
        const p = (y * 80 + x) * 4;
        bleedPixels[p] = stripe ? 20 : 200;
        bleedPixels[p + 1] = stripe ? 30 : 190;
        bleedPixels[p + 2] = stripe ? 40 : 180;
        bleedPixels[p + 3] = 255;
      }
    }
    writeFileSync(path.join(uploadsDir, fullBleedFile), await encodePng(bleedPixels, 80, 80));
    writeFileSync(
      path.join(uploadsDir, corruptFile),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]),
    );

    const markUploadPending = db.prepare(
      `UPDATE items
       SET image_kind = 'upload', image_value = ?, image_width = 80, image_height = 80,
           image_bg_color = NULL, image_content_left = NULL, image_content_top = NULL,
           image_content_right = NULL, image_content_bottom = NULL, image_analyzed_at = NULL
       WHERE id = ?`,
    );
    markUploadPending.run(uniformFile, uniformId);
    markUploadPending.run(fullBleedFile, fullBleedId);
    markUploadPending.run(corruptFile, corruptId);
    markUploadPending.run(missingFile, missingId);

    const warnings: Array<{ obj: Record<string, unknown>; msg: string }> = [];
    const firstRun = await backfillUploadImageAnalysis({
      db,
      uploadsDir,
      clock: () => new Date(LATER_NOW),
      logger: {
        warn(obj, msg) {
          warnings.push({ obj, msg });
        },
      },
    });
    assert.deepEqual(firstRun, { scanned: 4, updated: 2, skipped: 2 });
    assert.equal(warnings.length, 2);

    const uniformRow = db
      .prepare('SELECT image_bg_color, image_content_left, image_analyzed_at, updated_at FROM items WHERE id = ?')
      .get(uniformId) as {
      image_bg_color: string | null;
      image_content_left: number | null;
      image_analyzed_at: string | null;
      updated_at: string;
    };
    assert.equal(uniformRow.image_bg_color, '#EFEFEF');
    assert.ok(uniformRow.image_content_left !== null);
    assert.equal(uniformRow.image_analyzed_at, LATER_NOW);
    assert.equal(uniformRow.updated_at, originalUpdatedAt);

    const fullBleedRow = db
      .prepare('SELECT image_bg_color, image_content_left, image_analyzed_at FROM items WHERE id = ?')
      .get(fullBleedId) as {
      image_bg_color: string | null;
      image_content_left: number | null;
      image_analyzed_at: string | null;
    };
    assert.equal(fullBleedRow.image_bg_color, null);
    assert.ok(fullBleedRow.image_content_left !== null);
    assert.equal(fullBleedRow.image_analyzed_at, LATER_NOW);

    // Second run does NOT re-scan already-analyzed uniform or full-bleed rows.
    const secondRun = await backfillUploadImageAnalysis({
      db,
      uploadsDir,
      clock: () => new Date(LATER_NOW),
      logger: { warn: () => {} },
    });
    assert.deepEqual(secondRun, { scanned: 2, updated: 0, skipped: 2 });

    // Once unreadable/corrupt fixtures are gone, subsequent restart scans 0 rows.
    db.prepare('DELETE FROM items WHERE id IN (?, ?)').run(corruptId, missingId);
    const thirdRun = await backfillUploadImageAnalysis({
      db,
      uploadsDir,
      clock: () => new Date(LATER_NOW),
      logger: { warn: () => {} },
    });
    assert.deepEqual(thirdRun, { scanned: 0, updated: 0, skipped: 0 });
  });
});
