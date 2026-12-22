// Shared JSON Schemas for public reservation and visitor recovery routes governed by ADRs 0004, 0005, and 0006.

export interface ReserveItemParams {
  slug: string;
  itemId: string;
}

export interface ReserveItemResponse {
  itemId: string;
  reservationStatus: 'reserved_by_me';
  recoveryCode?: string;
  switchedFromItemId?: string;
}

export interface UnreserveItemResponse {
  itemId: string;
  reservationStatus: 'available';
}

export interface RotateRecoveryCodeResponse {
  recoveryCode: string;
}

export interface RecoverVisitorBody {
  recoveryCode: string;
}

export interface RecoverVisitorResponse {
  recovered: true;
  reservedCount: number;
}

export const reserveItemParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['slug', 'itemId'],
  properties: {
    slug: { type: 'string', minLength: 1 },
    itemId: { type: 'string', minLength: 1 },
  },
} as const;

export const reserveItemResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['itemId', 'reservationStatus'],
  properties: {
    itemId: { type: 'string', minLength: 1 },
    reservationStatus: { type: 'string', const: 'reserved_by_me' },
    recoveryCode: { type: 'string', minLength: 1 },
    switchedFromItemId: { type: 'string', minLength: 1 },
  },
} as const;

export const unreserveItemResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['itemId', 'reservationStatus'],
  properties: {
    itemId: { type: 'string', minLength: 1 },
    reservationStatus: { type: 'string', const: 'available' },
  },
} as const;

export const rotateRecoveryCodeResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['recoveryCode'],
  properties: {
    recoveryCode: { type: 'string', minLength: 1 },
  },
} as const;

export const recoverVisitorBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['recoveryCode'],
  properties: {
    recoveryCode: { type: 'string', minLength: 1, maxLength: 128 },
  },
} as const;

export const recoverVisitorResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['recovered', 'reservedCount'],
  properties: {
    recovered: { type: 'boolean', const: true },
    reservedCount: { type: 'integer', minimum: 0 },
  },
} as const;
