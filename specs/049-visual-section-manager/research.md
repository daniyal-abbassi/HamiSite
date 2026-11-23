# Research: Visual Section Manager

**Feature**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Date**: 2026-11-24

The owner asked us to "search for and use existing frameworks, databases or infrastructure
instead of re-inventing the wheel". Each decision below names what is reused, what is added,
and what was rejected. New dependencies are kept to the ones that replace a real body of work,
not a few lines.

---

## R1. Section editor: adopt Puck instead of building one

**Decision**: Use **Puck** (`@puckeditor/core` ^0.24, MIT) as the section editor in the admin
dashboard and as the renderer on the storefront.

**Rationale**: Puck already provides most of the editor the spec asks for:

| Spec need | Puck feature |
|---|---|
| Add / delete / reorder sections, keyboard and pointer (FR-002) | Drag-and-drop outline and canvas, with keyboard reordering and an action bar (duplicate, delete, move) |
| A type catalogue with settings per type (FR-010, FR-011) | `config.components` with per-component `fields`; categories |
| Several banners in one section (FR-018) | `array` fields with reorder, add and remove |
| Grouped settings (style, schedule, size) | `FieldGroup` / `FieldTab` (0.24) |
| Custom inputs: colour, font, media upload, Persian date | Custom field types (`type: "custom"`, field-type modules in 0.24.1) |
| Desktop and phone preview (FR-042) | `viewports` prop with an iframe canvas |
| Undo / redo while editing | Built-in history |
| Persian UI | `dictionary` prop translates every Puck-owned string; labels come from our config |
| RTL | RTL drag-and-drop and style fixes shipped in 0.16.2 and 0.18.2 |
| Server-rendered storefront | `<Render>` and `resolveAllData` run in React Server Components |

The stored data is plain JSON (`{ root, content: [{ type, props }] }`). That fits a
draft/published/version model in PostgreSQL, and our own `zod` schema can validate it on the
server.

**Alternatives considered**:
- *Custom editor (`@dnd-kit` list + hand-written forms)*: lower dependency weight, but we would
  write the outline, per-type forms, array editing, viewport preview and undo ourselves. This
  is exactly the re-invention the owner asked us to avoid.
- *Headless CMS (Payload, Strapi, Directus, Sanity, Builder.io)*: each brings a second admin
  app, a second auth system and its own database or a SaaS dependency. That breaks the
  same-origin `SameSite=Lax` session design (docs/api/auth.md §2) and the single-admin
  dashboard. SaaS editors are also a reachability risk for an Iranian host.
- *GrapesJS*: an HTML/CSS page builder. It outputs raw markup rather than our React sections,
  and owner styling would escape the guardrails (FR-056, FR-068).

**Integration notes**:
- The Puck editor runs only on `/admin/sections`. It is code-split there, so storefront
  bundles are unchanged.
- Built-in data sections (product rails and similar) are async Server Components. In the
  editor canvas they render as labelled placeholders, because the editor runs client-side.
  The full-fidelity check is the Draft Mode preview in R6.
- Section components follow Puck's RSC rule: server-safe `render`, and interactive parts
  (carousel, countdown, schedule gate) in separate `"use client"` files.
- Pin the minor version (`~0.24.1`). Puck is pre-1.0, and minor versions can change the config
  API.

## R2. Carousel: reuse Embla, add only its official autoplay plugin

**Decision**: Reuse **`embla-carousel-react` ^8.6** (already installed). Add
**`embla-carousel-autoplay` ^8.6**, the official plugin, which matches the installed major
version.

**Rationale**: FR-019 needs auto-advance, pause on hover and focus, stop on interaction, and
no auto-advance under `prefers-reduced-motion`. The plugin covers the first three
(`stopOnMouseEnter`, `stopOnFocusIn`, `stopOnInteraction`). We only skip loading it when
reduced motion is preferred. Embla already handles touch swipe and RTL (`direction: "rtl"`).

**Alternatives**: Swiper (a second carousel library), or a hand-written `setInterval` (would
miss the focus and interaction cases).

## R3. Colour picker and contrast maths

**Decision**:
- Picker UI: **`react-colorful`** (`HexAlphaColorPicker`, about 3 KB, MIT, no dependencies),
  wrapped in a Puck custom field. The wrapper adds a hex text input, the brand palette swatches
  and the "recently used" list.
- Contrast and "nearest passing colour": **`culori`** (MIT, tree-shakeable). We use
  `wcagContrast()` for the 4.5:1 and 3:1 checks (FR-057). The suggested fix walks lightness in
  OKLCH (`converter("oklch")`, then `clampChroma`, then `formatHex`), so the suggestion keeps
  the owner's hue and looks like their colour, only lighter or darker.
- Alpha: a semi-transparent overlay is first composited over black and over white. Contrast
  must pass against both, so the check holds for any media under the overlay (FR-058).

**Rationale**: The WCAG formula itself is about 10 lines. A perceptual "nearest passing
colour" that keeps the hue and stays inside the sRGB gamut is not, and that is where
hand-rolled code gets it wrong. One validator module is shared by the editor (live feedback)
and the API (enforcement).

