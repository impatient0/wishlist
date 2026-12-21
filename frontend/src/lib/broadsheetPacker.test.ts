import { describe, expect, it } from 'vitest';
import type { PublicItemDto } from './api';
import {
  classifyItemAspect,
  deriveAdVisualRecipe,
  getLogicalColumns,
  packBroadsheet,
  type LogicalColumns,
  type PackResult,
} from './broadsheetPacker';

function makeItem(overrides: Partial<PublicItemDto> & { id: string }): PublicItemDto {
  return {
    name: `Gift ${overrides.id}`,
    description: '',
    link: null,
    price: { amount: 2500, currency: 'RUB' },
    convertedPrice: null,
    tags: ['gifts'],
    image: { kind: 'upload', url: `/uploads/${overrides.id}.png`, width: 800, height: 800 },
    reservationStatus: 'available',
    ...overrides,
  };
}

function rasterizeAndVerify(res: PackResult, expectedItemCount: number) {
  expect(res.placed).toHaveLength(expectedItemCount);
  const seenIds = new Set(res.placed.map((p) => p.item.id));
  expect(seenIds.size).toBe(expectedItemCount);

  if (expectedItemCount === 0) {
    expect(res.maxH).toBe(0);
    return { internalHoles: 0, bottomGapArea: 0 };
  }

  const grid: number[][] = Array.from({ length: res.maxH }, () =>
    new Array<number>(res.subCols).fill(0),
  );

  let usedArea = 0;
  for (const p of res.placed) {
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.x + p.w).toBeLessThanOrEqual(res.subCols);
    expect(p.y + p.h).toBeLessThanOrEqual(res.maxH);
    usedArea += p.w * p.h;

    for (let r = p.y; r < p.y + p.h; r += 1) {
      for (let c = p.x; c < p.x + p.w; c += 1) {
        expect(grid[r]![c], `Overlap at (${c}, ${r})`).toBe(0);
        grid[r]![c] = 1;
      }
    }
  }

  let internalHoles = 0;
  for (let c = 0; c < res.subCols; c += 1) {
    let seenBelow = false;
    for (let r = res.maxH - 1; r >= 0; r -= 1) {
      if (grid[r]![c] === 1) {
        seenBelow = true;
      } else if (seenBelow) {
        internalHoles += 1;
      }
    }
  }

  const bottomGapArea = res.subCols * res.maxH - usedArea;
  expect(internalHoles).toBe(0);
  expect(res.internalHoles).toBe(0);
  expect(res.bottomGapArea).toBe(bottomGapArea);

  return { internalHoles, bottomGapArea };
}

describe('broadsheet breakpoints and aspect classification (DESIGN.md §4)', () => {
  it('maps responsive viewport widths to 2..6 logical columns', () => {
    expect(getLogicalColumns(360)).toBe(2);
    expect(getLogicalColumns(639)).toBe(2);
    expect(getLogicalColumns(640)).toBe(3);
    expect(getLogicalColumns(1023)).toBe(3);
    expect(getLogicalColumns(1024)).toBe(4);
    expect(getLogicalColumns(1359)).toBe(4);
    expect(getLogicalColumns(1360)).toBe(5);
    expect(getLogicalColumns(1679)).toBe(5);
    expect(getLogicalColumns(1680)).toBe(6);
    expect(getLogicalColumns(2560)).toBe(6);
  });

  it('classifies aspect ratios from persisted dimensions and content fallbacks deterministically', () => {
    expect(
      classifyItemAspect(
        makeItem({ id: 'w', image: { kind: 'upload', url: '/u/w.png', width: 1700, height: 1000 } }),
      ),
    ).toBe('wide');
    expect(
      classifyItemAspect(
        makeItem({ id: 'w15', image: { kind: 'upload', url: '/u/w15.png', width: 1500, height: 1000 } }),
      ),
    ).toBe('wide15');
    expect(
      classifyItemAspect(
        makeItem({ id: 'sq', image: { kind: 'upload', url: '/u/sq.png', width: 1000, height: 1000 } }),
      ),
    ).toBe('standard');
    expect(
      classifyItemAspect(
        makeItem({ id: 't15', image: { kind: 'upload', url: '/u/t15.png', width: 750, height: 1000 } }),
      ),
    ).toBe('tall15');
    expect(
      classifyItemAspect(
        makeItem({ id: 't', image: { kind: 'upload', url: '/u/t.png', width: 650, height: 1000 } }),
      ),
    ).toBe('tall');
    expect(classifyItemAspect(makeItem({ id: 'no-photo', image: null, description: 'a'.repeat(120) }))).toBe(
      'standard',
    );
    expect(
      classifyItemAspect(
        makeItem({
          id: 'ext-short',
          image: { kind: 'url', url: 'https://example.com/a.jpg', width: null, height: null },
          description: 'Short note',
        }),
      ),
    ).toBe('standard');
    expect(
      classifyItemAspect(
        makeItem({
          id: 'ext-long',
          image: { kind: 'url', url: 'https://example.com/b.jpg', width: null, height: null },
          description: 'A'.repeat(90),
        }),
      ),
    ).toBe('wide15');
  });
});

