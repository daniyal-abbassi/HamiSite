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

/**
 * Opens an array item (found by its text: the summary has no accessible name of its own).
 * Clicks the text end of the row: its centre holds the duplicate/delete buttons.
 */
async function openSummary(page: Page, text: string) {
  const summary = page.locator("main").getByText(text, { exact: true }).filter({ visible: true }).first();
  const box = await summary.boundingBox();
  await summary.click({ position: { x: box!.width - 12, y: box!.height / 2 } }); // RTL: text starts on the right
}

/** Selects the hero and replaces the first announcement's text (`current` is what it shows now). */
async function editTicker(page: Page, current: string, next: string) {
  await outline(page).click();
  await outlineItem(page, "بخش اصلی (هیرو)").click();
  await openSummary(page, current);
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
    await openSummary(page, "کانال تلگرام — دریافت لیست روزانهٔ قیمت و موجودی");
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

test("US3: countdown never goes negative, shows its message at zero, and the section hides at endsAt", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const origin = new URL(baseURL!).origin;
  await page.goto("/");
  expect((await page.context().request.post("/api/auth/login", { headers: { origin }, data: { identifier, password } })).status()).toBe(200);
  try {
    const image = await uploadImage(page, origin, "#3a2a5c", 1920, 640);
    const now = Date.now();
    const at = (ms: number) => new Date(now + ms).toISOString();
    const timed = {
      type: "Banners",
      props: {
        ...sectionDefaults, id: "e2e-timed", label: "بنر زمان‌دار", display: "single", autoplay: false, intervalSec: 6,
        endsAt: at(120_000),
        items: [banner("t1", image, {
          textPosition: "center", headline: "حراج آزمایشی",
          countdown: { target: at(60_000), onZero: "message", message: "حراج تمام شد" },
        })],
      },
    };
    await publishContent(page, origin, withSection(timed));

    const ctx = await browser.newContext();
    const shop = await ctx.newPage();
    await shop.clock.install({ time: now });
    await shop.goto("/");
    const timer = shop.getByRole("timer");
    await expect(timer).toBeVisible();
    for (let elapsed = 0; elapsed < 59_000; elapsed += 10_000) {
      expect(await timer.innerText()).not.toContain("-");
      await shop.clock.runFor(10_000);
    }
    await shop.clock.runFor(3_000); // past the countdown target
    await expect(shop.getByText("حراج تمام شد")).toBeVisible();
    await expect(timer).toHaveCount(0);
    await expect(shop.getByText("حراج آزمایشی")).toBeVisible();
    await shop.clock.runFor(60_000); // past the section's endsAt, page never reloaded
    await expect(shop.getByText("حراج آزمایشی")).toHaveCount(0);
    await ctx.close();

    // the dashboard marks the section as ended once its end time has passed
    await page.clock.install({ time: now + 180_000 });
    await page.goto("/admin/sections");
    await expect(page.getByRole("button", { name: "انتشار" })).toBeVisible({ timeout: 120_000 });
    await expect(canvas(page).getByRole("button", { name: /بنر زمان‌دار پایان‌یافته/ })).toBeVisible();
  } finally {
    await resetHome(page, origin);
  }
});

