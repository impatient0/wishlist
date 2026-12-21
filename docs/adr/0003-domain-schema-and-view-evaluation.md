---
description: SQLite schema for items, tags, images, unguessable views, dynamic plus manual overrides, and cached multi-currency FX conversion.
---

# ADR 0003: Domain Schema, Multi-Currency Conversion, and View Evaluation

## Status

Accepted.

## Context

The owner manages a master collection of wishlist items priced in different currencies (e.g. `RUB`, `USD`, `EUR`), with optional descriptions, links, tags, and images.
The owner creates named shareable views—either dynamic filter views (such as a Secret Santa budget cap that automatically includes newly added matching items) or manual selections—and shares each view via an unguessable link.
Friends visiting a shared view need reliable images (without broken marketplace hotlinks) and consistent price filtering across currencies even if an external exchange-rate API is temporarily unavailable.

## Decision

### Core SQLite Schema (`001_initial_schema.sql`)

Entity IDs are server-generated UUIDv4 strings (`crypto.randomUUID()`), and timestamps are ISO-8601 UTC strings (`YYYY-MM-DDTHH:MM:SS.sssZ`).
Monetary amounts are stored in uniform integer x100 minor units (`price_minor = Math.round(amount * 100)`) alongside an uppercase 3-letter ISO 4217 currency code (`price_currency`) to prevent IEEE-754 decimal drift across comparisons and conversions.

```sql
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  link TEXT,
  price_minor INTEGER,
  price_currency TEXT,
  image_kind TEXT,
  image_value TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(trim(name)) BETWEEN 1 AND 200),
  CHECK ((price_minor IS NULL) = (price_currency IS NULL)),
  CHECK (price_minor IS NULL OR price_minor >= 0),
  CHECK (price_currency IS NULL OR length(price_currency) = 3),
  CHECK ((image_kind IS NULL) = (image_value IS NULL)),
  CHECK (image_kind IS NULL OR image_kind IN ('upload', 'url'))
);

CREATE TABLE item_tags (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (item_id, tag)
);
CREATE INDEX idx_item_tags_tag ON item_tags(tag);

CREATE TABLE views (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  selection_mode TEXT NOT NULL CHECK (selection_mode IN ('dynamic', 'manual')),
  filter_currency TEXT,
  min_price_minor INTEGER,
  max_price_minor INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(trim(name)) BETWEEN 1 AND 120),
  CHECK (min_price_minor IS NULL OR min_price_minor >= 0),
  CHECK (max_price_minor IS NULL OR max_price_minor >= 0),
  CHECK (
    min_price_minor IS NULL
    OR max_price_minor IS NULL
    OR min_price_minor <= max_price_minor
  ),
  CHECK (
    (min_price_minor IS NULL AND max_price_minor IS NULL)
    OR filter_currency IS NOT NULL
  ),
  CHECK (
    selection_mode = 'dynamic'
    OR (filter_currency IS NULL AND min_price_minor IS NULL AND max_price_minor IS NULL)
  )
);

CREATE TABLE view_filter_tags (
  view_id TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (view_id, tag)
);

CREATE TABLE view_item_overrides (
  view_id TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('include', 'exclude')),
  PRIMARY KEY (view_id, item_id)
);
CREATE INDEX idx_view_item_overrides_item ON view_item_overrides(item_id);

CREATE TABLE fx_rates (
  currency TEXT PRIMARY KEY,
  rate_from_usd REAL NOT NULL CHECK (rate_from_usd > 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE fx_metadata (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  provider TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  base_currency TEXT NOT NULL DEFAULT 'USD'
);
```

Authentication and reservation tables (`owner_sessions`, `visitor_sessions`, `visitor_cookie_tokens`, `reservations`) live in the same initial migration and are governed by [ADR 0004](0004-auth-privacy-and-reservations.md).

### Schema Amendment: Uploaded Image Dimensions (`002_item_image_dimensions.sql`)

