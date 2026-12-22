---
description: Stateless Streamable HTTP /mcp endpoint inside Fastify using the official TypeScript SDK v2, static Bearer auth, and shared JSON Schemas.
---

# ADR 0005: In-Process MCP Server Adapter with Static Bearer Auth

## Status

Accepted.

## Context

The owner actively uses AI personal assistants (such as Hermes and coding agents) to brainstorm gifts and curate wishlists.
Exposing an MCP server allows an agent to inspect items, create and update wishlist entries, and compose shareable views directly without maintaining bespoke curl scripts or prompt-embedded REST documentation.
Unlike a multi-user service that requires an OAuth 2.1 Authorization Server, consent screens, and per-user token scopes, this wishlist is strictly single-owner.

## Decision

### Placement & Transport

- **In-process delivery adapter:**
  Mounted at `/mcp` inside the existing Fastify server, calling the exact same `ItemsService`, `GroupsService`, `ViewsService`, and `FxService` instances used by HTTP routes (respecting `delivery -> service -> repository` from [ADR 0002](0002-stack-and-module-architecture.md)).
- **Official TypeScript SDK v2:**
  Built on `@modelcontextprotocol/server` and `@modelcontextprotocol/node`, constructing a fresh stateless `McpServer` per request via `createMcpHandler`.
  This supports both revision `2026-07-28` stateless POST requests and legacy `initialize` handshakes automatically.
- **Allowed methods:**
  `POST /mcp` handles JSON-RPC messages;
  `GET /mcp` and `DELETE /mcp` return `405 Method Not Allowed` with `Allow: POST`.

### Transport Security & Authentication

- **Static Bearer token at the HTTP boundary:**
  Before forwarding a request to the MCP SDK, the Fastify route checks `Authorization: Bearer <token>` against `API_TOKEN_HASH` using SHA-256 + `crypto.timingSafeEqual` ([ADR 0004](0004-auth-privacy-and-reservations.md)).
  - If `API_TOKEN_HASH` is not configured, respond `503 SERVICE_UNAVAILABLE`.
  - If the Bearer header is missing or invalid, respond `401 UNAUTHORIZED` with `WWW-Authenticate: Bearer realm="wishlist-mcp"`.
- **DNS-rebinding protection:**
  Validate `Host` (and `Origin` when present) against `APP_ORIGIN`'s host before processing requests, returning `403 FORBIDDEN` on invalid headers.

### Schema Reuse & Error Semantics

- **Single source of truth:**
  Each MCP tool reuses the domain JSON Schema definitions shared with Fastify routes for its `inputSchema` and `outputSchema` (every `outputSchema` must have top-level `type: 'object'` for SDK v2 compatibility).
- **Tool execution errors:**
  Input validation and domain errors (such as `NOT_FOUND`, `VALIDATION_ERROR`, `ITEM_RESERVED`, `FX_UNAVAILABLE`) return `{ isError: true }` with the machine-readable error code and message so the model can self-correct rather than aborting the MCP transport.
- **Spoiler protection:**
  Because MCP tools call the owner-facing service methods, no MCP tool ever returns reservation status or visitor data.

### Tool Surface

Tools only (no MCP resources or prompts).
Every tool declares `readOnlyHint` and `destructiveHint`, and write tools return the entity they created or modified:

| Tool | `readOnlyHint` | `destructiveHint` | Behavior |
| :--- | :--- | :--- | :--- |
| `list_items` | `true` | `false` | List items with optional `includeArchived`, `tag`, `search` filters |
| `get_item` | `true` | `false` | Fetch a single item by `id` |
| `create_item` | `false` | `false` | Create an item (`name`, `description`, `link`, `price`, `tags`, `imageUrl`) |
| `update_item` | `false` | `false` | Patch an existing item by `id` |
| `archive_item` | `false` | `false` | Archive an item by `id` (`archived_at`) |
| `restore_item` | `false` | `false` | Restore an archived item by `id` |
| `delete_item` | `false` | `true` | Delete an unreserved item by `id`; never forces deletion of a reserved item (`isError: true`, `ITEM_RESERVED`) |
| `list_views` | `true` | `false` | List all saved views including their resolved `shareUrl` (`${APP_ORIGIN}/v/${slug}`) |
| `get_view` | `true` | `false` | Fetch view config, `shareUrl`, overrides, and currently matching items |
| `create_view` | `false` | `false` | Create a dynamic or manual view and return it with `shareUrl` |
| `update_view` | `false` | `false` | Update view metadata, dynamic filters, and/or manual overrides |
| `delete_view` | `false` | `true` | Delete a saved view by `id` (does not delete wishlist items) |
| `list_currencies` | `true` | `false` | Return cached FX currency codes, rates relative to USD, and `updatedAt` |

Item-group extensions (`groupId` on `create_item` / `update_item`, the five `*_item_group` tools, and the browser-only `/api/admin/groups/:id/cover` exclusion) are governed by [ADR 0009](0009-item-groups-and-exclusive-options.md#mcp-tool-surface-additions-adr-0005-amendment).

### Explicit Capability Exclusions

- **Browser session routes (`POST`/`DELETE /api/admin/session`):**
  Excluded because MCP carries its own Bearer credential.
- **Local item image endpoints (`POST /api/admin/items/:id/image` and `DELETE /api/admin/items/:id/image`):**
  Excluded from MCP;
  agents set or clear external `imageUrl` (or clear an existing uploaded image via `imageUrl: null`) through `create_item` and `update_item`, while binary file upload and dedicated image-clear routes stay in the browser UI.
- **Force-deleting reserved items (`?force=true`):**
  Excluded from MCP so an autonomous agent can never override the reserved-gift protection without the owner explicitly confirming in the web UI.
- **Manual FX refresh trigger (`POST /api/admin/currencies/refresh`):**
  Operational maintenance endpoint, unnecessary for gift curation.

A parity test verifies that every non-excluded admin write route is covered by an MCP tool or explicitly listed in the exclusions above.

## Rejected Alternatives

- **Full OAuth 2.1 Authorization Server (CIMD, PKCE, consent UI, refresh rotation):**
  Rejected as excessive complexity for a single-owner app whose primary client is Hermes;
  the HTTP auth middleware seam allows adding OAuth later without changing any tool.
- **Separate MCP process calling REST over HTTP:**
  Rejected because it duplicates validation schemas, adds container overhead, and adds an unnecessary network hop.
- **REST API only (no MCP):**
  Rejected because Hermes and local coding agents consume self-describing MCP tools directly without maintaining custom API skills or curl wrappers;
  the same Bearer token still works on `/api/admin/*` for ad-hoc scripting.

## Consequences

- Hermes and other MCP clients connect directly to `https://<APP_DOMAIN>/mcp` with a single `Authorization: Bearer <token>` header.
- Adding or changing an item/view schema updates Fastify validation and MCP tool schemas together.
- Automated tests verify MCP read/write flows, `ITEM_RESERVED` rejection, spoiler non-disclosure, and auth errors deterministically via `app.inject()`.
