import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import type Database from 'better-sqlite3';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { AppConfig } from './config.js';
import type { Clock } from './lib/clock.js';
import {
  AppError,
  ERROR_STATUS_CODES,
  InternalError,
  NotFoundError,
  PayloadTooLargeError,
  RateLimitedError,
  UnsupportedMediaTypeError,
  ValidationError,
} from './lib/errors.js';
import { createRequireOwnerAuth } from './modules/auth/middleware.js';
import { AuthRepository } from './modules/auth/repository.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { AuthService } from './modules/auth/service.js';
import {
  createCbrProvider,
  createOpenErApiProvider,
  type FxFetch,
} from './modules/fx/providers.js';
import { FxRepository } from './modules/fx/repository.js';
import { registerFxRoutes } from './modules/fx/routes.js';
import { FxService } from './modules/fx/service.js';
import { GroupsRepository } from './modules/groups/repository.js';
import { registerGroupRoutes } from './modules/groups/routes.js';
import { GroupsService } from './modules/groups/service.js';
import { MAX_IMAGE_BYTES } from './modules/items/images.js';
import { ItemsRepository } from './modules/items/repository.js';
import { registerItemRoutes } from './modules/items/routes.js';
import { ItemsService } from './modules/items/service.js';
import { registerMcpRoutes } from './modules/mcp/routes.js';
import { ReservationsRepository } from './modules/reservations/repository.js';
import { registerReservationRoutes } from './modules/reservations/routes.js';
import {
  createReservationStatusResolver,
  ReservationsService,
} from './modules/reservations/service.js';
import { ViewsRepository } from './modules/views/repository.js';
import { registerViewRoutes } from './modules/views/routes.js';
import { ViewsService } from './modules/views/service.js';

export interface ServerOptions {
  config: AppConfig;
  db: Database.Database;
  clock: Clock;
  // Defaults to global fetch in production; injected in tests for zero live network calls (ADR 0002).
  fxFetch?: FxFetch;
  // Defaults to ../frontend/dist relative to dist/server.js in production; tests may override with a temp fixture (ADR 0007).
  frontendDistDir?: string;
  logger?: boolean;
}

const DEFAULT_FRONTEND_DIST_DIR = fileURLToPath(new URL('../frontend/dist', import.meta.url));

function isValidationError(error: FastifyError): boolean {
  return (
    Array.isArray(error.validation) ||
    error.code === 'FST_ERR_VALIDATION' ||
    error.code === 'FST_ERR_CTP_INVALID_JSON_BODY' ||
    error.code === 'FST_ERR_CTP_EMPTY_JSON_BODY'
  );
}

function sendAppError(reply: FastifyReply, error: AppError) {
  return reply.status(error.statusCode).send(error.toResponseBody());
}

function getPathname(rawUrl: string): string {
  const queryIndex = rawUrl.indexOf('?');
  return queryIndex === -1 ? rawUrl : rawUrl.slice(0, queryIndex);
}

function requiresPrivacyHeaders(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/v' ||
    pathname.startsWith('/v/') ||
    pathname === '/api/public/views' ||
    pathname.startsWith('/api/public/views/')
  );
}

function isAdminShellPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

