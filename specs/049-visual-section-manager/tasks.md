---

description: "Task list for the Visual Section Manager"
---

# Tasks: Visual Section Manager

**Input**: Design documents from `specs/049-visual-section-manager/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/http-api.md](contracts/http-api.md),
[quickstart.md](quickstart.md)

**Tests**: Included. The plan and quickstart make four of them **release gates**: the zero-diff
homepage baseline (SC-006), the code-section isolation e2e (FR-030 and FR-031), the
validator/contrast unit tests (FR-057), and the API suites for every contract error row. API
suites run against the `.env.test` schema (`npm test`); unit suites with `npm run test:unit`
(`tests/unit/**/*.test.ts`).

**Organization**: grouped by user story, in spec priority order: P1 (US1, US7, US2), then P2
(US3, US5, US4, US8), then P3 (US6).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: the spec user story the task serves (US1–US8)

## Standing rules for every task

These rules are binding (CLAUDE.md and the constitution):

- **Never** `git restore`, `git checkout --`, `git stash` or `git add -A`. The owner keeps
  uncommitted edits (for example in `.env.example`). Stage by explicit path.
- Schema changes go through `npm run db:push` only. **Never** run `db:seed`, `db:fresh` or
  `prisma migrate`.
- `npm run build` rewrites `.next`, so restart the dev server afterwards and run the chunk check
  from quickstart §0 before trusting a browser.
- UI work follows the making-ui-changes skill and the UI Craft Rules:
  - tokens only, 4px grid, 44×44 targets;
  - Lucide icons, logical CSS properties;
  - `prefers-reduced-motion` respected;
  - check at 360/390 px.
- After code changes, run `graphify update .`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: dependencies, environment and static assets the later phases need.

- [X] T001 Install the runtime dependencies chosen in research.md, pinned as written:
  `npm install @puckeditor/core@~0.24.1 embla-carousel-autoplay@^8.6.0 react-colorful@^5
  culori@^4 fontkit@^2 react-day-picker@^9`, plus `npm install -D @types/culori
  @types/fontkit`. Then confirm `import { DayPicker } from "react-day-picker/persian"` resolves
  and type-checks under React 19.2 in a scratch file (delete it afterwards). If it fails, record
  the switch to `react-multi-date-picker` in research.md R5. Files: `package.json`,
  `package-lock.json`.
- [X] T002 [P] Append (do not rewrite) `SITE_MEDIA_DIR=` with a one-line comment ("uploaded
  section media and fonts; default data/uploads/site-media") to `.env.example`, using Edit on
  the current file contents so the owner's uncommitted edits are preserved.
- [X] T003 [P] Add the library fonts:
  - Install `@fontsource/lalezar` and `@fontsource/noto-naskh-arabic` as devDependencies.
  - Copy the Arabic-subset `*-400-normal.woff2` (Lalezar) and the Arabic-subset variable or
    400/700 woff2 (Noto Naskh Arabic) into `public/fonts/`.
  - Add `public/fonts/OFL-Lalezar.txt` and `public/fonts/OFL-NotoNaskhArabic.txt` from the
    packages' licence files, matching the existing `OFL-*.txt` pattern.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: the homepage renders from layout data, with **zero visible change**. No admin UI
yet.

**⚠️ CRITICAL**: no user-story work starts until T016 (the zero-diff gate) passes.

- [X] T004 Add the models to `prisma/schema.prisma` exactly as in data-model.md §1, then run
  `npm run db:push` (dev) and apply the schema to the test schema the way `tests/setup.ts`
  expects:
  - `SiteLayout`: `key String @id`, `draft Json`, `draftRev Int @default(0)`,
    `publishedVersionId Int? @unique`, `updatedAt @updatedAt`, `updatedById Int?`.
  - `SiteLayoutVersion`: `id`, `layoutKey`, `data Json`, `summary String?`,
    `source LayoutVersionSource` (enum `PUBLISH | RESTORE`), `restoredFromId Int?`,
    `createdAt @default(now())`, `createdById Int?`; index `(layoutKey, createdAt)`.
  - `DeletedSection`: `id`, `layoutKey`, `sectionId`, `item Json`, `formerIndex Int`,
    `deletedAt @default(now())`, `deletedById Int?`; index `(layoutKey, deletedAt)`.
  - `Badge`: `text @db.VarChar(24)`, `textColor @db.VarChar(9)`, `bgColor @db.VarChar(9)`,
    `font String?`, `startsAt/endsAt DateTime?`, timestamps.
  - `ProductBadge`: `productId`, `badgeId`, `order Int @default(0)`,
    `@@id([productId, badgeId])`, `@@index([badgeId])`, both relations
    `onDelete: Cascade`.
  - `SiteFont`: `family String @unique`, `fileName`, `format`, `bytes Int`,
    `hasPersianDigits Boolean`, `rightsConfirmedAt DateTime`, `uploadedById Int?`,
    `createdAt`.
  - Add the `badges ProductBadge[]` back-relation on `Product`. Add no columns to existing
    models.
- [X] T005 [P] Create the layout schema in `lib/site-layout/schema.ts` (zod; data-model §2).
  Constraints, quoted:
  - **Common props**: `label` "string ≤ 60"; `hidden` boolean; `devices`
    `"all" | "desktop" | "mobile"`; `width` `"full" | "contained"`; `height`
    `"compact" | "standard" | "tall" | "natural"`; `spaceTop`/`spaceBottom`
    `"none" | "sm" | "md" | "lg" | "xl"`; `startsAt`/`endsAt` "ISO UTC string | null";
    `badgeIds` "number[] ≤ 3"; `style` StyleSettings | null.
  - **Colour**: `/^#[0-9a-f]{6}([0-9a-f]{2})?$/i`.
  - **FontRef**: `"site:vazirmatn" | "site:estedad" | "lib:lalezar" | "lib:noto-naskh" |
    "upload:<id>"`.
  - **Size steps**: `"sm" | "body" | "lg" | "headline" | "display"`.
  - **Banner**: `alt` "string 1–150"; `headline` "≤ 60"; `body` "≤ 140"; `ctaLabel` "≤ 24
    (requires href)"; `href` "internal path `^/[^/]` or `https://…`; rejects `javascript:`,
    `data:`, `//host`"; `textPosition` `"start" | "center" | "end" | "none"`; countdown
    `onZero` `"hide-banner" | "hide-countdown" | "message"` with `message` "≤ 60".
  - **Banners**: `display` `"single" | "carousel" | "grid" | "stacked"`; `intervalSec` "3–15";
    `items` "1–10".
  - **Media**: `kind` `"image" | "video"`; `url` must start `/api/site-media/`, `/videos/` or
    `/images/`; `width`/`height` integers 1–10000; `poster` is required for video.
  - **Code**: `html` "≤ 100 KB".
  - **Announcement**: `text` "≤ 80"; `icon` `"telegram" | "instagram" | "phone" |
    "megaphone" | "none"`; `enabled` boolean; `announcements` "≤ 5".
  - The type union covers every row of data-model §2.2, including `LegacyBlackFridayVideo` and
    `LegacyBlackFriday`.
  - Export `layoutSchema` and the inferred types.
