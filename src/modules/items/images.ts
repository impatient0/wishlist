import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { NotFoundError, PayloadTooLargeError, UnsupportedMediaTypeError } from '../../lib/errors.js';

// ADR 0003: 5 MiB max upload size and strict filename validation pattern.
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const UPLOAD_FILENAME_PATTERN = /^[0-9a-f-]+\.(jpg|png|webp|gif)$/;

export type ImageExtension = 'jpg' | 'png' | 'webp' | 'gif';

export interface DetectedImageFormat {
  extension: ImageExtension;
  contentType: string;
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
