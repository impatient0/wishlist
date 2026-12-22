import { randomUUID } from 'node:crypto';
import type { Clock } from '../../lib/clock.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { fromMinorUnits, ISO_CURRENCY_PATTERN, toMinorUnits } from '../../lib/money.js';
import { generateSlug } from '../../lib/tokens.js';
import { normalizeCurrencyCode, type FxService } from '../fx/service.js';
import type { GroupsService } from '../groups/service.js';
import type { MoneyDto } from '../items/schemas.js';
import {
  normalizeTag,
  toAdminItemDto,
  type ItemRecord,
  type ItemsService,
} from '../items/service.js';
import type { ViewRecord, ViewsRepository } from './repository.js';
import type {
  CreateViewBody,
  DeleteViewResponse,
  PreviewItemDto,
  PublicItemDto,
  PublicItemGroupDto,
  PublicViewResponse,
  ReservationStatus,
  UpdateViewBody,
  ViewConfigDto,
  ViewCurrencyQuery,
  ViewPreviewResponse,
  ViewSelectionMode,
} from './schemas.js';

const MAX_NAME_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 4000;

export interface ReservationProjection {
  hasVisitorSession: boolean;
  statusesByItemId: Map<string, ReservationStatus>;
}

// Pluggable projection boundary wired in server.ts for visitor-scoped reservation state (ADRs 0004 & 0006).
export interface ReservationStatusResolver {
  resolveForItems(
    itemIds: readonly string[],
    visitorCookieToken: string | undefined,
  ): ReservationProjection;
}

export interface ViewsServiceOptions {
  repository: ViewsRepository;
  itemsService: ItemsService;
  groupsService: GroupsService;
  fxService: FxService;
  clock: Clock;
  appOrigin: string;
  reservationStatusResolver: ReservationStatusResolver;
}

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeName(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_NAME_LENGTH) {
    throw new ValidationError(`View name must be between 1 and ${MAX_NAME_LENGTH} characters`);
  }
  return trimmed;
}

function normalizeDescription(raw: string): string {
  if (raw.length > MAX_DESCRIPTION_LENGTH) {
    throw new ValidationError(
      `View description must be at most ${MAX_DESCRIPTION_LENGTH} characters`,
    );
  }
  return raw;
}

function normalizeFilterCurrency(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }
  if (!ISO_CURRENCY_PATTERN.test(raw)) {
    throw new ValidationError('filterCurrency must be a 3-letter uppercase ISO currency code');
  }
  return raw;
}

function normalizePriceBound(raw: number | null, fieldName: string): number | null {
  if (raw === null) {
    return null;
  }
  return toMinorUnits(raw, fieldName);
}

function normalizeFilterTags(rawTags: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const rawTag of rawTags) {
    unique.add(normalizeTag(rawTag));
  }
  return [...unique].sort(compareLex);
}

function normalizeItemIds(rawIds: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const id of rawIds) {
    if (id.length === 0) {
      throw new ValidationError('Override item IDs must be non-empty strings');
    }
    unique.add(id);
  }
  return [...unique].sort(compareLex);
}

function toPublicItemDto(
  item: ItemRecord,
  convertedPrice: MoneyDto | null,
  reservationStatus: ReservationStatus,
  projectedGroupId: string | null,
): PublicItemDto {
  const adminItem = toAdminItemDto(item);
  return {
    id: adminItem.id,
    name: adminItem.name,
    description: adminItem.description,
    link: adminItem.link,
    price: adminItem.price,
    convertedPrice,
    tags: adminItem.tags,
    image: adminItem.image,
    groupId: projectedGroupId,
    reservationStatus,
  };
}

// Saved views CRUD, dynamic/manual evaluation, and spoiler-safe preview/public projection (ADRs 0003, 0004, 0006 & 0009).
export class ViewsService {
  private readonly repository: ViewsRepository;
  private readonly itemsService: ItemsService;
  private readonly groupsService: GroupsService;
  private readonly fxService: FxService;
  private readonly clock: Clock;
  private readonly appOrigin: string;
  private readonly reservationStatusResolver: ReservationStatusResolver;

  constructor(options: ViewsServiceOptions) {
    this.repository = options.repository;
    this.itemsService = options.itemsService;
    this.groupsService = options.groupsService;
    this.fxService = options.fxService;
    this.clock = options.clock;
    this.appOrigin = options.appOrigin;
    this.reservationStatusResolver = options.reservationStatusResolver;
  }

