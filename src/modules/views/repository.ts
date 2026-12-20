import type Database from 'better-sqlite3';
import type { ViewSelectionMode } from './schemas.js';

export interface ViewRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  selectionMode: ViewSelectionMode;
  filterCurrency: string | null;
  minPriceMinor: number | null;
  maxPriceMinor: number | null;
  filterTags: string[];
  includedItemIds: string[];
  excludedItemIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateViewRecordInput {
  id: string;
  slug: string;
  name: string;
  description: string;
  selectionMode: ViewSelectionMode;
  filterCurrency: string | null;
  minPriceMinor: number | null;
  maxPriceMinor: number | null;
  filterTags: readonly string[];
  includedItemIds: readonly string[];
  excludedItemIds: readonly string[];
  nowIso: string;
}

export interface UpdateViewRecordInput {
  name: string;
  description: string;
  selectionMode: ViewSelectionMode;
  filterCurrency: string | null;
  minPriceMinor: number | null;
  maxPriceMinor: number | null;
  filterTags: readonly string[];
  includedItemIds: readonly string[];
  excludedItemIds: readonly string[];
  nowIso: string;
}

interface ViewRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  selection_mode: ViewSelectionMode;
  filter_currency: string | null;
  min_price_minor: number | null;
  max_price_minor: number | null;
  created_at: string;
  updated_at: string;
}

interface ViewFilterTagRow {
  view_id: string;
  tag: string;
}

interface ViewOverrideRow {
  view_id: string;
  item_id: string;
  mode: 'include' | 'exclude';
}

const VIEW_COLUMNS =
  'id, slug, name, description, selection_mode, filter_currency, min_price_minor, max_price_minor, created_at, updated_at';

function mapRow(
  row: ViewRow,
  filterTags: string[],
  includedItemIds: string[],
  excludedItemIds: string[],
): ViewRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    selectionMode: row.selection_mode,
    filterCurrency: row.filter_currency,
    minPriceMinor: row.min_price_minor,
    maxPriceMinor: row.max_price_minor,
    filterTags,
    includedItemIds,
    excludedItemIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Parameterized SQL repository for views, view_filter_tags, and view_item_overrides (ADRs 0002 & 0003).
export class ViewsRepository {
  constructor(private readonly db: Database.Database) {}

  list(): ViewRecord[] {
    const rows = this.db
      .prepare(`SELECT ${VIEW_COLUMNS} FROM views ORDER BY created_at DESC, id ASC`)
      .all() as ViewRow[];

    if (rows.length === 0) {
      return [];
    }

    const filterTagsByView = new Map<string, string[]>();
    const includedByView = new Map<string, string[]>();
    const excludedByView = new Map<string, string[]>();
    for (const row of rows) {
      filterTagsByView.set(row.id, []);
      includedByView.set(row.id, []);
      excludedByView.set(row.id, []);
    }

    const tagRows = this.db
      .prepare(`SELECT view_id, tag FROM view_filter_tags ORDER BY tag ASC`)
      .all() as ViewFilterTagRow[];
    for (const tagRow of tagRows) {
      filterTagsByView.get(tagRow.view_id)?.push(tagRow.tag);
    }

    const overrideRows = this.db
      .prepare(`SELECT view_id, item_id, mode FROM view_item_overrides ORDER BY item_id ASC`)
      .all() as ViewOverrideRow[];
    for (const overrideRow of overrideRows) {
      const target =
        overrideRow.mode === 'include'
          ? includedByView.get(overrideRow.view_id)
          : excludedByView.get(overrideRow.view_id);
      target?.push(overrideRow.item_id);
    }

    return rows.map((row) =>
      mapRow(
        row,
        filterTagsByView.get(row.id) ?? [],
        includedByView.get(row.id) ?? [],
        excludedByView.get(row.id) ?? [],
      ),
    );
  }

  findById(id: string): ViewRecord | null {
    const row = this.db
      .prepare(`SELECT ${VIEW_COLUMNS} FROM views WHERE id = ?`)
      .get(id) as ViewRow | undefined;

    if (row === undefined) {
      return null;
    }

    return this.hydrateSingle(row);
  }

  findBySlug(slug: string): ViewRecord | null {
    const row = this.db
      .prepare(`SELECT ${VIEW_COLUMNS} FROM views WHERE slug = ?`)
      .get(slug) as ViewRow | undefined;

    if (row === undefined) {
      return null;
    }

    return this.hydrateSingle(row);
  }

