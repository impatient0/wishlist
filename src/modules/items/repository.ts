import type Database from 'better-sqlite3';
import { ItemReservedError, NotFoundError, ValidationError } from '../../lib/errors.js';

export type ItemImageKind = 'upload' | 'url';

export interface ItemRecord {
  id: string;
  name: string;
  description: string;
  link: string | null;
  priceMinor: number | null;
  priceCurrency: string | null;
  imageKind: ItemImageKind | null;
  imageValue: string | null;
  tags: string[];
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListItemsFilters {
  includeArchived: boolean;
  tag?: string;
  search?: string;
}

export interface CreateItemRecordInput {
  id: string;
  name: string;
  description: string;
  link: string | null;
  priceMinor: number | null;
  priceCurrency: string | null;
  imageKind: ItemImageKind | null;
  imageValue: string | null;
  tags: string[];
  nowIso: string;
}

export interface UpdateItemRecordInput {
  name?: string;
  description?: string;
  link?: string | null;
  priceMinor?: number | null;
  priceCurrency?: string | null;
  imageKind?: ItemImageKind | null;
  imageValue?: string | null;
  tags?: string[];
  nowIso: string;
}

export interface ImageChangeResult {
  item: ItemRecord;
  previousImageKind: ItemImageKind | null;
  previousImageValue: string | null;
}

export interface DeletedItemRecord {
  id: string;
  imageKind: ItemImageKind | null;
  imageValue: string | null;
}

interface ItemRow {
  id: string;
  name: string;
  description: string;
  link: string | null;
  price_minor: number | null;
  price_currency: string | null;
  image_kind: ItemImageKind | null;
  image_value: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ItemImageRow {
  id: string;
  image_kind: ItemImageKind | null;
  image_value: string | null;
}

interface TagRow {
  item_id: string;
  tag: string;
}

// Explicitly exclude any reservation or visitor join for owner spoiler protection (ADR 0004).
const ITEM_COLUMNS =
  'id, name, description, link, price_minor, price_currency, image_kind, image_value, archived_at, created_at, updated_at';

const ISO_CURRENCY_PATTERN = /^[A-Z]{3}$/;

function assertPricePairing(priceMinor: number | null, priceCurrency: string | null): void {
  if ((priceMinor === null) !== (priceCurrency === null)) {
    throw new ValidationError('priceMinor and priceCurrency must both be set or both be null');
  }
  if (priceMinor !== null && (!Number.isSafeInteger(priceMinor) || priceMinor < 0)) {
    throw new ValidationError('priceMinor must be a non-negative integer');
  }
  if (priceCurrency !== null && !ISO_CURRENCY_PATTERN.test(priceCurrency)) {
    throw new ValidationError('priceCurrency must be a 3-letter uppercase ISO currency code');
  }
}

function mapRow(row: ItemRow, tags: string[]): ItemRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    link: row.link,
    priceMinor: row.price_minor,
    priceCurrency: row.price_currency,
    imageKind: row.image_kind,
    imageValue: row.image_value,
    tags,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Parameterized SQL repository for items and item_tags (ADRs 0002, 0003 & 0004).
export class ItemsRepository {
  constructor(private readonly db: Database.Database) {}

  list(filters: ListItemsFilters): ItemRecord[] {
    const conditions: string[] = [];
    const params: string[] = [];

    if (!filters.includeArchived) {
      conditions.push('i.archived_at IS NULL');
    }

    if (filters.tag !== undefined) {
      conditions.push(
        'EXISTS (SELECT 1 FROM item_tags filter_t WHERE filter_t.item_id = i.id AND filter_t.tag = ?)',
      );
      params.push(filters.tag);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT ${ITEM_COLUMNS}
         FROM items i
         ${whereClause}
         ORDER BY i.created_at DESC, i.id ASC`,
      )
      .all(...params) as ItemRow[];

    if (rows.length === 0) {
      return [];
    }

    // Apply search in JS because SQLite LIKE/LOWER are ASCII-only and do not fold Cyrillic.
    const needle = filters.search?.trim().toLowerCase();
    const matchedRows =
      needle !== undefined && needle.length > 0
        ? rows.filter(
            (row) =>
              row.name.toLowerCase().includes(needle) ||
              row.description.toLowerCase().includes(needle),
          )
        : rows;

    if (matchedRows.length === 0) {
      return [];
    }

    const tagsByItemId = new Map<string, string[]>();
    for (const row of matchedRows) {
      tagsByItemId.set(row.id, []);
    }

    const tagRows = this.db
      .prepare(`SELECT item_id, tag FROM item_tags ORDER BY tag ASC`)
      .all() as TagRow[];
    for (const tagRow of tagRows) {
      const target = tagsByItemId.get(tagRow.item_id);
      if (target !== undefined) {
        target.push(tagRow.tag);
      }
    }

    return matchedRows.map((row) => mapRow(row, tagsByItemId.get(row.id) ?? []));
  }

  findById(id: string): ItemRecord | null {
    const row = this.db
      .prepare(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = ?`)
      .get(id) as ItemRow | undefined;

    if (row === undefined) {
      return null;
    }

    return mapRow(row, this.loadTagsForItem(id));
  }

  findMissingItemIds(ids: readonly string[]): string[] {
    if (ids.length === 0) {
      return [];
    }

    const uniqueIds = [...new Set(ids)];
    const found = new Set<string>();
    const chunkSize = 500;
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = this.db
        .prepare(`SELECT id FROM items WHERE id IN (${placeholders})`)
        .all(...chunk) as Array<{ id: string }>;
      for (const row of rows) {
        found.add(row.id);
      }
    }

    return uniqueIds.filter((id) => !found.has(id));
  }