- [X] T006 [P] Create `lib/site-layout/visibility.ts`:
  - `isLive(item, now)`: false when `hidden`, when `startsAt > now`, or when `endsAt ≤ now`.
  - `filterVisible(data, now)`: applies `isLive` to sections, banners inside `Banners.items`,
    and announcements.
  - `statusOf(item, now, publishedIds)`: returns the derived status of data-model §3, with the
    Persian labels «پنهان», «زمان‌بندی‌شده», «پایان‌یافته», «پیش‌نویس», «فعال».
- [X] T007 [P] Create `lib/site-layout/guarded.ts` by moving `guarded()` out of
  `app/(main)/page.tsx` unchanged: a failing data section renders `null` and logs a warning.
- [X] T008 [P] Extract the hero into `components/home/Hero.tsx` from `app/(main)/page.tsx`,
  with markup and classes unchanged. Add a prop `announcements: Announcement[]`:
  - Render the ticker from the first announcement with `enabled && isLive`, mapping `icon` to
    the existing inline Telegram SVG or the Lucide `Instagram`, `Phone` or `Megaphone` icons.
  - Use `href`, opening in a new tab only for external links.
  - Render no ticker element when none is active (FR-008).
- [X] T009 Create `lib/site-layout/defaults.ts` with `DEFAULT_HOME_LAYOUT`. It is today's
  homepage as data, in today's order:
  1. `Hero`, with one announcement: text «کانال تلگرام — دریافت لیست روزانهٔ قیمت و موجودی»,
     icon `telegram`, href `https://t.me/HAMI_HAMRAH_ABBASI`, enabled.
  2. `LegacyBlackFridayVideo`
  3. `LegacyBlackFriday`
  4. `FeaturedProducts`
  5. `BrandFilm`
  6. `DiscountedProducts`
  7. `CategoryHub`
  8. `BrandShowcase`
  9. `AssemblyBand`

  Every built-in gets `width: "full"`, `height: "natural"`, `spaceTop/spaceBottom: "none"`,
  `devices: "all"` and `style: null`, so the frame adds no box (see T011). Each has a stable
  `id` (for example `"hero"`, `"bf-video"`). The module asserts `layoutSchema.parse` at import
  time in dev.
- [X] T010 Create `components/sections/sections.css` and `components/sections/SectionFrame.tsx`
  (server component):
  - When every common prop is at its built-in default and `style` is null, return `children`
    **unwrapped**. This keeps the zero-diff guarantee.
  - Otherwise wrap in a `<section>` with:
    - classes for width (`full`/contained `wrap container`);
    - height preset (`min-block-size` tokens, with media using `object-fit: cover`);
    - spacing from the 4px-grid tokens `none/sm/md/lg/xl`;
    - device visibility (`mobile` hides at `lg` and up; `desktop` hides below `lg`, as
      `display: none` so no gap remains).
  - Use logical properties only.
- [X] T011 Create the server Puck config `lib/site-layout/puck-config.server.tsx`:
  - One component per built-in type, each rendering the existing component inside
    `SectionFrame`:
    - `Hero` → `components/home/Hero.tsx`
    - `LegacyBlackFridayVideo` → `BlackFridayHeroVideo`
    - `LegacyBlackFriday` → `BlackFridayBanner`
    - `FeaturedProducts` → the existing `FeaturedProductsSection` logic via `guarded`, wrapped
      in `<Suspense fallback={<HomeRailSkeleton/>}>`
    - `DiscountedProducts`, `CategoryHub`, `BrandShowcase` → `guarded` + `Suspense(null)`, as
      in today's page
    - `BrandFilm`, `AssemblyBand` → direct
  - Server-safe renders only (Puck RSC rule, research R1).
- [X] T012 Create `lib/site-layout/store.ts` read path:
  - `getPublishedLayout(key)` returns the published version's `data`, or
    `DEFAULT_HOME_LAYOUT` when there is no row, no published version, the read throws, or
    `layoutSchema` fails (log a warning). This is FR-051.
  - `getDraftLayout(key)` returns `{ data, rev, publishedVersionId }`, defaulting the same way
    with `rev: 0`.
- [X] T013 Rewrite `app/(main)/page.tsx` to:
  - read `getPublishedLayout("home")`;
  - apply `filterVisible(data, new Date())`;
  - render `<Render config={serverConfig} data={…} />` from `@puckeditor/core`.

  Keep `metadata`, `export const revalidate = 60` and `import "./home.css"`. Remove the
  now-unused inline `Hero`, `guarded` and section wrappers (they moved in T007, T008 and T011).
- [X] T014 [P] Write `tests/unit/site-layout/schema.test.ts`:
  - `DEFAULT_HOME_LAYOUT` parses.
  - Each quoted limit in T005 is rejected one past the bound.
  - `href` rejects `javascript:alert(1)`, `data:text/html,x`, `//evil.com` and `http://x`, and
    accepts `/shop` and `https://t.me/x`.
- [X] T015 [P] Write `tests/unit/site-layout/visibility.test.ts`: the hidden, before-start,
  after-end and boundary (`endsAt === now` is not live) cases; banner-item and announcement
  filtering; every `statusOf` label.
- [X] T016 **Zero-diff gate (SC-006)**:
  1. Run `npm run typecheck`, `npm run test:unit`, then `npm run build`.
  2. Restart the dev server and run the quickstart §0 chunk check.
  3. Run `npx playwright test e2e/uiverify-home.spec.ts`. The UI Verify diff must be **empty**
     at 360, 390 and 1440 px, with no `SiteLayout` row present.

  Any diff blocks all later phases. Fix in T008–T011.

**Checkpoint**: the homepage is driven by layout data and looks identical.

---

## Phase 3: User Story 1 - Arrange and remove existing sections (Priority: P1) 🎯 MVP

**Goal**: the owner hides, shows, reorders and deletes homepage sections and edits the
announcement in `/admin/sections`, then publishes. This includes the Black Friday removal.

**Independent Test**: quickstart §2 and §3, steps 1–2: hide the Black Friday banner, delete the
Black Friday video, reorder two rails, edit the ticker, publish; within 60 s `/` matches, with
no gaps.

### Tests for User Story 1

- [ ] T017 [P] [US1] Write `tests/api/site-layout.test.ts` covering:
  - `GET /api/admin/layouts/home` returns the default with `draftRev: 0` when no row exists.
  - 401 when signed out and 403 for a RETAIL user, on every layout route.
  - `PUT …/draft` 400 with `details.issues` for an invalid layout, and 409 with
    `details.currentRev` on a stale `expectedRev`.
  - A successful save increments `draftRev`.
  - Removing a section writes a `DeletedSection` row with `formerIndex`.
  - `POST …/publish` creates a `SiteLayoutVersion(PUBLISH)` and sets `publishedVersionId`; 422
    with `needsConfirm: "empty"` when no section is visible; success with `confirmEmpty: true`.
  - `GET …/deleted` purges rows older than 30 days.
  - `POST …/deleted/[id]/restore` re-inserts at `min(formerIndex, length)`.
  - Use the helpers in `tests/helpers/db.ts` and `tests/helpers/request.ts`.
- [x] T018 [P] [US1] Write `e2e/section-manager.spec.ts` (US1 block). Sign in as admin, open
  `/admin/sections`, then:
  1. Hide «بنر بلک‌فرایدی» and delete the Black Friday video (confirm dialog). Move
     `DiscountedProducts` above `FeaturedProducts` using the move-up control, operated by
     keyboard.
  2. Change the announcement text.
  3. Publish, then assert on `/`: both Black Friday sections are absent, the order changed,
     and the new ticker text shows.
  4. Restore the video from «حذف‌شده‌های اخیر» and assert it is back in the editor at its old
     index.
  5. Verify RTL drag-and-drop works in the outline (constitution II verification).

