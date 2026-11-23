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
- [ ] T053 US3, T060 US5 e2e blocks
- [ ] T092–T098 polish (UI Verify captures, visual + a11y passes, SITE_MEDIA_DIR docs, perf, quickstart, graphify)