  create(input: CreateItemRecordInput): ItemRecord {
    assertPricePairing(input.priceMinor, input.priceCurrency);

    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO items (
             id, name, description, link, price_minor, price_currency,
             image_kind, image_value, archived_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        )
        .run(
          input.id,
          input.name,
          input.description,
          input.link,
          input.priceMinor,
          input.priceCurrency,
          input.imageKind,
          input.imageValue,
          input.nowIso,
          input.nowIso,
        );

      this.insertTags(input.id, input.tags);
    });

    tx();

    return {
      id: input.id,
      name: input.name,
      description: input.description,
      link: input.link,
      priceMinor: input.priceMinor,
      priceCurrency: input.priceCurrency,
      imageKind: input.imageKind,
      imageValue: input.imageValue,
      tags: [...input.tags],
      archivedAt: null,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };
  }

  update(id: string, input: UpdateItemRecordInput): ImageChangeResult | null {
    const tx = this.db.transaction((): ImageChangeResult | null => {
      const existing = this.db
        .prepare(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = ?`)
        .get(id) as ItemRow | undefined;

      if (existing === undefined) {
        return null;
      }

      const name = input.name ?? existing.name;
      const description = input.description ?? existing.description;
      const link = input.link !== undefined ? input.link : existing.link;
      const priceMinor = input.priceMinor !== undefined ? input.priceMinor : existing.price_minor;
      const priceCurrency =
        input.priceCurrency !== undefined ? input.priceCurrency : existing.price_currency;
      const imageKind = input.imageKind !== undefined ? input.imageKind : existing.image_kind;
      const imageValue = input.imageValue !== undefined ? input.imageValue : existing.image_value;

      assertPricePairing(priceMinor, priceCurrency);

      this.db
        .prepare(
          `UPDATE items
           SET name = ?, description = ?, link = ?, price_minor = ?, price_currency = ?,
               image_kind = ?, image_value = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          name,
          description,
          link,
          priceMinor,
          priceCurrency,
          imageKind,
          imageValue,
          input.nowIso,
          id,
        );

      let tags: string[];
      if (input.tags !== undefined) {
        this.db.prepare(`DELETE FROM item_tags WHERE item_id = ?`).run(id);
        this.insertTags(id, input.tags);
        tags = [...input.tags];
      } else {
        tags = this.loadTagsForItem(id);
      }

      return {
        item: {
          id: existing.id,
          name,
          description,
          link,
          priceMinor,
          priceCurrency,
          imageKind,
          imageValue,
          tags,
          archivedAt: existing.archived_at,
          createdAt: existing.created_at,
          updatedAt: input.nowIso,
        },
        previousImageKind: existing.image_kind,
        previousImageValue: existing.image_value,
      };
    });

    return tx();
  }

  archive(id: string, nowIso: string): ItemRecord | null {
    const tx = this.db.transaction((): ItemRecord | null => {
      const existing = this.db
        .prepare(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = ?`)
        .get(id) as ItemRow | undefined;

      if (existing === undefined) {
        return null;
      }

      const tags = this.loadTagsForItem(id);
      if (existing.archived_at !== null) {
        return mapRow(existing, tags);
      }

      this.db
        .prepare(`UPDATE items SET archived_at = ?, updated_at = ? WHERE id = ?`)
        .run(nowIso, nowIso, id);

      return mapRow({ ...existing, archived_at: nowIso, updated_at: nowIso }, tags);
    });

    return tx();
  }

  restore(id: string, nowIso: string): ItemRecord | null {
    const tx = this.db.transaction((): ItemRecord | null => {
      const existing = this.db
        .prepare(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = ?`)
        .get(id) as ItemRow | undefined;

      if (existing === undefined) {
        return null;
      }

      const tags = this.loadTagsForItem(id);
      if (existing.archived_at === null) {
        return mapRow(existing, tags);
      }

      this.db
        .prepare(`UPDATE items SET archived_at = NULL, updated_at = ? WHERE id = ?`)
        .run(nowIso, id);

      return mapRow({ ...existing, archived_at: null, updated_at: nowIso }, tags);
    });

    return tx();
  }

  // ADR 0004: check reservations inside BEGIN IMMEDIATE; refuse deletion unless force === true.
  deleteById(id: string, options: { force: boolean }): DeletedItemRecord {
    const tx = this.db.transaction((): DeletedItemRecord => {
      const existing = this.db
        .prepare(`SELECT id, image_kind, image_value FROM items WHERE id = ?`)
        .get(id) as ItemImageRow | undefined;

      if (existing === undefined) {
        throw new NotFoundError('Item not found');
      }

      if (!options.force) {
        const reserved = this.db
          .prepare(`SELECT 1 AS reserved FROM reservations WHERE item_id = ?`)
          .get(id) as { reserved: number } | undefined;
        if (reserved !== undefined) {
          throw new ItemReservedError();
        }
      }

      this.db.prepare(`DELETE FROM items WHERE id = ?`).run(id);

      return {
        id: existing.id,
        imageKind: existing.image_kind,
        imageValue: existing.image_value,
      };
    });

    return tx.immediate();
  }

  private loadTagsForItem(id: string): string[] {
    const rows = this.db
      .prepare(`SELECT tag FROM item_tags WHERE item_id = ? ORDER BY tag ASC`)
      .all(id) as Array<{ tag: string }>;
    return rows.map((row) => row.tag);
  }

  private insertTags(itemId: string, tags: string[]): void {
    if (tags.length === 0) {
      return;
    }
    const stmt = this.db.prepare(`INSERT INTO item_tags (item_id, tag) VALUES (?, ?)`);
    for (const tag of tags) {
      stmt.run(itemId, tag);
    }
  }
}
