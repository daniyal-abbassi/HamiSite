# Telegram Mini App startup repair

Verified 2026-12-20 against feature 024, scoped to launch, authorization gating, request credentials and framing. Original feature scope is unchanged. Repair tasks T036–T039 are complete; T040 remains open for real deployment configuration and Telegram acceptance.

## Findings and changes

| Finding | Requirement | Repair |
| --- | --- | --- |
| The provider checked `window.Telegram` once on mount while its SDK loaded asynchronously. A delayed SDK was never initialized. | US1/AC1; T003, T007 | Move the SDK script into `TelegramProvider`, preserve its CSP nonce and initialize with `onReady`. |
| Every management GET/PATCH omitted the header required by `authenticateTmaRequest`. Development's mock fallback concealed this production failure. | FR-002, FR-003, FR-005–FR-011 | Forward `x-telegram-init-data` on all eight management fetch calls; store the mock credential after development login. Server verification is unchanged. |
| Authentication failure could still mount management pages, and a stalled request had no bounded loading state. | FR-003; SDK-unavailable edge case | Keep pages and navigation behind authorization, bound startup/authentication to 15 seconds, and reuse the existing Button for a Persian retry view. |
| Global `X-Frame-Options: DENY` conflicted with `/tma`'s Telegram framing allowance. | FR-001; plan: Telegram container | Apply legacy denial outside the exact `/tma` route tree. Preserve Telegram-only CSP ancestors, storefront denial and the existing owner-code embed exception. |

Next's [Script documentation](https://nextjs.org/docs/app/api-reference/components/script#onready) documents the load/remount callback used here. The integration continues to use the official [Telegram Mini Apps SDK](https://core.telegram.org/bots/webapps#initializing-mini-apps).

## Validation

- Reproduction: the delayed-SDK browser test failed against the original provider because the dashboard never appeared.
- `npx playwright test e2e/tma-startup.spec.ts --workers=1`: **8 passed** on the development server.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3014 npx playwright test e2e/tma-startup.spec.ts --workers=1`: **8 passed** on an isolated production build.
- Browser coverage: delayed SDK; all tab reads; direct order link; order status, product availability, variant stock and variant price writes; non-admin denial; stalled/failed SDK; missing launch data; development mock; rejected authentication; functional reload; exact framing boundaries. All management responses and mutations in these tests are intercepted fixtures, not writes to store data.
- Browser `pageerror` check passed during authenticated tab navigation. Rendering and button clicks exercise the actual client bundles and hydration.
- Six focused Vitest suites: **33 passed** (`telegram-auth`, `telegram-bot`, `tma-dashboard`, `tma-orders`, `tma-products`, `frontend-security-headers`) using `vitest.frontend.config.ts`, without database reset hooks.
- Production HTTP smoke: all five management GET routes return 401 without credentials; the development mock credential is rejected by production auth.
- `npm run build`: **passed**, including Next's type validation, in `/tmp/hami-tma-build.12tpsabw`. Sources were copied and installed dependencies reused; the running checkout's `.next` was not rebuilt.
- `npm run typecheck`: **blocked by five existing errors** in the owner's untracked `tests/unit/mcp/fragments.test.ts`, lines 21–24 and 30 (`unknown` access). No errors name the repair files. A temporary config extending the project config and excluding only that file passes with `tsc --project /tmp/hami-tma-typecheck.json`; the repository config was not changed.
- `git diff --check`: passed. `graphify update .`: completed; the optional SQL extractor is unavailable.

Subsequent feature 051 implementation fixed the shared MCP result typing; the full project typecheck now passes. The earlier failed run above is retained as historical evidence.

## Visual evidence

The dashboard uses synthetic, intercepted empty-store fixtures. These captures do not claim actual revenue, stock or orders. Existing styling is retained; the retry state reuses the site's Button and typography/spacing utilities.

- [360px dashboard](dashboard-360.png)
- [390px dashboard](dashboard-390.png)
- [1280px dashboard](dashboard-1280.png)
- [360px startup failure](startup-error-360.png)

Dashboard widths 360, 390 and 1280 passed the horizontal-overflow assertion. Mobile and desktop dashboard captures and the mobile retry capture were visually inspected.

## Remaining acceptance and environment limits

| Finding | Severity | Source | Remaining work |
| --- | --- | --- | --- |
| Neither `TELEGRAM_BOT_TOKEN` nor `TELEGRAM_ADMIN_IDS` is configured in local `.env`/`.env.local` or the running dev process. | Critical for real Telegram login | US1/AC1; spec: Assumptions | T040: identify the actual bot/deployment, configure the token privately and allowed admin IDs, restart that runtime, and launch from Telegram as an authorized admin. |

No live Telegram account launch, real store mutation, production deployment, database test suite, schema push, reseed, commit or push was performed. Telegram iOS/Android native controls and live network latency remain unverified. These checks do not certify every historical feature requirement.

`bd prime` could not run because Beads is not installed/on PATH; no replacement tracker or memory file was created. SpecKit artifacts record the requested repair. The referenced `making-ui-changes` skill was also absent from project/global skill directories; existing component reuse, caller/blast-radius review and browser captures were performed directly.
