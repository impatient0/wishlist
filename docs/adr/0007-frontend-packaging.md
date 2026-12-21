---
description: Frontend packaging — Vite + React + TypeScript + Tailwind in a frontend/ package, self-hosted fonts, RU/EN and light/dark, served as static SPA assets by Fastify.
---

# ADR 0007: Frontend Packaging, Serving, and Client Conventions

## Status

Accepted (Slice 9 — visual design approved in [DESIGN.md](../DESIGN.md)).

## Context

[ADR 0002](0002-stack-and-module-architecture.md) deferred the frontend framework choice between Vite + React and a zero-bundler Preact + htm setup, pending the Slice 9 human UI gate.
Slices 10 (`/v/:slug`) and 11 (`/admin`) need a fixed toolchain, serving model, and client conventions so they can run as Gear 2 slices with zero open decisions.
The visual system itself is governed by [DESIGN.md](../DESIGN.md).

## Decision

### Package & Toolchain

- A separate `frontend/` package (own `package.json` and lockfile) using Vite, React, strict TypeScript, and Tailwind CSS.
- The Tailwind theme replaces the default palette, radii, and shadows with the [DESIGN.md](../DESIGN.md) tokens and enforcement rules.
- Fonts are self-hosted via `@fontsource` packages (Playfair Display, PT Serif, JetBrains Mono; `latin`, `latin-ext` for the `₽` glyph, and `cyrillic` subsets only) and bundled into the build output.
  No runtime request leaves the app's origin except owner-provided external item image URLs.
- Frontend unit tests use Vitest for pure logic (formatting, i18n, view-state reducers, stamp seeding);
  visual correctness remains a human browser check per `.rig/rules/ui-change-gate.md`.

### Client Conventions

- **Routing:**
  a single SPA with a minimal `location.pathname` switch over `/`, `/v/:slug`, and `/admin` — no router library.
- **Data access:**
  a thin typed `fetch` wrapper over the [ADR 0006](0006-api-contract.md) contract, sending `credentials: 'same-origin'` — no query/cache library.
- **Localization:**
  an in-repo RU/EN dictionary module — no i18n framework.
  Locale detection and persistence follow [DESIGN.md](../DESIGN.md#9-localization).
- **Colour mode:**
  `prefers-color-scheme` default plus a persisted manual toggle, applied via a `data-mode` attribute on `<html>`.
- **Recovery links:**
  `#recover=<code>` is read from `location.hash` on load, redeemed via `POST /api/public/visitor/recover`, and then removed from the URL with `history.replaceState` so the code is not left in history or shared by copy-paste.

### Build & Serving

- `npm run build` in `frontend/` emits static assets to `frontend/dist/`.
- The Docker builder stage builds the frontend and copies `frontend/dist/` into the runtime image;
  Fastify serves it with `@fastify/static` (hashed assets with immutable caching, `index.html` with `Cache-Control: no-cache`).
- `GET /`, `GET /v/:slug`, `GET /admin`, and `GET /admin/*` return the SPA `index.html`;
  `/api/*`, `/mcp`, `/uploads/*`, and `/health` keep their existing handlers, and unknown non-SPA paths keep the JSON `404`.
- `GET /` serves the static SPA shell (replacing the pre-frontend `{ service: 'wishlist' }` JSON response) while keeping its `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer` headers;
  the shell discloses no items, view names, or slugs ([ADR 0004](0004-auth-privacy-and-reservations.md)).
- Every `/v/*` HTML response carries `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer` ([ADR 0004](0004-auth-privacy-and-reservations.md)).
- Every `/admin` and `/admin/*` HTML response carries `Referrer-Policy: same-origin`, and the shared SPA `frontend/index.html` omits any global `no-referrer` meta tag so public routes remain `no-referrer` while cookie-authenticated `/api/admin/*` writes retain the `Referer` CSRF fallback from [ADR 0004](0004-auth-privacy-and-reservations.md).
- Local development runs the Vite dev server with a proxy for `/api`, `/uploads`, and `/mcp` to the Fastify process.

### Verification Gates

[`AGENTS.md`](../../AGENTS.md) defines a path-scoped frontend gate (`npm run typecheck && npm test && npm run lint:design && npm run build` inside `frontend/`) alongside the backend gate, and changes to [ADR 0006](0006-api-contract.md) DTOs, SPA serving in `src/server.ts`, or `Dockerfile`/`.dockerignore` require both gates.

## Rejected Alternatives

- **Zero-bundler vendored Preact + htm:**
  Rejected because Tailwind token enforcement, self-hosted font subsetting, and typed API DTOs all depend on a build step anyway.
- **Router, data-fetching, and i18n libraries (React Router, TanStack Query, i18next):**
  Rejected as unnecessary weight for three routes, a small REST surface, and two locales.
- **Separate frontend container or CDN hosting:**
  Rejected to keep the single-container deployment from [ADR 0002](0002-stack-and-module-architecture.md).

## Consequences

- Slices 10 and 11 can be dispatched as Gear 2 slices against a fixed toolchain and visual spec.
- The Docker build gains a frontend build step, but the runtime image stays a single Node process serving static files.
