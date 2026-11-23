import { expect, test, type Browser, type Page } from "@playwright/test";
import { DEFAULT_HOME_LAYOUT } from "../lib/site-layout/defaults";

/**
 * Section manager, US1 (spec 049 T018): hide, delete, reorder by keyboard, edit the
 * announcement, publish, restore. Mutates the published homepage, so run it only against a
 * throwaway database. Needs E2E_ADMIN_IDENTIFIER / E2E_ADMIN_PASSWORD.
 */
const identifier = process.env.E2E_ADMIN_IDENTIFIER;
const password = process.env.E2E_ADMIN_PASSWORD;
// Both specs publish the homepage: they run only when the caller says the database is disposable.
test.skip(
  !identifier || !password || process.env.E2E_THROWAWAY_DB !== "1",
  "set E2E_THROWAWAY_DB=1, E2E_ADMIN_IDENTIFIER and E2E_ADMIN_PASSWORD",
);
test.describe.configure({ mode: "serial" });

/** Publishes today's homepage, so every run starts and ends in the same state. */
async function resetHome(page: Page, origin: string) {
  const api = page.context().request;
  const { data: state } = await (
    await api.get("/api/admin/layouts/home")
  ).json();
  const saved = await api.put("/api/admin/layouts/home/draft", {
    headers: { origin },
    data: { expectedRev: state.draftRev, data: DEFAULT_HOME_LAYOUT },
  });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const { data: draft } = await saved.json();
  expect(
    (
      await api.post("/api/admin/layouts/home/publish", {
        headers: { origin },
        data: { expectedRev: draft.draftRev },
      })
    ).ok(),
  ).toBeTruthy();
}

async function openEditor(page: Page, origin: string) {
  expect(
    (
      await page
        .context()
        .request.post("/api/auth/login", {
          headers: { origin },
          data: { identifier, password },
        })
    ).status(),
  ).toBe(200);
  await resetHome(page, origin);
  const loaded = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/admin/layouts/home") &&
      r.request().method() === "GET",
  );
  await page.goto("/admin/sections");
  await loaded;
  await expect(page.getByRole("button", { name: "انتشار" })).toBeVisible({
    timeout: 120_000,
  });
}

// Puck's sidebar tabs are plain divs (no role), so the outline tab is found by its text.
const outline = (page: Page) =>
  page.locator("main").getByText("ترتیب", { exact: true });
const outlineItem = (page: Page, label: string) =>
  page
    .locator("main")
    .getByRole("listitem")
    .getByRole("button", { name: label, exact: true })
    .first();
const canvas = (page: Page) => page.frameLocator("main iframe"); // the action bar renders inside Puck's canvas frame
/** A control on the action bar of the section labelled `label` (Puck can show a hover bar too). */
const action = (page: Page, label: string, name: string) =>
  canvas(page)
    .locator('[class*="_ActionBar_"]', { hasText: label })
    .getByRole("button", { name, exact: true })
    .filter({ visible: true })
    .first();

const TELEGRAM = "کانال تلگرام — دریافت لیست روزانهٔ قیمت و موجودی";

/** Selects the hero and replaces the first announcement's text (`current` is what it shows now). */
async function editTicker(page: Page, current: string, next: string) {
  await outline(page).click();
  await outlineItem(page, "بخش اصلی (هیرو)").click();
  // array item summary has no accessible name, so it is found by its text
  await page.locator("main").getByText(current, { exact: true }).filter({ visible: true }).first().click();
  await page.getByRole("textbox", { name: /متن/ }).first().fill(next);
}

async function saveDraft(page: Page) {
  await page.getByRole("button", { name: "ذخیرهٔ پیش‌نویس" }).click();
  await expect(page.getByText("پیش‌نویس ذخیره شد")).toBeVisible();
}

/** What a signed-out shopper sees in the announcement bar. */
async function shopperSees(browser: Browser, text: string) {
  const ctx = await browser.newContext();
  const shop = await ctx.newPage();
  await shop.goto("/");
  const seen = await shop.getByText(text, { exact: true }).count();
  await ctx.close();
  return seen > 0;
}

