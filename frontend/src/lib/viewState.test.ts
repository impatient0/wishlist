import { describe, expect, it } from 'vitest';
import type { PublicItemDto, PublicItemGroupDto } from './api';
import {
  ALL_TAG,
  applyGroupReservation,
  applyGroupUnreservation,
  buildBroadsheetEntries,
  collectViewTags,
  countMyReservations,
  filterPublicItems,
  getGroupReservationStatus,
  resolveGroupCover,
  resolveSlipModalAfterUnreserve,
  sortGroupOptions,
} from './viewState';

function makeItem(overrides: Partial<PublicItemDto> & { id: string }): PublicItemDto {
  return {
    name: `Item ${overrides.id}`,
    description: '',
    link: null,
    price: { amount: 100, currency: 'USD' },
    convertedPrice: null,
    tags: ['tech'],
    image: null,
    groupId: null,
    reservationStatus: 'available',
    ...overrides,
  };
}

function makeImg(url: string) {
  return {
    kind: 'upload' as const,
    url,
    width: 1200,
    height: 900,
    bgColor: null,
    contentBox: null,
  };
}

const KEYBOARD_GROUP: PublicItemGroupDto = {
  id: 'grp-kb',
  name: 'PC Mechanical Keyboard',
  description: 'Pick any one depending on budget.',
  coverItemId: null,
  coverImage: null,
};

const ITEMS: PublicItemDto[] = [
  makeItem({
    id: 'i1',
    name: 'Keyboard',
    price: { amount: 12000, currency: 'RUB' },
    tags: ['tech', 'desk'],
    reservationStatus: 'available',
  }),
  makeItem({
    id: 'i2',
    name: 'Kettle',
    price: { amount: 165, currency: 'USD' },
    tags: ['кофе', 'дом'],
    reservationStatus: 'reserved_by_other',
  }),
  makeItem({
    id: 'i3',
    name: 'Book',
    price: { amount: 2650, currency: 'RUB' },
    tags: ['книги', 'tech'],
    reservationStatus: 'reserved_by_me',
  }),
];

