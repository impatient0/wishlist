// JSON Schemas for /api/public/currencies and /api/admin/currencies routes governed by ADR 0006.

export const publicCurrenciesResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['base', 'updatedAt', 'currencies', 'rates'],
  properties: {
    base: { type: 'string', const: 'USD' },
    updatedAt: { type: ['string', 'null'] },
    currencies: {
      type: 'array',
      items: { type: 'string', pattern: '^[A-Z]{3}$' },
    },
    rates: {
      type: 'object',
      additionalProperties: { type: 'number', exclusiveMinimum: 0 },
    },
  },
} as const;

export const adminCurrenciesResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['base', 'provider', 'updatedAt', 'currencies', 'rates'],
  properties: {
    base: { type: 'string', const: 'USD' },
    provider: { type: ['string', 'null'] },
    updatedAt: { type: ['string', 'null'] },
    currencies: {
      type: 'array',
      items: { type: 'string', pattern: '^[A-Z]{3}$' },
    },
    rates: {
      type: 'object',
      additionalProperties: { type: 'number', exclusiveMinimum: 0 },
    },
  },
} as const;

export const refreshCurrenciesResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['provider', 'updatedAt', 'count'],
  properties: {
    provider: { type: 'string', minLength: 1 },
    updatedAt: { type: 'string', minLength: 1 },
    count: { type: 'integer', minimum: 1 },
  },
} as const;
