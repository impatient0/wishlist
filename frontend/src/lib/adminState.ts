import {
  ApiError,
  type AdminItemDto,
  type AdminItemGroupDto,
  type CreateGroupInput,
  type CreateItemInput,
  type CreateViewInput,
  type MoneyDto,
  type PreviewItemDto,
  type UpdateGroupInput,
  type UpdateItemInput,
  type ViewConfigDto,
  type ViewSelectionMode,
} from './api';

// Constants mirroring ADR 0003, ADR 0009, and backend validation rules.
export const MAX_ITEM_NAME_LENGTH = 200;
export const MAX_GROUP_NAME_LENGTH = 120;
export const MAX_VIEW_NAME_LENGTH = 120;
export const MAX_DESCRIPTION_LENGTH = 4000;
export const MAX_URL_LENGTH = 2048;
export const MAX_TAGS_PER_ITEM = 20;
export const MAX_TAG_LENGTH = 40;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

export const COMMON_CURRENCIES = ['RUB', 'USD', 'EUR', 'GBP', 'CNY', 'TRY', 'KZT'] as const;

const ISO_CURRENCY_PATTERN = /^[A-Z]{3}$/;
const TAG_PATTERN = /^[\p{L}\p{N}_-]+$/u;

export type LedgerStatusTab = 'active' | 'archived' | 'all';
export type ItemImageTab = 'upload' | 'url';
export type GroupCoverMode = 'auto' | 'item' | 'custom';

export type ItemFieldErrorCode =
  | 'required'
  | 'tooLong'
  | 'invalidUrl'
  | 'invalidPrice'
  | 'invalidCurrency'
  | 'tooManyTags'
  | 'invalidTag';

export interface ItemFormValues {
  name: string;
  description: string;
  link: string;
  priceAmount: string;
  priceCurrency: string;
  tagsInput: string;
  groupId: string;
  imageTab: ItemImageTab;
  imageUrl: string;
}

export type ItemFormErrors = Partial<
  Record<'name' | 'description' | 'link' | 'priceAmount' | 'priceCurrency' | 'tags' | 'imageUrl', ItemFieldErrorCode>
>;

export type GroupFieldErrorCode = 'required' | 'tooLong' | 'invalidUrl';

export interface GroupFormValues {
  name: string;
  description: string;
  itemIds: string[];
  coverMode: GroupCoverMode;
  coverItemId: string;
  coverImageTab: ItemImageTab;
  coverImageUrl: string;
}

export type GroupFormErrors = Partial<
  Record<'name' | 'description' | 'coverImageUrl', GroupFieldErrorCode>
>;

export type AdminLedgerEntry =
  | { kind: 'item'; item: AdminItemDto }
  | { kind: 'group'; group: AdminItemGroupDto; items: AdminItemDto[] };

export type ViewFieldErrorCode =
  | 'required'
  | 'tooLong'
  | 'invalidPrice'
  | 'invalidCurrency'
  | 'minGreaterThanMax'
  | 'invalidTag';

export interface ViewFormValues {
  name: string;
  description: string;
  selectionMode: ViewSelectionMode;
  filterCurrency: string;
  minPrice: string;
  maxPrice: string;
  filterTagsInput: string;
  includedItemIds: string[];
  excludedItemIds: string[];
}

export type ViewFormErrors = Partial<
  Record<'name' | 'description' | 'filterCurrency' | 'minPrice' | 'maxPrice' | 'filterTags', ViewFieldErrorCode>
>;

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isUnauthorizedError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

// ADR 0004: DELETE /api/admin/items/:id returns 409 ITEM_RESERVED when force is not set.
export function isItemReservedError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.code === 'ITEM_RESERVED';
}

// ADR 0009: POST/PATCH /api/admin/groups and items return 409 GROUP_RESERVATION_CONFLICT (no force override).
export function isGroupReservationConflictError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.code === 'GROUP_RESERVATION_CONFLICT';
}

