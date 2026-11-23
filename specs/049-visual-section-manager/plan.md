# Implementation Plan: Visual Section Manager

**Branch**: `049-visual-section-manager` | **Date**: 2026-11-24 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/049-visual-section-manager/spec.md`

## Summary

The owner manages the homepage's sections, banners, announcement bar and badges from
`/admin/sections`, without code. The homepage stops being a hard-coded JSX sequence: it renders
a **layout document**, a JSON list of typed sections stored in PostgreSQL with
draft / publish / version history.

The editor is **Puck** (open-source React visual editor, MIT), not a hand-built one. It provides
drag-and-drop ordering, per-type settings forms, banner arrays, desktop/phone preview and undo,
with a Persian dictionary. It also renders the same document on the server through `<Render>`.
Existing pieces are reused wherever they exist: the `embla` carousel, `zod`, the image-sniffing
upload path, `withAuth` admin gating, ISR revalidation, and Next.js Draft Mode for the
full-page preview.

Owner styling (any colour, any font) is allowed, with checks that cannot be bypassed:
- a blocking WCAG contrast check (`culori`), run in the editor and on the server;
- style values confined to the section's own CSS custom properties;
- named size steps;
- at most 3 extra fonts per page;
- self-hosted fonts with per-character fallback;
- `fontkit` validation of uploads.

Code sections run the owner's scripts in a **sandboxed iframe with an opaque origin**, served
from an `/api/` route with its own CSP. The shop's strict CSP and its `SameSite=Lax` session
are untouched.

On first release the stored layout is absent, so the code default (today's homepage expressed
as layout data) is served: **the site looks identical** until the owner publishes a change.

## Technical Context

**Language/Version**: TypeScript 5.5, Node ≥ 20 (deploy preflight)

**Primary Dependencies**: Next.js 15.5.25 App Router, React 19.2, Prisma 5.20, zod 3, Tailwind 4.
New: `@puckeditor/core` ~0.24.1, `embla-carousel-autoplay` ^8.6, `react-colorful` ^5,
`culori` ^4, `fontkit` ^2, `react-day-picker` ^9. See [research.md](research.md) for each
choice and its rejected alternatives.

**Storage**: PostgreSQL via Prisma, additive tables only, applied with `db:push`. Media and
fonts are files under `SITE_MEDIA_DIR` (default `data/uploads/site-media`), following the
existing `CATALOG_MEDIA_DIR` pattern.

**Testing**: Vitest API suites (`npm test`, `.env.test` schema), Vitest unit
(`npm run test:unit`), Playwright e2e, and UI Verify visual baselines
(`e2e/uiverify-home.spec.ts`).

**Target Platform**: Linux host, standalone Next build under PM2/systemd (CLAUDE.md "Host
Deployment").

**Project Type**: Web application. Storefront and admin live in one Next.js app, same-origin.

**Performance Goals**: Homepage LCP within ±10% of the current baseline. CLS ≤ 0.05. Zero
editor JavaScript on storefront routes. Publish visible ≤ 60 s.

**Constraints**:
- The shop CSP stays nonce-based and unchanged.
- No schema change to existing columns.
- Never reseed.
- Persian RTL everywhere, including the editor UI.
- 44×44 px touch targets in the admin.
- `prefers-reduced-motion` respected.

**Scale/Scope**: 1 managed page (`home`), about 10–20 sections, up to 10 banners per section,
one or two concurrent admins. Layout JSON is under 200 KB.

## Constitution Check

*GATE: must pass before Phase 0. Re-checked after Phase 1 (below).*

| Principle | Assessment | Status |
|---|---|---|
| **I. Honest Interface** | Ended campaigns, expired countdowns and broken media are hidden, never shown stale (FR-050; server filter plus client `ScheduleGate`). Countdowns never go negative. Badges sit alongside stock, price and discount data and never replace it (spec Assumptions). No placeholder content ships: the editor's built-in-section placeholders exist only inside the admin canvas. | ✅ Pass |
| **II. Persian RTL** | Puck UI translated through `dictionary`; component and field labels are Persian in our config; the editor is wrapped in `dir="rtl"` (Puck has shipped RTL fixes). New section CSS uses logical properties only. Dates are Solar Hijri, Tehran time, with `fa-IR` digits. | ✅ Pass, with a verification task: RTL drag-and-drop in the editor is checked in e2e |
| **III. Database-backed** | The layout, versions, badges and fonts are Prisma tables; the storefront reads them through the shared data layer in a Server Component. Additive only: existing DTOs gain `badges`, and nothing is removed or renamed. Admin actions use `withAuth` + `Role.ADMIN` and report only confirmed results. No reconciliation or seeding is involved. | ✅ Pass |
| **IV. Luxury quality bar** | Brand treatments are the defaults and one-tap starting points; every built-in section keeps its current art direction. Owner-chosen colours and fonts can produce off-brand results by design. This is **an owner decision recorded in the spec** (US8). The guardrails cover readability, layout and performance, not taste. | ⚠️ Justified deviation, see Complexity Tracking |
| **Constraint: prefer existing code over new dependencies** | Six new runtime dependencies. Each replaces a substantial subsystem (editor, contrast maths, font parsing, Jalali calendar, autoplay, colour picker), not a few lines, and the owner explicitly asked for existing frameworks over re-invention. | ⚠️ Justified, see Complexity Tracking |
| **Constraint: `docs/inspires/` reference only** | Not touched. | ✅ |
| **Definition of Done** | typecheck + build; browser-verified hydration (chunk check); 360/390/desktop; RTL; no fabricated data; visual quality of every new section type is reviewed against Principle IV. | Planned in quickstart |

**Security gates** (docs/api/auth.md §2, 036-frontend-security):
- Code sections are isolated by an opaque-origin sandbox, with an e2e proof (quickstart §5).
- Every admin mutation goes through a server-side role check and a strict `zod` body.
- `href` values are allow-listed by scheme.
- Uploads are sniffed by magic bytes, with UUID filenames and `nosniff`.
- Font family names and colours are strict regexes, so owner input cannot inject CSS.

✅ Pass.

## Project Structure

### Documentation (this feature)

```text
specs/049-visual-section-manager/
├── spec.md
├── plan.md              # this file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   └── http-api.md      # Phase 1
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks, not created here)
```

### Source Code (repository root)

```text
prisma/schema.prisma                         # + SiteLayout, SiteLayoutVersion, DeletedSection,
                                             #   Badge, ProductBadge, SiteFont (+ back-relations)

