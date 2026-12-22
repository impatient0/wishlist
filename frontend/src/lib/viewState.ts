import type {
  ItemImageDto,
  PublicItemDto,
  PublicItemGroupDto,
} from './api';

export type AvailabilityFilter = 'available' | 'all' | 'mine';
export type DisplayCurrency = 'ORIG' | 'RUB' | 'USD' | 'EUR';
export type GroupReservationStatus = 'available' | 'reserved_by_me' | 'reserved_by_other';

export type SlipModalState =
  | { kind: 'single'; itemId: string }
  | { kind: 'group'; groupId: string; backToItemId: string | null };

export type ResolvedGroupCover =
  | { mode: 'single-cover'; image: ItemImageDto }
  | { mode: 'strip'; items: PublicItemDto[] }
  | { mode: 'typo' };

export interface SingleBroadsheetEntry {
  kind: 'single';
  id: string;
  item: PublicItemDto;
}

export interface GroupBroadsheetEntry {
  kind: 'group';
  id: string;
  group: PublicItemGroupDto;
  items: PublicItemDto[];
  cover: ResolvedGroupCover;
  tags: string[];
  reservationStatus: GroupReservationStatus;
}

export type BroadsheetEntry = SingleBroadsheetEntry | GroupBroadsheetEntry;

export const ALL_TAG = '__all__';

export const DISPLAY_CURRENCIES: ReadonlyArray<{ code: DisplayCurrency; glyph: string | null }> = [
  { code: 'ORIG', glyph: null },
  { code: 'RUB', glyph: '₽' },
  { code: 'USD', glyph: '$' },
  { code: 'EUR', glyph: '€' },
];

