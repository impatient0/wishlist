import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Clock } from '../../lib/clock.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { fromMinorUnits, ISO_CURRENCY_PATTERN, toMinorUnits } from '../../lib/money.js';
import {
  analyzeItemImage,
  deleteUploadedImage,
  parseImageDimensions,
  readUploadedImage,
  saveUploadedImage,
  type StoredImageFile,
} from './images.js';
import { ItemsRepository, type ItemImageKind, type ItemRecord, type ItemsRepositoryHooks } from './repository.js';
export type { ItemRecord } from './repository.js';
import type {
  AdminItemDto,
  CreateItemBody,
  DeleteItemResponse,
  ItemImageDto,
  ListItemsQuery,
  MoneyDto,
  UpdateItemBody,
} from './schemas.js';

const MAX_NAME_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 4000;
const MAX_URL_LENGTH = 2048;
const MAX_TAGS_PER_ITEM = 20;
const MAX_TAG_LENGTH = 40;
// ADR 0003: Unicode letters/digits/underscore/hyphen to support Latin and Cyrillic tags.
const TAG_PATTERN = /^[\p{L}\p{N}_-]+$/u;

export interface ItemsLogger {
  warn(obj: Record<string, unknown>, msg: string): void;
}

export interface ItemsServiceOptions {
  repository: ItemsRepository;
  clock: Clock;
  uploadsDir: string;
  logger: ItemsLogger;
}

function normalizeName(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_NAME_LENGTH) {
    throw new ValidationError(`Item name must be between 1 and ${MAX_NAME_LENGTH} characters`);
  }
  return trimmed;
}

function normalizeDescription(raw: string): string {
  if (raw.length > MAX_DESCRIPTION_LENGTH) {
    throw new ValidationError(
      `Item description must be at most ${MAX_DESCRIPTION_LENGTH} characters`,
    );
  }
  return raw;
}

function validateHttpUrl(raw: string, fieldName: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    throw new ValidationError(`${fieldName} must be a valid http:// or https:// URL`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError(`${fieldName} must be a valid http:// or https:// URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError(`${fieldName} must use http:// or https:// scheme`);
  }
  return trimmed;
}

export function normalizeNullableUrl(raw: string | null, fieldName: string): string | null {
  if (raw === null) {
    return null;
  }
  return validateHttpUrl(raw, fieldName);
}

function normalizeNullableGroupId(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new ValidationError('groupId must be a non-empty string or null');
  }
  return trimmed;
}

function normalizePrice(price: MoneyDto | null): {
  priceMinor: number | null;
  priceCurrency: string | null;
} {
  if (price === null) {
    return { priceMinor: null, priceCurrency: null };
  }
  const priceMinor = toMinorUnits(price.amount, 'price.amount');
  if (typeof price.currency !== 'string' || !ISO_CURRENCY_PATTERN.test(price.currency)) {
    throw new ValidationError('price.currency must be a 3-letter uppercase ISO currency code');
  }
  return { priceMinor, priceCurrency: price.currency };
}

export function normalizeTag(raw: string): string {
  const normalized = raw.trim().toLowerCase();
  if (
    normalized.length < 1 ||
    normalized.length > MAX_TAG_LENGTH ||
    !TAG_PATTERN.test(normalized)
  ) {
    throw new ValidationError(
      `Tags must be 1-${MAX_TAG_LENGTH} characters matching letters, digits, underscores, or hyphens`,
    );
  }
  return normalized;
}