  listViews(): ViewConfigDto[] {
    return this.repository.list().map((view) => this.toViewConfigDto(view));
  }

  getView(id: string): ViewConfigDto {
    const view = this.repository.findById(id);
    if (view === null) {
      throw new NotFoundError('View not found');
    }
    return this.toViewConfigDto(view);
  }

  createView(input: CreateViewBody): ViewConfigDto {
    const name = normalizeName(input.name);
    const description =
      input.description !== undefined ? normalizeDescription(input.description) : '';
    const selectionMode: ViewSelectionMode = input.selectionMode;
    const filterCurrency =
      input.filterCurrency !== undefined ? normalizeFilterCurrency(input.filterCurrency) : null;
    const minPriceMinor =
      input.minPrice !== undefined ? normalizePriceBound(input.minPrice, 'minPrice') : null;
    const maxPriceMinor =
      input.maxPrice !== undefined ? normalizePriceBound(input.maxPrice, 'maxPrice') : null;
    const filterTags = input.filterTags !== undefined ? normalizeFilterTags(input.filterTags) : [];
    const includedItemIds =
      input.includedItemIds !== undefined ? normalizeItemIds(input.includedItemIds) : [];
    const excludedItemIds =
      input.excludedItemIds !== undefined ? normalizeItemIds(input.excludedItemIds) : [];

    this.validateViewConfiguration({
      selectionMode,
      filterCurrency,
      minPriceMinor,
      maxPriceMinor,
      filterTags,
      includedItemIds,
      excludedItemIds,
    });

    const record = this.repository.create({
      id: randomUUID(),
      // ADR 0003 & ADR 0004: 16-byte CSPRNG base64url unguessable slug.
      slug: generateSlug(),
      name,
      description,
      selectionMode,
      filterCurrency,
      minPriceMinor,
      maxPriceMinor,
      filterTags,
      includedItemIds,
      excludedItemIds,
      nowIso: this.clock().toISOString(),
    });

    return this.toViewConfigDto(record);
  }

  updateView(id: string, input: UpdateViewBody): ViewConfigDto {
    const existing = this.repository.findById(id);
    if (existing === null) {
      throw new NotFoundError('View not found');
    }

    const name = input.name !== undefined ? normalizeName(input.name) : existing.name;
    const description =
      input.description !== undefined ? normalizeDescription(input.description) : existing.description;
    const selectionMode = input.selectionMode ?? existing.selectionMode;
    const filterCurrency =
      input.filterCurrency !== undefined
        ? normalizeFilterCurrency(input.filterCurrency)
        : existing.filterCurrency;
    const minPriceMinor =
      input.minPrice !== undefined
        ? normalizePriceBound(input.minPrice, 'minPrice')
        : existing.minPriceMinor;
    const maxPriceMinor =
      input.maxPrice !== undefined
        ? normalizePriceBound(input.maxPrice, 'maxPrice')
        : existing.maxPriceMinor;
    const filterTags =
      input.filterTags !== undefined ? normalizeFilterTags(input.filterTags) : existing.filterTags;
    const includedItemIds =
      input.includedItemIds !== undefined
        ? normalizeItemIds(input.includedItemIds)
        : existing.includedItemIds;
    const excludedItemIds =
      input.excludedItemIds !== undefined
        ? normalizeItemIds(input.excludedItemIds)
        : existing.excludedItemIds;

    this.validateViewConfiguration({
      selectionMode,
      filterCurrency,
      minPriceMinor,
      maxPriceMinor,
      filterTags,
      includedItemIds,
      excludedItemIds,
    });

    const updated = this.repository.update(id, {
      name,
      description,
      selectionMode,
      filterCurrency,
      minPriceMinor,
      maxPriceMinor,
      filterTags,
      includedItemIds,
      excludedItemIds,
      nowIso: this.clock().toISOString(),
    });

    if (updated === null) {
      throw new NotFoundError('View not found');
    }

    return this.toViewConfigDto(updated);
  }

  deleteView(id: string): DeleteViewResponse {
    if (!this.repository.deleteById(id)) {
      throw new NotFoundError('View not found');
    }
    return { deleted: true, id };
  }

