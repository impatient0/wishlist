import type { ImageContentBoxDto, PublicItemDto } from './api';
import { extractSafeShopLink } from './format';
import { hashString } from './stamps';
import type { BroadsheetEntry } from './viewState';

// DESIGN.md §4 & §5.2: deterministic half-cell broadsheet skyline packer and vintage ad visual recipes.
export type LogicalColumns = 2 | 3 | 4 | 5 | 6;
export type SubSpan = 2 | 3 | 4;
export type AdLayoutVariant = 'split' | 'stacked';
export type PhotoFit = 'cover' | 'contain';

export interface PhotoFraming {
  fit: PhotoFit;
  objectPosition: string;
  matteColor: string | null;
}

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
  entry: BroadsheetEntry;
  index: number;
  x: number;
  y: number;
  w: SubSpan;
  h: SubSpan;
  layoutVariant: AdLayoutVariant;
  framing: PhotoFraming;
}

type PlacedSlot = Omit<PlacedAd, 'framing'>;

export interface PackResult {
  cols: LogicalColumns;
  subCols: number;
  maxH: number;
  placed: PlacedAd[];
  bottomGapArea: number;
  internalHoles: number;
}

interface CandidateItem {
  entry: BroadsheetEntry;
  proxyItem: PublicItemDto;
  index: number;
  hasPhoto: boolean;
  stripCount: number | null;
}

function entryProxyItem(entry: BroadsheetEntry): PublicItemDto {
  if (entry.kind === 'single') {
    return entry.item;
  }
  return {
    id: entry.group.id,
    name: entry.group.name,
    description: entry.group.description,
    link: null,
    price: null,
    convertedPrice: null,
    tags: entry.tags,
    image: entry.cover.mode === 'single-cover' ? entry.cover.image : null,
    groupId: entry.group.id,
    reservationStatus: entry.reservationStatus,
  };
}

function toCandidateItem(entry: BroadsheetEntry, index: number): CandidateItem {
  const proxyItem = entryProxyItem(entry);
  const stripCount =
    entry.kind === 'group' && entry.cover.mode === 'strip' ? entry.cover.items.length : null;
  return {
    entry,
    proxyItem,
    index,
    hasPhoto: stripCount !== null || proxyItem.image !== null,
    stripCount,
  };
}

interface SolveResult {
  sky: number[];
  placed: PlacedSlot[];
  cost: number;
}

interface DesktopPackAttempt {
  cols: LogicalColumns;
  subCols: number;
  maxH: number;
  placed: PlacedSlot[];
  bottomGapArea: number;
  internalHoles: number;
  cost: number;
}

interface GridGeometry {
  viewportWidth: number;
  sheetPadX: number;
  gap: number;
  rowH: number;
  isMobile: boolean;
  hasDesktopW3Type: boolean;
}

// DESIGN.md §4: representative viewport geometry matching frontend/src/styles/app.css tracks and padding.
const SHEET_MAX_WIDTH = 1760;
const PLATE_MIN_HEIGHT = 76;
const PLATE_BORDER_LOSS = 2;
const RIBBON_HEIGHT = 27.4; // 12px * 1.45 + 4px padding + 6px bottom margin
const KICKER_HEIGHT = 22.4; // 12px * 1.45 + 5px bottom margin
const HOST_ROW_HEIGHT = 20.4; // 3px footer gap + 12px * 1.45

const GRID_GEOMETRY: Record<LogicalColumns, GridGeometry> = {
  2: { viewportWidth: 390, sheetPadX: 20, gap: 8, rowH: 132, isMobile: true, hasDesktopW3Type: false },
  3: { viewportWidth: 832, sheetPadX: 48, gap: 10, rowH: 146, isMobile: false, hasDesktopW3Type: false },
  4: { viewportWidth: 1192, sheetPadX: 48, gap: 10, rowH: 146, isMobile: false, hasDesktopW3Type: true },
  5: { viewportWidth: 1520, sheetPadX: 68, gap: 11, rowH: 148, isMobile: false, hasDesktopW3Type: true },
  6: { viewportWidth: 1760, sheetPadX: 68, gap: 11, rowH: 148, isMobile: false, hasDesktopW3Type: true },
};