export function parseTagsInput(raw: string): { tags: string[]; invalidTags: string[] } {
  const unique = new Set<string>();
  const invalidSet = new Set<string>();
  const tokens = raw.split(/[\s,]+/);

  for (const rawToken of tokens) {
    const stripped = rawToken.trim().replace(/^#+/, '');
    if (stripped.length === 0) {
      continue;
    }
    const normalized = stripped.toLowerCase();
    if (normalized.length > MAX_TAG_LENGTH || !TAG_PATTERN.test(normalized)) {
      invalidSet.add(stripped);
      continue;
    }
    unique.add(normalized);
  }

  return {
    tags: [...unique].sort(compareLex),
    invalidTags: [...invalidSet],
  };
}

export function collectAdminTags(items: readonly AdminItemDto[]): string[] {
  const unique = new Set<string>();
  for (const item of items) {
    for (const tag of item.tags) {
      unique.add(tag);
    }
  }
  return [...unique].sort(compareLex);
}

export function buildCurrencyOptions(availableCurrencies: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const code of COMMON_CURRENCIES) {
    if (!seen.has(code)) {
      seen.add(code);
      result.push(code);
    }
  }

  const extras: string[] = [];
  for (const code of availableCurrencies) {
    const upper = code.trim().toUpperCase();
    if (ISO_CURRENCY_PATTERN.test(upper) && !seen.has(upper)) {
      seen.add(upper);
      extras.push(upper);
    }
  }

  extras.sort(compareLex);
  return [...result, ...extras];
}

export function filterLedgerItemsByStatus(
  items: readonly AdminItemDto[],
  statusTab: LedgerStatusTab,
): AdminItemDto[] {
  if (statusTab === 'active') {
    return items.filter((item) => item.archivedAt === null);
  }
  if (statusTab === 'archived') {
    return items.filter((item) => item.archivedAt !== null);
  }
  return [...items];
}