**Alternatives**: `colorjs.io` (heavier), `wcag-contrast` (no colour-space tooling),
hand-rolled HSL lightness search (shifts the hue visibly and has gamut errors).

## R4. Fonts: self-hosted, validated with fontkit, fallback by the browser

**Decision**:
- Validation: **`fontkit`** (server only). It opens TTF, OTF, WOFF and WOFF2 from a buffer.
  We check that the file parses, that `hasGlyphForCodePoint()` is true for a core Persian
  letter set (ا ب پ ت ث ج چ ح خ د ذ ر ز ژ س ش ص ض ط ظ ع غ ف ق ک گ ل م ن و ه ی), and record
  whether it has the Persian digits ۰–۹ (FR-062).
- Accepted formats: WOFF2, WOFF, TTF and OTF, at most 2 MB, stored as uploaded. No conversion,
  because the 2 MB cap already bounds the cost.
- Serving: from our own origin, with an `@font-face` block emitted only for fonts the
  published page uses, using `font-display: swap` (FR-060, FR-063). Each owner font is stacked
  ahead of the site font: `font-family: "<owner font>", var(--font-sans)`. The browser falls
  back character by character, so missing digits or letters render in Vazirmatn with no code
  from us (FR-063).
- The existing CSP already allows this: `font-src 'self' data:` and `style-src 'self'
  'unsafe-inline'`.
- Built-in library: the site's existing self-hosted Vazirmatn and Estedad, plus two OFL Persian
  fonts with a distinct voice: **Lalezar** (display) and **Noto Naskh Arabic** (naskh, for
  editorial text). They come as WOFF2 files from their `@fontsource/*` packages, copied into
  `public/fonts/` with their OFL licence text, as the existing fonts are. These are static
  entries in code, not database rows, so nothing has to be seeded.

**Alternatives**: Google Fonts at runtime (an outside dependency, unreliable from Iran, and
blocked by the CSP); `opentype.js` (no WOFF2); converting uploads to WOFF2 (needs a native
toolchain, not worth it under a 2 MB cap).

## R5. Persian (Solar Hijri) date-time input

**Decision**: Use **`react-day-picker` v9** with its built-in Persian calendar
(`react-day-picker/persian`) for the date, plus a native time input. Wrap both in one Puck
custom field. Store UTC ISO strings. Display with
`Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran" })`, which the platform
provides.

**Rationale**: FR-025 requires Solar Hijri dates in Tehran time. The coupon screen's Gregorian
`datetime-local` does not meet that. Converting between the calendars is the part not to hand
write.

**Verify at install**: that the Persian entry point's `date-fns-jalali` dependency installs
cleanly with React 19. The fallback is `react-multi-date-picker`.

## R6. Preview of the real homepage: Next.js Draft Mode

**Decision**: «پیش‌نمایش کامل» (full preview) calls an admin-only endpoint. The endpoint checks
the admin session, enables `draftMode()`, and redirects to `/`. The homepage reads the
**draft** layout only when Draft Mode is on **and** the session is an admin's. Otherwise it
reads the published layout. Exiting clears the Draft Mode cookie. Puck's own viewport canvas
covers quick desktop and phone checks while editing.

**Rationale**: Draft Mode is the platform feature built for this. It renders this request
dynamically and leaves the ISR page shoppers see untouched (FR-042), so we don't need a
second preview route that would drift from the real one.

## R7. Code sections: separate document, opaque origin, own CSP

**Decision**: Serve each code section's HTML from
`GET /api/embed/code/[sectionId]` (published) or `?draft=1` (admin only). Embed it with:

```html
<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
        src="/api/embed/code/…" loading="lazy" referrerpolicy="no-referrer">
```

The response sets its own headers:
- `Content-Security-Policy: sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox
  allow-forms; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors
  'self'`. The header-level `sandbox` means that opening the URL directly still gives an
  opaque origin.
- `X-Content-Type-Options: nosniff` and `Cache-Control: no-store` for drafts.

**Why this meets FR-030 and FR-031**:
- Without `allow-same-origin` the frame has an **opaque origin**: `document.cookie`,
  `localStorage` and IndexedDB are not the shop's, and it cannot reach `window.parent`'s DOM.
- Without `allow-top-navigation*` it cannot redirect the shop page.
- Browsers treat requests from an opaque origin as cross-site, so the shop's `SameSite=Lax`
  session cookie is not attached to `fetch` or `POST` requests from the frame. A popup that
  escapes the sandbox is a new top-level context. Its GETs are safe, and cross-site POSTs carry
  no Lax cookie.
- Serving under `/api/` puts the route outside the middleware matcher (`/((?!api|…).*)`), so
  the shop's strict nonce-based CSP is **not** loosened. The owner's inline scripts run only
  under the frame's own policy.
- Layout isolation is native to iframes.

**Height**: the embed route appends a small script that posts
`{ type: "hami-embed-height", h }` through a `ResizeObserver`. The parent accepts a message
only when `event.source === iframe.contentWindow`, and clamps the height to the section's
maximum (FR-031). With a fixed height preset, no messages are needed.