export function collectViewTags(items: readonly PublicItemDto[]): string[] {
  const unique = new Set<string>();
  for (const item of items) {
    for (const tag of item.tags) {
      unique.add(tag);
    }
  }
  return [...unique].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function countMyReservations(items: readonly PublicItemDto[]): number {
  let count = 0;
  for (const item of items) {
    if (item.reservationStatus === 'reserved_by_me') {
      count += 1;
    }
  }
  return count;
}

// ADR 0009 & DESIGN.md §5.2: filter individual items before folding by groupId (no sequential № XX numbers).
export function filterPublicItems(
  items: readonly PublicItemDto[],
  avail: AvailabilityFilter,
  selectedTag: string,
): PublicItemDto[] {
  const result: PublicItemDto[] = [];
  for (const item of items) {
    if (selectedTag !== ALL_TAG && !item.tags.includes(selectedTag)) {
      continue;
    }
    if (avail === 'available' && item.reservationStatus !== 'available') {
      continue;
    }
    if (avail === 'mine' && item.reservationStatus !== 'reserved_by_me') {
      continue;
    }
    result.push(item);
  }
  return result;
}

// ADR 0009: sort group options ascending by FX-normalized price, falling back to original currency and input order (created_at DESC, id ASC).
export function sortGroupOptions(items: readonly PublicItemDto[]): PublicItemDto[] {
  return items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const aUnpriced = a.item.price === null;
      const bUnpriced = b.item.price === null;
      if (aUnpriced !== bUnpriced) {
        return aUnpriced ? 1 : -1;
      }
      if (aUnpriced && bUnpriced) {
        return a.idx - b.idx;
      }

      const aHasConverted = a.item.convertedPrice !== null;
      const bHasConverted = b.item.convertedPrice !== null;
      if (aHasConverted !== bHasConverted) {
        return aHasConverted ? -1 : 1;
      }

      const aMoney = a.item.convertedPrice ?? a.item.price!;
      const bMoney = b.item.convertedPrice ?? b.item.price!;
      if (aMoney.currency !== bMoney.currency) {
        return aMoney.currency < bMoney.currency ? -1 : 1;
      }
      if (aMoney.amount !== bMoney.amount) {
        return aMoney.amount - bMoney.amount;
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

// ADR 0009 & DESIGN.md §5.2: resolve dedicated cover, selected member cover (with newest imaged fallback), specimen strip, or typographic display ad.
export function resolveGroupCover(
  group: PublicItemGroupDto,
  visibleGroupItems: readonly PublicItemDto[],
  sortedGroupItems: readonly PublicItemDto[],
): ResolvedGroupCover {
  if (group.coverImage !== null) {
    return { mode: 'single-cover', image: group.coverImage };
  }

  if (group.coverItemId !== null) {
    const chosen = visibleGroupItems.find((item) => item.id === group.coverItemId);
    if (chosen !== undefined && chosen.image !== null) {
      return { mode: 'single-cover', image: chosen.image };
    }
    // visibleGroupItems preserves backend created_at DESC, id ASC ordering.
    const newestImaged = visibleGroupItems.find((item) => item.image !== null);
    if (newestImaged !== undefined && newestImaged.image !== null) {
      return { mode: 'single-cover', image: newestImaged.image };
    }
    return { mode: 'typo' };
  }

  const imagedSorted = sortedGroupItems.filter((item) => item.image !== null);
  if (imagedSorted.length >= 2) {
    return { mode: 'strip', items: imagedSorted.slice(0, 3) };
  }
  if (imagedSorted.length === 1 && imagedSorted[0]!.image !== null) {
    return { mode: 'single-cover', image: imagedSorted[0]!.image };
  }
  return { mode: 'typo' };
}

export function getGroupReservationStatus(
  items: readonly PublicItemDto[],
): GroupReservationStatus {
  let hasOther = false;
  for (const item of items) {
    if (
      item.reservationStatus === 'reserved_by_me' ||
      item.reservationStatus === 'reserved_by_me_sibling'
    ) {
      return 'reserved_by_me';
    }
    if (item.reservationStatus === 'reserved_by_other') {
      hasOther = true;
    }
  }
  return hasOther ? 'reserved_by_other' : 'available';
}

function collectGroupTags(items: readonly PublicItemDto[]): string[] {
  const unique = new Set<string>();
  for (const item of items) {
    for (const tag of item.tags) {
      unique.add(tag);
    }
  }
  return [...unique];
}

// ADR 0009: fold surviving items sharing a known groupId when >= 2 survive, otherwise unwrap to normal single-item cards.
export function buildBroadsheetEntries(
  filteredItems: readonly PublicItemDto[],
  groups: readonly PublicItemGroupDto[],
): BroadsheetEntry[] {
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const rawBuckets = new Map<
    string,
    { group: PublicItemGroupDto; items: PublicItemDto[] }
  >();
  const ordered: Array<
    { kind: 'single'; item: PublicItemDto } | { kind: 'bucket'; groupId: string }
  > = [];

  for (const item of filteredItems) {
    if (item.groupId === null || !groupsById.has(item.groupId)) {
      ordered.push({ kind: 'single', item });
      continue;
    }
    const existing = rawBuckets.get(item.groupId);
    if (existing !== undefined) {
      existing.items.push(item);
    } else {
      rawBuckets.set(item.groupId, {
        group: groupsById.get(item.groupId)!,
        items: [item],
      });
      ordered.push({ kind: 'bucket', groupId: item.groupId });
    }
  }

  return ordered.map((slot) => {
    if (slot.kind === 'single') {
      return { kind: 'single', id: slot.item.id, item: slot.item };
    }
    const bucket = rawBuckets.get(slot.groupId)!;
    if (bucket.items.length < 2) {
      const solo = bucket.items[0]!;
      return { kind: 'single', id: solo.id, item: solo };
    }
    const sortedItems = sortGroupOptions(bucket.items);
    return {
      kind: 'group',
      id: bucket.group.id,
      group: bucket.group,
      items: sortedItems,
      cover: resolveGroupCover(bucket.group, bucket.items, sortedItems),
      tags: collectGroupTags(bucket.items),
      reservationStatus: getGroupReservationStatus(bucket.items),
    };
  });
}

// ADR 0009: atomically mark the chosen option reserved_by_me and all siblings reserved_by_me_sibling.
export function applyGroupReservation(
  items: readonly PublicItemDto[],
  itemId: string,
  switchedFromItemId?: string,
): PublicItemDto[] {
  const target = items.find((item) => item.id === itemId);
  if (target === undefined) {
    return [...items];
  }
  if (target.groupId === null) {
    return items.map((item) =>
      item.id === itemId ? { ...item, reservationStatus: 'reserved_by_me' } : item,
    );
  }
  const groupId = target.groupId;
  return items.map((item) => {
    if (item.id === itemId) {
      return { ...item, reservationStatus: 'reserved_by_me' };
    }
    if (item.groupId === groupId) {
      return { ...item, reservationStatus: 'reserved_by_me_sibling' };
    }
    if (switchedFromItemId !== undefined && item.id === switchedFromItemId) {
      return { ...item, reservationStatus: 'available' };
    }
    return item;
  });
}

// ADR 0009: release the claimed item and any reserved_by_me_sibling markers in the same group.
export function applyGroupUnreservation(
  items: readonly PublicItemDto[],
  itemId: string,
): PublicItemDto[] {
  const target = items.find((item) => item.id === itemId);
  if (target === undefined) {
    return [...items];
  }
  if (target.groupId === null) {
    return items.map((item) =>
      item.id === itemId ? { ...item, reservationStatus: 'available' } : item,
    );
  }
  const groupId = target.groupId;
  return items.map((item) => {
    if (
      item.groupId === groupId &&
      (item.id === itemId || item.reservationStatus === 'reserved_by_me_sibling')
    ) {
      return { ...item, reservationStatus: 'available' };
    }
    return item;
  });
}

// ADR 0009: clear backToItemId when cancelling the claimed option inside a Group Catalogue Slip so neither
// "← Back to my pick" nor keptToast fires for an already-cancelled reservation.
export function resolveSlipModalAfterUnreserve(
  activeModal: SlipModalState | null,
  unreservedItemId: string,
  avail: AvailabilityFilter,
): SlipModalState | null {
  if (activeModal === null) {
    return null;
  }
  if (activeModal.kind === 'single') {
    return avail === 'mine' ? null : activeModal;
  }
  if (activeModal.backToItemId === unreservedItemId) {
    return { ...activeModal, backToItemId: null };
  }
  return activeModal;
}
