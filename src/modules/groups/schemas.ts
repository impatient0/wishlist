// Shared JSON Schemas for mutually exclusive item groups CRUD and DTOs governed by ADR 0009.
// Every response envelope uses top-level type: 'object' for MCP SDK v2 compatibility (ADR 0005).
import { itemImageSchema, type ItemImageDto } from '../items/schemas.js';

// AdminItemGroup wire DTO — NEVER includes reservation status or visitor data (ADR 0004 & ADR 0009).
export interface AdminItemGroupDto {
  id: string;
  name: string;
  description: string;
  coverItemId: string | null;
  coverImage: ItemImageDto | null;
  itemIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateGroupBody {
  name: string;
  description?: string;
  itemIds?: string[];
  coverItemId?: string | null;
  coverImageUrl?: string | null;
}

export interface UpdateGroupBody {
  name?: string;
  description?: string;
  itemIds?: string[];
  coverItemId?: string | null;
  coverImageUrl?: string | null;
}

export interface DeleteGroupResponse {
  deleted: true;
  id: string;
}

export const adminItemGroupSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'name',
    'description',
    'coverItemId',
    'coverImage',
    'itemIds',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', minLength: 1 },
    name: { type: 'string', minLength: 1, maxLength: 120 },
    description: { type: 'string', maxLength: 4000 },
    coverItemId: { type: ['string', 'null'], minLength: 1 },
    coverImage: { anyOf: [itemImageSchema, { type: 'null' }] },
    itemIds: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
    },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
  },
} as const;

export const groupIdParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', minLength: 1 },
  },
} as const;

export const listGroupsResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['groups'],
  properties: {
    groups: {
      type: 'array',
      items: adminItemGroupSchema,
    },
  },
} as const;

export const groupResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['group'],
  properties: {
    group: adminItemGroupSchema,
  },
} as const;

export const createGroupBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 120 },
    description: { type: 'string', maxLength: 4000 },
    itemIds: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
    },
    coverItemId: { type: ['string', 'null'], minLength: 1 },
    coverImageUrl: { type: ['string', 'null'], maxLength: 2048 },
  },
} as const;

export const updateGroupBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 120 },
    description: { type: 'string', maxLength: 4000 },
    itemIds: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
    },
    coverItemId: { type: ['string', 'null'], minLength: 1 },
    coverImageUrl: { type: ['string', 'null'], maxLength: 2048 },
  },
} as const;

export const deleteGroupResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['deleted', 'id'],
  properties: {
    deleted: { type: 'boolean', const: true },
    id: { type: 'string', minLength: 1 },
  },
} as const;
