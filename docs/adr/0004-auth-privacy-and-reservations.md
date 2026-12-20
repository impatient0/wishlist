---
description: Single-owner cookie and Bearer auth, unguessable privacy-hardened views, owner spoiler protection with reserved-item delete guard, and no-account reservations with recovery codes.
---

# ADR 0004: Authentication, Privacy, Spoiler Protection, and No-Account Reservations

## Status

Accepted.

## Context

The wishlist has a single owner and an open set of friends who receive shared links without creating accounts.
Three privacy and UX hazards shape this domain:
1. Guests given a budget-limited Secret Santa link must not be able to browse up to `/` or enumerate other views.
2. When the owner opens the admin UI (or edits via an AI agent) to add or tweak items, seeing which items are reserved would spoil gift surprises;
   however, accidentally deleting a gift a friend already bought is worse.
3. Friends in Russia frequently move between mobile CGNAT, home Wi-Fi, VPNs, and Telegram's in-app browser, so IP-based reservation pinning breaks easily while mandatory user accounts create unacceptable friction.

## Decision

### Schema Additions (`001_initial_schema.sql`)

```sql
CREATE TABLE owner_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_owner_sessions_expires_at ON owner_sessions(expires_at);

CREATE TABLE visitor_sessions (
  id TEXT PRIMARY KEY,
  recovery_token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE visitor_cookie_tokens (
  token_hash TEXT PRIMARY KEY,
  visitor_session_id TEXT NOT NULL REFERENCES visitor_sessions(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_visitor_cookie_tokens_session ON visitor_cookie_tokens(visitor_session_id);

CREATE TABLE reservations (
  item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  visitor_session_id TEXT NOT NULL REFERENCES visitor_sessions(id) ON DELETE CASCADE,
  reserved_at TEXT NOT NULL
);
CREATE INDEX idx_reservations_visitor_session ON reservations(visitor_session_id);
```

### Single-Owner Authentication (Web Session + Static Bearer)

- **Owner password:**
  Single owner credential stored as `OWNER_PASSWORD_HASH` (scrypt format `scrypt$<saltHex>$<derivedHex>` with parameters `N=16384`, `r=8`, `p=1`, `keylen=64`, `salt=16`), verified with `crypto.timingSafeEqual`.
  No `users` table is created.
- **Browser session cookie:**
  `POST /api/admin/session` (rate-limited at 10 attempts per 15 minutes per client IP) mints a 32-byte CSPRNG base64url token, stores its SHA-256 hex digest in `owner_sessions` with a 30-day expiry, and sets cookie `owner_session` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when `NODE_ENV === 'production'`, `Max-Age=2592000`).
  `DELETE /api/admin/session` deletes the row and clears the cookie.
- **Static Bearer token:**
  `API_TOKEN_HASH` stores the SHA-256 hex digest of an operator-provisioned high-entropy token.
  When `Authorization: Bearer <token>` is supplied on `/api/admin/*` or `/mcp`, its SHA-256 digest is compared via `crypto.timingSafeEqual`.
  If `API_TOKEN_HASH` is unset, Bearer authentication fails closed (`401` on `/api/admin/*`, `503` on `/mcp`).
- **CSRF defense:**
  State-changing `/api/admin/*` requests authenticated via `owner_session` cookie (not Bearer) must present an `Origin` (or fallback `Referer`) matching `APP_ORIGIN`;
  requests with a mismatched or missing origin return `403 FORBIDDEN`.

### Public Privacy & Non-Discoverability

- **Root `/` non-disclosure:**
  Root `/` never exposes wishlist items, views, or slugs to unauthenticated callers;
  all public shares live strictly under `/v/:slug` (frontend) and `/api/public/views/:slug` (API).
- **Anti-leak headers:**
  Every `/v/*` and `/api/public/views/*` response sets `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer` so shared slugs are neither indexed by crawlers nor leaked in `Referer` headers when friends click outbound store links.
- **Opaque 404s:**
  Unknown view slugs return `404 NOT_FOUND` without hinting at existing views.

### Owner Spoiler Protection & Reserved-Item Delete Guard

- **Zero reservation leakage:**
  All owner read endpoints (`GET /api/admin/items`, `GET /api/admin/items/:id`, `GET /api/admin/views`, `GET /api/admin/views/:id`, `GET /api/admin/views/:id/preview`) and **every** MCP tool omit reservation status, reservation counts, and visitor session data entirely.
- **Default-blocked deletion of reserved items:**
  `DELETE /api/admin/items/:id` checks `reservations` inside a SQLite `BEGIN IMMEDIATE` transaction.
  If a reservation row exists and `force=true` was not passed, the server aborts and returns `409 Conflict` with `{ error: { code: "ITEM_RESERVED", message: "..." } }`.
- **Explicit force override (admin HTTP only):**
  `DELETE /api/admin/items/:id?force=true` deletes the item (cascading its reservation row) after explicit owner confirmation in the UI.
  MCP's `delete_item` tool deliberately does **not** expose `force` so an AI agent cannot silently delete a reserved gift ([ADR 0005](0005-mcp-in-process-adapter.md)).