const CANONICAL_DESKTOP_SLOTS: ReadonlyArray<readonly [SubSpan, SubSpan, AdLayoutVariant]> = [
  [2, 2, 'stacked'],
  [3, 2, 'split'],
  [3, 2, 'stacked'],
  [4, 2, 'split'],
  [2, 3, 'stacked'],
  [2, 4, 'stacked'],
];

const CROP_SEVERE_THRESHOLD = 0.4; // ~1.49x aspect crop before convex severe-crop penalty engages
const SAFE_CLIP_EPSILON = 0.02; // 2% aspect tolerance absorbing rounding before uniform-BG contain fallback
const SAFE_MARGIN_WEIGHT = 4.5; // gentle tie-break toward foreground subject aspect ratio within safe trim bounds
const MATTE_OVERFLOW_WEIGHT = 14;
const MATTE_QUAD_WEIGHT = 18;
const QUEUE_SWAP_PENALTY = 1.4;
const ANTI_BANDING_STEP = 3.5;
const NO_PHOTO_MED_PENALTY = 16;
const NO_PHOTO_LARGE_PENALTY = 28;
const TAIL_SQUARE_PENALTY = 9;
const UNKNOWN_ORIENTATION_ARS = [0.67, 1.0, 1.5] as const;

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

function frameChromeLoss(frame: AdFrame, isMobile: boolean): { padX: number; padY: number } {
  switch (frame) {
    case 'frame-double':
      return { padX: 28, padY: 27 };
    case 'frame-oxford':
      return { padX: isMobile ? 22 : 26, padY: 29 };
    case 'frame-coupon':
      return { padX: 26, padY: 25 };
    default:
      return { padX: isMobile ? 22 : 26, padY: isMobile ? 21 : 24 };
  }
}

// DESIGN.md §4 & §5.2: models the actual rendered .entry-plate aspect ratio for (cols, w, h, layoutVariant),
// matching track widths/heights, frame chrome, split percentages (44%/47%), ribbon, and description lines in app.css.
export function estimatePlateAspectRatio(
  item: PublicItemDto,
  cols: LogicalColumns,
  w: SubSpan,
  h: SubSpan,
  layoutVariant: AdLayoutVariant,
): number {
  const geo = GRID_GEOMETRY[cols];
  const subCols = cols * 2;
  const sheetW = Math.min(geo.viewportWidth, SHEET_MAX_WIDTH) - geo.sheetPadX;
  const subW = (sheetW - (subCols - 1) * geo.gap) / subCols;
  const recipe = deriveAdVisualRecipe(item, w, h);
  const { padX, padY } = frameChromeLoss(recipe.frame, geo.isMobile);

  const innerW = Math.max(1, w * subW + (w - 1) * geo.gap - padX);
  const innerH = Math.max(1, h * geo.rowH + (h - 1) * geo.gap - padY);
  const headerH = recipe.ribbon ? RIBBON_HEIGHT : KICKER_HEIGHT;

  if (w >= 3 && layoutVariant === 'split') {
    const splitRatio = w === 4 ? 0.47 : 0.44;
    const splitGap = w === 4 ? 14 : 11;
    const plateW = Math.max(1, (innerW - splitGap) * splitRatio - PLATE_BORDER_LOSS);
    const plateH = Math.max(PLATE_MIN_HEIGHT, innerH - (recipe.ribbon ? headerH : 0)) - PLATE_BORDER_LOSS;
    return plateW / Math.max(1, plateH);
  }

  const isW3Stacked = w === 3 && layoutVariant === 'stacked';
  const titleFontPx = isW3Stacked
    ? geo.hasDesktopW3Type
      ? 20
      : 17
    : h === 4
      ? 20
      : h === 3
        ? geo.isMobile
          ? 16
          : 17
        : geo.isMobile
          ? 14
          : 15;
  const titleLineHeight = isW3Stacked
    ? geo.hasDesktopW3Type
      ? 1.14
      : 1.18
    : h === 4
      ? 1.14
      : h === 3
        ? 1.18
        : geo.isMobile
          ? 1.22
          : 1.24;
  const titleMargin = isW3Stacked ? 6 : h === 4 ? 10 : h === 3 ? 7 : 6;
  const titleCharsPerLine = Math.max(12, Math.floor(innerW / (titleFontPx * 0.56)));
  const titleLen = Math.max(1, item.name.trim().length);
  const titleLines = Math.min(2, Math.ceil(titleLen / titleCharsPerLine));
  const titleH = titleFontPx * titleLineHeight * titleLines + titleMargin;

  const desc = item.description.trim();
  const descFontPx = geo.isMobile ? 12 : 12.5;
  const descLineHeight = geo.isMobile ? 1.32 : 1.34;
  const maxDescLines = isW3Stacked ? 2 : h === 4 ? 4 : h === 3 ? 3 : 2;
  const descCharsPerLine = Math.max(16, Math.floor(innerW / (descFontPx * 0.5)));
  const descLines = desc.length === 0 ? 0 : Math.min(maxDescLines, Math.ceil(desc.length / descCharsPerLine));
  const descMargin = isW3Stacked ? 4 : h === 4 ? 8 : h === 3 ? 6 : 4;
  const descH = descLines > 0 ? descLines * descFontPx * descLineHeight + descMargin : 0;

  const hasShopLink = extractSafeShopLink(item.link) !== null;
  const priceRowH = recipe.priceStyle === 'flanked' ? 21 : 25;
  const footerH = isW3Stacked
    ? 6 + priceRowH
    : 7 + priceRowH + (hasShopLink && (h >= 3 || !recipe.ribbon) ? HOST_ROW_HEIGHT : 0);

  const plateW = Math.max(1, innerW - PLATE_BORDER_LOSS);
  const plateH = Math.max(PLATE_MIN_HEIGHT, innerH - headerH - titleH - descH - footerH) - PLATE_BORDER_LOSS;
  return plateW / Math.max(1, plateH);
}

