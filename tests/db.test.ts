import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';

const FIXED_TIME = new Date('2026-12-20T12:00:00.000Z');
const fixedClock = () => FIXED_TIME;

describe('database and migrations', () => {
  it('opens a file database, creates parent directories, and sets required pragmas', () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'wishlist-db-'));
    const dbPath = path.join(tmpDir, 'nested', 'wishlist.db');
    const db = openDatabase(dbPath);
    try {
      assert.equal(db.pragma('journal_mode', { simple: true }), 'wal');
      assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
      assert.equal(db.pragma('busy_timeout', { simple: true }), 5000);
    } finally {
      db.close();
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('applies SQL migrations idempotently and tracks applied_at from Clock', () => {
    const db = openDatabase(':memory:');
    try {
      const firstRun = runMigrations(db, { clock: fixedClock });
      assert.deepEqual(firstRun, [
        '001_initial_schema.sql',
        '002_item_image_dimensions.sql',
        '003_item_image_analysis.sql',
        '004_item_groups.sql',
      ]);

      const secondRun = runMigrations(db, { clock: () => new Date('2027-01-01T00:00:00.000Z') });
      assert.deepEqual(secondRun, []);

      const tracked = db.prepare('SELECT version, applied_at FROM schema_migrations ORDER BY version').all();
      assert.deepEqual(tracked, [
        { version: '001_initial_schema.sql', applied_at: FIXED_TIME.toISOString() },
        { version: '002_item_image_dimensions.sql', applied_at: FIXED_TIME.toISOString() },
        { version: '003_item_image_analysis.sql', applied_at: FIXED_TIME.toISOString() },
        { version: '004_item_groups.sql', applied_at: FIXED_TIME.toISOString() },
      ]);

      const tables = (
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
          )
          .all() as Array<{ name: string }>
      ).map((row) => row.name);
      assert.deepEqual(tables, [
        'fx_metadata',
        'fx_rates',
        'item_groups',
        'item_tags',
        'items',
        'owner_sessions',
        'reservations',
        'schema_migrations',
        'view_filter_tags',
        'view_item_overrides',
        'views',
        'visitor_cookie_tokens',
        'visitor_sessions',
      ]);

      const indexes = (
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name",
          )
          .all() as Array<{ name: string }>
      ).map((row) => row.name);
      assert.deepEqual(indexes, [
        'idx_item_tags_tag',
        'idx_items_group_id',
        'idx_owner_sessions_expires_at',
        'idx_reservations_visitor_session',
        'idx_view_item_overrides_item',
        'idx_visitor_cookie_tokens_session',
      ]);
    } finally {
      db.close();
    }
  });

  it('applies migrations in ascending filename order and rolls back a failing migration', () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'wishlist-mig-'));
    const db = openDatabase(':memory:');
    try {
      writeFileSync(path.join(tmpDir, '002_second.sql'), 'CREATE TABLE t2 (id TEXT PRIMARY KEY);');
      writeFileSync(path.join(tmpDir, '001_first.sql'), 'CREATE TABLE t1 (id TEXT PRIMARY KEY);');
      const applied = runMigrations(db, { migrationsDir: tmpDir, clock: fixedClock });
      assert.deepEqual(applied, ['001_first.sql', '002_second.sql']);

      writeFileSync(
        path.join(tmpDir, '003_broken.sql'),
        'CREATE TABLE t3 (id TEXT PRIMARY KEY); INSERT INTO nonexistent VALUES (1);',
      );
      assert.throws(() => runMigrations(db, { migrationsDir: tmpDir, clock: fixedClock }));

      const t3 = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 't3'")
        .get();
      assert.equal(t3, undefined);

      const versions = (
        db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{
          version: string;
        }>
      ).map((row) => row.version);
      assert.deepEqual(versions, ['001_first.sql', '002_second.sql']);
    } finally {
      db.close();
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces CHECK constraints and ON DELETE CASCADE foreign keys', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, { clock: fixedClock });
      const now = FIXED_TIME.toISOString();

      const insertItem = db.prepare(`
        INSERT INTO items (id, name, price_minor, price_currency, image_kind, image_value, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      // Valid item.
      insertItem.run('item-1', 'Book', 1000, 'RUB', null, null, now, now);

      // Price/currency mismatch and negative price rejected.
      assert.throws(() =>
        insertItem.run('item-bad-1', 'Book', 1000, null, null, null, now, now),
      );
      assert.throws(() =>
        insertItem.run('item-bad-2', 'Book', -1, 'RUB', null, null, now, now),
      );
      // Invalid currency length rejected.
      assert.throws(() =>
        insertItem.run('item-bad-3', 'Book', 100, 'US', null, null, now, now),
      );
      // Blank name rejected.
      assert.throws(() =>
        insertItem.run('item-bad-4', '   ', null, null, null, null, now, now),
      );
      // Image kind/value mismatch and invalid kind rejected.
      assert.throws(() =>
        insertItem.run('item-bad-5', 'Book', null, null, 'upload', null, now, now),
      );
      assert.throws(() =>
        insertItem.run('item-bad-6', 'Book', null, null, 'ftp', 'x', now, now),
      );
      // Image dimensions must be positive integers when present (002_item_image_dimensions.sql).
      assert.throws(() =>
        db
          .prepare(
            `INSERT INTO items (id, name, image_kind, image_value, image_width, image_height, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run('item-bad-7', 'Book', 'upload', 'abc.png', 0, 100, now, now),
      );
      assert.throws(() =>
        db
          .prepare(
            `INSERT INTO items (id, name, image_kind, image_value, image_width, image_height, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run('item-bad-8', 'Book', 'upload', 'abc.png', 100, -5, now, now),
      );
      // Image analysis framing CHECK constraints (003_item_image_analysis.sql).
      assert.throws(() =>
        db
          .prepare(
            `INSERT INTO items (id, name, image_kind, image_value, image_bg_color, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run('item-bad-9', 'Book', 'upload', 'abc.png', 'FFFFFF', now, now),
      );
      assert.throws(() =>
        db
          .prepare(
            `INSERT INTO items (id, name, image_kind, image_value, image_bg_color, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run('item-bad-10', 'Book', 'upload', 'abc.png', '#FFF', now, now),
      );
      assert.throws(() =>
        db
          .prepare(
            `INSERT INTO items (id, name, image_kind, image_value, image_content_left, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run('item-bad-11', 'Book', 'upload', 'abc.png', 1, now, now),
      );
      assert.throws(() =>
        db
          .prepare(
            `INSERT INTO items (id, name, image_kind, image_value, image_content_top, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run('item-bad-12', 'Book', 'upload', 'abc.png', -0.1, now, now),
      );
      assert.throws(() =>
        db
          .prepare(
            `INSERT INTO items (id, name, image_kind, image_value, image_content_right, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run('item-bad-13', 'Book', 'upload', 'abc.png', 0, now, now),
      );
      assert.throws(() =>
        db
          .prepare(
            `INSERT INTO items (id, name, image_kind, image_value, image_content_bottom, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run('item-bad-14', 'Book', 'upload', 'abc.png', 1.1, now, now),
      );

      // Manual view must not have price filters.
      const insertView = db.prepare(`
        INSERT INTO views (id, slug, name, selection_mode, filter_currency, min_price_minor, max_price_minor, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      assert.throws(() =>
        insertView.run('v-bad-1', 's1', 'Manual', 'manual', 'RUB', null, 5000, now, now),
      );
      // Dynamic price bounds require filter_currency and min <= max.
      assert.throws(() =>
        insertView.run('v-bad-2', 's2', 'Dyn', 'dynamic', null, 100, 200, now, now),
      );
      assert.throws(() =>
        insertView.run('v-bad-3', 's3', 'Dyn', 'dynamic', 'RUB', 500, 100, now, now),
      );
      insertView.run('view-1', 'slug-1', 'Secret Santa', 'dynamic', 'RUB', 100, 3000, now, now);

      // FX constraints.
      assert.throws(() =>
        db.prepare('INSERT INTO fx_rates (currency, rate_from_usd, updated_at) VALUES (?, ?, ?)').run('USD', 0, now),
      );
      assert.throws(() =>
        db.prepare('INSERT INTO fx_metadata (id, provider, fetched_at) VALUES (?, ?, ?)').run(2, 'test', now),
      );

      // Cascades on item and visitor_session delete.
      db.prepare('INSERT INTO item_tags (item_id, tag) VALUES (?, ?)').run('item-1', 'books');
      db.prepare('INSERT INTO view_item_overrides (view_id, item_id, mode) VALUES (?, ?, ?)').run(
        'view-1',
        'item-1',
        'include',
      );
      db.prepare(
        'INSERT INTO visitor_sessions (id, recovery_token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)',
      ).run('vis-1', 'hash-1', now, now);
      db.prepare(
        'INSERT INTO visitor_cookie_tokens (token_hash, visitor_session_id, created_at) VALUES (?, ?, ?)',
      ).run('tok-1', 'vis-1', now);
      db.prepare(
        'INSERT INTO reservations (item_id, visitor_session_id, reserved_at) VALUES (?, ?, ?)',
      ).run('item-1', 'vis-1', now);

      // Invalid override mode rejected.
      assert.throws(() =>
        db.prepare('INSERT INTO view_item_overrides (view_id, item_id, mode) VALUES (?, ?, ?)').run(
          'view-1',
          'item-1',
          'pin',
        ),
      );

      db.prepare('DELETE FROM items WHERE id = ?').run('item-1');
      assert.equal((db.prepare('SELECT COUNT(*) as c FROM item_tags').get() as { c: number }).c, 0);
      assert.equal((db.prepare('SELECT COUNT(*) as c FROM view_item_overrides').get() as { c: number }).c, 0);
      assert.equal((db.prepare('SELECT COUNT(*) as c FROM reservations').get() as { c: number }).c, 0);

      db.prepare('DELETE FROM visitor_sessions WHERE id = ?').run('vis-1');
      assert.equal((db.prepare('SELECT COUNT(*) as c FROM visitor_cookie_tokens').get() as { c: number }).c, 0);

      // Item groups CHECK constraints and ON DELETE SET NULL foreign keys (004_item_groups.sql).
      const insertGroup = db.prepare(`
        INSERT INTO item_groups (
          id, name, description, cover_item_id, cover_image_kind, cover_image_value,
          cover_image_width, cover_image_height, cover_image_bg_color,
          cover_image_content_left, cover_image_content_top,
          cover_image_content_right, cover_image_content_bottom,
          cover_image_analyzed_at, created_at, updated_at
        ) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
      `);
      // Valid item for cover_item_id & group_id tests.
      insertItem.run('item-g1', 'Keyboard A', 20000, 'USD', null, null, now, now);

      // Blank / overlong group name rejected.
      assert.throws(() =>
        insertGroup.run('g-bad-1', '   ', null, null, null, null, null, null, null, null, null, null, now, now),
      );
      assert.throws(() =>
        insertGroup.run('g-bad-2', 'x'.repeat(121), null, null, null, null, null, null, null, null, null, null, now, now),
      );
      // Cover image kind/value mismatch, invalid kind, and mutual exclusivity with cover_item_id rejected.
      assert.throws(() =>
        insertGroup.run('g-bad-3', 'Keyboards', null, 'upload', null, null, null, null, null, null, null, null, now, now),
      );
      assert.throws(() =>
        insertGroup.run('g-bad-4', 'Keyboards', null, 'ftp', 'x', null, null, null, null, null, null, null, now, now),
      );
      assert.throws(() =>
        insertGroup.run('g-bad-5', 'Keyboards', 'item-g1', 'url', 'https://example.com/a.jpg', null, null, null, null, null, null, null, now, now),
      );
      // Cover image dimension and framing CHECK constraints.
      assert.throws(() =>
        insertGroup.run('g-bad-6', 'Keyboards', null, 'upload', 'a.png', 0, 100, null, null, null, null, null, now, now),
      );
      assert.throws(() =>
        insertGroup.run('g-bad-7', 'Keyboards', null, 'upload', 'a.png', 100, 100, 'FFFFFF', null, null, null, null, now, now),
      );
      assert.throws(() =>
        insertGroup.run('g-bad-8', 'Keyboards', null, 'upload', 'a.png', 100, 100, null, 1, null, null, null, now, now),
      );
      assert.throws(() =>
        insertGroup.run('g-bad-9', 'Keyboards', null, 'upload', 'a.png', 100, 100, null, null, -0.1, null, null, now, now),
      );
      assert.throws(() =>
        insertGroup.run('g-bad-10', 'Keyboards', null, 'upload', 'a.png', 100, 100, null, null, null, 0, null, now, now),
      );
      assert.throws(() =>
        insertGroup.run('g-bad-11', 'Keyboards', null, 'upload', 'a.png', 100, 100, null, null, null, null, 1.1, now, now),
      );

      // Unknown group_id FK on items rejected.
      assert.throws(() =>
        db.prepare(`UPDATE items SET group_id = 'missing-group' WHERE id = 'item-g1'`).run(),
      );

      // Deleting cover item clears item_groups.cover_item_id via ON DELETE SET NULL.
      insertGroup.run('g-1', 'Keyboards', 'item-g1', null, null, null, null, null, null, null, null, null, now, now);
      db.prepare(`UPDATE items SET group_id = 'g-1' WHERE id = 'item-g1'`).run();
      db.prepare(`DELETE FROM items WHERE id = 'item-g1'`).run();
      const gAfterItemDel = db
        .prepare(`SELECT cover_item_id FROM item_groups WHERE id = 'g-1'`)
        .get() as { cover_item_id: string | null };
      assert.equal(gAfterItemDel.cover_item_id, null);

      // Deleting group clears items.group_id via ON DELETE SET NULL without deleting item.
      insertItem.run('item-g2', 'Keyboard B', 30000, 'USD', null, null, now, now);
      db.prepare(`UPDATE items SET group_id = 'g-1' WHERE id = 'item-g2'`).run();
      db.prepare(`DELETE FROM item_groups WHERE id = 'g-1'`).run();
      const itemAfterGroupDel = db
        .prepare(`SELECT group_id FROM items WHERE id = 'item-g2'`)
        .get() as { group_id: string | null } | undefined;
      assert.equal(itemAfterGroupDel?.group_id, null);
    } finally {
      db.close();
    }
  });
});
