import { existsSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { openDatabase } from '../dist/db/database.js';
import { runMigrations } from '../dist/db/migrate.js';
import { FxRepository } from '../dist/modules/fx/repository.js';
import { FxService } from '../dist/modules/fx/service.js';
import { GroupsRepository } from '../dist/modules/groups/repository.js';
import { ItemsRepository } from '../dist/modules/items/repository.js';
import { ItemsService } from '../dist/modules/items/service.js';
import { ReservationsRepository } from '../dist/modules/reservations/repository.js';
import { createReservationStatusResolver } from '../dist/modules/reservations/service.js';
import { ViewsRepository } from '../dist/modules/views/repository.js';
import { ViewsService } from '../dist/modules/views/service.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DATA_DIR = path.join(REPO_ROOT, '.local', 'demo-data');
// Matches the Vite dev proxy target and default development HOST/PORT bind address (src/config.ts).
const DEFAULT_APP_ORIGIN = 'http://127.0.0.1:3000';
const BASE_TIMESTAMP_MS = Date.parse('2026-12-01T12:00:00.000Z');
const DEMO_VIEW_NAME = 'Layout Packing Demo Showcase';
const DEMO_VIEW_DESCRIPTION =
  'Synthetic framing fixtures covering wide, tall, square, mismatched aspect, uniform/non-uniform background, dark studio, typographic no-photo, and external-URL edge cases.';
const DEMO_FX_RATES = { USD: 1, EUR: 0.92, RUB: 92 };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let bit = 0; bit < 8; bit++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

// Minimal 5x7 uppercase bitmap glyphs so framing orientation labels render deterministically without font deps.
const BITMAP_FONT_5X7 = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function parseHexRgb(hex) {
  const normalized = hex.replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
}

function createCanvas(width, height, bgHex) {
  const bg = parseHexRgb(bgHex);
  const pixels = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const offset = i * 3;
    pixels[offset] = bg[0];
    pixels[offset + 1] = bg[1];
    pixels[offset + 2] = bg[2];
  }

  function setPixel(x, y, rgb) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) {
      return;
    }
    const offset = (iy * width + ix) * 3;
    pixels[offset] = rgb[0];
    pixels[offset + 1] = rgb[1];
    pixels[offset + 2] = rgb[2];
  }

  function fillRect(x, y, w, h, rgb) {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(width, Math.round(x + w));
    const y1 = Math.min(height, Math.round(y + h));
    for (let py = y0; py < y1; py++) {
      let offset = (py * width + x0) * 3;
      for (let px = x0; px < x1; px++) {
        pixels[offset] = rgb[0];
        pixels[offset + 1] = rgb[1];
        pixels[offset + 2] = rgb[2];
        offset += 3;
      }
    }
  }

  function strokeRect(x, y, w, h, thickness, rgb) {
    fillRect(x, y, w, thickness, rgb);
    fillRect(x, y + h - thickness, w, thickness, rgb);
    fillRect(x, y, thickness, h, rgb);
    fillRect(x + w - thickness, y, thickness, h, rgb);
  }

  function fillCircle(cx, cy, radius, rgb) {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius));
    const y1 = Math.min(height - 1, Math.ceil(cy + radius));
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        if (dx * dx + dy * dy <= r2) {
          setPixel(px, py, rgb);
        }
      }
    }
  }

  function fillTriangle(x0, y0, x1, y1, x2, y2, rgb) {
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (area === 0) {
      return;
    }
    const sign = area > 0 ? 1 : -1;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const w0 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) * sign;
        const w1 = ((x2 - x1) * (py - y1) - (px - x1) * (y2 - y1)) * sign;
        const w2 = ((x0 - x2) * (py - y2) - (px - x2) * (y0 - y2)) * sign;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
          setPixel(px, py, rgb);
        }
      }
    }
  }

  function drawCornerBrackets(x, y, w, h, arm, thickness, rgb) {
    // Top-left
    fillRect(x, y, arm, thickness, rgb);
    fillRect(x, y, thickness, arm, rgb);
    // Top-right
    fillRect(x + w - arm, y, arm, thickness, rgb);
    fillRect(x + w - thickness, y, thickness, arm, rgb);
    // Bottom-left
    fillRect(x, y + h - thickness, arm, thickness, rgb);
    fillRect(x, y + h - arm, thickness, arm, rgb);
    // Bottom-right
    fillRect(x + w - arm, y + h - thickness, arm, thickness, rgb);
    fillRect(x + w - thickness, y + h - arm, thickness, arm, rgb);
  }

  function drawRulerTicks(x, y, w, h, step, shortLen, longLen, thickness, rgb) {
    let idx = 0;
    for (let tx = step; tx < w - thickness; tx += step) {
      idx += 1;
      const len = idx % 2 === 0 ? longLen : shortLen;
      fillRect(x + tx, y, thickness, len, rgb);
      fillRect(x + tx, y + h - len, thickness, len, rgb);
    }
    idx = 0;
    for (let ty = step; ty < h - thickness; ty += step) {
      idx += 1;
      const len = idx % 2 === 0 ? longLen : shortLen;
      fillRect(x, y + ty, len, thickness, rgb);
      fillRect(x + w - len, y + ty, len, thickness, rgb);
    }
  }

  function drawDiagonalStripes(stripeA, stripeB, period) {
    const a = parseHexRgb(stripeA);
    const b = parseHexRgb(stripeB);
    for (let py = 0; py < height; py++) {
      let offset = py * width * 3;
      for (let px = 0; px < width; px++) {
        const band = Math.floor((px + py) / period) % 2 === 0;
        const rgb = band ? a : b;
        pixels[offset] = rgb[0];
        pixels[offset + 1] = rgb[1];
        pixels[offset + 2] = rgb[2];
        offset += 3;
      }
    }
  }

  function drawTextCentered(text, cx, cy, scale, rgb) {
    const upper = text.toUpperCase();
    const charW = 5 * scale;
    const gap = scale;
    const totalW = upper.length * charW + Math.max(0, upper.length - 1) * gap;
    const totalH = 7 * scale;
    let cursorX = Math.round(cx - totalW / 2);
    const startY = Math.round(cy - totalH / 2);
    for (const ch of upper) {
      const glyph = BITMAP_FONT_5X7[ch] ?? BITMAP_FONT_5X7[' '];
      for (let row = 0; row < glyph.length; row++) {
        const line = glyph[row];
        for (let col = 0; col < line.length; col++) {
          if (line[col] === '1') {
            fillRect(cursorX + col * scale, startY + row * scale, scale, scale, rgb);
          }
        }
      }
      cursorX += charW + gap;
    }
  }

  function toPngBuffer() {
    const stride = width * 3;
    const raw = Buffer.alloc(height * (1 + stride));
    for (let y = 0; y < height; y++) {
      const rawOffset = y * (1 + stride);
      raw[rawOffset] = 0;
      const srcOffset = y * stride;
      raw.set(pixels.subarray(srcOffset, srcOffset + stride), rawOffset + 1);
    }

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // 8-bit depth
    ihdr[9] = 2; // truecolor RGB
    ihdr[10] = 0; // deflate compression
    ihdr[11] = 0; // adaptive filtering
    ihdr[12] = 0; // no interlacing

    const idat = deflateSync(raw, { level: 6 });
    return Buffer.concat([
      PNG_SIGNATURE,
      makePngChunk('IHDR', ihdr),
      makePngChunk('IDAT', idat),
      makePngChunk('IEND', Buffer.alloc(0)),
    ]);
  }

  return {
    fillRect,
    strokeRect,
    fillCircle,
    fillTriangle,
    drawCornerBrackets,
    drawRulerTicks,
    drawDiagonalStripes,
    drawTextCentered,
    toPngBuffer,
  };
}