function normalizeContentBox(box: ImageContentBoxDto | null): ImageContentBoxDto | null {
  if (box === null) {
    return null;
  }
  const { left, top, right, bottom } = box;
  if (
    !Number.isFinite(left) ||
    !Number.isFinite(top) ||
    !Number.isFinite(right) ||
    !Number.isFinite(bottom)
  ) {
    return null;
  }
  if (left < 0 || top < 0 || right > 1 || bottom > 1 || left >= right || top >= bottom) {
    return null;
  }
  return box;
}

function safeTrimBounds(rawAR: number, box: ImageContentBoxDto) {
  const bw = box.right - box.left;
  const bh = box.bottom - box.top;
  return {
    minSafeAR: rawAR * bw,
    maxSafeAR: rawAR / bh,
    subjectAR: rawAR * (bw / bh),
  };
}

function formatPct(value: number): string {
  return `${Math.round(value * 10) / 10}%`;
}

function computeCroppedAxisPct(lo: number, hi: number, visibleFraction: number): string {
  if (visibleFraction >= 1 - 1e-6) {
    return '50%';
  }
  const span = hi - lo;
  const center = (lo + hi) / 2;
  const idealPos = (center - visibleFraction / 2) / (1 - visibleFraction);
  const clampedIdeal = Math.max(0, Math.min(1, idealPos));

  // Keep the foreground box inside the visible window even under ~15% responsive viewport width drift
  // within a breakpoint, while centering it whenever slack allows (DESIGN.md §5.4).
  if (visibleFraction > span) {
    const guardFraction = Math.max(span, visibleFraction * 0.85);
    const safeLo = Math.max(0, (hi - guardFraction) / (1 - guardFraction));
    const safeHi = Math.min(1, lo / (1 - guardFraction));
    if (safeLo <= safeHi) {
      return formatPct(Math.max(safeLo, Math.min(safeHi, clampedIdeal)) * 100);
    }
  }

  return formatPct(clampedIdeal * 100);
}

