// Shared JSON Schemas for items CRUD and DTOs governed by ADRs 0003, 0005, and 0006.
// Every response envelope uses top-level type: 'object' for MCP SDK v2 compatibility (ADR 0005).
import { ISO_CURRENCY_PATTERN } from '../../lib/money.js';

export interface MoneyDto {
  amount: number;
  currency: string;
}

export const HEX_COLOR_PATTERN = /^#[0-9A-F]{6}$/;

export interface ImageContentBoxDto {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ItemImageDto {
  kind: 'upload' | 'url';
  url: string;
  width: number | null;
  height: number | null;
  bgColor: string | null;
  contentBox: ImageContentBoxDto | null;
}

// AdminItem wire DTO — NEVER includes reservation status or visitor data (ADR 0004).
export interface AdminItemDto {
  id: string;
  name: string;
  description: string;
  link: string | null;
  price: MoneyDto | null;
  tags: string[];
  image: ItemImageDto | null;
  groupId: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListItemsQuery {
  includeArchived?: boolean;
  tag?: string;
  search?: string;
}

export interface CreateItemBody {
  name: string;
  description?: string;
  link?: string | null;
  price?: MoneyDto | null;
  tags?: string[];
  imageUrl?: string | null;
  groupId?: string | null;
}

export interface UpdateItemBody {
  name?: string;
  description?: string;
  link?: string | null;
  price?: MoneyDto | null;
  tags?: string[];
  imageUrl?: string | null;
  groupId?: string | null;
}

export interface DeleteItemQuery {
  force?: boolean;
}

export interface DeleteItemResponse {
  deleted: true;
  id: string;
}

export const moneySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['amount', 'currency'],
  properties: {
    amount: { type: 'number', minimum: 0 },
    currency: { type: 'string', pattern: ISO_CURRENCY_PATTERN.source },
  },
} as const;

// ADR 0003 & ADR 0006: normalized [0, 1] framing box in EXIF-oriented display space.
export const imageContentBoxSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['left', 'top', 'right', 'bottom'],
  properties: {
    left: { type: 'number', minimum: 0, exclusiveMaximum: 1 },
    top: { type: 'number', minimum: 0, exclusiveMaximum: 1 },
    right: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
    bottom: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
  },
} as const;

// ADR 0003 & ADR 0006: width/height are nullable positive integers; bgColor/contentBox are nullable framing metadata persisted on local uploads.
export const itemImageSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'url', 'width', 'height', 'bgColor', 'contentBox'],
  properties: {
    kind: { type: 'string', enum: ['upload', 'url'] },
    url: { type: 'string', minLength: 1 },
    width: { type: ['integer', 'null'], minimum: 1 },
    height: { type: ['integer', 'null'], minimum: 1 },
    bgColor: { type: ['string', 'null'], pattern: HEX_COLOR_PATTERN.source },
    contentBox: { anyOf: [imageContentBoxSchema, { type: 'null' }] },
  },
} as const;

export const adminItemSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'name',
    'description',
    'link',
    'price',
    'tags',
    'image',
    'groupId',
    'archivedAt',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', minLength: 1 },
    name: { type: 'string', minLength: 1, maxLength: 200 },
    description: { type: 'string', maxLength: 4000 },
    link: { type: ['string', 'null'], maxLength: 2048 },
    price: { anyOf: [moneySchema, { type: 'null' }] },
    tags: {
      type: 'array',
      maxItems: 20,
      items: { type: 'string', minLength: 1, maxLength: 40 },
    },
    image: { anyOf: [itemImageSchema, { type: 'null' }] },
    groupId: { type: ['string', 'null'], minLength: 1 },
    archivedAt: { type: ['string', 'null'] },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
  },
} as const;

export const itemIdParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', minLength: 1 },
  },
} as const;

export const listItemsQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    includeArchived: { type: 'boolean' },
    tag: { type: 'string', minLength: 1, maxLength: 40 },
    search: { type: 'string', maxLength: 200 },
  },
} as const;

export const listItemsResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: adminItemSchema,
    },
  },
} as const;

export const itemResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['item'],
  properties: {
    item: adminItemSchema,
  },
} as const;

export const createItemBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 200 },
    description: { type: 'string', maxLength: 4000 },
    link: { type: ['string', 'null'], maxLength: 2048 },
    price: { anyOf: [moneySchema, { type: 'null' }] },
    tags: {
      type: 'array',
      maxItems: 20,
      items: { type: 'string', minLength: 1, maxLength: 40 },
    },
    imageUrl: { type: ['string', 'null'], maxLength: 2048 },
    groupId: { type: ['string', 'null'], minLength: 1 },
  },
} as const;

export const updateItemBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 200 },
    description: { type: 'string', maxLength: 4000 },
    link: { type: ['string', 'null'], maxLength: 2048 },
    price: { anyOf: [moneySchema, { type: 'null' }] },
    tags: {
      type: 'array',
      maxItems: 20,
      items: { type: 'string', minLength: 1, maxLength: 40 },
    },
    imageUrl: { type: ['string', 'null'], maxLength: 2048 },
    groupId: { type: ['string', 'null'], minLength: 1 },
  },
} as const;

export const deleteItemQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    force: { type: 'boolean' },
  },
} as const;

export const deleteItemResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['deleted', 'id'],
  properties: {
    deleted: { type: 'boolean', const: true },
    id: { type: 'string', minLength: 1 },
  },
} as const;
