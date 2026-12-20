import type { PublicItemDto, ReservationStatus } from './api';

export type AvailabilityFilter = 'available' | 'all' | 'mine';
export type DisplayCurrency = 'ORIG' | 'RUB' | 'USD' | 'EUR';

export const ALL_TAG = '__all__';

export interface IndexedPublicItem {
  catalogNumber: number;
  item: PublicItemDto;
}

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

// Assign stable 1-based catalog numbers before applying tab/tag filters so № XX never jumps when switching filters.
export function indexAndFilterItems(
  items: readonly PublicItemDto[],
  avail: AvailabilityFilter,
  selectedTag: string,
): IndexedPublicItem[] {
  const result: IndexedPublicItem[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    if (selectedTag !== ALL_TAG && !item.tags.includes(selectedTag)) {
      continue;
    }
    if (avail === 'available' && item.reservationStatus !== 'available') {
      continue;
    }
    if (avail === 'mine' && item.reservationStatus !== 'reserved_by_me') {
      continue;
    }
    result.push({ catalogNumber: i + 1, item });
  }
  return result;
}

export function updateItemReservationStatus(
  items: readonly PublicItemDto[],
  itemId: string,
  reservationStatus: ReservationStatus,
): PublicItemDto[] {
  return items.map((item) => (item.id === itemId ? { ...item, reservationStatus } : item));
}
