import type Database from 'better-sqlite3';

export interface OwnerSession {
  id: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
}

interface OwnerSessionRow {
  id: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

function mapRow(row: OwnerSessionRow): OwnerSession {
  return {
    id: row.id,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

// Parameterized SQL repository for owner_sessions (ADRs 0002 & 0004).
export class AuthRepository {
  constructor(private readonly db: Database.Database) {}

  create(session: OwnerSession): void {
    this.db
      .prepare(
        `INSERT INTO owner_sessions (id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(session.id, session.tokenHash, session.expiresAt, session.createdAt);
  }

  findValidByTokenHash(tokenHash: string, nowIso: string): OwnerSession | null {
    const row = this.db
      .prepare(
        `SELECT id, token_hash, expires_at, created_at
         FROM owner_sessions
         WHERE token_hash = ? AND expires_at > ?`,
      )
      .get(tokenHash, nowIso) as OwnerSessionRow | undefined;

    return row !== undefined ? mapRow(row) : null;
  }

  deleteByTokenHash(tokenHash: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM owner_sessions WHERE token_hash = ?`)
      .run(tokenHash);
    return result.changes > 0;
  }

  deleteExpired(nowIso: string): number {
    const result = this.db
      .prepare(`DELETE FROM owner_sessions WHERE expires_at <= ?`)
      .run(nowIso);
    return result.changes;
  }
}