To support aspect-ratio-driven modular card sizing on the public vintage broadsheet ad-grid ([DESIGN.md](../DESIGN.md#4-grid-rules-and-layout)) with zero client-side layout shift, a follow-up migration adds two nullable integer columns to `items`:

```sql
ALTER TABLE items ADD COLUMN image_width INTEGER CHECK (image_width IS NULL OR image_width > 0);
ALTER TABLE items ADD COLUMN image_height INTEGER CHECK (image_height IS NULL OR image_height > 0);
```

Application and repository invariants guarantee `(image_width IS NULL) = (image_height IS NULL)` and clear both columns to `NULL` whenever an item's image is removed or switched to an external URL (`image_kind = 'url'`).
On local image upload (`POST /api/admin/items/:id/image`), `src/modules/items/images.ts` parses pixel width and height directly from the validated JPEG (SOF0–SOF3/SOF5–SOF7/SOF9–SOF11/SOF13–SOF15 markers, respecting EXIF Orientation tags 5–8 if present or raw frame dimensions), PNG (IHDR), GIF (logical screen descriptor), or WebP (VP8/VP8L/VP8X) header bytes using pure Node `Buffer` header reads without decoding full pixel buffers.
On server startup after migrations run, a lightweight idempotent backfill inspects any existing `image_kind = 'upload'` rows where `image_width IS NULL`, reads their local file headers from `<DATA_DIR>/uploads/`, and populates `image_width` and `image_height` (leaving unreadable or missing files `NULL` without blocking startup).

### Schema Amendment: Uploaded Image Framing & Uniform Background (`003_item_image_analysis.sql`)

To let the public broadsheet packer distinguish expendable uniform margins (common on marketplace product cutouts) from foreground subjects and frame photos without clipping ([DESIGN.md](../DESIGN.md#4-grid-rules-and-layout)), a follow-up migration adds nullable framing columns and an idempotency timestamp to `items`:

```sql
ALTER TABLE items ADD COLUMN image_bg_color TEXT
  CHECK (image_bg_color IS NULL OR (length(image_bg_color) = 7 AND substr(image_bg_color, 1, 1) = '#'));
ALTER TABLE items ADD COLUMN image_content_left REAL
  CHECK (image_content_left IS NULL OR (image_content_left >= 0 AND image_content_left < 1));
ALTER TABLE items ADD COLUMN image_content_top REAL
  CHECK (image_content_top IS NULL OR (image_content_top >= 0 AND image_content_top < 1));
ALTER TABLE items ADD COLUMN image_content_right REAL
  CHECK (image_content_right IS NULL OR (image_content_right > 0 AND image_content_right <= 1));
ALTER TABLE items ADD COLUMN image_content_bottom REAL
  CHECK (image_content_bottom IS NULL OR (image_content_bottom > 0 AND image_content_bottom <= 1));
ALTER TABLE items ADD COLUMN image_analyzed_at TEXT;
```

Application and repository invariants guarantee:

- All four `image_content_*` columns are either all non-null (with `left < right` and `top < bottom`, normalized to `[0, 1]` in EXIF-oriented display space) or all `NULL`.
- `image_bg_color` is an uppercase `#RRGGBB` hex string when a uniform outer border is detected, or `NULL` for full-bleed photos.
- All six columns are cleared to `NULL` whenever an item's image is removed or switched to an external URL (`image_kind = 'url'`).
- On local image upload (`POST /api/admin/items/:id/image`) and via an idempotent startup backfill scanning `image_kind = 'upload' AND image_analyzed_at IS NULL`, the backend decodes the image using `sharp` (prebuilt `linux-x64` binary, configured with `sharp.cache(false)` and `sharp.concurrency(1)` to stay well within the `< 100 MiB RSS` memory budget in [ADR 0002](0002-stack-and-module-architecture.md)), applies `.rotate()` for EXIF orientation, and downscales to at most `128×128` RGB pixels:
  1. Sample the outer border pixels and compute the median border RGB color;
     if at least `85%` of border pixels lie within a bounded color distance of that median (absorbing mild JPEG compression noise), record `image_bg_color` and flood-fill inward from the border to compute the tight foreground bounding box (`image_content_left/top/right/bottom`).
  2. For full-bleed photos (`image_bg_color = NULL`), compute a lightweight gradient/Sobel edge-energy focal region on the downscaled buffer to populate `image_content_*` (or leave `NULL` on near-blank frames) and record `image_analyzed_at` so startup backfill never re-decodes already-analyzed uploads.
  3. Unreadable or corrupted upload files are logged and skipped without blocking startup.

### Field Normalization & Validation Invariants

- **Item `name`:**
  Trimmed string, 1..200 characters.
- **Item `description`:**
  String, 0..4000 characters (default `""`).
- **Item `link`:**
  Optional `http://` or `https://` URL, max 2048 characters;
  `javascript:`, `data:`, and other schemes are rejected with `400 VALIDATION_ERROR`.
- **Item `price`:**
  Optional `{ amount: number, currency: string }` where `amount` is finite, `>= 0`, and rounded to 2 decimal places into `price_minor`, and `currency` matches `^[A-Z]{3}$`.
- **Item `tags`:**
  Optional array of up to 20 tags per item;
  each tag is trimmed, lowercased using Unicode case folding, deduplicated, 1..40 characters, matching `^[\p{L}\p{N}_-]+$` (explicitly supporting both Latin and Cyrillic tags).
- **Item `image`:**
  - Local uploads (`image_kind = 'upload'`) accept JPEG, PNG, WebP, or GIF up to **5 MiB**, verified by file magic bytes (never trusting only `Content-Type` or file extension), written atomically under `<DATA_DIR>/uploads/<uuid>.<ext>`, and served at `GET /uploads/<filename>` with strict filename validation (`^[0-9a-f-]+\.(jpg|png|webp|gif)$`), `X-Content-Type-Options: nosniff`, and `Cache-Control: public, max-age=31536000, immutable`.
  - Replacing an uploaded image, switching to an external URL, clearing the image, or deleting an item removes the orphaned file from `<DATA_DIR>/uploads/`.
  - External URLs (`image_kind = 'url'`) accept validated `http://` or `https://` URLs up to 2048 characters (useful when creating items via MCP).
  - Automatic product-page scraping is explicitly out of scope for MVP due to low ROI and marketplace anti-bot churn.

### View Semantics & Evaluation Algorithm

- **Unguessable slug:**
  Every view receives a server-generated 16-byte CSPRNG base64url slug (22 URL-safe characters, 128 bits of entropy) upon creation;
  slugs are never sequential and never reused.
- **Archived exclusion:**
  Items with `archived_at IS NOT NULL` are **never** returned by public view evaluation (even if manually pinned via `'include'`).
- **`manual` mode:**
  - `filter_currency`, `min_price_minor`, `max_price_minor`, and `view_filter_tags` must all be empty/null;
    `'exclude'` overrides are rejected in `manual` mode.
  - Evaluation returns every non-archived item that has an `'include'` row in `view_item_overrides`.
  - Adding new items to the master wishlist never adds them automatically to a `manual` view.
- **`dynamic` mode:**
  - Start from all non-archived items.
  - Drop any item with an `'exclude'` row in `view_item_overrides`.
  - Include any item with an `'include'` row unconditionally (even if it has no price or falls outside price/tag rules).
  - For all remaining items:
    1. If `view_filter_tags` is non-empty, require at least one matching tag (**OR** semantics, e.g. `books` or `games`).
    2. If `min_price_minor` or `max_price_minor` is non-null, exclude items whose `price_minor` is `NULL`;
       otherwise convert `item.price_minor` from `item.price_currency` to `view.filter_currency` and require `convertedMinor >= min_price_minor` (if set) and `convertedMinor <= max_price_minor` (if set).
  - A `dynamic` view with no price bounds and no tags acts as an automatically updating "Full Wishlist" view behind its own unguessable slug.
- **Deterministic ordering:**
  Evaluated view items sort by `created_at DESC, id ASC`.

### Multi-Currency Exchange Rate Caching

- **Primary upstream provider:**
  `https://open.er-api.com/v6/latest/USD` (no API key required; covers ~160 ISO currencies including `RUB`, `USD`, `EUR`, `GBP`, `CNY`, `TRY`, `KZT`).
- **Fallback upstream provider:**
  `https://www.cbr-xml-daily.ru/daily_json.js` (Central Bank of Russia daily JSON; computes `rate_from_usd` cross rates via `RUB` so `RUB` conversions remain available if the primary endpoint is blocked or unreachable).
- **Cache lifecycle:**
  Rates are persisted in SQLite (`fx_rates`, `fx_metadata`) inside a single transaction.
  On server startup, if `fx_metadata` is absent or older than `FX_REFRESH_INTERVAL_MS` (default 12 hours), the server triggers a non-blocking refresh and schedules periodic refreshes via an `.unref()` timer (8-second timeout per upstream request).
  If both providers fail, previously cached SQLite rates continue serving without interrupting the app.
- **Conversion math:**
  - If `sourceCurrency === targetCurrency`, return `amountMinor` directly without requiring an FX lookup.
  - Otherwise compute `Math.round(amountMinor * (targetRateFromUsd / sourceRateFromUsd))`.
  - If either currency is absent from `fx_rates`, throw `FX_UNAVAILABLE` (`503`) rather than silently dropping items or producing wrong prices.
- **Display currency conversion:**
  Public view reads accept an optional `?currency=XXX` query parameter that attaches a `convertedPrice` object alongside each priced item's original `price` plus `fxUpdatedAt` metadata.

## Rejected Alternatives

- **Frankfurter (`api.frankfurter.app` / ECB):**
  Rejected because the ECB discontinued `RUB` reference rates in March 2022, breaking the primary currency needed for Russian wishlists.
- **Live FX HTTP fetch per request:**
  Rejected because it introduces external latency, rate-limit risk, and availability failures onto every public page load.
- **Single-mode views without `selection_mode`:**
  Rejected because an empty filter (`min_price = null, max_price = null, tags = []`) would be ambiguous between "all items" and "manual-only selection".
- **AND-matching for `view_filter_tags`:**
  Rejected because typical gift views group categories ("books OR board games") rather than requiring multiple tags on every item.
- **Automated URL/OpenGraph scraping for adding items:**
  Rejected for MVP because Russian and global e-commerce sites aggressively block headless scraping, making it high maintenance for a single-user tool.
- **Server-side remote probing of external `imageUrl` dimensions:**
  Rejected to avoid outbound SSRF exposure, third-party hotlink blocking, and write-path latency;
  external URLs store `image_width = NULL, image_height = NULL` (and null framing metadata) and fall back to deterministic square-slot placement on the client.
- **YOLO / ONNX object detection (`yolov8n` / `yolo11n`) for subject bounding boxes:**
  Rejected because ONNX Runtime violates the `< 100 MiB RSS` / 0-swap VPS memory budget ([ADR 0002](0002-stack-and-module-architecture.md)) and COCO's 80 fixed classes miss the majority of niche wishlist items (switch testers, wax beads, incense boxes, paint markers, drip coffee boxes);
  deterministic border-flood uniform-background trim plus gradient-energy focal detection via `sharp` is class-agnostic, ~3 ms per upload, and fits the VPS footprint.
- **Pure-JS/WASM multi-format image decoders instead of `sharp`:**
  Rejected due to extra WebP/JPEG/EXIF glue complexity when `sharp` ships prebuilt `linux-x64` binaries for GHCR builds and runs cleanly under `cache(false)` and `concurrency(1)`.

## Consequences

- Creating a dynamic view (such as a Secret Santa budget view) automatically reflects newly added items in any currency via local SQLite FX rates.
- Items without prices never sneak past a price-capped dynamic view unless the owner explicitly pins them with an `'include'` override.
- Uploaded images are served from the VPS itself, avoiding third-party hotlink blocking and CDN throttling.