**Must be proven by an e2e test** (quickstart §5): from inside the frame,
`document.cookie === ""`, `fetch("/api/auth/me", { credentials: "include" })` returns 401
while an admin is signed in, and `top.location = …` throws.

**Alternatives**: `srcdoc` (inherits the shop's nonce CSP, which blocks the owner's inline
scripts, so it fails the feature); a separate sandbox subdomain (stronger isolation but needs
DNS and TLS work on the host, noted as an upgrade path); sanitising scripts out with DOMPurify
(rejected by the owner's choice to allow scripts).

## R8. Media upload and video serving: generalise the existing image path

**Decision**: Move the magic-byte sniffing in `app/api/admin/catalog-images/route.ts`
(`extensionFor`) into `lib/media/sniff.ts`, and add MP4 (`ftyp` at byte 4) and WebM
(`1A 45 DF A3`) to it. Catalogue images keep their route and behaviour. A new
`/api/admin/site-media` route stores section media in `data/uploads/site-media`
(`SITE_MEDIA_DIR`, same pattern as `CATALOG_MEDIA_DIR`). `/api/site-media/[filename]` serves
the files with `Accept-Ranges: bytes` and handles `Range` requests: one `fs.open` +
`read(start, end)`, returning 206. Safari and iOS will not play an MP4 without that.

**Rationale**: Reuses the validation, naming (`randomUUID()`), immutable caching and storage
layout that already ship. Under `/api/`, the route needs no CSP change (`media-src` falls under
`default-src 'self'`).

**Alternatives**: `public/` (not writable in the standalone build); object storage (new
infrastructure with no need at this scale).

## R9. Storage: one JSON document per page, a few relational tables

**Decision**: Prisma/PostgreSQL, additive only (`db:push`):
- `SiteLayout`: one row per page (`home`) holding the **draft** Puck data, a revision counter
  for optimistic concurrency (FR-043), and a pointer to the published version.
- `SiteLayoutVersion`: an immutable snapshot on every publish or restore (FR-041).
- `DeletedSection`: a section removed from a saved draft, kept 30 days (FR-003).
- `Badge` + `ProductBadge`: relational, because products are relational and FR-039 needs usage
  counts and a product-side editor.
- `SiteFont`: uploaded fonts only. Built-ins live in code (R4).

Layout JSON is validated by a single `zod` schema in `lib/site-layout/schema.ts` on every save
and publish. Puck data is never trusted from the client.

**Alternatives**: `SiteSetting` key/value rows (no history, no concurrency); one table per
section type (heavy migrations for every new type, and it fights Puck's data model).

## R10. Freshness and schedules

**Decision**: Keep the homepage's `revalidate = 60` and call `revalidateHomepage()` on publish
and restore. That covers SC-003, and SC-004 for start times. Schedule filtering happens at
render time on the server. A small client `ScheduleGate` also hides any item whose `endsAt`
has passed. Without it, a stale ISR page served after a quiet period could still show an
ended campaign (FR-050). The countdown is client-side and exact, as it is today.

## R11. Announcement bar placement (spec correction)

The Telegram ticker is rendered inside the homepage `Hero` (`app/(main)/page.tsx`), not in the
site layout, so it is homepage-only. The spec was corrected during planning. Announcements
become an `announcements` array field on the built-in Hero section. They need no separate page
or table, and they follow the hero's draft, publish and versioning.

## R12. The existing Black Friday pieces

- `BlackFridayHeroVideo` is imported as a **legacy built-in** (`LegacyBlackFridayVideo`)
  that renders the existing component unchanged. This keeps the first-release homepage
  pixel-identical (SC-006) without depending on the new banner renderer. The owner hides or
  deletes it like any section. A new video campaign is made with the generic `Banners` type.
- `BlackFridayBanner` (bespoke countdown and three category cards) is imported as a **legacy
  built-in** type: hideable, deletable, movable, but not offered in the "add section"
  catalogue. Rebuilding it generically would be re-invention for content the owner intends
  to remove.

## Summary of new dependencies

| Package | Why | Where it loads |
|---|---|---|
| `@puckeditor/core` ~0.24.1 | Section editor and renderer (R1) | Admin editor; `Render` on server |
| `embla-carousel-autoplay` ^8.6 | Carousel auto-advance (R2) | Storefront, only for carousel sections |
| `react-colorful` ^5 | Colour picker UI (R3) | Admin only |
| `culori` ^4 | Contrast and nearest-passing colour (R3) | Admin and server validation |
| `fontkit` ^2 | Font file validation (R4) | Server only |
| `react-day-picker` ^9 | Solar Hijri date input (R5) | Admin only |
| `@fontsource/lalezar`, `@fontsource/noto-naskh-arabic` | Source for library font files (R4) | Build-time copy only; files committed to `public/fonts/` |

Already installed and reused: `embla-carousel-react`, `zod`, `lucide-react`, `motion`, Prisma,
`next/cache` revalidation, Next.js Draft Mode, the auth and `withAuth` role gate, and the image
sniffing logic.
