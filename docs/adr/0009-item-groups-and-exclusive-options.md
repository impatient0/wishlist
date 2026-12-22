---
description: Catalog-level mutually exclusive item groups, at-most-one reservation invariant with 409 conflict guard, atomic option switching, REST/MCP contracts, and public/admin projection rules.
---

# ADR 0009: Mutually Exclusive Item Groups and Choice Slots

## Status

Accepted.

## Context

Some wishlist entries represent a single gift slot with multiple distinct options across different price points (for example, three mechanical keyboard models priced from $210 to $495 where the owner wants at most one).
Friends should be able to compare alternatives and choose an option matching their budget while guaranteeing that once any option is reserved, no other friend can claim a sibling option across any shared view.
At the same time, existing domain invariants must remain intact:
dynamic budget and tag views ([ADR 0003](0003-domain-schema-and-view-evaluation.md)) must continue filtering individual options by price and tags, single-owner spoiler protection ([ADR 0004](0004-auth-privacy-and-reservations.md)) must never leak reservation state during normal browsing or editing, and MCP tools ([ADR 0005](0005-mcp-in-process-adapter.md)) must stay in parity with admin APIs.

## Decision

### Catalog-Level Schema (`004_item_groups.sql`)

Exclusivity is modeled at the catalog level by grouping standard `items` rows under a lightweight `item_groups` entity rather than replacing `items` with a nested parent-variant schema.
Every option remains a first-class row in `items` (preserving local image uploads, `sharp` framing metadata, individual multi-currency prices, links, tags, archiving, view overrides, and single-item reservations).

```sql
CREATE TABLE item_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_item_id TEXT REFERENCES items(id) ON DELETE SET NULL,
  cover_image_kind TEXT,
  cover_image_value TEXT,
  cover_image_width INTEGER CHECK (cover_image_width IS NULL OR cover_image_width > 0),
  cover_image_height INTEGER CHECK (cover_image_height IS NULL OR cover_image_height > 0),
  cover_image_bg_color TEXT
    CHECK (cover_image_bg_color IS NULL OR (length(cover_image_bg_color) = 7 AND substr(cover_image_bg_color, 1, 1) = '#')),
  cover_image_content_left REAL
    CHECK (cover_image_content_left IS NULL OR (cover_image_content_left >= 0 AND cover_image_content_left < 1)),
  cover_image_content_top REAL
    CHECK (cover_image_content_top IS NULL OR (cover_image_content_top >= 0 AND cover_image_content_top < 1)),
  cover_image_content_right REAL
    CHECK (cover_image_content_right IS NULL OR (cover_image_content_right > 0 AND cover_image_content_right <= 1)),
  cover_image_content_bottom REAL
    CHECK (cover_image_content_bottom IS NULL OR (cover_image_content_bottom > 0 AND cover_image_content_bottom <= 1)),
  cover_image_analyzed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(trim(name)) BETWEEN 1 AND 120),
  CHECK ((cover_image_kind IS NULL) = (cover_image_value IS NULL)),
  CHECK (cover_image_kind IS NULL OR cover_image_kind IN ('upload', 'url')),
  CHECK (NOT (cover_item_id IS NOT NULL AND cover_image_kind IS NOT NULL))
);

ALTER TABLE items ADD COLUMN group_id TEXT REFERENCES item_groups(id) ON DELETE SET NULL;
CREATE INDEX idx_items_group_id ON items(group_id);
```

Application and repository invariants:

- **Group `name`:**
  Trimmed string, 1..120 characters.
- **Group `description`:**
  Optional shared note for friends, 0..4000 characters (default `""`).
- **Cover selection & fallback:**
  A group may optionally specify either a member item cover (`cover_item_id`, which must reference an item whose `group_id = item_groups.id`) or a dedicated cover image (`cover_image_kind` `'upload'` or `'url'`, reusing the exact upload validation, `<DATA_DIR>/uploads/` storage, `sharp` framing analysis, and orphan cleanup pipeline from [ADR 0003](0003-domain-schema-and-view-evaluation.md)).
  When an item referenced by `cover_item_id` leaves the group (its `group_id` changes or becomes `NULL`) or is deleted, `cover_item_id` is cleared to `NULL`.
  When no dedicated cover is set and `cover_item_id` is null, unvisible in the active view, or photo-less, single-cover rendering falls back deterministically to the **last visible item in creation order** (`created_at DESC, id ASC`) that has an image (or typographic display ad if no visible option has an image).
