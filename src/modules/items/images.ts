import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { NotFoundError, PayloadTooLargeError, UnsupportedMediaTypeError } from '../../lib/errors.js';
import type { ImageContentBoxDto } from './schemas.js';

// ADR 0002 & ADR 0003: disable libvips cache and cap concurrency to stay well within the < 100 MiB RSS budget.
sharp.cache(false);
sharp.concurrency(1);

// ADR 0003: 5 MiB max upload size and strict filename validation pattern.
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const UPLOAD_FILENAME_PATTERN = /^[0-9a-f-]+\.(jpg|png|webp|gif)$/;

export type ImageExtension = 'jpg' | 'png' | 'webp' | 'gif';

export interface DetectedImageFormat {
  extension: ImageExtension;
  contentType: string;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface ImageAnalysisResult {
  bgColor: string | null;
  contentBox: ImageContentBoxDto | null;
}

const ANALYSIS_MAX_EDGE = 128;
const ALPHA_OPAQUE_THRESHOLD = 128;
const UNIFORM_BORDER_RATIO = 0.85;
// Absorbs mild JPEG compression noise (~10 per channel) while separating distinct greys (e.g. #EFEFEF vs #FFFFFF).
const UNIFORM_COLOR_TOLERANCE = 18;
const UNIFORM_COLOR_TOLERANCE_SQ = UNIFORM_COLOR_TOLERANCE * UNIFORM_COLOR_TOLERANCE;
// Distinguishes near-blank smooth gradients (~1-3 Sobel energy) from textured/subject photos (>= 15).
const MIN_MEAN_EDGE_ENERGY = 4.0;
const EDGE_ENERGY_LOW_QUANTILE = 0.05;
const EDGE_ENERGY_HIGH_QUANTILE = 0.95;

function medianChannel(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  if ((values.length & 1) === 1) {
    return values[mid]!;
  }
  return Math.round((values[mid - 1]! + values[mid]!) / 2);
}

function rgbToUpperHex(r: number, g: number, b: number): string {
  const toByteHex = (value: number): string => value.toString(16).padStart(2, '0');
  return `#${toByteHex(r)}${toByteHex(g)}${toByteHex(b)}`.toUpperCase();
}

function colorDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

function normalizeBox(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  width: number,
  height: number,
): ImageContentBoxDto {
  const round4 = (value: number): number => Math.round(value * 10000) / 10000;
  const left = Math.max(0, Math.min(0.9999, round4(minX / width)));
  const top = Math.max(0, Math.min(0.9999, round4(minY / height)));
  const right = Math.max(left + 0.0001, Math.min(1, round4((maxX + 1) / width)));
  const bottom = Math.max(top + 0.0001, Math.min(1, round4((maxY + 1) / height)));
  return { left, top, right, bottom };
}

function collectBorderIndices(width: number, height: number): number[] {
  const indices: number[] = [];
  for (let x = 0; x < width; x++) {
    indices.push(x);
  }
  if (height > 1) {
    const bottomRowOffset = (height - 1) * width;
    for (let x = 0; x < width; x++) {
      indices.push(bottomRowOffset + x);
    }
  }
  if (width > 1) {
    for (let y = 1; y < height - 1; y++) {
      const rowOffset = y * width;
      indices.push(rowOffset);
      indices.push(rowOffset + width - 1);
    }
  } else {
    for (let y = 1; y < height - 1; y++) {
      indices.push(y * width);
    }
  }
  return indices;
}

function floodFillForegroundBox(
  width: number,
  height: number,
  borderIndices: readonly number[],
  isBackground: (pixelIndex: number) => boolean,
): ImageContentBoxDto | null {
  const totalPixels = width * height;
  const visited = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  for (const idx of borderIndices) {
    if (visited[idx] === 0 && isBackground(idx)) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  }

  while (head < tail) {
    const idx = queue[head++]!;
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) {
      const leftIdx = idx - 1;
      if (visited[leftIdx] === 0 && isBackground(leftIdx)) {
        visited[leftIdx] = 1;
        queue[tail++] = leftIdx;
      }
    }
    if (x + 1 < width) {
      const rightIdx = idx + 1;
      if (visited[rightIdx] === 0 && isBackground(rightIdx)) {
        visited[rightIdx] = 1;
        queue[tail++] = rightIdx;
      }
    }
    if (y > 0) {
      const upIdx = idx - width;
      if (visited[upIdx] === 0 && isBackground(upIdx)) {
        visited[upIdx] = 1;
        queue[tail++] = upIdx;
      }
    }
    if (y + 1 < height) {
      const downIdx = idx + width;
      if (visited[downIdx] === 0 && isBackground(downIdx)) {
        visited[downIdx] = 1;
        queue[tail++] = downIdx;
      }
    }
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      if (visited[rowOffset + x] === 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX === -1) {
    return null;
  }

  return normalizeBox(minX, minY, maxX, maxY, width, height);
}

function findQuantileIndex(energy: Float64Array, threshold: number): number {
  let cumulative = 0;
  for (let i = 0; i < energy.length; i++) {
    cumulative += energy[i]!;
    if (cumulative >= threshold) {
      return i;
    }
  }
  return energy.length - 1;
}

function computeSobelFocalBox(data: Buffer, width: number, height: number): ImageContentBoxDto | null {
  if (width < 3 || height < 3) {
    return null;
  }

  const luma = new Float32Array(width * height);
  for (let i = 0; i < luma.length; i++) {
    const p = i * 4;
    // Composite transparent pixels over white so mixed-alpha regions do not inject fake dark edges.
    const alpha = data[p + 3]! / 255;
    const invAlpha = 1 - alpha;
    const r = data[p]! * alpha + 255 * invAlpha;
    const g = data[p + 1]! * alpha + 255 * invAlpha;
    const b = data[p + 2]! * alpha + 255 * invAlpha;
    luma[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  const colEnergy = new Float64Array(width);
  const rowEnergy = new Float64Array(height);
  let totalEnergy = 0;

  for (let y = 1; y < height - 1; y++) {
    const prevRow = (y - 1) * width;
    const currRow = y * width;
    const nextRow = (y + 1) * width;
    for (let x = 1; x < width - 1; x++) {
      const tl = luma[prevRow + x - 1]!;
      const tc = luma[prevRow + x]!;
      const tr = luma[prevRow + x + 1]!;
      const ml = luma[currRow + x - 1]!;
      const mr = luma[currRow + x + 1]!;
      const bl = luma[nextRow + x - 1]!;
      const bc = luma[nextRow + x]!;
      const br = luma[nextRow + x + 1]!;

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const magnitude = Math.hypot(gx, gy);

      colEnergy[x] = colEnergy[x]! + magnitude;
      rowEnergy[y] = rowEnergy[y]! + magnitude;
      totalEnergy += magnitude;
    }
  }

  const interiorCount = (width - 2) * (height - 2);
  if (totalEnergy / interiorCount < MIN_MEAN_EDGE_ENERGY) {
    return null;
  }

  const lowThreshold = totalEnergy * EDGE_ENERGY_LOW_QUANTILE;
  const highThreshold = totalEnergy * EDGE_ENERGY_HIGH_QUANTILE;
  const minX = findQuantileIndex(colEnergy, lowThreshold);
  const maxX = Math.max(minX, findQuantileIndex(colEnergy, highThreshold));
  const minY = findQuantileIndex(rowEnergy, lowThreshold);
  const maxY = Math.max(minY, findQuantileIndex(rowEnergy, highThreshold));

  return normalizeBox(minX, minY, maxX, maxY, width, height);
}

// ADR 0003: EXIF-oriented border-flood uniform background + Sobel focal box analysis via sharp.
// Returns null if sharp fails to decode a corrupted/malformed buffer.
export async function analyzeItemImage(buffer: Buffer): Promise<ImageAnalysisResult | null> {
  let raw: Buffer;
  let width: number;
  let height: number;
  try {
    const decoded = await sharp(buffer, { pages: 1 })
      .rotate()
      .resize(ANALYSIS_MAX_EDGE, ANALYSIS_MAX_EDGE, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    raw = decoded.data;
    width = decoded.info.width;
    height = decoded.info.height;
  } catch {
    return null;
  }

  if (width <= 0 || height <= 0 || raw.length < width * height * 4) {
    return null;
  }

  const borderIndices = collectBorderIndices(width, height);
  let transparentBorderCount = 0;
  const borderR: number[] = [];
  const borderG: number[] = [];
  const borderB: number[] = [];

  for (const idx of borderIndices) {
    const p = idx * 4;
    if (raw[p + 3]! < ALPHA_OPAQUE_THRESHOLD) {
      transparentBorderCount += 1;
    } else {
      borderR.push(raw[p]!);
      borderG.push(raw[p + 1]!);
      borderB.push(raw[p + 2]!);
    }
  }

  // Transparent outer border: flood-fill alpha directly so dark or white cutout subjects stay intact and bgColor never turns black.
  if (transparentBorderCount / borderIndices.length >= UNIFORM_BORDER_RATIO) {
    const contentBox = floodFillForegroundBox(
      width,
      height,
      borderIndices,
      (idx) => raw[idx * 4 + 3]! < ALPHA_OPAQUE_THRESHOLD,
    );
    return { bgColor: null, contentBox };
  }

  if (borderR.length > 0) {
    const medR = medianChannel(borderR);
    const medG = medianChannel(borderG);
    const medB = medianChannel(borderB);

    let matchingBorderCount = 0;
    for (const idx of borderIndices) {
      const p = idx * 4;
      if (
        raw[p + 3]! >= ALPHA_OPAQUE_THRESHOLD &&
        colorDistSq(raw[p]!, raw[p + 1]!, raw[p + 2]!, medR, medG, medB) <= UNIFORM_COLOR_TOLERANCE_SQ
      ) {
        matchingBorderCount += 1;
      }
    }

    if (matchingBorderCount / borderIndices.length >= UNIFORM_BORDER_RATIO) {
      const bgColor = rgbToUpperHex(medR, medG, medB);
      const contentBox = floodFillForegroundBox(
        width,
        height,
        borderIndices,
        (idx) => {
          const p = idx * 4;
          return (
            raw[p + 3]! >= ALPHA_OPAQUE_THRESHOLD &&
            colorDistSq(raw[p]!, raw[p + 1]!, raw[p + 2]!, medR, medG, medB) <=
              UNIFORM_COLOR_TOLERANCE_SQ
          );
        },
      );
      return { bgColor, contentBox };
    }
  }

  return {
    bgColor: null,
    contentBox: computeSobelFocalBox(raw, width, height),
  };
}

const CONTENT_TYPES_BY_EXTENSION: Record<ImageExtension, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function hasBytesAt(buffer: Buffer, offset: number, expected: readonly number[]): boolean {
  if (buffer.length < offset + expected.length) {
    return false;
  }
  for (let i = 0; i < expected.length; i++) {
    if (buffer[offset + i] !== expected[i]) {
      return false;
    }
  }
  return true;
}

// Inspects file magic bytes only; never trusts MIME type or extension headers (ADR 0003).
export function detectImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (hasBytesAt(buffer, 0, [0xff, 0xd8, 0xff])) {
    return { extension: 'jpg', contentType: CONTENT_TYPES_BY_EXTENSION.jpg };
  }

  if (hasBytesAt(buffer, 0, PNG_SIGNATURE)) {
    return { extension: 'png', contentType: CONTENT_TYPES_BY_EXTENSION.png };
  }

  if (
    hasBytesAt(buffer, 0, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
    hasBytesAt(buffer, 0, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  ) {
    return { extension: 'gif', contentType: CONTENT_TYPES_BY_EXTENSION.gif };
  }

  if (
    buffer.length >= 12 &&
    hasBytesAt(buffer, 0, [0x52, 0x49, 0x46, 0x46]) &&
    hasBytesAt(buffer, 8, [0x57, 0x45, 0x42, 0x50])
  ) {
    return { extension: 'webp', contentType: CONTENT_TYPES_BY_EXTENSION.webp };
  }

  return null;
}

function isJpegSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function parseExifOrientation(buffer: Buffer, start: number, end: number): number | null {
  // Exif\0\0 header (6 bytes) + TIFF header (8 bytes) = 14 bytes minimum.
  if (start + 14 > end) {
    return null;
  }
  if (!hasBytesAt(buffer, start, [0x45, 0x78, 0x69, 0x66, 0x00, 0x00])) {
    return null;
  }

  const tiffStart = start + 6;
  let littleEndian: boolean;
  if (buffer[tiffStart] === 0x49 && buffer[tiffStart + 1] === 0x49) {
    littleEndian = true;
  } else if (buffer[tiffStart] === 0x4d && buffer[tiffStart + 1] === 0x4d) {
    littleEndian = false;
  } else {
    return null;
  }

  const readU16 = (pos: number): number =>
    littleEndian ? buffer.readUInt16LE(pos) : buffer.readUInt16BE(pos);
  const readU32 = (pos: number): number =>
    littleEndian ? buffer.readUInt32LE(pos) : buffer.readUInt32BE(pos);

  if (readU16(tiffStart + 2) !== 42) {
    return null;
  }

  const ifd0Offset = readU32(tiffStart + 4);
  const ifdStart = tiffStart + ifd0Offset;
  if (ifd0Offset < 8 || ifdStart + 2 > end) {
    return null;
  }

  const entryCount = readU16(ifdStart);
  for (let i = 0; i < entryCount; i++) {
    const entryOffset = ifdStart + 2 + i * 12;
    if (entryOffset + 12 > end) {
      break;
    }
    const tag = readU16(entryOffset);
    if (tag === 0x0112) {
      const type = readU16(entryOffset + 2);
      const count = readU32(entryOffset + 4);
      if (type === 3 && count === 1) {
        const value = readU16(entryOffset + 8);
        return value >= 1 && value <= 8 ? value : null;
      }
      return null;
    }
  }

  return null;
}

function parsePngDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 24 || !hasBytesAt(buffer, 12, [0x49, 0x48, 0x44, 0x52])) {
    return null;
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseGifDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 10) {
    return null;
  }
  const width = buffer.readUInt16LE(6);
  const height = buffer.readUInt16LE(8);
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseWebpDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 20) {
    return null;
  }

  // VP8 (lossy)
  if (hasBytesAt(buffer, 12, [0x56, 0x50, 0x38, 0x20])) {
    if (buffer.length < 30) {
      return null;
    }
    const isKeyframe = (buffer[20]! & 0x01) === 0;
    if (!isKeyframe || !hasBytesAt(buffer, 23, [0x9d, 0x01, 0x2a])) {
      return null;
    }
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // VP8L (lossless)
  if (hasBytesAt(buffer, 12, [0x56, 0x50, 0x38, 0x4c])) {
    if (buffer.length < 25 || buffer[20] !== 0x2f) {
      return null;
    }
    const bits = buffer.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // VP8X (extended)
  if (hasBytesAt(buffer, 12, [0x56, 0x50, 0x38, 0x58])) {
    if (buffer.length < 30) {
      return null;
    }
    const width = (buffer[24]! | (buffer[25]! << 8) | (buffer[26]! << 16)) + 1;
    const height = (buffer[27]! | (buffer[28]! << 8) | (buffer[29]! << 16)) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }

  return null;
}

function parseJpegDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return null;
  }

  let offset = 2;
  let orientation: number | null = null;

  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      return null;
    }
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset++;
    }
    if (offset >= buffer.length) {
      return null;
    }

