---
description: Complete HTTP route table, wire DTO shapes, status codes, and security headers authorizing backend API contracts for Gear 2 slices.
---

# ADR 0006: HTTP REST API Contract

## Status

Accepted.

## Context

Under `.rig/rules/contract-change-gate.md`, REST route signatures and wire payload shapes are human-gated contracts that Gear 2 Worker subagents may implement only when explicitly authorized.
This ADR locks the exact HTTP endpoints, DTO shapes, status codes, and headers so every backend slice can execute autonomously against a single unambiguous contract.

## Decision

Mutually exclusive item-group extensions (`groupId` on `AdminItem` and `PublicItem`, `'reserved_by_me_sibling'` status, `groups: PublicItemGroup[]` on `GET /api/public/views/:slug`, `switchedFromItemId` on `POST .../reserve`, and `/api/admin/groups` routes) are governed by [ADR 0009](0009-item-groups-and-exclusive-options.md#http-rest-api-additions-adr-0006-amendment).

### Shared Wire DTOs

```json
// Money
{ "amount": 2999.5, "currency": "RUB" }

// ItemImage (nullable)
// width and height are nullable positive integers persisted on local uploads (ADR 0003);
// bgColor and contentBox are nullable framing metadata persisted on local uploads (003_item_image_analysis.sql, ADR 0003).
// External URLs and unmeasured/unanalyzed legacy uploads carry null for these fields.
{
  "kind": "upload",
  "url": "/uploads/550e8400-e29b-41d4-a716-446655440000.webp",
  "width": 1200,
  "height": 800,
  "bgColor": "#FFFFFF",
  "contentBox": { "left": 0.12, "top": 0.05, "right": 0.88, "bottom": 0.95 }
}
// or
{
  "kind": "url",
  "url": "https://example.com/item.jpg",
  "width": null,
  "height": null,
  "bgColor": null,
  "contentBox": null
}

// AdminItem (NEVER includes reservation status — ADR 0004)
{
  "id": "uuid",
  "name": "Mechanical Keyboard",
  "description": "Tactile switches, 75% layout",
  "link": "https://example.com/kb",
  "price": { "amount": 12000, "currency": "RUB" },
  "tags": ["tech", "desk"],
  "image": {
    "kind": "upload",
    "url": "/uploads/...",
    "width": 1200,
    "height": 800,
    "bgColor": "#FFFFFF",
    "contentBox": { "left": 0.12, "top": 0.05, "right": 0.88, "bottom": 0.95 }
  },
  "archivedAt": null,
  "createdAt": "2026-12-20T12:00:00.000Z",
  "updatedAt": "2026-12-20T12:00:00.000Z"
}

// PublicItem (returned inside GET /api/public/views/:slug)
{
  "id": "uuid",
  "name": "Mechanical Keyboard",
  "description": "Tactile switches, 75% layout",
  "link": "https://example.com/kb",
  "price": { "amount": 12000, "currency": "RUB" },
  "convertedPrice": { "amount": 125.4, "currency": "USD" },
  "tags": ["tech", "desk"],
  "image": {
    "kind": "upload",
    "url": "/uploads/...",
    "width": 1200,
    "height": 800,
    "bgColor": "#FFFFFF",
    "contentBox": { "left": 0.12, "top": 0.05, "right": 0.88, "bottom": 0.95 }
  },
  "reservationStatus": "available"
}
// convertedPrice is null when item.price is null or no ?currency= conversion was requested.
// reservationStatus is "available" | "reserved_by_me" | "reserved_by_other".

// ViewConfig (AdminView)
{
  "id": "uuid",
  "slug": "k8xP2mQ9vL4nR7wT1yZ3aB",
  "shareUrl": "https://wishlist.example.com/v/k8xP2mQ9vL4nR7wT1yZ3aB",
  "name": "Secret Santa 2027",
  "description": "Budget up to 3,000 RUB",
  "selectionMode": "dynamic",
  "filterCurrency": "RUB",
  "minPrice": null,
  "maxPrice": 3000,
  "filterTags": ["books", "games"],
  "includedItemIds": ["uuid-1"],
  "excludedItemIds": ["uuid-2"],
  "createdAt": "2026-12-20T12:00:00.000Z",
  "updatedAt": "2026-12-20T12:00:00.000Z"
}
```

### Health & Static Assets

| Method & Path | Auth | Request | Response |
| :--- | :--- | :--- | :--- |
| `GET /health` | None | — | `200 { ok: true }` |
| `GET /uploads/:filename` | None | Regex-validated filename | `200` binary image with `X-Content-Type-Options: nosniff` & immutable cache; `404` if missing |

### Owner Session & Auth (`/api/admin/session`)

| Method & Path | Auth | Request | Response |
| :--- | :--- | :--- | :--- |
| `POST /api/admin/session` | None (rate-limited) | `{ password: string }` | `200 { authenticated: true }` + `Set-Cookie: owner_session=...`; `401 UNAUTHORIZED` on wrong password |
| `GET /api/admin/session` | Optional cookie or Bearer | — | `200 { authenticated: boolean, authMethod: "cookie" \| "bearer" \| null }` |
| `DELETE /api/admin/session` | Cookie (CSRF-checked) | — | `200 { authenticated: false }` + clears `owner_session` cookie |

### Admin Items (`/api/admin/items`)

All routes require valid `owner_session` cookie (with Origin check on writes) or valid `Authorization: Bearer <token>` (`401 UNAUTHORIZED` otherwise).

| Method & Path | Request | Response |
| :--- | :--- | :--- |
| `GET /api/admin/items` | Query: `?includeArchived=true\|false&tag=<tag>&search=<q>` | `200 { items: AdminItem[] }` |
| `POST /api/admin/items` | `{ name, description?, link?, price?, tags?, imageUrl? }` | `201 { item: AdminItem }` |
| `GET /api/admin/items/:id` | — | `200 { item: AdminItem }`; `404 NOT_FOUND` |
| `PATCH /api/admin/items/:id` | Partial `{ name?, description?, link?, price?, tags?, imageUrl? }` (`null` clears nullable fields) | `200 { item: AdminItem }`; `404 NOT_FOUND` |
| `POST /api/admin/items/:id/archive` | — | `200 { item: AdminItem }` (idempotent); `404 NOT_FOUND` |
| `POST /api/admin/items/:id/restore` | — | `200 { item: AdminItem }` (idempotent); `404 NOT_FOUND` |
| `DELETE /api/admin/items/:id` | Query: `?force=true\|false` (default `false`) | `200 { deleted: true, id }`; `409 ITEM_RESERVED` if reserved and `force !== true`; `404 NOT_FOUND` |
| `POST /api/admin/items/:id/image` | `multipart/form-data` field `file` (JPEG/PNG/WebP/GIF, max 5 MiB) | `200 { item: AdminItem }`; `415 UNSUPPORTED_MEDIA_TYPE` or `413 PAYLOAD_TOO_LARGE` |
| `DELETE /api/admin/items/:id/image` | — | `200 { item: AdminItem }` (clears image & deletes local file if uploaded) |

### Admin Views (`/api/admin/views`)

All routes require owner cookie or Bearer auth.

| Method & Path | Request | Response |
| :--- | :--- | :--- |
| `GET /api/admin/views` | — | `200 { views: ViewConfig[] }` |
| `POST /api/admin/views` | `{ name, description?, selectionMode, filterCurrency?, minPrice?, maxPrice?, filterTags?, includedItemIds?, excludedItemIds? }` | `201 { view: ViewConfig }`; `400 VALIDATION_ERROR` if any override references an unknown item ID or overlaps between include and exclude |
| `GET /api/admin/views/:id` | — | `200 { view: ViewConfig }`; `404 NOT_FOUND` |
| `PATCH /api/admin/views/:id` | Partial view fields (`null` clears nullable bounds; arrays replace full set when provided) | `200 { view: ViewConfig }`; `400 VALIDATION_ERROR` on invalid/overlapping override item IDs; `404 NOT_FOUND` |
| `DELETE /api/admin/views/:id` | — | `200 { deleted: true, id }`; `404 NOT_FOUND` |
| `GET /api/admin/views/:id/preview` | Query: `?currency=XXX` (optional) | `200 { view: ViewConfig, items: Array<AdminItem & { convertedPrice: Money \| null }>, fxUpdatedAt: string \| null }` (never exposes reservations) |

### Currencies & FX (`/api/admin/currencies`, `/api/public/currencies`)

| Method & Path | Auth | Request | Response |
| :--- | :--- | :--- | :--- |
| `GET /api/public/currencies` | None | — | `200 { base: "USD", updatedAt: string \| null, currencies: string[], rates: Record<string, number> }` |
| `GET /api/admin/currencies` | Owner/Bearer | — | `200 { base: "USD", provider: string \| null, updatedAt: string \| null, currencies: string[], rates: Record<string, number> }` |
| `POST /api/admin/currencies/refresh` | Owner/Bearer | — | `200 { provider, updatedAt, count }` or `503 FX_UNAVAILABLE` if both providers fail |

### Public Views & Reservations (`/api/public/...`)

Every `/api/public/views/*` response carries `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer`.

| Method & Path | Auth | Request | Response |
| :--- | :--- | :--- | :--- |
| `GET /api/public/views/:slug` | Optional `visitor_session` cookie | Query: `?currency=XXX` (optional display currency) | `200 { view: { slug, name, description, filterCurrency, maxPrice, minPrice }, items: PublicItem[], displayCurrency: string \| null, fxUpdatedAt: string \| null, hasVisitorSession: boolean }`; `404 NOT_FOUND` |
| `POST /api/public/views/:slug/items/:itemId/reserve` | Optional `visitor_session` cookie | — | `200 { itemId, reservationStatus: "reserved_by_me", recoveryCode?: string }` (+ `Set-Cookie: visitor_session=...` if new); `404 NOT_FOUND` if view/item absent from view; `409 ALREADY_RESERVED` if claimed by another visitor |
| `DELETE /api/public/views/:slug/items/:itemId/reserve` | Required `visitor_session` cookie | — | `200 { itemId, reservationStatus: "available" }`; `401 UNAUTHORIZED` if no cookie; `403 FORBIDDEN` if reserved by another visitor; `404 NOT_FOUND` if view/item absent from view |
| `POST /api/public/visitor/recovery-code` | Required `visitor_session` cookie | — | `200 { recoveryCode: string }` (rotates recovery hash); `401 UNAUTHORIZED` if no valid cookie |
| `POST /api/public/visitor/recover` | None (rate-limited) | `{ recoveryCode: string }` | `200 { recovered: true, reservedCount: number }` + `Set-Cookie: visitor_session=...`; `404 NOT_FOUND` if code invalid |

### MCP Endpoint (`/mcp`)

Governed by [ADR 0005](0005-mcp-in-process-adapter.md):
`POST /mcp` authenticated with `Authorization: Bearer <token>` and Host/Origin validation;
`GET /mcp` and `DELETE /mcp` return `405`.

## Consequences

- Every backend Gear 2 slice implements an exact, pre-authorized HTTP contract with zero ambiguity over route paths, status codes, or response shapes.
- Any future contract modification requires explicit human approval and an ADR amendment per `.rig/rules/contract-change-gate.md`.
