import type Database from 'better-sqlite3';
import {
  GroupReservationConflictError,
  ItemReservedError,
  NotFoundError,
  ValidationError,
} from '../../lib/errors.js';
import { ISO_CURRENCY_PATTERN } from '../../lib/money.js';
import { HEX_COLOR_PATTERN, type ImageContentBoxDto } from './schemas.js';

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
  imageWidth: number | null;
  imageHeight: number | null;
  imageBgColor: string | null;
  imageContentLeft: number | null;
  imageContentTop: number | null;
  imageContentRight: number | null;
  imageContentBottom: number | null;
  imageAnalyzedAt: string | null;
  groupId: string | null;
  tags: string[];
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ItemsRepositoryHooks {
  // Called synchronously inside BEGIN IMMEDIATE so cross-module checks serialize atomically (ADRs 0002, 0004 & 0009).
  isItemReserved(itemId: string): boolean;
  countReservedItems(itemIds: readonly string[]): number;
  groupExists(groupId: string): boolean;
  clearGroupCoverItemIfMatches(groupId: string, itemId: string, nowIso: string): boolean;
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
  imageWidth: number | null;
  imageHeight: number | null;
  imageBgColor: string | null;
  imageContentLeft: number | null;
  imageContentTop: number | null;
  imageContentRight: number | null;
  imageContentBottom: number | null;
  imageAnalyzedAt: string | null;
  groupId: string | null;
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
  imageWidth?: number | null;
  imageHeight?: number | null;
  imageBgColor?: string | null;
  imageContentLeft?: number | null;
  imageContentTop?: number | null;
  imageContentRight?: number | null;
  imageContentBottom?: number | null;
  imageAnalyzedAt?: string | null;
  groupId?: string | null;
  tags?: string[];
  nowIso: string;
}

export interface UploadPendingMetadataRow {
  id: string;
  imageValue: string;
}