lib/site-layout/                             # NEW: one module, shared by server and editor
├── schema.ts                                # zod layout schema (data-model §2), the single validator
├── validate.ts                              # document rules §2.3 → { issues, warnings }
├── contrast.ts                              # culori: ratio, composite-over-black/white, nearest passing
├── fonts.ts                                 # built-in font list, FontRef parsing, @font-face CSS
├── defaults.ts                              # DEFAULT_HOME_LAYOUT = today's homepage as data
├── visibility.ts                            # hidden / devices / schedule filter (+ status label)
├── store.ts                                 # get/save draft (rev check), publish, restore, discard, deleted list
├── puck-config.server.tsx                   # Puck config for <Render> (server-safe renders)
└── puck-config.editor.tsx                   # same components + fields, editor placeholders for data sections

lib/media/sniff.ts                           # NEW: extracted from catalog-images route; + mp4/webm
lib/catalog-db.ts                            # serializeProduct gains `badges` (single DTO point)

components/sections/                         # NEW: storefront renderers for managed section types
├── SectionFrame.tsx                         # common wrapper: width/height/spacing/style vars/badges
├── ScheduleGate.tsx                         # "use client": hides at endsAt/before startsAt
├── BannersSection.tsx                       # single | grid | stacked (server)
├── BannerCarousel.tsx                       # "use client": embla + autoplay, reduced-motion aware
├── BannerCountdown.tsx                      # "use client": generalised from BlackFridayBanner's Countdown
├── ImageSection.tsx
├── CodeSection.tsx                          # "use client": sandboxed iframe + height listener
├── SectionBadges.tsx                        # badge chips (sections, banners, product cards)
└── sections.css                             # tokens for height/spacing/size steps; logical props

