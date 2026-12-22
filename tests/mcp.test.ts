import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { hashPassword } from '../src/lib/password.js';
import { sha256Hex } from '../src/lib/tokens.js';
import type { FxFetch } from '../src/modules/fx/providers.js';
import { buildServer } from '../src/server.js';

const FIXED_NOW = '2026-12-20T12:00:00.000Z';
const fixedClock = () => new Date(FIXED_NOW);
const TEST_PASSWORD = 'correct-horse-battery-staple';
const TEST_BEARER_TOKEN = 'mcp-test-bearer-token-high-entropy';
const TEST_BEARER_HASH = sha256Hex(TEST_BEARER_TOKEN);
const TEST_ORIGIN = 'https://wishlist.example.com';
const TEST_HOST = 'wishlist.example.com';
const MODERN_PROTOCOL_VERSION = '2026-07-28';

const EXPECTED_TOOLS: ReadonlyArray<{
  name: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
}> = [
  { name: 'list_items', readOnlyHint: true, destructiveHint: false },
  { name: 'get_item', readOnlyHint: true, destructiveHint: false },
  { name: 'create_item', readOnlyHint: false, destructiveHint: false },
  { name: 'update_item', readOnlyHint: false, destructiveHint: false },
  { name: 'archive_item', readOnlyHint: false, destructiveHint: false },
  { name: 'restore_item', readOnlyHint: false, destructiveHint: false },
  { name: 'delete_item', readOnlyHint: false, destructiveHint: true },
  { name: 'list_item_groups', readOnlyHint: true, destructiveHint: false },
  { name: 'get_item_group', readOnlyHint: true, destructiveHint: false },
  { name: 'create_item_group', readOnlyHint: false, destructiveHint: false },
  { name: 'update_item_group', readOnlyHint: false, destructiveHint: false },
  { name: 'delete_item_group', readOnlyHint: false, destructiveHint: true },
  { name: 'list_views', readOnlyHint: true, destructiveHint: false },
  { name: 'get_view', readOnlyHint: true, destructiveHint: false },
  { name: 'create_view', readOnlyHint: false, destructiveHint: false },
  { name: 'update_view', readOnlyHint: false, destructiveHint: false },
  { name: 'delete_view', readOnlyHint: false, destructiveHint: true },
  { name: 'list_currencies', readOnlyHint: true, destructiveHint: false },
];

// Explicit ADR 0005 coverage map for every /api/admin/* write route.
const ADMIN_WRITE_ROUTE_TO_TOOL: Readonly<Record<string, string>> = {
  'POST /api/admin/items': 'create_item',
  'PATCH /api/admin/items/:id': 'update_item',
  'POST /api/admin/items/:id/archive': 'archive_item',
  'POST /api/admin/items/:id/restore': 'restore_item',
  'DELETE /api/admin/items/:id': 'delete_item',
  'POST /api/admin/groups': 'create_item_group',
  'PATCH /api/admin/groups/:id': 'update_item_group',
  'DELETE /api/admin/groups/:id': 'delete_item_group',
  'POST /api/admin/views': 'create_view',
  'PATCH /api/admin/views/:id': 'update_view',
  'DELETE /api/admin/views/:id': 'delete_view',
};

const EXCLUDED_ADMIN_WRITE_ROUTES: ReadonlySet<string> = new Set([
  'POST /api/admin/session', // ADR 0005: browser session auth excluded (MCP uses static Bearer).
  'DELETE /api/admin/session', // ADR 0005: browser session logout excluded.
  'POST /api/admin/items/:id/image', // ADR 0005: binary local image upload excluded.
  'DELETE /api/admin/items/:id/image', // ADR 0005: agents clear external imageUrl via update_item.
  'POST /api/admin/currencies/refresh', // ADR 0005: operational FX refresh trigger excluded.
  'POST /api/admin/groups/:id/cover', // ADR 0009: binary local group cover upload excluded (browser-only).
  'DELETE /api/admin/groups/:id/cover', // ADR 0009: dedicated cover-delete excluded (agents clear via update_item_group).
]);