describe('half-cell broadsheet skyline packer (DESIGN.md §4)', () => {
  const MIXED_SPECS: Array<{ width: number | null; height: number | null; noPhoto?: boolean }> = [
    { width: 800, height: 800 }, // standard
    { width: 600, height: 1000 }, // tall
    { width: 1800, height: 900 }, // wide
    { width: 1000, height: 900 }, // standard
    { width: null, height: null, noPhoto: true }, // typographic
    { width: 1500, height: 1000 }, // wide15
    { width: 750, height: 1000 }, // tall15
    { width: 900, height: 900 }, // standard
    { width: 640, height: 1000 }, // tall
    { width: 1000, height: 1000 }, // standard
    { width: 1920, height: 1000 }, // wide
    { width: 1000, height: 850 }, // standard
    { width: 800, height: 1000 }, // tall15
    { width: 1450, height: 1000 }, // wide15
    { width: 900, height: 800 }, // standard
  ];

  it('produces zero overlaps, zero internal holes, and straight bottom edges across mixed N=1..35 and C=2..6', () => {
    const columnsList: readonly LogicalColumns[] = [2, 3, 4, 5, 6];
    let desktopNonTinyCases = 0;
    let desktopStraightCases = 0;
    let mobileBalanceableCases = 0;
    let mobileStraightCases = 0;

    for (const cols of columnsList) {
      for (let n = 1; n <= 35; n += 1) {
        const items = Array.from({ length: n }, (_, i) => {
          const spec = MIXED_SPECS[i % MIXED_SPECS.length]!;
          return makeItem({
            id: `mix-${cols}-${n}-${i}`,
            image: spec.noPhoto
              ? null
              : { kind: 'upload', url: `/uploads/${i}.png`, width: spec.width, height: spec.height },
          });
        });

        const res = packBroadsheet(items, cols, true);
        const { bottomGapArea } = rasterizeAndVerify(res, n);

        if (cols === 2) {
          // Mobile strictly forbids horizontal spans (w > 2) and 2× vertical spans (h === 4).
          for (const p of res.placed) {
            expect(p.w).toBe(2);
            expect(p.h === 2 || p.h === 3).toBe(true);
          }
          // On 2-col mobile with h in {2, 3}, N=3 (2 cards vs 1 card -> min 4 vs max 3) cannot equalize;
          // every other N >= 2 (N=2 and N >= 4) achieves a straight bottom edge.
          if (n === 2 || n >= 4) {
            mobileBalanceableCases += 1;
            if (bottomGapArea === 0) {
              mobileStraightCases += 1;
            }
          }
        } else if (n >= cols) {
          desktopNonTinyCases += 1;
          if (bottomGapArea === 0) {
            desktopStraightCases += 1;
          }
        }
      }
    }

    expect(desktopStraightCases).toBe(desktopNonTinyCases);
    expect(mobileStraightCases).toBe(mobileBalanceableCases);
  });

  it('produces zero internal holes on homogeneous catalogs (all standard, all wide, all tall, all photo-less)', () => {
    const cohorts: Array<{ label: string; build: (i: number) => PublicItemDto }> = [
      { label: 'all-standard', build: (i) => makeItem({ id: `std-${i}` }) },
      {
        label: 'all-wide',
        build: (i) =>
          makeItem({
            id: `wide-${i}`,
            image: { kind: 'upload', url: `/uploads/w-${i}.png`, width: 1920, height: 960 },
          }),
      },
      {
        label: 'all-tall',
        build: (i) =>
          makeItem({
            id: `tall-${i}`,
            image: { kind: 'upload', url: `/uploads/t-${i}.png`, width: 600, height: 1000 },
          }),
      },
      {
        label: 'all-no-photo',
        build: (i) => makeItem({ id: `np-${i}`, image: null, description: 'Typographic notice' }),
      },
    ];

    for (const cohort of cohorts) {
      for (const cols of [2, 3, 4, 5, 6] as const) {
        for (const n of [1, 2, 3, 5, 7, 11, 14, 19]) {
          const items = Array.from({ length: n }, (_, i) => cohort.build(i));
          const res = packBroadsheet(items, cols, true);
          rasterizeAndVerify(res, n);
          if (cols === 2) {
            for (const p of res.placed) {
              expect(p.w).toBe(2);
              expect(p.h === 2 || p.h === 3).toBe(true);
            }
          }
        }
      }
    }
  });

  it('uses natural left-aligned placement without full-sheet stretching for tiny N < cols views', () => {
    const items = [makeItem({ id: 'solo-1' }), makeItem({ id: 'solo-2' })];
    const res = packBroadsheet(items, 5, true);
    rasterizeAndVerify(res, 2);
    expect(res.placed[0]?.x).toBe(0);
    expect(res.placed[0]?.w).toBe(2);
    expect(res.placed[1]?.x).toBe(2);
    expect(res.placed[1]?.w).toBe(2);
    expect(res.maxH).toBe(2);
  });

  it('handles empty item lists cleanly', () => {
    const res = packBroadsheet([], 4, true);
    expect(res).toEqual({
      cols: 4,
      subCols: 8,
      maxH: 0,
      placed: [],
      bottomGapArea: 0,
      internalHoles: 0,
    });
  });
});