components/home/*                            # existing built-ins, reused unchanged as section renders;
                                             #   Hero takes `announcements` instead of a fixed ticker
components/shop/ProductCard.tsx              # renders `badges`
components/tma/ProductCard.tsx               # renders `badges` (same DTO)
app/(main)/shop/[slug]/page.tsx              # product page renders `badges`

app/(main)/page.tsx                          # becomes: read layout → <Render> (keeps revalidate=60)

components/admin/sections/                   # NEW: admin UI
├── SectionsEditor.tsx                       # "use client": <Puck> with fa dictionary, RTL, viewports, publish/save
├── fields/ColorField.tsx                    # react-colorful + hex + palette + live contrast
├── fields/FontField.tsx                     # picker with Persian preview, upload entry
├── fields/MediaField.tsx                    # upload to /api/admin/site-media, alt text
├── fields/JalaliDateTimeField.tsx           # react-day-picker/persian + time
├── VersionsPanel.tsx, DeletedPanel.tsx      # history/restore, recently deleted
└── BadgesAdminClient.tsx                    # badge CRUD (pattern of CouponsAdminClient)
components/admin/products/ProductForm.tsx    # + badge multi-select
components/admin/AdminSidebar.tsx            # + «بخش‌های سایت», «برچسب‌ها»

app/(admin)/admin/sections/page.tsx          # NEW
app/(admin)/admin/badges/page.tsx            # NEW

app/api/admin/layouts/[key]/…                # NEW: draft, publish, discard, versions, restore, deleted, validate
app/api/admin/preview/route.ts               # NEW: Draft Mode on/off (admin only)
app/api/admin/site-media/route.ts            # NEW: upload
app/api/admin/fonts/…                        # NEW
app/api/admin/badges/…                       # NEW
app/api/admin/products/[id]/badges/route.ts  # NEW
app/api/site-media/[filename]/route.ts       # NEW: public, Range-aware
app/api/embed/code/[sectionId]/route.ts      # NEW: sandboxed code document
app/api/admin/catalog-images/route.ts        # uses lib/media/sniff.ts (behaviour unchanged)

public/fonts/                                # + lalezar, noto-naskh-arabic woff2 + OFL texts

tests/unit/site-layout/*.test.ts             # schema, validate, contrast, visibility, fonts
tests/api/site-layout.test.ts, site-media.test.ts, site-fonts.test.ts, badges.test.ts
e2e/section-manager.spec.ts, e2e/code-section-isolation.spec.ts
e2e/uiverify-home.spec.ts                    # baseline must be unchanged on first release
```

**Structure Decision**: Single Next.js app, the same layering as the existing code:
- route handlers in `app/api/**` using the `lib/http` envelope;
- shared domain logic in `lib/site-layout/`, one validator used by the editor, the API and the
  renderer;
- storefront renderers in `components/sections/`;
- admin UI in `components/admin/sections/`.

The existing homepage components stay where they are and become section renders, so the
current visual design ships untouched.

## Implementation phases (input for /speckit-tasks)

The order follows the spec priorities. Each phase leaves the site working.

1. **Foundation (no visible change)**:
   - Prisma models and `db:push`.
   - `lib/site-layout/{schema,validate,visibility,defaults}`.
   - Homepage switched to `<Render>` over `DEFAULT_HOME_LAYOUT`.
   - **Gate**: the UI Verify home diff is empty at 360, 390 and 1440 px.
2. **US1 + US7 (P1)**:
   - Layout store and admin layout API (draft/rev/publish/discard/versions/restore/deleted).
   - The `/admin/sections` Puck editor with the Persian dictionary.
   - Hide, show, reorder and delete for built-ins.
   - Draft Mode preview.
3. **US2 (P1)**:
   - `lib/media/sniff.ts` extraction.
   - The site-media upload and Range-serving routes.
   - The `Banners` type (single/grid/stacked/carousel) and MediaField.
   - Black Friday video stays a legacy built-in (R12); new video campaigns use `Banners`.
4. **US3 + US5 (P2)**:
   - Schedule fields with the Jalali picker, `ScheduleGate`, and the generic countdown.
   - Size, spacing and device presets in `SectionFrame`.
5. **US4 (P2)**:
   - The add-section catalogue with singleton rules.
   - The `Image` type.
   - The `Code` type, embed route, height protocol, and the isolation e2e (must pass before
     merge).
6. **US8 (P2)**:
   - ColorField with live contrast and a suggestion.
   - Font library files, the font upload/validation API and FontField.
   - The per-page font limit at publish.
   - Style variables and the focus ring.
7. **US6 (P3)**:
   - Badge model, API and screen.
   - Section and banner `badgeIds`.
   - Product badges in `serializeProduct`, the cards, the product page and ProductForm.
8. **Polish**: announcement editing on Hero; nav entries; stories and visual baselines for
   every new section type and state; a visual-quality pass against Principle IV.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Puck is pre-1.0, so minor versions can break the config | Pin `~0.24.1`. All Puck usage sits in two config files and one editor component. Upgrades are deliberate. |
| Editor canvas can't render async data sections | Labelled placeholders in the canvas. «پیش‌نمایش کامل» (Draft Mode) shows the real page. |
| Owner scripts in code sections | Opaque-origin sandbox, served outside the shop CSP, plus the e2e proof in quickstart §5. Upgrade path: a separate sandbox subdomain. |
| Video playback on iOS | Range-aware serving (206). Covered by a quickstart check. |
| A homepage read failure in production | The default layout is served, and each built-in keeps its `guarded()` try/catch. |
| Dev server goes stale after `npm run build` | Follow CLAUDE.md: restart the dev server after every build and verify chunks load. |

## Post-design Constitution re-check

Re-checked after writing data-model.md and contracts. Nothing has changed:
- **I**: FR-050 is enforced in two layers (server filter, client gate).
- **II**: the editor is RTL and the dates are Persian.
- **III**: the schema is additive, and DTO changes are additive.
- **IV and the dependency constraint**: still justified deviations (below).

No new violations. ✅

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Owner-chosen colours and fonts can depart from the art direction (Principle IV) | Owner decision (spec Clarifications, US8): campaigns need their own look without a developer. | Preset-only styles were the original spec. The owner explicitly lifted that limit. Guardrails keep the result readable, contained and fast. |
| Six new runtime dependencies (Constraints: "prefer … over a new dependency") | Owner instruction: "use additional frameworks … to not re-invent the wheel". Each replaces a subsystem: visual editor, colour science, font parsing, Jalali calendar, autoplay, picker. | A hand-built editor and helpers would be thousands of lines of the most bug-prone UI in the project (drag-and-drop, array forms, undo, viewport preview), to be maintained in-house. |
| A layout document stored as JSON rather than one table per section type | Puck's data model. New section types need no migration. | Per-type tables multiply schema changes and fight the editor. Integrity is enforced by one `zod` schema on every write. |