### Implementation for User Story 1

- [ ] T019 [US1] Extend `lib/site-layout/validate.ts` (create it) with
  `validateLayout(data, mode)`, returning `{ issues, warnings }`. Implement data-model §2.3
  rules 1 (unique ids, singletons at most once), 2 (lengths and URLs via `layoutSchema`),
  6 (publish only: no visible section → `needsConfirm: "empty"`) and 7 (referenced `badgeIds`
  and `upload:` fonts exist; take a lookup argument so the module stays DB-free). Rules 3–5
  arrive in US3 and US8.
- [ ] T020 [US1] Extend `lib/site-layout/store.ts` with:
  - `saveDraft(key, expectedRev, data, userId)`: one transaction; rev mismatch →
    `ApiError(409, …, { currentRev, updatedAt, updatedBy })`; diff previous vs new section ids
    and insert a `DeletedSection` for each removed one.
  - `publish(key, expectedRev, userId, { note, confirmEmpty })`: one transaction; validates
    with mode `publish`; creates the version and sets the pointer; calls
    `revalidateHomepage()` after commit.
  - `listDeleted(key)`, which deletes rows older than 30 days first.
  - `restoreDeleted(key, id, expectedRev, userId)`.
  - On the first save with no row, also create version #1 from the default (data-model §1
    "Initialisation").
- [ ] T021 [P] [US1] Create `app/api/admin/layouts/[key]/route.ts` (GET, contract
  "Layout (admin)"). Only `key === "home"` is valid; anything else is 404. Use
  `withAuth(…, { roles: [Role.ADMIN] })` and `withErrorHandling`, as
  `app/api/admin/settings/card-to-card/route.ts` does.
- [ ] T022 [P] [US1] Create `app/api/admin/layouts/[key]/draft/route.ts` (PUT). Body
  `z.object({ expectedRev: z.number().int().min(0), data: z.unknown() }).strict()`. Validate
  `data` with `layoutSchema` + `validateLayout(…, "save")`. Respond
  `{ draftRev, warnings, deletedSectionIds }`.
- [ ] T023 [P] [US1] Create `app/api/admin/layouts/[key]/publish/route.ts` (POST). Body
  `{ expectedRev, note?: string ≤ 200, confirmEmpty?: true }`. Return 422 per the contract.
  Respond `{ versionId, summary }`.
- [ ] T024 [P] [US1] Create `app/api/admin/layouts/[key]/deleted/route.ts` (GET) and
  `app/api/admin/layouts/[key]/deleted/[id]/restore/route.ts` (POST, body `{ expectedRev }`).
- [ ] T025 [P] [US1] Create `components/admin/sections/fa-dictionary.ts`: a Persian
  translation of every Puck-owned string, using the key list in Puck's Dictionary API
  reference. Fill all keys, not a subset, so no English leaks into the editor.
- [ ] T026 [US1] Create `lib/site-layout/puck-config.editor.tsx` (client config):
  - **Labels**: every built-in gets a Persian `label` («بخش اصلی (هیرو)», «ویدیوی بلک‌فرایدی»,
    «بنر بلک‌فرایدی», «محصولات ویژه», «فیلم برند», «محصولات تخفیف‌دار», «دسته‌بندی‌ها»,
    «برندها», «بخش پایانی»).
  - **Canvas render**: a labelled placeholder card in the editor canvas (research R1: data
    sections cannot render client-side). Hero and the legacy pieces may render a static
    thumbnail.
  - **Common fields** in a `FieldGroup` «عمومی»: `label` (text) and `hidden` (checkbox
    «پنهان»).
  - **Hero**: an `announcements` array field (text, icon select, href, enabled).
  - **Insertion**: built-ins are not insertable here. The catalogue comes in US2 and US4.
- [ ] T027 [US1] Create `components/admin/sections/SectionsEditor.tsx` (`"use client"`):
  - **Setup**: render `<Puck>` inside `<div dir="rtl" lang="fa">` with the `fa-dictionary`,
    the editor config and `viewports` (390 «موبایل», 1440 «دسکتاپ»). Load the draft from
    `GET /api/admin/layouts/home`.
  - **Header buttons**: «ذخیرهٔ پیش‌نویس» (draft PUT with `expectedRev`) and «انتشار»
    (save, then publish). The empty-page warning goes in a `<dialog>` that resends with
    `confirmEmpty: true`.
  - **Action bar override**: add move-up and move-down buttons (44×44, `aria-label`
    «انتقال به بالا» / «انتقال به پایین») that dispatch Puck's `move` action. Replace the
    built-in delete with a confirm `<dialog>` naming the section.
  - **Hidden sections**: show them dimmed in the outline with an «پنهان» chip.
  - **Feedback**: show every API error's Persian `message` and its `details.issues`, with the
    field path highlighted.
- [ ] T028 [P] [US1] Create `components/admin/sections/DeletedPanel.tsx`: lists
  `GET …/deleted` (label, type, deleted time in `fa-IR-u-ca-persian`, Tehran time) with a
  «بازگردانی» button calling restore, then reload the editor data.
- [ ] T029 [US1] Create `app/(admin)/admin/sections/page.tsx`: an `AdminPageHeader` titled
  «بخش‌های سایت», then `SectionsEditor` and `DeletedPanel`, loaded with `next/dynamic`
  (`ssr: false`) so Puck is code-split to this route only.
- [ ] T030 [P] [US1] Add `{ href: "/admin/sections", label: "بخش‌های سایت", short: "بخش‌ها",
  icon: LayoutTemplate }` to `DESTINATIONS` in `components/admin/AdminSidebar.tsx`. Keep it
  sheet-only unless `RAIL_HREFS` has room; read that file's rail-width comments first.

**Checkpoint**: the owner can remove the Black Friday pieces and reorder sections without
code. This is the MVP.

---

## Phase 4: User Story 7 - Draft, preview and safe publish (Priority: P1)

**Goal**: version history with one-step restore, discard, full-page preview, and conflict
handling.

**Independent Test**: quickstart §3 step 3 and §9. Edits stay invisible to shoppers until
publish. Preview shows the draft. Restoring the previous version reverts `/`. A second tab gets
a conflict notice.

### Tests for User Story 7

- [ ] T031 [P] [US7] Extend `tests/api/site-layout.test.ts`:
  - `GET …/versions` returns the newest 20 only.
  - Restoring a version outside the newest 20 → 404.
  - Restore creates a `RESTORE` version with `restoredFromId` and sets the draft to its data.
  - `discard` resets the draft to the published data and increments `draftRev`.
  - `GET /api/admin/preview` → 307 to `/` with the Draft Mode cookie, and 403 for non-admins.
  - `validate` returns issues without writing.
- [x] T032 [P] [US7] Extend `e2e/section-manager.spec.ts` (US7 block):
  - Edit and save a draft; a second browser context (signed out) sees the published `/`.
  - «پیش‌نمایش کامل» shows the draft with the «پیش‌نمایش» bar.
  - Publish, then restore the previous version and assert `/` reverts.
  - Two admin tabs: a save in B after A → conflict dialog and no overwrite.

### Implementation for User Story 7

