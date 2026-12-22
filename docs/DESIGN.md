---
description: Visual design system — broadsheet/planner direction, colour and type tokens, ruled grid, skeuomorphic components, motion, and enforcement rules for the frontend.
---

# Design System: "Broadsheet & Planner"

Status: **Accepted** — approved by the user under `.rig/rules/ui-change-gate.md`.
Frontend packaging and runtime decisions live in [ADR 0007](adr/0007-frontend-packaging.md);
this document is the normative visual reference for the root (`/`), public share (`/v/:slug`), and owner admin (`/admin`) surfaces.

## 1. Direction

The app looks like a printed object, not a software product.
The public share page is the **front page & display-ad sheet of a small broadsheet**:
masthead, dateline, modular guttered vintage advertisement boxes, varied printer's rules, occasional ink-block polarity, and typographic notices.
The owner admin is the **planner / ledger** of the same publication:
numbered ruled rows, dates in the margin, a pen-ink margin line.
Both share one token set, one type system, and one component kit;
only page layout differs.

Guiding principles:

1. **Ink on paper.**
   High contrast, flat colour, no gradients, no blur, no soft shadows, no translucency-as-decoration.
2. **Ink rules and press boxes, not floating SaaS cards.**
   Structure comes from crisp 1px–3px ink rules on a modular broadsheet lattice — tight paper gutters separating bordered display ads on `/v/:slug`, and shared hairline rows in the `/admin` ledger — never rounded floating cards with soft elevation shadows.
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
| Display | Playfair Display (700, 900, 700 italic) | ≥ 20px only | Mastheads, page titles, wide/tall desktop ad titles, no-photo display ads, modal titles |
| Body | PT Serif (400, 700, 400 italic) | 12–17px (14–17px compact card titles & body, 12–13px inline snippets & captions) | Compact card titles, descriptions, ledes, form text, buttons |
| Labels | PT Serif 700, uppercase, `letter-spacing: 0.08em` | 12px | Section labels, tab labels, rubric kickers, datelines |
| Figures | JetBrains Mono (400, 700) | 12–17px | Prices, recovery codes, slugs, item numbers, stamps, toasts |

Rules:

- Minimum text size is 12px everywhere.
- Playfair Display is never used below 20px (its hairlines break up, especially in dark mode).
- Prices use `font-variant-numeric: tabular-nums` and are formatted with `Intl.NumberFormat` for the active locale.
- Russian copy uses «ёлочки» quotes, `—` dashes with spaces, and a non-breaking space before `₽` and inside digit groups;
  English copy uses “curly quotes”.
- Line length for body copy stays within 45–75 characters.

## 4. Grid, Rules, and Layout

- **Content sheet:**
  public share pages (`/v/:slug`) widen to `max-width: 1760px`, centred, with `10px` side padding below `640px`, `24px` from `640px` to `1439px`, and `34px` from `1440px` upward;
  masthead prose (view description lede) stays constrained to `max-width: 72ch`.
  The `/admin` planner/ledger and root `/` notice keep `max-width: 1200px` for comfortable reading and form ergonomics.
- **Rules:**
  structural lines are `1px solid var(--ink)` (with `2px`–`3px` accents on vintage display-ad frames and Oxford rules).
  Planner ruling (admin ledger background lines) uses `--rule-faint`.
- **Masthead rule:**
  an Oxford rule under every masthead — `3px solid var(--ink)`, 2px gap, `1px solid var(--ink)` (heavy over hairline).
