# 049 — implementation progress log

Updated after every finished step, so a crashed session can resume from here.
Newest entry last. `tasks.md` checkboxes are the plan; this file is what actually happened.

## How to resume

1. Read the last entry below, then `git status --short`. Nothing in this feature is committed.
2. Throwaway test stack (no Postgres/Docker on this machine):
   - in-memory DB: `npm i @electric-sql/pglite @electric-sql/pglite-socket` in a scratch dir, then
     `node node_modules/@electric-sql/pglite-socket/dist/scripts/server.js -p 54329 -m 10`
     (`-m 10` is required, the default single connection makes the dev server drop queries)
   - `DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54329/hami_test?connection_limit=1&sslmode=disable&pgbouncer=true"`
     then `npx prisma db push --skip-generate`, seed an ADMIN user, `npx next dev -p 3000`
   - API tests (`tests/api/*`) call `resetDb`, which deletes the admin user: re-seed after them.
3. e2e: `E2E_THROWAWAY_DB=1 E2E_ADMIN_IDENTIFIER=… E2E_ADMIN_PASSWORD=… npx playwright test e2e/<spec> --workers 1`.
   Never point these at a real database: they publish the homepage.
4. Stop the dev server and DB when done (kill by the pid owning the port; `pkill -f` patterns
   match the shell running them).

## Log

### 2026-11-24 — session 1 (pre-crash, reconstructed from transcript)
- Spec, plan, tasks written; most implementation done (routes, store, editor, sections, badges,
  fonts, media). Unit + 43 API tests passing. PC powered off during the editor browser check.

### 2026-11-24 — session 2
- Verified no file lost or truncated; typecheck clean; editor renders at 1440/390.
- T063 done: `e2e/code-section-isolation.spec.ts` (security gate) passes.
- T018 steps 1–4 done: `e2e/section-manager.spec.ts` passes, repeatable.
- Fixed: move up/down lost the selection (second press moved the neighbour).
- Fixed: editor crashed after first publish (Set passed through Puck metadata).
- Both e2e specs gated on `E2E_THROWAWAY_DB=1`; security spec refuses to publish unfinished drafts.
- A11y findings for T094: Puck sidebar tabs are divs (not keyboard reachable); nameless buttons
  in the store-sections drawer (DrawerGate); array-item summaries unnamed; canvas iframe untitled.

### 2026-11-24 — session 3 (in progress)
- [x] App logging: `lib/logger.ts` (JSON lines → PM2/journal). Unhandled API errors log
      `api.unhandled` with an `errorId` that the 500 response also returns (`error.details.errorId`).
      `withAuth` logs `admin.action` for every non-GET admin request (userId, method, path, status, ms).
      Section-manager fallbacks log `site_layout.*` / `homepage.section_skipped`.
      Tests: `tests/unit/http.test.ts`, `tests/api/site-layout.test.ts`. Full backend 983/983, unit 672/672.
- [ ] T018 step 5 (RTL drag in outline)
- [x] T032 US7 e2e passes. Fixed: `/api/admin/preview` redirected to `new URL("/", request.url)`,
      an internal host (localhost vs 127.0.0.1, or the app's address behind a proxy), so the
      preview tab lost its cookies and showed the public page. Now a relative `Location: /`.
      (middleware.ts builds redirects the same way; pre-existing, not changed.)
- [x] LOG_FILE env: logger also appends to a file (set in .env for local dev).
- [x] T041 US2 e2e passes. Fixed: carousel kept auto-advancing while keyboard focus or the
      pointer was on its dots/arrows (Embla only watched the viewport); now paused region-wide.
- [x] Committed (2026-11-24): e2d6e11 logging, 96184fb feature 049 — on branch
      `feat/049-visual-section-manager` (moved off `bf-hero-video-preview`, which is back at cfa004f).
      Left uncommitted on purpose: owner's `.env.example` SMS key line and specs/048 tasks.md tick.
- [x] T053 US3 e2e passes (page.clock: countdown, message at zero, ScheduleGate hides at endsAt, «پایان‌یافته»).
- [x] T060 US5 e2e passes (mobile-only compact banner: 192/288/416 px presets at 390, no desktop gap).
- [x] T018 step 5: RTL drag in the outline (e2e).
- [x] T094 (partial): Puck sidebar tabs keyboard-operable (role=button, Enter/Space), canvas
      iframe titled, no nameless drawer buttons (catalogue filtered in config, DrawerGate removed),
      outline labels readable (were ~1:1 light-on-white). Fixed: duplicating an announcement/banner
      copied its id and blocked saving — normalizeLayout now re-ids repeats.
      OPEN: Puck's own controls are 24–40 px (<44). A min-size override broke outline drag-and-drop,
      so it was reverted; needs a Puck-level fix or custom outline.
- [x] T095: preflight "Site Media Directory" check + SITE_MEDIA_DIR and log-retrace notes in CLAUDE.md.
- [x] T096 (partial): no Puck code on `/`; Embla/autoplay now load only when a carousel is
      rendered (LazyBannerCarousel; next/dynamic must sit in a client component to split).
      Dev CLS ≈ 0.005. OPEN: LCP vs pre-feature baseline on a production build.
- [ ] T092 UI Verify captures, T093 visual pass, T097 quickstart incl. `npm run build`, T098.
