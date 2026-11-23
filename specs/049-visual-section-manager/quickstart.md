# Quickstart: validating the Visual Section Manager

Runnable checks that prove the feature end to end. Shapes and rules are in
[data-model.md](data-model.md) and [contracts/http-api.md](contracts/http-api.md).

## 0. Prerequisites and safety

- `.env` and `.env.test` point at **different** schemas (CLAUDE.md).
- Apply the schema with `npm run db:push`. It is additive. **Do not** run `db:seed`, `db:fresh`
  or `prisma migrate`.
- An admin account to sign in to `/admin` with.
- Dev server hygiene (CLAUDE.md "stale-build trap"). Before trusting a browser check:
  ```bash
  pgrep -af "next-server|next dev|next start"   # expect exactly one
  CHUNK=$(curl -s localhost:3000/ | grep -oP '/_next/static/chunks/[^"]+\.js' | head -1)
  curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000$CHUNK"   # expect 200
  ```
  `npm run build` rewrites `.next`, so restart the dev server after every build.

## 1. Automated gates

```bash
npm run typecheck
npm run test:unit                       # validator: contrast, href, schedule, singletons, font limit
npm test -- tests/api/site-layout.test.ts tests/api/site-media.test.ts \
            tests/api/site-fonts.test.ts tests/api/badges.test.ts
npx playwright test e2e/section-manager.spec.ts e2e/code-section-isolation.spec.ts
npm run build                           # then restart the dev server (see §0)
```

Expected: all green. The API suites cover every 400, 401/403, 404, 409, 413 and 422 row in the
contract.

## 2. No visible change on first release (FR-004, SC-006)

1. Before applying the feature, capture the homepage at 360, 390 and 1440 px (the existing
   `e2e/uiverify-home.spec.ts` baseline).
2. Apply the feature with **no** `SiteLayout` row and load `/`.
3. Expected: the UI Verify diff is empty at all three widths. `/admin/sections` lists, in
   order: Hero, Black Friday video (legacy), Black Friday banner (legacy), featured
   products, brand film, discounted products, category hub, brand showcase, closing band.

## 3. Remove the stale campaign (US1, SC-001)

1. In `/admin/sections`, hide «بنر بلک‌فرایدی», delete the Black Friday video, and
   press «انتشار».
2. Expected: within 60 s, `/` shows neither of them, with no gap, and the other sections keep
   their order. The deleted video appears under «حذف‌شده‌های اخیر» (recently deleted).
   Restoring it puts it back in the draft at its old position.
3. Press «بازگردانی» on the previous version. Expected: the homepage returns to step 1's state
   (SC-009).

## 4. Banners, carousel and media (US2, US5)

1. Add «چند بنر» with three uploaded images, set it to carousel, and add one mobile-only image
   on the second banner.
2. Expected at 360 px and on desktop:
   - Banners auto-advance, pause on hover and on keyboard focus, and can be swiped and moved
     with the arrows.
   - With `prefers-reduced-motion: reduce` emulated, they do not auto-advance.
   - The second banner shows its mobile image on a phone.
   - Layout shift is ≤ 0.05.
3. Upload a `.gif` and a 9 MB JPG. Expected: Persian errors naming the formats and the 8 MB
   limit; nothing changes.
4. Add a video banner. Expected: it plays on iOS Safari, so range requests work:
   `curl -sI -H "Range: bytes=0-1" localhost:3000/api/site-media/<file>.mp4` returns `206`.

## 5. Code-section isolation (FR-030, FR-031): must pass before shipping

The e2e `code-section-isolation.spec.ts` signs in as an admin, publishes a Code section
containing a probe script, and asserts the following from inside the frame:

| Probe | Expected |
|---|---|
| `document.cookie` | `""` (or a SecurityError) |
| `localStorage.getItem("x")` | throws (opaque origin) |
| `fetch("/api/auth/me", { credentials: "include" })` status | `401`, not the admin's profile |
| `fetch("/api/cart", { method: "POST", credentials: "include" })` | no session; cart unchanged |
| `top.location.href = "https://example.com"` | throws; the shop page does not navigate |
| `parent.document` | throws |
| A script and a `<style>` inside the frame | run and apply inside the frame only |

It also checks the shop page's own `Content-Security-Policy` header: it is unchanged (still
nonce-based).

## 6. Custom colours and fonts (US8)

1. Set a banner's text to `#777777` on bg `#888888`. Expected: save is blocked, the ratio is
   shown in Persian, and «اعمال رنگ پیشنهادی» (apply suggested colour) fixes it in one click.
2. Upload a Latin-only font. Expected: rejected with a "no Persian letters" message. Upload a
   valid Persian WOFF2. Expected: accepted, with a live Persian preview including ۰۱۲۳.
3. Use 4 distinct non-site fonts on visible sections and publish. Expected: 422 naming the
   sections.
4. With one custom font published, throttle the network to "Slow 3G". Expected: text is
   visible in Vazirmatn at once and swaps later, and prices keep Persian digits.
5. Check the header, footer, `/shop` and `/admin` before and after. Expected: pixel-identical
   (FR-056). Switch to dark appearance: the owner's colours are unchanged (FR-067).

## 7. Schedules and countdowns (US3)

1. Give a banner `endsAt = now + 2 min` and a countdown with `onZero = "message"`. Publish.
2. Expected: the countdown reaches zero and shows the message (never negative). Within 60 s of
   `endsAt`, the banner is gone from a fresh load. A page left open also hides it at `endsAt`
   (client `ScheduleGate`). The dashboard shows «پایان‌یافته».

## 8. Badges (US6)

Create «جدید», attach it to a banner and to one product, and publish. Expected: it shows on the
banner, on the product's card in every rail and on `/shop`, and on the product page. Deleting
the badge first shows "1 product, 1 section", then removes it everywhere.

## 9. Concurrency and preview (US7)

1. Open the editor in two tabs, save in tab A, then save in tab B. Expected: tab B gets a
   conflict notice and does not overwrite.
2. Press «پیش‌نمایش کامل». Expected: `/` renders the draft with a «پیش‌نمایش» banner. A private
   window at the same moment shows the published version.
