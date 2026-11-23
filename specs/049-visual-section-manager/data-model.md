# Data Model: Visual Section Manager

**Feature**: [spec.md](spec.md) · **Research**: [research.md](research.md)

All schema changes are **additive**: new tables, plus back-relations on `User` and `Product`
that add no columns. They are applied with `npm run db:push`, never with `prisma migrate`, and
existing rows are not touched. **Nothing goes into `prisma/seed.ts`**: the starting layout is
created lazily from code (see `SiteLayout` → initialisation).

---

## 1. Relational tables (Prisma)

### SiteLayout: one row per managed page

| Field | Type | Notes |
|---|---|---|
| `key` | `String` @id | `"home"`. Further pages later (FR-007). |
| `draft` | `Json` | Puck `Data` document (see §2), validated by `layoutSchema` before every write. |
| `draftRev` | `Int` @default(0) | Incremented on every draft save. Clients send `expectedRev`; a mismatch returns 409 (FR-043). |
| `publishedVersionId` | `Int?` @unique | → `SiteLayoutVersion.id`. `null` = never published, so the code default is served. |
| `updatedAt` | `DateTime` @updatedAt | |
| `updatedById` | `Int?` | → `User.id` (who saved the draft last). |

**Initialisation (FR-004)**: the first time `getLayout("home")` or the admin editor runs and no
row exists, the code constant `DEFAULT_HOME_LAYOUT` (`lib/site-layout/defaults.ts`, today's
homepage expressed as Puck data) is used. On the first save it is inserted as the draft and as
the first published version. The storefront serves the same constant whenever no published
version exists **or** the read fails (FR-051), so SC-006 (an identical homepage) holds by
construction.

### SiteLayoutVersion: immutable publish snapshot

| Field | Type | Notes |
|---|---|---|
| `id` | `Int` @id autoincrement | |
| `layoutKey` | `String` | → `SiteLayout.key`, indexed with `createdAt`. |
| `data` | `Json` | Validated Puck data, exactly as published. |
| `summary` | `String?` | Auto-generated Persian change summary (sections added, removed, moved, edited) plus an optional owner note. |
| `source` | enum `PUBLISH` \| `RESTORE` | |
| `restoredFromId` | `Int?` | Set when `source = RESTORE`. |
| `createdAt` | `DateTime` @default(now()) | |
| `createdById` | `Int?` | → `User.id`. |

Rows are never updated or deleted. "Restorable" means the newest **20** for a layout (FR-041).
Older rows remain in the table but are not offered for restore and do not block font
deletion (FR-069).

### DeletedSection: recently-deleted list (FR-003)

| Field | Type | Notes |
|---|---|---|
| `id` | `Int` @id autoincrement | |
| `layoutKey` | `String` | |
| `sectionId` | `String` | Puck component `props.id`. |
| `item` | `Json` | The full component entry `{ type, props }`. |
| `formerIndex` | `Int` | Position in the draft when it was deleted. |
| `deletedAt` | `DateTime` @default(now()) | Index `(layoutKey, deletedAt)`. |
| `deletedById` | `Int?` | |

Written by the draft-save handler for every section `id` present in the previous draft and
absent in the new one. Restoring re-inserts the item at `min(formerIndex, length)` in the
draft and deletes the row. Rows older than 30 days are purged when the list is read; no cron
job is needed.

### Badge (FR-038, FR-039)

| Field | Type | Notes |
|---|---|---|
| `id` | `Int` @id autoincrement | |
| `text` | `String` @db.VarChar(24) | Persian, trimmed, 1–24 characters. |
| `textColor` | `String` @db.VarChar(9) | `#RRGGBB` or `#RRGGBBAA`. |
| `bgColor` | `String` @db.VarChar(9) | Same format. The pair must pass 4.5:1 (FR-057). |
| `font` | `String?` | Font reference (§3). `null` = site font. |
| `startsAt` / `endsAt` | `DateTime?` | UTC. `startsAt < endsAt` when both are set. |
| `createdAt` / `updatedAt` | `DateTime` | |
| `products` | `ProductBadge[]` | |

Sections and banners reference badges by `id` inside the layout JSON (`badgeIds: number[]`).
Usage count = `ProductBadge` rows + occurrences in the draft and in the restorable versions.
Deleting a badge removes its `ProductBadge` rows and strips its id from the **draft**. Stale
ids in older versions are ignored at render time, because they resolve to no badge.

### ProductBadge: join table

| Field | Type | Notes |
|---|---|---|
| `productId` | `Int` | → `Product.id` onDelete Cascade |
| `badgeId` | `Int` | → `Badge.id` onDelete Cascade |
| `order` | `Int` @default(0) | Display order; cards show the first 2 active badges (FR-039). |
| | | `@@id([productId, badgeId])`, `@@index([badgeId])` |

`Product` gains the back-relation `badges ProductBadge[]` (no column).

### SiteFont: uploaded fonts only (FR-060, FR-062, FR-069)

