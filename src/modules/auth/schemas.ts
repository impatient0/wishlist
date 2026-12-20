// JSON Schemas for /api/admin/session routes governed by ADR 0006.

export const loginBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['password'],
  properties: {
    password: { type: 'string', minLength: 1 },
  },
} as const;

export const loginResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['authenticated'],
  properties: {
    authenticated: { type: 'boolean', const: true },
  },
} as const;

export const sessionStatusResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['authenticated', 'authMethod'],
  properties: {
    authenticated: { type: 'boolean' },
    authMethod: { type: ['string', 'null'], enum: ['cookie', 'bearer', null] },
  },
} as const;

export const logoutResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['authenticated'],
  properties: {
    authenticated: { type: 'boolean', const: false },
  },
} as const;