- **Modular half-cell broadsheet ad-grid (public `/v/:slug`):**
  items tile as guttered vintage display-ad boxes (`8px` gap below `640px`, `10px` from `640px` to `1359px`, `11px` from `1360px` upward) on a `2C` half-cell CSS Grid sub-lattice (`4 / 6 / 8 / 10 / 12` equal sub-columns) with uniform half-row tracks (`grid-auto-rows`: `132px` below `640px`, `146px` from `640px` to `1359px`, `148px` from `1360px` upward).
  Logical column breakpoints (driven by real responsive viewport widths, never locked):
  2 columns below `640px`, 3 columns from `640px` to `1023px`, 4 columns from `1024px` to `1359px`, 5 columns from `1360px` to `1679px`, and 6 columns from `1680px`.
  - **Mobile (`< 640px`, 2 columns / 4 sub-tracks):**
    cards allow vertical stretching only, at `1×` (`2×2` sub-cells) or `1.5×` (`2×3` sub-cells);
    no horizontal spanning and no `2×` vertical stretching on mobile.
    Cards pack shortest-column-first across the 2 columns (rows may misalign naturally, with zero internal gaps and optional `1×`/`1.5×` bottom-edge balancing when `N >= 2`).
  - **Desktop (`>= 640px`, 3–6 columns / `2C` sub-tracks):**
    cards support `1×`, `1.5×`, and `2×` spans in both axes — `1×1` (`2×2`), `1.5×1` (`3×2`), `2×1` (`4×2`), `1×1.5` (`2×3`), and `1×2` (`2×4`), allowing `1.5×1.5` (`3×3`) or `2×1.5` (`4×3`) only as tail-squaring adjustments.
    A deterministic pure-TypeScript skyline packer computes explicit `grid-column` / `grid-row` placements synchronously on render while enforcing the **no-width-1-valley invariant** (zero internal holes) and a bounded tail search targeting a **best-effort razor-straight bottom edge** for `N >= cols`.
    When `N < cols` (tiny filtered rubrics), fall back to natural left-aligned placement without stretching items across the full sheet.
  - **Photo-slot-aware aspect packing (zero layout shift):**
    derived synchronously from persisted `image.width` / `image.height` and `image.contentBox` / `image.bgColor` ([ADR 0003](adr/0003-domain-schema-and-view-evaluation.md), [ADR 0006](adr/0006-api-contract.md)).
    Rather than mapping raw image aspect ratios onto outer card spans, the packer evaluates each candidate `(w, h)` placement (and layout mode on desktop `1.5×1`) against the **actual rendered `.entry-plate` aspect ratio** for the active column count `cols`, ribbon presence, and description presence:
    - **`1×1` (`2×2`):**
      vertical stack whose leftover `.entry-plate` is landscape (`~1.5–2.0`).
    - **`1.5×1` (`3×2`, dual-mode on desktop):**
      - **Horizontal split** (`44%` left plate, `~0.60–0.74` portrait slot) for portrait/tall-subject photos.
      - **Top-plate stacked** (full-width top plate above compact title, 2-line description, and price, `~2.0–2.4` wide landscape slot) for wide/landscape-subject photos.
    - **`2×1` (`4×2`):**
      horizontal split (`47%` left plate, `~0.88–1.05` square-ish slot).
    - **`1×1.5` (`2×3`):**
      vertical stack (`~0.90–1.10` square-ish slot on desktop, `~0.76` portrait on mobile).
    - **`1×2` (`2×4`):**
      vertical stack (`~0.61–0.73` portrait slot).
      The packer scores moves directly by photo-crop distortion (using `contentBox` safe-trim bounds `[minSafeAR, maxSafeAR]` when present), prioritizes avoiding severe cropping over strict creation-order preservation via lookahead (`6–8`), and applies a soft anti-banding penalty against 3+ identical `(w, h)` spans on the same horizontal baseline so rows interlock organically.
      When `image` is null, prefer `1×1` (typographic display ad).
      When `image` is an external URL (or unmeasured) with null dimensions, prefer square-ish slots (`1×1.5` or `2×1`, `slotAR ≈ 0.9–1.0`) rather than extreme portrait splits so worst-case cropping stays bounded across unknown orientations.
- **Responsive toolbars & admin layouts:**
  the public toolbar (availability tabs + currency strip) stacks cleanly below `780px`;
  admin ledger rows stack below `860px`, and the view builder stacks above its live preview below `900px`.
- **Spacing scale:**
  multiples of 4px (4, 8, 12, 16, 24, 32, 48), with tight 8–11px ad-sheet gutters.
- **Corners:**
  0 everywhere.
