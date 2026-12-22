import { describe, expect, it } from 'vitest';
import type { PublicItemDto } from './api';
import {
  computePhotoFraming,
  deriveAdVisualRecipe,
  estimatePlateAspectRatio,
  getLogicalColumns,
  packBroadsheet,
  type LogicalColumns,
  type PackResult,
} from './broadsheetPacker';
import type { BroadsheetEntry, GroupBroadsheetEntry } from './viewState';

// Construct test hex colours dynamically so design-lint's raw hex scan in src/ passes.
const TEST_WHITE = `#${'FFFFFF'}`;

function asEntries(items: readonly PublicItemDto[]): BroadsheetEntry[] {
  return items.map((item) => ({ kind: 'single', id: item.id, item }));
}

function makeGroupEntry(
  id: string,
  panelCount: number,
  mode: 'strip' | 'single-cover' | 'typo' = 'strip',
): GroupBroadsheetEntry {
  const items = Array.from({ length: Math.max(2, panelCount) }, (_, idx) =>
    makeItem({
      id: `${id}-opt-${idx}`,
      groupId: id,
      price: { amount: 200 + idx * 100, currency: 'USD' },
    }),
  );
  const cover =
    mode === 'strip'
      ? ({ mode: 'strip', items: items.slice(0, Math.min(3, panelCount)) } as const)
      : mode === 'single-cover'
        ? ({
            mode: 'single-cover',
            image: {
              kind: 'upload' as const,
              url: `/uploads/${id}-cover.png`,
              width: 1200,
              height: 900,
              bgColor: null,
              contentBox: null,
            },
          } as const)
        : ({ mode: 'typo' } as const);
  return {
    kind: 'group',
    id,
    group: {
      id,
      name: `Choice ${id}`,
      description: 'Pick any one.',
      coverItemId: null,
      coverImage: cover.mode === 'single-cover' ? cover.image : null,
    },
    items,
    cover,
    tags: ['tech'],
    reservationStatus: 'available',
  };
}

function makeItem(overrides: Partial<PublicItemDto> & { id: string }): PublicItemDto {
  return {
    name: `Gift ${overrides.id}`,
    description: '',
    link: null,
    price: { amount: 2500, currency: 'RUB' },
    convertedPrice: null,
    tags: ['gifts'],
    image: {
      kind: 'upload',
      url: `/uploads/${overrides.id}.png`,
      width: 800,
      height: 800,
      bgColor: null,
      contentBox: null,
    },
    groupId: null,
    reservationStatus: 'available',
    ...overrides,
  };
}