function isValidHttpUrl(raw: string): boolean {
  if (raw.length === 0 || raw.length > MAX_URL_LENGTH) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function parsePriceInput(raw: string): number | null | 'invalid' {
  const compact = raw.replace(/[\s\u00A0]+/g, '').replace(',', '.');
  if (compact.length === 0) {
    return null;
  }
  if (!/^\d+(?:\.\d+)?$/.test(compact)) {
    return 'invalid';
  }
  const value = Number(compact);
  if (!Number.isFinite(value) || value < 0) {
    return 'invalid';
  }
  const minor = Math.round(value * 100);
  if (!Number.isSafeInteger(minor) || minor < 0) {
    return 'invalid';
  }
  return minor / 100;
}

export function validateImageFile(file: {
  type: string;
  size: number;
}): 'ok' | 'tooLarge' | 'unsupportedType' {
  if (file.size > MAX_IMAGE_BYTES) {
    return 'tooLarge';
  }
  if (
    file.type.length > 0 &&
    !(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type.toLowerCase())
  ) {
    return 'unsupportedType';
  }
  return 'ok';
}

export function itemToFormValues(
  item: AdminItemDto | null,
  defaultCurrency: string,
): ItemFormValues {
  if (item === null) {
    return {
      name: '',
      description: '',
      link: '',
      priceAmount: '',
      priceCurrency: defaultCurrency,
      tagsInput: '',
      groupId: '',
      imageTab: 'upload',
      imageUrl: '',
    };
  }

  return {
    name: item.name,
    description: item.description,
    link: item.link ?? '',
    priceAmount: item.price !== null ? String(item.price.amount) : '',
    priceCurrency: item.price !== null ? item.price.currency : defaultCurrency,
    tagsInput: item.tags.join(', '),
    groupId: item.groupId ?? '',
    imageTab: item.image?.kind === 'url' ? 'url' : 'upload',
    imageUrl: item.image?.kind === 'url' ? item.image.url : '',
  };
}

export function validateAndBuildItemPayload(
  values: ItemFormValues,
  mode: 'create' | 'edit',
  existingItem: AdminItemDto | null,
):
  | { ok: true; payload: CreateItemInput | UpdateItemInput }
  | { ok: false; errors: ItemFormErrors } {
  const errors: ItemFormErrors = {};

  const name = values.name.trim();
  if (name.length === 0) {
    errors.name = 'required';
  } else if (name.length > MAX_ITEM_NAME_LENGTH) {
    errors.name = 'tooLong';
  }

  if (values.description.length > MAX_DESCRIPTION_LENGTH) {
    errors.description = 'tooLong';
  }

  const trimmedLink = values.link.trim();
  if (trimmedLink.length > 0 && !isValidHttpUrl(trimmedLink)) {
    errors.link = 'invalidUrl';
  }

  const parsedPrice = parsePriceInput(values.priceAmount);
  const priceCurrency = values.priceCurrency.trim().toUpperCase();
  if (parsedPrice === 'invalid') {
    errors.priceAmount = 'invalidPrice';
  } else if (parsedPrice !== null && !ISO_CURRENCY_PATTERN.test(priceCurrency)) {
    errors.priceCurrency = 'invalidCurrency';
  }

  const { tags, invalidTags } = parseTagsInput(values.tagsInput);
  if (invalidTags.length > 0) {
    errors.tags = 'invalidTag';
  } else if (tags.length > MAX_TAGS_PER_ITEM) {
    errors.tags = 'tooManyTags';
  }

  const trimmedImageUrl = values.imageUrl.trim();
  if (values.imageTab === 'url' && trimmedImageUrl.length > 0 && !isValidHttpUrl(trimmedImageUrl)) {
    errors.imageUrl = 'invalidUrl';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const price: MoneyDto | null =
    parsedPrice !== null && parsedPrice !== 'invalid'
      ? { amount: parsedPrice, currency: priceCurrency }
      : null;

  const normalizedGroupId = values.groupId.trim();

  if (mode === 'create') {
    const payload: CreateItemInput = {
      name,
      description: values.description,
      tags,
    };
    if (trimmedLink.length > 0) {
      payload.link = trimmedLink;
    }
    if (price !== null) {
      payload.price = price;
    }
    if (values.imageTab === 'url' && trimmedImageUrl.length > 0) {
      payload.imageUrl = trimmedImageUrl;
    }
    if (normalizedGroupId.length > 0) {
      payload.groupId = normalizedGroupId;
    }
    return { ok: true, payload };
  }

  const payload: UpdateItemInput = {
    name,
    description: values.description,
    link: trimmedLink.length > 0 ? trimmedLink : null,
    price,
    tags,
    groupId: normalizedGroupId.length > 0 ? normalizedGroupId : null,
  };

  if (values.imageTab === 'url') {
    if (trimmedImageUrl.length > 0) {
      payload.imageUrl = trimmedImageUrl;
    } else if (existingItem?.image?.kind === 'url') {
      payload.imageUrl = null;
    }
  }

  return { ok: true, payload };
}

// DESIGN.md §5.3 & ADR 0009: cluster grouped items strictly adjacent at their first member's ledger position.
export function buildAdminLedgerEntries(
  items: readonly AdminItemDto[],
  groups: readonly AdminItemGroupDto[],
  includeEmptyGroups: boolean,
): AdminLedgerEntry[] {
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const bucketsByGroupId = new Map<string, { kind: 'group'; group: AdminItemGroupDto; items: AdminItemDto[] }>();
  const entries: AdminLedgerEntry[] = [];

  for (const item of items) {
    const group = item.groupId !== null ? groupsById.get(item.groupId) : undefined;
    if (group === undefined) {
      entries.push({ kind: 'item', item });
      continue;
    }
    const existing = bucketsByGroupId.get(group.id);
    if (existing !== undefined) {
      existing.items.push(item);
      continue;
    }
    const bucket: { kind: 'group'; group: AdminItemGroupDto; items: AdminItemDto[] } = {
      kind: 'group',
      group,
      items: [item],
    };
    bucketsByGroupId.set(group.id, bucket);
    entries.push(bucket);
  }

  if (includeEmptyGroups) {
    for (const group of groups) {
      if (group.itemIds.length === 0 && !bucketsByGroupId.has(group.id)) {
        entries.push({ kind: 'group', group, items: [] });
      }
    }
  }

  return entries;
}

// ADR 0009: deterministic auto single-cover fallback picks the newest member (createdAt DESC, id ASC) with an image.
export function findAutoCoverItem(items: readonly AdminItemDto[]): AdminItemDto | null {
  const candidates = items
    .filter((item) => item.image !== null)
    .sort((a, b) => {
      if (a.createdAt !== b.createdAt) {
        return a.createdAt > b.createdAt ? -1 : 1;
      }
      return compareLex(a.id, b.id);
    });
  return candidates[0] ?? null;
}

export function groupToFormValues(group: AdminItemGroupDto | null): GroupFormValues {
  if (group === null) {
    return {
      name: '',
      description: '',
      itemIds: [],
      coverMode: 'auto',
      coverItemId: '',
      coverImageTab: 'upload',
      coverImageUrl: '',
    };
  }

  if (group.coverImage !== null) {
    return {
      name: group.name,
      description: group.description,
      itemIds: [...group.itemIds],
      coverMode: 'custom',
      coverItemId: '',
      coverImageTab: group.coverImage.kind === 'url' ? 'url' : 'upload',
      coverImageUrl: group.coverImage.kind === 'url' ? group.coverImage.url : '',
    };
  }

  if (group.coverItemId !== null) {
    return {
      name: group.name,
      description: group.description,
      itemIds: [...group.itemIds],
      coverMode: 'item',
      coverItemId: group.coverItemId,
      coverImageTab: 'upload',
      coverImageUrl: '',
    };
  }

  return {
    name: group.name,
    description: group.description,
    itemIds: [...group.itemIds],
    coverMode: 'auto',
    coverItemId: '',
    coverImageTab: 'upload',
    coverImageUrl: '',
  };
}

export function toggleGroupMemberItem(values: GroupFormValues, itemId: string): GroupFormValues {
  const exists = values.itemIds.includes(itemId);
  if (exists) {
    return {
      ...values,
      itemIds: values.itemIds.filter((id) => id !== itemId),
      coverItemId: values.coverItemId === itemId ? '' : values.coverItemId,
    };
  }
  return {
    ...values,
    itemIds: [...values.itemIds, itemId],
  };
}

// ADR 0009: never emit simultaneous non-null coverItemId and coverImageUrl.
export function validateAndBuildGroupPayload(
  values: GroupFormValues,
  mode: 'create' | 'edit',
  existingGroup: AdminItemGroupDto | null,
):
  | { ok: true; payload: CreateGroupInput | UpdateGroupInput }
  | { ok: false; errors: GroupFormErrors } {
  const errors: GroupFormErrors = {};

  const name = values.name.trim();
  if (name.length === 0) {
    errors.name = 'required';
  } else if (name.length > MAX_GROUP_NAME_LENGTH) {
    errors.name = 'tooLong';
  }

  if (values.description.length > MAX_DESCRIPTION_LENGTH) {
    errors.description = 'tooLong';
  }

  const trimmedCoverUrl = values.coverImageUrl.trim();
  if (
    values.coverMode === 'custom' &&
    values.coverImageTab === 'url' &&
    trimmedCoverUrl.length > 0 &&
    !isValidHttpUrl(trimmedCoverUrl)
  ) {
    errors.coverImageUrl = 'invalidUrl';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const itemIds = [...new Set(values.itemIds)].sort(compareLex);
  const memberSet = new Set(itemIds);
  const selectedCoverItemId =
    values.coverItemId.trim().length > 0 && memberSet.has(values.coverItemId.trim())
      ? values.coverItemId.trim()
      : null;

  if (mode === 'create') {
    const payload: CreateGroupInput = {
      name,
      description: values.description,
      itemIds,
    };
    if (values.coverMode === 'item' && selectedCoverItemId !== null) {
      payload.coverItemId = selectedCoverItemId;
    } else if (
      values.coverMode === 'custom' &&
      values.coverImageTab === 'url' &&
      trimmedCoverUrl.length > 0
    ) {
      payload.coverImageUrl = trimmedCoverUrl;
    }
    return { ok: true, payload };
  }

  const payload: UpdateGroupInput = {
    name,
    description: values.description,
    itemIds,
  };

  if (values.coverMode === 'auto') {
    payload.coverItemId = null;
    payload.coverImageUrl = null;
  } else if (values.coverMode === 'item') {
    payload.coverItemId = selectedCoverItemId;
    if (selectedCoverItemId === null) {
      payload.coverImageUrl = null;
    }
  } else if (values.coverImageTab === 'url') {
    if (trimmedCoverUrl.length > 0) {
      payload.coverImageUrl = trimmedCoverUrl;
    } else if (existingGroup?.coverImage?.kind === 'url') {
      payload.coverImageUrl = null;
    }
  }

  return { ok: true, payload };
}

export function viewToFormValues(
  view: ViewConfigDto | null,
  defaultCurrency: string,
): ViewFormValues {
  if (view === null) {
    return {
      name: '',
      description: '',
      selectionMode: 'dynamic',
      filterCurrency: defaultCurrency,
      minPrice: '',
      maxPrice: '',
      filterTagsInput: '',
      includedItemIds: [],
      excludedItemIds: [],
    };
  }

  return {
    name: view.name,
    description: view.description,
    selectionMode: view.selectionMode,
    filterCurrency: view.filterCurrency ?? defaultCurrency,
    minPrice: view.minPrice !== null ? String(view.minPrice) : '',
    maxPrice: view.maxPrice !== null ? String(view.maxPrice) : '',
    filterTagsInput: view.filterTags.join(', '),
    includedItemIds: [...view.includedItemIds],
    excludedItemIds: [...view.excludedItemIds],
  };
}

// ADR 0003: manual views forbid exclude overrides; switching clears excludedItemIds cleanly.
export function switchViewSelectionMode(
  values: ViewFormValues,
  nextMode: ViewSelectionMode,
): ViewFormValues {
  if (nextMode === values.selectionMode) {
    return values;
  }
  return {
    ...values,
    selectionMode: nextMode,
    excludedItemIds: nextMode === 'manual' ? [] : values.excludedItemIds,
  };
}

// Enforce mutual exclusion between pinned (included) and excluded items so invalid overlapping payloads cannot be built.
export function toggleIncludedItem(values: ViewFormValues, itemId: string): ViewFormValues {
  const alreadyIncluded = values.includedItemIds.includes(itemId);
  if (alreadyIncluded) {
    return {
      ...values,
      includedItemIds: values.includedItemIds.filter((id) => id !== itemId),
    };
  }
  return {
    ...values,
    includedItemIds: [...values.includedItemIds, itemId],
    excludedItemIds: values.excludedItemIds.filter((id) => id !== itemId),
  };
}

export function toggleExcludedItem(values: ViewFormValues, itemId: string): ViewFormValues {
  if (values.selectionMode === 'manual') {
    return values;
  }
  const alreadyExcluded = values.excludedItemIds.includes(itemId);
  if (alreadyExcluded) {
    return {
      ...values,
      excludedItemIds: values.excludedItemIds.filter((id) => id !== itemId),
    };
  }
  return {
    ...values,
    excludedItemIds: [...values.excludedItemIds, itemId],
    includedItemIds: values.includedItemIds.filter((id) => id !== itemId),
  };
}

export function toggleFilterTagToken(rawInput: string, tag: string): string {
  const normalizedTarget = tag.trim().toLowerCase();
  const { tags } = parseTagsInput(rawInput);
  const exists = tags.includes(normalizedTarget);
  const next = exists ? tags.filter((t) => t !== normalizedTarget) : [...tags, normalizedTarget];
  next.sort(compareLex);
  return next.join(', ');
}

export function isViewDraftRuleDirty(values: ViewFormValues, savedView: ViewConfigDto | null): boolean {
  if (savedView === null) {
    return true;
  }
  if (values.selectionMode !== savedView.selectionMode) {
    return true;
  }

  const sameStringSet = (a: readonly string[], b: readonly string[]): boolean => {
    const sa = [...new Set(a)].sort(compareLex);
    const sb = [...new Set(b)].sort(compareLex);
    return sa.length === sb.length && sa.every((value, idx) => value === sb[idx]);
  };

  if (!sameStringSet(values.includedItemIds, savedView.includedItemIds)) {
    return true;
  }
  if (values.selectionMode === 'manual') {
    return false;
  }

  if (!sameStringSet(values.excludedItemIds, savedView.excludedItemIds)) {
    return true;
  }

  const { tags, invalidTags } = parseTagsInput(values.filterTagsInput);
  if (invalidTags.length > 0 || !sameStringSet(tags, savedView.filterTags)) {
    return true;
  }

  const minPrice = parsePriceInput(values.minPrice);
  const maxPrice = parsePriceInput(values.maxPrice);
  if (minPrice === 'invalid' || maxPrice === 'invalid') {
    return true;
  }
  if (minPrice !== savedView.minPrice || maxPrice !== savedView.maxPrice) {
    return true;
  }

  const hasBounds = minPrice !== null || maxPrice !== null;
  const effectiveCurrency = hasBounds ? values.filterCurrency.trim().toUpperCase() : null;
  if (effectiveCurrency !== savedView.filterCurrency) {
    return true;
  }

  return false;
}

export function validateAndBuildViewPayload(
  values: ViewFormValues,
): { ok: true; payload: CreateViewInput } | { ok: false; errors: ViewFormErrors } {
  const errors: ViewFormErrors = {};

  const name = values.name.trim();
  if (name.length === 0) {
    errors.name = 'required';
  } else if (name.length > MAX_VIEW_NAME_LENGTH) {
    errors.name = 'tooLong';
  }

  if (values.description.length > MAX_DESCRIPTION_LENGTH) {
    errors.description = 'tooLong';
  }

  const includedSet = new Set(values.includedItemIds);

  if (values.selectionMode === 'manual') {
    if (Object.keys(errors).length > 0) {
      return { ok: false, errors };
    }
    return {
      ok: true,
      payload: {
        name,
        description: values.description,
        selectionMode: 'manual',
        filterCurrency: null,
        minPrice: null,
        maxPrice: null,
        filterTags: [],
        includedItemIds: [...includedSet].sort(compareLex),
        excludedItemIds: [],
      },
    };
  }

  const minPrice = parsePriceInput(values.minPrice);
  const maxPrice = parsePriceInput(values.maxPrice);
  if (minPrice === 'invalid') {
    errors.minPrice = 'invalidPrice';
  }
  if (maxPrice === 'invalid') {
    errors.maxPrice = 'invalidPrice';
  }
  if (
    minPrice !== null &&
    minPrice !== 'invalid' &&
    maxPrice !== null &&
    maxPrice !== 'invalid' &&
    minPrice > maxPrice
  ) {
    errors.minPrice = 'minGreaterThanMax';
  }

  const hasBounds =
    (minPrice !== null && minPrice !== 'invalid') || (maxPrice !== null && maxPrice !== 'invalid');
  const normalizedCurrency = values.filterCurrency.trim().toUpperCase();
  if (hasBounds && !ISO_CURRENCY_PATTERN.test(normalizedCurrency)) {
    errors.filterCurrency = 'invalidCurrency';
  }

  const { tags, invalidTags } = parseTagsInput(values.filterTagsInput);
  if (invalidTags.length > 0) {
    errors.filterTags = 'invalidTag';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const excludedIds = [...new Set(values.excludedItemIds)]
    .filter((id) => !includedSet.has(id))
    .sort(compareLex);

  return {
    ok: true,
    payload: {
      name,
      description: values.description,
      selectionMode: 'dynamic',
      filterCurrency: hasBounds ? normalizedCurrency : null,
      minPrice: minPrice === 'invalid' ? null : minPrice,
      maxPrice: maxPrice === 'invalid' ? null : maxPrice,
      filterTags: tags,
      includedItemIds: [...includedSet].sort(compareLex),
      excludedItemIds: excludedIds,
    },
  };
}

function isValidFxRate(rate: number | undefined): rate is number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0;
}

export function convertMinorWithRates(
  amountMinor: number,
  sourceCurrency: string,
  targetCurrency: string,
  rates: Record<string, number>,
): number | null {
  if (sourceCurrency === targetCurrency) {
    return amountMinor;
  }
  const sourceRate = rates[sourceCurrency];
  const targetRate = rates[targetCurrency];
  if (!isValidFxRate(sourceRate) || !isValidFxRate(targetRate)) {
    return null;
  }
  return Math.round(amountMinor * (targetRate / sourceRate));
}

export interface DraftPreviewResult {
  items: PreviewItemDto[];
  missingFxCurrencies: string[];
}

export type ViewPreviewDisplayMode = 'loading' | 'error' | 'saved' | 'draft';

// Never fall back to stale server items or draft math when an authoritative saved preview fetch fails.
export function resolveViewPreviewMode(params: {
  hasSavedView: boolean;
  isDirty: boolean;
  previewLoading: boolean;
  previewError: string | null;
  hasServerItems: boolean;
}): ViewPreviewDisplayMode {
  if (!params.hasSavedView || params.isDirty) {
    return 'draft';
  }
  if (params.previewLoading) {
    return 'loading';
  }
  if (params.previewError !== null) {
    return 'error';
  }
  return params.hasServerItems ? 'saved' : 'loading';
}

// Client-side draft view evaluator mirroring ADR 0003 semantics verbatim (zero reservation state).
export function evaluateViewPreviewDraft(
  catalogItems: readonly AdminItemDto[],
  draft: ViewFormValues,
  rates: Record<string, number>,
  displayCurrency: string | null,
): DraftPreviewResult {
  const activeItems = catalogItems
    .filter((item) => item.archivedAt === null)
    .sort((a, b) => {
      if (a.createdAt !== b.createdAt) {
        return a.createdAt > b.createdAt ? -1 : 1;
      }
      return compareLex(a.id, b.id);
    });

  const includedSet = new Set(draft.includedItemIds);
  const missingCurrencies = new Set<string>();
  // Match FxService.convertMinor (ADR 0003): only flag currencies lacking a valid positive rate.
  const recordMissingFxCurrencies = (sourceCurrency: string, targetCurrency: string): void => {
    if (!isValidFxRate(rates[sourceCurrency])) {
      missingCurrencies.add(sourceCurrency);
    }
    if (!isValidFxRate(rates[targetCurrency])) {
      missingCurrencies.add(targetCurrency);
    }
  };

  const toPreviewItem = (item: AdminItemDto): PreviewItemDto => {
    let convertedPrice: MoneyDto | null = null;
    if (displayCurrency !== null && item.price !== null) {
      const convertedMinor = convertMinorWithRates(
        Math.round(item.price.amount * 100),
        item.price.currency,
        displayCurrency,
        rates,
      );
      if (convertedMinor === null) {
        recordMissingFxCurrencies(item.price.currency, displayCurrency);
      } else {
        convertedPrice = {
          amount: convertedMinor / 100,
          currency: displayCurrency,
        };
      }
    }
    return { ...item, convertedPrice };
  };

  if (draft.selectionMode === 'manual') {
    return {
      items: activeItems.filter((item) => includedSet.has(item.id)).map(toPreviewItem),
      missingFxCurrencies: [...missingCurrencies].sort(compareLex),
    };
  }

  const excludedSet = new Set(draft.excludedItemIds);
  const { tags } = parseTagsInput(draft.filterTagsInput);
  const filterTagSet = new Set(tags);

  const parsedMin = parsePriceInput(draft.minPrice);
  const parsedMax = parsePriceInput(draft.maxPrice);
  const minMinor = parsedMin !== null && parsedMin !== 'invalid' ? Math.round(parsedMin * 100) : null;
  const maxMinor = parsedMax !== null && parsedMax !== 'invalid' ? Math.round(parsedMax * 100) : null;
  const hasPriceBounds = minMinor !== null || maxMinor !== null;
  const filterCurrency = draft.filterCurrency.trim().toUpperCase();

  const matched: PreviewItemDto[] = [];
  for (const item of activeItems) {
    if (excludedSet.has(item.id)) {
      continue;
    }

    if (includedSet.has(item.id)) {
      matched.push(toPreviewItem(item));
      continue;
    }

    if (filterTagSet.size > 0 && !item.tags.some((tag) => filterTagSet.has(tag))) {
      continue;
    }

    if (hasPriceBounds) {
      if (item.price === null || !ISO_CURRENCY_PATTERN.test(filterCurrency)) {
        continue;
      }
      const convertedMinor = convertMinorWithRates(
        Math.round(item.price.amount * 100),
        item.price.currency,
        filterCurrency,
        rates,
      );
      if (convertedMinor === null) {
        recordMissingFxCurrencies(item.price.currency, filterCurrency);
        continue;
      }
      if (minMinor !== null && convertedMinor < minMinor) {
        continue;
      }
      if (maxMinor !== null && convertedMinor > maxMinor) {
        continue;
      }
    }

    matched.push(toPreviewItem(item));
  }

  return {
    items: matched,
    missingFxCurrencies: [...missingCurrencies].sort(compareLex),
  };
}
