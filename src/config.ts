import path from 'node:path';
import { isValidPasswordHash } from './lib/password.js';
import { SHA256_HEX_PATTERN } from './lib/tokens.js';

export type NodeEnv = 'development' | 'production' | 'test';

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  appOrigin: string;
  ownerPasswordHash: string | null;
  apiTokenHash: string | null;
  fxRefreshIntervalMs: number;
  trustProxy: boolean;
}

const VALID_NODE_ENVS = new Set<NodeEnv>(['development', 'production', 'test']);
const INTEGER_PATTERN = /^\d+$/;
const DEFAULT_FX_REFRESH_INTERVAL_MS = 43_200_000;

function readTrimmed(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key];
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseNodeEnv(env: NodeJS.ProcessEnv): NodeEnv {
  const raw = readTrimmed(env, 'NODE_ENV') ?? 'development';
  if (!VALID_NODE_ENVS.has(raw as NodeEnv)) {
    throw new Error(`Invalid NODE_ENV "${raw}": expected development, production, or test`);
  }
  return raw as NodeEnv;
}

function parseInteger(raw: string, key: string, min: number, max: number): number {
  if (!INTEGER_PATTERN.test(raw)) {
    throw new Error(`Invalid ${key} "${raw}": expected an integer`);
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid ${key} "${raw}": expected integer between ${min} and ${max}`);
  }
  return parsed;
}

function parseBoolean(raw: string, key: string): boolean {
  const normalized = raw.toLowerCase();
  if (normalized === 'true' || normalized === '1') {
    return true;
  }
  if (normalized === 'false' || normalized === '0') {
    return false;
  }
  throw new Error(`Invalid ${key} "${raw}": expected true, false, 1, or 0`);
}

export function parseExactOrigin(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    return null;
  }
  return url.origin;
}

function parseAppOrigin(raw: string): string {
  const origin = parseExactOrigin(raw);
  if (origin === null) {
    throw new Error(
      `Invalid APP_ORIGIN "${raw}": must be a valid http:// or https:// origin without a path, query string, or fragment`,
    );
  }
  return origin;
}

// Loads and validates runtime environment variables defined in ADR 0002.
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = parseNodeEnv(env);
  const isProduction = nodeEnv === 'production';

  const rawPort = readTrimmed(env, 'PORT');
  const port = rawPort !== undefined ? parseInteger(rawPort, 'PORT', 1, 65_535) : 3000;

  const host = readTrimmed(env, 'HOST') ?? (isProduction ? '0.0.0.0' : '127.0.0.1');

  const rawDataDir = readTrimmed(env, 'DATA_DIR') ?? './data';
  const dataDir = path.resolve(rawDataDir);

  const rawDbPath = readTrimmed(env, 'DB_PATH');
  const dbPath =
    rawDbPath === undefined
      ? path.join(dataDir, 'wishlist.db')
      : rawDbPath === ':memory:'
        ? ':memory:'
        : path.resolve(rawDbPath);

  const rawAppOrigin = readTrimmed(env, 'APP_ORIGIN');
  if (isProduction && rawAppOrigin === undefined) {
    throw new Error('APP_ORIGIN is required when NODE_ENV=production');
  }
  const appOrigin = parseAppOrigin(rawAppOrigin ?? 'http://localhost:3000');

  const rawOwnerPasswordHash = readTrimmed(env, 'OWNER_PASSWORD_HASH');
  if (isProduction && rawOwnerPasswordHash === undefined) {
    throw new Error('OWNER_PASSWORD_HASH is required when NODE_ENV=production');
  }
  if (rawOwnerPasswordHash !== undefined && !isValidPasswordHash(rawOwnerPasswordHash)) {
    throw new Error(
      'Invalid OWNER_PASSWORD_HASH: expected scrypt$<saltHex>$<derivedHex> format',
    );
  }

  const rawApiTokenHash = readTrimmed(env, 'API_TOKEN_HASH');
  if (rawApiTokenHash !== undefined && !SHA256_HEX_PATTERN.test(rawApiTokenHash)) {
    throw new Error('Invalid API_TOKEN_HASH: expected a 64-character SHA-256 hex digest');
  }

  const rawFxInterval = readTrimmed(env, 'FX_REFRESH_INTERVAL_MS');
  const fxRefreshIntervalMs =
    rawFxInterval !== undefined
      ? parseInteger(rawFxInterval, 'FX_REFRESH_INTERVAL_MS', 0, Number.MAX_SAFE_INTEGER)
      : DEFAULT_FX_REFRESH_INTERVAL_MS;

  const rawTrustProxy = readTrimmed(env, 'TRUST_PROXY');
  const trustProxy =
    rawTrustProxy !== undefined ? parseBoolean(rawTrustProxy, 'TRUST_PROXY') : isProduction;

  return {
    nodeEnv,
    port,
    host,
    dataDir,
    dbPath,
    appOrigin,
    ownerPasswordHash: rawOwnerPasswordHash ?? null,
    apiTokenHash: rawApiTokenHash !== undefined ? rawApiTokenHash.toLowerCase() : null,
    fxRefreshIntervalMs,
    trustProxy,
  };
}
