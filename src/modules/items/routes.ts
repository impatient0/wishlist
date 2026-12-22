import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { UnsupportedMediaTypeError, ValidationError } from '../../lib/errors.js';
import {
  createItemBodySchema,
  deleteItemQuerySchema,
  deleteItemResponseSchema,
  itemIdParamsSchema,
  itemResponseSchema,
  listItemsQuerySchema,
  listItemsResponseSchema,
  updateItemBodySchema,
  type CreateItemBody,
  type DeleteItemQuery,
  type ListItemsQuery,
  type UpdateItemBody,
} from './schemas.js';
import type { ItemsService } from './service.js';

export interface ItemRoutesOptions {
  itemsService: ItemsService;
}

// Shared multipart "file" reader for item images and group cover uploads (ADRs 0003 & 0009).
export async function readMultipartImageFile(request: FastifyRequest): Promise<Buffer> {
  let uploadedBuffer: Buffer | null = null;
  for await (const part of request.parts()) {
    if (part.type !== 'file') {
      continue;
    }
    if (part.fieldname !== 'file') {
      part.file.resume();
      throw new ValidationError('Image upload must use multipart field "file"');
    }
    uploadedBuffer = await part.toBuffer();
  }

  if (uploadedBuffer === null) {
    throw new ValidationError('Missing multipart file field "file"');
  }

  return uploadedBuffer;
}

// Admin item CRUD, local image uploads, and public image serving routes (ADRs 0003, 0004 & 0006).
export const registerItemRoutes: FastifyPluginAsync<ItemRoutesOptions> = async (app, options) => {
  const { itemsService } = options;

  app.get<{ Querystring: ListItemsQuery }>(
    '/api/admin/items',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        querystring: listItemsQuerySchema,
        response: {
          200: listItemsResponseSchema,
        },
      },
    },
    async (request) => {
      const items = itemsService.listItems(request.query);
      return { items };
    },
  );

  app.post<{ Body: CreateItemBody }>(
    '/api/admin/items',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        body: createItemBodySchema,
        response: {
          201: itemResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const item = itemsService.createItem(request.body);
      return reply.status(201).send({ item });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/admin/items/:id',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: itemIdParamsSchema,
        response: {
          200: itemResponseSchema,
        },
      },
    },
    async (request) => {
      const item = itemsService.getItem(request.params.id);
      return { item };
    },
  );

  app.patch<{ Params: { id: string }; Body: UpdateItemBody }>(
    '/api/admin/items/:id',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: itemIdParamsSchema,
        body: updateItemBodySchema,
        response: {
          200: itemResponseSchema,
        },
      },
    },
    async (request) => {
      const item = await itemsService.updateItem(request.params.id, request.body);
      return { item };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/items/:id/archive',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: itemIdParamsSchema,
        response: {
          200: itemResponseSchema,
        },
      },
    },
    async (request) => {
      const item = itemsService.archiveItem(request.params.id);
      return { item };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/items/:id/restore',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: itemIdParamsSchema,
        response: {
          200: itemResponseSchema,
        },
      },
    },
    async (request) => {
      const item = itemsService.restoreItem(request.params.id);
      return { item };
    },
  );

  app.delete<{ Params: { id: string }; Querystring: DeleteItemQuery }>(
    '/api/admin/items/:id',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: itemIdParamsSchema,
        querystring: deleteItemQuerySchema,
        response: {
          200: deleteItemResponseSchema,
        },
      },
    },
    async (request) => {
      return itemsService.deleteItem(request.params.id, request.query.force === true);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/items/:id/image',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: itemIdParamsSchema,
        response: {
          200: itemResponseSchema,
        },
      },
    },
    async (request) => {
      if (!request.isMultipart()) {
        throw new UnsupportedMediaTypeError('Expected multipart/form-data request');
      }

      // Fail fast on missing item before buffering up to 5 MiB of multipart payload.
      itemsService.getItem(request.params.id);

      const uploadedBuffer = await readMultipartImageFile(request);
      const item = await itemsService.uploadItemImage(request.params.id, uploadedBuffer);
      return { item };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/items/:id/image',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: itemIdParamsSchema,
        response: {
          200: itemResponseSchema,
        },
      },
    },
    async (request) => {
      const item = await itemsService.deleteItemImage(request.params.id);
      return { item };
    },
  );

  // ADR 0003 & ADR 0006: public image serving with strict filename check and anti-sniff/cache headers.
  app.get<{ Params: { filename: string } }>('/uploads/:filename', async (request, reply) => {
    const file = await itemsService.readItemImage(request.params.filename);
    reply.header('Content-Type', file.contentType);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    return reply.send(file.data);
  });
};
