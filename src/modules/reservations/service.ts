import { randomUUID } from 'node:crypto';
import type { Clock } from '../../lib/clock.js';
import { NotFoundError, UnauthorizedError } from '../../lib/errors.js';
import {
  generateRecoveryCode,
  generateToken,
  hashRecoveryCode,
  normalizeRecoveryCode,
  sha256Hex,
} from '../../lib/tokens.js';
import type { ItemsService } from '../items/service.js';
import type { ReservationStatus } from '../views/schemas.js';
import type {
  ReservationProjection,
  ReservationStatusResolver,
  ViewsService,
} from '../views/service.js';
import type { ReservationsRepository } from './repository.js';
import type {
  RecoverVisitorResponse,
  ReserveItemResponse,
  RotateRecoveryCodeResponse,
  UnreserveItemResponse,
} from './schemas.js';

// ADR 0004: 1-year visitor session cookie and recovery rate limit.
export const VISITOR_SESSION_COOKIE_NAME = 'visitor_session';
export const VISITOR_SESSION_TTL_SECONDS = 365 * 24 * 60 * 60;
export const VISITOR_RECOVER_RATE_LIMIT = {
  max: 10,
  timeWindow: '15 minutes',
} as const;

export interface ReserveItemResult {
  body: ReserveItemResponse;
  newCookieToken?: string;
}

export interface RecoverSessionResult {
  body: RecoverVisitorResponse;
  newCookieToken: string;
}

export interface ReservationsServiceOptions {
  repository: ReservationsRepository;
  viewsService: ViewsService;
  itemsService: ItemsService;
  clock: Clock;
}

function hashOptionalCookie(visitorCookieToken: string | undefined): string | null {
  if (visitorCookieToken === undefined || visitorCookieToken.length === 0) {
    return null;
  }
  return sha256Hex(visitorCookieToken);
}

// Standalone projection resolver injected into ViewsService to keep module wiring acyclic (ADRs 0002, 0004, 0006 & 0009).
export function createReservationStatusResolver(
  repository: ReservationsRepository,
  itemsService: ItemsService,
): ReservationStatusResolver {
  return {
    resolveForItems(
      itemIds: readonly string[],
      visitorCookieToken: string | undefined,
    ): ReservationProjection {
      const cookieTokenHash = hashOptionalCookie(visitorCookieToken);
      const visitorSessionId =
        cookieTokenHash !== null ? repository.findVisitorSessionIdByCookieHash(cookieTokenHash) : null;
      const statusesByItemId = new Map<string, ReservationStatus>();

      if (itemIds.length === 0) {
        return {
          hasVisitorSession: visitorSessionId !== null,
          statusesByItemId,
        };
      }

      // ADR 0009: include all catalog-wide group members (including filtered-out or archived siblings) when resolving status.
      const groupByItemId = itemsService.findGroupIdsByItemIds(itemIds);
      const uniqueGroupIds = new Set(groupByItemId.values());
      const lookupItemIds = new Set(itemIds);
      const groupMembers = new Map<string, string[]>();

      if (uniqueGroupIds.size > 0) {
        const allItemIdsByGroup = itemsService.listAllItemIdsByGroup();
        for (const groupId of uniqueGroupIds) {
          const members = allItemIdsByGroup.get(groupId) ?? [];
          groupMembers.set(groupId, members);
          for (const memberId of members) {
            lookupItemIds.add(memberId);
          }
        }
      }

      const ownersByItemId = repository.findReservationsByItemIds([...lookupItemIds]);
      const groupReservationOwner = new Map<string, string>();
      for (const [groupId, members] of groupMembers) {
        for (const memberId of members) {
          const ownerSessionId = ownersByItemId.get(memberId);
          if (ownerSessionId !== undefined) {
            groupReservationOwner.set(groupId, ownerSessionId);
            break;
          }
        }
      }

      for (const itemId of itemIds) {
        const directOwner = ownersByItemId.get(itemId);
        if (directOwner !== undefined) {
          statusesByItemId.set(
            itemId,
            visitorSessionId !== null && directOwner === visitorSessionId
              ? 'reserved_by_me'
              : 'reserved_by_other',
          );
          continue;
        }

        const groupId = groupByItemId.get(itemId);
        const groupOwner = groupId !== undefined ? groupReservationOwner.get(groupId) : undefined;
        if (groupOwner === undefined) {
          statusesByItemId.set(itemId, 'available');
        } else if (visitorSessionId !== null && groupOwner === visitorSessionId) {
          statusesByItemId.set(itemId, 'reserved_by_me_sibling');
        } else {
          statusesByItemId.set(itemId, 'reserved_by_other');
        }
      }

      return {
        hasVisitorSession: visitorSessionId !== null,
        statusesByItemId,
      };
    },
  };
}

