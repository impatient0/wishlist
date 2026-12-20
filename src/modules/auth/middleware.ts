import type { FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { ForbiddenError, UnauthorizedError } from '../../lib/errors.js';
import { OWNER_SESSION_COOKIE_NAME, type AuthMethod, type AuthService } from './service.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

declare module 'fastify' {
  interface FastifyRequest {
    authMethod: AuthMethod | null;
  }

  interface FastifyInstance {
    requireOwnerAuth: preHandlerAsyncHookHandler;
  }
}

export function parseExactOrigin(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function parseRefererOrigin(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

// ADR 0004: state-changing cookie-authenticated requests must match APP_ORIGIN via Origin or fallback Referer.
export function assertSameOrigin(request: FastifyRequest, appOrigin: string): void {
  const originHeader = request.headers.origin;
  if (originHeader !== undefined) {
    if (parseExactOrigin(originHeader) !== appOrigin) {
      throw new ForbiddenError('Origin mismatch');
    }
    return;
  }

  const refererHeader = request.headers.referer;
  if (refererHeader !== undefined && parseRefererOrigin(refererHeader) === appOrigin) {
    return;
  }

  throw new ForbiddenError('Missing or invalid request origin');
}

export function resolveOwnerAuth(
  request: FastifyRequest,
  authService: AuthService,
): AuthMethod | null {
  // Explicit Authorization header takes precedence and never silently falls back to cookie.
  const authorizationHeader = request.headers.authorization;
  if (authorizationHeader !== undefined) {
    return authService.verifyBearerAuthorization(authorizationHeader) === 'valid'
      ? 'bearer'
      : null;
  }

  const cookieToken = request.cookies[OWNER_SESSION_COOKIE_NAME];
  if (cookieToken !== undefined && authService.getValidSession(cookieToken) !== null) {
    return 'cookie';
  }

  return null;
}

export function createRequireOwnerAuth(
  authService: AuthService,
  appOrigin: string,
): preHandlerAsyncHookHandler {
  return async function requireOwnerAuth(request: FastifyRequest): Promise<void> {
    const authMethod = resolveOwnerAuth(request, authService);
    if (authMethod === null) {
      throw new UnauthorizedError('Authentication required');
    }

    if (authMethod === 'cookie' && STATE_CHANGING_METHODS.has(request.method.toUpperCase())) {
      assertSameOrigin(request, appOrigin);
    }

    request.authMethod = authMethod;
  };
}