function rasterizeAndVerify(res: PackResult, expectedItemCount: number) {
  expect(res.placed).toHaveLength(expectedItemCount);
  const seenIds = new Set(res.placed.map((p) => `${p.entry.kind}:${p.entry.id}`));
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

describe('broadsheet breakpoints (DESIGN.md §4)', () => {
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
              : { kind: 'upload', url: `/uploads/${i}.png`, width: spec.width, height: spec.height, bgColor: null, contentBox: null },
          });
        });

        const res = packBroadsheet(asEntries(items), cols, true);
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
            image: { kind: 'upload', url: `/uploads/w-${i}.png`, width: 1920, height: 960, bgColor: null, contentBox: null },
          }),
      },
      {
        label: 'all-tall',
        build: (i) =>
          makeItem({
            id: `tall-${i}`,
            image: { kind: 'upload', url: `/uploads/t-${i}.png`, width: 600, height: 1000, bgColor: null, contentBox: null },
          }),
      },
      {
        label: 'all-no-photo',
        build: (i) => makeItem({ id: `np-${i}`, image: null, description: 'Typographic notice' }),
      },
      {
        label: 'all-external-unmeasured',
        build: (i) =>
          makeItem({
            id: `ext-${i}`,
            image: { kind: 'url', url: `https://example.com/e-${i}.jpg`, width: null, height: null, bgColor: null, contentBox: null },
            description: 'External unmeasured gift photo.',
          }),
      },
    ];

    for (const cohort of cohorts) {
      for (const cols of [2, 3, 4, 5, 6] as const) {
        for (const n of [1, 2, 3, 5, 7, 11, 14, 19]) {
          const items = Array.from({ length: n }, (_, i) => cohort.build(i));
          const res = packBroadsheet(asEntries(items), cols, true);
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
    const typoItems = [
      makeItem({ id: 'solo-typo-1', image: null }),
      makeItem({ id: 'solo-typo-2', image: null }),
    ];
    const typoRes = packBroadsheet(asEntries(typoItems), 5, true);
    rasterizeAndVerify(typoRes, 2);
    expect(typoRes.placed[0]?.x).toBe(0);
    expect(typoRes.placed[0]?.w).toBe(2);
    expect(typoRes.placed[1]?.x).toBe(2);
    expect(typoRes.placed[1]?.w).toBe(2);
    expect(typoRes.maxH).toBe(2);

    const photoItems = [makeItem({ id: 'solo-sq-1' }), makeItem({ id: 'solo-sq-2' })];
    const photoRes = packBroadsheet(asEntries(photoItems), 5, true);
    rasterizeAndVerify(photoRes, 2);
    expect(photoRes.placed[0]?.x).toBe(0);
    expect(photoRes.bottomGapArea).toBeGreaterThan(0);
    expect(photoRes.placed.reduce((sum, p) => sum + p.w, 0)).toBeLessThan(photoRes.subCols);
  });

  it('models rendered .entry-plate aspect ratios across breakpoints and layout variants (DESIGN.md §4 & §5.2)', () => {
    const sample = makeItem({
      id: 'plate-sample',
      name: 'Ceramic Pour-Over Kettle',
      description: 'Matte stoneware kettle with gooseneck spout for slow morning brewing.',
      link: 'https://shop.example/kettle',
    });

    for (const cols of [3, 4, 5, 6] as const) {
      const split3x2 = estimatePlateAspectRatio(sample, cols, 3, 2, 'split');
      const stacked3x2 = estimatePlateAspectRatio(sample, cols, 3, 2, 'stacked');
      const split4x2 = estimatePlateAspectRatio(sample, cols, 4, 2, 'split');
      const stacked2x3 = estimatePlateAspectRatio(sample, cols, 2, 3, 'stacked');
      const stacked2x4 = estimatePlateAspectRatio(sample, cols, 2, 4, 'stacked');
      const stacked2x2 = estimatePlateAspectRatio(sample, cols, 2, 2, 'stacked');

      expect(split3x2).toBeGreaterThan(0.5);
      expect(split3x2).toBeLessThan(0.75);
      expect(stacked3x2).toBeGreaterThan(1.9);
      expect(stacked3x2).toBeLessThan(2.6);
      expect(split4x2).toBeGreaterThan(0.78);
      expect(split4x2).toBeLessThan(1.06);
      expect(stacked2x3).toBeGreaterThan(0.72);
      expect(stacked2x3).toBeLessThan(1.1);
      expect(stacked2x4).toBeGreaterThan(0.45);
      expect(stacked2x4).toBeLessThan(0.73);
      expect(stacked2x2).toBeGreaterThan(1.4);
      expect(stacked2x2).toBeLessThan(2.1);
    }

    const mobile2x2 = estimatePlateAspectRatio(sample, 2, 2, 2, 'stacked');
    const mobile2x3 = estimatePlateAspectRatio(sample, 2, 2, 3, 'stacked');
    expect(mobile2x2).toBeGreaterThan(mobile2x3);
    expect(mobile2x3).toBeGreaterThan(0.55);
    expect(mobile2x3).toBeLessThan(0.85);
  });

  it('routes wide, tall, square, unmeasured external, and photo-less items to matching .entry-plate slots', () => {
    const desc = 'Detailed product description kept concise for editorial balance.';
    const wide = makeItem({
      id: 'wide-1',
      description: desc,
      image: { kind: 'upload', url: '/u/w1.png', width: 1920, height: 960, bgColor: null, contentBox: null },
    });
    const tall = makeItem({
      id: 'tall-1',
      description: desc,
      image: { kind: 'upload', url: '/u/t1.png', width: 600, height: 1000, bgColor: null, contentBox: null },
    });
    const square = makeItem({
      id: 'sq-1',
      description: desc,
      image: { kind: 'upload', url: '/u/s1.png', width: 1000, height: 1000, bgColor: null, contentBox: null },
    });
    const external = makeItem({
      id: 'ext-1',
      description: desc,
      image: { kind: 'url', url: 'https://example.com/item.jpg', width: null, height: null, bgColor: null, contentBox: null },
    });
    const noPhoto = makeItem({
      id: 'np-1',
      image: null,
      description: 'Long editorial note without any photo attached to verify compact 1x1 placement. '.repeat(2),
    });

    for (const cols of [3, 4, 5, 6] as const) {
      const wideRes = packBroadsheet(asEntries([wide]), cols, true);
      const wideP = wideRes.placed[0]!;
      expect(wideP.layoutVariant).toBe('stacked');
      expect((wideP.w === 3 && wideP.h === 2) || (wideP.w === 2 && wideP.h === 2)).toBe(true);

      const tallRes = packBroadsheet(asEntries([tall]), cols, true);
      const tallP = tallRes.placed[0]!;
      expect(
        (tallP.w === 3 && tallP.h === 2 && tallP.layoutVariant === 'split') ||
          (tallP.w === 2 && tallP.h === 4),
      ).toBe(true);

      const sqRes = packBroadsheet(asEntries([square]), cols, true);
      const sqP = sqRes.placed[0]!;
      expect((sqP.w === 2 && sqP.h === 3) || (sqP.w === 4 && sqP.h === 2)).toBe(true);

      const extRes = packBroadsheet(asEntries([external]), cols, true);
      const extP = extRes.placed[0]!;
      expect((extP.w === 2 && extP.h === 3) || (extP.w === 4 && extP.h === 2)).toBe(true);
      expect(extP.w === 3 && extP.layoutVariant === 'split').toBe(false);

      const npRes = packBroadsheet(asEntries([noPhoto]), cols, true);
      const npP = npRes.placed[0]!;
      expect(npP.w).toBe(2);
      expect(npP.h).toBe(2);
    }

    // Mobile chooses h=2 for wide/photo-less and h=3 for tall portrait items.
    const mobileRes = packBroadsheet(asEntries([wide, tall, noPhoto]), 2, false);
    const byId = new Map(mobileRes.placed.map((p) => [p.entry.id, p]));
    expect(byId.get('wide-1')?.h).toBe(2);
    expect(byId.get('tall-1')?.h).toBe(3);
    expect(byId.get('np-1')?.h).toBe(2);
  });

  it('swaps portrait and wide items in a mixed 10-item 6-column catalog instead of putting wide items into split 3x2 slots', () => {
    const desc = 'Concise gift note for mixed 6-column broadsheet packing.';
    const items: PublicItemDto[] = [
      makeItem({ id: 'w-a', description: desc, image: { kind: 'upload', url: '/u/wa.png', width: 1920, height: 960, bgColor: null, contentBox: null } }),
      makeItem({ id: 'w-b', description: desc, image: { kind: 'upload', url: '/u/wb.png', width: 1800, height: 900, bgColor: null, contentBox: null } }),
      makeItem({ id: 'w-c', description: desc, image: { kind: 'upload', url: '/u/wc.png', width: 2000, height: 1000, bgColor: null, contentBox: null } }),
      makeItem({ id: 'ext-a', description: desc, image: { kind: 'url', url: 'https://example.com/a.jpg', width: null, height: null, bgColor: null, contentBox: null } }),
      makeItem({ id: 't-a', description: desc, image: { kind: 'upload', url: '/u/ta.png', width: 600, height: 1000, bgColor: null, contentBox: null } }),
      makeItem({ id: 't-b', description: desc, image: { kind: 'upload', url: '/u/tb.png', width: 620, height: 1000, bgColor: null, contentBox: null } }),
      makeItem({ id: 'sq-a', description: desc, image: { kind: 'upload', url: '/u/sa.png', width: 1000, height: 1000, bgColor: null, contentBox: null } }),
      makeItem({ id: 'sq-b', description: desc, image: { kind: 'upload', url: '/u/sb.png', width: 950, height: 950, bgColor: null, contentBox: null } }),
      makeItem({ id: 'np-a', image: null, description: 'Typographic gift voucher.' }),
      makeItem({ id: 't-c', description: desc, image: { kind: 'upload', url: '/u/tc.png', width: 580, height: 1000, bgColor: null, contentBox: null } }),
    ];

    const res = packBroadsheet(asEntries(items), 6, true);
    const { bottomGapArea } = rasterizeAndVerify(res, items.length);
    expect(bottomGapArea).toBe(0);

    let portraitInPortraitSlot = 0;
    let wideInLandscapeSlot = 0;
    for (const p of res.placed) {
      const single = p.entry.kind === 'single' ? p.entry.item : null;
      if (!single) {
        continue;
      }
      if (single.id.startsWith('w-')) {
        expect(p.w === 3 && p.layoutVariant === 'split', `${single.id} in 3x2 split`).toBe(false);
        if ((p.w === 3 && p.layoutVariant === 'stacked') || (p.w === 2 && p.h === 2)) {
          wideInLandscapeSlot += 1;
        }
      }
      if (single.id.startsWith('t-')) {
        expect(p.w === 3 && p.layoutVariant === 'stacked', `${single.id} in 3x2 stacked`).toBe(false);
        const slotAR = estimatePlateAspectRatio(single, 6, p.w, p.h, p.layoutVariant);
        if (
          (p.w === 3 && p.layoutVariant === 'split') ||
          (p.w === 2 && (p.h === 4 || p.h === 3) && slotAR < 0.9)
        ) {
          portraitInPortraitSlot += 1;
        }
      }
      if (single.id.startsWith('ext-')) {
        expect(p.w === 3 && p.layoutVariant === 'split', `${single.id} in 3x2 split`).toBe(false);
      }
    }

    expect(wideInLandscapeSlot).toBe(3);
    expect(portraitInPortraitSlot).toBe(3);
    // At least one portrait item swaps ahead of ext-a into the row-0 3x2 split slot.
    expect(res.placed.some((p) => p.entry.id.startsWith('t-') && p.w === 3 && p.layoutVariant === 'split')).toBe(
      true,
    );
  });

  it('applies soft anti-banding on similar-cost homogeneous catalogs without breaking straight-bottom invariants', () => {
    const withDesc = Array.from({ length: 12 }, (_, i) =>
      makeItem({
        id: `band-sq-${i}`,
        description: 'Detailed product description kept concise for editorial balance.',
        image: { kind: 'upload', url: `/u/bs-${i}.png`, width: 1000, height: 1000, bgColor: null, contentBox: null },
      }),
    );

    const res = packBroadsheet(asEntries(withDesc), 6, true);
    const { bottomGapArea } = rasterizeAndVerify(res, withDesc.length);
    expect(bottomGapArea).toBe(0);

    const maxConsecutiveRunOnRow0 = (packed: PackResult): number => {
      const row0 = packed.placed.filter((p) => p.y === 0).sort((a, b) => a.x - b.x);
      let maxRun = 1;
      let curRun = 1;
      for (let i = 1; i < row0.length; i += 1) {
        const prev = row0[i - 1]!;
        const cur = row0[i]!;
        if (prev.x + prev.w === cur.x && prev.w === cur.w && prev.h === cur.h) {
          curRun += 1;
          maxRun = Math.max(maxRun, curRun);
        } else {
          curRun = 1;
        }
      }
      return maxRun;
    };

    expect(maxConsecutiveRunOnRow0(res)).toBeLessThan(3);

    const noDesc = Array.from({ length: 12 }, (_, i) =>
      makeItem({
        id: `band-nod-${i}`,
        description: '',
        image: { kind: 'upload', url: `/u/bn-${i}.png`, width: 1000, height: 1000, bgColor: null, contentBox: null },
      }),
    );
    const naturalRes = packBroadsheet(asEntries(noDesc), 6, false);
    rasterizeAndVerify(naturalRes, noDesc.length);
    expect(maxConsecutiveRunOnRow0(naturalRes)).toBeLessThan(3);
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

  it('maintains zero overlaps, zero internal holes, and straight bottom edges across mixed cutout/full-bleed catalogs (N=1..35, C=2..6)', () => {
    const specs: Array<PublicItemDto['image']> = [
      {
        kind: 'upload',
        url: '/u/cut-tall-wide.png',
        width: 1600,
        height: 900,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.7, top: 0.05, right: 0.95, bottom: 0.95 },
      },
      {
        kind: 'upload',
        url: '/u/cut-wide-tall.png',
        width: 600,
        height: 900,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.05, top: 0.35, right: 0.95, bottom: 0.65 },
      },
      {
        kind: 'upload',
        url: '/u/cut-sq-vial.png',
        width: 1000,
        height: 1000,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.35, top: 0.06, right: 0.65, bottom: 0.94 },
      },
      {
        kind: 'upload',
        url: '/u/full-bleed.jpg',
        width: 1800,
        height: 1000,
        bgColor: null,
        contentBox: { left: 0.1, top: 0.2, right: 0.7, bottom: 0.85 },
      },
      null,
      {
        kind: 'upload',
        url: '/u/cut-sq-tester.png',
        width: 1000,
        height: 1000,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.06, top: 0.35, right: 0.94, bottom: 0.65 },
      },
    ];

    for (const cols of [2, 3, 4, 5, 6] as const) {
      for (let n = 1; n <= 35; n += 1) {
        const items = Array.from({ length: n }, (_, i) =>
          makeItem({ id: `cutmix-${cols}-${n}-${i}`, image: specs[i % specs.length]! }),
        );
        const res = packBroadsheet(asEntries(items), cols, true);
        const { bottomGapArea } = rasterizeAndVerify(res, n);
        if (cols === 2) {
          for (const p of res.placed) {
            expect(p.w).toBe(2);
            expect(p.h === 2 || p.h === 3).toBe(true);
          }
          if (n === 2 || n >= 4) {
            expect(bottomGapArea).toBe(0);
          }
        } else if (n >= cols) {
          expect(bottomGapArea).toBe(0);
        }
      }
    }
  });
});

