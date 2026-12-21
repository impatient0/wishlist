import { describe, expect, it } from 'vitest';
import fontsCss from './fonts.css?raw';
import fontsTs from './fonts.ts?raw';

interface UnicodeRange {
  start: number;
  end: number;
}

interface FontFaceBlock {
  family: string;
  style: string;
  weight: string;
  display: string;
  src: string;
  unicodeRange: string;
}

const ALLOWED_SUBSETS = ['cyrillic', 'latin-ext', 'latin'] as const;
const FONT_SOURCE_URL_PATTERN =
  /^@fontsource\/(playfair-display|pt-serif|jetbrains-mono)\/files\/\1-(cyrillic|latin-ext|latin)-(\d+)-(normal|italic)\.woff2$/;

const EXPECTED_FACES = [
  'Playfair Display|700|normal',
  'Playfair Display|900|normal',
  'Playfair Display|700|italic',
  'PT Serif|400|normal',
  'PT Serif|700|normal',
  'PT Serif|400|italic',
  'JetBrains Mono|400|normal',
  'JetBrains Mono|700|normal',
];

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function getDescriptor(body: string, name: string): string {
  const match = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+);`, 'i').exec(body);
  return match?.[1]?.trim() ?? '';
}

function parseFontFaces(css: string): FontFaceBlock[] {
  const cleaned = stripCssComments(css);
  const declaredCount = (cleaned.match(/@font-face\b/gi) ?? []).length;
  const blocks: FontFaceBlock[] = [];
  const blockPattern = /@font-face\s*\{([^}]*)\}/gi;
  let match: RegExpExecArray | null;
  while ((match = blockPattern.exec(cleaned)) !== null) {
    const body = match[1] ?? '';
    blocks.push({
      family: getDescriptor(body, 'font-family').replace(/^['"]|['"]$/g, ''),
      style: getDescriptor(body, 'font-style'),
      weight: getDescriptor(body, 'font-weight'),
      display: getDescriptor(body, 'font-display'),
      src: getDescriptor(body, 'src'),
      unicodeRange: getDescriptor(body, 'unicode-range'),
    });
  }
  expect(blocks).toHaveLength(declaredCount);
  return blocks;
}

function parseUnicodeRanges(raw: string): UnicodeRange[] {
  expect(raw.length).toBeGreaterThan(0);
  return raw.split(',').map((token) => {
    const trimmed = token.trim();
    const match = /^U\+([0-9A-Fa-f]{1,6})(?:-([0-9A-Fa-f]{1,6}))?$/.exec(trimmed);
    expect(match, `Invalid unicode-range token: "${trimmed}"`).not.toBeNull();
    const startHex = match?.[1] ?? '';
    const endHex = match?.[2] ?? startHex;
    const start = Number.parseInt(startHex, 16);
    const end = Number.parseInt(endHex, 16);
    expect(end).toBeGreaterThanOrEqual(start);
    return { start, end };
  });
}

function coversCodePoint(ranges: UnicodeRange[], codePoint: number): boolean {
  return ranges.some((range) => codePoint >= range.start && codePoint <= range.end);
}

describe('self-hosted font subsets (ADR 0007, DESIGN.md §3)', () => {
  it('loads fonts exclusively through ./fonts.css without unicode-range-less @fontsource CSS imports', () => {
    expect(fontsTs).toContain("import './fonts.css';");
    expect(fontsTs).not.toMatch(/\bimport\s+['"]@fontsource\//);
  });

  it('declares unicode-range and woff2-only target subsets on every @font-face block', () => {
    const blocks = parseFontFaces(fontsCss);
    expect(blocks).toHaveLength(EXPECTED_FACES.length * ALLOWED_SUBSETS.length);

    const byFace = new Map<string, { subsets: Set<string>; ranges: UnicodeRange[] }>();

    for (const block of blocks) {
      expect(block.display).toBe('swap');
      expect(block.family.length).toBeGreaterThan(0);
      expect(block.style === 'normal' || block.style === 'italic').toBe(true);
      expect(block.weight).toMatch(/^\d+$/);

      const ranges = parseUnicodeRanges(block.unicodeRange);

      const urls = [...block.src.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((m) => m[1] ?? '');
      expect(urls).toHaveLength(1);
      const url = urls[0] ?? '';

      expect(url).not.toMatch(/^(?:https?:)?\/\//i);
      expect(block.src).toContain("format('woff2')");
      expect(block.src).not.toMatch(/format\(['"]?woff['"]?\)/i);
      expect(block.src).not.toMatch(/\.woff(?!2)\b/i);

      const urlMatch = FONT_SOURCE_URL_PATTERN.exec(url);
      expect(urlMatch, `Unexpected font asset URL: "${url}"`).not.toBeNull();
      const subset = urlMatch?.[2] ?? '';
      const weight = urlMatch?.[3] ?? '';
      const style = urlMatch?.[4] ?? '';
      expect(weight).toBe(block.weight);
      expect(style).toBe(block.style);

      if (subset === 'latin-ext') {
        expect(coversCodePoint(ranges, 0x20bd), `${block.family} ${block.weight} ${block.style} latin-ext must cover U+20BD (₽)`).toBe(true);
      }
      if (subset === 'cyrillic') {
        expect(coversCodePoint(ranges, 0x2116), `${block.family} ${block.weight} ${block.style} cyrillic must cover U+2116 (№)`).toBe(true);
      }

      const faceKey = `${block.family}|${block.weight}|${block.style}`;
      const existing = byFace.get(faceKey) ?? { subsets: new Set<string>(), ranges: [] };
      expect(existing.subsets.has(subset), `Duplicate subset ${subset} for ${faceKey}`).toBe(false);
      existing.subsets.add(subset);
      existing.ranges.push(...ranges);
      byFace.set(faceKey, existing);
    }

    expect([...byFace.keys()].sort()).toEqual([...EXPECTED_FACES].sort());

    for (const faceKey of EXPECTED_FACES) {
      const entry = byFace.get(faceKey);
      expect(entry).toBeDefined();
      expect([...(entry?.subsets ?? [])].sort()).toEqual([...ALLOWED_SUBSETS].sort());
      expect(coversCodePoint(entry?.ranges ?? [], 0x20bd), `${faceKey} must cover U+20BD (₽)`).toBe(true);
      expect(coversCodePoint(entry?.ranges ?? [], 0x2116), `${faceKey} must cover U+2116 (№)`).toBe(true);
    }
  });
});