export interface PersistedImageAnalysis {
  bgColor: string | null;
  contentBox: ImageContentBoxDto | null;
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
  image_width: number | null;
  image_height: number | null;
  image_bg_color: string | null;
  image_content_left: number | null;
  image_content_top: number | null;
  image_content_right: number | null;
  image_content_bottom: number | null;
  image_analyzed_at: string | null;
  group_id: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ItemGroupRow {
  id: string;
  group_id: string;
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
  'id, name, description, link, price_minor, price_currency, image_kind, image_value, image_width, image_height, image_bg_color, image_content_left, image_content_top, image_content_right, image_content_bottom, image_analyzed_at, group_id, archived_at, created_at, updated_at';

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

// ADR 0003: image_width and image_height are paired positive integers persisted only on local uploads.
export function assertImageDimensionsPairing(
  imageKind: ItemImageKind | null,
  imageWidth: number | null,
  imageHeight: number | null,
): void {
  if ((imageWidth === null) !== (imageHeight === null)) {
    throw new ValidationError('imageWidth and imageHeight must both be set or both be null');
  }
  if (imageWidth !== null && imageHeight !== null) {
    if (
      !Number.isSafeInteger(imageWidth) ||
      imageWidth <= 0 ||
      !Number.isSafeInteger(imageHeight) ||
      imageHeight <= 0
    ) {
      throw new ValidationError('imageWidth and imageHeight must be positive integers');
    }
    if (imageKind !== 'upload') {
      throw new ValidationError('imageWidth and imageHeight may only be set for uploaded images');
    }
  }
}

// ADR 0003: image_bg_color (#RRGGBB uppercase), normalized content box (all-or-none, left<right, top<bottom), and image_analyzed_at are persisted only on local uploads.
export function assertImageAnalysisInvariants(
  imageKind: ItemImageKind | null,
  imageBgColor: string | null,
  left: number | null,
  top: number | null,
  right: number | null,
  bottom: number | null,
  imageAnalyzedAt: string | null,
): void {
  const nonNullCount = [left, top, right, bottom].filter((value) => value !== null).length;
  if (nonNullCount !== 0 && nonNullCount !== 4) {
    throw new ValidationError(
      'imageContentLeft, imageContentTop, imageContentRight, and imageContentBottom must all be set or all be null',
    );
  }
  if (nonNullCount === 4) {
    const l = left!;
    const t = top!;
    const r = right!;
    const b = bottom!;
    if (
      !Number.isFinite(l) ||
      !Number.isFinite(t) ||
      !Number.isFinite(r) ||
      !Number.isFinite(b) ||
      l < 0 ||
      l >= 1 ||
      t < 0 ||
      t >= 1 ||
      r <= 0 ||
      r > 1 ||
      b <= 0 ||
      b > 1 ||
      l >= r ||
      t >= b
    ) {
      throw new ValidationError(
        'image content box must be finite values in [0, 1] with left < right and top < bottom',
      );
    }
    if (imageKind !== 'upload') {
      throw new ValidationError('image content box may only be set for uploaded images');
    }
  }
  if (imageBgColor !== null) {
    if (!HEX_COLOR_PATTERN.test(imageBgColor)) {
      throw new ValidationError('imageBgColor must be an uppercase #RRGGBB hex string');
    }
    if (imageKind !== 'upload') {
      throw new ValidationError('imageBgColor may only be set for uploaded images');
    }
  }
  if (imageAnalyzedAt !== null && imageKind !== 'upload') {
    throw new ValidationError('imageAnalyzedAt may only be set for uploaded images');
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
    imageWidth: row.image_width,
    imageHeight: row.image_height,
    imageBgColor: row.image_bg_color,
    imageContentLeft: row.image_content_left,
    imageContentTop: row.image_content_top,
    imageContentRight: row.image_content_right,
    imageContentBottom: row.image_content_bottom,
    imageAnalyzedAt: row.image_analyzed_at,
    groupId: row.group_id,
    tags,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Parameterized SQL repository for items and item_tags (ADRs 0002, 0003, 0004 & 0009).
export class ItemsRepository {
  constructor(
    private readonly db: Database.Database,
    private readonly hooks: ItemsRepositoryHooks,
  ) {}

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

  listItemIdsByGroupId(groupId: string): string[] {
    const rows = this.db
      .prepare(`SELECT id FROM items WHERE group_id = ? ORDER BY id ASC`)
      .all(groupId) as Array<{ id: string }>;
    return rows.map((row) => row.id);
  }

  listAllItemIdsByGroup(): Map<string, string[]> {
    const rows = this.db
      .prepare(`SELECT id, group_id FROM items WHERE group_id IS NOT NULL ORDER BY id ASC`)
      .all() as ItemGroupRow[];
    const itemIdsByGroup = new Map<string, string[]>();
    for (const row of rows) {
      const existing = itemIdsByGroup.get(row.group_id);
      if (existing !== undefined) {
        existing.push(row.id);
      } else {
        itemIdsByGroup.set(row.group_id, [row.id]);
      }
    }
    return itemIdsByGroup;
  }

  findGroupIdsByItemIds(itemIds: readonly string[]): Map<string, string> {
    const groupByItemId = new Map<string, string>();
    if (itemIds.length === 0) {
      return groupByItemId;
    }

    const uniqueIds = [...new Set(itemIds)];
    const chunkSize = 500;
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = this.db
        .prepare(
          `SELECT id, group_id
           FROM items
           WHERE id IN (${placeholders}) AND group_id IS NOT NULL`,
        )
        .all(...chunk) as ItemGroupRow[];
      for (const row of rows) {
        groupByItemId.set(row.id, row.group_id);
      }
    }

    return groupByItemId;
  }

  // Caller must invoke inside BEGIN IMMEDIATE after verifying item existence and reservation exclusivity (ADR 0009).
  replaceGroupMembers(groupId: string, itemIds: readonly string[], nowIso: string): void {
    const tx = this.db.transaction(() => {
      const currentMembers = this.listItemIdsByGroupId(groupId);
      const currentMemberSet = new Set(currentMembers);
      const targetSet = new Set(itemIds);

      const detachStmt = this.db.prepare(
        `UPDATE items SET group_id = NULL, updated_at = ? WHERE id = ?`,
      );
      for (const memberId of currentMembers) {
        if (!targetSet.has(memberId)) {
          detachStmt.run(nowIso, memberId);
        }
      }

      const attachStmt = this.db.prepare(
        `UPDATE items SET group_id = ?, updated_at = ? WHERE id = ?`,
      );
      for (const itemId of targetSet) {
        if (!currentMemberSet.has(itemId)) {
          attachStmt.run(groupId, nowIso, itemId);
        }
      }
    });

    tx();
  }

  create(input: CreateItemRecordInput): ItemRecord {
    assertPricePairing(input.priceMinor, input.priceCurrency);
    assertImageDimensionsPairing(input.imageKind, input.imageWidth, input.imageHeight);
    assertImageAnalysisInvariants(
      input.imageKind,
      input.imageBgColor,
      input.imageContentLeft,
      input.imageContentTop,
      input.imageContentRight,
      input.imageContentBottom,
      input.imageAnalyzedAt,
    );
    if (input.groupId !== null && input.groupId.trim().length === 0) {
      throw new ValidationError('groupId must be a non-empty string or null');
    }

    const tx = this.db.transaction(() => {
      if (input.groupId !== null && !this.hooks.groupExists(input.groupId)) {
        throw new ValidationError('Unknown groupId');
      }

      this.db
        .prepare(
          `INSERT INTO items (
             id, name, description, link, price_minor, price_currency,
             image_kind, image_value, image_width, image_height,
             image_bg_color, image_content_left, image_content_top,
             image_content_right, image_content_bottom, image_analyzed_at,
             group_id, archived_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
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
          input.imageWidth,
          input.imageHeight,
          input.imageBgColor,
          input.imageContentLeft,
          input.imageContentTop,
          input.imageContentRight,
          input.imageContentBottom,
          input.imageAnalyzedAt,
          input.groupId,
          input.nowIso,
          input.nowIso,
        );

      this.insertTags(input.id, input.tags);

      if (input.groupId !== null) {
        const memberIds = this.listItemIdsByGroupId(input.groupId);
        if (this.hooks.countReservedItems(memberIds) >= 2) {
          throw new GroupReservationConflictError();
        }
      }
    });

    tx.immediate();

    return {
      id: input.id,
      name: input.name,
      description: input.description,
      link: input.link,
      priceMinor: input.priceMinor,
      priceCurrency: input.priceCurrency,
      imageKind: input.imageKind,
      imageValue: input.imageValue,
      imageWidth: input.imageWidth,
      imageHeight: input.imageHeight,
      imageBgColor: input.imageBgColor,
      imageContentLeft: input.imageContentLeft,
      imageContentTop: input.imageContentTop,
      imageContentRight: input.imageContentRight,
      imageContentBottom: input.imageContentBottom,
      imageAnalyzedAt: input.imageAnalyzedAt,
      groupId: input.groupId,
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
      const imageWidth = input.imageWidth !== undefined ? input.imageWidth : existing.image_width;
      const imageHeight =
        input.imageHeight !== undefined ? input.imageHeight : existing.image_height;
      const imageBgColor =
        input.imageBgColor !== undefined ? input.imageBgColor : existing.image_bg_color;
      const imageContentLeft =
        input.imageContentLeft !== undefined
          ? input.imageContentLeft
          : existing.image_content_left;
      const imageContentTop =
        input.imageContentTop !== undefined ? input.imageContentTop : existing.image_content_top;
      const imageContentRight =
        input.imageContentRight !== undefined
          ? input.imageContentRight
          : existing.image_content_right;
      const imageContentBottom =
        input.imageContentBottom !== undefined
          ? input.imageContentBottom
          : existing.image_content_bottom;
      const imageAnalyzedAt =
        input.imageAnalyzedAt !== undefined ? input.imageAnalyzedAt : existing.image_analyzed_at;
      const groupId = input.groupId !== undefined ? input.groupId : existing.group_id;

      assertPricePairing(priceMinor, priceCurrency);
      assertImageDimensionsPairing(imageKind, imageWidth, imageHeight);
      assertImageAnalysisInvariants(
        imageKind,
        imageBgColor,
        imageContentLeft,
        imageContentTop,
        imageContentRight,
        imageContentBottom,
        imageAnalyzedAt,
      );
      if (groupId !== null && groupId.trim().length === 0) {
        throw new ValidationError('groupId must be a non-empty string or null');
      }

      const groupChanged = groupId !== existing.group_id;
      if (groupChanged && groupId !== null) {
        if (!this.hooks.groupExists(groupId)) {
          throw new ValidationError('Unknown groupId');
        }
        // ADR 0009: enforce at-most-one reservation per group inside BEGIN IMMEDIATE.
        const memberIds = [...new Set([...this.listItemIdsByGroupId(groupId), id])];
        if (this.hooks.countReservedItems(memberIds) >= 2) {
          throw new GroupReservationConflictError();
        }
      }

      this.db
        .prepare(
          `UPDATE items
           SET name = ?, description = ?, link = ?, price_minor = ?, price_currency = ?,
               image_kind = ?, image_value = ?, image_width = ?, image_height = ?,
               image_bg_color = ?, image_content_left = ?, image_content_top = ?,
               image_content_right = ?, image_content_bottom = ?, image_analyzed_at = ?,
               group_id = ?, updated_at = ?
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
          imageWidth,
          imageHeight,
          imageBgColor,
          imageContentLeft,
          imageContentTop,
          imageContentRight,
          imageContentBottom,
          imageAnalyzedAt,
          groupId,
          input.nowIso,
          id,
        );

      // ADR 0009: clear cover_item_id on the former group when its cover item leaves.
      if (groupChanged && existing.group_id !== null) {
        this.hooks.clearGroupCoverItemIfMatches(existing.group_id, id, input.nowIso);
      }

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
          imageWidth,
          imageHeight,
          imageBgColor,
          imageContentLeft,
          imageContentTop,
          imageContentRight,
          imageContentBottom,
          imageAnalyzedAt,
          groupId,
          tags,
          archivedAt: existing.archived_at,
          createdAt: existing.created_at,
          updatedAt: input.nowIso,
        },
        previousImageKind: existing.image_kind,
        previousImageValue: existing.image_value,
      };
    });

    return tx.immediate();
  }

  // ADR 0003: list uploaded items whose pixel dimensions have not yet been backfilled.
  listUploadsMissingDimensions(): UploadPendingMetadataRow[] {
    const rows = this.db
      .prepare(
        `SELECT id, image_value
         FROM items
         WHERE image_kind = 'upload'
           AND image_value IS NOT NULL
           AND (image_width IS NULL OR image_height IS NULL)
         ORDER BY created_at DESC, id ASC`,
      )
      .all() as Array<{ id: string; image_value: string }>;
    return rows.map((row) => ({ id: row.id, imageValue: row.image_value }));
  }

  // ADR 0003: idempotently populate image_width/image_height for a legacy upload without altering updated_at.
  setImageDimensions(id: string, imageValue: string, width: number, height: number): boolean {
    assertImageDimensionsPairing('upload', width, height);
    const result = this.db
      .prepare(
        `UPDATE items
         SET image_width = ?, image_height = ?
         WHERE id = ?
           AND image_kind = 'upload'
           AND image_value = ?
           AND (image_width IS NULL OR image_height IS NULL)`,
      )
      .run(width, height, id, imageValue);
    return result.changes > 0;
  }

  // ADR 0003: list uploaded items whose framing/background analysis has not yet run.
  listUploadsPendingAnalysis(): UploadPendingMetadataRow[] {
    const rows = this.db
      .prepare(
        `SELECT id, image_value
         FROM items
         WHERE image_kind = 'upload'
           AND image_value IS NOT NULL
           AND image_analyzed_at IS NULL
         ORDER BY created_at DESC, id ASC`,
      )
      .all() as Array<{ id: string; image_value: string }>;
    return rows.map((row) => ({ id: row.id, imageValue: row.image_value }));
  }

  // ADR 0003: idempotently persist framing/background analysis and image_analyzed_at without altering updated_at.
  setImageAnalysis(
    id: string,
    imageValue: string,
    analysis: PersistedImageAnalysis,
    analyzedAt: string,
  ): boolean {
    const left = analysis.contentBox?.left ?? null;
    const top = analysis.contentBox?.top ?? null;
    const right = analysis.contentBox?.right ?? null;
    const bottom = analysis.contentBox?.bottom ?? null;
    assertImageAnalysisInvariants('upload', analysis.bgColor, left, top, right, bottom, analyzedAt);
    const result = this.db
      .prepare(
        `UPDATE items
         SET image_bg_color = ?,
             image_content_left = ?,
             image_content_top = ?,
             image_content_right = ?,
             image_content_bottom = ?,
             image_analyzed_at = ?
         WHERE id = ?
           AND image_kind = 'upload'
           AND image_value = ?
           AND image_analyzed_at IS NULL`,
      )
      .run(analysis.bgColor, left, top, right, bottom, analyzedAt, id, imageValue);
    return result.changes > 0;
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

  // ADRs 0002 & 0004: check reservations via injected predicate inside BEGIN IMMEDIATE; refuse deletion unless force === true.
  deleteById(id: string, options: { force: boolean }): DeletedItemRecord {
    const tx = this.db.transaction((): DeletedItemRecord => {
      const existing = this.db
        .prepare(`SELECT id, image_kind, image_value FROM items WHERE id = ?`)
        .get(id) as ItemImageRow | undefined;

      if (existing === undefined) {
        throw new NotFoundError('Item not found');
      }

      if (!options.force && this.hooks.isItemReserved(id)) {
        throw new ItemReservedError();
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
