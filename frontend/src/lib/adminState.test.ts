import { describe, expect, it } from 'vitest';
import { ApiError, type AdminItemDto, type ViewConfigDto } from './api';
import {
  MAX_IMAGE_BYTES,
  buildCurrencyOptions,
  collectAdminTags,
  evaluateViewPreviewDraft,
  filterLedgerItemsByStatus,
  isItemReservedError,
  isUnauthorizedError,
  isViewDraftRuleDirty,
  itemToFormValues,
  parsePriceInput,
  parseTagsInput,
  resolveViewPreviewMode,
  switchViewSelectionMode,
  toggleExcludedItem,
  toggleFilterTagToken,
  toggleIncludedItem,
  validateAndBuildItemPayload,
  validateAndBuildViewPayload,
  validateImageFile,
  viewToFormValues,
} from './adminState';

function makeItem(overrides: Partial<AdminItemDto> & { id: string; name: string }): AdminItemDto {
  return {
    description: '',
    link: null,
    price: null,
    tags: [],
    image: null,
    archivedAt: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('admin error helpers', () => {
  it('recognizes 401 unauthorized and 409 ITEM_RESERVED errors strictly', () => {
    expect(isUnauthorizedError(new ApiError(401, 'UNAUTHORIZED', 'nope'))).toBe(true);
    expect(isUnauthorizedError(new ApiError(403, 'FORBIDDEN', 'nope'))).toBe(false);
    expect(isUnauthorizedError(new Error('401'))).toBe(false);

    expect(isItemReservedError(new ApiError(409, 'ITEM_RESERVED', 'reserved'))).toBe(true);
    expect(isItemReservedError(new ApiError(409, 'ALREADY_RESERVED', 'other'))).toBe(false);
    expect(isItemReservedError(new ApiError(404, 'ITEM_RESERVED', 'wrong status'))).toBe(false);
  });
});

describe('admin tags and currency helpers', () => {
  it('parses, lowercases, strips leading #, deduplicates, and flags invalid Unicode tags', () => {
    expect(parseTagsInput('#Книги, desk  BOOKS books  # настольные_игры-1')).toEqual({
      tags: ['books', 'desk', 'книги', 'настольные_игры-1'],
      invalidTags: [],
    });

    expect(parseTagsInput('ok, bad!tag, ' + 'а'.repeat(41))).toEqual({
      tags: ['ok'],
      invalidTags: ['bad!tag', 'а'.repeat(41)],
    });
  });

  it('collects unique sorted tags across items', () => {
    const items = [
      makeItem({ id: '1', name: 'A', tags: ['tech', 'книги'] }),
      makeItem({ id: '2', name: 'B', tags: ['books', 'tech'] }),
    ];
    expect(collectAdminTags(items)).toEqual(['books', 'tech', 'книги']);
  });

  it('places common currencies first and appends sorted remaining ISO codes', () => {
    expect(buildCurrencyOptions(['ZAR', 'RUB', 'BRL', 'USD', 'invalid', 'jpy'])).toEqual([
      'RUB',
      'USD',
      'EUR',
      'GBP',
      'CNY',
      'TRY',
      'KZT',
      'BRL',
      'JPY',
      'ZAR',
    ]);
  });

  it('filters ledger items by active, archived, and all status tabs', () => {
    const items = [
      makeItem({ id: '1', name: 'Active', archivedAt: null }),
      makeItem({ id: '2', name: 'Archived', archivedAt: '2026-12-20T12:00:00.000Z' }),
    ];
    expect(filterLedgerItemsByStatus(items, 'active').map((i) => i.id)).toEqual(['1']);
    expect(filterLedgerItemsByStatus(items, 'archived').map((i) => i.id)).toEqual(['2']);
    expect(filterLedgerItemsByStatus(items, 'all').map((i) => i.id)).toEqual(['1', '2']);
  });
});

describe('item validation and payload builder', () => {
  it('parses prices with spaces and comma decimals', () => {
    expect(parsePriceInput('')).toBeNull();
    expect(parsePriceInput('  ')).toBeNull();
    expect(parsePriceInput('12\u00A0000,50')).toBe(12000.5);
    expect(parsePriceInput('0')).toBe(0);
    expect(parsePriceInput('99.999')).toBe(100);
    expect(parsePriceInput('-5')).toBe('invalid');
    expect(parsePriceInput('abc')).toBe('invalid');
  });

  it('validates image file size and MIME type before upload', () => {
    expect(validateImageFile({ type: 'image/webp', size: 1024 })).toBe('ok');
    expect(validateImageFile({ type: '', size: 1024 })).toBe('ok');
    expect(validateImageFile({ type: 'image/png', size: MAX_IMAGE_BYTES + 1 })).toBe('tooLarge');
    expect(validateImageFile({ type: 'image/svg+xml', size: 100 })).toBe('unsupportedType');
  });

  it('builds create payload omitting blank optional fields', () => {
    const values = {
      ...itemToFormValues(null, 'RUB'),
      name: '  Ceramic Mug  ',
      priceAmount: '1 500,50',
      priceCurrency: 'rub',
      tagsInput: '#дом, kitchen',
    };
    const result = validateAndBuildItemPayload(values, 'create', null);
    expect(result).toEqual({
      ok: true,
      payload: {
        name: 'Ceramic Mug',
        description: '',
        price: { amount: 1500.5, currency: 'RUB' },
        tags: ['kitchen', 'дом'],
      },
    });
  });

  it('returns null explicitly when clearing nullable fields on edit without overwriting uploads', () => {
    const existingUpload = makeItem({
      id: '1',
      name: 'Lamp',
      link: 'https://example.com/lamp',
      price: { amount: 50, currency: 'USD' },
      image: {
        kind: 'upload',
        url: '/uploads/550e8400-e29b-41d4-a716-446655440000.webp',
        width: 1200,
        height: 800,
        bgColor: null,
        contentBox: null,
      },
    });
    const values = {
      ...itemToFormValues(existingUpload, 'RUB'),
      link: '',
      priceAmount: '',
      imageTab: 'url' as const,
      imageUrl: '',
    };
    const result = validateAndBuildItemPayload(values, 'edit', existingUpload);
    expect(result).toEqual({
      ok: true,
      payload: {
        name: 'Lamp',
        description: '',
        link: null,
        price: null,
        tags: [],
      },
    });

    const existingUrl = makeItem({
      ...existingUpload,
      image: {
        kind: 'url',
        url: 'https://example.com/img.jpg',
        width: null,
        height: null,
        bgColor: null,
        contentBox: null,
      },
    });
    const clearUrlResult = validateAndBuildItemPayload(values, 'edit', existingUrl);
    expect(clearUrlResult).toEqual({
      ok: true,
      payload: {
        name: 'Lamp',
        description: '',
        link: null,
        price: null,
        tags: [],
        imageUrl: null,
      },
    });
  });

  it('reports field errors for missing name, unsafe link/imageUrl, bad price, and invalid tags', () => {
    const result = validateAndBuildItemPayload(
      {
        name: '   ',
        description: '',
        link: 'javascript:alert(1)',
        priceAmount: '-10',
        priceCurrency: 'RUB',
        tagsInput: 'valid, bad!tag',
        imageTab: 'url',
        imageUrl: 'ftp://example.com/pic.jpg',
      },
      'create',
      null,
    );
    expect(result).toEqual({
      ok: false,
      errors: {
        name: 'required',
        link: 'invalidUrl',
        priceAmount: 'invalidPrice',
        tags: 'invalidTag',
        imageUrl: 'invalidUrl',
      },
    });
  });
});

describe('view builder state and live draft preview', () => {
  const rates = { USD: 1, RUB: 100, EUR: 0.9 };
  const catalog = [
    makeItem({
      id: 'item-a',
      name: 'Book',
      price: { amount: 1500, currency: 'RUB' },
      tags: ['books'],
      createdAt: '2026-12-20T12:00:00.000Z',
    }),
    makeItem({
      id: 'item-b',
      name: 'Board Game',
      price: { amount: 30, currency: 'USD' },
      tags: ['games'],
      createdAt: '2026-12-20T11:00:00.000Z',
    }),
    makeItem({
      id: 'item-c',
      name: 'Priceless Note',
      price: null,
      tags: ['books'],
      createdAt: '2026-12-20T10:00:00.000Z',
    }),
    makeItem({
      id: 'item-d',
      name: 'Archived Gift',
      price: { amount: 1000, currency: 'RUB' },
      tags: ['books'],
      archivedAt: '2026-12-20T13:00:00.000Z',
      createdAt: '2026-12-20T09:00:00.000Z',
    }),
  ];

  it('enforces mutual exclusion between pinned and excluded items and clears excludes in manual mode', () => {
    let draft = viewToFormValues(null, 'RUB');
    draft = toggleIncludedItem(draft, 'item-a');
    expect(draft.includedItemIds).toEqual(['item-a']);
    expect(draft.excludedItemIds).toEqual([]);

    draft = toggleExcludedItem(draft, 'item-a');
    expect(draft.includedItemIds).toEqual([]);
    expect(draft.excludedItemIds).toEqual(['item-a']);

    draft = toggleIncludedItem(draft, 'item-a');
    expect(draft.includedItemIds).toEqual(['item-a']);
    expect(draft.excludedItemIds).toEqual([]);

    draft = toggleExcludedItem(draft, 'item-b');
    draft = switchViewSelectionMode(draft, 'manual');
    expect(draft.selectionMode).toBe('manual');
    expect(draft.includedItemIds).toEqual(['item-a']);
    expect(draft.excludedItemIds).toEqual([]);

    // Excluded toggle is a no-op in manual mode.
    draft = toggleExcludedItem(draft, 'item-b');
    expect(draft.excludedItemIds).toEqual([]);
  });

  it('toggles filter tag tokens without duplication', () => {
    expect(toggleFilterTagToken('books', 'games')).toBe('books, games');
    expect(toggleFilterTagToken('books, games', 'BOOKS')).toBe('games');
  });

  it('validates minPrice <= maxPrice and emits null filters for manual mode', () => {
    const badRange = validateAndBuildViewPayload({
      ...viewToFormValues(null, 'RUB'),
      name: 'Range',
      minPrice: '5000',
      maxPrice: '3000',
    });
    expect(badRange).toEqual({
      ok: false,
      errors: { minPrice: 'minGreaterThanMax' },
    });

    const manual = validateAndBuildViewPayload({
      ...viewToFormValues(null, 'RUB'),
      name: 'Handpicked',
      selectionMode: 'manual',
      minPrice: '100',
      filterTagsInput: 'books',
      includedItemIds: ['item-b', 'item-a', 'item-a'],
      excludedItemIds: ['item-c'],
    });
    expect(manual).toEqual({
      ok: true,
      payload: {
        name: 'Handpicked',
        description: '',
        selectionMode: 'manual',
        filterCurrency: null,
        minPrice: null,
        maxPrice: null,
        filterTags: [],
        includedItemIds: ['item-a', 'item-b'],
        excludedItemIds: [],
      },
    });
  });

  it('detects rule dirtiness against saved views', () => {
    const saved: ViewConfigDto = {
      id: 'v1',
      slug: 'slug123',
      shareUrl: 'https://example.com/v/slug123',
      name: 'Santa',
      description: '',
      selectionMode: 'dynamic',
      filterCurrency: 'RUB',
      minPrice: null,
      maxPrice: 3000,
      filterTags: ['books'],
      includedItemIds: [],
      excludedItemIds: [],
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    };
    const draft = viewToFormValues(saved, 'RUB');
    expect(isViewDraftRuleDirty(draft, saved)).toBe(false);
    expect(isViewDraftRuleDirty({ ...draft, name: 'Santa 2027' }, saved)).toBe(false);
    expect(isViewDraftRuleDirty({ ...draft, maxPrice: '3500' }, saved)).toBe(true);
    expect(isViewDraftRuleDirty({ ...draft, includedItemIds: ['item-c'] }, saved)).toBe(true);
    expect(isViewDraftRuleDirty(draft, null)).toBe(true);
  });

  it('evaluates dynamic and manual drafts per ADR 0003 with currency conversion and archived exclusion', () => {
    // Dynamic: max 3000 RUB, tags books OR games, pin priceless item-c, exclude item-b, never show archived item-d.
    const dynamicDraft = {
      ...viewToFormValues(null, 'RUB'),
      selectionMode: 'dynamic' as const,
      filterCurrency: 'RUB',
      maxPrice: '3000',
      filterTagsInput: 'books, games',
      includedItemIds: ['item-c', 'item-d'],
      excludedItemIds: ['item-b'],
    };
    const dynamicResult = evaluateViewPreviewDraft(catalog, dynamicDraft, rates, 'USD');
    expect(dynamicResult.missingFxCurrencies).toEqual([]);
    expect(dynamicResult.items.map((i) => i.id)).toEqual(['item-a', 'item-c']);
    expect(dynamicResult.items[0]?.convertedPrice).toEqual({ amount: 15, currency: 'USD' });
    expect(dynamicResult.items[1]?.convertedPrice).toBeNull();

    // Dynamic without overrides: item-b (30 USD = 3000 RUB) matches <= 3000, priceless item-c excluded by price bound.
    const boundOnlyDraft = {
      ...viewToFormValues(null, 'RUB'),
      selectionMode: 'dynamic' as const,
      filterCurrency: 'RUB',
      maxPrice: '3000',
    };
    const boundResult = evaluateViewPreviewDraft(catalog, boundOnlyDraft, rates, null);
    expect(boundResult.items.map((i) => i.id)).toEqual(['item-a', 'item-b']);

    // Manual: only non-archived pinned items.
    const manualDraft = {
      ...viewToFormValues(null, 'RUB'),
      selectionMode: 'manual' as const,
      includedItemIds: ['item-b', 'item-d'],
    };
    const manualResult = evaluateViewPreviewDraft(catalog, manualDraft, rates, null);
    expect(manualResult.items.map((i) => i.id)).toEqual(['item-b']);
  });

  it('reports only actually missing or invalid FX currencies during draft evaluation', () => {
    const draft = {
      ...viewToFormValues(null, 'RUB'),
      filterCurrency: 'KZT',
      maxPrice: '50000',
    };
    const result = evaluateViewPreviewDraft(catalog, draft, rates, null);
    expect(result.items).toEqual([]);
    expect(result.missingFxCurrencies).toEqual(['KZT']);

    // Invalid (non-positive / non-finite) rates count as missing; valid peer currencies are omitted.
    const invalidRates = { USD: 0, RUB: 100, EUR: Number.NaN, KZT: -1, GBP: Number.POSITIVE_INFINITY };
    const invalidCatalog = [
      makeItem({ id: 'i-usd', name: 'USD item', price: { amount: 10, currency: 'USD' } }),
      makeItem({ id: 'i-eur', name: 'EUR item', price: { amount: 10, currency: 'EUR' } }),
      makeItem({ id: 'i-gbp', name: 'GBP item', price: { amount: 10, currency: 'GBP' } }),
      makeItem({ id: 'i-rub', name: 'RUB item', price: { amount: 1000, currency: 'RUB' } }),
    ];
    const invalidResult = evaluateViewPreviewDraft(
      invalidCatalog,
      { ...viewToFormValues(null, 'RUB'), filterCurrency: 'RUB', maxPrice: '5000' },
      invalidRates,
      null,
    );
    expect(invalidResult.items.map((i) => i.id)).toEqual(['i-rub']);
    expect(invalidResult.missingFxCurrencies).toEqual(['EUR', 'GBP', 'USD']);

    // Missing display currency reports only the display currency when item rates are valid.
    const displayResult = evaluateViewPreviewDraft(
      catalog,
      { ...viewToFormValues(null, 'RUB'), selectionMode: 'manual', includedItemIds: ['item-a'] },
      rates,
      'KZT',
    );
    expect(displayResult.items[0]?.convertedPrice).toBeNull();
    expect(displayResult.missingFxCurrencies).toEqual(['KZT']);

    // Same-currency evaluation bypasses FX lookup even if that currency is absent from rates.
    const sameCurrencyResult = evaluateViewPreviewDraft(
      [makeItem({ id: 'i-kzt', name: 'KZT item', price: { amount: 5000, currency: 'KZT' } })],
      { ...viewToFormValues(null, 'KZT'), filterCurrency: 'KZT', maxPrice: '10000' },
      rates,
      'KZT',
    );
    expect(sameCurrencyResult.items.map((i) => i.id)).toEqual(['i-kzt']);
    expect(sameCurrencyResult.items[0]?.convertedPrice).toEqual({ amount: 5000, currency: 'KZT' });
    expect(sameCurrencyResult.missingFxCurrencies).toEqual([]);
  });

  it('never falls back to stale or draft items when a saved preview fetch fails', () => {
    expect(
      resolveViewPreviewMode({
        hasSavedView: false,
        isDirty: true,
        previewLoading: false,
        previewError: '☞ failed',
        hasServerItems: true,
      }),
    ).toBe('draft');
    expect(
      resolveViewPreviewMode({
        hasSavedView: true,
        isDirty: true,
        previewLoading: false,
        previewError: '☞ failed',
        hasServerItems: false,
      }),
    ).toBe('draft');
    expect(
      resolveViewPreviewMode({
        hasSavedView: true,
        isDirty: false,
        previewLoading: true,
        previewError: null,
        hasServerItems: true,
      }),
    ).toBe('loading');
    expect(
      resolveViewPreviewMode({
        hasSavedView: true,
        isDirty: false,
        previewLoading: false,
        previewError: '☞ FX unavailable',
        hasServerItems: false,
      }),
    ).toBe('error');
    expect(
      resolveViewPreviewMode({
        hasSavedView: true,
        isDirty: false,
        previewLoading: false,
        previewError: null,
        hasServerItems: true,
      }),
    ).toBe('saved');
    expect(
      resolveViewPreviewMode({
        hasSavedView: true,
        isDirty: false,
        previewLoading: false,
        previewError: null,
        hasServerItems: false,
      }),
    ).toBe('loading');
  });
});