| Field | Type | Notes |
|---|---|---|
| `id` | `Int` @id autoincrement | |
| `family` | `String` @unique | Owner-visible name, 1–40 characters, letters/digits/space/hyphen (FR-068). Emitted as `"family"` in CSS. |
| `fileName` | `String` | `uuid.woff2` and so on, under `SITE_MEDIA_DIR/fonts`. |
| `format` | `String` | `woff2` \| `woff` \| `truetype` \| `opentype` |
| `bytes` | `Int` | ≤ 2 MB. |
| `hasPersianDigits` | `Boolean` | From the fontkit check. Shown in the picker as information only. |
| `rightsConfirmedAt` | `DateTime` | Required at upload (FR-062). |
| `uploadedById` | `Int?` | |
| `createdAt` | `DateTime` | |

Built-in fonts (Vazirmatn, Estedad, Lalezar, Noto Naskh Arabic) are a constant list in
`lib/site-layout/fonts.ts`, not rows.

### Media (no table)

Uploaded section media is stored as files (`SITE_MEDIA_DIR`) and referenced by URL
(`/api/site-media/<uuid>.<ext>`) inside the layout JSON. FR-022 makes clean-up optional
("MAY"), so v1 keeps every file. *shortcut: no orphan clean-up; add a sweep that skips files
referenced by the draft or the last 20 versions if disk use becomes a concern.*

---

## 2. Layout document (Puck `Data`, validated by `zod`)

```text
Data
├── root.props: { title: string }                      // dashboard label only
└── content: SectionItem[]                             // display order = array order
    SectionItem = { type: SectionType, props: { id: string, ...Common, ...TypeProps } }
```

### Common props: every section (FR-002, FR-025, FR-035, FR-039, FR-055)

| Prop | Type / allowed values | Default |
|---|---|---|
| `id` | Puck-generated string, unique within the document | — |
| `label` | string ≤ 60 (dashboard title) | type name |
| `hidden` | boolean | `false` |
| `devices` | `"all"` \| `"desktop"` \| `"mobile"` | `"all"` |
| `width` | `"full"` \| `"contained"` | per type |
| `height` | `"compact"` \| `"standard"` \| `"tall"` \| `"natural"` | `"natural"` |
| `spaceTop`, `spaceBottom` | `"none"` \| `"sm"` \| `"md"` \| `"lg"` \| `"xl"` (4px-grid tokens) | `"md"` |
| `startsAt`, `endsAt` | ISO UTC string \| null; `startsAt < endsAt` | null |
| `badgeIds` | number[] ≤ 3 | [] |
| `style` | `StyleSettings` \| null (§2.1) | null = site defaults |

`hidden`, `devices` and the schedule are honoured by one shared wrapper. A section that is
hidden, off-schedule or for the other device renders **nothing**: no wrapper and no gap
(FR-050, US5-2).

### 2.1 StyleSettings: custom colours and fonts (FR-055 to FR-069)

| Prop | Type | Rule |
|---|---|---|
| `bg` | Colour | Section background. |
| `text` | Colour | Must pass against `bg` (or the overlay, see below). |
| `headingFont`, `bodyFont`, `ctaFont` | FontRef \| null | FR-061. |
| `headingSize`, `bodySize` | `"sm"` \| `"body"` \| `"lg"` \| `"headline"` \| `"display"` | FR-065. Each step maps to a responsive `clamp()` token. |
| `cta` | `{ fill: Colour, text: Colour, border: Colour \| null }` | `text` vs `fill` ≥ 4.5:1. `border` vs `bg` ≥ 3:1 when it is the only edge. |

- **Colour** = `/^#[0-9a-f]{6}([0-9a-f]{2})?$/i`. Nothing else is accepted (FR-068).
- **FontRef** = `"site:vazirmatn"` \| `"site:estedad"` \| `"lib:lalezar"` \| `"lib:noto-naskh"`
  \| `"upload:<SiteFont.id>"`.
- Contrast pairs are checked by `lib/site-layout/contrast.ts` (culori). Translucent colours are
  composited over both black and white, and the worse result counts. A failure **blocks** save
  and publish with `{ path, ratio, required, suggestion }` (FR-057).
- Focus ring (FR-059): rendered as a two-tone ring (outline + offset shadow in `text` and
  `bg`), so it stays visible on any owner background. No setting is needed.
- **Confinement (FR-056)**: style values are emitted only as CSS custom properties in the
  `style` attribute of the section's own root (`--s-bg`, `--s-text`, `--s-head-font` and so
  on). The section's CSS reads them with site-token fallbacks. They never reach `:root`, the
  header, the footer or other routes. Dark mode does not re-map them (FR-067).

### 2.2 Per-type props

