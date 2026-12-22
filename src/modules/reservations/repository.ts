import type Database from 'better-sqlite3';
import { AlreadyReservedError, ForbiddenError, UnauthorizedError } from '../../lib/errors.js';

export interface NewVisitorCredentials {
  visitorSessionId: string;
  recoveryTokenHash: string;
  cookieTokenHash: string;
}

export interface ReserveItemInput {
  itemId: string;
  existingCookieTokenHash: string | null;
  nowIso: string;
  // Called synchronously inside BEGIN IMMEDIATE so group exclusivity serializes across views (ADR 0009).
  getGroupMemberIds: (itemId: string) => readonly string[];
  createNewVisitor: () => NewVisitorCredentials;
}

export interface ReserveItemRepoResult {
  createdVisitor: boolean;
  switchedFromItemId?: string;
}

export interface UnreserveItemInput {
  itemId: string;
  cookieTokenHash: string;
  nowIso: string;
}

export interface RotateRecoveryCodeInput {
  cookieTokenHash: string;
  newRecoveryTokenHash: string;
  nowIso: string;
}

export interface RecoverSessionInput {
  recoveryTokenHash: string;
  newCookieTokenHash: string;
  nowIso: string;
}

interface VisitorCookieRow {
  visitor_session_id: string;
}

interface VisitorSessionIdRow {
  id: string;
}

interface ReservationOwnerRow {
  item_id: string;
  visitor_session_id: string;
}

interface CountRow {
  count: number;
}

// Parameterized SQL repository for visitor_sessions, visitor_cookie_tokens, and reservations (ADRs 0002 & 0004).
export class ReservationsRepository {
  constructor(private readonly db: Database.Database) {}

  findVisitorSessionIdByCookieHash(tokenHash: string): string | null {
    const row = this.db
      .prepare(`SELECT visitor_session_id FROM visitor_cookie_tokens WHERE token_hash = ?`)
      .get(tokenHash) as VisitorCookieRow | undefined;
    return row?.visitor_session_id ?? null;
  }

  isItemReserved(itemId: string): boolean {
    const row = this.db
      .prepare(`SELECT 1 AS reserved FROM reservations WHERE item_id = ?`)
      .get(itemId) as { reserved: number } | undefined;
    return row !== undefined;
  }

  // Returns only the aggregate count so owner group conflict checks never read visitor IDs (ADR 0004 & ADR 0009).
  countReservedItems(itemIds: readonly string[]): number {
    if (itemIds.length === 0) {
      return 0;
    }

    const uniqueIds = [...new Set(itemIds)];
    let total = 0;
    const chunkSize = 500;
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const row = this.db
        .prepare(`SELECT COUNT(*) AS count FROM reservations WHERE item_id IN (${placeholders})`)
        .get(...chunk) as CountRow;
      total += row.count;
    }

