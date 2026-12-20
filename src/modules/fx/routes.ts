import type { FastifyPluginAsync } from 'fastify';
import {
  adminCurrenciesResponseSchema,
  publicCurrenciesResponseSchema,
  refreshCurrenciesResponseSchema,
} from './schemas.js';
import type { FxService } from './service.js';

declare module 'fastify' {
  interface FastifyInstance {
    fxService: FxService;
  }
}

export interface FxRoutesOptions {
  fxService: FxService;
}

// Currency and FX HTTP routes governed by ADR 0006.
export const registerFxRoutes: FastifyPluginAsync<FxRoutesOptions> = async (app, options) => {
  const { fxService } = options;

  app.get(
    '/api/public/currencies',
    {
      schema: {
        response: {
          200: publicCurrenciesResponseSchema,
        },
      },
    },
    async () => {
      return fxService.getPublicCurrencies();
    },
  );

  app.get(
    '/api/admin/currencies',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        response: {
          200: adminCurrenciesResponseSchema,
        },
      },
    },
    async () => {
      return fxService.getAdminCurrencies();
    },
  );

  app.post(
    '/api/admin/currencies/refresh',
    {
      preHandler: app.requireOwnerAuth,
      schema: {
        response: {
          200: refreshCurrenciesResponseSchema,
        },
      },
    },
    async () => {
      return fxService.refresh();
    },
  );
};
