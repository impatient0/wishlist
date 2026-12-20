import { describe, expect, it } from 'vitest';
import type { PublicItemDto } from './api';
import {
  ALL_TAG,
  collectViewTags,
  countMyReservations,
  indexAndFilterItems,
  updateItemReservationStatus,
} from './viewState';

const ITEMS: PublicItemDto[] = [
  {
    id: 'i1',
    name: 'Keyboard',
    description: '',
    link: null,
    price: { amount: 12000, currency: 'RUB' },
    convertedPrice: null,
    tags: ['tech', 'desk'],
    image: null,
    reservationStatus: 'available',
  },
  {
    id: 'i2',
    name: 'Kettle',
    description: '',
    link: null,
    price: { amount: 165, currency: 'USD' },
    convertedPrice: null,
    tags: ['кофе', 'дом'],
    image: null,
    reservationStatus: 'reserved_by_other',
  },
  {
    id: 'i3',
    name: 'Book',
    description: '',
    link: null,
    price: { amount: 2650, currency: 'RUB' },
    convertedPrice: null,
    tags: ['книги', 'tech'],
    image: null,
    reservationStatus: 'reserved_by_me',
  },
];

describe('public view state helpers', () => {
  it('collects unique sorted tags across items', () => {
    expect(collectViewTags(ITEMS)).toEqual(['desk', 'tech', 'дом', 'книги', 'кофе']);
  });

  it('preserves stable 1-based catalog numbers across availability and tag filters', () => {
    expect(indexAndFilterItems(ITEMS, 'available', ALL_TAG).map((x) => [x.catalogNumber, x.item.id])).toEqual([
      [1, 'i1'],
    ]);
    expect(indexAndFilterItems(ITEMS, 'all', ALL_TAG).map((x) => [x.catalogNumber, x.item.id])).toEqual([
      [1, 'i1'],
      [2, 'i2'],
      [3, 'i3'],
    ]);
    expect(indexAndFilterItems(ITEMS, 'mine', ALL_TAG).map((x) => [x.catalogNumber, x.item.id])).toEqual([
      [3, 'i3'],
    ]);
    expect(indexAndFilterItems(ITEMS, 'all', 'tech').map((x) => [x.catalogNumber, x.item.id])).toEqual([
      [1, 'i1'],
      [3, 'i3'],
    ]);
  });

  it('counts and updates reservation statuses immutably', () => {
    expect(countMyReservations(ITEMS)).toBe(1);
    const updated = updateItemReservationStatus(ITEMS, 'i1', 'reserved_by_me');
    expect(countMyReservations(updated)).toBe(2);
    expect(ITEMS[0]?.reservationStatus).toBe('available');
    expect(updated[0]?.reservationStatus).toBe('reserved_by_me');
  });
});