- [ ] T033 [P] [US7] Create `lib/site-layout/summary.ts`: `summarize(prev, next)` → a Persian
  summary («۲ بخش اضافه شد، ۱ بخش حذف شد، ترتیب تغییر کرد، «…» ویرایش شد»), with Persian
  digits via `toLocaleString("fa-IR")`.
- [ ] T034 [US7] Extend `lib/site-layout/store.ts` with:
  - `listVersions(key)`: newest 20.
  - `restoreVersion(key, id, expectedRev, userId)`: only within the newest 20; draft :=
    data; new `RESTORE` version; pointer; `revalidateHomepage()`.
  - `discardDraft(key, expectedRev)`.
  - Use `summarize()` in `publish`.
- [ ] T035 [P] [US7] Create `app/api/admin/layouts/[key]/versions/route.ts` (GET),
  `app/api/admin/layouts/[key]/versions/[id]/restore/route.ts` (POST),
  `app/api/admin/layouts/[key]/discard/route.ts` (POST) and
  `app/api/admin/layouts/[key]/validate/route.ts` (POST, body
  `{ data, mode: "save" | "publish" }`).
- [ ] T036 [P] [US7] Create `app/api/admin/preview/route.ts`:
  - GET (admin): `(await draftMode()).enable()`, then `redirect("/")`.
  - DELETE: `disable()`, then 204.
- [ ] T037 [US7] Update `app/(main)/page.tsx`:
  - When `(await draftMode()).isEnabled` **and** the current session is an `ADMIN` (use the
    existing session helper in `lib/auth.ts`), render `getDraftLayout("home").data` and a fixed
    «پیش‌نمایش — منتشر نشده» bar with an «خروج از پیش‌نمایش» button (DELETE preview, then
    reload).
  - Otherwise behave exactly as before. The session read must happen only inside the
    Draft Mode branch, so the ISR page stays static.
- [ ] T038 [P] [US7] Create `components/admin/sections/VersionsPanel.tsx`: the newest 20
  versions (source, summary, author, `fa-IR-u-ca-persian` time) with a «بازگردانی» button
  behind a confirm dialog.
- [ ] T039 [US7] Update `components/admin/sections/SectionsEditor.tsx`:
  - Add «لغو تغییرات» (discard, confirm dialog) and «پیش‌نمایش کامل» (opens
    `/api/admin/preview` in a new tab).
  - Show an «تغییرات منتشرنشده» indicator from `hasUnpublishedChanges`.
  - Handle 409 with a dialog showing who saved and when, offering «بارگذاری نسخهٔ جدید» or
    «ماندن» (keep local; the next save stays blocked until reload). Never auto-overwrite.
  - On a 401 (expired session), keep the unsaved Puck data in `sessionStorage` and offer to
    sign in again, then restore it (spec Edge Cases).

**Checkpoint**: edits are safe, previewable and reversible.

---

## Phase 5: User Story 2 - Banner management with upload, sliders and display styles (Priority: P1)

**Goal**: uploaded image and video banners in single, carousel, grid and stacked styles, with
mobile media, text, CTA and links.

**Independent Test**: quickstart §4. One banner section plus a three-banner carousel, from
uploads, at 360 px and desktop. Rejected uploads show Persian errors. Video plays on iOS
(206).

### Tests for User Story 2

- [ ] T040 [P] [US2] Write `tests/api/site-media.test.ts`:
  - Upload a valid JPG/PNG/WebP/AVIF/MP4/WebM → `{ url, kind, width, height, bytes }`.
  - A GIF and a renamed text file → 400 with a message naming the formats.
  - A 9 MB image and a 21 MB video → 413 naming "۸ مگابایت" / "۲۰ مگابایت".
  - Width/height outside 1–10000 → 400.
  - Non-admin → 403.
  - `GET /api/site-media/<file>` → 200 with `Accept-Ranges: bytes`; `Range: bytes=0-1` → 206
    with `Content-Range: bytes 0-1/<size>` and 2 bytes; an unsatisfiable range → 416; a bad
    filename pattern → 404.
- [x] T041 [P] [US2] Extend `e2e/section-manager.spec.ts` (US2 block):
  - Add «چند بنر» with three uploaded images in carousel style. Check auto-advance; pause on
    hover and on keyboard focus; arrows and dots; no auto-advance under
    `emulateMedia({ reducedMotion: "reduce" })`.
  - The mobile image is used at 360 px.
  - Grid style becomes swipeable at 360 px.
  - CLS ≤ 0.05 via `PerformanceObserver`.

### Implementation for User Story 2

- [ ] T042 [US2] Create `lib/media/sniff.ts`:
  - Move `extensionFor()` out of `app/api/admin/catalog-images/route.ts`, unchanged.
  - Add `.mp4` (`ftyp` at bytes 4–8) and `.webm` (`1A 45 DF A3`).
  - Export the MIME map.
  - Update the catalog-images route to import it, with no behaviour change; the existing
    `tests/api/admin-catalog-images.test.ts` must stay green.
- [ ] T043 [P] [US2] Create `app/api/admin/site-media/route.ts` (POST multipart, contract
  "Media"):
  - Fields: `file`, `purpose`, `width`, `height`.
  - Limits: images ≤ 8 MB (JPG, PNG, WebP, AVIF); videos ≤ 20 MB (MP4, WebM).
  - Store `randomUUID()+ext` in `SITE_MEDIA_DIR` (default `data/uploads/site-media`), using
    `writeFile(…, { flag: "wx" })`.
  - Return Persian errors.
- [ ] T044 [P] [US2] Create `app/api/site-media/[filename]/route.ts` (public GET):
  - Filename regex
    `^[0-9a-f-]+\.(jpg|png|webp|avif|mp4|webm|woff2|woff|ttf|otf)$`; it also looks in the
    `fonts/` subfolder for font extensions.
  - `Cache-Control: public, max-age=31536000, immutable`; `nosniff`; no CORS header.
  - `Range` → 206 via `fs.open` + `read`, with `Content-Range` and `Accept-Ranges`; an
    unsatisfiable range → 416.
- [ ] T045 [P] [US2] Create `lib/site-layout/treatments.ts`: 3–4 brand banner treatments
  (overlay + text colour pairs) built from existing CSS tokens (burgundy/oxblood, champagne,
  paper, ink), each with Persian label and preview swatch. They are the default and the
  one-tap starting points (FR-020).
- [ ] T046 [P] [US2] Create `components/sections/BannerMedia.tsx` (`"use client"`):
  - `<picture>` with a `(max-width: 1023px)` source for `mobileMedia`.
  - `next/image` (or a plain `img` for `/api/` URLs) with `width`/`height` and CSS
    `aspect-ratio`.
  - `<video muted playsInline loop autoPlay poster>`, which does not autoplay under reduced
    motion and shows the poster instead.
  - On `error`, call `onBroken()` so the parent hides the item (FR-050). Never show a broken
    frame.
- [ ] T047 [US2] Create `components/sections/BannersSection.tsx` (server):
  - Renders `single`, `grid` (2–3 across at `lg`, horizontal scroll-snap swipe below `lg`) and
    `stacked`, delegating `carousel` to T048.
  - Each banner shows: media; an optional headline/body/CTA block positioned by `textPosition`
    (logical start/end); the treatment's overlay.
  - The link wraps the banner: internal links via `next/link`, external links with
    `target="_blank" rel="noopener noreferrer"`.
  - Long text is clamped by line count, so nothing overflows at 360 px.