/** Publishes `content` (today's homepage sections plus whatever the test adds) through the API. */
async function publishContent(page: Page, origin: string, content: unknown[]) {
  const api = page.context().request;
  const { data: state } = await (await api.get("/api/admin/layouts/home")).json();
  const saved = await api.put("/api/admin/layouts/home/draft", {
    headers: { origin },
    data: { expectedRev: state.draftRev, data: { ...DEFAULT_HOME_LAYOUT, content } },
  });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const { data: draft } = await saved.json();
  const pub = await api.post("/api/admin/layouts/home/publish", { headers: { origin }, data: { expectedRev: draft.draftRev } });
  expect(pub.ok(), await pub.text()).toBeTruthy();
}

/** Uploads a solid-colour PNG drawn in the browser; returns the media object a banner stores. */
async function uploadImage(page: Page, origin: string, color: string, width: number, height: number) {
  const base64 = await page.evaluate(
    ([c, w, h]) => {
      const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
      const g = canvas.getContext("2d")!;
      g.fillStyle = c as string;
      g.fillRect(0, 0, w as number, h as number);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    [color, width, height] as const,
  );
  const res = await page.context().request.post("/api/admin/site-media", {
    headers: { origin },
    multipart: {
      file: { name: `${color.slice(1)}.png`, mimeType: "image/png", buffer: Buffer.from(base64, "base64") },
      purpose: "image",
      width: String(width),
      height: String(height),
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const { data } = await res.json();
  return { kind: "image" as const, url: data.url as string, width, height };
}

const sectionDefaults = {
  hidden: false, devices: "all", width: "full", height: "natural", spaceTop: "none", spaceBottom: "none",
  startsAt: null, endsAt: null, badgeIds: [], style: null,
};
const banner = (id: string, media: unknown, extra: Record<string, unknown> = {}) => ({
  id, media, mobileMedia: null, alt: `بنر ${id}`, headline: "", body: "", ctaLabel: "", href: null,
  textPosition: "none", treatment: "brand-ink", overlay: null, style: null, countdown: null,
  startsAt: null, endsAt: null, badgeIds: [], ...extra,
});
const withSection = (section: unknown) => [DEFAULT_HOME_LAYOUT.content[0], section, ...DEFAULT_HOME_LAYOUT.content.slice(1)];

test("US1: hide, delete and reorder sections, edit the ticker, publish, restore", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const origin = new URL(baseURL!).origin;
  page.on("dialog", (d) => void d.accept());
  await openEditor(page, origin);
  try {
    await outline(page).click();

    // 1a. hide the Black Friday banner
    await outlineItem(page, "بنر بلک‌فرایدی").click();
    // Puck's radio inputs sit under their label, so the label takes the click.
    const hide = page.getByRole("radio", { name: "پنهان" });
    await page.locator("label", { has: hide }).click();
    await expect(hide).toBeChecked();

    // 1b. delete the Black Friday video (confirm dialog accepted above)
    await outlineItem(page, "ویدیوی بلک‌فرایدی").click();
    await action(page, "ویدیوی بلک‌فرایدی", "حذف").click();

    // 1c. discounted products above featured, by keyboard: up past brand film, then featured
    await outlineItem(page, "محصولات تخفیف‌دار").click();
    for (let i = 0; i < 2; i++) {
      const up = action(page, "محصولات تخفیف‌دار", "انتقال به بالا");
      await up.focus();
      await up.press("Enter");
    }

    // 2. ticker text
    const ticker = `اطلاعیهٔ آزمایشی ${Date.now()}`;
    await outlineItem(page, "بخش اصلی (هیرو)").click();
    await page
      .locator("main")
      .getByText("کانال تلگرام — دریافت لیست روزانهٔ قیمت و موجودی", {
        exact: true,
      })
      .filter({ visible: true })
      .first()
      .click(); // array item summary has no accessible name
    const text = page.getByRole("textbox", { name: /متن/ }).first();
    await text.fill(ticker);

    // 3. publish, then check the shop
    await page.getByRole("button", { name: "ذخیرهٔ پیش‌نویس" }).click();
    await expect(page.getByText("پیش‌نویس ذخیره شد")).toBeVisible();
    const published = page.waitForResponse(
      (r) => r.url().endsWith("/publish") && r.ok(),
    );
    await page.getByRole("button", { name: "انتشار" }).last().click();
    await published;

    const shop = await page.context().newPage();
    await shop.goto("/");
    await expect(shop.getByText(ticker).first()).toBeAttached();
    await expect(shop.locator("#black-friday-title")).toHaveCount(0); // hidden banner
    await expect(
      shop.getByRole("region", { name: "بلک‌فرایدی حامی همراه" }),
    ).toHaveCount(0); // deleted video
    await shop.close();
    // Built-in sections render unwrapped (zero-diff), and empty product rails render nothing, so the order is read from the published layout.
    const { data: state } = await (
      await page.context().request.get("/api/admin/layouts/home")
    ).json();
    const order: string[] = state.publishedIds;
    expect(order).not.toContain("bf-video");
    expect(order.indexOf("discounted")).toBeLessThan(order.indexOf("featured"));

    // 4. restore the video from «حذف‌شده‌های اخیر»; it returns at its old index (1)
    const deleted = page.getByRole("region", { name: /حذف‌شده‌های اخیر/ });
    await deleted
      .getByRole("listitem")
      .filter({ hasText: "ویدیوی بلک‌فرایدی" })
      .first()
      .getByRole("button", { name: "بازگردانی" })
      .click(); // newest first
    await expect
      .poll(
        async () => {
          const state = await (
            await page.context().request.get("/api/admin/layouts/home")
          ).json();
          return state.data.draft.content
            .map((s: { props: { id: string } }) => s.props.id)
            .indexOf("bf-video");
        },
        { timeout: 30_000 },
      )
      .toBe(1);
  } finally {
    await resetHome(page, origin);
  }
});

test("US7: drafts stay private, preview shows them, versions restore, concurrent saves conflict", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const origin = new URL(baseURL!).origin;
  page.on("dialog", (d) => void d.accept());
  await openEditor(page, origin);
  try {
    const draftText = `پیش‌نویس ${Date.now()}`;
    await editTicker(page, TELEGRAM, draftText);
    await saveDraft(page);

    // a saved draft is invisible to shoppers
    expect(await shopperSees(browser, TELEGRAM)).toBe(true);
    expect(await shopperSees(browser, draftText)).toBe(false);

    // «پیش‌نمایش کامل» shows the draft under the preview bar
    const [preview] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "پیش‌نمایش کامل" }).click()]);
    await expect(preview.getByText(draftText, { exact: true }).first()).toBeAttached();
    await expect(preview.getByRole("status").filter({ hasText: "پیش‌نمایش — منتشر نشده" })).toBeVisible();
    await preview.close();

    // publish → shoppers see it; restore the previous version → shoppers see the old text again
    const published = page.waitForResponse((r) => r.url().endsWith("/publish") && r.ok());
    await page.getByRole("button", { name: "انتشار" }).last().click();
    await published;
    expect(await shopperSees(browser, draftText)).toBe(true);
    const versions = page.getByRole("region", { name: "نسخه‌های منتشرشده" });
    await versions.getByRole("listitem").nth(1).getByRole("button", { name: "بازگردانی" }).click();
    await expect.poll(() => shopperSees(browser, TELEGRAM), { timeout: 30_000 }).toBe(true);
    expect(await shopperSees(browser, draftText)).toBe(false);

    // two admin tabs on the same draft: the later save is refused, nothing is overwritten
    await page.reload();
    await expect(page.getByRole("button", { name: "انتشار" })).toBeVisible({ timeout: 120_000 });
    const tabB = await page.context().newPage();
    tabB.on("dialog", (d) => void d.accept());
    await tabB.goto("/admin/sections");
    await expect(tabB.getByRole("button", { name: "انتشار" })).toBeVisible({ timeout: 120_000 });
    const fromA = `از برگهٔ الف ${Date.now()}`;
    await editTicker(page, TELEGRAM, fromA);
    await saveDraft(page);
    await editTicker(tabB, TELEGRAM, "از برگهٔ ب");
    await tabB.getByRole("button", { name: "ذخیرهٔ پیش‌نویس" }).click();
    await expect(tabB.getByRole("alert").filter({ hasText: "مدیر دیگری" })).toBeVisible();
    const { data } = await (await page.context().request.get("/api/admin/layouts/home")).json();
    expect(data.draft.content[0].props.announcements[0].text).toBe(fromA);
    await tabB.close();
  } finally {
    await resetHome(page, origin);
  }
});

