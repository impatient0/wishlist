import type { FastifyPluginAsync } from 'fastify';
import {
  createViewBodySchema,
  deleteViewResponseSchema,
  listViewsResponseSchema,
  publicViewResponseSchema,
  updateViewBodySchema,
  viewCurrencyQuerySchema,
  viewIdParamsSchema,
  viewPreviewResponseSchema,
  viewResponseSchema,
  viewSlugParamsSchema,
  type CreateViewBody,
  type UpdateViewBody,
  type ViewCurrencyQuery,
} from './schemas.js';
import type { ViewsService } from './service.js';

// Cookie name governed by ADR 0004 (shared with reservations module in Slice 6).
const VISITOR_SESSION_COOKIE_NAME = 'visitor_session';

declare module 'fastify' {
  interface FastifyInstance {
    viewsService: ViewsService;
  }
}

export interface ViewRoutesOptions {
  viewsService: ViewsService;
}

// Saved views admin CRUD, preview, and unguessable public view read routes (ADRs 0003, 0004 & 0006).
export const registerViewRoutes: FastifyPluginAsync<ViewRoutesOptions> = async (app, options) => {
  const { viewsService } = options;

  app.get(
    '/api/admin/views',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        response: {
          200: listViewsResponseSchema,
        },
      },
    },
    async () => {
      return { views: viewsService.listViews() };
    },
  );

  app.post<{ Body: CreateViewBody }>(
    '/api/admin/views',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        body: createViewBodySchema,
        response: {
          201: viewResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const view = viewsService.createView(request.body);
      return reply.status(201).send({ view });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/admin/views/:id',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: viewIdParamsSchema,
        response: {
          200: viewResponseSchema,
        },
      },
    },
    async (request) => {
      return { view: viewsService.getView(request.params.id) };
    },
  );

  app.patch<{ Params: { id: string }; Body: UpdateViewBody }>(
    '/api/admin/views/:id',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: viewIdParamsSchema,
        body: updateViewBodySchema,
        response: {
          200: viewResponseSchema,
        },
      },
    },
    async (request) => {
      return { view: viewsService.updateView(request.params.id, request.body) };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/views/:id',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: viewIdParamsSchema,
        response: {
          200: deleteViewResponseSchema,
        },
      },
    },
    async (request) => {
      return viewsService.deleteView(request.params.id);
    },
  );

  app.get<{ Params: { id: string }; Querystring: ViewCurrencyQuery }>(
    '/api/admin/views/:id/preview',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        params: viewIdParamsSchema,
        querystring: viewCurrencyQuerySchema,
        response: {
          200: viewPreviewResponseSchema,
        },
      },
    },
    async (request) => {
      return viewsService.previewView(request.params.id, request.query);
    },
  );

  app.get<{ Params: { slug: string }; Querystring: ViewCurrencyQuery }>(
    '/api/public/views/:slug',
    {
      schema: {
        params: viewSlugParamsSchema,
        querystring: viewCurrencyQuerySchema,
        response: {
          200: publicViewResponseSchema,
        },
      },
    },
    async (request) => {
      const visitorCookieToken = request.cookies[VISITOR_SESSION_COOKIE_NAME];
      return viewsService.getPublicView(request.params.slug, request.query, visitorCookieToken);
    },
  );
};