    const marker = buffer[offset]!;
    offset++;

    // EOI (0xD9) or SOS (0xDA) ends header metadata scanning.
    if (marker === 0xd9 || marker === 0xda) {
      return null;
    }
    // Standalone markers without length payloads (TEM, RST0..RST7, SOI).
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue;
    }

    if (offset + 2 > buffer.length) {
      return null;
    }
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2) {
      return null;
    }

    const segmentEnd = Math.min(offset + segmentLength, buffer.length);

    if (marker === 0xe1 && orientation === null) {
      orientation = parseExifOrientation(buffer, offset + 2, segmentEnd);
    }

    if (isJpegSofMarker(marker)) {
      if (segmentLength >= 7 && offset + 7 <= buffer.length) {
        const height = buffer.readUInt16BE(offset + 3);
        const width = buffer.readUInt16BE(offset + 5);
        if (width > 0 && height > 0) {
          // EXIF orientations 5..8 rotate the display axes by 90°/270° (ADR 0003).
          if (orientation !== null && orientation >= 5 && orientation <= 8) {
            return { width: height, height: width };
          }
          return { width, height };
        }
      }
      return null;
    }

    offset += segmentLength;
  }

  return null;
}

// Pure-Node pixel dimension parser for JPEG (SOF + EXIF Orientation), PNG (IHDR), GIF, and WebP (ADR 0003).
export function parseImageDimensions(buffer: Buffer): ImageDimensions | null {
  const format = detectImageFormat(buffer);
  if (format === null) {
    return null;
  }

  switch (format.extension) {
    case 'png':
      return parsePngDimensions(buffer);
    case 'gif':
      return parseGifDimensions(buffer);
    case 'webp':
      return parseWebpDimensions(buffer);
    case 'jpg':
      return parseJpegDimensions(buffer);
  }
}