- **Group deletion:**
  `DELETE /api/admin/groups/:id` ungroups member items via `ON DELETE SET NULL` and removes any orphaned uploaded cover file without deleting items, altering reservations, or disclosing reservation state.

### At-Most-One Reservation Invariant & `409 GROUP_RESERVATION_CONFLICT`

Reservations remain stored as **one concrete row** per claimed option in `reservations(item_id PRIMARY KEY, visitor_session_id, reserved_at)` ([ADR 0004](0004-auth-privacy-and-reservations.md)).
Synthetic sibling rows are never inserted into `reservations`, and `items.archived_at` is never mutated by visitor reservations.

The domain enforces an unconditional invariant:
**at most one item sharing a non-null `group_id` may exist in `reservations` at any time.**

1. **Visitor reserve and atomic option switching (`POST /api/public/views/:slug/items/:itemId/reserve`):**
   - First verify `itemId` is visible in `slug` ([ADR 0004](0004-auth-privacy-and-reservations.md)).
   - Inside a `BEGIN IMMEDIATE` transaction, inspect all `reservations` rows whose `item_id` belongs to `itemId`'s `group_id`:
     - No reservation in group: insert `(itemId, visitorSessionId, nowIso)` and return `200 { itemId, reservationStatus: "reserved_by_me", recoveryCode? }`.
     - Same `itemId` already reserved by same `visitorSessionId`:
       return `200` idempotently.
     - Different sibling `prevItemId` in the same group reserved by the **same** `visitorSessionId`:
       atomically swap the reservation (`DELETE` `prevItemId` and `INSERT` `itemId` inside the same `BEGIN IMMEDIATE` transaction, leaving zero snipe window) and return `200 { itemId, reservationStatus: "reserved_by_me", switchedFromItemId: prevItemId }`.
     - Any item in the group reserved by a **different** `visitorSessionId`:
       abort with `409 ALREADY_RESERVED`.
2. **Owner group assignment guard (`409 GROUP_RESERVATION_CONFLICT`):**
   - Whenever an admin or MCP write assigns one or more items into a group (`POST /api/admin/groups`, `PATCH /api/admin/groups/:id`, `POST /api/admin/items`, `PATCH /api/admin/items/:id`), the repository checks inside `BEGIN IMMEDIATE` how many items in the resulting group membership have rows in `reservations`.
   - If `0` or `1` member is reserved, the write succeeds silently with zero spoiler disclosure.
   - If `2` or more members are already reserved, the write aborts with `409 Conflict` and `{ error: { code: "GROUP_RESERVATION_CONFLICT", message: "..." } }`, deliberately omitting which specific items or visitors collided.
   - No `?force=true` override is provided because forcing two already-reserved items into one group would permanently violate the invariant without cancelling a friend's reservation.
3. **Reserved-item delete guard:**
   - Deleting an unreserved sibling item succeeds silently without leaking whether another sibling is reserved;
     only deleting the specifically reserved item triggers `409 ITEM_RESERVED` ([ADR 0004](0004-auth-privacy-and-reservations.md)).

### View Evaluation & Public Projection (`ADR 0003` & `ADR 0006` Amendment)

- **Item-level evaluation unchanged:**
  Dynamic (`minPrice`, `maxPrice`, `filterTags`, overrides) and manual view evaluation ([ADR 0003](0003-domain-schema-and-view-evaluation.md)) continue evaluating individual non-archived `items` rows.
  A budget-capped view naturally admits only options whose prices fall within its bounds.