// No-account visitor reservations, cookie lifecycle, and Crockford recovery flows (ADRs 0004, 0006 & 0009).
export class ReservationsService {
  private readonly repository: ReservationsRepository;
  private readonly viewsService: ViewsService;
  private readonly itemsService: ItemsService;
  private readonly clock: Clock;

  constructor(options: ReservationsServiceOptions) {
    this.repository = options.repository;
    this.viewsService = options.viewsService;
    this.itemsService = options.itemsService;
    this.clock = options.clock;
  }

  reserveItem(
    slug: string,
    itemId: string,
    visitorCookieToken: string | undefined,
  ): ReserveItemResult {
    // ADR 0004: verify the target item is currently visible in the requested view before mutating.
    if (!this.viewsService.isItemVisibleInView(slug, itemId)) {
      throw new NotFoundError('Item not found in view');
    }

    const holder: { minted: { recoveryCode: string; cookieToken: string } | null } = {
      minted: null,
    };
    const result = this.repository.reserveItem({
      itemId,
      existingCookieTokenHash: hashOptionalCookie(visitorCookieToken),
      nowIso: this.clock().toISOString(),
      getGroupMemberIds: (targetItemId) => {
        const groupId = this.itemsService.findGroupIdsByItemIds([targetItemId]).get(targetItemId);
        if (groupId === undefined) {
          return [targetItemId];
        }
        return this.itemsService.listItemIdsByGroupId(groupId);
      },
      createNewVisitor: () => {
        const recoveryCode = generateRecoveryCode();
        const cookieToken = generateToken(32);
        holder.minted = { recoveryCode, cookieToken };
        return {
          visitorSessionId: randomUUID(),
          recoveryTokenHash: hashRecoveryCode(recoveryCode),
          cookieTokenHash: sha256Hex(cookieToken),
        };
      },
    });

    if (result.createdVisitor && holder.minted !== null) {
      return {
        body: {
          itemId,
          reservationStatus: 'reserved_by_me',
          recoveryCode: holder.minted.recoveryCode,
        },
        newCookieToken: holder.minted.cookieToken,
      };
    }

    const body: ReserveItemResponse =
      result.switchedFromItemId !== undefined
        ? {
            itemId,
            reservationStatus: 'reserved_by_me',
            switchedFromItemId: result.switchedFromItemId,
          }
        : {
            itemId,
            reservationStatus: 'reserved_by_me',
          };

    return { body };
  }

  unreserveItem(
    slug: string,
    itemId: string,
    visitorCookieToken: string | undefined,
  ): UnreserveItemResponse {
    // ADR 0004: check view membership before session or reservation state to prevent cross-view probing.
    if (!this.viewsService.isItemVisibleInView(slug, itemId)) {
      throw new NotFoundError('Item not found in view');
    }

    const cookieTokenHash = hashOptionalCookie(visitorCookieToken);
    if (cookieTokenHash === null) {
      throw new UnauthorizedError('Visitor session required');
    }

    this.repository.unreserveItem({
      itemId,
      cookieTokenHash,
      nowIso: this.clock().toISOString(),
    });

    return {
      itemId,
      reservationStatus: 'available',
    };
  }

  rotateRecoveryCode(visitorCookieToken: string | undefined): RotateRecoveryCodeResponse {
    const cookieTokenHash = hashOptionalCookie(visitorCookieToken);
    if (cookieTokenHash === null) {
      throw new UnauthorizedError('Visitor session required');
    }

    const recoveryCode = generateRecoveryCode();
    const rotated = this.repository.rotateRecoveryCode({
      cookieTokenHash,
      newRecoveryTokenHash: hashRecoveryCode(recoveryCode),
      nowIso: this.clock().toISOString(),
    });
    if (!rotated) {
      throw new UnauthorizedError('Invalid visitor session');
    }

    return { recoveryCode };
  }

  recoverSession(rawRecoveryCode: string): RecoverSessionResult {
    const normalized = normalizeRecoveryCode(rawRecoveryCode);
    if (normalized.length === 0) {
      throw new NotFoundError('Invalid recovery code');
    }

    const newCookieToken = generateToken(32);
    const result = this.repository.recoverSession({
      recoveryTokenHash: sha256Hex(normalized),
      newCookieTokenHash: sha256Hex(newCookieToken),
      nowIso: this.clock().toISOString(),
    });
    if (result === null) {
      throw new NotFoundError('Invalid recovery code');
    }

    return {
      body: {
        recovered: true,
        reservedCount: result.reservedCount,
      },
      newCookieToken,
    };
  }
}
