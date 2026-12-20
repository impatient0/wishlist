import { randomUUID } from 'node:crypto';
import type { Clock } from '../../lib/clock.js';
import { UnauthorizedError } from '../../lib/errors.js';
import { verifyPassword } from '../../lib/password.js';
import { generateToken, sha256Hex, verifyTokenHash } from '../../lib/tokens.js';
import type { AuthRepository, OwnerSession } from './repository.js';

// ADR 0004: 30-day owner session cookie and login rate limit.
export const OWNER_SESSION_COOKIE_NAME = 'owner_session';
export const OWNER_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const OWNER_SESSION_TTL_MS = OWNER_SESSION_TTL_SECONDS * 1000;
export const OWNER_LOGIN_RATE_LIMIT = {
  max: 10,
  timeWindow: '15 minutes',
} as const;

const BEARER_HEADER_PATTERN = /^Bearer +(\S+)$/i;

export type AuthMethod = 'cookie' | 'bearer';

export type BearerVerificationResult = 'valid' | 'missing' | 'invalid' | 'unconfigured';

export interface CreatedSession {
  token: string;
  expiresAt: string;
}

export interface AuthServiceOptions {
  repository: AuthRepository;
  clock: Clock;
  ownerPasswordHash: string | null;
  apiTokenHash: string | null;
}

export class AuthService {
  private readonly repository: AuthRepository;
  private readonly clock: Clock;
  private readonly ownerPasswordHash: string | null;
  private readonly apiTokenHash: string | null;

  constructor(options: AuthServiceOptions) {
    this.repository = options.repository;
    this.clock = options.clock;
    this.ownerPasswordHash = options.ownerPasswordHash;
    this.apiTokenHash = options.apiTokenHash;
  }

  async login(password: string): Promise<CreatedSession> {
    // Fail closed with generic error so unset hash is indistinguishable from wrong password.
    if (this.ownerPasswordHash === null) {
      throw new UnauthorizedError('Invalid credentials');
    }

    const valid = await verifyPassword(password, this.ownerPasswordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid credentials');
    }

    const now = this.clock();
    const nowIso = now.toISOString();
    this.repository.deleteExpired(nowIso);

    const token = generateToken(32);
    const expiresAt = new Date(now.getTime() + OWNER_SESSION_TTL_MS).toISOString();
    this.repository.create({
      id: randomUUID(),
      tokenHash: sha256Hex(token),
      expiresAt,
      createdAt: nowIso,
    });

    return { token, expiresAt };
  }

  getValidSession(token: string): OwnerSession | null {
    if (token.length === 0) {
      return null;
    }
    return this.repository.findValidByTokenHash(sha256Hex(token), this.clock().toISOString());
  }

  revokeSession(token: string): boolean {
    if (token.length === 0) {
      return false;
    }
    return this.repository.deleteByTokenHash(sha256Hex(token));
  }

  // Reusable static Bearer check for /api/admin/* (401 on fail) and /mcp (503 when unconfigured) per ADRs 0004 & 0005.
  verifyBearerAuthorization(authorizationHeader: string | undefined): BearerVerificationResult {
    if (this.apiTokenHash === null) {
      return 'unconfigured';
    }
    if (authorizationHeader === undefined) {
      return 'missing';
    }
    const match = BEARER_HEADER_PATTERN.exec(authorizationHeader.trim());
    const token = match?.[1];
    if (token === undefined) {
      return 'invalid';
    }
    return verifyTokenHash(token, this.apiTokenHash) ? 'valid' : 'invalid';
  }
}
