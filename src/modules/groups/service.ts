import { randomUUID } from 'node:crypto';
import type { Clock } from '../../lib/clock.js';
import {
  GroupReservationConflictError,
  NotFoundError,
  ValidationError,
} from '../../lib/errors.js';
import {
  analyzeItemImage,
  deleteUploadedImage,
  parseImageDimensions,
  saveUploadedImage,
} from '../items/images.js';
import type { ItemImageKind } from '../items/repository.js';
import {
  normalizeNullableUrl,
  toItemImageDto,
  type ItemsLogger,
  type ItemsService,
} from '../items/service.js';
import type { GroupRecord, GroupsRepository } from './repository.js';
import type {
  AdminItemGroupDto,
  CreateGroupBody,
  DeleteGroupResponse,
  UpdateGroupBody,
} from './schemas.js';

const MAX_GROUP_NAME_LENGTH = 120;
const MAX_GROUP_DESCRIPTION_LENGTH = 4000;

export interface GroupsServiceOptions {
  repository: GroupsRepository;
  itemsService: ItemsService;
  countReservedItems: (itemIds: readonly string[]) => number;
  clock: Clock;
  uploadsDir: string;
  logger: ItemsLogger;
}

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeName(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_GROUP_NAME_LENGTH) {
    throw new ValidationError(
      `Group name must be between 1 and ${MAX_GROUP_NAME_LENGTH} characters`,
    );
  }
  return trimmed;
}

function normalizeDescription(raw: string): string {
  if (raw.length > MAX_GROUP_DESCRIPTION_LENGTH) {
    throw new ValidationError(
      `Group description must be at most ${MAX_GROUP_DESCRIPTION_LENGTH} characters`,
    );
  }
  return raw;
}

function normalizeItemIds(rawIds: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const rawId of rawIds) {
    const trimmed = rawId.trim();
    if (trimmed.length === 0) {
      throw new ValidationError('itemIds entries must be non-empty strings');
    }
    unique.add(trimmed);
  }
  return [...unique].sort(compareLex);
}

function normalizeNullableCoverItemId(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new ValidationError('coverItemId must be a non-empty string or null');
  }
  return trimmed;
}

function toAdminItemGroupDto(group: GroupRecord, itemIds: string[]): AdminItemGroupDto {
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    coverItemId: group.coverItemId,
    coverImage: toItemImageDto({
      imageKind: group.coverImageKind,
      imageValue: group.coverImageValue,
      imageWidth: group.coverImageWidth,
      imageHeight: group.coverImageHeight,
      imageBgColor: group.coverImageBgColor,
      imageContentLeft: group.coverImageContentLeft,
      imageContentTop: group.coverImageContentTop,
      imageContentRight: group.coverImageContentRight,
      imageContentBottom: group.coverImageContentBottom,
    }),
    itemIds,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
  };
}

// Admin management for mutually exclusive item groups and dedicated covers (ADRs 0003, 0004 & 0009).
export class GroupsService {
  private readonly repository: GroupsRepository;
  private readonly itemsService: ItemsService;
  private readonly countReservedItems: (itemIds: readonly string[]) => number;
  private readonly clock: Clock;
  private readonly uploadsDir: string;
  private readonly logger: ItemsLogger;

  constructor(options: GroupsServiceOptions) {
    this.repository = options.repository;
    this.itemsService = options.itemsService;
    this.countReservedItems = options.countReservedItems;
    this.clock = options.clock;
    this.uploadsDir = options.uploadsDir;
    this.logger = options.logger;
  }

  // Best-effort post-commit/rollback cleanup so unlink errors never mask committed SQLite writes or primary errors (ADR 0003).
  private async cleanupUploadedImage(filename: string): Promise<void> {
    try {
      await deleteUploadedImage(this.uploadsDir, filename);
    } catch (err) {
      this.logger.warn({ err, filename }, 'Failed to delete orphaned uploaded group cover');
    }
  }

