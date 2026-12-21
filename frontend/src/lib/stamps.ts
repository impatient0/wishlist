// DESIGN.md §5.6: deterministic stamp jitter and 6 procedural SVG alpha-cutout masks (no <filter>, no hex literals).
export interface StampStyle {
  rotationDeg: number;
  dx: number;
  dy: number;
  maskIndex: number;
  maskImage: string;
}

export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildMaskSvgDataUri(variant: number): string {
  let seed = 1337 + variant * 7919;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const holes: string[] = [];

  for (let p = 0; p < 2; p += 1) {
    const cx = (24 + rnd() * 192).toFixed(1);
    const cy = (10 + rnd() * 44).toFixed(1);
    const rx = (5 + rnd() * 8).toFixed(1);
    const ry = (2.5 + rnd() * 4).toFixed(1);
    const rot = ((rnd() - 0.5) * 40).toFixed(0);
    holes.push(
      `<ellipse cx='${cx}' cy='${cy}' rx='${rx}' ry='${ry}' transform='rotate(${rot} ${cx} ${cy})' fill='black' fill-opacity='0.17'/>`,
    );
  }

  for (let k = 0; k < 115; k += 1) {
    const x = (rnd() * 240).toFixed(1);
    const y = (rnd() * 64).toFixed(1);
    const w = (0.9 + rnd() * 2.3).toFixed(1);
    const h = (0.8 + rnd() * 1.8).toFixed(1);
    const rot = (rnd() * 180).toFixed(0);
    const fillOpacity = rnd() > 0.3 ? '1' : '0.53';
    holes.push(
      `<rect x='${x}' y='${y}' width='${w}' height='${h}' transform='rotate(${rot} ${x} ${y})' fill='black' fill-opacity='${fillOpacity}'/>`,
    );
  }

  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='240' height='64' viewBox='0 0 240 64' preserveAspectRatio='none'>` +
    `<defs><mask id='m'><rect width='240' height='64' fill='white'/>${holes.join('')}</mask></defs>` +
    `<rect width='240' height='64' fill='black' mask='url(#m)'/></svg>`;

  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export const STAMP_MASKS: readonly string[] = Array.from({ length: 6 }, (_, variant) =>
  buildMaskSvgDataUri(variant),
);

// DESIGN.md §5.6: deterministic jitter; card-overlay stamps use tighter dx (±6px) and vertical dy (±14px) hand-press drift.
export function getStampStyle(itemId: string, compact = false): StampStyle {
  const h = hashString(`${itemId}:stamp`);
  const sign = h & 1 ? 1 : -1;
  const rotationDeg = Number((sign * (2.6 + ((h >>> 1) % 52) / 10)).toFixed(1));
  const dx = compact ? ((h >>> 8) % 13) - 6 : ((h >>> 8) % 29) - 14;
  const dy = compact ? ((h >>> 14) % 29) - 14 : ((h >>> 14) % 9) - 4;
  const maskIndex = h % STAMP_MASKS.length;
  const maskImage = STAMP_MASKS[maskIndex] ?? STAMP_MASKS[0]!;

  return {
    rotationDeg,
    dx,
    dy,
    maskIndex,
    maskImage,
  };
}
