import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { inflateSync } from 'node:zlib';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { buildServer } from '../src/server.js';
import type { PublicViewResponse } from '../src/modules/views/schemas.js';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'src', 'db', 'migrations');
const SEED_SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'seed-layout-demo.mjs');
const FIXED_CLOCK = () => new Date('2026-12-20T12:00:00.000Z');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface SubjectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SeededItemMeta {
  id: string;
  key: string;
  category: string;
  name: string;
  imageKind: 'upload' | 'url' | 'none';
  expectedWidth: number | null;
  expectedHeight: number | null;
  backgroundHex: string | null;
  fullBleed: boolean;
  subjectBox: SubjectBox | null;
  descriptionLength: number;
  imageUrl: string | null;
}

interface SeedLayoutDemoResult {
  dataDir: string;
  dbPath: string;
  uploadsDir: string;
  itemCount: number;
  items: SeededItemMeta[];
  view: { id: string; slug: string; name: string; shareUrl: string };
  shareUrl: string;
  serverCommand: string;
}

type SeedLayoutDemoFn = (options?: {
  dataDir?: string;
  appOrigin?: string;
}) => Promise<SeedLayoutDemoResult>;

async function loadSeedLayoutDemo(): Promise<SeedLayoutDemoFn> {
  const mod = (await import(pathToFileURL(SEED_SCRIPT_PATH).href)) as {
    seedLayoutDemo: SeedLayoutDemoFn;
  };
  return mod.seedLayoutDemo;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function decodeRgbPng(buffer: Buffer): { width: number; height: number; pixels: Uint8Array } {
  assert.ok(buffer.length >= 33, 'PNG buffer too short');
  assert.deepEqual(buffer.subarray(0, 8), PNG_SIGNATURE, 'Invalid PNG signature');

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  let sawIend = false;

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    assert.ok(dataEnd + 4 <= buffer.length, `Truncated PNG chunk ${type}`);
    const data = buffer.subarray(dataStart, dataEnd);

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8]!;
      colorType = data[9]!;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      sawIend = true;
      break;
    }

    offset = dataEnd + 4;
  }

  assert.equal(sawIend, true, 'Missing PNG IEND chunk');
  assert.equal(bitDepth, 8, 'Expected 8-bit PNG');
  assert.equal(colorType, 2, 'Expected truecolor RGB PNG');
  assert.ok(width > 0 && height > 0, 'Expected positive PNG dimensions');

  const inflated = inflateSync(Buffer.concat(idatChunks));
  const stride = width * 3;
  assert.equal(inflated.length, height * (1 + stride), 'Unexpected decoded PNG scanline size');

  const pixels = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + stride);
    assert.equal(inflated[rowStart], 0, 'Expected filter type 0 for synthetic PNG fixture');
    pixels.set(inflated.subarray(rowStart + 1, rowStart + 1 + stride), y * stride);
  }

  return { width, height, pixels };
}

function pixelMatches(
  pixels: Uint8Array,
  width: number,
  x: number,
  y: number,
  rgb: [number, number, number],
): boolean {
  const offset = (y * width + x) * 3;
  return pixels[offset] === rgb[0] && pixels[offset + 1] === rgb[1] && pixels[offset + 2] === rgb[2];
}

function countEdgeColors(
  pixels: Uint8Array,
  width: number,
  height: number,
  edge: 'top' | 'bottom' | 'left' | 'right',
): number {
  const colors = new Set<string>();
  if (edge === 'top' || edge === 'bottom') {
    const y = edge === 'top' ? 0 : height - 1;
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3;
      colors.add(`${pixels[offset]},${pixels[offset + 1]},${pixels[offset + 2]}`);
    }
  } else {
    const x = edge === 'left' ? 0 : width - 1;
    for (let y = 0; y < height; y++) {
      const offset = (y * width + x) * 3;
      colors.add(`${pixels[offset]},${pixels[offset + 1]},${pixels[offset + 2]}`);
    }
  }
  return colors.size;
}

