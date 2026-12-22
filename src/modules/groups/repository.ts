import type Database from 'better-sqlite3';
import { ValidationError } from '../../lib/errors.js';
import {
  assertImageAnalysisInvariants,
  assertImageDimensionsPairing,
  type ItemImageKind,
} from '../items/repository.js';

export interface GroupRecord {
  id: string;
  name: string;
  description: string;
  coverItemId: string | null;
  coverImageKind: ItemImageKind | null;
  coverImageValue: string | null;
  coverImageWidth: number | null;
  coverImageHeight: number | null;
  coverImageBgColor: string | null;
  coverImageContentLeft: number | null;
  coverImageContentTop: number | null;
  coverImageContentRight: number | null;
  coverImageContentBottom: number | null;
  coverImageAnalyzedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateGroupRecordInput {
  id: string;
  name: string;
  description: string;
  coverItemId: string | null;
  coverImageKind: ItemImageKind | null;
  coverImageValue: string | null;
  coverImageWidth: number | null;
  coverImageHeight: number | null;
  coverImageBgColor: string | null;
  coverImageContentLeft: number | null;
  coverImageContentTop: number | null;
  coverImageContentRight: number | null;
  coverImageContentBottom: number | null;
  coverImageAnalyzedAt: string | null;
  nowIso: string;
}

export interface UpdateGroupRecordInput {
  name?: string;
  description?: string;
  coverItemId?: string | null;
  coverImageKind?: ItemImageKind | null;
  coverImageValue?: string | null;
  coverImageWidth?: number | null;
  coverImageHeight?: number | null;
  coverImageBgColor?: string | null;
  coverImageContentLeft?: number | null;
  coverImageContentTop?: number | null;
  coverImageContentRight?: number | null;
  coverImageContentBottom?: number | null;
  coverImageAnalyzedAt?: string | null;
  nowIso: string;
}

export interface GroupCoverChangeResult {
  group: GroupRecord;
  previousCoverImageKind: ItemImageKind | null;
  previousCoverImageValue: string | null;
}

export interface DeletedGroupRecord {
  id: string;
  coverImageKind: ItemImageKind | null;
  coverImageValue: string | null;
}

interface GroupRow {
  id: string;
  name: string;
  description: string;
  cover_item_id: string | null;
  cover_image_kind: ItemImageKind | null;
  cover_image_value: string | null;
  cover_image_width: number | null;
  cover_image_height: number | null;
  cover_image_bg_color: string | null;
  cover_image_content_left: number | null;
  cover_image_content_top: number | null;
  cover_image_content_right: number | null;
  cover_image_content_bottom: number | null;
  cover_image_analyzed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface GroupCoverRow {
  id: string;
  cover_image_kind: ItemImageKind | null;
  cover_image_value: string | null;
}

// Explicitly exclude any reservation or visitor join for owner spoiler protection (ADR 0004 & ADR 0009).
const GROUP_COLUMNS =
  'id, name, description, cover_item_id, cover_image_kind, cover_image_value, cover_image_width, cover_image_height, cover_image_bg_color, cover_image_content_left, cover_image_content_top, cover_image_content_right, cover_image_content_bottom, cover_image_analyzed_at, created_at, updated_at';

function assertGroupCoverInvariants(
  coverItemId: string | null,
  coverImageKind: ItemImageKind | null,
  coverImageValue: string | null,
  coverImageWidth: number | null,
  coverImageHeight: number | null,
  coverImageBgColor: string | null,
  coverImageContentLeft: number | null,
  coverImageContentTop: number | null,
  coverImageContentRight: number | null,
  coverImageContentBottom: number | null,
  coverImageAnalyzedAt: string | null,
): void {
  if ((coverImageKind === null) !== (coverImageValue === null)) {
    throw new ValidationError('coverImageKind and coverImageValue must both be set or both be null');
  }
  if (coverImageKind !== null && coverImageKind !== 'upload' && coverImageKind !== 'url') {
    throw new ValidationError('coverImageKind must be "upload" or "url"');
  }
  if (coverItemId !== null && coverImageKind !== null) {
    throw new ValidationError('Cannot set both coverItemId and coverImage');
  }
  assertImageDimensionsPairing(coverImageKind, coverImageWidth, coverImageHeight);
  assertImageAnalysisInvariants(
    coverImageKind,
    coverImageBgColor,
    coverImageContentLeft,
    coverImageContentTop,
    coverImageContentRight,
    coverImageContentBottom,
    coverImageAnalyzedAt,
  );
}

function mapRow(row: GroupRow): GroupRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    coverItemId: row.cover_item_id,
    coverImageKind: row.cover_image_kind,
    coverImageValue: row.cover_image_value,
    coverImageWidth: row.cover_image_width,
    coverImageHeight: row.cover_image_height,
    coverImageBgColor: row.cover_image_bg_color,
    coverImageContentLeft: row.cover_image_content_left,
    coverImageContentTop: row.cover_image_content_top,
    coverImageContentRight: row.cover_image_content_right,
    coverImageContentBottom: row.cover_image_content_bottom,
    coverImageAnalyzedAt: row.cover_image_analyzed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Parameterized SQL repository owning only the item_groups table (ADRs 0002 & 0009).
export class GroupsRepository {
  constructor(private readonly db: Database.Database) {}