function computeCoverObjectPosition(rawAR: number, slotAR: number, box: ImageContentBoxDto): string {
  if (slotAR < rawAR) {
    return `${computeCroppedAxisPct(box.left, box.right, slotAR / rawAR)} 50%`;
  }
  if (slotAR > rawAR) {
    return `50% ${computeCroppedAxisPct(box.top, box.bottom, rawAR / slotAR)}`;
  }
  return '50% 50%';
}

const DEFAULT_PHOTO_FRAMING: PhotoFraming = {
  fit: 'cover',
  objectPosition: '50% 50%',
  matteColor: null,
};

// DESIGN.md §4 & §5.4: compute deterministic cover/contain fit, focal object-position, and matched matte colour.
export function computePhotoFraming(
  item: PublicItemDto,
  cols: LogicalColumns,
  w: SubSpan,
  h: SubSpan,
  layoutVariant: AdLayoutVariant,
): PhotoFraming {
  if (item.image === null) {
    return DEFAULT_PHOTO_FRAMING;
  }
  const { width, height, bgColor } = item.image;
  const contentBox = normalizeContentBox(item.image.contentBox);
  if (width === null || height === null || width <= 0 || height <= 0 || contentBox === null) {
    return DEFAULT_PHOTO_FRAMING;
  }

  const rawAR = width / height;
  const slotAR = estimatePlateAspectRatio(item, cols, w, h, layoutVariant);

  if (bgColor !== null) {
    const { minSafeAR, maxSafeAR } = safeTrimBounds(rawAR, contentBox);
    // Switch to matched-matte contain only when cover would clip the foreground box past rounding tolerance.
    if (slotAR < minSafeAR * (1 - SAFE_CLIP_EPSILON) || slotAR > maxSafeAR * (1 + SAFE_CLIP_EPSILON)) {
      return {
        fit: 'contain',
        objectPosition: '50% 50%',
        matteColor: bgColor,
      };
    }
  }

  return {
    fit: 'cover',
    objectPosition: computeCoverObjectPosition(rawAR, slotAR, contentBox),
    matteColor: null,
  };
}

function finalizePlacements(slots: readonly PlacedSlot[], cols: LogicalColumns): PlacedAd[] {
  return slots.map((slot) => ({
    ...slot,
    framing:
      slot.entry.kind === 'group' && slot.entry.cover.mode === 'strip'
        ? DEFAULT_PHOTO_FRAMING
        : computePhotoFraming(entryProxyItem(slot.entry), cols, slot.w, slot.h, slot.layoutVariant),
  }));
}

function cropLoss(photoAR: number, slotAR: number): number {
  const dist = Math.abs(Math.log(photoAR / slotAR));
  const excess = Math.max(0, dist - CROP_SEVERE_THRESHOLD);
  return dist * 18 + excess * excess * 95;
}

// DESIGN.md §4: uniform-BG cutouts trim expendable outer margin freely inside [minSafeAR, maxSafeAR]
// with a gentle tie-breaker toward subjectAR, and smoothly penalize matte padding outside those bounds.
function uniformCutoutLoss(rawAR: number, box: ImageContentBoxDto, slotAR: number): number {
  const { minSafeAR, maxSafeAR, subjectAR } = safeTrimBounds(rawAR, box);
  const subjectDist = Math.abs(Math.log(subjectAR / slotAR));
  const safeCost = subjectDist * SAFE_MARGIN_WEIGHT;
  if (slotAR < minSafeAR) {
    const overflow = Math.log(minSafeAR / slotAR);
    return safeCost + overflow * MATTE_OVERFLOW_WEIGHT + overflow * overflow * MATTE_QUAD_WEIGHT;
  }
  if (slotAR > maxSafeAR) {
    const overflow = Math.log(slotAR / maxSafeAR);
    return safeCost + overflow * MATTE_OVERFLOW_WEIGHT + overflow * overflow * MATTE_QUAD_WEIGHT;
  }
  return safeCost;
}