- **Elevation:**
  none, except the hard offsets listed in [Components](#5-components).

## 5. Components

### 5.1 Masthead, Sub-bar & Colophon (public page)

- **Top folio strip** (labels style, `--ink-2`):
  localized date on the left (e.g. «20 декабря 2026»), «Частное издание» / "Private edition" in the centre on desktop, and the **corner tear-off coupon stub** pinned to the top-right corner (see [Perforated Recovery Stub & Sticker](#57-perforated-recovery-stub--sticker)).
- **Title:**
  the view name in Playfair Display 900, 42–52px desktop / 28px mobile (tighter 10px vertical padding below `640px` so the first ad row sits above the fold), centred, framed above and below by Oxford rules.
- **Broadsheet sub-bar:**
  a tight single-row, single-ruled bar directly beneath the lower Oxford rule on both mobile and desktop (`1fr auto 1fr`) placing the **item count and optional budget bounds directly in the centre** along the eye's vertical path beneath the title (e.g. «6 позиций» or «Бюджет · до 3 000 ₽ · 4 позиции» in JetBrains Mono), flanked by the language toggle (`РУС / ENG`) on the left and the theme toggle (`День / Ночь`) on the right.
- **Lede (optional):**
  rendered **only** when `view.description` is non-empty — PT Serif italic, 16–17px desktop / 14.5px mobile, centred, `max-width: 72ch` with `text-wrap: balance`.
  When `view.description` is blank, omit the lede block completely.
- **Footer (book colophon):**
  beneath an Oxford rule, plain editorial copy with zero technical jargon:
  «Закрытый тираж · по адресной рассылке» / "Private circulation · direct dispatch only" on the left, and the printer's imprint on the right — «Набрано `impatient0` · § `<year>`» / "Typeset by `impatient0` · § `<year>`" (with `impatient0` set in lowercase JetBrains Mono 700, prefixing «Курсы ориентировочные · » / "Converted prices are approximate · " only when a display currency is active; never display upstream FX provider names, refresh timestamps, or HTTP header details).

### 5.2 Item Entry (public vintage broadsheet ad card)

Each grid entry is a compact, guttered vintage newspaper advertisement box acting as a single full-card button that opens the [Catalogue Slip Modal](#510-modals--toasts) (no inline 1-click Reserve button and no fixed-height `.action-slot` on grid cards).
Sequential `№ XX` numbers are omitted from public grid cards so small packer lookahead swaps never read as out of order;
cards carry a `§ <first-tag>` rubric kicker instead.

Programmatic vintage variety (frame, polarity, header ribbon, `1×1` archetype, and price callout) is derived deterministically from the shop link's second-level domain key (falling back to `hash(item.id)` when `item.link` is empty or invalid), so items from the same shop share one cosmetic finish while card size, `split` vs `stacked` layout, and photo framing stay strictly photo-driven (stable across reloads, using only the canonical colour tokens and `border-radius: 0`, with every font size ≥ 12px):

- **Four printer's frame styles** (corner-square frames are explicitly excluded):
  1. **Single rule** (`1px solid var(--ink)`, ~40% of cards as quiet breathing room).
  2. **Double hairline** (`2px solid var(--ink)` outer + `3px` inset `1px` inner rule).
  3. **Oxford bars** (`3px solid var(--ink)` top and bottom bars + `1px` inner top/bottom hairlines, `1px` sides).
  4. **Dashed coupon** (`1px solid var(--ink)` outer + `3px` inset `1.5px dashed` inner rule).
- **Polarity & header ribbons:**
  - Most cards sit on `--paper` with `--ink` text;
    roughly 1 in 4 cards sets its rubric kicker inside a solid inverted **header ribbon** (`--card-fg` fill, `--card-bg` uppercase text).
  - Roughly 1 in 9 photo cards (across all card dimensions, so multi-item shops stay consistent) and ~50% of photo-less cards use **Ink-Block polarity**:
    in light mode (`data-mode="light"`), `--card-bg` flips to `--ink` with `--paper` ink and a `--paper` inner rule;
    in dark mode (`data-mode="dark"`), ink-block cards soften to `--paper-sunk` with a `2px solid var(--ink)` outer border so dark mode never renders blinding cream slabs.
- **Compositions by card shape & photo presence:**
  - **`1×1` photo card:**
    alternates deterministically between **catalogue** (rubric → flexing photo plate → left-aligned PT Serif 700 14–15px title clamped to 2 lines) and **vintage poster** (rubric → centred title → flexing photo plate).
    Both show an **inline clamped description snippet** (2 lines of PT Serif 12–13px, shown on both mobile and desktop whenever `item.description` is non-empty) and a bottom price callout (plus subtle shop host `domain ↗` when space allows).
    The photo plate uses `flex: 1 1 0; min-height: 76px; object-fit: cover` inside the fixed half-row track so cards without descriptions give extra room to the photo instead of leaving dead whitespace.
  - **`1.5×1` (`3×2`) dual-mode wide cards (desktop):**
    - **Horizontal split (portrait/tall subjects):**
      flexing photo plate on the left (`44%` width) beside a right column holding the rubric kicker, Playfair Display 700 headline (≥ 20px on `>= 1024px`; PT Serif 700 17px on narrower tablet columns), **3–4 lines of clamped description**, price callout, and shop host.
    - **Top-plate stacked (wide/landscape subjects):**
      rubric header, full-width flexing landscape photo plate on top, Playfair Display 700 headline (≥ 20px on `>= 1024px`; PT Serif 700 17px on tablet) clamped to 1–2 lines, **2 lines of clamped description**, and bottom price callout + shop host row.
  - **`2×1` (`4×2`) wide split banner cards (desktop):**
    horizontal split — flexing square-ish photo plate on the left (`47%` width) beside a right column holding the rubric kicker, Playfair Display 700 headline (≥ 20px), **4–5 lines of clamped description**, price callout, and shop host.
  - **`1×1.5` & `1×2` tall column cards:**
    rubric kicker + centred headline at top (PT Serif 700 16–17px on mobile / `1×1.5`, Playfair Display 700 20px on desktop `1×2`), flexing portrait photo plate, **3–4 lines of clamped description**, and centred price callout.
  - **Photo-less items (`image === null`):**
    rendered as bold **Typographic Display Ads** rather than empty placeholders — `— § —` ornament, centred Playfair Display 900 title (20–22px), short Oxford rule, up to 4 lines of PT Serif italic description, and a centred price callout.
    The hatched `PlaceholderPlate` remains the fallback when a configured photo fails to load and for admin thumbnails.
- **Three vintage price callouts** (JetBrains Mono 700 tabular figures, ≥ 12px; converted prices show `≈ 125 $` + `· 12 000 ₽`, unpriced items show «Любой бюджет» / "Any budget"):
  hairline-flanked centred (`── 7 500 ₽ ──`), sunken `--card-sunk` price ticket (`1px` border), or inverted `--card-fg` price tag.
- **Fine-pointer hover:**
  cards lift with an instant `translate(-2px, -2px)` and `3px 3px 0 var(--ink)` hard offset (`var(--vermilion)` on light-mode ink-block cards) while photos colourise per [Photo Treatment](#54-photo-treatment).
- **Reservation signal on grid cards:**
  reserved cards display an enlarged raw distressed rubber stamp (no card wash or blur) centred over the whole card across all geometries — including photo-less typographic display ads — so the reservation status reads unmistakably like a stamped broadsheet clipping.
  On light-mode ink-block (`pol-ink`) cards only, the stamp mounts on a crisp `--paper` backing slip (with a hard `4px` `--vermilion` offset for `reserved_by_me`) so it never disappears into the `--ink` background.
- **Unified Choice Cards (mutually exclusive item groups, [ADR 0009](adr/0009-item-groups-and-exclusive-options.md)):**
  - When at least **2** surviving items in the active availability and `#tag` filter share a `groupId`, they fold into one **Choice Card** displaying the group rubric + option count ribbon (`3 варианта` / `3 options`), group title, price range callout (`$210 – $495` or FX-converted range), and one card-overlay rubber stamp when claimed (`YOUR GIFT` / `RESERVED`).
    When only **1** item survives (for example, in a budget-capped view, a narrow `#tag` rubric, or the `My picks` tab), it renders as a normal single-item card with zero group chrome.
  - **Multi-panel ruled specimen strip (when no dedicated custom cover is set):**
    - On **desktop (`>= 640px`)**, show up to 2 or 3 options side-by-side in a horizontal ruled strip separated by crisp `1px solid var(--card-fg)` vertical rules (with per-panel corner price tags), occupying `2×1` (`4×2`) for 3+ options or `1.5×1` (`3×2`) for 2 options.
    - On **mobile (`< 640px`)**, stack up to 2 or 3 option panels **vertically** separated by crisp `1px solid var(--card-fg)` horizontal rules inside a `1×1.5` (`2×3` sub-cells) tall card, preserving the `1×` / `1.5×` mobile height cap with no `2×4` stretching.
  - **Single cover mode:**
    When the owner explicitly configures a dedicated cover image (or selects single-cover presentation), render a standard single photo plate (falling back to the last visible item in creation order that has a photo per [ADR 0009](adr/0009-item-groups-and-exclusive-options.md)).

### 5.3 Ledger Row (admin)

- Numbered ruled rows on a planner background:
  a 1px `--vermilion` vertical margin line 56px from the left, `--rule-faint` row lines.
- Columns: `№` (mono) in the margin · 64×48 thumbnail (1px rule, always in colour) · name + tags · price (mono, right-aligned) · last-updated date (mono, `--ink-2`) · actions (secondary buttons).
- Archived rows render the name with a 1px ink strikethrough and an «АРХИВ» / "ARCHIVED" label.
- **Spoiler protection:**
  ledger rows, view previews, and every admin surface render zero reservation information ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)).
- **Grouped items in the main ledger ([ADR 0009](adr/0009-item-groups-and-exclusive-options.md)):**
  groups are managed directly inside the main «Подарки» / "Gifts" tab (never as a separate top-level admin tab).
  - Grouped items are forcibly reordered to sit **strictly adjacent** beneath a compact `--paper-sunk` group header band (group title, option count, price range, active cover summary, and «Настроить группу» / "Edit group" action), anchored at the first member's ledger position.
  - A crisp `1px solid var(--ink)` vertical rail sits `6px` right of the `56px` vermilion margin line (`x = 62px`), starting at the exact vertical midpoint (`50%`) of the first item and ending at the exact vertical midpoint (`50%`) of the last item, with a `1px × 7px` horizontal tick at `50%` pointing right toward **every** grouped item (`┌` / `├` / `└`).
  - Grouped thumbnails keep the exact same `14px` horizontal gap from the **tips of the horizontal ticks** as ungrouped thumbnails keep from the vermilion margin line (`83px` vs `70px`), while `№ XX` numbers remain centred in the `56px` margin column.
- Below 640px each row stacks into a ruled block (number + name line, meta line, action line).

### 5.4 Photo Treatment

- On devices with a fine pointer that can hover (`@media (hover: hover) and (pointer: fine)`), public photos render `filter: grayscale(1) contrast(1.05)` by default and switch to full colour while their entry is `:hover` or `:focus-within`.
- On all other devices (touch phones, tablets, touch laptops) photos always render in colour.
- Photos of items `reserved_by_other` stay greyscale on every device, as a secondary "unavailable" signal next to the stamp.
- Admin thumbnails are always in colour (the owner needs to identify items).
- Missing or failed images fall back to the hatched placeholder plate, never to a broken-image icon (items with `image === null` on `/v/:slug` render typographic display ads per [Item Entry](#52-item-entry-public-vintage-broadsheet-ad-card)).
- **Focal framing & uniform-background matte fallback ([ADR 0003](adr/0003-domain-schema-and-view-evaluation.md)):**
  - When `image.contentBox` is persisted, centre `object-position` on the foreground box so off-centre subjects never clip before empty margin does.
  - For full-bleed photos (`image.bgColor === null`), always render `object-fit: cover`.
  - For uniform-background product packshots (`image.bgColor !== null`), render `object-fit: cover` while the assigned slot only trims expendable background margin, and switch to `object-fit: contain` over an inner media backdrop painted with `image.bgColor` whenever `cover` would clip the foreground `contentBox`.
    Apply the desktop hover greyscale/contrast filter to that inner media wrapper (keeping `.card-stamp-wrap` outside it at card level) so the matte colour tracks the filtered photograph seamlessly without greyscaling vermilion stamps.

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
| `reserved_by_me` | «ВАШ ПОДАРОК» / "YOUR GIFT" | `--vermilion` | In the Catalogue Slip modal, a full-width secondary button «Отменить бронь» / "Cancel reservation" replaces the stamp |
| `reserved_by_other` | «ЗАБРОНИРОВАНО» / "RESERVED" | `--ink` | Entry name and description switch to `--ink-2`; photo stays greyscale |

Construction:

- **Footer stamp (Catalogue Slip modal for `reserved_by_other` only):**
  JetBrains Mono 700 uppercase, `letter-spacing: 0.13em` (`0.10em` for 10+ character labels), `22px` desktop / `18px` mobile (`19px` / `15px` for 10+ character labels), `padding: 10px 20px` desktop / `8px 14px` mobile, framed by a heavy outer border (`4px` desktop / `3.5px` mobile `solid currentColor`) and a distinct inset inner rule (`1.5px solid currentColor`).
  On `reserved_by_me` modals, omit the stamp and render the full-width secondary «Отменить бронь» / "Cancel reservation" button directly.
- **Card-overlay raw stamp (public grid cards):**
  JetBrains Mono 700 uppercase, `letter-spacing: 0.08em`, `clamp(18px, 10.6cqw, 28px)` (`clamp(14px, 8.8cqw, 23.5px)` and `letter-spacing: 0.04em` for 10+ character labels like `ЗАБРОНИРОВАНО`), `border-width: 4px`, `padding: 10px 16px` (`9px 10px` for long labels), rendered raw with zero card wash or blur directly over the full `.entry-card` (`z-index: 10`, `pointer-events: none`).
  Only on light-mode `pol-ink` cards does the stamp mount on a `--paper` backing slip (`3px` mobile / `4px` desktop padding, plus a hard `4px` `--vermilion` offset on `reserved_by_me`) to stay legible against the inverted `--ink` background;
  dark-mode `pol-ink` cards render raw.
- **Natural position & rotation jitter:**
  derive rotation (`−8°` to `−2.5°` or `+2.5°` to `+8°`, skipping near-horizontal angles) and subtle translation (`dx` in `±14px`, `dy` in `±4px` in the modal footer; `dx` in `±6px` scaled `0.5×` on `< 640px` mobile and `dy` in `±14px` on card-overlay stamps) deterministically from `hash(item.id)` so stamps look hand-pressed across cards yet stay stable across reloads.
- **Ink dirt mask:**
  a deterministic procedural SVG alpha-cutout mask (crisp paper-tooth micro-specks plus subtle, small dry-pressure patches that keep overall stamp density strong, with no `<filter>` dependency so it renders reliably across Chrome, Safari, and Telegram WebView) applied via `mask-image` gives visibly distressed rubber-stamp ink texture across borders and letter strokes while preserving bold legibility.
  Ship a fixed set of 6 mask variants and select one by hashing the item ID, so stamps on one page never look identical.
  No raster texture files.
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

- **Standard Modal:**
  `--paper` slip, 1px `--ink` border, Oxford rule under the title, `box-shadow: 6px 6px 0 var(--ink)`, max width 520px;
  backdrop uses `--ink` at 45% in light mode and `--paper` at 72% in dark mode, with no blur.
- **Catalogue Slip Modal (public item detail, reservation & shop link):**
  opened by clicking or tapping any public ad card, using a 3-zone flex layout (pinned header, scrollable body, pinned action footer) that adapts between desktop and mobile:
  - **Desktop (`>= 640px`):**
    centred `--paper` modal (`max-width: 540px`, `max-height: 88dvh`, `1px solid var(--ink)`, `box-shadow: 6px 6px 0 var(--ink)`).
    Pinned header displays the `#tag` rubric kicker, Playfair Display 700 24px title, `✕` close button, and Oxford rule.
    Scrollable body holds a height-capped (`270px`), `object-fit: contain` photo frame on `--paper-sunk` (so portrait and panoramic photos render uncropped), a ruled price bar with the outbound shop link button (`domain ↗`, `rel="noreferrer noopener"`), the full uncut description in PT Serif 15.5px, and all inline `#tags`.
    Pinned footer holds either the full-width primary «Забронировать» / "Reserve" button (available), a full-width secondary «Отменить бронь» / "Cancel reservation" button (`reserved_by_me`), or the enlarged hand-pressed [Rubber Stamp](#56-rubber-stamps) (`reserved_by_other`).
  - **Mobile (`< 640px`):**
    full-width **docked bottom editorial sheet** (`max-height: 88dvh`, `border-top: 3px solid var(--ink)`, `1px` side borders, square corners, zero shadow) so the modal fits completely inside narrow phone screens:
    pinned compact header (Playfair Display 700 20px title + 44×44 `✕` + Oxford rule), scrollable body with a height-capped `contain`-fit photo plate (`height: min(30dvh, 195px)`), compact price + shop button row, full description + `#tags`, and a **pinned thumb-zone action footer** keeping `Reserve` (available), full-width `Cancel reservation` (`reserved_by_me`), or the enlarged footer stamp (`reserved_by_other`) always visible without scrolling.
- **Group Catalogue Slip Modal (mutually exclusive options, [ADR 0009](adr/0009-item-groups-and-exclusive-options.md)):**
  opened from a Choice Card (or in-place via «Выбрать другой вариант» / "Pick another option" from a reserved single-item slip on `My picks`, never modal-on-modal):
  - **Desktop (`>= 640px`):**
    centred `--paper` modal (`max-width: 640px`, `max-height: 88dvh`) with pinned group header (option count, price range, Playfair Display title, optional shared note, `✕`, Oxford rule) and scrollable body rendering **full inline details for all visible options** sorted ascending by price, separated by `1px` rules.
    - *Available:*
      each option shows a primary `Reserve` button.
    - *Reserved by me:*
      the chosen option gets a `4px --vermilion` left accent, `--paper-sunk` stock, `YOUR GIFT` badge, and `Cancel reservation`;
      unpicked siblings render in `--ink-2` with greyscale photos, a muted availability badge, and a secondary `Switch to this option` button.
    - *Reserved by other:*
      all options render in `--ink-2` with greyscale photos and no action buttons, and a single `RESERVED` rubber stamp sits in the pinned modal footer without identifying which option was claimed.
  - **Mobile (`< 640px`):**
    docked bottom editorial sheet (`max-height: 88dvh`) rendering all visible options as compact **Classifieds Rows** (`68×51` thumbnail, 2-line title + shop/tag subline, price + status badge/`▾`) so all 2–3 options fit simultaneously above the fold without instructional helper hints.
    Tapping any row toggles its inline dashed-rule `--paper-sunk` drawer containing the uncropped photo, price + shop link, full description, `#tags`, and full-width `Reserve` / `Switch to this option` / `Cancel reservation` button.
  - **Non-destructive «Выбрать другой вариант» / "Pick another option" flow (`My picks`):**
    clicking a reserved grouped item on `My picks` opens its clean single-item Catalogue Slip with «Выбрать другой вариант» / "Pick another option" beside «Отменить бронь» / "Cancel reservation" in the footer (omitted when only 1 option of the group is visible in the view).
    Pressing «Выбрать другой вариант» transitions **in-place** to the Group Catalogue Slip (`← Back to my pick`) without cancelling the existing reservation;
    dismissing (`✕`, `Esc`, backdrop, or `← Back`) leaves the reservation untouched, and clicking `Switch to this option` swaps it atomically.
- The `409 ITEM_RESERVED` guard modal has a `--vermilion` labels-style kicker («ВНИМАНИЕ» / "WARNING"), offers «В архив» (primary) and «Удалить всё равно» (destructive), and maps to `DELETE ...?force=true` only on explicit confirmation ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)).
- Toast: a teleprinter strip — `--ink` fill, `--paper` text, JetBrains Mono 13px, bottom-centre, auto-dismiss after 3s, announced via `aria-live="polite"`.

### 5.11 Root `/` Page

A static masthead-only page («Приватный вишлист» / "Private wishlist") with one sentence explaining that lists are shared by direct link.
It renders no data, no view names, and no link to `/admin` ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)).

## 6. Texture & Glyphs

- **Paper texture:**
  none on the page surface.
  Up to 4 faint ink specks/blots (inline SVG, `--ink` at 6% light / 3% dark) sit at fixed positions in the outer page margins only, never behind text, and are hidden below 1920px viewport width so they never overlap the widened `1760px` broadsheet.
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
- A frontend lint script (`frontend/scripts/design-lint.mjs`, run via `npm run lint:design` in the frontend verification gate and CI) fails on any `rounded-*`, `shadow-sm|md|lg|xl|2xl|inner`, `blur-*`, `backdrop-blur-*`, `bg-gradient-*`, `ad-*` CSS classes (which trigger EasyList/AdGuard cosmetic hiding rules such as `##.ad-card`), raw hex colours outside the token stylesheet, or emoji in source.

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
- **Classifieds horizontal row layout & public `Grid / List` view switcher:**
  Rejected as visually bland compared to the vintage broadsheet display-ad aesthetic and unnecessary toolbar chrome.
- **Corner-square printer's frame (`frame-corners`):**
  Rejected during mockup review in favour of the cleaner four-frame mix (single rule, double hairline, Oxford bars, dashed coupon).
- **Zero-gap shared 1px borders on the public vintage ad grid:**
  Rejected in favour of tight 8–11px paper gutters so each display ad's distinct printer's frame reads cleanly.
- **Inline 1-click Reserve buttons & fixed `104–112px` `.action-slot` on public grid cards:**
  Rejected because they wasted vertical density, risked accidental thumb taps while scrolling on mobile, and fragmented the reservation flow;
  reserving lives uniformly inside the Catalogue Slip modal.
- **Horizontal spanning (`1.5×1` / `2×1`) or `2×` vertical spanning on `< 640px` mobile:**
  Rejected on 2-column mobile screens;
  mobile restricts modular card sizing strictly to `1×` and `1.5×` vertical heights.
- **Client-side `img.onLoad` grid span resizing:**
  Rejected because lazy-loaded images would reshuffle the grid (CLS) while scrolling;
  uploaded image dimensions and framing metadata are persisted server-side ([ADR 0003](adr/0003-domain-schema-and-view-evaluation.md)) with deterministic square-slot fallbacks for external URLs.
- **Horizontal-split-only `1.5×1` (`3×2`) cards for landscape photos:**
  Rejected because a `44%`-width left media split produces a `~0.60–0.74` portrait `.entry-plate`, severely cropping wide product shots;
  `1.5×1` is dual-mode (horizontal split for portrait subjects, top-plate stacked for wide landscape subjects) and the packer scores actual `.entry-plate` aspect ratios directly.
- **`1×1`-only, per-item-mixed, or view-capped `pol-ink` polarity for multi-item shops:**
  Rejected because flipping between light and dark cards inside the same shop (across sibling items or between `1×1` and larger spans) clashes more loudly than differing rules, and adding a domain-count cap introduces view-dependent state;
  `deriveAdVisualRecipe` keys cosmetic finishes (including `1×1` `archetype`) on the shop link's second-level domain label and applies `pol-ink` across all photo-card dimensions without a view-level cap.
- **Global paper backing, washes, stencils, or blur on reservation stamps:**
  Rejected during mockup review because tiny plate-bound backing slips read weakly and paper washes/blur break the authentic stamped-document look;
  enlarged raw solid-ink card-overlay stamps with deterministic position and rotation jitter are used directly over cards (keeping a `--paper` backing slip exclusively on light-mode `pol-ink` cards so stamps remain visible against the inverted `--ink` background), and the `reserved_by_me` Catalogue Slip modal drops the redundant stamp in favour of a full-width `Cancel reservation` button.
- **`2×4` mobile group cards, instructional mobile drawer hints, modal-on-modal option details, and a separate top-level admin Groups tab:**
  Rejected during [ADR 0009](adr/0009-item-groups-and-exclusive-options.md) mockup review;
  mobile vertical 2–3 panel strips fit cleanly inside `2×3` (`1×1.5`), mobile group modals use clean Classifieds Rows drawers with no instructional helper copy, desktop group modals render full inline details, and admin groups live directly inside the main Items ledger with a `1px` midpoint-tick comb bracket.