describe('deterministic vintage ad visual recipes (DESIGN.md §5.2)', () => {
  it('assigns only the 4 approved frames (never corner-squares) and stays deterministic per item id', () => {
    const allowedFrames = new Set(['frame-single', 'frame-double', 'frame-oxford', 'frame-coupon']);
    const seenFrames = new Set<string>();
    const seenPrices = new Set<string>();
    let inkCount = 0;

    for (let i = 0; i < 60; i += 1) {
      const item = makeItem({ id: `ad-${i}` });
      const first = deriveAdVisualRecipe(item, 2, 2);
      const second = deriveAdVisualRecipe(item, 2, 2);
      expect(first).toEqual(second);
      expect(allowedFrames.has(first.frame)).toBe(true);
      seenFrames.add(first.frame);
      seenPrices.add(first.priceStyle);
      if (first.polarity === 'pol-ink') {
        inkCount += 1;
      }
    }

    expect(seenFrames.size).toBe(4);
    expect(seenPrices.size).toBe(3);
    expect(inkCount).toBeGreaterThan(0);

    // Wide/tall photo cards never receive ink-block polarity.
    for (let i = 0; i < 40; i += 1) {
      const item = makeItem({ id: `wide-ad-${i}` });
      expect(deriveAdVisualRecipe(item, 4, 2).polarity).toBe('pol-paper');
      expect(deriveAdVisualRecipe(item, 2, 4).polarity).toBe('pol-paper');
    }

    // Photo-less cards always use Oxford or Double frames.
    for (let i = 0; i < 20; i += 1) {
      const item = makeItem({ id: `typo-${i}`, image: null });
      const recipe = deriveAdVisualRecipe(item, 2, 2);
      expect(recipe.hasPhoto).toBe(false);
      expect(recipe.frame === 'frame-oxford' || recipe.frame === 'frame-double').toBe(true);
    }
  });
});