export function getImageContentType(filename: string): string | null {
  const match = UPLOAD_FILENAME_PATTERN.exec(filename);
  const ext = match?.[1] as ImageExtension | undefined;
  return ext !== undefined ? CONTENT_TYPES_BY_EXTENSION[ext] : null;
}

function resolveValidatedUploadPath(uploadsDir: string, filename: string): string | null {
  if (!UPLOAD_FILENAME_PATTERN.test(filename)) {
    return null;
  }
  const baseDir = path.resolve(uploadsDir);
  const resolved = path.resolve(baseDir, filename);
  if (path.dirname(resolved) !== baseDir || path.basename(resolved) !== filename) {
    return null;
  }
  return resolved;
}

function isErrnoCode(err: unknown, code: string): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === code
  );
}

// Writes validated image bytes to a CSPRNG filename atomically via temp file + rename (ADR 0003).
export async function saveUploadedImage(uploadsDir: string, data: Buffer): Promise<string> {
  if (data.length > MAX_IMAGE_BYTES) {
    throw new PayloadTooLargeError(`Image exceeds maximum size of ${MAX_IMAGE_BYTES} bytes`);
  }

  const format = detectImageFormat(data);
  if (format === null) {
    throw new UnsupportedMediaTypeError('Only JPEG, PNG, WebP, and GIF images are supported');
  }

  await mkdir(uploadsDir, { recursive: true });

  const filename = `${randomUUID()}.${format.extension}`;
  const tmpPath = path.join(uploadsDir, `.tmp-${randomUUID()}`);
  const targetPath = path.join(uploadsDir, filename);

  const fileHandle = await open(tmpPath, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL, 0o644);
  try {
    await fileHandle.writeFile(data);
  } catch (err) {
    await fileHandle.close().catch(() => {});
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
  await fileHandle.close();

  try {
    await rename(tmpPath, targetPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }

  return filename;
}

export async function deleteUploadedImage(uploadsDir: string, filename: string): Promise<void> {
  const targetPath = resolveValidatedUploadPath(uploadsDir, filename);
  if (targetPath === null) {
    return;
  }
  try {
    await unlink(targetPath);
  } catch (err) {
    if (!isErrnoCode(err, 'ENOENT')) {
      throw err;
    }
  }
}

export interface StoredImageFile {
  data: Buffer;
  contentType: string;
}

export async function readUploadedImage(
  uploadsDir: string,
  filename: string,
): Promise<StoredImageFile> {
  const targetPath = resolveValidatedUploadPath(uploadsDir, filename);
  const contentType = getImageContentType(filename);
  if (targetPath === null || contentType === null) {
    throw new NotFoundError('Image not found');
  }

  let handle;
  try {
    handle = await open(targetPath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch (err) {
    if (isErrnoCode(err, 'ENOENT') || isErrnoCode(err, 'ELOOP') || isErrnoCode(err, 'ENOTDIR')) {
      throw new NotFoundError('Image not found');
    }
    throw err;
  }

  try {
    const stats = await handle.stat();
    if (!stats.isFile()) {
      throw new NotFoundError('Image not found');
    }
    const data = await handle.readFile();
    return { data, contentType };
  } finally {
    await handle.close();
  }
}