describe('layout demo seed script', () => {
  it('seeds all required PNG categories, applies all migrations, serves public view via app.inject, and re-runs idempotently', async () => {
    const seedLayoutDemo = await loadSeedLayoutDemo();
    const dataDir = mkdtempSync(path.join(tmpdir(), 'wishlist-demo-seed-'));
    const frontendDir = mkdtempSync(path.join(tmpdir(), 'wishlist-demo-frontend-'));
    writeFileSync(path.join(frontendDir, 'index.html'), '<!doctype html><title>Demo</title>');

    try {
      const first = await seedLayoutDemo({ dataDir, appOrigin: 'http://127.0.0.1:3000' });
      assert.equal(first.itemCount, 15);
      assert.equal(first.items.length, 15);
      assert.equal(first.shareUrl, `http://127.0.0.1:3000/v/${first.view.slug}`);
      assert.match(first.serverCommand, /DATA_DIR=/);

      // Verify all SQL migrations are applied.
      const db = openDatabase(first.dbPath);
      try {
        const expectedMigrations = readdirSync(MIGRATIONS_DIR)
          .filter((name) => name.endsWith('.sql'))
          .sort();
        const appliedRows = db
          .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
          .all() as Array<{ version: string }>;
        assert.deepEqual(
          appliedRows.map((row) => row.version),
          expectedMigrations,
        );

        const itemCountRow = db.prepare('SELECT COUNT(*) AS count FROM items').get() as {
          count: number;
        };
        const viewCountRow = db.prepare('SELECT COUNT(*) AS count FROM views').get() as {
          count: number;
        };
        assert.equal(itemCountRow.count, 15);
        assert.equal(viewCountRow.count, 1);

        // Verify GET /api/public/views/:slug and /uploads/:filename through buildServer + app.inject().
        const config = loadConfig({
          NODE_ENV: 'test',
          DATA_DIR: dataDir,
          DB_PATH: first.dbPath,
          APP_ORIGIN: 'http://127.0.0.1:3000',
        });
        const app = await buildServer({
          config,
          db,
          clock: FIXED_CLOCK,
          frontendDistDir: frontendDir,
          logger: false,
          fxFetch: async () => {
            throw new Error('Unexpected live FX network fetch');
          },
        });
        try {
          const publicRes = await app.inject({
            method: 'GET',
            url: `/api/public/views/${first.view.slug}`,
          });
          assert.equal(publicRes.statusCode, 200);
          assert.equal(publicRes.headers['x-robots-tag'], 'noindex, nofollow');
          assert.equal(publicRes.headers['referrer-policy'], 'no-referrer');
          const body = publicRes.json() as PublicViewResponse;
          assert.equal(body.view.slug, first.view.slug);
          assert.equal(body.items.length, 15);

          // Offline currency conversion works using seeded FX rates.
          const convertedRes = await app.inject({
            method: 'GET',
            url: `/api/public/views/${first.view.slug}?currency=RUB`,
          });
          assert.equal(convertedRes.statusCode, 200);
          const convertedBody = convertedRes.json() as PublicViewResponse;
          assert.equal(convertedBody.displayCurrency, 'RUB');
          for (const item of convertedBody.items) {
            if (item.price !== null) {
              assert.equal(item.convertedPrice?.currency, 'RUB');
            }
          }

          const publicById = new Map(body.items.map((item) => [item.id, item]));
          const byCategory = new Map(first.items.map((item) => [item.category, item]));

          const expectedCategories = [
            'wide-wide-full-bleed',
            'wide-wide-uniform-white',
            'tall-tall-full-bleed',
            'tall-tall-uniform-white',
            'wide-tall-centered',
            'wide-tall-off-center',
            'tall-wide-centered',
            'square-tall-uniform-white',
            'square-wide-uniform-white',
            'square-full-bleed',
            'non-white-grey-uniform-bg',
            'non-white-dark-uniform-bg',
            'no-photo',
            'external-url-short-desc',
            'external-url-long-desc',
          ];
          assert.deepEqual([...byCategory.keys()].sort(), [...expectedCategories].sort());

          // Verify rubric tags and currencies are well represented.
          const tags = new Set(body.items.flatMap((item) => item.tags));
          for (const tag of ['desk', 'tech', 'scent', 'coffee', 'craft']) {
            assert.equal(tags.has(tag), true, `Expected tag "${tag}" in demo items`);
          }
          const currencies = new Set(
            body.items.map((item) => item.price?.currency).filter((c): c is string => c !== undefined),
          );
          assert.deepEqual([...currencies].sort(), ['EUR', 'RUB', 'USD']);

          // Verify every local upload file on disk, PNG header dimensions, margin uniformity, and /uploads route.
          const firstUploads = readdirSync(first.uploadsDir).sort();
          const uploadItems = first.items.filter((item) => item.imageKind === 'upload');
          assert.equal(uploadItems.length, 12);
          assert.equal(firstUploads.length, 12);

          for (const meta of uploadItems) {
            const dto = publicById.get(meta.id);
            assert.ok(dto && dto.image && dto.image.kind === 'upload');
            assert.equal(dto.image.width, meta.expectedWidth);
            assert.equal(dto.image.height, meta.expectedHeight);

            const filename = dto.image.url.replace('/uploads/', '');
            const filePath = path.join(first.uploadsDir, filename);
            assert.equal(existsSync(filePath), true, `Missing upload file ${filename}`);
            const pngBytes = readFileSync(filePath);
            const decoded = decodeRgbPng(pngBytes);
            assert.equal(decoded.width, meta.expectedWidth);
            assert.equal(decoded.height, meta.expectedHeight);

            const uploadRes = await app.inject({ method: 'GET', url: dto.image.url });
            assert.equal(uploadRes.statusCode, 200);
            assert.equal(uploadRes.headers['content-type'], 'image/png');
            assert.deepEqual(uploadRes.rawPayload, pngBytes);

            const rowMeta = db
              .prepare('SELECT image_analyzed_at FROM items WHERE id = ?')
              .get(meta.id) as { image_analyzed_at: string | null };
            assert.ok(rowMeta.image_analyzed_at !== null, `Expected image_analyzed_at on ${meta.category}`);

            if (meta.fullBleed) {
              assert.equal(dto.image.bgColor, null, `Expected null bgColor on full-bleed ${meta.category}`);
              assert.ok(dto.image.contentBox !== null, `Expected focal contentBox on full-bleed ${meta.category}`);
              for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
                assert.ok(
                  countEdgeColors(decoded.pixels, decoded.width, decoded.height, edge) > 1,
                  `Expected non-uniform ${edge} edge on full-bleed fixture ${meta.category}`,
                );
              }
            } else {
              assert.ok(meta.backgroundHex !== null && meta.subjectBox !== null);
              assert.equal(
                dto.image.bgColor,
                meta.backgroundHex.toUpperCase(),
                `Expected exact bgColor on ${meta.category}`,
              );
              assert.ok(dto.image.contentBox !== null, `Expected contentBox on ${meta.category}`);
              const expectedLeft = meta.subjectBox.x / decoded.width;
              const expectedTop = meta.subjectBox.y / decoded.height;
              const expectedRight = (meta.subjectBox.x + meta.subjectBox.w) / decoded.width;
              const expectedBottom = (meta.subjectBox.y + meta.subjectBox.h) / decoded.height;
              assert.ok(Math.abs(dto.image.contentBox.left - expectedLeft) <= 0.03);
              assert.ok(Math.abs(dto.image.contentBox.top - expectedTop) <= 0.03);
              assert.ok(Math.abs(dto.image.contentBox.right - expectedRight) <= 0.03);
              assert.ok(Math.abs(dto.image.contentBox.bottom - expectedBottom) <= 0.03);
              const bgRgb = parseHexRgb(meta.backgroundHex);
              const box = meta.subjectBox;

              for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
                assert.equal(
                  countEdgeColors(decoded.pixels, decoded.width, decoded.height, edge),
                  1,
                  `Expected pure uniform ${edge} edge on ${meta.category}`,
                );
              }

              // Ensure every pixel outside subjectBox equals the exact uniform background color.
              for (let y = 0; y < decoded.height; y++) {
                for (let x = 0; x < decoded.width; x++) {
                  const insideSubject =
                    x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
                  if (!insideSubject) {
                    assert.equal(
                      pixelMatches(decoded.pixels, decoded.width, x, y, bgRgb),
                      true,
                      `Non-uniform margin pixel at (${x},${y}) in ${meta.category}`,
                    );
                  }
                }
              }
            }
          }

          // Verify off-center fixture is materially shifted away from canvas center.
          const offCenter = byCategory.get('wide-tall-off-center')!;
          assert.ok(offCenter.subjectBox && offCenter.expectedWidth);
          const subjectCenterX = offCenter.subjectBox.x + offCenter.subjectBox.w / 2;
          assert.ok(
            Math.abs(subjectCenterX - offCenter.expectedWidth / 2) > offCenter.expectedWidth * 0.2,
          );

          // Verify no-photo and external-URL edge cases.
          const noPhotoDto = publicById.get(byCategory.get('no-photo')!.id)!;
          assert.equal(noPhotoDto.image, null);

          const extShortDto = publicById.get(byCategory.get('external-url-short-desc')!.id)!;
          assert.equal(extShortDto.image?.kind, 'url');
          assert.equal(extShortDto.image?.width, null);
          assert.equal(extShortDto.image?.height, null);
          assert.equal(extShortDto.image?.bgColor, null);
          assert.equal(extShortDto.image?.contentBox, null);
          assert.ok(extShortDto.description.length > 0 && extShortDto.description.length < 50);

          const extLongDto = publicById.get(byCategory.get('external-url-long-desc')!.id)!;
          assert.equal(extLongDto.image?.kind, 'url');
          assert.equal(extLongDto.image?.width, null);
          assert.equal(extLongDto.image?.height, null);
          assert.equal(extLongDto.image?.bgColor, null);
          assert.equal(extLongDto.image?.contentBox, null);
          assert.ok(extLongDto.description.length >= 120);

          // Leave an orphaned file in uploads/ to confirm idempotent re-run clears stale uploads too.
          writeFileSync(path.join(first.uploadsDir, 'stale-orphan.png'), 'stale');
        } finally {
          await app.close();
        }
      } finally {
        db.close();
      }

      // Re-run on the same temp directory and confirm zero orphaned uploads and clean counts.
      const second = await seedLayoutDemo({ dataDir, appOrigin: 'http://127.0.0.1:3000' });
      assert.equal(second.itemCount, 15);
      const secondUploads = readdirSync(second.uploadsDir).sort();
      assert.equal(secondUploads.length, 12);
      assert.equal(secondUploads.includes('stale-orphan.png'), false);
      const expectedSecondFilenames = second.items
        .filter((item) => item.imageKind === 'upload')
        .map((item) => item.imageUrl!.replace('/uploads/', ''))
        .sort();
      assert.deepEqual(secondUploads, expectedSecondFilenames);

      const dbSecond = openDatabase(second.dbPath);
      try {
        const itemCount = (
          dbSecond.prepare('SELECT COUNT(*) AS count FROM items').get() as { count: number }
        ).count;
        const viewCount = (
          dbSecond.prepare('SELECT COUNT(*) AS count FROM views').get() as { count: number }
        ).count;
        assert.equal(itemCount, 15);
        assert.equal(viewCount, 1);
      } finally {
        dbSecond.close();
      }
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
      rmSync(frontendDir, { recursive: true, force: true });
    }
  });

  it('refuses to reset unsafe dataDir paths', async () => {
    const seedLayoutDemo = await loadSeedLayoutDemo();
    const unsafePaths = [
      path.parse(REPO_ROOT).root,
      REPO_ROOT,
      path.dirname(REPO_ROOT),
      path.join(REPO_ROOT, 'data'),
      tmpdir(),
    ];
    for (const unsafePath of unsafePaths) {
      await assert.rejects(() => seedLayoutDemo({ dataDir: unsafePath }), /Refusing to reset/);
    }
  });

  it('runs as a CLI script and prints dataDir, item count, slug, start command, and URL', async () => {
    const cliDir = mkdtempSync(path.join(tmpdir(), 'wishlist-demo-cli-'));
    try {
      const { stdout } = await execFileAsync(process.execPath, [SEED_SCRIPT_PATH, cliDir], {
        cwd: REPO_ROOT,
      });
      assert.match(stdout, new RegExp(`dataDir:\\s+${cliDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
      assert.match(stdout, /items:\s+15/);
      assert.match(stdout, /slug:\s+[A-Za-z0-9_-]+/);
      assert.match(stdout, /start:\s+DATA_DIR=.*npm start/);
      assert.match(stdout, /url:\s+http:\/\/127\.0\.0\.1:3000\/v\/[A-Za-z0-9_-]+/);
    } finally {
      rmSync(cliDir, { recursive: true, force: true });
    }
  });
});
