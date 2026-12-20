import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, validateHostHeader } from '@modelcontextprotocol/server';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../../config.js';
import {
  ForbiddenError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../lib/errors.js';
import { parseExactOrigin } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import type { FxService } from '../fx/service.js';
import type { ItemsService } from '../items/service.js';
import type { ViewsService } from '../views/service.js';
import { createWishlistMcpServer } from './server.js';

export interface McpRoutesOptions {
  config: AppConfig;
  authService: AuthService;
  itemsService: ItemsService;
  viewsService: ViewsService;
  fxService: FxService;
}

const MCP_WWW_AUTHENTICATE = 'Bearer realm="wishlist-mcp"';
const UNSAFE_HOST_CHARS = /[\s/\\?#@]/;

function isAllowedHost(hostHeader: string | undefined, allowedHostname: string): boolean {
  if (hostHeader === undefined || UNSAFE_HOST_CHARS.test(hostHeader)) {
    return false;
  }
  return validateHostHeader(hostHeader, [allowedHostname]).ok;
}

function sendMethodNotAllowed(_request: FastifyRequest, reply: FastifyReply) {
  reply.header('Allow', 'POST');
  return reply.status(405).send({
    error: {
      code: 'METHOD_NOT_ALLOWED',
      message: 'Method not allowed. Use POST /mcp.',
    },
  });
}

// Stateless Streamable HTTP /mcp delivery adapter governed by ADRs 0004, 0005, and 0006.
export const registerMcpRoutes: FastifyPluginAsync<McpRoutesOptions> = async (app, options) => {
  const { config, authService, itemsService, viewsService, fxService } = options;
  const appOriginHostname = new URL(config.appOrigin).hostname;

  const mcpHandler = createMcpHandler(
    () =>
      createWishlistMcpServer({
        itemsService,
        viewsService,
        fxService,
        logger: app.log,
      }),
    {
      legacy: 'stateless',
      responseMode: 'auto',
      logger: {
        debug: (...args: unknown[]) => app.log.debug({ mcp: args }, 'MCP SDK debug'),
        warn: (...args: unknown[]) => app.log.warn({ mcp: args }, 'MCP SDK warning'),
      },
      onerror: (err) => {
        app.log.warn({ err }, 'MCP transport error');
      },
    },
  );

  const nodeHandler = toNodeHandler(mcpHandler, {
    onerror: (err) => {
      app.log.error({ err }, 'MCP HTTP adapter error');
    },
  });

  app.addHook('onClose', async () => {
    await mcpHandler.close();
  });

  app.get('/mcp', sendMethodNotAllowed);
  app.delete('/mcp', sendMethodNotAllowed);

  app.post(
    '/mcp',
    {
      // Enforce DNS-rebinding Host/Origin checks and static Bearer auth before Fastify parses the body (ADR 0005).
      onRequest: async (request, reply) => {
        if (!isAllowedHost(request.headers.host, appOriginHostname)) {
          return reply.status(403).send(new ForbiddenError('Invalid Host header').toResponseBody());
        }

        const originHeader = request.headers.origin;
        if (originHeader !== undefined && parseExactOrigin(originHeader) !== config.appOrigin) {
          return reply.status(403).send(new ForbiddenError('Invalid Origin header').toResponseBody());
        }

        const bearerResult = authService.verifyBearerAuthorization(request.headers.authorization);
        if (bearerResult === 'unconfigured') {
          return reply
            .status(503)
            .send(new ServiceUnavailableError('API_TOKEN_HASH is not configured').toResponseBody());
        }
        if (bearerResult !== 'valid') {
          reply.header('WWW-Authenticate', MCP_WWW_AUTHENTICATE);
          return reply
            .status(401)
            .send(new UnauthorizedError('Valid Bearer token required').toResponseBody());
        }
      },
    },
    async (request, reply) => {
      reply.hijack();
      await nodeHandler(request.raw, reply.raw, request.body);
    },
  );
};