// DESIGN.md §4: unmeasured external URLs minimize expected + worst-case crop over portrait, square, and landscape,
// favoring square-ish 2×3 / 4×2 slots instead of extreme 3×2 split/stacked or 2×4 plates.
function unmeasuredPhotoLoss(slotAR: number): number {
  let sum = 0;
  let worst = 0;
  for (const ar of UNKNOWN_ORIENTATION_ARS) {
    const loss = cropLoss(ar, slotAR);
    sum += loss;
    if (loss > worst) {
      worst = loss;
    }
  }
  return 0.5 * (sum / UNKNOWN_ORIENTATION_ARS.length) + 0.5 * worst;
}

function itemSlotCost(
  item: PublicItemDto,
  cols: LogicalColumns,
  w: SubSpan,
  h: SubSpan,
  layoutVariant: AdLayoutVariant,
): number {
  if (item.image === null) {
    // DESIGN.md §4: photo-less typographic display ads keep preferring compact 1×1 (2×2).
    if (w === 2 && h === 2) {
      return 0;
    }
    if (w === 4 || h === 4) {
      return NO_PHOTO_LARGE_PENALTY;
    }
    return NO_PHOTO_MED_PENALTY;
  }

  const slotAR = estimatePlateAspectRatio(item, cols, w, h, layoutVariant);
  const { width, height, bgColor } = item.image;
  if (width !== null && height !== null && width > 0 && height > 0) {
    const rawAR = width / height;
    const contentBox = normalizeContentBox(item.image.contentBox);
    if (bgColor !== null && contentBox !== null) {
      return uniformCutoutLoss(rawAR, contentBox, slotAR);
    }
    return cropLoss(rawAR, slotAR);
  }
  return unmeasuredPhotoLoss(slotAR);
}

// DESIGN.md §4 & §5.2: Choice Card specimen strips prefer 2×1 (3+ options) or 1.5×1 (2 options) on desktop and 1×1.5 (2×3) on mobile.
function choiceStripSlotCost(stripCount: number, cols: LogicalColumns, w: SubSpan, h: SubSpan): number {
  if (cols === 2) {
    // Outweighs single-photo cropLoss deltas so mobile balancing never squishes a 2–3 panel strip into 2×2.
    return h === 3 ? 0 : 200;
  }
  if (stripCount >= 3) {
    if (w === 4 && h === 2) {
      return 0;
    }
    if (w === 3 && h === 2) {
      return 6;
    }
    if (w === 4 && h === 3) {
      return 12;
    }
    if (w === 3 && h === 3) {
      return 16;
    }
    if (w === 2 && h === 3) {
      return 18;
    }
    if (w === 2 && h === 2) {
      return 22;
    }
    return 30;
  }
  if (w === 3 && h === 2) {
    return 0;
  }
  if (w === 4 && h === 2) {
    return 6;
  }
  if (w === 3 && h === 3) {
    return 12;
  }
  if (w === 2 && h === 3) {
    return 16;
  }
  if (w === 4 && h === 3) {
    return 16;
  }
  if (w === 2 && h === 2) {
    return 18;
  }
  return 30;
}

function candidateSlotCost(
  cand: Pick<CandidateItem, 'proxyItem' | 'stripCount'>,
  cols: LogicalColumns,
  w: SubSpan,
  h: SubSpan,
  layoutVariant: AdLayoutVariant,
): number {
  if (cand.stripCount !== null) {
    return choiceStripSlotCost(cand.stripCount, cols, w, h);
  }
  return itemSlotCost(cand.proxyItem, cols, w, h, layoutVariant);
}

function bestPreferredArea(cand: CandidateItem, cols: LogicalColumns): number {
  if (cand.stripCount !== null) {
    return cand.stripCount >= 3 ? 8 : 6;
  }
  if (cand.proxyItem.image === null) {
    return 4;
  }
  let bestCost = Number.POSITIVE_INFINITY;
  let bestArea = 4;
  for (const [w, h, variant] of CANONICAL_DESKTOP_SLOTS) {
    const cost = itemSlotCost(cand.proxyItem, cols, w, h, variant);
    if (cost < bestCost) {
      bestCost = cost;
      bestArea = w * h;
    }
  }
  return bestArea;
}

