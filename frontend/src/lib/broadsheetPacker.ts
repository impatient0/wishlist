import type { PublicItemDto } from './api';
import { hashString } from './stamps';

// DESIGN.md §4 & §5.2: deterministic half-cell broadsheet skyline packer and vintage ad visual recipes.
export type LogicalColumns = 2 | 3 | 4 | 5 | 6;
export type SubSpan = 2 | 3 | 4;
export type ItemAspect = 'wide' | 'wide15' | 'tall' | 'tall15' | 'standard';

export type AdFrame = 'frame-single' | 'frame-double' | 'frame-oxford' | 'frame-coupon';
export type AdPolarity = 'pol-paper' | 'pol-ink';
export type AdArchetype = 'catalogue' | 'poster';
export type AdPriceStyle = 'flanked' | 'ticket' | 'ink';

export interface AdVisualRecipe {
  frame: AdFrame;
  polarity: AdPolarity;
  ribbon: boolean;
  archetype: AdArchetype;
  priceStyle: AdPriceStyle;
  hasPhoto: boolean;
}

export interface PlacedAd {
  item: PublicItemDto;
  index: number;
  x: number;
  y: number;
  w: SubSpan;
  h: SubSpan;
  prefW: SubSpan;
  prefH: SubSpan;
}

export interface PackResult {
  cols: LogicalColumns;
  subCols: number;
  maxH: number;
  placed: PlacedAd[];
  bottomGapArea: number;
  internalHoles: number;
}

interface CandidateItem {
  item: PublicItemDto;
  index: number;
  aspect: ItemAspect;
  hasPhoto: boolean;
  prefW: SubSpan;
  prefH: SubSpan;
}

interface SolveResult {
  sky: number[];
  placed: PlacedAd[];
  cost: number;
}

interface DesktopPackAttempt extends PackResult {
  cost: number;
}

// DESIGN.md §4: logical column breakpoints driven by real viewport width.
export function getLogicalColumns(viewportWidth: number): LogicalColumns {
  if (viewportWidth >= 1680) {
    return 6;
  }
  if (viewportWidth >= 1360) {
    return 5;
  }
  if (viewportWidth >= 1024) {
    return 4;
  }
  if (viewportWidth >= 640) {
    return 3;
  }
  return 2;
}

// DESIGN.md §4: zero-CLS synchronous aspect classification from persisted dimensions or content fallback.
export function classifyItemAspect(item: PublicItemDto): ItemAspect {
  if (item.image === null) {
    return 'standard';
  }

  const { width, height } = item.image;
  if (width !== null && height !== null && width > 0 && height > 0) {
    const ratio = width / height;
    if (ratio >= 1.7) {
      return 'wide';
    }
    if (ratio >= 1.35) {
      return 'wide15';
    }
    if (ratio <= 0.68) {
      return 'tall';
    }
    if (ratio <= 0.85) {
      return 'tall15';
    }
    return 'standard';
  }

  return item.description.trim().length >= 90 ? 'wide15' : 'standard';
}

function preferredSize(aspect: ItemAspect, isMobile: boolean): { w: SubSpan; h: SubSpan } {
  if (isMobile) {
    // DESIGN.md §4: mobile (< 640px) restricts cards to vertical 1× (h=2) and 1.5× (h=3) only.
    const wantTall = aspect === 'tall' || aspect === 'tall15';
    return { w: 2, h: wantTall ? 3 : 2 };
  }
  switch (aspect) {
    case 'wide':
      return { w: 4, h: 2 };
    case 'wide15':
      return { w: 3, h: 2 };
    case 'tall':
      return { w: 2, h: 4 };
    case 'tall15':
      return { w: 2, h: 3 };
    default:
      return { w: 2, h: 2 };
  }
}

// No-width-1-valley invariant guarantees every horizontal shelf has width >= 2 so zero internal holes form.
function hasWidthOneValley(sky: readonly number[]): boolean {
  let maxY = 0;
  for (let i = 0; i < sky.length; i += 1) {
    if (sky[i]! > maxY) {
      maxY = sky[i]!;
    }
  }
  const levels = new Set<number>();
  for (let i = 0; i < sky.length; i += 1) {
    if (sky[i]! < maxY) {
      levels.add(sky[i]!);
    }
  }
  for (const level of levels) {
    let run = 0;
    for (let i = 0; i < sky.length; i += 1) {
      if (sky[i]! <= level) {
        run += 1;
      } else {
        if (run === 1) {
          return true;
        }
        run = 0;
      }
    }
    if (run === 1) {
      return true;
    }
  }
  return false;
}