function renderFixturePng(spec) {
  const { width, height, fullBleed, backgroundHex, subjectBox, palette, labels } = spec;
  const canvas = createCanvas(width, height, backgroundHex);

  const fillRgb = parseHexRgb(palette.fill);
  const borderRgb = parseHexRgb(palette.border);
  const accentRgb = parseHexRgb(palette.accent);
  const inkRgb = parseHexRgb(palette.ink);
  const bandRgb = parseHexRgb(palette.band);

  if (fullBleed) {
    // Full-bleed fixtures paint stripes, edge ruler ticks, and corner brackets to the outer pixels
    // so edge-sampling flood-fill detectors classify them as non-uniform full-bleed scenes.
    canvas.drawDiagonalStripes(palette.stripeA, palette.stripeB, 36);
    // Subtle cross-band behind subject box for richer editorial texture.
    canvas.fillRect(0, Math.round(height * 0.36), width, 6, accentRgb);
    canvas.fillRect(0, Math.round(height * 0.64), width, 6, accentRgb);
    canvas.strokeRect(0, 0, width, height, 6, borderRgb);
    canvas.drawRulerTicks(0, 0, width, height, 40, 14, 26, 3, inkRgb);
    canvas.drawCornerBrackets(0, 0, width, height, 42, 8, accentRgb);
  }

  // Uniform-background fixtures keep all pixels outside subjectBox strictly equal to backgroundHex.
  const { x, y, w, h } = subjectBox;
  const frameThickness = Math.max(4, Math.min(8, Math.round(Math.min(w, h) * 0.03)));
  const bracketArm = Math.max(20, Math.min(48, Math.round(Math.min(w, h) * 0.2)));
  const tickStep = Math.max(24, Math.min(48, Math.round(Math.min(w, h) * 0.18)));

  canvas.fillRect(x, y, w, h, fillRgb);
  canvas.strokeRect(x, y, w, h, frameThickness, borderRgb);
  canvas.drawRulerTicks(
    x + frameThickness,
    y + frameThickness,
    w - frameThickness * 2,
    h - frameThickness * 2,
    tickStep,
    8,
    16,
    2,
    bandRgb,
  );
  canvas.drawCornerBrackets(x, y, w, h, bracketArm, frameThickness + 2, accentRgb);

  // Top orientation strip + upward triangle arrow inside the subject box.
  const topBandH = Math.max(20, Math.min(34, Math.round(h * 0.12)));
  canvas.fillRect(x + frameThickness, y + frameThickness, w - frameThickness * 2, topBandH, bandRgb);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const arrowSize = Math.max(10, Math.min(18, Math.round(Math.min(w, h) * 0.075)));
  const arrowTopY = y + frameThickness + topBandH + 12;
  if (arrowTopY + arrowSize * 1.4 < cy - 20) {
    canvas.fillTriangle(
      cx,
      arrowTopY,
      cx - arrowSize,
      arrowTopY + arrowSize,
      cx + arrowSize,
      arrowTopY + arrowSize,
      accentRgb,
    );
  }

  // Geometric subject emblem and center crosshair so cropping or off-center shifts are unmistakable.
  const innerSize = Math.max(24, Math.min(72, Math.round(Math.min(w, h) * 0.26)));
  canvas.fillRect(cx - innerSize / 2, cy - 2, innerSize, 4, bandRgb);
  canvas.fillRect(cx - 2, cy - innerSize / 2, 4, innerSize, bandRgb);
  canvas.fillCircle(cx, cy, Math.max(8, Math.round(innerSize * 0.22)), accentRgb);
  canvas.fillCircle(cx, cy, Math.max(4, Math.round(innerSize * 0.1)), inkRgb);

  // Bottom orientation notch bar (asymmetric right marker distinguishes horizontal flips/crops).
  const bottomBarH = Math.max(12, Math.min(20, Math.round(h * 0.06)));
  const bottomBarY = y + h - frameThickness - bottomBarH;
  canvas.fillRect(x + frameThickness, bottomBarY, Math.round((w - frameThickness * 2) * 0.35), bottomBarH, accentRgb);
  canvas.fillRect(
    x + w - frameThickness - Math.max(16, Math.round(w * 0.12)),
    bottomBarY,
    Math.max(16, Math.round(w * 0.12)),
    bottomBarH,
    bandRgb,
  );

  // Bitmap orientation labels rendered directly inside the subject area.
  const maxLabelLen = Math.max(...labels.map((line) => line.length));
  const scaleByW = Math.floor((w - frameThickness * 4 - 12) / (maxLabelLen * 6));
  const scale = Math.max(1, Math.min(3, scaleByW));
  const lineGap = 7 * scale + 6;
  const labelCenterY = cy + Math.round(innerSize * 0.38) + 12;
  const clampedStartY = Math.min(
    labelCenterY,
    bottomBarY - labels.length * lineGap,
  );
  const safeStartY = Math.max(y + frameThickness + topBandH + 8, clampedStartY);
  for (let i = 0; i < labels.length; i++) {
    canvas.drawTextCentered(labels[i], cx, safeStartY + i * lineGap + 3 * scale, scale, inkRgb);
  }

  return canvas.toPngBuffer();
}