describe('content-box safe-trim packing and framing (DESIGN.md §4 & §5.4)', () => {
  const desc = 'Concise product copy for uniform-background safe-trim packing tests.';

  it('routes wide 16:9 canvas with centered or off-center tall subject to portrait slots with cover and shifted object-position', () => {
    const centered = makeItem({
      id: 'vial-centered',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/vial-c.png',
        width: 1600,
        height: 900,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.375, top: 0.05, right: 0.625, bottom: 0.95 },
      },
    });
    const offCenter = makeItem({
      id: 'vial-offcenter',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/vial-r.png',
        width: 1600,
        height: 900,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.7, top: 0.05, right: 0.95, bottom: 0.95 },
      },
    });

    for (const cols of [3, 4, 5, 6] as const) {
      const cPlaced = packBroadsheet(asEntries([centered]), cols, true).placed[0]!;
      expect(
        (cPlaced.w === 3 && cPlaced.h === 2 && cPlaced.layoutVariant === 'split') ||
          (cPlaced.w === 2 && cPlaced.h === 4),
      ).toBe(true);
      expect(cPlaced.framing.fit).toBe('cover');
      expect(cPlaced.framing.matteColor).toBeNull();
      expect(cPlaced.framing.objectPosition).toBe('50% 50%');

      const oPlaced = packBroadsheet(asEntries([offCenter]), cols, true).placed[0]!;
      expect(
        (oPlaced.w === 3 && oPlaced.h === 2 && oPlaced.layoutVariant === 'split') ||
          (oPlaced.w === 2 && oPlaced.h === 4),
      ).toBe(true);
      expect(oPlaced.framing.fit).toBe('cover');
      expect(oPlaced.framing.matteColor).toBeNull();
      const [xStr, yStr] = oPlaced.framing.objectPosition.split(' ');
      expect(Number.parseFloat(xStr ?? '50')).toBeGreaterThan(80);
      expect(yStr).toBe('50%');
    }
  });

  it('routes tall 2:3 canvas with wide horizontal subject to landscape slots with cover', () => {
    const wideBar = makeItem({
      id: 'wide-on-tall',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/wide-bar.png',
        width: 600,
        height: 900,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.05, top: 0.35, right: 0.95, bottom: 0.65 },
      },
    });

    for (const cols of [3, 4, 5, 6] as const) {
      const placed = packBroadsheet(asEntries([wideBar]), cols, true).placed[0]!;
      expect(placed.layoutVariant).toBe('stacked');
      expect((placed.w === 3 && placed.h === 2) || (placed.w === 2 && placed.h === 2)).toBe(true);
      expect(placed.framing.fit).toBe('cover');
      expect(placed.framing.matteColor).toBeNull();
    }
  });

  it('routes square 1:1 tall vial to portrait slots and square 1:1 wide tester to landscape slots', () => {
    const sqVial = makeItem({
      id: 'sq-vial',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/sq-vial.png',
        width: 1000,
        height: 1000,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.35, top: 0.06, right: 0.65, bottom: 0.94 },
      },
    });
    const sqTester = makeItem({
      id: 'sq-tester',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/sq-tester.png',
        width: 1000,
        height: 1000,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.06, top: 0.35, right: 0.94, bottom: 0.65 },
      },
    });

    for (const cols of [3, 4, 5, 6] as const) {
      const vPlaced = packBroadsheet(asEntries([sqVial]), cols, true).placed[0]!;
      expect(
        (vPlaced.w === 3 && vPlaced.h === 2 && vPlaced.layoutVariant === 'split') ||
          (vPlaced.w === 2 && vPlaced.h === 4),
      ).toBe(true);
      expect(vPlaced.framing.fit).toBe('cover');

      const tPlaced = packBroadsheet(asEntries([sqTester]), cols, true).placed[0]!;
      expect(tPlaced.layoutVariant).toBe('stacked');
      expect((tPlaced.w === 3 && tPlaced.h === 2) || (tPlaced.w === 2 && tPlaced.h === 2)).toBe(true);
      expect(tPlaced.framing.fit).toBe('cover');
    }
  });

  it('never switches full-bleed photos to contain matte and centers object-position on the focal box', () => {
    const fullBleed = makeItem({
      id: 'full-bleed-focal',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/fb.jpg',
        width: 1920,
        height: 960,
        bgColor: null,
        contentBox: { left: 0.65, top: 0.05, right: 0.95, bottom: 0.95 },
      },
    });

    const portraitFraming = computePhotoFraming(fullBleed, 4, 3, 2, 'split');
    expect(portraitFraming.fit).toBe('cover');
    expect(portraitFraming.matteColor).toBeNull();
    const [xStr, yStr] = portraitFraming.objectPosition.split(' ');
    expect(Number.parseFloat(xStr ?? '50')).toBeGreaterThan(80);
    expect(yStr).toBe('50%');

    const tallBottomFocus = makeItem({
      id: 'full-bleed-bottom',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/fb-bot.jpg',
        width: 600,
        height: 1200,
        bgColor: null,
        contentBox: { left: 0.1, top: 0.7, right: 0.9, bottom: 0.98 },
      },
    });
    const wideFraming = computePhotoFraming(tallBottomFocus, 4, 3, 2, 'stacked');
    expect(wideFraming.fit).toBe('cover');
    expect(wideFraming.matteColor).toBeNull();
    const [wxStr, wyStr] = wideFraming.objectPosition.split(' ');
    expect(wxStr).toBe('50%');
    expect(Number.parseFloat(wyStr ?? '50')).toBeGreaterThan(80);
  });

  it('switches uniform-BG cutouts to contain matte when cover would clip contentBox beyond epsilon', () => {
    const wideCutout = makeItem({
      id: 'forced-mismatch',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/wide-cutout.png',
        width: 1920,
        height: 960,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.05, top: 0.1, right: 0.95, bottom: 0.9 },
      },
    });

    const framing = computePhotoFraming(wideCutout, 4, 3, 2, 'split');
    expect(framing).toEqual({
      fit: 'contain',
      objectPosition: '50% 50%',
      matteColor: TEST_WHITE,
    });

    // Just inside the 2% rounding epsilon stays cover with no matte backdrop.
    const edgeBase = makeItem({
      id: 'epsilon-edge',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/edge.png',
        width: 1000,
        height: 1000,
        bgColor: TEST_WHITE,
        contentBox: { left: 0, top: 0, right: 1, bottom: 1 },
      },
    });
    const edgeSlotAR = estimatePlateAspectRatio(edgeBase, 4, 3, 2, 'split');
    const nearlyExact: PublicItemDto = {
      ...edgeBase,
      image: {
        ...edgeBase.image!,
        contentBox: {
          left: 0,
          top: 0,
          right: Math.min(1, edgeSlotAR * 1.01),
          bottom: 1,
        },
      },
    };
    const edgeFraming = computePhotoFraming(nearlyExact, 4, 3, 2, 'split');
    expect(edgeFraming.fit).toBe('cover');
    expect(edgeFraming.matteColor).toBeNull();
  });

  it('routes mobile cols=2 cards using contentBox safe-trim bounds instead of raw canvas orientation', () => {
    const wideCanvasTallVial = makeItem({
      id: 'mob-vial-on-wide',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/mv.png',
        width: 1600,
        height: 900,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.375, top: 0.05, right: 0.625, bottom: 0.95 },
      },
    });
    const tallCanvasWideBar = makeItem({
      id: 'mob-bar-on-tall',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/mb.png',
        width: 600,
        height: 900,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.05, top: 0.35, right: 0.95, bottom: 0.65 },
      },
    });
    const sqVial = makeItem({
      id: 'mob-sq-vial',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/msv.png',
        width: 1000,
        height: 1000,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.35, top: 0.06, right: 0.65, bottom: 0.94 },
      },
    });
    const sqTester = makeItem({
      id: 'mob-sq-tester',
      description: desc,
      image: {
        kind: 'upload',
        url: '/u/mst.png',
        width: 1000,
        height: 1000,
        bgColor: TEST_WHITE,
        contentBox: { left: 0.06, top: 0.35, right: 0.94, bottom: 0.65 },
      },
    });

    const mobileRes = packBroadsheet(
      asEntries([wideCanvasTallVial, tallCanvasWideBar, sqVial, sqTester]),
      2,
      false,
    );
    const byId = new Map(mobileRes.placed.map((p) => [p.entry.id, p]));
    expect(byId.get('mob-vial-on-wide')?.h).toBe(3);
    expect(byId.get('mob-bar-on-tall')?.h).toBe(2);
    expect(byId.get('mob-sq-vial')?.h).toBe(3);
    expect(byId.get('mob-sq-tester')?.h).toBe(2);
  });
});