    return total;
  }

  findReservationsByItemIds(itemIds: readonly string[]): Map<string, string> {
    const ownersByItemId = new Map<string, string>();
    if (itemIds.length === 0) {
      return ownersByItemId;
    }

    const uniqueIds = [...new Set(itemIds)];
    const chunkSize = 500;
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = this.db
        .prepare(
          `SELECT item_id, visitor_session_id
           FROM reservations
           WHERE item_id IN (${placeholders})`,
        )
        .all(...chunk) as ReservationOwnerRow[];
      for (const row of rows) {
        ownersByItemId.set(row.item_id, row.visitor_session_id);
      }
    }

    return ownersByItemId;
  }

  // ADR 0004 & ADR 0009: acquire BEGIN IMMEDIATE lock so group exclusivity and atomic swaps serialize across all views.
  // Returns createdVisitor=true only when a new visitor_sessions row was created during this request.
  reserveItem(input: ReserveItemInput): ReserveItemRepoResult {
    const tx = this.db.transaction((): ReserveItemRepoResult => {
      const existingVisitorId =
        input.existingCookieTokenHash !== null
          ? this.findVisitorSessionIdByCookieHash(input.existingCookieTokenHash)
          : null;

      const rawMemberIds = input.getGroupMemberIds(input.itemId);
      const candidateIds = rawMemberIds.includes(input.itemId)
        ? rawMemberIds
        : [...rawMemberIds, input.itemId];
      const reservationsInGroup = this.findReservationsByItemIds(candidateIds);

      let switchedFromItemId: string | undefined;
      for (const [reservedItemId, ownerSessionId] of reservationsInGroup) {
        if (existingVisitorId === null || ownerSessionId !== existingVisitorId) {
          // Use the generic error message so filtered-out group siblings are never disclosed (ADR 0009).
          throw new AlreadyReservedError('Item is already reserved');
        }
        if (reservedItemId !== input.itemId) {
          switchedFromItemId = reservedItemId;
        }
      }

      if (existingVisitorId !== null) {
        if (reservationsInGroup.has(input.itemId) && switchedFromItemId === undefined) {
          this.touchLastSeen(existingVisitorId, input.nowIso);
          return { createdVisitor: false };
        }

        // ADR 0009: delete the sibling reservation and insert the new option inside the same BEGIN IMMEDIATE transaction.
        if (switchedFromItemId !== undefined) {
          this.db
            .prepare(`DELETE FROM reservations WHERE item_id = ? AND visitor_session_id = ?`)
            .run(switchedFromItemId, existingVisitorId);
        }
        if (!reservationsInGroup.has(input.itemId)) {
          this.db
            .prepare(
              `INSERT INTO reservations (item_id, visitor_session_id, reserved_at)
               VALUES (?, ?, ?)`,
            )
            .run(input.itemId, existingVisitorId, input.nowIso);
        }
        this.touchLastSeen(existingVisitorId, input.nowIso);
        return switchedFromItemId !== undefined
          ? { createdVisitor: false, switchedFromItemId }
          : { createdVisitor: false };
      }

      const newVisitor = input.createNewVisitor();
      this.db
        .prepare(
          `INSERT INTO visitor_sessions (id, recovery_token_hash, created_at, last_seen_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(
          newVisitor.visitorSessionId,
          newVisitor.recoveryTokenHash,
          input.nowIso,
          input.nowIso,
        );
      this.db
        .prepare(
          `INSERT INTO visitor_cookie_tokens (token_hash, visitor_session_id, created_at)
           VALUES (?, ?, ?)`,
        )
        .run(newVisitor.cookieTokenHash, newVisitor.visitorSessionId, input.nowIso);
      this.db
        .prepare(
          `INSERT INTO reservations (item_id, visitor_session_id, reserved_at)
           VALUES (?, ?, ?)`,
        )
        .run(input.itemId, newVisitor.visitorSessionId, input.nowIso);
      return { createdVisitor: true };
    });

    return tx.immediate();
  }

  // ADR 0004: idempotent when unreserved, 403 when claimed by another visitor, 401 when cookie invalid.
  unreserveItem(input: UnreserveItemInput): void {
    const tx = this.db.transaction((): void => {
      const visitorSessionId = this.findVisitorSessionIdByCookieHash(input.cookieTokenHash);
      if (visitorSessionId === null) {
        throw new UnauthorizedError('Invalid visitor session');
      }

      const existingReservation = this.db
        .prepare(`SELECT visitor_session_id FROM reservations WHERE item_id = ?`)
        .get(input.itemId) as VisitorCookieRow | undefined;

      if (existingReservation === undefined) {
        this.touchLastSeen(visitorSessionId, input.nowIso);
        return;
      }

      if (existingReservation.visitor_session_id !== visitorSessionId) {
        throw new ForbiddenError('Item is reserved by another visitor');
      }

      this.db
        .prepare(`DELETE FROM reservations WHERE item_id = ? AND visitor_session_id = ?`)
        .run(input.itemId, visitorSessionId);
      this.touchLastSeen(visitorSessionId, input.nowIso);
    });

    tx.immediate();
  }

  rotateRecoveryCode(input: RotateRecoveryCodeInput): boolean {
    const tx = this.db.transaction((): boolean => {
      const visitorSessionId = this.findVisitorSessionIdByCookieHash(input.cookieTokenHash);
      if (visitorSessionId === null) {
        return false;
      }

      this.db
        .prepare(
          `UPDATE visitor_sessions
           SET recovery_token_hash = ?, last_seen_at = ?
           WHERE id = ?`,
        )
        .run(input.newRecoveryTokenHash, input.nowIso, visitorSessionId);
      return true;
    });

    return tx.immediate();
  }

  // ADR 0004: insert a new cookie token without revoking existing devices so multiple browsers stay synced.
  recoverSession(input: RecoverSessionInput): { reservedCount: number } | null {
    const tx = this.db.transaction((): { reservedCount: number } | null => {
      const session = this.db
        .prepare(`SELECT id FROM visitor_sessions WHERE recovery_token_hash = ?`)
        .get(input.recoveryTokenHash) as VisitorSessionIdRow | undefined;
      if (session === undefined) {
        return null;
      }

      this.db
        .prepare(
          `INSERT INTO visitor_cookie_tokens (token_hash, visitor_session_id, created_at)
           VALUES (?, ?, ?)`,
        )
        .run(input.newCookieTokenHash, session.id, input.nowIso);
      this.touchLastSeen(session.id, input.nowIso);

      const row = this.db
        .prepare(`SELECT COUNT(*) AS count FROM reservations WHERE visitor_session_id = ?`)
        .get(session.id) as CountRow;
      return { reservedCount: row.count };
    });

    return tx.immediate();
  }

  private touchLastSeen(visitorSessionId: string, nowIso: string): void {
    this.db
      .prepare(`UPDATE visitor_sessions SET last_seen_at = ? WHERE id = ?`)
      .run(nowIso, visitorSessionId);
  }
}