function allowedWidthsForShelf(shelfLen: number): readonly SubSpan[] {
  if (shelfLen === 2) {
    return [2];
  }
  if (shelfLen === 3) {
    return [3];
  }
  if (shelfLen === 4) {
    return [2, 4];
  }
  if (shelfLen === 5) {
    return [2, 3];
  }
  return [2, 3, 4];
}

function packMobile(items: readonly PublicItemDto[], squareBottom: boolean): PackResult {
  const columns: [PlacedAd[], PlacedAd[]] = [[], []];
  const heights: [number, number] = [0, 0];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const aspect = classifyItemAspect(item);
    const { h } = preferredSize(aspect, true);
    const colIndex: 0 | 1 = heights[0] <= heights[1] ? 0 : 1;
    columns[colIndex].push({
      item,
      index: i,
      x: colIndex * 2,
      y: heights[colIndex],
      w: 2,
      h,
      prefW: 2,
      prefH: h,
    });
    heights[colIndex] += h;
  }

  if (squareBottom && items.length >= 2) {
    let diff = Math.abs(heights[0] - heights[1]);
    let guard = 0;
    while (diff > 0 && guard < 6) {
      guard += 1;
      const shortC: 0 | 1 = heights[0] < heights[1] ? 0 : 1;
      const tallC: 0 | 1 = shortC === 0 ? 1 : 0;

      let stretchIdx = -1;
      for (let i = columns[shortC].length - 1; i >= 0; i -= 1) {
        if (columns[shortC][i]!.h === 2) {
          stretchIdx = i;
          break;
        }
      }

      if (stretchIdx !== -1) {
        columns[shortC][stretchIdx]!.h = 3;
        heights[shortC] += 1;
        for (let k = stretchIdx + 1; k < columns[shortC].length; k += 1) {
          columns[shortC][k]!.y += 1;
        }
      } else {
        let trimIdx = -1;
        for (let i = columns[tallC].length - 1; i >= 0; i -= 1) {
          if (columns[tallC][i]!.h === 3) {
            trimIdx = i;
            break;
          }
        }
        if (trimIdx !== -1) {
          columns[tallC][trimIdx]!.h = 2;
          heights[tallC] -= 1;
          for (let k = trimIdx + 1; k < columns[tallC].length; k += 1) {
            columns[tallC][k]!.y -= 1;
          }
        } else {
          break;
        }
      }
      diff = Math.abs(heights[0] - heights[1]);
    }
  }

  const placed = [...columns[0], ...columns[1]].sort((a, b) => a.y - b.y || a.x - b.x);
  const maxH = Math.max(heights[0], heights[1]);
  const usedArea = placed.reduce((sum, p) => sum + p.w * p.h, 0);

  return {
    cols: 2,
    subCols: 4,
    maxH,
    placed,
    bottomGapArea: 4 * maxH - usedArea,
    internalHoles: 0,
  };
}