- [ ] T048 [P] [US2] Create `components/sections/BannerCarousel.tsx` (`"use client"`):
  - `useEmblaCarousel({ direction: "rtl", loop: true })`.
  - Load `Autoplay({ delay: intervalSec*1000, stopOnMouseEnter: true, stopOnFocusIn: true,
    stopOnInteraction: false })` only when `autoplay` is set and
    `matchMedia("(prefers-reduced-motion: reduce)")` does not match.
  - Previous/next buttons (44×44, Lucide chevrons, mirrored for RTL) and dot buttons with
    `aria-label` «بنر n از m».
  - `aria-roledescription="carousel"`; slides as `group`.
  - Skips items reported broken.
- [ ] T049 [P] [US2] Create `components/admin/sections/fields/MediaField.tsx` (Puck custom
  field):
  - A file input that measures `naturalWidth`/`naturalHeight` or video
    `videoWidth`/`videoHeight` before uploading to `/api/admin/site-media`.
  - Shows a preview and the Persian errors.
  - For video, requires a poster upload.
  - An «حذف» (remove) button.
- [ ] T050 [US2] Register `Banners` in both Puck configs (`lib/site-layout/puck-config.server.tsx`
  rendering `SectionFrame` + `BannersSection`; `lib/site-layout/puck-config.editor.tsx` with
  fields):
  - `display` select; `autoplay` checkbox; `intervalSec` number 3–15.
  - `items` array 1–10 (`media` and `mobileMedia` via MediaField, `alt`, `headline`, `body`,
    `ctaLabel`, `href`, `textPosition`, `treatment` select from `treatments.ts`).
  - Catalogue entries «بنر» (`display: "single"`, one item) and «چند بنر»
    (`display: "carousel"`, three empty items) under category «بنرها».
  - New sections default to `spaceTop/Bottom: "md"`, `width: "contained"`.
- [ ] T051 [US2] Re-run the zero-diff gate (T016 steps). Adding banner types must not change
  the default homepage.

**Checkpoint**: the owner can launch a new campaign banner or slider without code.

---

## Phase 6: User Story 3 - Scheduling and automatic expiry (Priority: P2)

**Goal**: start and end times on sections, banners, announcements (and later badges), with
automatic appear/disappear and countdowns with an on-zero behaviour.

**Independent Test**: quickstart §7. A banner ending in 2 minutes disappears on its own, and
its countdown shows the owner's message at zero.

### Tests for User Story 3

- [ ] T052 [P] [US3] Extend `tests/unit/site-layout/validate.test.ts`: `startsAt ≥ endsAt` →
  issue «زمان شروع باید پیش از زمان پایان باشد»; a countdown `target` in the past → warning,
  not an issue.
- [x] T053 [P] [US3] Extend `e2e/section-manager.spec.ts` (US3 block) using
  `page.clock`:
  - A banner with `endsAt = now + 2 min` and a countdown with `onZero: "message"`.
  - Advance the clock: the countdown never shows a negative value, the message appears at
    zero, and an open page hides the banner at `endsAt` (ScheduleGate).
  - The dashboard shows «پایان‌یافته».

### Implementation for User Story 3

- [ ] T054 [US3] Add data-model §2.3 rule 3 to `lib/site-layout/validate.ts`: `startsAt <
  endsAt` for sections, banners and announcements; a past countdown target → warning.
- [ ] T055 [P] [US3] Create `components/admin/sections/fields/JalaliDateTimeField.tsx`:
  - `DayPicker` from `react-day-picker/persian`, a native `type="time"` input, and a «پاک کردن»
    (clear) button.
  - Interprets input as `Asia/Tehran` (UTC+03:30, no DST) and stores a UTC ISO string.
  - Displays with `Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran",
    dateStyle: "medium", timeStyle: "short" })`.
- [ ] T056 [P] [US3] Create `components/sections/ScheduleGate.tsx` (`"use client"`):
  - Receives `startsAt` and `endsAt`.
  - After mount, renders `null` when `now < startsAt` or `now ≥ endsAt`, and sets a timeout
    to hide at `endsAt`.
  - Renders children on the server pass, so hydration matches; the server has already
    filtered with `isLive`.
- [ ] T057 [P] [US3] Create `components/sections/BannerCountdown.tsx` (`"use client"`):
  - Generalise the `Countdown` in `components/home/BlackFridayBanner.tsx`: same
    mount-then-tick pattern (`null` until mounted), `fa-IR` two-digit numerals, and
    `Math.max(0, …)` so it is never negative.
  - At zero: `hide-banner` calls `onHide`; `hide-countdown` renders `null`; `message` renders
    the owner's text.
  - Leave `BlackFridayBanner.tsx` itself unchanged (legacy).
- [ ] T058 [US3] Wire scheduling into the configs and renderers:
  - Add `startsAt`/`endsAt` (JalaliDateTimeField) to the common field group, to `Banners`
    items and to Hero `announcements`.
  - Add the `countdown` group (target, onZero, message) to `Banners` items.
  - Wrap scheduled sections and banners in `ScheduleGate` inside `SectionFrame` and
    `BannersSection`, and render `BannerCountdown` in `BannersSection`. Files:
    `lib/site-layout/puck-config.editor.tsx`, `lib/site-layout/puck-config.server.tsx`,
    `components/sections/SectionFrame.tsx`, `components/sections/BannersSection.tsx`,
    `components/home/Hero.tsx`.
- [ ] T059 [US3] Show each section's status chip («فعال/زمان‌بندی‌شده/پایان‌یافته/پنهان/
  پیش‌نویس», from `statusOf`) in the editor outline via Puck's `componentItem`/outline
  override in `components/admin/sections/SectionsEditor.tsx`.

**Checkpoint**: campaigns expire on their own. The Black Friday problem cannot recur.

---

## Phase 7: User Story 5 - Size, spacing and visibility per device (Priority: P2)

**Goal**: width, height preset, spacing above and below, and device visibility per section.

**Independent Test**: one banner set to contained, compact and mobile-only shows only on
phones at compact height. Desktop is unaffected and has no gap.

### Tests for User Story 5

- [x] T060 [P] [US5] Extend `e2e/section-manager.spec.ts` (US5 block):
  - A banner set to `contained`, `compact`, `mobile` is visible at 390 px with its compact
    height, and absent at 1440 px, where the neighbouring sections are adjacent with no gap.
  - Switching height presets causes no image distortion (`object-fit` check).

### Implementation for User Story 5

- [ ] T061 [US5] Define the height presets (`compact`, `standard`, `tall` as responsive
  `min-block-size`/`aspect-ratio` tokens) and spacing steps (`none/sm/md/lg/xl` on the 4px
  grid) in `components/sections/sections.css`, using existing spacing tokens where they exist.
  Apply them in `components/sections/SectionFrame.tsx`. Media inside fills its frame with
  `object-fit: cover` (FR-036).
- [ ] T062 [US5] Add a `FieldGroup` «اندازه و نمایش» to every component in
  `lib/site-layout/puck-config.editor.tsx`:
  - `width` (radio «تمام‌عرض/محدود»)
  - `height` (select «فشرده/استاندارد/بلند/طبیعی»)
  - `spaceTop`/`spaceBottom` (selects)
  - `devices` (radio «همه/فقط دسکتاپ/فقط موبایل»)

  Built-ins keep the T009 defaults, so they stay unchanged until edited.

**Checkpoint**: sections can be sized and targeted per device.

---