test("US2: banner carousel autoplay, pause, controls, reduced motion, mobile art, swipeable grid, no layout shift", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const origin = new URL(baseURL!).origin;
  await page.goto("/"); // a document to draw the test images in
  expect((await page.context().request.post("/api/auth/login", { headers: { origin }, data: { identifier, password } })).status()).toBe(200);
  try {
    const [red, green, blue] = [
      await uploadImage(page, origin, "#b3242d", 1920, 640),
      await uploadImage(page, origin, "#2d7a3a", 1920, 640),
      await uploadImage(page, origin, "#24407a", 1920, 640),
    ];
    const mobile = await uploadImage(page, origin, "#7a2470", 1080, 1350);
    const carousel = {
      type: "Banners",
      props: {
        ...sectionDefaults, id: "e2e-carousel", label: "اسلایدر آزمایشی", display: "carousel", autoplay: true, intervalSec: 3,
        items: [banner("b1", red, { mobileMedia: mobile }), banner("b2", green), banner("b3", blue)],
      },
    };
    await publishContent(page, origin, withSection(carousel));

    const shopper = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const shop = await shopper.newPage();
    await shop.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
          if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await shop.goto("/");
    const region = shop.getByRole("region", { name: "اسلایدر آزمایشی" });
    const dot = (n: number) => region.getByRole("button", { name: `بنر ${n.toLocaleString("fa-IR")} از ۳` });
    const current = async () => {
      for (const n of [1, 2, 3]) if ((await dot(n).getAttribute("aria-current")) === "true") return n;
      return 0;
    };
    await expect(dot(1)).toHaveAttribute("aria-current", "true");

    // auto-advance every 3 s
    await expect(dot(2)).toHaveAttribute("aria-current", "true", { timeout: 6_000 });

    // pause while hovered, and while a control has keyboard focus
    await region.hover();
    const hovered = await current();
    await shop.waitForTimeout(4_500);
    expect(await current()).toBe(hovered);
    await shop.mouse.move(5, 5);
    await dot(1).focus();
    const focused = await current();
    await shop.waitForTimeout(4_500);
    expect(await current()).toBe(focused);

    // arrows and dots
    await dot(3).click();
    await expect(dot(3)).toHaveAttribute("aria-current", "true");
    await region.getByRole("button", { name: "بنر بعدی" }).click();
    await expect(dot(1)).toHaveAttribute("aria-current", "true"); // loops
    await region.getByRole("button", { name: "بنر قبلی" }).click();
    await expect(dot(3)).toHaveAttribute("aria-current", "true");

    expect(await shop.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThanOrEqual(0.05);
    await shopper.close();

    // reduced motion: autoplay is never started
    const calm = await browser.newContext({ reducedMotion: "reduce" });
    const still = await calm.newPage();
    await still.goto("/");
    const calmRegion = still.getByRole("region", { name: "اسلایدر آزمایشی" });
    await expect(calmRegion.getByRole("button", { name: "بنر ۱ از ۳" })).toHaveAttribute("aria-current", "true");
    await still.waitForTimeout(4_500);
    await expect(calmRegion.getByRole("button", { name: "بنر ۱ از ۳" })).toHaveAttribute("aria-current", "true");
    await calm.close();

    // a 360 px phone gets the mobile art for the first slide
    const phone = await browser.newContext({ viewport: { width: 360, height: 780 } });
    const small = await phone.newPage();
    await small.goto("/");
    const firstImg = small.getByRole("region", { name: "اسلایدر آزمایشی" }).getByRole("img", { name: "بنر b1" });
    await expect.poll(() => firstImg.evaluate((i: HTMLImageElement) => i.currentSrc)).toContain(mobile.url);

    // grid display swipes sideways on a phone, with no page overflow
    await publishContent(page, origin, withSection({ ...carousel, props: { ...carousel.props, display: "grid" } }));
    await small.goto("/");
    const grid = small.getByRole("list", { name: "اسلایدر آزمایشی" });
    await expect(grid).toBeVisible();
    expect(await grid.evaluate((g) => [getComputedStyle(g).overflowX, g.scrollWidth > g.clientWidth])).toEqual(["auto", true]);
    expect(await small.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    await phone.close();
  } finally {
    await resetHome(page, origin);
  }
});