  // ADR 0004: owner preview omits reservationStatus and visitor session data entirely.
  previewView(id: string, query: ViewCurrencyQuery): ViewPreviewResponse {
    const view = this.repository.findById(id);
    if (view === null) {
      throw new NotFoundError('View not found');
    }

    const displayCurrency =
      query.currency !== undefined ? normalizeCurrencyCode(query.currency) : null;
    const matchedItems = this.evaluateViewItems(view);
    const items: PreviewItemDto[] = matchedItems.map((item) => ({
      ...toAdminItemDto(item),
      convertedPrice: this.computeConvertedPrice(item, displayCurrency),
    }));

    return {
      view: this.toViewConfigDto(view),
      items,
      fxUpdatedAt: this.fxService.getUpdatedAt(),
    };
  }

  getPublicView(
    slug: string,
    query: ViewCurrencyQuery,
    visitorCookieToken: string | undefined,
  ): PublicViewResponse {
    const view = this.repository.findBySlug(slug);
    if (view === null) {
      throw new NotFoundError('View not found');
    }

    const displayCurrency =
      query.currency !== undefined ? normalizeCurrencyCode(query.currency) : null;
    const matchedItems = this.evaluateViewItems(view);
    const projection = this.reservationStatusResolver.resolveForItems(
      matchedItems.map((item) => item.id),
      visitorCookieToken,
    );

    // ADR 0009: include a group and expose item.groupId only when >= 2 members survive view evaluation.
    const visibleItemIdsByGroup = new Map<string, Set<string>>();
    for (const item of matchedItems) {
      if (item.groupId === null) {
        continue;
      }
      const existing = visibleItemIdsByGroup.get(item.groupId);
      if (existing !== undefined) {
        existing.add(item.id);
      } else {
        visibleItemIdsByGroup.set(item.groupId, new Set([item.id]));
      }
    }

    const survivorGroupIds = new Set<string>();
    for (const [groupId, memberIds] of visibleItemIdsByGroup) {
      if (memberIds.size >= 2) {
        survivorGroupIds.add(groupId);
      }
    }

    const groups: PublicItemGroupDto[] = [];
    if (survivorGroupIds.size > 0) {
      for (const group of this.groupsService.listGroups()) {
        if (!survivorGroupIds.has(group.id)) {
          continue;
        }
        const visibleIds = visibleItemIdsByGroup.get(group.id)!;
        groups.push({
          id: group.id,
          name: group.name,
          description: group.description,
          // Redact coverItemId when the referenced item is filtered out or archived in this view (ADR 0009).
          coverItemId:
            group.coverItemId !== null && visibleIds.has(group.coverItemId)
              ? group.coverItemId
              : null,
          coverImage: group.coverImage,
        });
      }
    }

    const items: PublicItemDto[] = matchedItems.map((item) =>
      toPublicItemDto(
        item,
        this.computeConvertedPrice(item, displayCurrency),
        projection.statusesByItemId.get(item.id) ?? 'available',
        item.groupId !== null && survivorGroupIds.has(item.groupId) ? item.groupId : null,
      ),
    );

    return {
      view: {
        slug: view.slug,
        name: view.name,
        description: view.description,
        filterCurrency: view.filterCurrency,
        maxPrice: view.maxPriceMinor !== null ? fromMinorUnits(view.maxPriceMinor) : null,
        minPrice: view.minPriceMinor !== null ? fromMinorUnits(view.minPriceMinor) : null,
      },
      items,
      groups,
      displayCurrency,
      fxUpdatedAt: this.fxService.getUpdatedAt(),
      hasVisitorSession: projection.hasVisitorSession,
    };
  }

  // Used by reservation endpoints to authorize item membership in a target view slug (ADR 0004).
  isItemVisibleInView(slug: string, itemId: string): boolean {
    const view = this.repository.findBySlug(slug);
    if (view === null) {
      return false;
    }
    return this.evaluateViewItems(view).some((item) => item.id === itemId);
  }

