// Shared JSON Schemas for saved views CRUD, previews, and public views governed by ADRs 0003, 0005, and 0006.
// Every response envelope uses top-level type: 'object' for MCP SDK v2 compatibility (ADR 0005).
import { ISO_CURRENCY_PATTERN } from '../../lib/money.js';
import {
  adminItemSchema,
  moneySchema,
  type AdminItemDto,
  type ItemImageDto,
  type MoneyDto,
} from '../items/schemas.js';

export type ViewSelectionMode = 'dynamic' | 'manual';
export type ReservationStatus = 'available' | 'reserved_by_me' | 'reserved_by_other';

export interface ViewConfigDto {
  id: string;
  slug: string;
  shareUrl: string;
  name: string;
  description: string;
  selectionMode: ViewSelectionMode;
  filterCurrency: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  filterTags: string[];
  includedItemIds: string[];
  excludedItemIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PreviewItemDto extends AdminItemDto {
  convertedPrice: MoneyDto | null;
}

export interface PublicItemDto {
  id: string;
  name: string;
  description: string;
  link: string | null;
  price: MoneyDto | null;
  convertedPrice: MoneyDto | null;
  tags: string[];
  image: ItemImageDto | null;
  reservationStatus: ReservationStatus;
}

export interface PublicViewSummaryDto {
  slug: string;
  name: string;
  description: string;
  filterCurrency: string | null;
  maxPrice: number | null;
  minPrice: number | null;
}

export interface CreateViewBody {
  name: string;
  description?: string;
  selectionMode: ViewSelectionMode;
  filterCurrency?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  filterTags?: string[];
  includedItemIds?: string[];
  excludedItemIds?: string[];
}

export interface UpdateViewBody {
  name?: string;
  description?: string;
  selectionMode?: ViewSelectionMode;
  filterCurrency?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  filterTags?: string[];
  includedItemIds?: string[];
  excludedItemIds?: string[];
}

export interface ViewCurrencyQuery {
  currency?: string;
}

export interface ListViewsResponse {
  views: ViewConfigDto[];
}

export interface ViewResponse {
  view: ViewConfigDto;
}

export interface DeleteViewResponse {
  deleted: true;
  id: string;
}

export interface ViewPreviewResponse {
  view: ViewConfigDto;
  items: PreviewItemDto[];
  fxUpdatedAt: string | null;
}

export interface PublicViewResponse {
  view: PublicViewSummaryDto;
  items: PublicItemDto[];
  displayCurrency: string | null;
  fxUpdatedAt: string | null;
  hasVisitorSession: boolean;
}

export const viewConfigSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'slug',
    'shareUrl',
    'name',
    'description',
    'selectionMode',
    'filterCurrency',
    'minPrice',
    'maxPrice',
    'filterTags',
    'includedItemIds',
    'excludedItemIds',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', minLength: 1 },
    slug: { type: 'string', minLength: 1 },
    shareUrl: { type: 'string', minLength: 1 },
    name: { type: 'string', minLength: 1, maxLength: 120 },
    description: { type: 'string', maxLength: 4000 },
    selectionMode: { type: 'string', enum: ['dynamic', 'manual'] },
    filterCurrency: { type: ['string', 'null'], pattern: ISO_CURRENCY_PATTERN.source },
    minPrice: { type: ['number', 'null'], minimum: 0 },
    maxPrice: { type: ['number', 'null'], minimum: 0 },
    filterTags: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 40 },
    },
    includedItemIds: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
    },
    excludedItemIds: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
    },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
  },
} as const;

// Preview items omit reservation status and visitor data (ADR 0004).
export const previewItemSchema = {
  type: 'object',
  additionalProperties: false,
  required: [...adminItemSchema.required, 'convertedPrice'],
  properties: {
    ...adminItemSchema.properties,
    convertedPrice: { anyOf: [moneySchema, { type: 'null' }] },
  },
} as const;