- **Public view payload (`GET /api/public/views/:slug`):**
  - Each `PublicItem` gains `groupId: string | null`, and `reservationStatus` expands to `'available' | 'reserved_by_me' | 'reserved_by_other' | 'reserved_by_me_sibling'`:
    - `'reserved_by_me'` — this exact item is reserved by the caller.
    - `'reserved_by_me_sibling'` — a different item in this item's group is reserved by the caller.
    - `'reserved_by_other'` — either this item or a sibling in its group (even one filtered out of this view) is reserved by another visitor.
    - `'available'` — no item in this item's group is reserved.
  - The response gains `groups: PublicItemGroup[]`, where each entry is `{ id, name, description, coverItemId, coverImage: ItemImage | null }`.
  - To prevent leaking the existence of pricier or filtered-out siblings, `groups` includes **only** groups that have at least **2** items in the evaluated view (and `PublicItem.groupId` is projected as `null` when only 1 item of that group appears in the view).
- **Client-side filtering and folding pipeline:**
  - Public availability (`available`, `all`, `mine`) and `#tag` rubric filters run on individual items **before** folding by `groupId`:
    - `available` keeps only `reservationStatus === 'available'`.
    - `mine` keeps only `reservationStatus === 'reserved_by_me'` (always 1 concrete item per claimed group, rendering as a plain single-item card with zero group chrome on the grid).
    - `all` keeps all items.
  - Surviving items sharing a non-null `groupId` fold into a **Unified Choice Card** when `>= 2` items survive, or fall back seamlessly to a **normal single-item card** when only `1` item survives (for example, after selecting a tag carried by only one option).
  - Inside a Choice Card and its Group Catalogue Slip modal, options sort ascending by FX-normalized price (falling back to original currency and `created_at DESC, id ASC` for unpriced items).
  - Visual rules for Choice Cards, inline desktop Group Catalogue Slips, mobile Classifieds Rows drawers, the non-destructive "Pick another option" flow from `My picks`, and the Admin Ledger adjacent-row bracket are governed by [DESIGN.md](../DESIGN.md).

### HTTP REST API Additions (`ADR 0006` Amendment)

- **`AdminItem` DTO:**
  Adds `groupId: string | null`.
  `POST /api/admin/items` and `PATCH /api/admin/items/:id` accept optional `groupId?: string | null` (`400 VALIDATION_ERROR` on unknown group ID; `409 GROUP_RESERVATION_CONFLICT` if joining creates `>= 2` reserved items in the group).
- **`AdminItemGroup` DTO (never exposes reservations):**

```json
{
  "id": "uuid",
  "name": "PC Mechanical Keyboard",
  "description": "Happy with any one of these depending on budget.",
  "coverItemId": null,
  "coverImage": null,
  "itemIds": ["uuid-1", "uuid-2", "uuid-3"],
  "createdAt": "2026-12-22T12:00:00.000Z",
  "updatedAt": "2026-12-22T12:00:00.000Z"
}
```

- **Admin Group Routes (`/api/admin/groups`, owner cookie+CSRF or Bearer auth):**

| Method & Path | Request | Response |
| :--- | :--- | :--- |
| `GET /api/admin/groups` | — | `200 { groups: AdminItemGroup[] }` |
| `POST /api/admin/groups` | `{ name, description?, itemIds?, coverItemId?, coverImageUrl? }` | `201 { group: AdminItemGroup }`; `400 VALIDATION_ERROR`; `409 GROUP_RESERVATION_CONFLICT` |
| `GET /api/admin/groups/:id` | — | `200 { group: AdminItemGroup }`; `404 NOT_FOUND` |
| `PATCH /api/admin/groups/:id` | Partial `{ name?, description?, itemIds?, coverItemId?, coverImageUrl? }` (`null` clears nullable fields; `itemIds` replaces full membership when provided) | `200 { group: AdminItemGroup }`; `400 VALIDATION_ERROR`; `404 NOT_FOUND`; `409 GROUP_RESERVATION_CONFLICT` |
| `DELETE /api/admin/groups/:id` | — | `200 { deleted: true, id }`; `404 NOT_FOUND` |
| `POST /api/admin/groups/:id/cover` | `multipart/form-data` field `file` (JPEG/PNG/WebP/GIF, max 5 MiB; clears `coverItemId`) | `200 { group: AdminItemGroup }`; `404`; `413`; `415` |
| `DELETE /api/admin/groups/:id/cover` | — | `200 { group: AdminItemGroup }` (clears `coverImage` & `coverItemId` and deletes local cover file if uploaded) |

