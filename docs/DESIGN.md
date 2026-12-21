---
description: Visual design system — broadsheet/planner direction, colour and type tokens, ruled grid, skeuomorphic components, motion, and enforcement rules for the frontend.
---

# Design System: "Broadsheet & Planner"

Status: **Accepted** — approved by the user under `.rig/rules/ui-change-gate.md`.
Frontend packaging and runtime decisions live in [ADR 0007](adr/0007-frontend-packaging.md);
this document is the normative visual reference for the root (`/`), public share (`/v/:slug`), and owner admin (`/admin`) surfaces.

## 1. Direction

The app looks like a printed object, not a software product.
The public share page is the **front page of a small broadsheet**:
masthead, dateline, ruled columns, classified-style entries.
The owner admin is the **planner / ledger** of the same publication:
numbered ruled rows, dates in the margin, a pen-ink margin line.
Both share one token set, one type system, and one component kit;
only page layout differs.

Guiding principles:

1. **Ink on paper.**
   High contrast, flat colour, no gradients, no blur, no soft shadows, no translucency-as-decoration.
2. **Rules, not boxes.**
   Structure comes from 1px ink rules on a shared grid, not from floating cards with gaps.
3. **Square corners everywhere.**
   `border-radius: 0` on every element, with no exceptions in production CSS.
4. **One spot colour with one meaning.**
   Vermilion is "ink from a stamp or a pen" — it marks state, emphasis, and the hand of a person, never decoration.
5. **Typography over iconography.**
   Printer's glyphs and words, never emoji or icon libraries.
6. **Low-effort skeuomorphism, applied sparingly.**
   Stamps, a perforated tear-off sticker, index tabs, letterpress buttons — and nothing else.

## 2. Colour Tokens

All colours come from this table;
no other hex values may appear in frontend source outside the token stylesheet.

| Token | Light ("paper") | Dark ("inverted broadsheet") | Use |
| :--- | :--- | :--- | :--- |
| `--paper` | `#F4F0E6` | `#12110F` | Page background |
| `--paper-sunk` | `#EAE4D6` | `#1E1C18` | Sticker stock, pressed states, inset fields |
| `--ink` | `#111111` | `#F1ECE0` | Body text, rules, primary button fill |
| `--ink-2` | `#3A3631` | `#C9C2B4` | Secondary text (descriptions, captions, metadata) |
| `--vermilion` | `#B8321C` | `#FF5A3C` | Stamps, active tab bar, button hover offset, errors, margin line |
| `--rule-faint` | `--ink` at 18% | `--ink` at 22% | Decorative planner ruling only; never carries meaning |

Contrast requirements (WCAG 2.2):

- `--ink` on `--paper`:
  ≥ 15:1 in both modes.
- `--ink-2` on `--paper`:
  ≥ 9:1 in both modes — secondary text is still dark, never grey-on-grey.
- `--vermilion` on `--paper`:
  ≥ 4.5:1 in both modes (light ≈ 5.2:1, dark ≈ 6.1:1), so vermilion may carry text.
- No other text colour exists.
  Disabled or unavailable content uses `--ink-2` plus a typographic or stamp signal, never reduced opacity alone.

Dark mode is a true inversion of the broadsheet (light ink on near-black stock) with a brighter vermilion;
it is not a separate palette.
Mode defaults to `prefers-color-scheme` and can be toggled manually (persisted in `localStorage`).

## 3. Typography

All faces are self-hosted (OFL) with `latin`, `latin-ext`, and `cyrillic` subsets — `latin-ext` is required because it carries the `₽` glyph (U+20BD) — and are never loaded from a third-party CDN ([ADR 0007](adr/0007-frontend-packaging.md)).