// DESIGN.md §4: soft anti-banding tie-breaker against 3+ consecutive identical (w, h) spans on the same y baseline.
function antiBandingPenalty(
  placed: readonly PlacedSlot[],
  x: number,
  y: number,
  w: SubSpan,
  h: SubSpan,
): number {
  let run = 1;
  let leftEdge = x;
  let found = true;
  while (found) {
    found = false;
    for (let i = placed.length - 1; i >= 0; i -= 1) {
      const card = placed[i]!;
      if (card.y === y && card.x + card.w === leftEdge && card.w === w && card.h === h) {
        run += 1;
        leftEdge = card.x;
        found = true;
        break;
      }
    }
  }
  let rightEdge = x + w;
  found = true;
  while (found) {
    found = false;
    for (let i = placed.length - 1; i >= 0; i -= 1) {
      const card = placed[i]!;
      if (card.y === y && card.x === rightEdge && card.w === w && card.h === h) {
        run += 1;
        rightEdge = card.x + card.w;
        found = true;
        break;
      }
    }
  }
  return run >= 3 ? ANTI_BANDING_STEP * (run - 2) : 0;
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

function layoutVariantsForCandidate(
  cand: CandidateItem,
  w: SubSpan,
): readonly AdLayoutVariant[] {
  if (!cand.hasPhoto || cand.stripCount !== null) {
    return ['stacked'];
  }
  if (w === 3) {
    // DESIGN.md §5.2: desktop 1.5×1 supports both horizontal split (portrait) and top-plate stacked (landscape).
    return ['split', 'stacked'];
  }
  return w === 4 ? ['split'] : ['stacked'];
}

function packMobile(candidates: readonly CandidateItem[], squareBottom: boolean): PackResult {
  const columns: [PlacedSlot[], PlacedSlot[]] = [[], []];
  const heights: [number, number] = [0, 0];

  for (const cand of candidates) {
    // DESIGN.md §4: mobile (< 640px) restricts cards to vertical 1× (h=2) and 1.5× (h=3) only.
    const cost2 = candidateSlotCost(cand, 2, 2, 2, 'stacked');
    const cost3 = candidateSlotCost(cand, 2, 2, 3, 'stacked');
    const h: SubSpan = cost3 < cost2 ? 3 : 2;
    const colIndex: 0 | 1 = heights[0] <= heights[1] ? 0 : 1;
    columns[colIndex].push({
      entry: cand.entry,
      index: cand.index,
      x: colIndex * 2,
      y: heights[colIndex],
      w: 2,
      h,
      layoutVariant: 'stacked',
    });
    heights[colIndex] += h;
  }

  if (squareBottom && candidates.length >= 2) {
    let diff = Math.abs(heights[0] - heights[1]);
    let guard = 0;
    while (diff > 0 && guard < 6) {
      guard += 1;
      const shortC: 0 | 1 = heights[0] < heights[1] ? 0 : 1;
      const tallC: 0 | 1 = shortC === 0 ? 1 : 0;

      // Pick the card whose height adjustment introduces the smallest crop-cost increase, breaking ties toward the bottom.
      let stretchIdx = -1;
      let stretchDelta = Number.POSITIVE_INFINITY;
      for (let i = columns[shortC].length - 1; i >= 0; i -= 1) {
        const card = columns[shortC][i]!;
        if (card.h === 2) {
          const cand = candidates[card.index]!;
          const delta =
            candidateSlotCost(cand, 2, 2, 3, 'stacked') -
            candidateSlotCost(cand, 2, 2, 2, 'stacked');
          if (delta < stretchDelta) {
            stretchDelta = delta;
            stretchIdx = i;
          }
        }
      }

      let trimIdx = -1;
      let trimDelta = Number.POSITIVE_INFINITY;
      for (let i = columns[tallC].length - 1; i >= 0; i -= 1) {
        const card = columns[tallC][i]!;
        if (card.h === 3) {
          const cand = candidates[card.index]!;
          const delta =
            candidateSlotCost(cand, 2, 2, 2, 'stacked') -
            candidateSlotCost(cand, 2, 2, 3, 'stacked');
          if (delta < trimDelta) {
            trimDelta = delta;
            trimIdx = i;
          }
        }
      }

      if (stretchIdx !== -1 && (trimIdx === -1 || stretchDelta <= trimDelta)) {
        columns[shortC][stretchIdx]!.h = 3;
        heights[shortC] += 1;
        for (let k = stretchIdx + 1; k < columns[shortC].length; k += 1) {
          columns[shortC][k]!.y += 1;
        }
      } else if (trimIdx !== -1) {
        columns[tallC][trimIdx]!.h = 2;
        heights[tallC] -= 1;
        for (let k = trimIdx + 1; k < columns[tallC].length; k += 1) {
          columns[tallC][k]!.y -= 1;
        }
      } else {
        break;
      }
      diff = Math.abs(heights[0] - heights[1]);
    }
  }

  const placed = finalizePlacements(
    [...columns[0], ...columns[1]].sort((a, b) => a.y - b.y || a.x - b.x),
    2,
  );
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
  initialRemaining: readonly CandidateItem[],
  cols: LogicalColumns,
  targetH: number | null,
  lookahead: number,
  paceWeight: number,
): DesktopPackAttempt | null {
  const subCols = cols * 2;
  const initialSky = new Array<number>(subCols).fill(0);
  const budget = { left: Math.max(400, initialRemaining.length * 6) };

  function solve(
    sky: readonly number[],
    remaining: readonly CandidateItem[],
    placed: readonly PlacedSlot[],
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
    const moves: Array<{
      qi: number;
      w: SubSpan;
      h: SubSpan;
      layoutVariant: AdLayoutVariant;
      score: number;
      nextSky: number[];
    }> = [];

    for (let qi = 0; qi < win; qi += 1) {
      const cand = remaining[qi]!;
      for (const w of allowedW) {
        const hChoices: readonly SubSpan[] =
          w > 2
            ? targetH !== null && minY + 3 === targetH
              ? [2, 3]
              : [2]
            : [2, 3, 4];
        const variants = layoutVariantsForCandidate(cand, w);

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

          let sharedScore = qi * QUEUE_SWAP_PENALTY;
          if (targetH !== null && remainingAreaNeeded !== null) {
            const targetAvg = remainingAreaNeeded / remaining.length;
            sharedScore += Math.abs(w * h - targetAvg) * paceWeight;
          }
          if (w > 2 && h > 2) {
            sharedScore += TAIL_SQUARE_PENALTY;
          }
          sharedScore += antiBandingPenalty(placed, x, minY, w, h);
          sharedScore += (Math.max(...nextSky) - minY) * 0.25;

          for (const layoutVariant of variants) {
            const score = sharedScore + candidateSlotCost(cand, cols, w, h, layoutVariant);
            moves.push({ qi, w, h, layoutVariant, score, nextSky });
          }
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
      const nextPlaced: PlacedSlot[] = [
        ...placed,
        {
          entry: picked.entry,
          index: picked.index,
          x,
          y: minY,
          w: move.w,
          h: move.h,
          layoutVariant: move.layoutVariant,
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

function packSimpleFallback(candidates: readonly CandidateItem[], cols: LogicalColumns): PackResult {
  const subCols = cols * 2;
  const slots: PlacedSlot[] = candidates.map((cand) => ({
    entry: cand.entry,
    index: cand.index,
    x: (cand.index % cols) * 2,
    y: Math.floor(cand.index / cols) * 2,
    w: 2,
    h: 2,
    layoutVariant: 'stacked',
  }));
  const maxH = Math.ceil(candidates.length / cols) * 2;
  const usedArea = slots.length * 4;
  return {
    cols,
    subCols,
    maxH,
    placed: finalizePlacements(slots, cols),
    bottomGapArea: subCols * maxH - usedArea,
    internalHoles: 0,
  };
}

function finalizeDesktopAttempt(attempt: DesktopPackAttempt): PackResult {
  return {
    cols: attempt.cols,
    subCols: attempt.subCols,
    maxH: attempt.maxH,
    placed: finalizePlacements(attempt.placed, attempt.cols),
    bottomGapArea: attempt.bottomGapArea,
    internalHoles: attempt.internalHoles,
  };
}

// DESIGN.md §4: deterministic broadsheet skyline packer with 0 internal holes and best-effort straight bottom edge.
export function packBroadsheet(
  entries: readonly BroadsheetEntry[],
  cols: LogicalColumns,
  squareBottom = true,
): PackResult {
  const subCols = cols * 2;
  if (entries.length === 0) {
    return {
      cols,
      subCols,
      maxH: 0,
      placed: [],
      bottomGapArea: 0,
      internalHoles: 0,
    };
  }

  const candidates = entries.map((entry, index) => toCandidateItem(entry, index));

  if (cols === 2) {
    return packMobile(candidates, squareBottom);
  }

  // Tiny filtered rubrics (N < cols): natural left-aligned placement without stretching across the full sheet.
  if (candidates.length < cols) {
    const tiny = tryDesktopPack(candidates, cols, null, 7, 0);
    return tiny !== null ? finalizeDesktopAttempt(tiny) : packSimpleFallback(candidates, cols);
  }

  if (squareBottom) {
    const prefArea = candidates.reduce((sum, cand) => sum + bestPreferredArea(cand, cols), 0);
    const minH = Math.max(2, Math.ceil((candidates.length * 4) / subCols));
    const maxH = Math.floor((candidates.length * 8) / subCols);
    const rawIdealH = Math.min(maxH, Math.max(minH, Math.round(prefArea / subCols)));
    // Keep one half-row of slack below the strict area ceiling when possible so anti-banding can interlock spans.
    const idealH =
      rawIdealH === maxH && maxH > minH && candidates.length >= cols * 2 ? maxH - 1 : rawIdealH;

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
    // DESIGN.md §4: lookahead 6–8 lets portrait/wide/square photos swap into matching slots before pacing tightens.
    const strategies: ReadonlyArray<readonly [number, number]> = [
      [7, 2.5],
      [8, 6.0],
      [8, 12.0],
    ];

    for (const targetH of heightsToTry) {
      for (const [lookahead, paceWeight] of strategies) {
        const res = tryDesktopPack(candidates, cols, targetH, lookahead, paceWeight);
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
      return finalizeDesktopAttempt(best.result);
    }
  }

  const natural = tryDesktopPack(candidates, cols, null, 7, 0);
  if (natural !== null) {
    return finalizeDesktopAttempt(natural);
  }

  return packSimpleFallback(candidates, cols);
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

const SECOND_LEVEL_TLDS = new Set([
  'co',
  'com',
  'org',
  'net',
  'edu',
  'gov',
  'ac',
  'ne',
  'or',
  'spb',
  'msk',
]);

// DESIGN.md §5.2: normalize shop links to their second-level domain label so subdomains and regional TLDs share one finish.
function extractShopDomainKey(rawUrl: string | null): string | null {
  const link = extractSafeShopLink(rawUrl);
  if (link === null) {
    return null;
  }
  const host = link.host.replace(/\.+$/, '');
  if (host.length === 0) {
    return null;
  }
  if (host.startsWith('[') && host.endsWith(']')) {
    return host;
  }
  const labels = host.split('.').filter((label) => label.length > 0);
  if (labels.length <= 1 || labels.every((label) => /^\d+$/.test(label))) {
    return host;
  }
  const tld = labels[labels.length - 1]!;
  const sld = labels[labels.length - 2]!;
  if (labels.length >= 3 && tld.length === 2 && SECOND_LEVEL_TLDS.has(sld)) {
    return labels[labels.length - 3]!;
  }
  return sld;
}

// DESIGN.md §5.2: derive cosmetic finish from the shop SLD when present (falling back to item.id);
// card spans, split/stacked layout, and photo framing stay strictly photo-driven.
export function deriveAdVisualRecipe(
  item: PublicItemDto,
  w: SubSpan,
  h: SubSpan,
): AdVisualRecipe {
  const domainKey = extractShopDomainKey(item.link);
  const hash = hashString(domainKey !== null ? `domain:${domainKey}:ad` : `${item.id}:ad`);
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
    if (pRoll === 0) {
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