  listGroups(): AdminItemGroupDto[] {
    const groups = this.repository.list();
    if (groups.length === 0) {
      return [];
    }
    const itemIdsByGroup = this.itemsService.listAllItemIdsByGroup();
    return groups.map((group) => toAdminItemGroupDto(group, itemIdsByGroup.get(group.id) ?? []));
  }

  getGroup(id: string): AdminItemGroupDto {
    const group = this.repository.findById(id);
    if (group === null) {
      throw new NotFoundError('Group not found');
    }
    const itemIds = this.itemsService.listItemIdsByGroupId(id);
    return toAdminItemGroupDto(group, itemIds);
  }

  createGroup(input: CreateGroupBody): AdminItemGroupDto {
    const name = normalizeName(input.name);
    const description =
      input.description !== undefined ? normalizeDescription(input.description) : '';
    const itemIds = input.itemIds !== undefined ? normalizeItemIds(input.itemIds) : [];
    const coverItemId =
      input.coverItemId !== undefined ? normalizeNullableCoverItemId(input.coverItemId) : null;
    const coverImageUrl =
      input.coverImageUrl !== undefined
        ? normalizeNullableUrl(input.coverImageUrl, 'coverImageUrl')
        : null;

    if (coverItemId !== null && coverImageUrl !== null) {
      throw new ValidationError('Cannot set both coverItemId and coverImageUrl');
    }

    const memberSet = new Set(itemIds);
    if (coverItemId !== null && !memberSet.has(coverItemId)) {
      throw new ValidationError('coverItemId must reference an item in this group');
    }

    const nowIso = this.clock().toISOString();
    const groupId = randomUUID();

    const created = this.repository.runImmediate(() => {
      if (itemIds.length > 0) {
        const missingIds = this.itemsService.findMissingItemIds(itemIds);
        if (missingIds.length > 0) {
          throw new ValidationError(`Unknown itemIds: ${missingIds.join(', ')}`);
        }
        // ADR 0009: enforce at-most-one reservation per group inside BEGIN IMMEDIATE (no force override).
        if (this.countReservedItems(itemIds) >= 2) {
          throw new GroupReservationConflictError();
        }

        const previousGroupByItemId = this.itemsService.findGroupIdsByItemIds(itemIds);
        for (const itemId of itemIds) {
          const prevGroupId = previousGroupByItemId.get(itemId);
          if (prevGroupId !== undefined) {
            this.repository.clearCoverItemIfMatches(prevGroupId, itemId, nowIso);
          }
        }
      }

      const group = this.repository.create({
        id: groupId,
        name,
        description,
        coverItemId,
        coverImageKind: coverImageUrl !== null ? 'url' : null,
        coverImageValue: coverImageUrl,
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

      if (itemIds.length > 0) {
        this.itemsService.replaceGroupMembers(groupId, itemIds, nowIso);
      }

      return group;
    });

    return toAdminItemGroupDto(created, itemIds);
  }

  async updateGroup(id: string, input: UpdateGroupBody): Promise<AdminItemGroupDto> {
    const name = input.name !== undefined ? normalizeName(input.name) : undefined;
    const description =
      input.description !== undefined ? normalizeDescription(input.description) : undefined;
    const itemIds = input.itemIds !== undefined ? normalizeItemIds(input.itemIds) : undefined;
    const coverItemId =
      input.coverItemId !== undefined
        ? normalizeNullableCoverItemId(input.coverItemId)
        : undefined;
    const coverImageUrl =
      input.coverImageUrl !== undefined
        ? normalizeNullableUrl(input.coverImageUrl, 'coverImageUrl')
        : undefined;

    if (typeof coverItemId === 'string' && typeof coverImageUrl === 'string') {
      throw new ValidationError('Cannot set both coverItemId and coverImageUrl');
    }

    const nowIso = this.clock().toISOString();

    const { updated, nextItemIds } = this.repository.runImmediate(() => {
      const existing = this.repository.findById(id);
      if (existing === null) {
        throw new NotFoundError('Group not found');
      }

      let resultingItemIds: string[];
      const movedFromGroups: Array<{ groupId: string; itemId: string }> = [];

      if (itemIds !== undefined) {
        const missingIds = this.itemsService.findMissingItemIds(itemIds);
        if (missingIds.length > 0) {
          throw new ValidationError(`Unknown itemIds: ${missingIds.join(', ')}`);
        }
        resultingItemIds = itemIds;
      } else {
        resultingItemIds = this.itemsService.listItemIdsByGroupId(id);
      }

      const nextMemberSet = new Set(resultingItemIds);

      let nextCoverItemId: string | null | undefined = coverItemId;
      let coverImageKind: ItemImageKind | null | undefined;
      let coverImageValue: string | null | undefined;
      let coverImageWidth: null | undefined;
      let coverImageHeight: null | undefined;
      let coverImageBgColor: null | undefined;
      let coverImageContentLeft: null | undefined;
      let coverImageContentTop: null | undefined;
      let coverImageContentRight: null | undefined;
      let coverImageContentBottom: null | undefined;
      let coverImageAnalyzedAt: null | undefined;

      if (typeof coverImageUrl === 'string') {
        nextCoverItemId = null;
        coverImageKind = 'url';
        coverImageValue = coverImageUrl;
        coverImageWidth = null;
        coverImageHeight = null;
        coverImageBgColor = null;
        coverImageContentLeft = null;
        coverImageContentTop = null;
        coverImageContentRight = null;
        coverImageContentBottom = null;
        coverImageAnalyzedAt = null;
      } else if (coverImageUrl === null) {
        coverImageKind = null;
        coverImageValue = null;
        coverImageWidth = null;
        coverImageHeight = null;
        coverImageBgColor = null;
        coverImageContentLeft = null;
        coverImageContentTop = null;
        coverImageContentRight = null;
        coverImageContentBottom = null;
        coverImageAnalyzedAt = null;
      }

      if (typeof nextCoverItemId === 'string') {
        if (!nextMemberSet.has(nextCoverItemId)) {
          throw new ValidationError('coverItemId must reference an item in this group');
        }
        coverImageKind = null;
        coverImageValue = null;
        coverImageWidth = null;
        coverImageHeight = null;
        coverImageBgColor = null;
        coverImageContentLeft = null;
        coverImageContentTop = null;
        coverImageContentRight = null;
        coverImageContentBottom = null;
        coverImageAnalyzedAt = null;
      } else if (
        nextCoverItemId === undefined &&
        existing.coverItemId !== null &&
        !nextMemberSet.has(existing.coverItemId)
      ) {
        // ADR 0009: auto-clear cover_item_id when its item is removed from the group.
        nextCoverItemId = null;
      }

      if (itemIds !== undefined) {
        // Validate reservation exclusivity after input validation so malformed requests return 400 (ADR 0009).
        if (this.countReservedItems(itemIds) >= 2) {
          throw new GroupReservationConflictError();
        }
        const previousGroupByItemId = this.itemsService.findGroupIdsByItemIds(itemIds);
        for (const itemId of itemIds) {
          const prevGroupId = previousGroupByItemId.get(itemId);
          if (prevGroupId !== undefined && prevGroupId !== id) {
            movedFromGroups.push({ groupId: prevGroupId, itemId });
          }
        }
      }

      for (const moved of movedFromGroups) {
        this.repository.clearCoverItemIfMatches(moved.groupId, moved.itemId, nowIso);
      }

      const changeResult = this.repository.update(id, {
        name,
        description,
        coverItemId: nextCoverItemId,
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
        nowIso,
      });

      if (changeResult === null) {
        throw new NotFoundError('Group not found');
      }

      if (itemIds !== undefined) {
        this.itemsService.replaceGroupMembers(id, itemIds, nowIso);
      }

      return { updated: changeResult, nextItemIds: resultingItemIds };
    });

    if (
      updated.previousCoverImageKind === 'upload' &&
      updated.previousCoverImageValue !== null &&
      (updated.group.coverImageKind !== 'upload' ||
        updated.group.coverImageValue !== updated.previousCoverImageValue)
    ) {
      await this.cleanupUploadedImage(updated.previousCoverImageValue);
    }

    return toAdminItemGroupDto(updated.group, nextItemIds);
  }

  async deleteGroup(id: string): Promise<DeleteGroupResponse> {
    const deleted = this.repository.deleteById(id);
    if (deleted === null) {
      throw new NotFoundError('Group not found');
    }
    if (deleted.coverImageKind === 'upload' && deleted.coverImageValue !== null) {
      await this.cleanupUploadedImage(deleted.coverImageValue);
    }
    return { deleted: true, id: deleted.id };
  }

  async uploadGroupCover(id: string, data: Buffer): Promise<AdminItemGroupDto> {
    if (this.repository.findById(id) === null) {
      throw new NotFoundError('Group not found');
    }

    const filename = await saveUploadedImage(this.uploadsDir, data);
    // ADR 0003 & ADR 0009: reuse item dimension parsing and framing/background analysis on dedicated group covers.
    const dimensions = parseImageDimensions(data);
    const analysis = await analyzeItemImage(data);
    const nowIso = this.clock().toISOString();
    if (analysis === null) {
      this.logger.warn(
        { groupId: id, filename },
        'Failed to decode uploaded group cover for framing analysis',
      );
    }

    let result: {
      updated: NonNullable<ReturnType<GroupsRepository['update']>>;
      itemIds: string[];
    } | null;
    try {
      result = this.repository.runImmediate(() => {
        const updated = this.repository.update(id, {
          coverItemId: null,
          coverImageKind: 'upload',
          coverImageValue: filename,
          coverImageWidth: dimensions?.width ?? null,
          coverImageHeight: dimensions?.height ?? null,
          coverImageBgColor: analysis?.bgColor ?? null,
          coverImageContentLeft: analysis?.contentBox?.left ?? null,
          coverImageContentTop: analysis?.contentBox?.top ?? null,
          coverImageContentRight: analysis?.contentBox?.right ?? null,
          coverImageContentBottom: analysis?.contentBox?.bottom ?? null,
          coverImageAnalyzedAt: analysis !== null ? nowIso : null,
          nowIso,
        });
        if (updated === null) {
          return null;
        }
        return {
          updated,
          itemIds: this.itemsService.listItemIdsByGroupId(id),
        };
      });
    } catch (err) {
      await this.cleanupUploadedImage(filename);
      throw err;
    }

    if (result === null) {
      await this.cleanupUploadedImage(filename);
      throw new NotFoundError('Group not found');
    }

    if (
      result.updated.previousCoverImageKind === 'upload' &&
      result.updated.previousCoverImageValue !== null &&
      result.updated.previousCoverImageValue !== filename
    ) {
      await this.cleanupUploadedImage(result.updated.previousCoverImageValue);
    }

    return toAdminItemGroupDto(result.updated.group, result.itemIds);
  }

  async deleteGroupCover(id: string): Promise<AdminItemGroupDto> {
    const result = this.repository.runImmediate(() => {
      const updated = this.repository.update(id, {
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
        nowIso: this.clock().toISOString(),
      });
      if (updated === null) {
        return null;
      }
      return {
        updated,
        itemIds: this.itemsService.listItemIdsByGroupId(id),
      };
    });

    if (result === null) {
      throw new NotFoundError('Group not found');
    }

    if (
      result.updated.previousCoverImageKind === 'upload' &&
      result.updated.previousCoverImageValue !== null
    ) {
      await this.cleanupUploadedImage(result.updated.previousCoverImageValue);
    }

    return toAdminItemGroupDto(result.updated.group, result.itemIds);
  }
}