| `type` | Addable | Singleton | Type props |
|---|---|---|---|
| `Hero` | no | yes | `announcements: Announcement[] ≤ 5` |
| `FeaturedProducts` | yes* | yes | — (data from `homepageProductsRail()`) |
| `DiscountedProducts` | yes* | yes | — |
| `BrandFilm` | yes* | yes | — |
| `CategoryHub` | yes* | yes | — |
| `BrandShowcase` | yes* | yes | — |
| `AssemblyBand` | yes* | yes | — |
| `LegacyBlackFridayVideo` | no | yes | — (existing `BlackFridayHeroVideo`, R12) |
| `LegacyBlackFriday` | no | yes | — (existing `BlackFridayBanner`, R12) |
| `Banners` | yes | no | `display`, `autoplay`, `intervalSec`, `items: Banner[] 1–10` |
| `Image` | yes | no | `media: Media`, `alt`, `href?` |
| `Code` | yes | no | `html: string ≤ 100 KB`, `maxHeight` (px step) |

\* Addable only while not already on the page (FR-006).

The catalogue shows «بنر» (single) and «چند بنر» (multiple) as two entries. Both create a
`Banners` section, with `items.length = 1` and `display: "single"`, or with three empty items
and `display: "carousel"`. One renderer serves both, so there is no duplicated code.

**`display`** = `"single"` \| `"carousel"` \| `"grid"` (2–3 across on desktop; swipeable on
phones) \| `"stacked"`. **`autoplay`**: boolean. **`intervalSec`**: 3–15.

**Banner** (FR-017, FR-020, FR-027):

| Prop | Type / rule |
|---|---|
| `id` | string |
| `media` | `Media` (desktop) |
| `mobileMedia` | `Media` \| null |
| `alt` | string 1–150. Required for images; for video it describes the poster. |
| `headline` | string ≤ 60 |
| `body` | string ≤ 140 |
| `ctaLabel` | string ≤ 24 (requires `href`) |
| `href` | internal path `^/[^/]` or `https://…`; rejects `javascript:`, `data:`, `//host` (FR-021) |
| `textPosition` | `"start"` \| `"center"` \| `"end"` \| `"none"` |
| `treatment` | brand preset id \| `"custom"` |
| `overlay` | Colour \| null. Required when text sits over media and `treatment = "custom"` (FR-058). |
| `style` | StyleSettings \| null |
| `countdown` | `{ target: ISO, onZero: "hide-banner" \| "hide-countdown" \| "message", message?: string ≤ 60 }` \| null |
| `startsAt`, `endsAt`, `badgeIds` | as in Common |

**Media** = `{ kind: "image" | "video", url: "/api/site-media/…" | "/videos/…" | "/images/…",
width: int, height: int, poster?: url }`. `width`/`height` are stored so `aspect-ratio` reserves
space (FR-036, SC-007). Video requires `poster`.

**Announcement** (FR-008) = `{ id, text ≤ 80, icon: "telegram" | "instagram" | "phone" |
"megaphone" | "none", href?, startsAt?, endsAt?, enabled }`. The ticker shows the first active
announcement. If none is active, it renders nothing.

### 2.3 Document-level rules (checked on save and on publish)

1. Every `props.id` is unique. Singleton types appear at most once.
2. Every string is within its length limit; every URL passes the `href` rule.
3. Every schedule has `startsAt < endsAt`. A countdown `target` in the past is a **warning**,
   not an error.
4. Every contrast pair passes (§2.1).
5. **Publish only**: the distinct `upload:`/`lib:` fonts used by visible sections number ≤ 3
   (FR-064). The error lists the section ids involved.
6. **Publish only**: if no section is visible right now, return a warning that the client must
   acknowledge (`confirmEmpty: true`) (Edge Cases).
7. `badgeIds` and `upload:` fonts must exist at save time.

---

## 3. State transitions

```text
Section status (derived, never stored)
  hidden=true                         → «پنهان»
  startsAt > now                      → «زمان‌بندی‌شده»
  endsAt ≤ now                        → «پایان‌یافته»
  in draft but not in published       → «پیش‌نویس»
  otherwise                           → «فعال»

Layout lifecycle
  (no row) ──first save──▶ draft(rev 1) + version #1 = DEFAULT_HOME_LAYOUT
  draft ──save(expectedRev = rev)──▶ draft(rev + 1)    // 409 if rev changed
  draft ──publish(expectedRev)──▶ new Version(PUBLISH); published → it; revalidate "/"
  any Version (newest 20) ──restore──▶ draft := version.data; new Version(RESTORE); published → it
  draft ──discard──▶ draft := published.data (rev + 1)

Countdown (client)
  now < target → ticking (Persian digits, never negative)
  now ≥ target → onZero: hide-banner | hide-countdown | message
```

---

## 4. Product read model change (additive)

The storefront product card DTO and the product-page DTO gain
`badges: { id, text, textColor, bgColor, font }[]`. This contains only active badges, at most 2
on cards, ordered by `ProductBadge.order`. The admin product DTO gains `badgeIds: number[]`.
Existing fields are unchanged, so existing clients are unaffected (constitution III).
