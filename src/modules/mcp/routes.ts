import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { parseExactOrigin, type AppConfig } from '../../config.js';
import {
  ForbiddenError,
  MethodNotAllowedError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../lib/errors.js';
import type { AuthService } from '../auth/service.js';
import type { FxService } from '../fx/service.js';
import type { GroupsService } from '../groups/service.js';
import type { ItemsService } from '../items/service.js';
import type { ViewsService } from '../views/service.js';
import { createWishlistMcpServer } from './server.js';

export interface McpRoutesOptions {
  config: AppConfig;
  authService: AuthService;
  itemsService: ItemsService;
  groupsService: GroupsService;
  viewsService: ViewsService;
  fxService: FxService;
}

const MCP_WWW_AUTHENTICATE = 'Bearer realm="wishlist-mcp"';
const UNSAFE_HOST_CHARS = /[\s/\\?#@]/;

// Enforce port-aware Host validation against APP_ORIGIN while normalizing default scheme ports (ADR 0005).
function isAllowedHost(hostHeader: string | undefined, appOriginUrl: URL): boolean {
  if (
    hostHeader === undefined ||
    hostHeader.length === 0 ||
    UNSAFE_HOST_CHARS.test(hostHeader) ||
    hostHeader.endsWith(':')
  ) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(`${appOriginUrl.protocol}//${hostHeader}`);
  } catch {
    return false;
  }
  return (
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.pathname === '/' &&
    parsed.search === '' &&
    parsed.hash === '' &&
    parsed.host === appOriginUrl.host
  );
}

function sendMethodNotAllowed(_request: FastifyRequest, reply: FastifyReply) {
  const error = new MethodNotAllowedError('Method not allowed. Use POST /mcp.');
  reply.header('Allow', 'POST');
  return reply.status(error.statusCode).send(error.toResponseBody());
}

// Stateless Streamable HTTP /mcp delivery adapter governed by ADRs 0004, 0005, and 0006.
export const registerMcpRoutes: FastifyPluginAsync<McpRoutesOptions> = async (app, options) => {
  const { config, authService, itemsService, groupsService, viewsService, fxService } = options;
  const appOriginUrl = new URL(config.appOrigin);

  const mcpHandler = createMcpHandler(
    () =>
      createWishlistMcpServer({
        itemsService,
        groupsService,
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
        if (!isAllowedHost(request.headers.host, appOriginUrl)) {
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