describe('public view state helpers', () => {
  it('collects unique sorted tags across items', () => {
    expect(collectViewTags(ITEMS)).toEqual(['desk', 'tech', 'дом', 'книги', 'кофе']);
  });

  it('filters individual items by availability tab and rubric tag before folding', () => {
    const groupItems: PublicItemDto[] = [
      makeItem({ id: 'kb-3', groupId: 'grp-kb', tags: ['tech', 'ergo'], reservationStatus: 'reserved_by_me_sibling' }),
      makeItem({ id: 'kb-2', groupId: 'grp-kb', tags: ['tech', 'topre'], reservationStatus: 'reserved_by_me' }),
      makeItem({ id: 'kb-1', groupId: 'grp-kb', tags: ['tech', 'desk'], reservationStatus: 'reserved_by_me_sibling' }),
      makeItem({ id: 'kettle', groupId: null, tags: ['coffee'], reservationStatus: 'available' }),
    ];

    expect(filterPublicItems(groupItems, 'available', ALL_TAG).map((x) => x.id)).toEqual(['kettle']);
    expect(filterPublicItems(groupItems, 'mine', ALL_TAG).map((x) => x.id)).toEqual(['kb-2']);
    expect(filterPublicItems(groupItems, 'all', ALL_TAG).map((x) => x.id)).toEqual([
      'kb-3',
      'kb-2',
      'kb-1',
      'kettle',
    ]);
    expect(filterPublicItems(groupItems, 'all', 'topre').map((x) => x.id)).toEqual(['kb-2']);
    expect(countMyReservations(groupItems)).toBe(1);
  });

  it('folds >= 2 surviving grouped items at the first member position and unwraps single survivors', () => {
    const items: PublicItemDto[] = [
      makeItem({ id: 'kettle', tags: ['coffee'] }),
      makeItem({ id: 'kb-3', groupId: 'grp-kb', price: { amount: 495, currency: 'USD' }, tags: ['tech', 'ergo'] }),
      makeItem({ id: 'book', tags: ['books'] }),
      makeItem({ id: 'kb-1', groupId: 'grp-kb', price: { amount: 210, currency: 'USD' }, tags: ['tech', 'desk'] }),
      makeItem({ id: 'orphan', groupId: 'unknown-group', tags: ['misc'] }),
    ];

    const entries = buildBroadsheetEntries(items, [KEYBOARD_GROUP]);
    expect(entries.map((entry) => `${entry.kind}:${entry.id}`)).toEqual([
      'single:kettle',
      'group:grp-kb',
      'single:book',
      'single:orphan',
    ]);

    const groupEntry = entries[1]!;
    expect(groupEntry.kind).toBe('group');
    if (groupEntry.kind === 'group') {
      expect(groupEntry.items.map((x) => x.id)).toEqual(['kb-1', 'kb-3']);
      expect(groupEntry.tags).toEqual(['tech', 'ergo', 'desk']);
    }

    // Narrow #tag leaves only 1 option -> unwraps to plain single card with zero group chrome.
    const narrow = buildBroadsheetEntries(filterPublicItems(items, 'all', 'ergo'), [KEYBOARD_GROUP]);
    expect(narrow).toHaveLength(1);
    expect(narrow[0]?.kind).toBe('single');
    expect(narrow[0]?.id).toBe('kb-3');

    // My picks keeps only 1 concrete claimed item per group -> unwraps to plain single card.
    const claimed = [
      makeItem({ id: 'kb-3', groupId: 'grp-kb', reservationStatus: 'reserved_by_me_sibling' }),
      makeItem({ id: 'kb-2', groupId: 'grp-kb', reservationStatus: 'reserved_by_me' }),
    ];
    const mineEntries = buildBroadsheetEntries(filterPublicItems(claimed, 'mine', ALL_TAG), [KEYBOARD_GROUP]);
    expect(mineEntries).toHaveLength(1);
    expect(mineEntries[0]?.kind).toBe('single');
    expect(mineEntries[0]?.id).toBe('kb-2');
  });

  it('sorts group options ascending by convertedPrice, falling back to currency and input order for unpriced items', () => {
    const converted = [
      makeItem({
        id: 'expensive',
        price: { amount: 495, currency: 'USD' },
        convertedPrice: { amount: 45540, currency: 'RUB' },
      }),
      makeItem({ id: 'unpriced-newer', price: null, convertedPrice: null }),
      makeItem({
        id: 'cheapest-eur',
        price: { amount: 180, currency: 'EUR' },
        convertedPrice: { amount: 18000, currency: 'RUB' },
      }),
      makeItem({
        id: 'mid-rub',
        price: { amount: 22000, currency: 'RUB' },
        convertedPrice: { amount: 22000, currency: 'RUB' },
      }),
      makeItem({ id: 'unpriced-older', price: null, convertedPrice: null }),
    ];
    expect(sortGroupOptions(converted).map((x) => x.id)).toEqual([
      'cheapest-eur',
      'mid-rub',
      'expensive',
      'unpriced-newer',
      'unpriced-older',
    ]);

    const origMixed = [
      makeItem({ id: 'usd-high', price: { amount: 300, currency: 'USD' } }),
      makeItem({ id: 'rub-newer-tie', price: { amount: 5000, currency: 'RUB' } }),
      makeItem({ id: 'usd-low', price: { amount: 100, currency: 'USD' } }),
      makeItem({ id: 'rub-older-tie', price: { amount: 5000, currency: 'RUB' } }),
      makeItem({ id: 'rub-high', price: { amount: 9000, currency: 'RUB' } }),
    ];
    expect(sortGroupOptions(origMixed).map((x) => x.id)).toEqual([
      'rub-newer-tie',
      'rub-older-tie',
      'rub-high',
      'usd-low',
      'usd-high',
    ]);
  });

  it('resolves dedicated cover, selected coverItemId with newest-imaged fallback, specimen strip, and typo mode', () => {
    const newest = makeItem({ id: 'kb-3', groupId: 'grp-kb', price: { amount: 495, currency: 'USD' }, image: makeImg('/u/3.png') });
    const midNoImg = makeItem({ id: 'kb-2', groupId: 'grp-kb', price: { amount: 340, currency: 'USD' }, image: null });
    const oldest = makeItem({ id: 'kb-1', groupId: 'grp-kb', price: { amount: 210, currency: 'USD' }, image: makeImg('/u/1.png') });
    const extra = makeItem({ id: 'kb-4', groupId: 'grp-kb', price: { amount: 600, currency: 'USD' }, image: makeImg('/u/4.png') });
    const visible = [extra, newest, midNoImg, oldest];
    const sorted = sortGroupOptions(visible);

    // 1. Dedicated coverImage wins.
    const dedicated = resolveGroupCover(
      { ...KEYBOARD_GROUP, coverImage: makeImg('/u/dedicated.png') },
      visible,
      sorted,
    );
    expect(dedicated).toEqual({ mode: 'single-cover', image: makeImg('/u/dedicated.png') });

    // 2. coverItemId pointing to imaged visible item uses that item's photo.
    const selected = resolveGroupCover(
      { ...KEYBOARD_GROUP, coverItemId: 'kb-1' },
      visible,
      sorted,
    );
    expect(selected).toEqual({ mode: 'single-cover', image: makeImg('/u/1.png') });

    // 3. coverItemId pointing to photo-less item falls back to newest visible imaged item (backend order).
    const photolessSelected = resolveGroupCover(
      { ...KEYBOARD_GROUP, coverItemId: 'kb-2' },
      visible,
      sorted,
    );
    expect(photolessSelected).toEqual({ mode: 'single-cover', image: makeImg('/u/4.png') });

    // 4. coverItemId missing from surviving #tag items falls back to newest visible imaged item.
    const filteredOutSelected = resolveGroupCover(
      { ...KEYBOARD_GROUP, coverItemId: 'hidden-id' },
      [newest, oldest],
      sortGroupOptions([newest, oldest]),
    );
    expect(filteredOutSelected).toEqual({ mode: 'single-cover', image: makeImg('/u/3.png') });

    // 5. No dedicated cover & no coverItemId: up to 3 imaged options sorted ascending by price.
    const strip = resolveGroupCover(KEYBOARD_GROUP, visible, sorted);
    expect(strip.mode).toBe('strip');
    if (strip.mode === 'strip') {
      expect(strip.items.map((x) => x.id)).toEqual(['kb-1', 'kb-3', 'kb-4']);
    }

    // 6. Only 1 imaged option collapses cleanly to single-cover.
    const oneImg = resolveGroupCover(KEYBOARD_GROUP, [midNoImg, oldest], [oldest, midNoImg]);
    expect(oneImg).toEqual({ mode: 'single-cover', image: makeImg('/u/1.png') });

    // 7. Zero imaged options falls back to typo display ad (both strip and coverItemId modes).
    const noImgs = [makeItem({ id: 'a', image: null }), makeItem({ id: 'b', image: null })];
    expect(resolveGroupCover(KEYBOARD_GROUP, noImgs, noImgs)).toEqual({ mode: 'typo' });
    expect(resolveGroupCover({ ...KEYBOARD_GROUP, coverItemId: 'a' }, noImgs, noImgs)).toEqual({
      mode: 'typo',
    });
  });

  it('derives group reservation status including filtered-out reserved_by_me siblings', () => {
    expect(
      getGroupReservationStatus([
        makeItem({ id: 'a', reservationStatus: 'reserved_by_me_sibling' }),
        makeItem({ id: 'b', reservationStatus: 'reserved_by_me_sibling' }),
      ]),
    ).toBe('reserved_by_me');
    expect(
      getGroupReservationStatus([
        makeItem({ id: 'a', reservationStatus: 'reserved_by_other' }),
        makeItem({ id: 'b', reservationStatus: 'reserved_by_other' }),
      ]),
    ).toBe('reserved_by_other');
    expect(
      getGroupReservationStatus([
        makeItem({ id: 'a', reservationStatus: 'available' }),
        makeItem({ id: 'b', reservationStatus: 'available' }),
      ]),
    ).toBe('available');
  });

  it('applies atomic group reserve, swap, and unreserve transitions without mutating inputs', () => {
    const initial: PublicItemDto[] = [
      makeItem({ id: 'kb-1', groupId: 'grp-kb', reservationStatus: 'available' }),
      makeItem({ id: 'kb-2', groupId: 'grp-kb', reservationStatus: 'available' }),
      makeItem({ id: 'kb-3', groupId: 'grp-kb', reservationStatus: 'available' }),
      makeItem({ id: 'solo-other', groupId: null, reservationStatus: 'reserved_by_other' }),
    ];

    const claimed = applyGroupReservation(initial, 'kb-2');
    expect(claimed.map((x) => x.reservationStatus)).toEqual([
      'reserved_by_me_sibling',
      'reserved_by_me',
      'reserved_by_me_sibling',
      'reserved_by_other',
    ]);
    expect(initial[1]?.reservationStatus).toBe('available');

    const swapped = applyGroupReservation(claimed, 'kb-1', 'kb-2');
    expect(swapped.map((x) => x.reservationStatus)).toEqual([
      'reserved_by_me',
      'reserved_by_me_sibling',
      'reserved_by_me_sibling',
      'reserved_by_other',
    ]);
    expect(countMyReservations(swapped)).toBe(1);

    const released = applyGroupUnreservation(swapped, 'kb-1');
    expect(released.map((x) => x.reservationStatus)).toEqual([
      'available',
      'available',
      'available',
      'reserved_by_other',
    ]);
    expect(countMyReservations(released)).toBe(0);
  });

  it('clears backToItemId when unreserving the original pick inside GroupCatalogueSlipModal', () => {
    const groupModal = {
      kind: 'group' as const,
      groupId: 'grp-kb',
      backToItemId: 'kb-2',
    };
    expect(resolveSlipModalAfterUnreserve(groupModal, 'kb-2', 'mine')).toEqual({
      kind: 'group',
      groupId: 'grp-kb',
      backToItemId: null,
    });
    expect(resolveSlipModalAfterUnreserve(groupModal, 'kb-2', 'all')).toEqual({
      kind: 'group',
      groupId: 'grp-kb',
      backToItemId: null,
    });
    expect(resolveSlipModalAfterUnreserve(groupModal, 'kb-1', 'mine')).toBe(groupModal);

    const singleModal = { kind: 'single' as const, itemId: 'kb-2' };
    expect(resolveSlipModalAfterUnreserve(singleModal, 'kb-2', 'mine')).toBeNull();
    expect(resolveSlipModalAfterUnreserve(singleModal, 'kb-2', 'all')).toBe(singleModal);
    expect(resolveSlipModalAfterUnreserve(null, 'kb-2', 'mine')).toBeNull();
  });
});
