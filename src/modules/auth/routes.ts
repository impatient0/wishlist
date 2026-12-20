import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyPluginAsync } from 'fastify';
import type { AppConfig } from '../../config.js';
import { assertSameOrigin, resolveOwnerAuth } from './middleware.js';
import {
  loginBodySchema,
  loginResponseSchema,
  logoutResponseSchema,
  sessionStatusResponseSchema,
} from './schemas.js';
import {
  OWNER_LOGIN_RATE_LIMIT,
  OWNER_SESSION_COOKIE_NAME,
  OWNER_SESSION_TTL_SECONDS,
  type AuthService,
} from './service.js';

export interface AuthRoutesOptions {
  config: AppConfig;
  authService: AuthService;
}

function buildSessionCookieOptions(
  config: AppConfig,
  includeMaxAge: boolean,
): CookieSerializeOptions {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    ...(includeMaxAge ? { maxAge: OWNER_SESSION_TTL_SECONDS } : {}),
  };
}

// Owner session HTTP routes governed by ADRs 0004 & 0006.
export const registerAuthRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, options) => {
  const { config, authService } = options;

  app.post<{ Body: { password: string } }>(
    '/api/admin/session',
    {
      config: {
        rateLimit: {
          max: OWNER_LOGIN_RATE_LIMIT.max,
          timeWindow: OWNER_LOGIN_RATE_LIMIT.timeWindow,
        },
      },
      schema: {
        body: loginBodySchema,
        response: {
          200: loginResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { token } = await authService.login(request.body.password);
      reply.setCookie(OWNER_SESSION_COOKIE_NAME, token, buildSessionCookieOptions(config, true));
      return { authenticated: true };
    },
  );

  app.get(
    '/api/admin/session',
    {
      schema: {
        response: {
          200: sessionStatusResponseSchema,
        },
      },
    },
    async (request) => {
      const authMethod = resolveOwnerAuth(request, authService);
      return {
        authenticated: authMethod !== null,
        authMethod,
      };
    },
  );

  app.delete(
    '/api/admin/session',
    {
      schema: {
        response: {
          200: logoutResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const cookieToken = request.cookies[OWNER_SESSION_COOKIE_NAME];
      if (cookieToken !== undefined) {
        assertSameOrigin(request, config.appOrigin);
        authService.revokeSession(cookieToken);
      }
      reply.clearCookie(OWNER_SESSION_COOKIE_NAME, buildSessionCookieOptions(config, false));
      return { authenticated: false };
    },
  );
};