## Phase 8: User Story 4 - Add new sections and choose their type (Priority: P2)

**Goal**: an add-section catalogue (image, banner, multiple banners, code, and built-ins when
absent), plus isolated code sections.

**Independent Test**: add one section of each type between two existing sections, and confirm
each renders in place. The isolation e2e passes.

### Tests for User Story 4

- [x] T063 [P] [US4] Write `e2e/code-section-isolation.spec.ts`, a **security gate** and
  quickstart §5. Sign in as admin, publish a Code section whose HTML runs a probe script that
  posts results to the parent, and assert:
  - `document.cookie === ""` (or a SecurityError);
  - `localStorage` throws;
  - `fetch("/api/auth/me", { credentials: "include" })` returns 401;
  - a `POST /api/cart/items` with credentials leaves the admin's cart unchanged;
  - `top.location.href = …` throws and the shop URL is unchanged;
  - `parent.document` throws;
  - a `<style>` inside the frame does not change the shop's `<body>` computed style;
  - the shop page's `Content-Security-Policy` header still contains `'nonce-` and
    `'strict-dynamic'`.
- [ ] T064 [P] [US4] Extend `tests/api/site-layout.test.ts`:
  - `GET /api/embed/code/<id>?key=home` returns the published HTML with the exact
    `Content-Security-Policy: sandbox …` header from the contract, plus `nosniff` and
    `no-referrer`.
  - 404 for a hidden, off-schedule or unknown section.
  - `draft=1` → 404 when not admin, and 200 with `Cache-Control: no-store` for admin.
  - A second singleton built-in in a draft → 400.

### Implementation for User Story 4

- [ ] T065 [P] [US4] Create `components/sections/ImageSection.tsx` (server): a single image
  with `alt`, optional link (same link rules as banners), `aspect-ratio` from the stored
  dimensions, and hidden on error (via `BannerMedia`). Register `Image` in both Puck configs,
  with MediaField, `alt` and `href`.
- [ ] T066 [P] [US4] Create `app/api/embed/code/[sectionId]/route.ts` (contract
  "Code-section embed"):
  - Read the section from the published layout, or from the draft when `draft=1` **and** the
    session is an admin.
  - Return 404 unless the type is `Code` and `isLive`.
  - Respond with `text/html; charset=utf-8`; body = owner HTML + the height reporter
    (`ResizeObserver` → `parent.postMessage({ type: "hami-embed-height", h }, "*")`).
  - Headers: `Content-Security-Policy: sandbox allow-scripts allow-popups
    allow-popups-to-escape-sandbox allow-forms; default-src * data: blob: 'unsafe-inline'
    'unsafe-eval'; frame-ancestors 'self'`, `X-Content-Type-Options: nosniff`,
    `Referrer-Policy: no-referrer`, plus `Cache-Control: no-store` for drafts.
  - The route lives under `/api/`, so `middleware.ts` does not touch it. **Do not edit
    `middleware.ts` or `lib/security/csp.ts`.**
- [ ] T067 [P] [US4] Create `components/sections/CodeSection.tsx` (`"use client"`):
  - `<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
    src="/api/embed/code/<id>?key=home[&draft=1]" loading="lazy" referrerpolicy="no-referrer"
    title={label}>`. **Never** add `allow-same-origin` or `allow-top-navigation*`.
  - The height comes from the preset, or from messages accepted only when
    `event.source === iframe.contentWindow`, clamped to `[0, maxHeight]`.
  - Reserve the initial height to avoid layout shift.
  - On `error`, or with no height message within 10 s while in auto mode, hide the section
    (FR-033).
- [ ] T068 [US4] Register `Code` in both configs:
  - Fields: `html` (textarea, monospace, `dir="ltr"`, max 100 KB) and `maxHeight` (select of
    px steps).
  - A fixed Persian note (FR-034): «اسکریپت‌های این بخش در یک قاب جداگانه اجرا می‌شوند و به
    صفحهٔ فروشگاه، ورود کاربران یا سبد خرید دسترسی ندارند؛ ابزارهایی مانند چت یا آمار
    سراسری سایت از این بخش کار نمی‌کنند.»
- [ ] T069 [US4] Build the add-section catalogue in `lib/site-layout/puck-config.editor.tsx`
  and `components/admin/sections/SectionsEditor.tsx`:
  - Categories «بنرها» (بنر, چند بنر), «محتوا» (تصویر, کد) and «بخش‌های فروشگاه» (the
    built-ins).
  - A drawer override hides a built-in singleton while it is already in the data (FR-006).
  - `Hero`, `LegacyBlackFridayVideo` and `LegacyBlackFriday` are never offered.
  - Add the singleton check (rule 1) to the server validator test coverage already in T017.

**Checkpoint**: the owner can add any section type, and code runs isolated.

---

## Phase 9: User Story 8 - Custom colours and fonts, safely (Priority: P2)

**Goal**: any colour and any font on sections, banners, CTAs, badges and the announcement bar.
Guardrails: blocking contrast, confinement, size steps, a 3-font limit, fallback, and
validated uploads.

**Independent Test**: quickstart §6. A low-contrast pair is blocked with a one-click fix. A
Latin-only font is rejected. A fourth font blocks publish. A slow font shows fallback text.
Pages outside the section are pixel-identical.

### Tests for User Story 8

- [ ] T070 [P] [US8] Write `tests/unit/site-layout/contrast.test.ts`:
  - `#777777` on `#888888` fails at 4.5.
  - Black on white = 21.
  - Translucent colours are composited over both black and white and the worse result counts.
  - `nearestPassing(fg, bg, 4.5)` returns a colour that passes, with OKLCH hue within ±2° of
    the input (for chromatic inputs).
  - 3:1 is used for `headline`/`display` sizes and button outlines.
- [ ] T071 [P] [US8] Extend `tests/unit/site-layout/validate.test.ts`:
  - A failing pair → an issue with `{ path, ratio, required, suggestion }`.
  - Text over media with `treatment: "custom"` and no overlay → issue (FR-058).
  - 4 distinct `lib:`/`upload:` fonts on visible sections → publish issue listing the section
    ids, while save is still allowed.
  - Font refs that don't match `FontRef` are rejected (FR-068).
- [ ] T072 [P] [US8] Write `tests/api/site-fonts.test.ts`:
  - A valid Persian WOFF2 fixture → `{ ref: "upload:<id>", family, hasPersianDigits }`.
  - A Latin-only font → 400 «این فونت حروف فارسی ندارد».
  - A non-font file → 400.
  - More than 2 MB → 413.
  - Missing `rightsConfirmed` → 400.
  - A duplicate `family` → 400.
  - A family with `;{}"<>` → 400.
  - `GET` includes the 4 built-ins.
  - `DELETE` without `confirm` → 409 with `details.usage`; with `confirm=1` the ref is
    stripped from the draft and badges.
  - Put the fixtures in `tests/fixtures/fonts/`: subset-generated tiny fonts committed under
    the OFL.

### Implementation for User Story 8

- [ ] T073 [P] [US8] Create `lib/site-layout/contrast.ts` with culori:
  - `ratio(fg, bg)` via `wcagContrast`, compositing alpha over `#000` and `#fff` and returning
    the minimum.
  - `required(role)`: 4.5 for normal text, 3 for `headline`/`display` and outlines.
  - `nearestPassing(fg, bg, min)`: step the OKLCH `l` of `fg` toward higher contrast with
    `clampChroma`, and return `formatHex`.
  - The module has no DB imports and is safe on both client and server.