const LAYOUT_DEMO_SPECS = [
  {
    key: 'wide-wide-full-bleed',
    category: 'wide-wide-full-bleed',
    name: 'Механическая клавиатура 65%',
    description: 'Компактный алюминиевый корпус с тактильными переключателями и тихим ходом клавиш.',
    link: 'https://example.com/items/keyboard-65',
    price: { amount: 18500, currency: 'RUB' },
    tags: ['desk', 'tech'],
    image: {
      kind: 'upload',
      width: 960,
      height: 540,
      fullBleed: true,
      backgroundHex: '#26394A',
      subjectBox: { x: 110, y: 120, w: 740, h: 300 },
      palette: {
        stripeA: '#26394A',
        stripeB: '#ECE5D5',
        fill: '#B84A39',
        border: '#1A1A1A',
        accent: '#E8B348',
        band: '#1D2933',
        ink: '#F7F3EA',
      },
      labels: ['FULL 16:9', 'WIDE'],
    },
  },
  {
    key: 'wide-wide-uniform-white',
    category: 'wide-wide-uniform-white',
    name: 'Brass Desk Lamp Bar',
    description: 'Minimal horizontal task lamp with warm dimming.',
    link: 'https://example.com/items/brass-desk-lamp-bar',
    price: { amount: 145, currency: 'USD' },
    tags: ['desk', 'craft'],
    image: {
      kind: 'upload',
      width: 960,
      height: 540,
      fullBleed: false,
      backgroundHex: '#FFFFFF',
      subjectBox: { x: 58, y: 160, w: 844, h: 220 },
      palette: {
        fill: '#3F6A4F',
        border: '#18241C',
        accent: '#E5A93C',
        band: '#1B1B1B',
        ink: '#F6F4EE',
      },
      labels: ['16:9 WIDE', 'BG FFFFFF'],
    },
  },
  {
    key: 'tall-tall-full-bleed',
    category: 'tall-tall-full-bleed',
    name: 'Керамический кувшин для фильтра',
    description:
      'Высокий кувшин из плотной каменной массы с матовой светлой глазурью и выраженным носиком для аккуратного пролива горячей воды; хорошо держит тепло на протяжении всей заварки и устойчиво стоит на узкой полке.',
    link: 'https://example.com/items/ceramic-server',
    price: { amount: 6400, currency: 'RUB' },
    tags: ['coffee', 'craft'],
    image: {
      kind: 'upload',
      width: 540,
      height: 810,
      fullBleed: true,
      backgroundHex: '#2B2B2B',
      subjectBox: { x: 100, y: 90, w: 340, h: 630 },
      palette: {
        stripeA: '#C79F56',
        stripeB: '#2A2C2E',
        fill: '#1F5B66',
        border: '#111618',
        accent: '#E07A47',
        band: '#142E33',
        ink: '#F7F3EA',
      },
      labels: ['FULL 2:3', 'TALL'],
    },
  },
  {
    key: 'tall-tall-uniform-white',
    category: 'tall-tall-uniform-white',
    name: 'Hinoki Eau de Parfum 100 ml',
    description: 'Tall dry cedar and cypress flacon with weighted walnut cap for daily autumn wear.',
    link: 'https://example.com/items/hinoki-edp',
    price: { amount: 165, currency: 'EUR' },
    tags: ['scent'],
    image: {
      kind: 'upload',
      width: 540,
      height: 810,
      fullBleed: false,
      backgroundHex: '#FFFFFF',
      subjectBox: { x: 152, y: 49, w: 236, h: 712 },
      palette: {
        fill: '#7A324D',
        border: '#2C111C',
        accent: '#E8C56E',
        band: '#22181C',
        ink: '#FAF5F0',
      },
      labels: ['2:3 TALL', 'BG FFFFFF'],
    },
  },
  {
    key: 'wide-tall-centered',
    category: 'wide-tall-centered',
    name: 'Флакон масла ветивера',
    description: 'Концентрированный парфюмерный экстракт 50 мл.',
    link: 'https://example.com/items/vetiver-oil',
    price: { amount: 8900, currency: 'RUB' },
    tags: ['scent', 'craft'],
    image: {
      kind: 'upload',
      width: 960,
      height: 540,
      fullBleed: false,
      backgroundHex: '#FFFFFF',
      subjectBox: { x: 374, y: 40, w: 212, h: 460 },
      palette: {
        fill: '#274C8C',
        border: '#10203C',
        accent: '#E97C4F',
        band: '#182438',
        ink: '#F6F7FA',
      },
      labels: ['WIDE/TALL', 'CENTER'],
    },
  },
  {
    key: 'wide-tall-off-center',
    category: 'wide-tall-off-center',
    name: 'Titanium Pour-Over Kettle Spout',
    description: 'Precision gooseneck carafe photographed off-center on a bright studio sweep.',
    link: 'https://example.com/items/titanium-kettle',
    price: { amount: 120, currency: 'USD' },
    tags: ['coffee', 'desk'],
    image: {
      kind: 'upload',
      width: 960,
      height: 540,
      fullBleed: false,
      backgroundHex: '#FFFFFF',
      subjectBox: { x: 670, y: 40, w: 212, h: 460 },
      palette: {
        fill: '#C06014',
        border: '#3C1E07',
        accent: '#F4D35E',
        band: '#2C1B10',
        ink: '#FFFBF2',
      },
      labels: ['WIDE/TALL', 'RIGHT'],
    },
  },
  {
    key: 'tall-wide-centered',
    category: 'tall-wide-centered',
    name: 'Вальцованный поднос из дуба',
    description: 'Низкий настольный лоток под часы, ручки и ежедневные мелочи, пропитанный твёрдым маслом.',
    link: 'https://example.com/items/oak-tray',
    price: { amount: 5200, currency: 'RUB' },
    tags: ['desk', 'craft'],
    image: {
      kind: 'upload',
      width: 540,
      height: 810,
      fullBleed: false,
      backgroundHex: '#FFFFFF',
      subjectBox: { x: 32, y: 300, w: 476, h: 210 },
      palette: {
        fill: '#266962',
        border: '#0E2926',
        accent: '#F2B84B',
        band: '#182422',
        ink: '#F4F8F6',
      },
      labels: ['TALL/WIDE', 'CENTER'],
    },
  },
  {
    key: 'square-tall-uniform-white',
    category: 'square-tall-uniform-white',
    name: 'Discovery Vial Set (Cedar & Iris)',
    description: 'Pocket glass atomizer on white catalog background.',
    link: 'https://example.com/items/discovery-vial',
    price: { amount: 42, currency: 'EUR' },
    tags: ['scent'],
    image: {
      kind: 'upload',
      width: 720,
      height: 720,
      fullBleed: false,
      backgroundHex: '#FFFFFF',
      subjectBox: { x: 274, y: 50, w: 172, h: 620 },
      palette: {
        fill: '#2F5485',
        border: '#132238',
        accent: '#F0B64D',
        band: '#1A2433',
        ink: '#F5F7FA',
      },
      labels: ['1:1 TALL', 'VIAL'],
    },
  },
  {
    key: 'square-wide-uniform-white',
    category: 'square-wide-uniform-white',
    name: 'Раздельный свитч-тестер',
    description: 'Анодированная планка на девять механических свитчей с подписанными кейкапами.',
    link: 'https://example.com/items/switch-tester',
    price: { amount: 3400, currency: 'RUB' },
    tags: ['tech', 'desk'],
    image: {
      kind: 'upload',
      width: 720,
      height: 720,
      fullBleed: false,
      backgroundHex: '#FFFFFF',
      subjectBox: { x: 43, y: 266, w: 634, h: 188 },
      palette: {
        fill: '#A8432C',
        border: '#35140C',
        accent: '#F2C14E',
        band: '#241815',
        ink: '#FFF8F3',
      },
      labels: ['1:1 WIDE', 'TESTER'],
    },
  },
  {
    key: 'square-full-bleed',
    category: 'square-full-bleed',
    name: 'Эспрессо-весы с таймером',
    description:
      'Точные влагозащищённые весы с шагом 0,1 г, быстрым откликом при проливе и автоматическим стартом таймера по первой капле; в комплекте термостойкий силиконовый коврик и зарядный кабель USB-C.',
    link: 'https://example.com/items/espresso-scale',
    price: { amount: 78, currency: 'EUR' },
    tags: ['coffee', 'tech'],
    image: {
      kind: 'upload',
      width: 720,
      height: 720,
      fullBleed: true,
      backgroundHex: '#2E3C35',
      subjectBox: { x: 120, y: 120, w: 480, h: 480 },
      palette: {
        stripeA: '#3D5245',
        stripeB: '#E2DCCB',
        fill: '#9E7422',
        border: '#1E180B',
        accent: '#C84630',
        band: '#1E2420',
        ink: '#FAF6EE',
      },
      labels: ['FULL 1:1', 'SCENE'],
    },
  },
  {
    key: 'non-white-grey-uniform-bg',
    category: 'non-white-grey-uniform-bg',
    name: 'Studio Field Recorder',
    description: 'Compact stereo recorder with tactile gain dials and brushed aluminum grille.',
    link: 'https://example.com/items/field-recorder',
    price: { amount: 299, currency: 'USD' },
    tags: ['tech', 'craft'],
    image: {
      kind: 'upload',
      width: 720,
      height: 720,
      fullBleed: false,
      backgroundHex: '#EFEFEF',
      subjectBox: { x: 90, y: 200, w: 540, h: 320 },
      palette: {
        fill: '#2E3B59',
        border: '#121826',
        accent: '#E06D44',
        band: '#1A202E',
        ink: '#F4F6FA',
      },
      labels: ['1:1 BOX', 'BG EFEFEF'],
    },
  },
  {
    key: 'non-white-dark-uniform-bg',
    category: 'non-white-dark-uniform-bg',
    name: 'Анодированный штатив для камеры',
    description: 'Карбоновая дорожная тренога на чёрном фоне.',
    link: 'https://example.com/items/carbon-tripod',
    price: { amount: 11200, currency: 'RUB' },
    tags: ['tech'],
    image: {
      kind: 'upload',
      width: 960,
      height: 540,
      fullBleed: false,
      backgroundHex: '#161616',
      subjectBox: { x: 200, y: 90, w: 560, h: 360 },
      palette: {
        fill: '#E9DFCE',
        border: '#B8A88F',
        accent: '#C84630',
        band: '#2A2520',
        ink: '#1A1815',
      },
      labels: ['16:9 DARK', 'BG 161616'],
    },
  },
  {
    key: 'no-photo',
    category: 'no-photo',
    name: 'Подписка на редкий обжар кофе',
    description:
      'Ежемесячная доставка двух пачек светлой обжарки под фильтр из небольших сезонных лотов Эфиопии и Колумбии с подробной карточкой вкусового профиля, датой обжарки и рекомендацией по помолу.',
    link: null,
    price: { amount: 2400, currency: 'RUB' },
    tags: ['coffee'],
    image: { kind: 'none' },
  },
  {
    key: 'external-url-short-desc',
    category: 'external-url-short-desc',
    name: 'Vegetable-Tanned Desk Mat',
    description: 'Кожаный коврик тёмно-оливкового цвета.',
    link: 'https://example.com/items/leather-desk-mat',
    price: { amount: 85, currency: 'USD' },
    tags: ['desk', 'craft'],
    image: {
      kind: 'url',
      url: 'https://example.com/images/leather-desk-mat.jpg',
    },
  },
  {
    key: 'external-url-long-desc',
    category: 'external-url-long-desc',
    name: 'Фарфоровая воронка ручной работы',
    description:
      'Ручная керамическая воронка V60 из высокотемпературного фарфора с глубокими спиральными рёбрами для равномерной экстракции; подходит для фильтров размера 02, легко моется и долго держит температуру воды во время утреннего пролива.',
    link: 'https://example.com/items/ceramic-dripper',
    price: { amount: 55, currency: 'EUR' },
    tags: ['coffee', 'craft'],
    image: {
      kind: 'url',
      url: 'https://example.com/images/ceramic-dripper.jpg',
    },
  },
];