function tryDesktopPack(
  items: readonly PublicItemDto[],
  cols: LogicalColumns,
  targetH: number | null,
  lookahead: number,
  paceWeight: number,
): DesktopPackAttempt | null {
  const subCols = cols * 2;
  const initialSky = new Array<number>(subCols).fill(0);
  const initialRemaining: CandidateItem[] = items.map((item, index) => {
    const aspect = classifyItemAspect(item);
    const pref = preferredSize(aspect, false);
    return {
      item,
      index,
      aspect,
      hasPhoto: item.image !== null,
      prefW: pref.w,
      prefH: pref.h,
    };
  });

  const budget = { left: Math.max(400, items.length * 6) };

  function solve(
    sky: readonly number[],
    remaining: readonly CandidateItem[],
    placed: readonly PlacedAd[],
    cost: number,
  ): SolveResult | null {
    if (remaining.length === 0) {
      return { sky: [...sky], placed: [...placed], cost };
    }
    if (budget.left <= 0) {
      return null;
    }
    budget.left -= 1;

    let minY = Number.POSITIVE_INFINITY;
    for (let i = 0; i < subCols; i += 1) {
      if (sky[i]! < minY) {
        minY = sky[i]!;
      }
    }
    const x = sky.indexOf(minY);
    let shelfLen = 0;
    while (x + shelfLen < subCols && sky[x + shelfLen] === minY) {
      shelfLen += 1;
    }

    const allowedW = allowedWidthsForShelf(shelfLen);
    const skySum = sky.reduce((acc, v) => acc + v, 0);
    const remainingAreaNeeded = targetH !== null ? subCols * targetH - skySum : null;

    const win = Math.min(remaining.length, lookahead);
    const moves: Array<{ qi: number; w: SubSpan; h: SubSpan; score: number; nextSky: number[] }> = [];

    for (let qi = 0; qi < win; qi += 1) {
      const cand = remaining[qi]!;
      for (const w of allowedW) {
        const hChoices: readonly SubSpan[] =
          w > 2
            ? targetH !== null && minY + 3 === targetH
              ? [2, 3]
              : [2]
            : cand.prefH === 4
              ? [4, 3, 2]
              : cand.prefH === 3
                ? [3, 2, 4]
                : [2, 3, 4];

        for (const h of hChoices) {
          if (targetH !== null && minY + h > targetH) {
            continue;
          }
          if (targetH !== null && remainingAreaNeeded !== null) {
            const leftCount = remaining.length - 1;
            const leftArea = remainingAreaNeeded - w * h;
            if (leftArea < leftCount * 4 || leftArea > leftCount * 8) {
              continue;
            }
            if (leftCount === 0 && leftArea !== 0) {
              continue;
            }
          }

          const nextSky = sky.slice();
          for (let k = x; k < x + w; k += 1) {
            nextSky[k] = minY + h;
          }
          if (hasWidthOneValley(nextSky)) {
            continue;
          }

          if (targetH !== null) {
            let badTail = false;
            for (let k = 0; k < subCols; k += 1) {
              if (targetH - nextSky[k]! === 1) {
                badTail = true;
                break;
              }
            }
            if (badTail) {
              continue;
            }
          }

          const wDiff = Math.abs(w - cand.prefW);
          const hDiff = Math.abs(h - cand.prefH);
          let score = qi * 2.2 + wDiff * 5 + hDiff * 4.5;
          if (targetH !== null && remainingAreaNeeded !== null) {
            const targetAvg = remainingAreaNeeded / remaining.length;
            score += Math.abs(w * h - targetAvg) * paceWeight;
          }
          if (w > 2 && h > 2) {
            score += 9;
          }
          if (cand.aspect === 'standard' && w === 4) {
            score += 4;
          }
          if (cand.aspect === 'standard' && h === 4) {
            score += 5;
          }
          if (!cand.hasPhoto && (w === 4 || h === 4)) {
            score += 6;
          }
          score += (Math.max(...nextSky) - minY) * 0.25;

          moves.push({ qi, w, h, score, nextSky });
        }
      }
    }

    if (moves.length === 0) {
      return null;
    }
    moves.sort((a, b) => a.score - b.score);

    const branchLimit = targetH !== null && remaining.length <= 6 ? Math.min(3, moves.length) : 1;
    for (let mi = 0; mi < branchLimit; mi += 1) {
      const move = moves[mi]!;
      const picked = remaining[move.qi]!;
      const nextRem = [...remaining.slice(0, move.qi), ...remaining.slice(move.qi + 1)];
      const nextPlaced: PlacedAd[] = [
        ...placed,
        {
          item: picked.item,
          index: picked.index,
          x,
          y: minY,
          w: move.w,
          h: move.h,
          prefW: picked.prefW,
          prefH: picked.prefH,
        },
      ];
      const ans = solve(move.nextSky, nextRem, nextPlaced, cost + move.score);
      if (ans !== null) {
        return ans;
      }
    }

    return null;
  }

  const solved = solve(initialSky, initialRemaining, [], 0);
  if (solved === null) {
    return null;
  }

  const maxH = Math.max(...solved.sky);
  const usedArea = solved.placed.reduce((sum, p) => sum + p.w * p.h, 0);
  return {
    cols,
    subCols,
    maxH,
    placed: solved.placed,
    bottomGapArea: subCols * maxH - usedArea,
    internalHoles: 0,
    cost: solved.cost,
  };
}

function packSimpleFallback(items: readonly PublicItemDto[], cols: LogicalColumns): PackResult {
  const subCols = cols * 2;
  const placed: PlacedAd[] = items.map((item, index) => ({
    item,
    index,
    x: (index % cols) * 2,
    y: Math.floor(index / cols) * 2,
    w: 2,
    h: 2,
    prefW: 2,
    prefH: 2,
  }));
  const maxH = Math.ceil(items.length / cols) * 2;
  const usedArea = placed.length * 4;
  return {
    cols,
    subCols,
    maxH,
    placed,
    bottomGapArea: subCols * maxH - usedArea,
    internalHoles: 0,
  };
}