export const publicItemSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'name',
    'description',
    'link',
    'price',
    'convertedPrice',
    'tags',
    'image',
    'reservationStatus',
  ],
  properties: {
    id: adminItemSchema.properties.id,
    name: adminItemSchema.properties.name,
    description: adminItemSchema.properties.description,
    link: adminItemSchema.properties.link,
    price: adminItemSchema.properties.price,
    convertedPrice: { anyOf: [moneySchema, { type: 'null' }] },
    tags: adminItemSchema.properties.tags,
    image: adminItemSchema.properties.image,
    reservationStatus: {
      type: 'string',
      enum: ['available', 'reserved_by_me', 'reserved_by_other'],
    },
  },
} as const;

export const publicViewSummarySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['slug', 'name', 'description', 'filterCurrency', 'maxPrice', 'minPrice'],
  properties: {
    slug: { type: 'string', minLength: 1 },
    name: { type: 'string', minLength: 1, maxLength: 120 },
    description: { type: 'string', maxLength: 4000 },
    filterCurrency: { type: ['string', 'null'], pattern: ISO_CURRENCY_PATTERN.source },
    maxPrice: { type: ['number', 'null'], minimum: 0 },
    minPrice: { type: ['number', 'null'], minimum: 0 },
  },
} as const;

export const viewIdParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', minLength: 1 },
  },
} as const;

export const viewSlugParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['slug'],
  properties: {
    slug: { type: 'string', minLength: 1 },
  },
} as const;

export const viewCurrencyQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    currency: { type: 'string', minLength: 1 },
  },
} as const;

export const listViewsResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['views'],
  properties: {
    views: {
      type: 'array',
      items: viewConfigSchema,
    },
  },
} as const;

export const viewResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['view'],
  properties: {
    view: viewConfigSchema,
  },
} as const;

export const createViewBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'selectionMode'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 120 },
    description: { type: 'string', maxLength: 4000 },
    selectionMode: { type: 'string', enum: ['dynamic', 'manual'] },
    filterCurrency: { type: ['string', 'null'], pattern: ISO_CURRENCY_PATTERN.source },
    minPrice: { type: ['number', 'null'], minimum: 0 },
    maxPrice: { type: ['number', 'null'], minimum: 0 },
    filterTags: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 40 },
    },
    includedItemIds: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
    },
    excludedItemIds: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
    },
  },
} as const;

export const updateViewBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 120 },
    description: { type: 'string', maxLength: 4000 },
    selectionMode: { type: 'string', enum: ['dynamic', 'manual'] },
    filterCurrency: { type: ['string', 'null'], pattern: ISO_CURRENCY_PATTERN.source },
    minPrice: { type: ['number', 'null'], minimum: 0 },
    maxPrice: { type: ['number', 'null'], minimum: 0 },
    filterTags: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 40 },
    },
    includedItemIds: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
    },
    excludedItemIds: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
    },
  },
} as const;

export const deleteViewResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['deleted', 'id'],
  properties: {
    deleted: { type: 'boolean', const: true },
    id: { type: 'string', minLength: 1 },
  },
} as const;

export const viewPreviewResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['view', 'items', 'fxUpdatedAt'],
  properties: {
    view: viewConfigSchema,
    items: {
      type: 'array',
      items: previewItemSchema,
    },
    fxUpdatedAt: { type: ['string', 'null'] },
  },
} as const;

export const publicViewResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['view', 'items', 'displayCurrency', 'fxUpdatedAt', 'hasVisitorSession'],
  properties: {
    view: publicViewSummarySchema,
    items: {
      type: 'array',
      items: publicItemSchema,
    },
    displayCurrency: { type: ['string', 'null'], pattern: ISO_CURRENCY_PATTERN.source },
    fxUpdatedAt: { type: ['string', 'null'] },
    hasVisitorSession: { type: 'boolean' },
  },
} as const;