| Role | Face | Sizes | Notes |
| :--- | :--- | :--- | :--- |
| Display | Playfair Display (700, 900, 700 italic) | ≥ 20px only | Mastheads, page titles, item names, modal titles |
| Body | PT Serif (400, 700, 400 italic) | 15–17px body, 13px captions | Descriptions, ledes, form text, buttons |
| Labels | PT Serif 700, uppercase, `letter-spacing: 0.08em` | 12px | Section labels, tab labels, datelines |
| Figures | JetBrains Mono (400, 700) | 13–16px | Prices, recovery codes, slugs, item numbers, stamps, toasts |

Rules:

- Minimum text size is 12px everywhere.
- Playfair Display is never used below 20px (its hairlines break up, especially in dark mode).
- Prices use `font-variant-numeric: tabular-nums` and are formatted with `Intl.NumberFormat` for the active locale.
- Russian copy uses «ёлочки» quotes, `—` dashes with spaces, and a non-breaking space before `₽` and inside digit groups;
  English copy uses “curly quotes”.
- Line length for body copy stays within 45–75 characters.

## 4. Grid, Rules, and Layout

- **Content column:**
  max width 1200px, centred, 24px side padding (16px below 640px).
- **Rules:**
  structural lines are `1px solid var(--ink)`.
  Planner ruling (admin ledger background lines) uses `--rule-faint`.
- **Masthead rule:**
  an Oxford rule under every masthead — `3px solid var(--ink)`, 2px gap, `1px solid var(--ink)` (heavy over hairline).
- **Shared-border item grid:**
  items tile with **zero gap**;
  the grid draws its outer top/left rule and every cell draws its right/bottom rule, so adjacent entries share one 1px line like newspaper columns.
  Responsive breakpoints (driven by real CSS media/container queries, never locked):
  1 column below 640px, 2 columns from 640px to 1023px, and 3 columns from 1024px.
  The toolbar (availability tabs + currency strip) stacks cleanly below 760px;
  admin ledger rows stack below 860px, and the view builder stacks above its live preview below 900px.
- **Spacing scale:**
  multiples of 4px (4, 8, 12, 16, 24, 32, 48).
- **Corners:**
  0 everywhere.