  runImmediate<T>(fn: () => T): T {
    return this.db.transaction(fn).immediate();
  }

  exists(id: string): boolean {
    const row = this.db
      .prepare(`SELECT 1 AS found FROM item_groups WHERE id = ?`)
      .get(id) as { found: number } | undefined;
    return row !== undefined;
  }

  list(): GroupRecord[] {
    const rows = this.db
      .prepare(`SELECT ${GROUP_COLUMNS} FROM item_groups ORDER BY created_at DESC, id ASC`)
      .all() as GroupRow[];
    return rows.map(mapRow);
  }

  findById(id: string): GroupRecord | null {
    const row = this.db
      .prepare(`SELECT ${GROUP_COLUMNS} FROM item_groups WHERE id = ?`)
      .get(id) as GroupRow | undefined;
    return row !== undefined ? mapRow(row) : null;
  }

  create(input: CreateGroupRecordInput): GroupRecord {
    assertGroupCoverInvariants(
      input.coverItemId,
      input.coverImageKind,
      input.coverImageValue,
      input.coverImageWidth,
      input.coverImageHeight,
      input.coverImageBgColor,
      input.coverImageContentLeft,
      input.coverImageContentTop,
      input.coverImageContentRight,
      input.coverImageContentBottom,
      input.coverImageAnalyzedAt,
    );

    this.db
      .prepare(
        `INSERT INTO item_groups (
           id, name, description, cover_item_id,
           cover_image_kind, cover_image_value, cover_image_width, cover_image_height,
           cover_image_bg_color, cover_image_content_left, cover_image_content_top,
           cover_image_content_right, cover_image_content_bottom, cover_image_analyzed_at,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.name,
        input.description,
        input.coverItemId,
        input.coverImageKind,
        input.coverImageValue,
        input.coverImageWidth,
        input.coverImageHeight,
        input.coverImageBgColor,
        input.coverImageContentLeft,
        input.coverImageContentTop,
        input.coverImageContentRight,
        input.coverImageContentBottom,
        input.coverImageAnalyzedAt,
        input.nowIso,
        input.nowIso,
      );

    return {
      id: input.id,
      name: input.name,
      description: input.description,
      coverItemId: input.coverItemId,
      coverImageKind: input.coverImageKind,
      coverImageValue: input.coverImageValue,
      coverImageWidth: input.coverImageWidth,
      coverImageHeight: input.coverImageHeight,
      coverImageBgColor: input.coverImageBgColor,
      coverImageContentLeft: input.coverImageContentLeft,
      coverImageContentTop: input.coverImageContentTop,
      coverImageContentRight: input.coverImageContentRight,
      coverImageContentBottom: input.coverImageContentBottom,
      coverImageAnalyzedAt: input.coverImageAnalyzedAt,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };
  }

  update(id: string, input: UpdateGroupRecordInput): GroupCoverChangeResult | null {
    const tx = this.db.transaction((): GroupCoverChangeResult | null => {
      const existing = this.db
        .prepare(`SELECT ${GROUP_COLUMNS} FROM item_groups WHERE id = ?`)
        .get(id) as GroupRow | undefined;

      if (existing === undefined) {
        return null;
      }

      const name = input.name ?? existing.name;
      const description = input.description ?? existing.description;
      const coverItemId =
        input.coverItemId !== undefined ? input.coverItemId : existing.cover_item_id;
      const coverImageKind =
        input.coverImageKind !== undefined ? input.coverImageKind : existing.cover_image_kind;
      const coverImageValue =
        input.coverImageValue !== undefined ? input.coverImageValue : existing.cover_image_value;
      const coverImageWidth =
        input.coverImageWidth !== undefined ? input.coverImageWidth : existing.cover_image_width;
      const coverImageHeight =
        input.coverImageHeight !== undefined ? input.coverImageHeight : existing.cover_image_height;
      const coverImageBgColor =
        input.coverImageBgColor !== undefined
          ? input.coverImageBgColor
          : existing.cover_image_bg_color;
      const coverImageContentLeft =
        input.coverImageContentLeft !== undefined
          ? input.coverImageContentLeft
          : existing.cover_image_content_left;
      const coverImageContentTop =
        input.coverImageContentTop !== undefined
          ? input.coverImageContentTop
          : existing.cover_image_content_top;
      const coverImageContentRight =
        input.coverImageContentRight !== undefined
          ? input.coverImageContentRight
          : existing.cover_image_content_right;
      const coverImageContentBottom =
        input.coverImageContentBottom !== undefined
          ? input.coverImageContentBottom
          : existing.cover_image_content_bottom;
      const coverImageAnalyzedAt =
        input.coverImageAnalyzedAt !== undefined
          ? input.coverImageAnalyzedAt
          : existing.cover_image_analyzed_at;

      assertGroupCoverInvariants(
        coverItemId,
        coverImageKind,
        coverImageValue,
        coverImageWidth,
        coverImageHeight,
        coverImageBgColor,
        coverImageContentLeft,
        coverImageContentTop,
        coverImageContentRight,
        coverImageContentBottom,
        coverImageAnalyzedAt,
      );

      this.db
        .prepare(
          `UPDATE item_groups
           SET name = ?, description = ?, cover_item_id = ?,
               cover_image_kind = ?, cover_image_value = ?,
               cover_image_width = ?, cover_image_height = ?,
               cover_image_bg_color = ?, cover_image_content_left = ?, cover_image_content_top = ?,
               cover_image_content_right = ?, cover_image_content_bottom = ?,
               cover_image_analyzed_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          name,
          description,
          coverItemId,
          coverImageKind,
          coverImageValue,
          coverImageWidth,
          coverImageHeight,
          coverImageBgColor,
          coverImageContentLeft,
          coverImageContentTop,
          coverImageContentRight,
          coverImageContentBottom,
          coverImageAnalyzedAt,
          input.nowIso,
          id,
        );

      return {
        group: {
          id: existing.id,
          name,
          description,
          coverItemId,
          coverImageKind,
          coverImageValue,
          coverImageWidth,
          coverImageHeight,
          coverImageBgColor,
          coverImageContentLeft,
          coverImageContentTop,
          coverImageContentRight,
          coverImageContentBottom,
          coverImageAnalyzedAt,
          createdAt: existing.created_at,
          updatedAt: input.nowIso,
        },
        previousCoverImageKind: existing.cover_image_kind,
        previousCoverImageValue: existing.cover_image_value,
      };
    });

    return tx();
  }

  // ADR 0009: clear cover_item_id when the referenced item leaves the group.
  clearCoverItemIfMatches(groupId: string, itemId: string, nowIso: string): boolean {
    const result = this.db
      .prepare(
        `UPDATE item_groups
         SET cover_item_id = NULL, updated_at = ?
         WHERE id = ? AND cover_item_id = ?`,
      )
      .run(nowIso, groupId, itemId);
    return result.changes > 0;
  }

  deleteById(id: string): DeletedGroupRecord | null {
    const tx = this.db.transaction((): DeletedGroupRecord | null => {
      const existing = this.db
        .prepare(`SELECT id, cover_image_kind, cover_image_value FROM item_groups WHERE id = ?`)
        .get(id) as GroupCoverRow | undefined;

      if (existing === undefined) {
        return null;
      }

      this.db.prepare(`DELETE FROM item_groups WHERE id = ?`).run(id);
      return {
        id: existing.id,
        coverImageKind: existing.cover_image_kind,
        coverImageValue: existing.cover_image_value,
      };
    });

    return tx();
  }
}
