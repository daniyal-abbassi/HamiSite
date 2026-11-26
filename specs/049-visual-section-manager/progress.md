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

### 2026-11-25 — session 3, continued
- [x] T092: `e2e/uiverify-sections.spec.ts` — named UI Verify snapshots of every section state at
      1440/390/360 plus the editor at 1440/390. Archives land in `uiverify-archive/`
      (`UIVERIFY_ARCHIVE_DIR`); upload with `uiverify upload --static-dir …` is left to the owner.
      Product-card badges are not captured (the throwaway DB has no products).
      Shared e2e setup moved to `e2e/helpers/site-layout.ts`.
- [x] T093 visual pass (screenshots via `SECTIONS_SHOTS_DIR`). Fixed: banner overlays were a flat
      80–90% tint that washed out the photo — on ≥1024px start/end text now gets a scrim, solid
      across the 40rem text block (contrast check still valid) and fading beyond. Countdown used
      DM Mono, which has no Persian glyphs, so "روز و" and the digits read letter-spaced — now the
      site font with tabular digits. Code frames never shrank below the 240px placeholder (the
      reporter measured <html>, whose scrollHeight is never below the frame) — now measures <body>
      with `display: flow-root`.
- [x] T094 44px gap closed: the full min-size rule is back. The "broken drag" was the scripted
      gesture hitting dnd-kit auto-scroll in a 720px-tall test viewport; the drag test now uses
      1100px and passes with the rule on.
- [x] T097 §1 gates: typecheck clean, unit 674/674, backend 985/985.
- [x] T097 Playwright full suite (throwaway DB, `--workers 1`): 31 passed, 14 failed. Every
      failure is in the pre-existing catalogue specs (storefront-query-contracts, uiverify-home,
      -product, -shop): no product cards, «Galaxy A56» absent, product page 404. `db:seed` imports
      0 products here (legacy import data is not on this machine), so these need the owner's real
      catalogue. All spec 049 suites pass.
- [x] `npm run build` passes. `/` first-load JS 185 kB (e2d6e11) → 189 kB.
- [x] T096 on production builds, feature vs e2d6e11 built in a worktree, same throwaway DB:
      LCP 1440: 404–720 vs 376–788 ms; 390: 424–540 vs 464–508 ms — no change.
      CLS median 0.004 (1440) / 0.0017 (390) in both. No Puck chunk (checked by chunk contents)
      and no Embla code requested on `/`.
      OPEN observation: at 390 px the feature build hit CLS ≈ 0.19 in 2/40 runs (baseline 0/40).
      Cause: the browser painted mid-stream with only the hero photo parsed, then the title and
      actions arrived and the hero grew 596 → 672 px. Delayed fonts and HTML diff ruled out; no
      blocking tag in the hero. Not conclusive as a regression at this sample size. A mobile
      min-height on `.homepage-hero` would remove it either way — owner's call, re-check on the host.
- [ ] T097 §2–§9 manual browser pass (owner).
- [ ] MERGE BLOCKER: run the 14 catalogue specs against the real catalogue (read-only, no
      E2E_THROWAWAY_DB). The homepage is now rendered by the section manager, so
      uiverify-home is the main regression check for 049 and has not run with products.
      Default layout order verified equal to the pre-feature page.tsx order.
- [x] T098 `graphify update .` done; file list and commit groupings handed to the owner.