function canonicalizePath(targetPath) {
  const resolved = path.resolve(targetPath);
  if (existsSync(resolved)) {
    return realpathSync(resolved);
  }
  return resolved;
}

function isSameOrParent(candidate, target) {
  const rel = path.relative(candidate, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function assertSafeDataDir(rawDataDir) {
  if (typeof rawDataDir !== 'string' || rawDataDir.trim().length === 0) {
    throw new Error('dataDir must be a non-empty path');
  }

  const resolved = path.resolve(rawDataDir);
  const canonical = canonicalizePath(resolved);
  const candidates = new Set([resolved, canonical]);
  const repoRootCanonical = canonicalizePath(REPO_ROOT);
  const forbiddenExact = new Set([
    path.parse(resolved).root,
    path.parse(canonical).root,
    path.resolve(tmpdir()),
    canonicalizePath(tmpdir()),
    path.join(REPO_ROOT, 'data'),
    path.join(repoRootCanonical, 'data'),
    path.resolve(process.cwd(), 'data'),
  ]);
  if (process.env.HOME) {
    forbiddenExact.add(path.resolve(process.env.HOME));
    forbiddenExact.add(canonicalizePath(process.env.HOME));
  }

  for (const candidate of candidates) {
    if (forbiddenExact.has(candidate)) {
      throw new Error(`Refusing to reset unsafe dataDir: ${candidate}`);
    }
    if (isSameOrParent(candidate, REPO_ROOT) || isSameOrParent(candidate, repoRootCanonical)) {
      throw new Error(`Refusing to reset repo root or ancestor directory as dataDir: ${candidate}`);
    }
  }

  return resolved;
}

function resetDemoArtifacts(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  for (const entry of ['wishlist.db', 'wishlist.db-wal', 'wishlist.db-shm', 'uploads']) {
    rmSync(path.join(dataDir, entry), { recursive: true, force: true });
  }
}

function shellQuote(value) {
  return /^[A-Za-z0-9._/:=-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

export async function seedLayoutDemo({
  dataDir = DEFAULT_DATA_DIR,
  appOrigin = DEFAULT_APP_ORIGIN,
} = {}) {
  const resolvedDataDir = assertSafeDataDir(dataDir);
  resetDemoArtifacts(resolvedDataDir);

  const dbPath = path.join(resolvedDataDir, 'wishlist.db');
  const uploadsDir = path.join(resolvedDataDir, 'uploads');

  let tick = 0;
  const clock = () => {
    const date = new Date(BASE_TIMESTAMP_MS + tick * 60_000);
    tick += 1;
    return date;
  };

  const noopLogger = { warn() {} };
  const db = openDatabase(dbPath);
  try {
    runMigrations(db, { clock });

    const fxRepository = new FxRepository(db);
    const fxService = new FxService({ repository: fxRepository, providers: [], clock });
    fxRepository.replaceSnapshot('demo-seed', clock().toISOString(), 'USD', DEMO_FX_RATES);

    const reservationsRepository = new ReservationsRepository(db);
    const groupsRepository = new GroupsRepository(db);
    const itemsRepository = new ItemsRepository(db, {
      isItemReserved: (itemId) => reservationsRepository.isItemReserved(itemId),
      countReservedItems: (itemIds) => reservationsRepository.countReservedItems(itemIds),
      groupExists: (groupId) => groupsRepository.exists(groupId),
      clearGroupCoverItemIfMatches: (groupId, itemId, nowIso) =>
        groupsRepository.clearCoverItemIfMatches(groupId, itemId, nowIso),
    });
    const itemsService = new ItemsService({
      repository: itemsRepository,
      clock,
      uploadsDir,
      logger: noopLogger,
    });

    const viewsRepository = new ViewsRepository(db);
    const viewsService = new ViewsService({
      repository: viewsRepository,
      itemsService,
      fxService,
      clock,
      appOrigin,
      reservationStatusResolver: createReservationStatusResolver(reservationsRepository),
    });

    const seededItems = [];
    for (const spec of LAYOUT_DEMO_SPECS) {
      let dto = itemsService.createItem({
        name: spec.name,
        description: spec.description,
        link: spec.link,
        price: spec.price,
        tags: spec.tags,
        imageUrl: spec.image.kind === 'url' ? spec.image.url : null,
      });

      if (spec.image.kind === 'upload') {
        const pngBuffer = renderFixturePng(spec.image);
        dto = await itemsService.uploadItemImage(dto.id, pngBuffer);
      }

      seededItems.push({
        id: dto.id,
        key: spec.key,
        category: spec.category,
        name: dto.name,
        imageKind: spec.image.kind,
        expectedWidth: spec.image.kind === 'upload' ? spec.image.width : null,
        expectedHeight: spec.image.kind === 'upload' ? spec.image.height : null,
        backgroundHex: spec.image.kind === 'upload' ? spec.image.backgroundHex : null,
        fullBleed: spec.image.kind === 'upload' ? spec.image.fullBleed : false,
        subjectBox: spec.image.kind === 'upload' ? spec.image.subjectBox : null,
        descriptionLength: spec.description.length,
        imageUrl: dto.image?.url ?? null,
      });
    }

    const view = viewsService.createView({
      name: DEMO_VIEW_NAME,
      description: DEMO_VIEW_DESCRIPTION,
      selectionMode: 'dynamic',
    });

    const serverCommand = `DATA_DIR=${shellQuote(resolvedDataDir)} FX_REFRESH_INTERVAL_MS=0 npm start`;
    return {
      dataDir: resolvedDataDir,
      dbPath,
      uploadsDir,
      itemCount: seededItems.length,
      items: seededItems,
      view,
      shareUrl: view.shareUrl,
      serverCommand,
    };
  } finally {
    db.close();
  }
}

async function main() {
  const targetDir = process.argv[2] ?? DEFAULT_DATA_DIR;
  const result = await seedLayoutDemo({ dataDir: targetDir });
  process.stdout.write(
    [
      `Seeded layout demo dataset`,
      `  dataDir: ${result.dataDir}`,
      `  items:   ${result.itemCount}`,
      `  view:    ${result.view.name}`,
      `  slug:    ${result.view.slug}`,
      `  start:   ${result.serverCommand}`,
      `  url:     ${result.shareUrl}`,
      '',
    ].join('\n'),
  );
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  main().catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