- **Archiving:**
  `POST /api/admin/items/:id/archive` is permitted regardless of reservation state and does not disclose whether the item was reserved or delete its reservation row.

### No-Account Visitor Reservations & Cross-Browser Recovery

- **Global reservation uniqueness:**
  Reservations attach to `items.id` (with `item_id PRIMARY KEY`), not to a view, so reserving an item in a Secret Santa view marks it reserved across every view containing that item.
- **View-membership authorization:**
  `POST` and `DELETE` on `/api/public/views/:slug/items/:itemId/reserve` must first evaluate view `slug` and verify that `itemId` belongs to that view;
  otherwise return `404 NOT_FOUND`.
  This prevents an outsider with one view slug from probing or reserving hidden items from another view.
- **Automatic visitor cookie:**
  On `POST .../reserve`:
  - If the request carries a valid `visitor_session` cookie (matching a row in `visitor_cookie_tokens`), that `visitor_session_id` is reused.
  - Otherwise, the server creates a new `visitor_sessions` row with a fresh 16-character Crockford-base32 uppercase recovery code (`XXXX-XXXX-XXXX-XXXX`, 80 bits of entropy, alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ` omitting ambiguous `I`, `L`, `O`, `U`), stores its SHA-256 digest (normalized without hyphens) in `recovery_token_hash`, mints a 32-byte base64url cookie token stored hashed in `visitor_cookie_tokens`, and sets the `visitor_session` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in prod, 1-year `Max-Age`).
  - Inside a `BEGIN IMMEDIATE` transaction, the server inserts `(item_id, visitor_session_id, reserved_at)`:
    - If `item_id` is already reserved by the **same** `visitor_session_id`, return `200` idempotently.
    - If `item_id` is already reserved by a **different** `visitor_session_id`, return `409 ALREADY_RESERVED`.
  - When a brand-new `visitor_sessions` row was minted during this request, the response includes `recoveryCode` once so the client can display a copyable code and magic link (`/v/<slug>#recover=<code>`, using a URL fragment so the secret never hits server logs or `Referer`).
- **On-demand recovery code rotation:**
  A visitor who already holds a valid `visitor_session` cookie (e.g. forgot to save their initial code) may call `POST /api/public/visitor/recovery-code` to rotate `visitor_sessions.recovery_token_hash` and receive a fresh `recoveryCode` without ever storing plaintext codes in SQLite.
- **Multi-device recovery redemption:**
  `POST /api/public/visitor/recover` (rate-limited at 10 attempts per 15 minutes per client IP) accepts `{ recoveryCode }`, normalizes whitespace/hyphens to uppercase, hashes it with SHA-256, looks up `visitor_sessions`, inserts a **new** row in `visitor_cookie_tokens` pointing to the same `visitor_session_id`, and sets the `visitor_session` cookie.
  Both the original browser and the newly recovered browser remain recognized simultaneously.
- **Unreserving:**
  `DELETE /api/public/views/:slug/items/:itemId/reserve` requires a valid `visitor_session` cookie (`401 UNAUTHORIZED` if absent/invalid).
  If reserved by this visitor, deletes the row and returns `200`;
  if not reserved at all, returns `200` idempotently;
  if reserved by a different visitor, returns `403 FORBIDDEN`.
- **Public view projection:**
  `GET /api/public/views/:slug` maps every item to `reservationStatus: 'available' | 'reserved_by_me' | 'reserved_by_other'` relative to the caller's optional `visitor_session` cookie, never leaking any visitor identifier.
  `visitor_sessions.last_seen_at` is updated only on mutating or recovery visitor actions (`reserve`, `unreserve`, `recovery-code`, `recover`) and left untouched on read-only `GET /api/public/views/:slug` so public reads stay strictly side-effect-free;
  if an inactive-visitor retention job is ever introduced later, switch to throttled read updates alongside an index and an active-reservation guard (since `reservations.visitor_session_id` uses `ON DELETE CASCADE`).

## Rejected Alternatives

- **IP-based reservation pinning:**
  Rejected because Russian mobile carriers (CGNAT) and VPN toggles routinely rotate IPs (locking visitors out of unreserving), while couples or roommates on shared Wi-Fi collide into one identity.
- **Friend accounts / magic-link email login:**
  Rejected as unnecessary friction for one-off holiday gift reservations and unnecessary PII storage.
- **Storing plaintext recovery codes in SQLite:**
  Rejected to uphold hashed-at-rest credential hygiene;
  one-time display on creation plus on-demand rotation covers every legitimate recovery flow.
- **Revealing reservations to the owner by default:**
  Rejected to preserve holiday gift surprises while still guarding against accidental deletion of reserved items.

## Consequences

- Friends can reserve gifts in one click without creating accounts, and switching from Telegram's in-app browser to Safari or Chrome is solved cleanly via a copyable recovery code or `#recover=` link.
- The owner never accidentally spoils surprises while managing the wishlist via the web UI or Hermes MCP, yet cannot silently delete an item a friend already claimed.
- Shared links do not leak via search engines, root `/` browsing, or outbound store `Referer` headers.