- [ ] T074 [P] [US8] Create `lib/site-layout/fonts.ts`:
  - `BUILTIN_FONTS`: Vazirmatn and Estedad as `site:`; Lalezar and Noto Naskh as `lib:`,
    pointing at the T003 files.
  - `parseFontRef()`.
  - `fontFaceCss(refs, uploads)`: emits `@font-face { font-family: "<family>"; src:
    url(...) format(...); font-display: swap; }` only for the refs given. The family name is
    re-validated against `/^[\p{L}\p{N} -]{1,40}$/u`.
  - `fontStack(ref)`: `"<family>", var(--font-sans)` for per-character fallback (FR-063).
- [ ] T075 [US8] Add rules 4 and 5 (data-model §2.3) to `lib/site-layout/validate.ts`:
  - Every StyleSettings pair: `text`/`bg`, `cta.text`/`cta.fill`, and `cta.border`/`bg` at 3:1.
  - Each banner's text over `overlay`. When text sits over media, require an overlay or a
    treatment (FR-058).
  - Publish-only: distinct non-site fonts across visible sections and badges must be ≤ 3, and
    the issue lists the responsible section ids.
- [ ] T076 [US8] Apply styles in the renderers:
  - `components/sections/SectionFrame.tsx` and `components/sections/BannersSection.tsx` emit
    `style={{ "--s-bg", "--s-text", "--s-cta-fill", "--s-cta-text", "--s-cta-border",
    "--s-head-font", "--s-body-font", "--s-cta-font", "--s-head-size", "--s-body-size" }}` on
    the section's own root only.
  - `components/sections/sections.css` reads them with token fallbacks, maps the size steps to
    responsive `clamp()` tokens on the existing type scale, and adds the two-tone focus ring
    (FR-059).
  - No dark-mode remap of `--s-*` (FR-067).
  - `SectionFrame` must still return unwrapped children when `style` is null (zero-diff).
- [ ] T077 [US8] In `app/(main)/page.tsx`, collect the font refs used by the visible sections
  and badges, look up the uploads, and render one `<style>{fontFaceCss(…)}</style>` before
  `<Render>`. Nothing is emitted when no custom fonts are used. The CSP already allows
  `style-src 'unsafe-inline'` and `font-src 'self'`.
- [ ] T078 [P] [US8] Create `app/api/admin/fonts/route.ts` (GET, POST multipart) and
  `app/api/admin/fonts/[id]/route.ts` (DELETE), per contract "Fonts":
  - The POST validates with `fontkit.create(buffer)`: it must parse; ≤ 2 MB; every core
    Persian letter (ا ب پ ت ث ج چ ح خ د ذ ر ز ژ س ش ص ض ط ظ ع غ ف ق ک گ ل م ن و ه ی) passes
    `hasGlyphForCodePoint`; `hasPersianDigits` is recorded for U+06F0–U+06F9.
  - Store the file under `SITE_MEDIA_DIR/fonts/<uuid>.<ext>`, served by the T044 route.
  - The DELETE reports usage across the draft, badges and the newest 20 versions. It keeps the
    file while any of those versions references it (FR-069).
- [ ] T079 [P] [US8] Create `components/admin/sections/fields/ColorField.tsx`:
  - `HexAlphaColorPicker` from react-colorful, a hex text input validated by the Colour regex,
    swatches from the brand palette (read from the CSS tokens), and the last 8 colours used
    (`localStorage`, wrapped in try/catch).
  - Live contrast against its paired colour: ratio shown in Persian digits, «کافی نیست»
    state, and an «اعمال رنگ پیشنهادی» button using `nearestPassing`.
- [ ] T080 [P] [US8] Create `components/admin/sections/fields/FontField.tsx`:
  - A list from `GET /api/admin/fonts` with a live preview «حامی همراه — ۰۱۲۳۴۵۶۷۸۹», loading
    each font with `FontFace`.
  - An «بارگذاری فونت» flow: file, family name, and the required checkbox «حق استفاده از این
    فونت در وب را دارم».
  - A «پیش‌فرض سایت» (site default) option.
- [ ] T081 [US8] Add the `FieldGroup` «رنگ و فونت» to every non-legacy component and to
  `Banners` items in `lib/site-layout/puck-config.editor.tsx`:
  - Colours: `bg`, `text`, `cta.fill/text/border`, `overlay`.
  - Fonts: `headingFont`, `bodyFont`, `ctaFont`.
  - Size steps: `headingSize`, `bodySize` (select «کوچک/متن/بزرگ/تیتر/نمایشی»).
  - Treatment: `custom` unlocks the custom colours.
  - A «بازگشت به سبک پیش‌فرض» button that sets `style: null` and the treatment to the
    default (FR-066).
  - Run `validateLayout` on change and show the issues inline.
- [ ] T082 [US8] Add owner colours to the Hero announcement bar: bg, text and font in the
  `announcements` item fields, applied as `--s-*` variables on the ticker element in
  `components/home/Hero.tsx`. With none set, the ticker is unchanged.

**Checkpoint**: owner styling works, and nothing they choose can make text unreadable or leak
outside its section.

---

## Phase 10: User Story 6 - Badges and labels (Priority: P3)

**Goal**: reusable, scheduled, styled badges on sections, banners and products: cards
everywhere and the product page.

**Independent Test**: quickstart §8. «جدید» on a banner and a product shows on the banner, on
every card of that product and on its product page. Deleting it warns "1 product, 1 section".

### Tests for User Story 6

- [ ] T083 [P] [US6] Write `tests/api/badges.test.ts`:
  - CRUD per contract: `text` 1–24 after trim; colours match the Colour regex; a failing
    contrast pair → 400 with a suggestion; `startsAt < endsAt`.
  - `PUT /api/admin/products/[id]/badges` with an ordered list ≤ 5; an unknown badge → 404.
  - DELETE without `confirm` → 409 `details.usage { products, sections }`; with confirm, the
    `ProductBadge` rows are gone and the id is stripped from the draft.
  - The storefront product DTO from `queryProducts` contains only active badges, at most 2,
    in order.
  - Non-admin → 403.

### Implementation for User Story 6

- [ ] T084 [P] [US6] Create `app/api/admin/badges/route.ts` (GET with usage counts; POST) and
  `app/api/admin/badges/[id]/route.ts` (PATCH; DELETE with `confirm`). Use
  `lib/site-layout/contrast.ts` for the pair check. Call `revalidateHomepage()` on every
  change.
- [ ] T085 [P] [US6] Create `app/api/admin/products/[id]/badges/route.ts` (PUT
  `{ badgeIds: number[] ≤ 5 }`): replace the set in one transaction with
  `order = index`, then `revalidateHomepage()`.
- [ ] T086 [US6] Extend `lib/catalog-db.ts`:
  - Include `badges: { include: { badge: true }, orderBy: { order: "asc" } }` in the product
    query used by `serializeProduct`.
  - Add `badges` (active only, at most 2 on cards; the full active list for the product page)
    as `{ id, text, textColor, bgColor, font }`. This is additive; existing fields are
    unchanged (constitution III).
  - Admin serialisation gains `badgeIds`.
- [ ] T087 [P] [US6] Create `components/sections/SectionBadges.tsx` (server): chips with
  `bg`/`text` colours and `fontStack(font)`, `text-*` from the type scale, and wrapping
  without overflow at 360 px. It is used by `SectionFrame`, `BannersSection` and the product
  surfaces.