test("US5: a mobile-only compact banner shows on phones at its preset height and leaves no gap on desktop", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const origin = new URL(baseURL!).origin;
  await page.goto("/");
  expect((await page.context().request.post("/api/auth/login", { headers: { origin }, data: { identifier, password } })).status()).toBe(200);
  /** Gap in px between the hero and the Black Friday video, which the test banner sits between. */
  const heroToNext = async (p: Page) =>
    p.evaluate(() => {
      const hero = document.getElementById("top")!.getBoundingClientRect();
      const next = document.querySelector('[aria-label="بلک‌فرایدی حامی همراه"]')!.getBoundingClientRect();
      return Math.round(next.top - hero.bottom);
    });
  try {
    await resetHome(page, origin);
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const wide = await desktop.newPage();
    await wide.goto("/");
    const baselineGap = await heroToNext(wide);

    const image = await uploadImage(page, origin, "#1f5a5a", 1920, 640);
    const sized = (height: string) => ({
      type: "Banners",
      props: {
        ...sectionDefaults, id: "e2e-mobile", label: "بنر موبایل", devices: "mobile", width: "contained", height,
        display: "single", autoplay: false, intervalSec: 6, items: [banner("m1", image)],
      },
    });
    await publishContent(page, origin, withSection(sized("compact")));

    // desktop: the banner is not rendered visibly and the neighbours keep their original spacing
    await wide.goto("/");
    await expect(wide.getByRole("img", { name: "بنر m1" })).toBeHidden();
    expect(await heroToNext(wide)).toBe(baselineGap);
    await desktop.close();

    // phone: visible, compact preset = clamp(12rem, 28vw, 18rem) = 192 px at 390 px, never distorted
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const small = await phone.newPage();
    const expected = { compact: 192, standard: 288, tall: 416 }; // 12rem, 18rem, 26rem floors at 390 px
    for (const [preset, px] of Object.entries(expected)) {
      if (preset !== "compact") await publishContent(page, origin, withSection(sized(preset)));
      await small.goto("/");
      const img = small.getByRole("img", { name: "بنر m1" });
      await expect(img).toBeVisible();
      const box = await img.evaluate((i) => {
        const frame = i.closest(".bn")!.getBoundingClientRect();
        return { h: Math.round(frame.height), fit: getComputedStyle(i).objectFit };
      });
      expect(box.fit, `${preset} keeps the image's proportions`).toBe("cover");
      expect(box.h, `${preset} height`).toBe(px);
    }
    await phone.close();
  } finally {
    await resetHome(page, origin);
  }
});

test("US1: sections can be reordered by dragging in the RTL outline", async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  const origin = new URL(baseURL!).origin;
  await openEditor(page, origin);
  try {
    await outline(page).click();
    const from = await outlineItem(page, "برندها").boundingBox();
    const to = await outlineItem(page, "دسته‌بندی‌ها").boundingBox();
    // dnd-kit needs a real pointer gesture: press, move past its activation distance, then settle above the target
    await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
    await page.mouse.down();
    await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2 - 10, { steps: 5 });
    await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 4, { steps: 30 });
    await page.waitForTimeout(300);
    await page.mouse.up();
    await expect(page.getByRole("button", { name: "ذخیرهٔ پیش‌نویس" }), "the drop did not change the order").toBeEnabled({ timeout: 10_000 });
    await saveDraft(page);
    const { data } = await (await page.context().request.get("/api/admin/layouts/home")).json();
    const ids: string[] = data.draft.content.map((s: { props: { id: string } }) => s.props.id);
    expect(ids.indexOf("brands")).toBe(ids.indexOf("categories") - 1);
  } finally {
    await resetHome(page, origin);
  }
});

test("T094: the editor's tabs work from the keyboard, the canvas frame is titled, no control is nameless", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const origin = new URL(baseURL!).origin;
  await openEditor(page, origin);
  await expect(page.locator("main iframe")).toHaveAttribute("title", "پیش‌نمایش صفحه در ویرایشگر");

  const orderTab = page.locator("main").getByRole("button", { name: "ترتیب", exact: true });
  await orderTab.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "ترتیب بخش‌ها" })).toBeVisible();

  // every shop section is already on the page, so its catalogue category is gone instead of empty
  const addTab = page.locator("main").getByRole("button", { name: "افزودن بخش", exact: true });
  await addTab.focus();
  await page.keyboard.press(" ");
  await expect(page.getByRole("button", { name: "تصویر", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "بخش‌های فروشگاه" })).toHaveCount(0);
  const nameless = await page.locator("main button:visible").evaluateAll((buttons) =>
    buttons.filter((b) => !(b.getAttribute("aria-label") || b.getAttribute("title") || b.textContent?.trim())).length,
  );
  expect(nameless).toBe(0);

  // Readable outline labels on Puck's light panel. (44 px targets for Puck's own controls are an
  // open gap: raising them broke drag-and-drop, see sections-editor.css.)
  await orderTab.click();
  const row = page.locator("main").getByRole("listitem").getByRole("button", { name: "برندها", exact: true }).first();
  expect(await row.evaluate((e) => getComputedStyle(e).color)).toBe("rgb(24, 24, 24)");
});