  private validateViewConfiguration(config: {
    selectionMode: ViewSelectionMode;
    filterCurrency: string | null;
    minPriceMinor: number | null;
    maxPriceMinor: number | null;
    filterTags: readonly string[];
    includedItemIds: readonly string[];
    excludedItemIds: readonly string[];
  }): void {
    // ADR 0003: manual views forbid filter rules and exclude overrides.
    if (config.selectionMode === 'manual') {
      if (config.filterTags.length > 0) {
        throw new ValidationError('Manual views cannot define filterTags');
      }
      if (
        config.filterCurrency !== null ||
        config.minPriceMinor !== null ||
        config.maxPriceMinor !== null
      ) {
        throw new ValidationError('Manual views cannot define filterCurrency, minPrice, or maxPrice');
      }
      if (config.excludedItemIds.length > 0) {
        throw new ValidationError('Manual views cannot define excludedItemIds');
      }
    } else {
      if (
        (config.minPriceMinor !== null || config.maxPriceMinor !== null) &&
        config.filterCurrency === null
      ) {
        throw new ValidationError('filterCurrency is required when minPrice or maxPrice is set');
      }
      if (
        config.minPriceMinor !== null &&
        config.maxPriceMinor !== null &&
        config.minPriceMinor > config.maxPriceMinor
      ) {
        throw new ValidationError('minPrice must be less than or equal to maxPrice');
      }
    }

    const includedSet = new Set(config.includedItemIds);
    const overlappingIds = config.excludedItemIds.filter((itemId) => includedSet.has(itemId));
    if (overlappingIds.length > 0) {
      throw new ValidationError(
        `Items cannot be in both includedItemIds and excludedItemIds: ${overlappingIds.join(', ')}`,
      );
    }

    const allOverrideIds = [...config.includedItemIds, ...config.excludedItemIds];
    if (allOverrideIds.length > 0) {
      const missingIds = this.itemsService.findMissingItemIds(allOverrideIds);
      if (missingIds.length > 0) {
        throw new ValidationError(`Unknown item ID(s) in view overrides: ${missingIds.join(', ')}`);
      }
    }
  }

  // Evaluation semantics and ordering (created_at DESC, id ASC) governed verbatim by ADR 0003.
  private evaluateViewItems(view: ViewRecord): ItemRecord[] {
    const activeItems = this.itemsService.listActiveItemRecords();
    const includedSet = new Set(view.includedItemIds);

    if (view.selectionMode === 'manual') {
      return activeItems.filter((item) => includedSet.has(item.id));
    }

    const excludedSet = new Set(view.excludedItemIds);
    const filterTagSet = new Set(view.filterTags);
    const hasPriceBounds = view.minPriceMinor !== null || view.maxPriceMinor !== null;

    const matched: ItemRecord[] = [];
    for (const item of activeItems) {
      if (excludedSet.has(item.id)) {
        continue;
      }

      if (includedSet.has(item.id)) {
        matched.push(item);
        continue;
      }

      if (filterTagSet.size > 0 && !item.tags.some((tag) => filterTagSet.has(tag))) {
        continue;
      }

      if (hasPriceBounds) {
        if (item.priceMinor === null || item.priceCurrency === null) {
          continue;
        }
        if (view.filterCurrency === null) {
          throw new ValidationError('filterCurrency is required when price bounds are set');
        }
        const convertedMinor = this.fxService.convertMinor(
          item.priceMinor,
          item.priceCurrency,
          view.filterCurrency,
        );
        if (view.minPriceMinor !== null && convertedMinor < view.minPriceMinor) {
          continue;
        }
        if (view.maxPriceMinor !== null && convertedMinor > view.maxPriceMinor) {
          continue;
        }
      }

      matched.push(item);
    }

    return matched;
  }

  private computeConvertedPrice(
    item: ItemRecord,
    displayCurrency: string | null,
  ): MoneyDto | null {
    if (displayCurrency === null || item.priceMinor === null || item.priceCurrency === null) {
      return null;
    }
    const convertedMinor = this.fxService.convertMinor(
      item.priceMinor,
      item.priceCurrency,
      displayCurrency,
    );
    return {
      amount: fromMinorUnits(convertedMinor),
      currency: displayCurrency,
    };
  }

  private toViewConfigDto(view: ViewRecord): ViewConfigDto {
    return {
      id: view.id,
      slug: view.slug,
      shareUrl: `${this.appOrigin}/v/${view.slug}`,
      name: view.name,
      description: view.description,
      selectionMode: view.selectionMode,
      filterCurrency: view.filterCurrency,
      minPrice: view.minPriceMinor !== null ? fromMinorUnits(view.minPriceMinor) : null,
      maxPrice: view.maxPriceMinor !== null ? fromMinorUnits(view.maxPriceMinor) : null,
      filterTags: view.filterTags,
      includedItemIds: view.includedItemIds,
      excludedItemIds: view.excludedItemIds,
      createdAt: view.createdAt,
      updatedAt: view.updatedAt,
    };
  }
}