- [ ] T088 [US6] Render product badges in `components/shop/ProductCard.tsx`,
  `components/tma/ProductCard.tsx` and `app/(main)/shop/[slug]/page.tsx`:
  - Place them near the title, **never** in place of stock, price or discount
    (constitution I).
  - Check every consumer of the card (`ProductRail`, `ShopResults`, `CatalogListing`, home
    rails) at 360 and 1440.
  - Badge fonts used on these pages are emitted with `fontFaceCss` the same way as T077.
- [ ] T089 [US6] Add a `badgeIds` custom field (a multi-select of active badges with previews,
  max 3) to the common field group and to `Banners` items in
  `lib/site-layout/puck-config.editor.tsx`. Render them in `SectionFrame` and `BannersSection`.
- [ ] T090 [P] [US6] Create `components/admin/sections/BadgesAdminClient.tsx`, following the
  pattern of `components/admin/coupons/CouponsAdminClient.tsx`:
  - The list shows usage.
  - The form has: text, ColorField ×2 (with live contrast), FontField, and
    JalaliDateTimeField ×2.
  - Delete uses a confirm dialog showing the usage.
  - A product picker attaches the badge to products via T085.

  Add `app/(admin)/admin/badges/page.tsx` and a sidebar destination «برچسب‌ها» (Lucide `Tag`)
  in `components/admin/AdminSidebar.tsx`.
- [ ] T091 [US6] Add a badge multi-select (ordered, max 5) to
  `components/admin/products/ProductForm.tsx`, saving through
  `PUT /api/admin/products/[id]/badges`. Check the blast radius on the product create and edit
  pages.

**Checkpoint**: all user stories are functional.

---

## Phase 11: Polish & Cross-Cutting Concerns

- [ ] T092 [P] Add UI Verify captures for every new section state, per the making-ui-changes
  skill, extending `e2e/uiverify-home.spec.ts` or adding `e2e/uiverify-sections.spec.ts`.
  Cover:
  - Banners in single, carousel, grid and stacked styles, with and without text and treatments;
  - a video banner;
  - an image section;
  - a code section;
  - a countdown before zero and after zero (each on-zero mode);
  - section, banner and product badges;
  - custom colours and fonts;
  - the editor at 390 and 1440.
- [ ] T093 Visual-quality pass against constitution IV on every new section type at 360, 390
  and 1440: brand treatments, typography steps, spacing rhythm and motion. Fix anything that
  reads as template-generic before calling the feature done.
- [ ] T094 [P] Accessibility pass on `/admin/sections` and `/admin/badges`:
  - keyboard-only reorder, add, delete and publish;
  - visible focus;
  - 44×44 targets;
  - Persian labels on every control;
  - dialogs trap focus;
  - the carousel and countdown are announced sensibly.
- [ ] T095 [P] Document `SITE_MEDIA_DIR` and the requirement that it persists across deploys
  (like the catalog image uploads) in the host deployment notes read by
  `tools/deploy/preflight.mjs`. Add a preflight warning when the directory is not writable.
- [ ] T096 Performance check against SC-007:
  - Compare homepage LCP and CLS with the pre-feature baseline.
  - Confirm no `@puckeditor/core` chunk is requested on `/` (check the network panel or the
    build output's route chunk list).
  - Confirm the carousel and autoplay load only when a carousel section exists.
- [ ] T097 Run the full [quickstart.md](quickstart.md):
  1. §1 gates: `npm run typecheck`, `npm run test:unit`, `npm test`, Playwright, then
     `npm run build` and restart the dev server.
  2. §2–§9 manually in a real browser after the chunk check.
- [ ] T098 Run `graphify update .`. List the changed files and the proposed commit groupings
  for the owner. Commit only on request, staging explicit paths.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)** → **Foundational (Phase 2)**, which blocks everything. T016 is a hard
  gate.
- **US1 (Phase 3)** depends on Foundational. **Every later story depends on US1**, because the
  editor (T026, T027) and the layout API (T020–T024) are the surface they all extend.
- After US1, the stories are mostly independent:
  - **US7** depends only on US1.
  - **US2** depends on US1.
  - **US3** depends on US1. Its banner-level scheduling and countdown (T058, T057) need US2.
  - **US5** depends on US1.
  - **US4** depends on US1. `Image` reuses `BannerMedia` from US2 (T046).
  - **US8** depends on US1. Its banner and CTA styling needs US2; badge styling is wired
    when US6 lands.
  - **US6** depends on US1. Its banner badges need US2; badge colour checks reuse
    `contrast.ts` from US8 (T073). If US6 is built before US8, do T073 first.
- **Polish** comes after the stories that are in scope.

### Shared-file hotspots (serialize edits)

These files are touched by many stories, so do not run tasks that edit them in parallel:
- `lib/site-layout/puck-config.editor.tsx`: T026, T050, T058, T062, T065, T068, T069, T081,
  T089
- `lib/site-layout/puck-config.server.tsx`: T011, T050, T058, T065, T068
- `lib/site-layout/validate.ts`: T019, T054, T075
- `lib/site-layout/store.ts`: T012, T020, T034
- `components/sections/SectionFrame.tsx`: T010, T058, T061, T076, T089
- `components/admin/sections/SectionsEditor.tsx`: T027, T039, T059, T069
- `app/(main)/page.tsx`: T013, T037, T077

### Within each story

Tests first (they must fail), then lib, then API routes, then renderers and editor fields, then
integration. Close each story at its checkpoint.

## Parallel Examples

```bash
# Phase 2, after T004:
T005 lib/site-layout/schema.ts | T006 visibility.ts | T007 guarded.ts | T008 components/home/Hero.tsx
# then T014 + T015 tests in parallel

# US1:
T017 tests/api/site-layout.test.ts | T018 e2e/section-manager.spec.ts | T025 fa-dictionary.ts
T021 | T022 | T023 | T024 (separate route files, after T020)

# US2:
T040 | T041 tests;  T043 upload route | T044 serve route | T045 treatments | T046 BannerMedia | T048 BannerCarousel | T049 MediaField

# US8:
T070 | T071 | T072 tests;  T073 contrast | T074 fonts | T078 fonts API | T079 ColorField | T080 FontField
```

## Implementation Strategy

### MVP first (solves the triggering problem)

1. Phase 1 → Phase 2, then pass the **zero-diff gate (T016)**.
2. Phase 3 (US1): the owner hides or deletes the Black Friday pieces and reorders sections.
3. **Stop and validate** with quickstart §2–§3, then deploy. The site is unchanged until the
   owner acts.

### Incremental delivery

4. US7: safety net (preview, versions, conflicts). Ship.
5. US2: new campaigns (banners, carousel, video). Ship.
6. US3 + US5: scheduling, expiry and sizing. Ship.
7. US4: add-section catalogue + code sections. Ship **only** with T063 green.
8. US8: custom colours and fonts. Ship.
9. US6: badges. Ship.
10. Polish (T092–T098).

Each increment keeps the zero-diff guarantee for anything the owner has not edited.

## Notes

- [P] means different files and no dependency on an incomplete task. Check the hotspot list
  before parallelising.
- Every new Persian UI string is final copy, never lorem ipsum (UI Craft Rules).
- Commit after each task or logical group, **only when the owner asks**, staging explicit
  paths.