function normalizeTags(rawTags: string[]): string[] {
  if (rawTags.length > MAX_TAGS_PER_ITEM) {
    throw new ValidationError(`At most ${MAX_TAGS_PER_ITEM} tags are allowed per item`);
  }
  const unique = new Set<string>();
  for (const rawTag of rawTags) {
    unique.add(normalizeTag(rawTag));
  }
  return [...unique].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export interface ItemImageFields {
  imageKind: ItemImageKind | null;
  imageValue: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  imageBgColor: string | null;
  imageContentLeft: number | null;
  imageContentTop: number | null;
  imageContentRight: number | null;
  imageContentBottom: number | null;
}

export function toItemImageDto(image: ItemImageFields): ItemImageDto | null {
  if (image.imageKind === null || image.imageValue === null) {
    return null;
  }
  if (image.imageKind === 'upload') {
    const contentBox =
      image.imageContentLeft !== null &&
      image.imageContentTop !== null &&
      image.imageContentRight !== null &&
      image.imageContentBottom !== null
        ? {
            left: image.imageContentLeft,
            top: image.imageContentTop,
            right: image.imageContentRight,
            bottom: image.imageContentBottom,
          }
        : null;
    return {
      kind: 'upload',
      url: `/uploads/${image.imageValue}`,
      width: image.imageWidth,
      height: image.imageHeight,
      bgColor: image.imageBgColor,
      contentBox,
    };
  }
  return {
    kind: 'url',
    url: image.imageValue,
    width: null,
    height: null,
    bgColor: null,
    contentBox: null,
  };
}

export function toAdminItemDto(item: ItemRecord): AdminItemDto {
  const price =
    item.priceMinor !== null && item.priceCurrency !== null
      ? { amount: fromMinorUnits(item.priceMinor), currency: item.priceCurrency }
      : null;

  return {
    id: item.id,
    name: item.name,
    description: item.description,
    link: item.link,
    price,
    tags: item.tags,
    image: toItemImageDto(item),
    groupId: item.groupId,
    archivedAt: item.archivedAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export class ItemsService {
  private readonly repository: ItemsRepository;
  private readonly clock: Clock;
  private readonly uploadsDir: string;
  private readonly logger: ItemsLogger;

  constructor(options: ItemsServiceOptions) {
    this.repository = options.repository;
    this.clock = options.clock;
    this.uploadsDir = options.uploadsDir;
    this.logger = options.logger;
  }

  // Best-effort post-commit/rollback cleanup so unlink errors never mask committed SQLite writes or primary errors (ADR 0003).
  private async cleanupUploadedImage(filename: string): Promise<void> {
    try {
      await deleteUploadedImage(this.uploadsDir, filename);
    } catch (err) {
      this.logger.warn({ err, filename }, 'Failed to delete orphaned uploaded image');
    }
  }

  listItems(query: ListItemsQuery): AdminItemDto[] {
    const tag = query.tag !== undefined ? normalizeTag(query.tag) : undefined;
    const records = this.repository.list({
      includeArchived: query.includeArchived === true,
      tag,
      search: query.search,
    });
    return records.map(toAdminItemDto);
  }

  // Raw non-archived records ordered by created_at DESC, id ASC for cross-module view evaluation (ADRs 0002 & 0003).
  listActiveItemRecords(): ItemRecord[] {
    return this.repository.list({ includeArchived: false });
  }

  findMissingItemIds(ids: readonly string[]): string[] {
    return this.repository.findMissingItemIds(ids);
  }

  listItemIdsByGroupId(groupId: string): string[] {
    return this.repository.listItemIdsByGroupId(groupId);
  }

  listAllItemIdsByGroup(): Map<string, string[]> {
    return this.repository.listAllItemIdsByGroup();
  }

  findGroupIdsByItemIds(itemIds: readonly string[]): Map<string, string> {
    return this.repository.findGroupIdsByItemIds(itemIds);
  }

  replaceGroupMembers(groupId: string, itemIds: readonly string[], nowIso: string): void {
    this.repository.replaceGroupMembers(groupId, itemIds, nowIso);
  }

  getItem(id: string): AdminItemDto {
    const record = this.repository.findById(id);
    if (record === null) {
      throw new NotFoundError('Item not found');
    }
    return toAdminItemDto(record);
  }

  createItem(input: CreateItemBody): AdminItemDto {
    const name = normalizeName(input.name);
    const description =
      input.description !== undefined ? normalizeDescription(input.description) : '';
    const link = input.link !== undefined ? normalizeNullableUrl(input.link, 'link') : null;
    const { priceMinor, priceCurrency } =
      input.price !== undefined
        ? normalizePrice(input.price)
        : { priceMinor: null, priceCurrency: null };
    const tags = input.tags !== undefined ? normalizeTags(input.tags) : [];
    const imageUrl =
      input.imageUrl !== undefined ? normalizeNullableUrl(input.imageUrl, 'imageUrl') : null;
    const groupId = input.groupId !== undefined ? normalizeNullableGroupId(input.groupId) : null;

    const record = this.repository.create({
      id: randomUUID(),
      name,
      description,
      link,
      priceMinor,
      priceCurrency,
      imageKind: imageUrl !== null ? 'url' : null,
      imageValue: imageUrl,
      imageWidth: null,
      imageHeight: null,
      imageBgColor: null,
      imageContentLeft: null,
      imageContentTop: null,
      imageContentRight: null,
      imageContentBottom: null,
      imageAnalyzedAt: null,
      groupId,
      tags,
      nowIso: this.clock().toISOString(),
    });

    return toAdminItemDto(record);
  }

  async updateItem(id: string, input: UpdateItemBody): Promise<AdminItemDto> {
    const name = input.name !== undefined ? normalizeName(input.name) : undefined;
    const description =
      input.description !== undefined ? normalizeDescription(input.description) : undefined;
    const link = input.link !== undefined ? normalizeNullableUrl(input.link, 'link') : undefined;
    const price = input.price !== undefined ? normalizePrice(input.price) : undefined;
    const tags = input.tags !== undefined ? normalizeTags(input.tags) : undefined;
    const groupId =
      input.groupId !== undefined ? normalizeNullableGroupId(input.groupId) : undefined;

    let imageKind: 'url' | null | undefined;
    let imageValue: string | null | undefined;
    let imageWidth: null | undefined;
    let imageHeight: null | undefined;
    let imageBgColor: null | undefined;
    let imageContentLeft: null | undefined;
    let imageContentTop: null | undefined;
    let imageContentRight: null | undefined;
    let imageContentBottom: null | undefined;
    let imageAnalyzedAt: null | undefined;
    if (input.imageUrl !== undefined) {
      const normalizedUrl = normalizeNullableUrl(input.imageUrl, 'imageUrl');
      imageKind = normalizedUrl !== null ? 'url' : null;
      imageValue = normalizedUrl;
      // ADR 0003: switching to external URL or clearing image always clears persisted dimensions and framing metadata.
      imageWidth = null;
      imageHeight = null;
      imageBgColor = null;
      imageContentLeft = null;
      imageContentTop = null;
      imageContentRight = null;
      imageContentBottom = null;
      imageAnalyzedAt = null;
    }

    const updated = this.repository.update(id, {
      name,
      description,
      link,
      priceMinor: price?.priceMinor,
      priceCurrency: price?.priceCurrency,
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
      nowIso: this.clock().toISOString(),
    });

    if (updated === null) {
      throw new NotFoundError('Item not found');
    }

    if (
      input.imageUrl !== undefined &&
      updated.previousImageKind === 'upload' &&
      updated.previousImageValue !== null
    ) {
      await this.cleanupUploadedImage(updated.previousImageValue);
    }

    return toAdminItemDto(updated.item);
  }

  archiveItem(id: string): AdminItemDto {
    const record = this.repository.archive(id, this.clock().toISOString());
    if (record === null) {
      throw new NotFoundError('Item not found');
    }
    return toAdminItemDto(record);
  }

  restoreItem(id: string): AdminItemDto {
    const record = this.repository.restore(id, this.clock().toISOString());
    if (record === null) {
      throw new NotFoundError('Item not found');
    }
    return toAdminItemDto(record);
  }

  async deleteItem(id: string, force: boolean): Promise<DeleteItemResponse> {
    const deleted = this.repository.deleteById(id, { force });
    if (deleted.imageKind === 'upload' && deleted.imageValue !== null) {
      await this.cleanupUploadedImage(deleted.imageValue);
    }
    return { deleted: true, id: deleted.id };
  }

  readItemImage(filename: string): Promise<StoredImageFile> {
    return readUploadedImage(this.uploadsDir, filename);
  }

  async uploadItemImage(id: string, data: Buffer): Promise<AdminItemDto> {
    if (this.repository.findById(id) === null) {
      throw new NotFoundError('Item not found');
    }

    const filename = await saveUploadedImage(this.uploadsDir, data);
    // ADR 0003: parse pixel dimensions from header bytes and analyze framing/background on local upload.
    const dimensions = parseImageDimensions(data);
    const analysis = await analyzeItemImage(data);
    const nowIso = this.clock().toISOString();
    if (analysis === null) {
      this.logger.warn(
        { itemId: id, filename },
        'Failed to decode uploaded image for framing analysis',
      );
    }

    let updated;
    try {
      updated = this.repository.update(id, {
        imageKind: 'upload',
        imageValue: filename,
        imageWidth: dimensions?.width ?? null,
        imageHeight: dimensions?.height ?? null,
        imageBgColor: analysis?.bgColor ?? null,
        imageContentLeft: analysis?.contentBox?.left ?? null,
        imageContentTop: analysis?.contentBox?.top ?? null,
        imageContentRight: analysis?.contentBox?.right ?? null,
        imageContentBottom: analysis?.contentBox?.bottom ?? null,
        imageAnalyzedAt: analysis !== null ? nowIso : null,
        nowIso,
      });
    } catch (err) {
      await this.cleanupUploadedImage(filename);
      throw err;
    }

    if (updated === null) {
      await this.cleanupUploadedImage(filename);
      throw new NotFoundError('Item not found');
    }

    if (
      updated.previousImageKind === 'upload' &&
      updated.previousImageValue !== null &&
      updated.previousImageValue !== filename
    ) {
      await this.cleanupUploadedImage(updated.previousImageValue);
    }

    return toAdminItemDto(updated.item);
  }

  async deleteItemImage(id: string): Promise<AdminItemDto> {
    const updated = this.repository.update(id, {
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
      nowIso: this.clock().toISOString(),
    });

    if (updated === null) {
      throw new NotFoundError('Item not found');
    }

    if (updated.previousImageKind === 'upload' && updated.previousImageValue !== null) {
      await this.cleanupUploadedImage(updated.previousImageValue);
    }

    return toAdminItemDto(updated.item);
  }
}

export interface BackfillImageDimensionsOptions {
  db: Database.Database;
  uploadsDir: string;
  logger: ItemsLogger;
}

export interface BackfillImageDimensionsResult {
  scanned: number;
  updated: number;
  skipped: number;
}

// Backfill only reads and updates image metadata columns; create, update, and deleteById are never invoked.
const BACKFILL_REPOSITORY_HOOKS: ItemsRepositoryHooks = {
  isItemReserved: () => false,
  countReservedItems: () => 0,
  groupExists: () => false,
  clearGroupCoverItemIfMatches: () => false,
};

// ADR 0003: idempotent startup backfill for legacy local uploads missing image_width/image_height.
export async function backfillUploadImageDimensions(
  options: BackfillImageDimensionsOptions,
): Promise<BackfillImageDimensionsResult> {
  const repository = new ItemsRepository(options.db, BACKFILL_REPOSITORY_HOOKS);
  const pending = repository.listUploadsMissingDimensions();

  let updated = 0;
  let skipped = 0;

  for (const row of pending) {
    try {
      const file = await readUploadedImage(options.uploadsDir, row.imageValue);
      const dimensions = parseImageDimensions(file.data);
      if (dimensions === null) {
        skipped += 1;
        continue;
      }
      if (
        repository.setImageDimensions(row.id, row.imageValue, dimensions.width, dimensions.height)
      ) {
        updated += 1;
      } else {
        skipped += 1;
      }
    } catch (err) {
      skipped += 1;
      options.logger.warn(
        { err, itemId: row.id, filename: row.imageValue },
        'Skipping image dimension backfill for unreadable upload',
      );
    }
  }

  return { scanned: pending.length, updated, skipped };
}

export interface BackfillImageAnalysisOptions {
  db: Database.Database;
  uploadsDir: string;
  clock: Clock;
  logger: ItemsLogger;
}

export interface BackfillImageAnalysisResult {
  scanned: number;
  updated: number;
  skipped: number;
}

// ADR 0003: idempotent startup backfill scanning image_kind = 'upload' AND image_analyzed_at IS NULL.
export async function backfillUploadImageAnalysis(
  options: BackfillImageAnalysisOptions,
): Promise<BackfillImageAnalysisResult> {
  const repository = new ItemsRepository(options.db, BACKFILL_REPOSITORY_HOOKS);
  const pending = repository.listUploadsPendingAnalysis();

  let updated = 0;
  let skipped = 0;

  for (const row of pending) {
    try {
      const file = await readUploadedImage(options.uploadsDir, row.imageValue);
      const analysis = await analyzeItemImage(file.data);
      if (analysis === null) {
        skipped += 1;
        options.logger.warn(
          { itemId: row.id, filename: row.imageValue },
          'Skipping image framing analysis backfill for undecodable upload',
        );
        continue;
      }
      if (
        repository.setImageAnalysis(row.id, row.imageValue, analysis, options.clock().toISOString())
      ) {
        updated += 1;
      } else {
        skipped += 1;
      }
    } catch (err) {
      skipped += 1;
      options.logger.warn(
        { err, itemId: row.id, filename: row.imageValue },
        'Skipping image framing analysis backfill for unreadable upload',
      );
    }
  }

  return { scanned: pending.length, updated, skipped };
}