// DESIGN.md §4: deterministic broadsheet skyline packer with 0 internal holes and best-effort straight bottom edge.
export function packBroadsheet(
  items: readonly PublicItemDto[],
  cols: LogicalColumns,
  squareBottom = true,
): PackResult {
  const subCols = cols * 2;
  if (items.length === 0) {
    return {
      cols,
      subCols,
      maxH: 0,
      placed: [],
      bottomGapArea: 0,
      internalHoles: 0,
    };
  }

  if (cols === 2) {
    return packMobile(items, squareBottom);
  }

  // Tiny filtered rubrics (N < cols): natural left-aligned placement without stretching across the full sheet.
  if (items.length < cols) {
    return tryDesktopPack(items, cols, null, 3, 3.5) ?? packSimpleFallback(items, cols);
  }

  if (squareBottom) {
    const prefArea = items.reduce((sum, item) => {
      const pref = preferredSize(classifyItemAspect(item), false);
      return sum + pref.w * pref.h;
    }, 0);
    const minH = Math.max(2, Math.ceil((items.length * 4) / subCols));
    const maxH = Math.floor((items.length * 8) / subCols);
    const idealH = Math.round(prefArea / subCols);

    const heightsToTry: number[] = [];
    for (let delta = 0; delta <= 4; delta += 1) {
      if (idealH + delta >= minH && idealH + delta <= maxH) {
        heightsToTry.push(idealH + delta);
      }
      if (delta > 0 && idealH - delta >= minH && idealH - delta <= maxH) {
        heightsToTry.push(idealH - delta);
      }
    }

    let best: { result: DesktopPackAttempt; totalScore: number } | null = null;
    const strategies: ReadonlyArray<readonly [number, number]> = [
      [4, 3.5],
      [7, 3.5],
      [7, 10],
    ];

    for (const targetH of heightsToTry) {
      for (const [lookahead, paceWeight] of strategies) {
        const res = tryDesktopPack(items, cols, targetH, lookahead, paceWeight);
        if (res !== null && res.bottomGapArea === 0) {
          const totalScore = res.cost + Math.abs(targetH - idealH) * 6;
          if (best === null || totalScore < best.totalScore) {
            best = { result: res, totalScore };
          }
          break;
        }
      }
      if (best !== null && Math.abs(best.result.maxH - idealH) <= 1) {
        break;
      }
    }

    if (best !== null) {
      return {
        cols: best.result.cols,
        subCols: best.result.subCols,
        maxH: best.result.maxH,
        placed: best.result.placed,
        bottomGapArea: best.result.bottomGapArea,
        internalHoles: best.result.internalHoles,
      };
    }
  }

  const natural = tryDesktopPack(items, cols, null, 4, 3.5);
  if (natural !== null) {
    return {
      cols: natural.cols,
      subCols: natural.subCols,
      maxH: natural.maxH,
      placed: natural.placed,
      bottomGapArea: natural.bottomGapArea,
      internalHoles: natural.internalHoles,
    };
  }

  return packSimpleFallback(items, cols);
}

// DESIGN.md §5.2: four approved vintage printer's frames (single rule ~40%, double hairline, Oxford bars, dashed coupon; corner-square frame excluded).
const AD_FRAMES: readonly AdFrame[] = [
  'frame-single',
  'frame-double',
  'frame-oxford',
  'frame-coupon',
  'frame-single',
];

const AD_PRICE_STYLES: readonly AdPriceStyle[] = ['flanked', 'ticket', 'ink'];

export function deriveAdVisualRecipe(
  item: PublicItemDto,
  w: SubSpan,
  h: SubSpan,
): AdVisualRecipe {
  const hash = hashString(`${item.id}:ad`);
  const hasPhoto = item.image !== null;

  let frame: AdFrame = AD_FRAMES[hash % AD_FRAMES.length]!;
  if (!hasPhoto) {
    frame = hash & 1 ? 'frame-oxford' : 'frame-double';
  }

  let polarity: AdPolarity = 'pol-paper';
  let ribbon = false;
  if (!hasPhoto) {
    if (hash % 2 === 0) {
      polarity = 'pol-ink';
    } else {
      ribbon = true;
    }
  } else {
    const pRoll = (hash >>> 4) % 9;
    if (pRoll === 0 && w === 2 && h === 2) {
      polarity = 'pol-ink';
    } else if (pRoll === 1 || pRoll === 2) {
      ribbon = true;
    }
  }

  const archetype: AdArchetype =
    w === 2 && h === 2 && hasPhoto && (hash >>> 8) % 3 === 0 ? 'poster' : 'catalogue';
  const priceStyle: AdPriceStyle = AD_PRICE_STYLES[(hash >>> 11) % AD_PRICE_STYLES.length]!;

  return {
    frame,
    polarity,
    ribbon,
    archetype,
    priceStyle,
    hasPhoto,
  };
}
