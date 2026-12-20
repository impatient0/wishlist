import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyPluginAsync } from 'fastify';
import type { AppConfig } from '../../config.js';
import {
  recoverVisitorBodySchema,
  recoverVisitorResponseSchema,
  reserveItemParamsSchema,
  reserveItemResponseSchema,
  rotateRecoveryCodeResponseSchema,
  unreserveItemResponseSchema,
  type RecoverVisitorBody,
  type ReserveItemParams,
} from './schemas.js';
import {
  VISITOR_RECOVER_RATE_LIMIT,
  VISITOR_SESSION_COOKIE_NAME,
  VISITOR_SESSION_TTL_SECONDS,
  type ReservationsService,
} from './service.js';

declare module 'fastify' {
  interface FastifyInstance {
    reservationsService: ReservationsService;
  }
}

export interface ReservationRoutesOptions {
  config: AppConfig;
  reservationsService: ReservationsService;
}

function buildVisitorCookieOptions(config: AppConfig): CookieSerializeOptions {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    maxAge: VISITOR_SESSION_TTL_SECONDS,
  };
}

// Public reservation and visitor recovery HTTP routes governed by ADRs 0004 & 0006.
export const registerReservationRoutes: FastifyPluginAsync<ReservationRoutesOptions> = async (
  app,
  options,
) => {
  const { config, reservationsService } = options;

  app.post<{ Params: ReserveItemParams }>(
    '/api/public/views/:slug/items/:itemId/reserve',
    {
      schema: {
        params: reserveItemParamsSchema,
        response: {
          200: reserveItemResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = reservationsService.reserveItem(
        request.params.slug,
        request.params.itemId,
        request.cookies[VISITOR_SESSION_COOKIE_NAME],
      );
      if (result.newCookieToken !== undefined) {
        reply.setCookie(
          VISITOR_SESSION_COOKIE_NAME,
          result.newCookieToken,
          buildVisitorCookieOptions(config),
        );
      }
      return result.body;
    },
  );

  app.delete<{ Params: ReserveItemParams }>(
    '/api/public/views/:slug/items/:itemId/reserve',
    {
      schema: {
        params: reserveItemParamsSchema,
        response: {
          200: unreserveItemResponseSchema,
        },
      },
    },
    async (request) => {
      return reservationsService.unreserveItem(
        request.params.slug,
        request.params.itemId,
        request.cookies[VISITOR_SESSION_COOKIE_NAME],
      );
    },
  );

  app.post(
    '/api/public/visitor/recovery-code',
    {
      schema: {
        response: {
          200: rotateRecoveryCodeResponseSchema,
        },
      },
    },
    async (request) => {
      return reservationsService.rotateRecoveryCode(request.cookies[VISITOR_SESSION_COOKIE_NAME]);
    },
  );

  app.post<{ Body: RecoverVisitorBody }>(
    '/api/public/visitor/recover',
    {
      config: {
        rateLimit: {
          max: VISITOR_RECOVER_RATE_LIMIT.max,
          timeWindow: VISITOR_RECOVER_RATE_LIMIT.timeWindow,
        },
      },
      schema: {
        body: recoverVisitorBodySchema,
        response: {
          200: recoverVisitorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = reservationsService.recoverSession(request.body.recoveryCode);
      reply.setCookie(
        VISITOR_SESSION_COOKIE_NAME,
        result.newCookieToken,
        buildVisitorCookieOptions(config),
      );
      return result.body;
    },
  );
};