const stubFxFetch: FxFetch = async (url) => {
  const href = String(url);
  if (href.includes('open.er-api.com')) {
    return new Response(
      JSON.stringify({
        result: 'success',
        base_code: 'USD',
        rates: { USD: 1, EUR: 0.9, RUB: 100 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }
  return new Response('unexpected provider', { status: 500 });
};

interface TestHarness {
  app: FastifyInstance;
  db: ReturnType<typeof openDatabase>;
}

async function createTestHarness(options?: {
  apiTokenHash?: string | null;
  appOrigin?: string;
}): Promise<TestHarness> {
  const passwordHash = await hashPassword(TEST_PASSWORD);
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    DB_PATH: ':memory:',
    APP_ORIGIN: options?.appOrigin ?? TEST_ORIGIN,
    OWNER_PASSWORD_HASH: passwordHash,
  };
  const apiTokenHash = options?.apiTokenHash === undefined ? TEST_BEARER_HASH : options.apiTokenHash;
  if (apiTokenHash !== null) {
    env['API_TOKEN_HASH'] = apiTokenHash;
  }

  const config = loadConfig(env);
  const db = openDatabase(config.dbPath);
  runMigrations(db, { clock: fixedClock });
  const app = await buildServer({
    config,
    db,
    clock: fixedClock,
    fxFetch: stubFxFetch,
    logger: false,
  });

  return { app, db };
}

function modernEnvelopeMeta() {
  return {
    'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
    'io.modelcontextprotocol/clientCapabilities': {},
    'io.modelcontextprotocol/clientInfo': { name: 'test-client', version: '1.0.0' },
  };
}

let rpcCounter = 1;

async function postModernMcp(
  app: FastifyInstance,
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  const id = rpcCounter++;
  const res = await app.inject({
    method: 'POST',
    url: '/mcp',
    headers: {
      host: TEST_HOST,
      authorization: `Bearer ${TEST_BEARER_TOKEN}`,
      'content-type': 'application/json',
      'mcp-protocol-version': MODERN_PROTOCOL_VERSION,
      'mcp-method': method,
      ...(method === 'tools/call' && typeof params['name'] === 'string'
        ? { 'mcp-name': params['name'] }
        : {}),
      ...headers,
    },
    payload: {
      jsonrpc: '2.0',
      id,
      method,
      params: {
        ...params,
        _meta: modernEnvelopeMeta(),
      },
    },
  });
  return res;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

interface ToolCallEnvelope {
  isError?: boolean;
  content: Array<{ type: string; text: string }>;
  structuredContent?: Record<string, unknown>;
}

async function callTool(
  app: FastifyInstance,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolCallEnvelope> {
  const res = await postModernMcp(app, 'tools/call', {
    name,
    arguments: args,
  });
  assert.equal(res.statusCode, 200, `Unexpected HTTP status ${res.statusCode}: ${res.body}`);
  assert.equal(res.headers['mcp-session-id'], undefined);
  assert.ok(
    String(res.headers['content-type']).includes('application/json'),
    `Expected JSON response, got ${String(res.headers['content-type'])}`,
  );
  const body = res.json() as JsonRpcResponse;
  assert.equal(body.error, undefined, `Unexpected JSON-RPC error: ${JSON.stringify(body.error)}`);
  assert.ok(body.result, 'Expected JSON-RPC result');
  return body.result as unknown as ToolCallEnvelope;
}

function parseSseJsonRpc(payload: string): JsonRpcResponse {
  const dataLines = payload
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).trim())
    .filter((line) => line.length > 0);
  assert.ok(dataLines.length >= 1, `Expected SSE data frame in: ${payload}`);
  return JSON.parse(dataLines[0]!) as JsonRpcResponse;
}

function parseRegisteredRoutes(tree: string): Array<{ method: string; path: string }> {
  const routes: Array<{ method: string; path: string }> = [];
  const stack: Array<{ depth: number; segment: string }> = [];

  for (const rawLine of tree.split('\n')) {
    const match = /^([│\s]*)(?:├──|└──)\s+([^\s(]+)\s+\(([^)]+)\)/.exec(rawLine);
    if (!match) {
      continue;
    }
    const prefix = match[1]!;
    const segment = match[2]!;
    const methods = match[3]!.split(',').map((m) => m.trim());
    const depth = Math.floor(prefix.length / 4);

    while (stack.length > 0 && stack[stack.length - 1]!.depth >= depth) {
      stack.pop();
    }
    stack.push({ depth, segment });

    const fullPath = stack.map((entry) => entry.segment).join('');
    for (const method of methods) {
      if (method !== 'HEAD') {
        routes.push({ method, path: fullPath });
      }
    }
  }

  return routes;
}

function seedReservation(db: ReturnType<typeof openDatabase>, itemId: string) {
  const visitorSessionId = `visitor-${randomUUID()}`;
  const recoveryHash = sha256Hex(`recovery-${randomUUID()}`);
  db.prepare(
    `INSERT INTO visitor_sessions (id, recovery_token_hash, created_at, last_seen_at)
     VALUES (?, ?, ?, ?)`,
  ).run(visitorSessionId, recoveryHash, FIXED_NOW, FIXED_NOW);
  db.prepare(
    `INSERT INTO reservations (item_id, visitor_session_id, reserved_at)
     VALUES (?, ?, ?)`,
  ).run(itemId, visitorSessionId, FIXED_NOW);
  return { visitorSessionId, recoveryHash };
}

function assertNoSpoilerLeak(payload: unknown, forbidden: string[]): void {
  const serialized = JSON.stringify(payload).toLowerCase();
  for (const term of forbidden) {
    assert.equal(
      serialized.includes(term.toLowerCase()),
      false,
      `Spoiler leak detected ("${term}") in: ${serialized}`,
    );
  }
}

describe('MCP /mcp adapter', () => {
  it('returns 405 Method Not Allowed with Allow: POST for GET and DELETE /mcp', async () => {
    const { app, db } = await createTestHarness();
    try {
      for (const method of ['GET', 'DELETE'] as const) {
        const res = await app.inject({ method, url: '/mcp' });
        assert.equal(res.statusCode, 405);
        assert.equal(res.headers['allow'], 'POST');
        assert.deepEqual(res.json(), {
          error: {
            code: 'METHOD_NOT_ALLOWED',
            message: 'Method not allowed. Use POST /mcp.',
          },
        });
      }
    } finally {
      await app.close();
      db.close();
    }
  });

  it('returns 503 when API_TOKEN_HASH is unset', async () => {
    const { app, db } = await createTestHarness({ apiTokenHash: null });
    try {
      const res = await postModernMcp(app, 'tools/list');
      assert.equal(res.statusCode, 503);
      assert.equal(res.json().error.code, 'SERVICE_UNAVAILABLE');
    } finally {
      await app.close();
      db.close();
    }
  });

  it('rejects missing, invalid, malformed, and cookie-only auth with 401 and WWW-Authenticate', async () => {
    const { app, db } = await createTestHarness();
    try {
      // Missing Authorization header
      const missing = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: { host: TEST_HOST, 'content-type': 'application/json' },
        payload: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: { _meta: modernEnvelopeMeta() },
        },
      });
      assert.equal(missing.statusCode, 401);
      assert.equal(missing.headers['www-authenticate'], 'Bearer realm="wishlist-mcp"');
      assert.equal(missing.json().error.code, 'UNAUTHORIZED');

      // Wrong Bearer token
      const wrong = await postModernMcp(app, 'tools/list', {}, { authorization: 'Bearer wrong-token' });
      assert.equal(wrong.statusCode, 401);
      assert.equal(wrong.headers['www-authenticate'], 'Bearer realm="wishlist-mcp"');

      // Non-Bearer scheme
      const basic = await postModernMcp(app, 'tools/list', {}, { authorization: 'Basic dXNlcjpwYXNz' });
      assert.equal(basic.statusCode, 401);
      assert.equal(basic.headers['www-authenticate'], 'Bearer realm="wishlist-mcp"');

      // Valid owner_session cookie must NOT authenticate /mcp
      const login = await app.inject({
        method: 'POST',
        url: '/api/admin/session',
        payload: { password: TEST_PASSWORD },
      });
      assert.equal(login.statusCode, 200);
      const cookieHeader = String(login.headers['set-cookie']).split(';')[0]!;
      const cookieOnly = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          host: TEST_HOST,
          cookie: cookieHeader,
          'content-type': 'application/json',
        },
        payload: {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/list',
          params: { _meta: modernEnvelopeMeta() },
        },
      });
      assert.equal(cookieOnly.statusCode, 401);
      assert.equal(cookieOnly.headers['www-authenticate'], 'Bearer realm="wishlist-mcp"');
    } finally {
      await app.close();
      db.close();
    }
  });

  it('enforces DNS-rebinding Host and Origin checks before auth and SDK dispatch', async () => {
    const { app, db } = await createTestHarness();
    try {
      for (const badHost of [
        'evil.example',
        `${TEST_HOST}.evil.example`,
        `${TEST_HOST}:8443`,
        `${TEST_HOST}:80`,
        `${TEST_HOST}:`,
        `user@${TEST_HOST}`,
        '127.0.0.1:3000',
        'localhost:3000',
      ]) {
        const res = await postModernMcp(app, 'tools/list', {}, { host: badHost });
        assert.equal(res.statusCode, 403, `Expected 403 for Host "${badHost}", got ${res.statusCode}`);
        assert.equal(res.json().error.code, 'FORBIDDEN');
      }

      // Default port for APP_ORIGIN scheme (443 for https:) is equivalent to bare host.
      const defaultPortHost = await postModernMcp(app, 'tools/list', {}, { host: `${TEST_HOST}:443` });
      assert.equal(defaultPortHost.statusCode, 200);

      // Bad Host rejected even without Bearer token (does not leak auth state).
      const badHostNoAuth = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: { host: 'evil.example', 'content-type': 'application/json' },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      assert.equal(badHostNoAuth.statusCode, 403);

      // Disallowed / scheme-mismatched / opaque Origins rejected
      for (const badOrigin of [
        'https://evil.example',
        'http://wishlist.example.com',
        'https://wishlist.example.com:8443',
        'null',
        '',
      ]) {
        const res = await postModernMcp(app, 'tools/list', {}, { origin: badOrigin });
        assert.equal(
          res.statusCode,
          403,
          `Expected 403 for Origin "${badOrigin}", got ${res.statusCode}`,
        );
        assert.equal(res.json().error.code, 'FORBIDDEN');
      }

      // Matching Origin allowed
      const validOrigin = await postModernMcp(app, 'tools/list', {}, { origin: TEST_ORIGIN });
      assert.equal(validOrigin.statusCode, 200);

      // Omitted Origin allowed (non-browser MCP clients)
      const noOrigin = await postModernMcp(app, 'tools/list');
      assert.equal(noOrigin.statusCode, 200);

      // Non-JSON content-type rejected with 415 by the MCP SDK transport boundary
      const wrongContentType = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          host: TEST_HOST,
          authorization: `Bearer ${TEST_BEARER_TOKEN}`,
          'content-type': 'text/plain',
        },
        payload: 'hello',
      });
      assert.equal(wrongContentType.statusCode, 415);
      assert.equal(wrongContentType.json().error.code, -32000);
      assert.ok(String(wrongContentType.json().error.message).includes('application/json'));
    } finally {
      await app.close();
      db.close();
    }
  });

  it('enforces exact host:port matching when APP_ORIGIN specifies a non-default port', async () => {
    const customOrigin = 'https://wishlist.example.com:8443';
    const { app, db } = await createTestHarness({ appOrigin: customOrigin });
    try {
      const matching = await postModernMcp(
        app,
        'tools/list',
        {},
        { host: 'wishlist.example.com:8443', origin: customOrigin },
      );
      assert.equal(matching.statusCode, 200);

      for (const badHost of [
        'wishlist.example.com',
        'wishlist.example.com:443',
        'wishlist.example.com:9443',
      ]) {
        const res = await postModernMcp(app, 'tools/list', {}, { host: badHost });
        assert.equal(res.statusCode, 403, `Expected 403 for Host "${badHost}", got ${res.statusCode}`);
        assert.equal(res.json().error.code, 'FORBIDDEN');
      }
    } finally {
      await app.close();
      db.close();
    }
  });

  it('supports both legacy initialize handshakes and modern 2026-07-28 stateless requests', async () => {
    const { app, db } = await createTestHarness();
    try {
      const legacyInit = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          host: TEST_HOST,
          authorization: `Bearer ${TEST_BEARER_TOKEN}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        payload: {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-11-25',
            capabilities: {},
            clientInfo: { name: 'legacy-client', version: '1.0.0' },
          },
        },
      });
      assert.equal(legacyInit.statusCode, 200);
      assert.equal(legacyInit.headers['mcp-session-id'], undefined);
      const initBody = String(legacyInit.headers['content-type']).includes('text/event-stream')
        ? parseSseJsonRpc(legacyInit.body)
        : (legacyInit.json() as JsonRpcResponse);
      assert.equal(initBody.error, undefined);
      const serverInfo = initBody.result?.['serverInfo'] as { name: string; version: string };
      assert.equal(serverInfo.name, 'wishlist');
      const capabilities = initBody.result?.['capabilities'] as Record<string, unknown>;
      assert.deepEqual(capabilities, { tools: { listChanged: false } });

      const modernList = await postModernMcp(app, 'tools/list');
      assert.equal(modernList.statusCode, 200);
      assert.equal(modernList.headers['mcp-session-id'], undefined);
      assert.ok(String(modernList.headers['content-type']).includes('application/json'));
      const modernBody = modernList.json() as JsonRpcResponse;
      const tools = modernBody.result?.['tools'] as Array<{
        name: string;
        inputSchema: { properties?: Record<string, unknown> };
        outputSchema: { type: string };
        annotations: { readOnlyHint: boolean; destructiveHint: boolean };
      }>;

      assert.deepEqual(
        tools.map((t) => ({
          name: t.name,
          readOnlyHint: t.annotations.readOnlyHint,
          destructiveHint: t.annotations.destructiveHint,
        })),
        EXPECTED_TOOLS,
      );

      for (const tool of tools) {
        assert.equal(tool.outputSchema.type, 'object', `${tool.name} outputSchema must be object`);
      }

      const deleteItemTool = tools.find((t) => t.name === 'delete_item');
      assert.ok(deleteItemTool);
      assert.equal('force' in (deleteItemTool.inputSchema.properties ?? {}), false);

      for (const toolName of ['create_item', 'update_item'] as const) {
        const tool = tools.find((t) => t.name === toolName);
        assert.ok(tool, `Expected ${toolName} tool`);
        assert.equal(
          'groupId' in (tool.inputSchema.properties ?? {}),
          true,
          `${toolName} inputSchema must expose groupId`,
        );
      }
      for (const toolName of ['create_item_group', 'update_item_group'] as const) {
        const tool = tools.find((t) => t.name === toolName);
        assert.ok(tool, `Expected ${toolName} tool`);
        assert.deepEqual(
          Object.keys(tool.inputSchema.properties ?? {}).sort(),
          toolName === 'create_item_group'
            ? ['coverImageUrl', 'coverItemId', 'description', 'itemIds', 'name']
            : ['coverImageUrl', 'coverItemId', 'description', 'id', 'itemIds', 'name'],
        );
      }
    } finally {
      await app.close();
      db.close();
    }
  });

  it('maintains parity between registered /api/admin/* write routes and MCP tools or ADR 0005 exclusions', async () => {
    const { app, db } = await createTestHarness();
    try {
      const routes = parseRegisteredRoutes(app.printRoutes({ commonPrefix: false }));
      const adminWriteRoutes = routes
        .filter(
          (r) =>
            r.path.startsWith('/api/admin/') &&
            (r.method === 'POST' || r.method === 'PUT' || r.method === 'PATCH' || r.method === 'DELETE'),
        )
        .map((r) => `${r.method} ${r.path}`);

      assert.ok(adminWriteRoutes.length >= 13);

      const listRes = await postModernMcp(app, 'tools/list');
      assert.equal(listRes.statusCode, 200);
      const listedToolNames = new Set(
        ((listRes.json() as JsonRpcResponse).result?.['tools'] as Array<{ name: string }>).map(
          (t) => t.name,
        ),
      );

      for (const routeKey of adminWriteRoutes) {
        const mappedTool = ADMIN_WRITE_ROUTE_TO_TOOL[routeKey];
        if (mappedTool !== undefined) {
          assert.ok(
            listedToolNames.has(mappedTool),
            `Mapped tool "${mappedTool}" for ${routeKey} is missing from tools/list`,
          );
        } else {
          assert.ok(
            EXCLUDED_ADMIN_WRITE_ROUTES.has(routeKey),
            `Admin write route "${routeKey}" is neither mapped to an MCP tool nor listed in ADR 0005 exclusions`,
          );
        }
      }

      for (const [routeKey, toolName] of Object.entries(ADMIN_WRITE_ROUTE_TO_TOOL)) {
        assert.ok(adminWriteRoutes.includes(routeKey), `Stale parity mapping: ${routeKey}`);
        assert.ok(listedToolNames.has(toolName), `Stale parity tool: ${toolName}`);
      }
      for (const excluded of EXCLUDED_ADMIN_WRITE_ROUTES) {
        assert.ok(adminWriteRoutes.includes(excluded), `Stale exclusion entry: ${excluded}`);
      }
    } finally {
      await app.close();
      db.close();
    }
  });

  it('executes item, view, and currency MCP tools end-to-end and maps domain/validation errors cleanly', async () => {
    const { app, db } = await createTestHarness();
    try {
      await app.fxService.refresh();

      const currenciesResult = await callTool(app, 'list_currencies');
      assert.equal(currenciesResult.isError, undefined);
      assert.deepEqual(currenciesResult.structuredContent, {
        base: 'USD',
        provider: 'open.er-api.com',
        updatedAt: FIXED_NOW,
        currencies: ['EUR', 'RUB', 'USD'],
        rates: { EUR: 0.9, RUB: 100, USD: 1 },
      });

      const created = await callTool(app, 'create_item', {
        name: 'Mechanical Keyboard',
        description: 'Tactile switches',
        link: 'https://example.com/kb',
        price: { amount: 100, currency: 'USD' },
        tags: ['Tech', 'Desk'],
        imageUrl: 'https://example.com/kb.jpg',
      });
      assert.equal(created.isError, undefined);
      const itemId = (created.structuredContent?.['item'] as { id: string }).id;
      assert.ok(itemId);

      const second = await callTool(app, 'create_item', {
        name: 'Sci-Fi Novel',
        price: { amount: 1500, currency: 'RUB' },
        tags: ['Books'],
      });
      const secondId = (second.structuredContent?.['item'] as { id: string }).id;

      // list_items filters
      const listedTech = await callTool(app, 'list_items', { tag: 'tech', search: 'keyboard' });
      assert.equal((listedTech.structuredContent?.['items'] as unknown[]).length, 1);

      // get_item
      const fetched = await callTool(app, 'get_item', { id: itemId });
      assert.equal((fetched.structuredContent?.['item'] as { name: string }).name, 'Mechanical Keyboard');

      // update_item including clearing nullable fields with null
      const updated = await callTool(app, 'update_item', {
        id: itemId,
        name: 'Mechanical Keyboard Pro',
        imageUrl: null,
        link: null,
      });
      const updatedItem = updated.structuredContent?.['item'] as {
        name: string;
        image: unknown;
        link: unknown;
      };
      assert.equal(updatedItem.name, 'Mechanical Keyboard Pro');
      assert.equal(updatedItem.image, null);
      assert.equal(updatedItem.link, null);

      // archive_item & restore_item
      const archived = await callTool(app, 'archive_item', { id: itemId });
      assert.equal((archived.structuredContent?.['item'] as { archivedAt: string }).archivedAt, FIXED_NOW);
      const withoutArchived = await callTool(app, 'list_items', {});
      assert.equal((withoutArchived.structuredContent?.['items'] as unknown[]).length, 1);
      const withArchived = await callTool(app, 'list_items', { includeArchived: true });
      assert.equal((withArchived.structuredContent?.['items'] as unknown[]).length, 2);
      const restored = await callTool(app, 'restore_item', { id: itemId });
      assert.equal((restored.structuredContent?.['item'] as { archivedAt: null }).archivedAt, null);

      // create_view (dynamic), list_views, get_view (with currency conversion), update_view
      const createdView = await callTool(app, 'create_view', {
        name: 'Tech Under 150 EUR',
        description: 'Gifts for desk setup',
        selectionMode: 'dynamic',
        filterCurrency: 'EUR',
        maxPrice: 150,
        filterTags: ['tech'],
      });
      const view = createdView.structuredContent?.['view'] as {
        id: string;
        slug: string;
        shareUrl: string;
      };
      assert.equal(view.shareUrl, `${TEST_ORIGIN}/v/${view.slug}`);

      const viewsList = await callTool(app, 'list_views');
      assert.equal((viewsList.structuredContent?.['views'] as unknown[]).length, 1);

      const preview = await callTool(app, 'get_view', { id: view.id, currency: 'EUR' });
      const previewItems = preview.structuredContent?.['items'] as Array<{
        id: string;
        convertedPrice: { amount: number; currency: string };
      }>;
      assert.equal(previewItems.length, 1);
      assert.equal(previewItems[0]!.id, itemId);
      assert.deepEqual(previewItems[0]!.convertedPrice, { amount: 90, currency: 'EUR' });
      assert.equal(preview.structuredContent?.['fxUpdatedAt'], FIXED_NOW);

      const updatedView = await callTool(app, 'update_view', {
        id: view.id,
        selectionMode: 'manual',
        filterCurrency: null,
        maxPrice: null,
        filterTags: [],
        includedItemIds: [secondId],
      });
      assert.equal(
        (updatedView.structuredContent?.['view'] as { selectionMode: string }).selectionMode,
        'manual',
      );
      const manualPreview = await callTool(app, 'get_view', { id: view.id });
      assert.equal((manualPreview.structuredContent?.['items'] as Array<{ id: string }>)[0]!.id, secondId);

      // delete_view does not delete items
      const deletedView = await callTool(app, 'delete_view', { id: view.id });
      assert.deepEqual(deletedView.structuredContent, { deleted: true, id: view.id });
      const afterViewDelete = await callTool(app, 'get_item', { id: secondId });
      assert.equal(afterViewDelete.isError, undefined);

      // delete_item on unreserved item
      const deletedItem = await callTool(app, 'delete_item', { id: secondId });
      assert.deepEqual(deletedItem.structuredContent, { deleted: true, id: secondId });
      const missingAfterDelete = await callTool(app, 'get_item', { id: secondId });
      assert.equal(missingAfterDelete.isError, true);
      assert.equal(JSON.parse(missingAfterDelete.content[0]!.text).error.code, 'NOT_FOUND');

      // Domain validation error returns isError: true with VALIDATION_ERROR
      const badView = await callTool(app, 'create_view', {
        name: 'Broken View',
        selectionMode: 'manual',
        includedItemIds: ['nonexistent-item-id'],
      });
      assert.equal(badView.isError, true);
      assert.equal(JSON.parse(badView.content[0]!.text).error.code, 'VALIDATION_ERROR');

      // Input schema validation error returns isError: true without crashing transport
      const missingName = await callTool(app, 'create_item', {});
      assert.equal(missingName.isError, true);
      assert.ok(missingName.content[0]!.text.includes('Input validation error'));

      // Subsequent valid call succeeds on fresh stateless server instance
      const stillAlive = await callTool(app, 'get_item', { id: itemId });
      assert.equal(stillAlive.isError, undefined);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('executes item-group MCP tools and item groupId CRUD with conflict guards and spoiler protection', async () => {
    const { app, db } = await createTestHarness();
    try {
      const kbBudget = (
        (
          await callTool(app, 'create_item', {
            name: 'Budget Keyboard',
            price: { amount: 120, currency: 'USD' },
          })
        ).structuredContent?.['item'] as { id: string; groupId: string | null }
      );
      const kbMid = (
        (
          await callTool(app, 'create_item', {
            name: 'Midrange Keyboard',
            price: { amount: 250, currency: 'USD' },
          })
        ).structuredContent?.['item'] as { id: string; groupId: string | null }
      );
      const kbPro = (
        (
          await callTool(app, 'create_item', {
            name: 'Pro Keyboard',
            price: { amount: 495, currency: 'USD' },
          })
        ).structuredContent?.['item'] as { id: string; groupId: string | null }
      );
      assert.equal(kbBudget.groupId, null);
      assert.equal(kbMid.groupId, null);
      assert.equal(kbPro.groupId, null);

      const unknownGroupOnCreate = await callTool(app, 'create_item', {
        name: 'Orphan Option',
        groupId: 'nonexistent-group-id',
      });
      assert.equal(unknownGroupOnCreate.isError, true);
      assert.equal(JSON.parse(unknownGroupOnCreate.content[0]!.text).error.code, 'VALIDATION_ERROR');

      const missingGroupGet = await callTool(app, 'get_item_group', { id: 'nonexistent-group-id' });
      assert.equal(missingGroupGet.isError, true);
      assert.equal(JSON.parse(missingGroupGet.content[0]!.text).error.code, 'NOT_FOUND');

      const missingGroupUpdate = await callTool(app, 'update_item_group', {
        id: 'nonexistent-group-id',
        name: 'Updated',
      });
      assert.equal(missingGroupUpdate.isError, true);
      assert.equal(JSON.parse(missingGroupUpdate.content[0]!.text).error.code, 'NOT_FOUND');

      const missingGroupDelete = await callTool(app, 'delete_item_group', {
        id: 'nonexistent-group-id',
      });
      assert.equal(missingGroupDelete.isError, true);
      assert.equal(JSON.parse(missingGroupDelete.content[0]!.text).error.code, 'NOT_FOUND');

      const mutuallyExclusiveCoverCreate = await callTool(app, 'create_item_group', {
        name: 'Mechanical Keyboard',
        itemIds: [kbBudget.id],
        coverItemId: kbBudget.id,
        coverImageUrl: 'https://example.com/kb.jpg',
      });
      assert.equal(mutuallyExclusiveCoverCreate.isError, true);
      assert.equal(
        JSON.parse(mutuallyExclusiveCoverCreate.content[0]!.text).error.code,
        'VALIDATION_ERROR',
      );

      // create_item_group with member coverItemId
      const createdGroupRes = await callTool(app, 'create_item_group', {
        name: 'Mechanical Keyboard',
        description: 'Pick any one depending on budget.',
        itemIds: [kbMid.id, kbBudget.id],
        coverItemId: kbBudget.id,
      });
      assert.equal(createdGroupRes.isError, undefined);
      const createdGroup = createdGroupRes.structuredContent?.['group'] as {
        id: string;
        name: string;
        description: string;
        coverItemId: string | null;
        coverImage: Record<string, unknown> | null;
        itemIds: string[];
        createdAt: string;
        updatedAt: string;
      };
      assert.deepEqual(createdGroup, {
        id: createdGroup.id,
        name: 'Mechanical Keyboard',
        description: 'Pick any one depending on budget.',
        coverItemId: kbBudget.id,
        coverImage: null,
        itemIds: [kbBudget.id, kbMid.id].sort(),
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });

      // create_item assigned directly to the group via groupId
      const kbCompactRes = await callTool(app, 'create_item', {
        name: 'Compact Keyboard',
        price: { amount: 180, currency: 'USD' },
        groupId: createdGroup.id,
      });
      assert.equal(kbCompactRes.isError, undefined);
      const kbCompact = kbCompactRes.structuredContent?.['item'] as {
        id: string;
        groupId: string | null;
      };
      assert.equal(kbCompact.groupId, createdGroup.id);

      const listedItems = (await callTool(app, 'list_items', {})).structuredContent?.['items'] as Array<{
        id: string;
        groupId: string | null;
      }>;
      assert.equal(listedItems.find((item) => item.id === kbBudget.id)?.groupId, createdGroup.id);
      assert.equal(listedItems.find((item) => item.id === kbCompact.id)?.groupId, createdGroup.id);
      assert.equal(listedItems.find((item) => item.id === kbPro.id)?.groupId, null);

      const listedGroupsRes = await callTool(app, 'list_item_groups');
      assert.equal(listedGroupsRes.isError, undefined);
      assert.deepEqual(listedGroupsRes.structuredContent?.['groups'], [
        {
          ...createdGroup,
          itemIds: [kbBudget.id, kbCompact.id, kbMid.id].sort(),
        },
      ]);

      // update_item_group switches cover to external coverImageUrl (clears coverItemId)
      const urlCoverRes = await callTool(app, 'update_item_group', {
        id: createdGroup.id,
        coverImageUrl: 'https://example.com/group-cover.jpg',
        coverItemId: null,
      });
      assert.equal(urlCoverRes.isError, undefined);
      const urlCoverGroup = urlCoverRes.structuredContent?.['group'] as {
        coverItemId: string | null;
        coverImage: Record<string, unknown> | null;
      };
      assert.equal(urlCoverGroup.coverItemId, null);
      assert.deepEqual(urlCoverGroup.coverImage, {
        kind: 'url',
        url: 'https://example.com/group-cover.jpg',
        width: null,
        height: null,
        bgColor: null,
        contentBox: null,
      });

      // update_item_group clears coverImageUrl and restores member coverItemId
      const itemCoverRes = await callTool(app, 'update_item_group', {
        id: createdGroup.id,
        coverImageUrl: null,
        coverItemId: kbMid.id,
      });
      assert.equal(itemCoverRes.isError, undefined);
      assert.equal(
        (itemCoverRes.structuredContent?.['group'] as { coverItemId: string | null }).coverItemId,
        kbMid.id,
      );
      assert.equal(
        (itemCoverRes.structuredContent?.['group'] as { coverImage: unknown }).coverImage,
        null,
      );

      // update_item rejects unknown groupId and clears coverItemId when cover member leaves group
      const badUpdateGroupId = await callTool(app, 'update_item', {
        id: kbMid.id,
        groupId: 'nonexistent-group-id',
      });
      assert.equal(badUpdateGroupId.isError, true);
      assert.equal(JSON.parse(badUpdateGroupId.content[0]!.text).error.code, 'VALIDATION_ERROR');

      const detachedCoverItem = await callTool(app, 'update_item', {
        id: kbMid.id,
        groupId: null,
      });
      assert.equal(detachedCoverItem.isError, undefined);
      assert.equal(
        (detachedCoverItem.structuredContent?.['item'] as { groupId: string | null }).groupId,
        null,
      );

      const afterCoverDetach = await callTool(app, 'get_item_group', { id: createdGroup.id });
      assert.equal(afterCoverDetach.isError, undefined);
      const afterCoverDetachGroup = afterCoverDetach.structuredContent?.['group'] as {
        coverItemId: string | null;
        itemIds: string[];
      };
      assert.equal(afterCoverDetachGroup.coverItemId, null);
      assert.deepEqual(afterCoverDetachGroup.itemIds, [kbBudget.id, kbCompact.id].sort());

      const nonMemberCoverUpdate = await callTool(app, 'update_item_group', {
        id: createdGroup.id,
        coverItemId: kbPro.id,
      });
      assert.equal(nonMemberCoverUpdate.isError, true);
      assert.equal(
        JSON.parse(nonMemberCoverUpdate.content[0]!.text).error.code,
        'VALIDATION_ERROR',
      );

      const invalidExtraField = await callTool(app, 'update_item_group', {
        id: createdGroup.id,
        unexpected: true,
      });
      assert.equal(invalidExtraField.isError, true);
      assert.ok(invalidExtraField.content[0]!.text.includes('Input validation error'));

      // Single reserved member: all item & group reads/writes stay completely spoiler-free
      const firstReservation = seedReservation(db, kbBudget.id);
      const forbiddenTerms = [
        'reservation',
        'reserved',
        'visitor',
        'recovery',
        firstReservation.visitorSessionId,
        firstReservation.recoveryHash,
      ];

      assertNoSpoilerLeak(await callTool(app, 'list_item_groups'), forbiddenTerms);
      assertNoSpoilerLeak(await callTool(app, 'get_item_group', { id: createdGroup.id }), forbiddenTerms);
      assertNoSpoilerLeak(
        await callTool(app, 'update_item_group', {
          id: createdGroup.id,
          description: 'Updated group note',
          itemIds: [kbBudget.id, kbCompact.id, kbMid.id],
        }),
        forbiddenTerms,
      );
      assertNoSpoilerLeak(
        await callTool(app, 'create_item', { name: 'Low-Profile Keyboard', groupId: createdGroup.id }),
        forbiddenTerms,
      );
      assertNoSpoilerLeak(await callTool(app, 'list_items', { includeArchived: true }), forbiddenTerms);
      assertNoSpoilerLeak(await callTool(app, 'get_item', { id: kbBudget.id }), forbiddenTerms);

      // Second reserved item triggers GROUP_RESERVATION_CONFLICT with generic message and zero leaked details
      const secondReservation = seedReservation(db, kbPro.id);
      const conflictSensitiveTerms = [
        kbBudget.id,
        kbPro.id,
        'Budget Keyboard',
        'Pro Keyboard',
        firstReservation.visitorSessionId,
        firstReservation.recoveryHash,
        secondReservation.visitorSessionId,
        secondReservation.recoveryHash,
      ];

      const conflictUpdateItem = await callTool(app, 'update_item', {
        id: kbPro.id,
        groupId: createdGroup.id,
      });
      assert.equal(conflictUpdateItem.isError, true);
      assert.deepEqual(JSON.parse(conflictUpdateItem.content[0]!.text), {
        error: {
          code: 'GROUP_RESERVATION_CONFLICT',
          message: 'Cannot group items because multiple options are already reserved.',
        },
      });
      assertNoSpoilerLeak(conflictUpdateItem, conflictSensitiveTerms);
      assert.equal(
        ((await callTool(app, 'get_item', { id: kbPro.id })).structuredContent?.['item'] as {
          groupId: string | null;
        }).groupId,
        null,
      );

      const conflictCreateGroup = await callTool(app, 'create_item_group', {
        name: 'Conflicting Group',
        itemIds: [kbBudget.id, kbPro.id],
      });
      assert.equal(conflictCreateGroup.isError, true);
      assert.deepEqual(JSON.parse(conflictCreateGroup.content[0]!.text), {
        error: {
          code: 'GROUP_RESERVATION_CONFLICT',
          message: 'Cannot group items because multiple options are already reserved.',
        },
      });
      assertNoSpoilerLeak(conflictCreateGroup, conflictSensitiveTerms);

      const conflictUpdateGroup = await callTool(app, 'update_item_group', {
        id: createdGroup.id,
        itemIds: [kbBudget.id, kbPro.id],
      });
      assert.equal(conflictUpdateGroup.isError, true);
      assert.deepEqual(JSON.parse(conflictUpdateGroup.content[0]!.text), {
        error: {
          code: 'GROUP_RESERVATION_CONFLICT',
          message: 'Cannot group items because multiple options are already reserved.',
        },
      });
      assertNoSpoilerLeak(conflictUpdateGroup, conflictSensitiveTerms);

      const groupAfterConflict = (
        (await callTool(app, 'get_item_group', { id: createdGroup.id })).structuredContent?.[
          'group'
        ] as { itemIds: string[] }
      );
      assert.equal(groupAfterConflict.itemIds.includes(kbPro.id), false);
      assert.equal(groupAfterConflict.itemIds.includes(kbBudget.id), true);

      // delete_item_group ungroups items without deleting items, altering reservations, or leaking spoilers
      const deletedGroupRes = await callTool(app, 'delete_item_group', { id: createdGroup.id });
      assert.equal(deletedGroupRes.isError, undefined);
      assert.deepEqual(deletedGroupRes.structuredContent, { deleted: true, id: createdGroup.id });
      assertNoSpoilerLeak(deletedGroupRes, forbiddenTerms);

      const afterDeleteBudget = await callTool(app, 'get_item', { id: kbBudget.id });
      assert.equal(afterDeleteBudget.isError, undefined);
      assert.equal(
        (afterDeleteBudget.structuredContent?.['item'] as { groupId: string | null }).groupId,
        null,
      );
      const reservationRow = db
        .prepare(`SELECT item_id, visitor_session_id FROM reservations WHERE item_id = ?`)
        .get(kbBudget.id) as { item_id: string; visitor_session_id: string } | undefined;
      assert.deepEqual(reservationRow, {
        item_id: kbBudget.id,
        visitor_session_id: firstReservation.visitorSessionId,
      });
    } finally {
      await app.close();
      db.close();
    }
  });

  it('enforces spoiler protection and blocks deleting reserved items even with force argument', async () => {
    const { app, db } = await createTestHarness();
    try {
      const created = await callTool(app, 'create_item', {
        name: 'Espresso Grinder',
        price: { amount: 250, currency: 'USD' },
        tags: ['coffee'],
      });
      const itemId = (created.structuredContent?.['item'] as { id: string }).id;

      const createdView = await callTool(app, 'create_view', {
        name: 'Birthday',
        selectionMode: 'manual',
        includedItemIds: [itemId],
      });
      const viewId = (createdView.structuredContent?.['view'] as { id: string }).id;

      const { visitorSessionId, recoveryHash } = seedReservation(db, itemId);
      const forbiddenTerms = ['reservation', 'reserved', 'visitor', 'recovery', visitorSessionId, recoveryHash];

      assertNoSpoilerLeak(await callTool(app, 'list_items', { includeArchived: true }), forbiddenTerms);
      assertNoSpoilerLeak(await callTool(app, 'get_item', { id: itemId }), forbiddenTerms);
      assertNoSpoilerLeak(
        await callTool(app, 'update_item', { id: itemId, description: 'Updated note' }),
        forbiddenTerms,
      );
      assertNoSpoilerLeak(await callTool(app, 'list_views'), forbiddenTerms);
      assertNoSpoilerLeak(await callTool(app, 'get_view', { id: viewId }), forbiddenTerms);

      // Default delete_item refuses reserved item with ITEM_RESERVED
      const refusedDelete = await callTool(app, 'delete_item', { id: itemId });
      assert.equal(refusedDelete.isError, true);
      assert.equal(JSON.parse(refusedDelete.content[0]!.text).error.code, 'ITEM_RESERVED');

      // Passing force: true is rejected by inputSchema validation
      const forceDelete = await callTool(app, 'delete_item', { id: itemId, force: true });
      assert.equal(forceDelete.isError, true);
      assert.ok(forceDelete.content[0]!.text.includes('Input validation error'));

      // Archiving a reserved item succeeds without leaking reservation state or removing the reservation
      assertNoSpoilerLeak(await callTool(app, 'archive_item', { id: itemId }), forbiddenTerms);
      assertNoSpoilerLeak(await callTool(app, 'restore_item', { id: itemId }), forbiddenTerms);

      const reservationRow = db
        .prepare(`SELECT item_id, visitor_session_id FROM reservations WHERE item_id = ?`)
        .get(itemId) as { item_id: string; visitor_session_id: string } | undefined;
      assert.deepEqual(reservationRow, {
        item_id: itemId,
        visitor_session_id: visitorSessionId,
      });

      const itemRow = db.prepare(`SELECT id FROM items WHERE id = ?`).get(itemId) as
        | { id: string }
        | undefined;
      assert.equal(itemRow?.id, itemId);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('sanitizes unexpected non-AppError failures into INTERNAL_ERROR without leaking details', async () => {
    const { app, db } = await createTestHarness();
    try {
      // Drop items to trigger a genuine non-AppError SQLite failure inside get_item.
      db.exec('PRAGMA foreign_keys = OFF; DROP TABLE items;');
      const result = await callTool(app, 'get_item', { id: 'any-id' });
      assert.equal(result.isError, true);
      assert.deepEqual(JSON.parse(result.content[0]!.text), {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Internal server error',
        },
      });
      assert.equal(result.content[0]!.text.includes('no such table'), false);
    } finally {
      await app.close();
      db.close();
    }
  });
});