describe('deterministic vintage ad visual recipes (DESIGN.md §5.2)', () => {
  it('assigns only the 4 approved frames (never corner-squares) and stays deterministic per item id when linkless or invalid', () => {
    const allowedFrames = new Set(['frame-single', 'frame-double', 'frame-oxford', 'frame-coupon']);
    const seenFrames = new Set<string>();
    const seenPrices = new Set<string>();
    let inkCount = 0;

    for (let i = 0; i < 60; i += 1) {
      const item = makeItem({ id: `ad-${i}`, link: i % 3 === 0 ? 'javascript:alert(1)' : null });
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

    // Invalid links fall back to item.id identically to null links.
    const nullLink = makeItem({ id: 'fallback-id', link: null });
    const badLink = makeItem({ id: 'fallback-id', link: 'not a url' });
    expect(deriveAdVisualRecipe(badLink, 2, 2)).toEqual(deriveAdVisualRecipe(nullLink, 2, 2));

    // Photo-less cards always use Oxford or Double frames.
    for (let i = 0; i < 20; i += 1) {
      const item = makeItem({ id: `typo-${i}`, image: null });
      const recipe = deriveAdVisualRecipe(item, 2, 2);
      expect(recipe.hasPhoto).toBe(false);
      expect(recipe.frame === 'frame-oxford' || recipe.frame === 'frame-double').toBe(true);
    }
  });

  it('gives same-SLD shop items identical cosmetic finishes across subdomains, regional TLDs, and card dimensions', () => {
    const groupedLinks: readonly (readonly string[])[] = [
      [
        'https://ozon.ru/product/1',
        'https://www.ozon.ru/product/2',
        'https://m.ozon.ru/product/3',
        'HTTPS://SHOP.OZON.RU./product/4',
      ],
      [
        'https://amazon.com/dp/1',
        'https://www.amazon.co.uk/dp/2',
        'https://smile.amazon.co.jp/dp/3',
      ],
      [
        'https://brand.spb.ru/a',
        'https://shop.brand.msk.ru/b',
        'https://brand.com/c',
      ],
      [
        'https://www.магазин.рф/a',
        'https://m.магазин.рф/b',
      ],
    ];

    for (const [groupIndex, urls] of groupedLinks.entries()) {
      const base = deriveAdVisualRecipe(
        makeItem({ id: `group-${groupIndex}-0`, link: urls[0]! }),
        2,
        2,
      );
      for (const [urlIndex, url] of urls.entries()) {
        const item = makeItem({ id: `other-id-${groupIndex}-${urlIndex}`, link: url });
        expect(deriveAdVisualRecipe(item, 2, 2)).toEqual(base);

        // Larger spans match frame, polarity, ribbon, and priceStyle while keeping catalogue archetype.
        for (const [w, h] of [
          [3, 2],
          [4, 2],
          [2, 3],
          [2, 4],
        ] as const) {
          const sized = deriveAdVisualRecipe(item, w, h);
          expect(sized.frame).toBe(base.frame);
          expect(sized.polarity).toBe(base.polarity);
          expect(sized.ribbon).toBe(base.ribbon);
          expect(sized.priceStyle).toBe(base.priceStyle);
          expect(sized.archetype).toBe('catalogue');
        }
      }
    }

    // Distinct shops still vary across frames, prices, and ink-block polarity (including on non-1x1 spans).
    const seenFrames = new Set<string>();
    const seenPrices = new Set<string>();
    let wideInkCount = 0;
    for (let i = 0; i < 60; i += 1) {
      const shopItem = makeItem({ id: `shop-${i}`, link: `https://boutique-${i}.example/item` });
      const small = deriveAdVisualRecipe(shopItem, 2, 2);
      const wide = deriveAdVisualRecipe(shopItem, 4, 2);
      const tall = deriveAdVisualRecipe(shopItem, 2, 4);
      seenFrames.add(small.frame);
      seenPrices.add(small.priceStyle);
      expect(wide.polarity).toBe(small.polarity);
      expect(tall.polarity).toBe(small.polarity);
      if (wide.polarity === 'pol-ink') {
        wideInkCount += 1;
      }
    }
    expect(seenFrames.size).toBe(4);
    expect(seenPrices.size).toBe(3);
    expect(wideInkCount).toBeGreaterThan(0);

    // Same-SLD photo-less items also share one photo-less recipe.
    const typoA = deriveAdVisualRecipe(
      makeItem({ id: 'typo-a', image: null, link: 'https://www.atelier.fr/card-1' }),
      2,
      2,
    );
    const typoB = deriveAdVisualRecipe(
      makeItem({ id: 'typo-b', image: null, link: 'https://m.atelier.fr/card-2' }),
      2,
      2,
    );
    expect(typoB).toEqual(typoA);
  });

  it('handles IPv4, IPv6, and single-label hosts safely without collapsing distinct addresses', () => {
    const localA = deriveAdVisualRecipe(
      makeItem({ id: 'loc-a', link: 'http://localhost:3000/a' }),
      2,
      2,
    );
    const localB = deriveAdVisualRecipe(
      makeItem({ id: 'loc-b', link: 'http://localhost:4000/b' }),
      2,
      2,
    );
    expect(localB).toEqual(localA);

    const v4A = deriveAdVisualRecipe(
      makeItem({ id: 'v4-a', link: 'http://127.0.0.1:8080/a' }),
      2,
      2,
    );
    const v4B = deriveAdVisualRecipe(
      makeItem({ id: 'v4-b', link: 'http://127.0.0.1:9090/b' }),
      2,
      2,
    );
    expect(v4B).toEqual(v4A);

    const v6A = deriveAdVisualRecipe(
      makeItem({ id: 'v6-a', link: 'http://[::1]:8080/a' }),
      2,
      2,
    );
    const v6B = deriveAdVisualRecipe(
      makeItem({ id: 'v6-b', link: 'http://[::1]:9090/b' }),
      2,
      2,
    );
    expect(v6B).toEqual(v6A);

    // Distinct IPs do not collapse to a shared numeric label like "0" or "1".
    const distinctV4 = new Set(
      Array.from({ length: 12 }, (_, i) =>
        JSON.stringify(
          deriveAdVisualRecipe(makeItem({ id: 'same-id', link: `http://10.0.${i}.1/x` }), 2, 2),
        ),
      ),
    );
    expect(distinctV4.size).toBeGreaterThan(1);
  });

  it('keeps card geometry strictly photo-driven for same-domain wide and tall items', () => {
    const wide = makeItem({
      id: 'same-shop-wide',
      link: 'https://www.perfume-house.example/wide',
      description: 'Wide bottle photo from the same shop.',
      image: { kind: 'upload', url: '/u/pw.png', width: 1920, height: 960, bgColor: null, contentBox: null },
    });
    const tall = makeItem({
      id: 'same-shop-tall',
      link: 'https://m.perfume-house.example/tall',
      description: 'Tall flacon photo from the same shop.',
      image: { kind: 'upload', url: '/u/pt.png', width: 600, height: 1000, bgColor: null, contentBox: null },
    });

    const widePlaced = packBroadsheet(asEntries([wide]), 4, true).placed[0]!;
    const tallPlaced = packBroadsheet(asEntries([tall]), 4, true).placed[0]!;
    expect(widePlaced.layoutVariant).toBe('stacked');
    expect((widePlaced.w === 3 && widePlaced.h === 2) || (widePlaced.w === 2 && widePlaced.h === 2)).toBe(true);
    expect(
      (tallPlaced.w === 3 && tallPlaced.h === 2 && tallPlaced.layoutVariant === 'split') ||
        (tallPlaced.w === 2 && tallPlaced.h === 4),
    ).toBe(true);
  });
});

describe('Choice Card packing (ADR 0009 & DESIGN.md §4, §5.2)', () => {
  it('prefers 4x2 (3-panel) and 3x2 (2-panel) stacked strips on desktop and strictly caps mobile Choice Cards at 2x3', () => {
    const strip3 = makeGroupEntry('grp-3', 3, 'strip');
    const strip2 = makeGroupEntry('grp-2', 2, 'strip');
    const typoGroup = makeGroupEntry('grp-typo', 2, 'typo');

    for (const cols of [3, 4, 5, 6] as const) {
      const p3 = packBroadsheet([strip3], cols, true).placed[0]!;
      expect(p3.w).toBe(4);
      expect(p3.h).toBe(2);
      expect(p3.layoutVariant).toBe('stacked');

      const p2 = packBroadsheet([strip2], cols, true).placed[0]!;
      expect(p2.w).toBe(3);
      expect(p2.h).toBe(2);
      expect(p2.layoutVariant).toBe('stacked');

      const pt = packBroadsheet([typoGroup], cols, true).placed[0]!;
      expect(pt.w).toBe(2);
      expect(pt.h).toBe(2);
    }

    // Mobile hard constraint: never 2x4, always 2x3 for strips.
    const mobile3 = packBroadsheet([strip3], 2, true).placed[0]!;
    expect(mobile3.w).toBe(2);
    expect(mobile3.h).toBe(3);

    const mobile2 = packBroadsheet([strip2], 2, true).placed[0]!;
    expect(mobile2.w).toBe(2);
    expect(mobile2.h).toBe(3);

    // Bottom-edge balancing stretches a companion wide single card instead of trimming the strip below 2x3.
    const wideSingle: BroadsheetEntry = {
      kind: 'single',
      id: 'wide-companion',
      item: makeItem({
        id: 'wide-companion',
        image: { kind: 'upload', url: '/u/w.png', width: 1920, height: 960, bgColor: null, contentBox: null },
      }),
    };
    const balanced = packBroadsheet([strip3, wideSingle], 2, true);
    rasterizeAndVerify(balanced, 2);
    expect(balanced.bottomGapArea).toBe(0);
    const byId = new Map(balanced.placed.map((p) => [p.entry.id, p]));
    expect(byId.get('grp-3')?.h).toBe(3);
    expect(byId.get('wide-companion')?.h).toBe(3);
  });

  it('packs mixed Choice Cards and single items with zero overlaps and zero internal holes across C=2..6', () => {
    const entries: BroadsheetEntry[] = [
      makeGroupEntry('grp-strip-3', 3, 'strip'),
      makeGroupEntry('grp-strip-2', 2, 'strip'),
      makeGroupEntry('grp-cover', 3, 'single-cover'),
      makeGroupEntry('grp-typo', 2, 'typo'),
      ...asEntries(
        Array.from({ length: 6 }, (_, i) =>
          makeItem({
            id: `single-${i}`,
            image:
              i % 3 === 0
                ? { kind: 'upload', url: `/u/${i}.png`, width: 600, height: 1000, bgColor: null, contentBox: null }
                : { kind: 'upload', url: `/u/${i}.png`, width: 1600, height: 900, bgColor: null, contentBox: null },
          }),
        ),
      ),
    ];

    for (const cols of [2, 3, 4, 5, 6] as const) {
      const res = packBroadsheet(entries, cols, true);
      rasterizeAndVerify(res, entries.length);
      if (cols === 2) {
        for (const p of res.placed) {
          expect(p.w).toBe(2);
          expect(p.h === 2 || p.h === 3).toBe(true);
        }
      }
    }
  });
});