export async function buildServer(options: ServerOptions): Promise<FastifyInstance> {
  const { config } = options;

  const app = Fastify({
    trustProxy: config.trustProxy,
    logger: options.logger ?? config.nodeEnv !== 'test',
  });

  await app.register(cookie);

  // Enforce 5 MiB single-file limit for local item image uploads (ADR 0003 & ADR 0006).
  await app.register(multipart, {
    throwFileSizeLimit: true,
    limits: {
      fileSize: MAX_IMAGE_BYTES,
      files: 1,
    },
  });

  // Per-route rate limiting only so unrelated routes stay unrestricted (ADR 0004).
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) =>
      new RateLimitedError(`Rate limit exceeded, retry in ${context.after}`),
  });

  const { clock } = options;
  const authRepository = new AuthRepository(options.db);
  const authService = new AuthService({
    repository: authRepository,
    clock,
    ownerPasswordHash: config.ownerPasswordHash,
    apiTokenHash: config.apiTokenHash,
  });
  const requireOwnerAuth = createRequireOwnerAuth(authService, config.appOrigin);
  app.decorate('requireOwnerAuth', requireOwnerAuth);

  const fxFetch = options.fxFetch ?? fetch;
  const fxRepository = new FxRepository(options.db);
  const fxService = new FxService({
    repository: fxRepository,
    providers: [createOpenErApiProvider(fxFetch), createCbrProvider(fxFetch)],
    clock,
  });
  app.decorate('fxService', fxService);

  const reservationsRepository = new ReservationsRepository(options.db);

  const uploadsDir = path.join(config.dataDir, 'uploads');
  const groupsRepository = new GroupsRepository(options.db);
  const itemsRepository = new ItemsRepository(options.db, {
    isItemReserved: (itemId) => reservationsRepository.isItemReserved(itemId),
    countReservedItems: (itemIds) => reservationsRepository.countReservedItems(itemIds),
    groupExists: (groupId) => groupsRepository.exists(groupId),
    clearGroupCoverItemIfMatches: (groupId, itemId, nowIso) =>
      groupsRepository.clearCoverItemIfMatches(groupId, itemId, nowIso),
  });
  const itemsService = new ItemsService({
    repository: itemsRepository,
    clock,
    uploadsDir,
    logger: app.log,
  });
  const groupsService = new GroupsService({
    repository: groupsRepository,
    itemsService,
    countReservedItems: (itemIds) => reservationsRepository.countReservedItems(itemIds),
    clock,
    uploadsDir,
    logger: app.log,
  });
  const reservationStatusResolver = createReservationStatusResolver(
    reservationsRepository,
    itemsService,
  );

  const viewsRepository = new ViewsRepository(options.db);
  const viewsService = new ViewsService({
    repository: viewsRepository,
    itemsService,
    groupsService,
    fxService,
    clock,
    appOrigin: config.appOrigin,
    reservationStatusResolver,
  });

  const reservationsService = new ReservationsService({
    repository: reservationsRepository,
    viewsService,
    itemsService,
    clock,
  });

  // ADR 0004, ADR 0006 & ADR 0007: enforce anti-index and no-referrer on /, /v/*, and /api/public/views/* (including errors/404s), and same-origin referrer on /admin* so cookie-authenticated writes retain the Referer CSRF fallback.
  app.addHook('onSend', async (request, reply, payload) => {
    const pathname = getPathname(request.url);
    if (requiresPrivacyHeaders(pathname)) {
      reply.header('X-Robots-Tag', 'noindex, nofollow');
      reply.header('Referrer-Policy', 'no-referrer');
    } else if (isAdminShellPath(pathname)) {
      reply.header('Referrer-Policy', 'same-origin');
    }
    return payload;
  });

  // Uniform error envelope across all HTTP error paths (ADR 0002).
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      return sendAppError(reply, error);
    }

    if (isValidationError(error)) {
      return sendAppError(reply, new ValidationError(error.message));
    }

    if (error.statusCode === ERROR_STATUS_CODES.RATE_LIMITED) {
      return sendAppError(reply, new RateLimitedError(error.message));
    }

    if (
      error.code === 'FST_REQ_FILE_TOO_LARGE' ||
      error.statusCode === ERROR_STATUS_CODES.PAYLOAD_TOO_LARGE
    ) {
      return sendAppError(reply, new PayloadTooLargeError());
    }

    if (error.statusCode === ERROR_STATUS_CODES.UNSUPPORTED_MEDIA_TYPE) {
      return sendAppError(reply, new UnsupportedMediaTypeError());
    }

    request.log.error({ err: error }, 'Unhandled request error');
    return sendAppError(reply, new InternalError());
  });

  app.setNotFoundHandler((_request, reply) => {
    return sendAppError(reply, new NotFoundError('Route not found'));
  });

  const frontendDistDir = options.frontendDistDir ?? DEFAULT_FRONTEND_DIST_DIR;
  const indexHtmlPath = path.resolve(frontendDistDir, 'index.html');
  const assetsDirPrefix = `${path.resolve(frontendDistDir, 'assets')}${path.sep}`;

  // ADR 0007: serve built SPA shell and hashed Vite assets from frontend/dist; unknown non-SPA paths hit the JSON 404 handler.
  await app.register(fastifyStatic, {
    root: frontendDistDir,
    wildcard: false,
    index: false,
    cacheControl: false,
    globIgnore: ['index.html'],
    setHeaders: (reply, filePath) => {
      const resolved = path.resolve(filePath);
      if (resolved === indexHtmlPath) {
        reply.header('Cache-Control', 'no-cache');
      } else if (resolved.startsWith(assetsDirPrefix)) {
        reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  });

  // ADR 0006: unauthenticated liveness endpoint.
  app.get('/health', async () => {
    return { ok: true };
  });

  const sendSpaShell = (_request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-cache');
    return reply.sendFile('index.html');
  };

  // ADR 0004 & ADR 0007: root /, /v/:slug, and /admin* return the non-disclosing static SPA shell.
  app.get('/', sendSpaShell);
  app.get('/v/:slug', sendSpaShell);
  app.get('/admin', sendSpaShell);
  app.get('/admin/*', sendSpaShell);

  await app.register(registerAuthRoutes, {
    config,
    authService,
  });

  await app.register(registerFxRoutes, {
    fxService,
  });

  await app.register(registerItemRoutes, {
    itemsService,
  });

  await app.register(registerGroupRoutes, {
    groupsService,
  });

  await app.register(registerViewRoutes, {
    viewsService,
  });

  await app.register(registerReservationRoutes, {
    config,
    reservationsService,
  });

  await app.register(registerMcpRoutes, {
    config,
    authService,
    itemsService,
    groupsService,
    viewsService,
    fxService,
  });

  return app;
}