- **Public Reserve Response (`POST /api/public/views/:slug/items/:itemId/reserve`):**
  Returns `200 { itemId, reservationStatus: "reserved_by_me", recoveryCode?: string, switchedFromItemId?: string }`.

### MCP Tool Surface Additions (`ADR 0005` Amendment)

- `create_item` and `update_item` accept optional `groupId: string | null`.
- New tools reusing the shared Fastify JSON Schemas and omitting all reservation state:

| Tool | `readOnlyHint` | `destructiveHint` | Behavior |
| :--- | :--- | :--- | :--- |
| `list_item_groups` | `true` | `false` | List all item groups with `itemIds` and cover metadata |
| `get_item_group` | `true` | `false` | Fetch a single item group by `id` |
| `create_item_group` | `false` | `false` | Create a group (`name`, `description`, `itemIds`, `coverItemId`, `coverImageUrl`); returns `{ isError: true }` on `GROUP_RESERVATION_CONFLICT` |
| `update_item_group` | `false` | `false` | Patch group metadata, membership, or cover (`coverItemId` / `coverImageUrl`); returns `{ isError: true }` on `GROUP_RESERVATION_CONFLICT` |
| `delete_item_group` | `false` | `true` | Delete a group by `id` (ungroups member items without deleting them) |

- **Explicit MCP exclusions (added to [ADR 0005](0005-mcp-in-process-adapter.md) parity list):**
  Binary cover upload and dedicated cover-delete routes (`POST /api/admin/groups/:id/cover`, `DELETE /api/admin/groups/:id/cover`) remain browser-only;
  agents set or clear `coverItemId` or external `coverImageUrl` via `create_item_group` and `update_item_group`.

## Rejected Alternatives

- **Per-view grouping inside `ViewBuilder`:**
  Rejected because exclusivity must hold across all views (e.g. a $500 option claimed in a Full Wishlist must block a $200 sibling in a budget-capped Secret Santa view) and should not be recreated per view.
- **Auto-archiving sibling items on reservation:**
  Rejected because mutating `items.archived_at` leaks reservation state to `/admin` and MCP (violating [ADR 0004](0004-auth-privacy-and-reservations.md)) and collides with owner-initiated archiving.
- **Inserting synthetic reservation rows for every sibling:**
  Rejected because it inflates `My picks` counts, recovery counts, and reserved-item delete guards.
- **Silently allowing `>= 2` already-reserved items into one group to avoid any spoiler:**
  Rejected because breaking the at-most-one invariant grants false expectations of duplicate protection;
  blocking only the `>= 2` conflict with `409 GROUP_RESERVATION_CONFLICT` (mirroring `409 ITEM_RESERVED` in [ADR 0004](0004-auth-privacy-and-reservations.md)) preserves both the invariant and zero spoilers for all 0- or 1-reserved groups.
- **Replacing `items` with a nested parent-item / `item_variants` table:**
  Rejected because it duplicates image upload, `sharp` framing analysis, FX conversion, and override machinery while breaking natural per-option filtering in dynamic budget views.
- **Pairwise N-to-N item links:**
  Rejected because mutually exclusive gift options are disjoint equivalence classes (same-category slots);
  pairwise links introduce cycle, transitivity, and orphan-edge complexity with no user benefit.
- **Modal-on-modal option details or cancelling on "Pick another option" click:**
  Rejected because nested modals break mobile bottom-sheet ergonomics, and cancelling eagerly risks losing a friend's reservation if they dismiss the picker;
  in-place modal switching preserves the existing reservation until an atomic swap is confirmed.

## Consequences

- Friends can compare mutually exclusive gift options across budgets in one unified Choice Card and swap options atomically without race conditions.
- Dynamic budget views and `#tag` rubrics continue filtering at the individual-item level, collapsing single-survivor groups into normal item cards without leaking hidden options.
- The "at most one active reservation per group" invariant holds unconditionally across HTTP, MCP, and SQLite.