  create(input: CreateViewRecordInput): ViewRecord {
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO views (
             id, slug, name, description, selection_mode,
             filter_currency, min_price_minor, max_price_minor,
             created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.slug,
          input.name,
          input.description,
          input.selectionMode,
          input.filterCurrency,
          input.minPriceMinor,
          input.maxPriceMinor,
          input.nowIso,
          input.nowIso,
        );

      this.insertFilterTags(input.id, input.filterTags);
      this.insertOverrides(input.id, input.includedItemIds, input.excludedItemIds);
    });

    tx();

    return {
      id: input.id,
      slug: input.slug,
      name: input.name,
      description: input.description,
      selectionMode: input.selectionMode,
      filterCurrency: input.filterCurrency,
      minPriceMinor: input.minPriceMinor,
      maxPriceMinor: input.maxPriceMinor,
      filterTags: [...input.filterTags],
      includedItemIds: [...input.includedItemIds],
      excludedItemIds: [...input.excludedItemIds],
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };
  }

  update(id: string, input: UpdateViewRecordInput): ViewRecord | null {
    const tx = this.db.transaction((): ViewRecord | null => {
      const existing = this.db
        .prepare(`SELECT ${VIEW_COLUMNS} FROM views WHERE id = ?`)
        .get(id) as ViewRow | undefined;

      if (existing === undefined) {
        return null;
      }

      this.db
        .prepare(
          `UPDATE views
           SET name = ?, description = ?, selection_mode = ?,
               filter_currency = ?, min_price_minor = ?, max_price_minor = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.name,
          input.description,
          input.selectionMode,
          input.filterCurrency,
          input.minPriceMinor,
          input.maxPriceMinor,
          input.nowIso,
          id,
        );

      this.db.prepare(`DELETE FROM view_filter_tags WHERE view_id = ?`).run(id);
      this.db.prepare(`DELETE FROM view_item_overrides WHERE view_id = ?`).run(id);

      this.insertFilterTags(id, input.filterTags);
      this.insertOverrides(id, input.includedItemIds, input.excludedItemIds);

      return {
        id: existing.id,
        slug: existing.slug,
        name: input.name,
        description: input.description,
        selectionMode: input.selectionMode,
        filterCurrency: input.filterCurrency,
        minPriceMinor: input.minPriceMinor,
        maxPriceMinor: input.maxPriceMinor,
        filterTags: [...input.filterTags],
        includedItemIds: [...input.includedItemIds],
        excludedItemIds: [...input.excludedItemIds],
        createdAt: existing.created_at,
        updatedAt: input.nowIso,
      };
    });

    return tx();
  }

  deleteById(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM views WHERE id = ?`).run(id);
    return result.changes > 0;
  }

  private hydrateSingle(row: ViewRow): ViewRecord {
    const tagRows = this.db
      .prepare(`SELECT tag FROM view_filter_tags WHERE view_id = ? ORDER BY tag ASC`)
      .all(row.id) as Array<{ tag: string }>;
    const overrideRows = this.db
      .prepare(`SELECT item_id, mode FROM view_item_overrides WHERE view_id = ? ORDER BY item_id ASC`)
      .all(row.id) as Array<{ item_id: string; mode: 'include' | 'exclude' }>;

    const includedItemIds: string[] = [];
    const excludedItemIds: string[] = [];
    for (const overrideRow of overrideRows) {
      if (overrideRow.mode === 'include') {
        includedItemIds.push(overrideRow.item_id);
      } else {
        excludedItemIds.push(overrideRow.item_id);
      }
    }

    return mapRow(
      row,
      tagRows.map((tagRow) => tagRow.tag),
      includedItemIds,
      excludedItemIds,
    );
  }

  private insertFilterTags(viewId: string, filterTags: readonly string[]): void {
    if (filterTags.length === 0) {
      return;
    }
    const stmt = this.db.prepare(`INSERT INTO view_filter_tags (view_id, tag) VALUES (?, ?)`);
    for (const tag of filterTags) {
      stmt.run(viewId, tag);
    }
  }

  private insertOverrides(
    viewId: string,
    includedItemIds: readonly string[],
    excludedItemIds: readonly string[],
  ): void {
    if (includedItemIds.length === 0 && excludedItemIds.length === 0) {
      return;
    }
    const stmt = this.db.prepare(
      `INSERT INTO view_item_overrides (view_id, item_id, mode) VALUES (?, ?, ?)`,
    );
    for (const itemId of includedItemIds) {
      stmt.run(viewId, itemId, 'include');
    }
    for (const itemId of excludedItemIds) {
      stmt.run(viewId, itemId, 'exclude');
    }
  }
}