- **Elevation:**
  none, except the hard offsets listed in [Components](#5-components).

## 5. Components

### 5.1 Masthead, Sub-bar & Colophon (public page)

- **Top folio strip** (labels style, `--ink-2`):
  localized date on the left (e.g. «20 декабря 2026»), «Частное издание» / "Private edition" in the centre on desktop, and the **corner tear-off coupon stub** pinned to the top-right corner (see [Perforated Recovery Stub & Sticker](#57-perforated-recovery-stub--sticker)).
- **Title:**
  the view name in Playfair Display 900, 40–56px desktop / 30–36px mobile, centred, framed above and below by Oxford rules.
- **Broadsheet sub-bar:**
  a tight single-ruled bar directly beneath the lower Oxford rule placing the **item count and optional budget bounds directly in the centre** along the eye's vertical path beneath the title (e.g. «6 позиций» or «Бюджет · до 3 000 ₽ · 4 позиции» in JetBrains Mono), flanked by the language toggle (`РУС / ENG`) on the left and the theme toggle (`День / Ночь`) on the right.
- **Lede (optional):**
  rendered **only** when `view.description` is non-empty — PT Serif italic, 17px, centred, `max-width: 72ch` with `text-wrap: balance`.
  When `view.description` is blank, omit the lede block completely.
- **Footer (book colophon):**
  beneath an Oxford rule, plain editorial copy with zero technical jargon:
  «Частный список · доступ по прямой ссылке» / "Private list · direct link only" on the left, and the printer's imprint on the right — «Набрано `impatient0` · § `<year>`» / "Typeset by `impatient0` · § `<year>`" (with `impatient0` set in lowercase JetBrains Mono 700, prefixing «Курсы ориентировочные · » / "Converted prices are approximate · " only when a display currency is active; never display upstream FX provider names, refresh timestamps, or HTTP header details).

### 5.2 Item Entry (public grid cell)

Top to bottom:

1. **Number & rubric** — `№ 01` in JetBrains Mono 12px (`--ink-2`) on the left, first tag in labels style on the right.
2. **Photo or placeholder plate** — 4:3, `object-fit: cover`, framed by a 1px ink rule, followed by a uniform-height caption line in labels style showing the shop domain + ` ↗` (outbound link with `rel="noreferrer noopener"`).
   Items without a photo render a framed 4:3 **placeholder plate** on `--paper-sunk` with subtle diagonal ink hatching, corner crop marks, and a centred typographic label (`№ 05 · БЕЗ ФОТО` / `№ 05 · NO PHOTO`) so every row in the grid stays horizontally aligned.
   See [Photo Treatment](#54-photo-treatment).
3. **Name** — Playfair Display 700, 20–22px, spanning the full width of the cell so titles never collide with prices.
4. **Price** — on its own dedicated line directly beneath the name:
   JetBrains Mono 700, 16px;
   when a display currency is chosen, show `≈ 125 $` followed inline by `· 12 000 ₽` in `--ink-2` 13px.
   Items without a price show «Любой бюджет» / "Any budget" in labels style on the same line.
5. **Description** — PT Serif 15px, `--ink-2`.
6. **Tags** — inline `#tag` runs in PT Serif 700, 12px, `--ink-2`, `letter-spacing: 0.02em`, preserving original owner casing (see [Localization](#9-localization)), separated by ` · ` (no chips, no borders).
7. **Fixed-height action slot** — pinned to the cell bottom with a fixed `min-height` (`104px` desktop, `112px` touch), vertically centred, holding either the full-width primary button (see [Buttons](#55-buttons)) or the reservation stamp (see [Rubber Stamps](#56-rubber-stamps)).
   The fixed slot height guarantees zero vertical layout shift across the card or its neighbours when reserving or cancelling.

### 5.3 Ledger Row (admin)

- Numbered ruled rows on a planner background:
  a 1px `--vermilion` vertical margin line 56px from the left, `--rule-faint` row lines.
- Columns: `№` (mono) in the margin · 64×48 thumbnail (1px rule, always in colour) · name + tags · price (mono, right-aligned) · last-updated date (mono, `--ink-2`) · actions (secondary buttons).
- Archived rows render the name with a 1px ink strikethrough and an «АРХИВ» / "ARCHIVED" label.
- **Spoiler protection:**
  ledger rows, view previews, and every admin surface render zero reservation information ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)).
- Below 640px each row stacks into a ruled block (number + name line, meta line, action line).

### 5.4 Photo Treatment

- On devices with a fine pointer that can hover (`@media (hover: hover) and (pointer: fine)`), public photos render `filter: grayscale(1) contrast(1.05)` by default and switch to full colour while their entry is `:hover` or `:focus-within`.
- On all other devices (touch phones, tablets, touch laptops) photos always render in colour.
- Photos of items `reserved_by_other` stay greyscale on every device, as a secondary "unavailable" signal next to the stamp.
- Admin thumbnails are always in colour (the owner needs to identify items).
- Missing or failed images fall back to the 4:3 placeholder plate, never to a broken-image icon.

### 5.5 Buttons

Standard buttons are sharp rectangles, minimum 44px tall on touch devices and 36px on fine-pointer devices, text in PT Serif 700 at 15px.
Compact controls keep the 44px touch minimum but tighten on fine-pointer devices:
`.btn-sm` (28px height, 13px text), `.rubric-btn` (28px height, 12px text), and `.cur-cell` (32px height, 13px mono text).

| Variant | Rest | Hover (fine pointer only) | Pressed |
| :--- | :--- | :--- | :--- |
| Primary | `--ink` fill, `--paper` text, 1px `--ink` border | `translate(-3px, -3px)` + `box-shadow: 3px 3px 0 var(--vermilion)` | `translate(0, 0)`, `--ink-2` fill, no shadow |
| Secondary | `--paper` fill, `--ink` text, 1px `--ink` border | `translate(-2px, -2px)` + `box-shadow: 2px 2px 0 var(--ink)` | `translate(0, 0)`, `--paper-sunk` fill |
| Destructive | `--paper` fill, `--vermilion` text and border | as Secondary with a `--vermilion` offset | `--vermilion` fill, `--paper` text |
| Text link | `--ink` text, 1px underline | `--vermilion` text | — |

- State changes are **instant** (no transitions) — a letterpress block, not an animation.
- On touch devices there is no lift;
  pressed state is the only feedback.
- Disabled buttons are not used for unavailable gifts — the stamp replaces the button.

### 5.6 Rubber Stamps

Reservation state on public entries is shown with an ink rubber stamp replacing the action button:

| State | Text (RU / EN) | Ink | Extra |
| :--- | :--- | :--- | :--- |
| `reserved_by_me` | «ВАШ ПОДАРОК» / "YOUR GIFT" | `--vermilion` | A compact secondary button «Отменить бронь» / "Cancel reservation" sits beneath the stamp |
| `reserved_by_other` | «ЗАБРОНИРОВАНО» / "RESERVED" | `--ink` at 70% | Entry name and description switch to `--ink-2`; photo stays greyscale |

Construction:

- JetBrains Mono 700 uppercase, `letter-spacing: 0.14em`, 15px, `padding: 9px 16px`, framed by a heavy outer border (`3px solid currentColor`) and a distinct inset inner rule (`1.5px solid currentColor` with a 3px gap).
- **Natural position & rotation jitter:**
  derive rotation (`−8°` to `−2.5°` or `+2.5°` to `+8°`, skipping near-horizontal angles) and subtle translation (`dx` in `±14px`, `dy` in `±4px`) deterministically from `hash(item.id)` so stamps look hand-pressed across cards yet stay stable across reloads.
- **Ink dirt mask:**
  a deterministic procedural SVG alpha-cutout mask (crisp paper-tooth micro-specks plus subtle, small dry-pressure patches that keep overall stamp density strong, with no `<filter>` dependency so it renders reliably across Chrome, Safari, and Telegram WebView) applied via `mask-image` gives visibly distressed rubber-stamp ink texture across borders and letter strokes while preserving bold legibility.
  Ship a fixed set of 6 mask variants and select one by hashing the item ID, so stamps on one page never look identical.
  No raster texture files.
- A stamp never covers the item name or price;
  it sits inside the fixed-height action slot at the bottom of the entry.
- Accessibility: the stamp text is real text, with the full status conveyed in the accessible name.

### 5.7 Perforated Recovery Stub & Sticker

- **Corner tear-off coupon stub (always visible on `/v/:slug`):**
  a compact perforated newspaper-ear coupon pinned to the top-right corner of the masthead on `--paper-sunk`, framed by a dashed cut-line along its inner edges with a `✂` glyph so it reads as a corner meant to be clipped or torn off.
  Before reserving it reads «✂ Есть код?» / "✂ Have a code?";
  once a visitor session exists it reads «✂ Мой код» / "✂ My code" with a 3px `--vermilion` corner bar.
  Clicking it opens the recovery modal.
- **Tear-off recovery sticker (first reservation):**
  shown once after a visitor's first reservation returns `recoveryCode` ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)) as a non-blocking `position: fixed` top-pinned overlay (full-width top inset on mobile, shrink-wrapped top-right on `>= 640px`, zero layout shift and no backdrop lock, layered below modals and toasts):
  - `--paper-sunk` stock, 1px `--ink` border, hard `box-shadow: 3px 3px 0 var(--ink)` on the floating slip (`2px 2px 0 var(--ink)` on inline `.sticker` boxes).
  - Top header strip shows the labels-style prompt («Код для другого браузера» / "Code for another browser") on the left and a right-pointing over/under crossed-blade inline SVG scissors dismiss button (`aria-label` «Оторвать» / "Tear off") on the right, separated from the body by an uninterrupted **perforation** (a row of 6px holes punched via radial-gradient to `--paper` along a dashed rule).
  - Compact body row: the code in JetBrains Mono 700 at 15px (`XXXX-XXXX-XXXX-XXXX`, selectable, `whitespace-nowrap`), a primary icon-only copy button with a monochrome two-overlapping-rectangles inline SVG (`aria-label` «Скопировать код» / "Copy code"), and a secondary «Ссылка» / "Link" button (`aria-label` «Скопировать ссылку» / "Copy link", copies `/v/<slug>#recover=<code>`).
  - Dismissing via the scissors button removes it instantly;
    the code stays reachable later via the masthead ticket stub.

### 5.8 Index Tabs, Wrapping Rubric Strip & Ruled Currency Strip

- **Index tabs (primary sections & availability):**
  - A horizontal row of rectangular tabs sitting on a 1px `--ink` baseline.
  - Inactive tab: `--ink-2` text in labels style, 1px `--ink` top/left/right borders, `--paper-sunk` fill, sitting 4px lower than the active tab.
  - Active tab: `--paper` fill, `--ink` text, a 3px `--vermilion` top bar, and no bottom border, so it merges into the page below like a physical index divider.
  - Public page availability row:
    «Свободные» / «Все» / «Мои брони», defaulting to **«Свободные» / "Available"** on load.
  - Admin tab rows: «Подарки» / «Подборки» sections and active/archived filters.
- **Wrapping rubric (`#tag`) strip (public page):**
  a `flex-wrap: wrap` row of crisp rectangular 1px-bordered tag buttons (`#tag` plus «Все» / "All") sitting directly above the item grid (active tag inverted `--ink` fill / `--paper` text with a 2px `--vermilion` top accent).
  Wrapping ensures every category stays visible and reachable on narrow desktop and 360px mobile without hidden off-screen scroll traps.
- **Ruled currency strip (public page):**
  replaces any native currency dropdown with a newspaper-style ruled conversion bar labelled `ВАЛЮТА` / `CURRENCY` followed by four adjacent 1px-ruled cells:
  `Оригинал` / `Original` (no conversion), `₽` (`RUB`), `$` (`USD`), and `€` (`EUR`).
  The active cell inverts (`--ink` fill, `--paper` text);
  no "Other currency" menu is shown on `/v/:slug`.

### 5.9 Inputs & Selects

- 1px `--ink` border, `--paper` fill, `--ink` text, 0 radius, 40px minimum height (44px on touch).
- Labels above fields in labels style.
- Validation errors: field border and message in `--vermilion`, message prefixed with `☞`.
- Native `<select>` styled flat with a custom `▾` glyph.

### 5.10 Modals & Toasts

- Modal: `--paper` slip, 1px `--ink` border, Oxford rule under the title, `box-shadow: 6px 6px 0 var(--ink)`, max width 520px;
  backdrop uses `--ink` at 45% in light mode and `--paper` at 72% in dark mode, with no blur.
- The `409 ITEM_RESERVED` guard modal has a `--vermilion` labels-style kicker («ВНИМАНИЕ» / "WARNING"), offers «В архив» (primary) and «Удалить всё равно» (destructive), and maps to `DELETE ...?force=true` only on explicit confirmation ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)).
- Toast: a teleprinter strip — `--ink` fill, `--paper` text, JetBrains Mono 13px, bottom-centre, auto-dismiss after 3s, announced via `aria-live="polite"`.

### 5.11 Root `/` Page

A static masthead-only page («Приватный вишлист» / "Private wishlist") with one sentence explaining that lists are shared by direct link.
It renders no data, no view names, and no link to `/admin` ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)).

## 6. Texture & Glyphs

- **Paper texture:**
  none on the page surface.
  Up to 4 faint ink specks/blots (inline SVG, `--ink` at 6% light / 3% dark) sit at fixed positions in the outer page margins only, never behind text, and are hidden below 1280px viewport width.
- **Glyphs (allowed):**
  `№`, `§`, `☞`, `✂`, `↗`, `←`, `⌘`, `≈`, `✕`, `↻`, `▾`, `·`, `—`, `«»`.
  Use inline SVG if a glyph is missing from the font stack.
- **Forbidden:**
  emoji, icon fonts, and icon component libraries.

## 7. Motion

- Interactive state changes (buttons, tabs, toggles, modals) are instant.
- The only transition is photo colourisation on hover (`filter` 150ms ease-out).
- Under `prefers-reduced-motion: reduce`, even that transition is removed.

## 8. Accessibility

- Focus ring: `outline: 2px solid var(--ink); outline-offset: 2px` on every focusable element, never removed.
- Tap targets ≥ 44×44px on touch devices (inline metadata links inside dense admin ledger rows, such as the shop-domain link beside `#tag` runs, stay inline to preserve row rhythm).
- All state is conveyed in text (stamps, labels), never by colour alone.
- Language attribute (`lang="ru"` / `lang="en"`) follows the active locale.

## 9. Localization

- Russian and English.
  Default comes from `navigator.language` (`ru*` → Russian, otherwise English);
  a «РУС / ENG» toggle in the masthead overrides it and is persisted in `localStorage`.
- Item content (names, descriptions, tags) is shown exactly as the owner entered it;
  only UI chrome is translated.

## 10. Enforcement

These checks keep autonomous slices from drifting back to generic SaaS defaults:

- The Tailwind theme **replaces** (does not extend) `colors` with the tokens above, sets every `borderRadius` key to `0`, and replaces `boxShadow` with only `hard-2`, `hard-3`, and `hard-6` offsets.
- A frontend lint script (`frontend/scripts/design-lint.mjs`, run via `npm run lint:design` in the frontend verification gate and CI) fails on any `rounded-*`, `shadow-sm|md|lg|xl|2xl|inner`, `blur-*`, `backdrop-blur-*`, `bg-gradient-*`, raw hex colours outside the token stylesheet, or emoji in source.

## Rejected Alternatives

- **"Warm Editorial", "Crisp Studio", and "Tactile Bento" (first Slice 9 mockup):**
  Rejected as three palette swaps of the same rounded-card SaaS component kit, with low-contrast grey-on-grey text and emoji iconography.
- **Newsreader and Instrument Serif:**
  Rejected because their Google Fonts builds lack Cyrillic, and the UI is Russian-first.
- **Loading fonts from Google Fonts' CDN:**
  Rejected because it adds a third-party request (and IP disclosure) to every private `/v/:slug` load.
- **Permanent greyscale or halftone photos:**
  Rejected because gift buyers need true colour (e.g. "oatmeal or olive");
  greyscale is limited to the fine-pointer default and taken items.
- **Neo-brutalist heavy offset shadows on every element:**
  Rejected as its own trend cliché;
  hard offsets are reserved for buttons on hover, the recovery sticker, and modals.
- **Full-surface paper grain:**
  Rejected because it muddies body text and lowers effective contrast.
- **Raster stamp textures from the web:**
  Rejected for licensing uncertainty in a public repository and asset weight;
  procedural SVG masks are used instead.
- **Inline-flow, blocking-modal, or bottom-pinned first-reservation recovery slip:**
  Inline placement shifts the item grid downward (and can appear off-screen when scrolled);
  blocking modal overlays force an unnecessary dismissal on a passive reminder;
  bottom-pinned sheets collide with the bottom-centre teleprinter toast on mobile — a non-blocking top-pinned slip is used instead.
- **Global scissors close icon across all modals:**
  Rejected because scissors can read as "cut" on admin forms and delete-guard modals that lack a perforation;
  the scissors-cross dismiss icon stays exclusive to the perforated recovery slip while general modals keep `✕`.
