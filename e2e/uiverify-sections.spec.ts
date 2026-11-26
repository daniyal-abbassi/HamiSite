import { expect, test } from "@uiverify/playwright";
import type { Page } from "@playwright/test";
import { banner, disposable, login, publishContent, resetHome, sectionDefaults, SKIP_REASON, withSection } from "./helpers/site-layout";

/**
 * UI Verify captures for every new homepage section state (spec 049 T092). One showcase
 * layout is published, then captured at 1440, 390 and 360. Element screenshots go to
 * SECTIONS_SHOTS_DIR when set, for the visual-quality pass (T093).
 * Publishes the homepage: throwaway database only.
 */
test.skip(!disposable, SKIP_REASON);
test.describe.configure({ mode: "serial" });

const SHOTS = process.env.SECTIONS_SHOTS_DIR;
const hero = { kind: "image", url: "/images/hero/home-desktop.webp", width: 1779, height: 884 };
const heroMobile = { kind: "image", url: "/images/hero/home-mobile-960.webp", width: 941, height: 1672 };
const product = (name: string) => ({ kind: "image", url: `/images/banners/${name}.png`, width: 500, height: 500 });
const video = { kind: "video", url: "/videos/banner.mp4", width: 1920, height: 1080, poster: "/videos/banner-poster.webp" };
const DAY = 86_400_000;

function showcase(badgeId: number) {
  const soon = new Date(Date.now() + DAY + 3_723_000).toISOString(); // 1 day 01:02:03 away
  const past = new Date(Date.now() - 60_000).toISOString();
  const section = (id: string, label: string, props: Record<string, unknown>) => ({
    type: props.type ?? "Banners",
    props: { ...sectionDefaults, id, label, width: "contained", spaceTop: "md", spaceBottom: "md", display: "single", autoplay: false, intervalSec: 6, ...props, type: undefined },
  });
  return [
    section("sc-single", "بنر تکی با متن", {
      height: "standard",
      badgeIds: [badgeId],
      items: [banner("s1", hero, { mobileMedia: heroMobile, textPosition: "start", treatment: "brand-oxblood", headline: "حراج پایان پاییز", body: "تا ۳۰٪ تخفیف روی گوشی‌ها و لوازم جانبی", ctaLabel: "مشاهدهٔ محصولات", href: "/shop", badgeIds: [badgeId] })],
    }),
    section("sc-carousel", "اسلایدر نمونه", {
      display: "carousel",
      height: "compact",
      items: [
        banner("c1", hero, { textPosition: "center", treatment: "brand-ink", headline: "ارسال رایگان", body: "برای خریدهای بالای پنج میلیون تومان" }),
        banner("c2", hero, { textPosition: "end", treatment: "brand-champagne", headline: "ضمانت اصالت کالا" }),
        banner("c3", hero, { treatment: "none" }),
      ],
    }),
    section("sc-grid", "شبکهٔ بنرها", {
      display: "grid",
      items: [
        banner("g1", product("iphone"), { textPosition: "end", treatment: "brand-ink", headline: "آیفون" }),
        banner("g2", product("headphone"), { textPosition: "end", treatment: "brand-oxblood", headline: "هدفون" }),
        banner("g3", product("gaming-laptop"), { textPosition: "end", treatment: "brand-champagne", headline: "لپ‌تاپ گیمینگ" }),
      ],
    }),
    section("sc-stacked", "بنرهای پشت‌سرهم", {
      display: "stacked",
      height: "compact",
      items: [
        banner("st1", hero, { textPosition: "center", treatment: "brand-ink", headline: "پیش از زمان‌بندی", countdown: { target: soon, onZero: "message", message: "تمام شد" } }),
        banner("st2", hero, { textPosition: "center", treatment: "brand-oxblood", headline: "پس از صفر: پیام", countdown: { target: past, onZero: "message", message: "این حراج به پایان رسید" } }),
        banner("st3", hero, { textPosition: "center", treatment: "brand-champagne", headline: "پس از صفر: بدون شمارنده", countdown: { target: past, onZero: "hide-countdown", message: null } }),
        banner("st4", hero, { textPosition: "center", headline: "پس از صفر: بنر پنهان", countdown: { target: past, onZero: "hide-banner", message: null } }),
      ],
    }),
    section("sc-video", "بنر ویدیویی", { height: "standard", items: [banner("v1", video, { textPosition: "start", headline: "فیلم معرفی", treatment: "brand-ink" })] }),
    section("sc-image", "تصویر", { type: "Image", media: product("headphone"), alt: "هدفون بی‌سیم", href: "/shop", height: "natural" }),
    section("sc-code", "کد سفارشی", {
      type: "Code",
      height: "natural",
      maxHeight: 480,
      html: '<div style="padding:24px;font:16px/1.8 sans-serif;background:#f3ede4;color:#140408;border-radius:12px">محتوای سفارشی فروشنده در قاب جداگانه</div>',
    }),
    section("sc-styled", "رنگ و فونت سفارشی", {
      height: "compact",
      style: { bg: "#140408", text: "#E5D3B3", headingFont: "lib:lalezar", bodyFont: "lib:noto-naskh", headingSize: "display", cta: { fill: "#E5D3B3", text: "#140408" } },
      items: [banner("cs1", hero, { textPosition: "center", treatment: "custom", overlay: "#140408CC", headline: "فونت و رنگ دلخواه", body: "تیتر با لاله‌زار، متن با نوتو نسخ", ctaLabel: "خرید", href: "/shop" })],
    }),
  ];
}

const SECTION_SELECTORS: [string, string][] = [
  ["single", "text=حراج پایان پاییز"],
  ["carousel", '[aria-label="اسلایدر نمونه"]'],
  ["grid", '[aria-label="شبکهٔ بنرها"]'],
  ["stacked", '[aria-label="بنرهای پشت‌سرهم"]'],
  ["video", "text=فیلم معرفی"],
  ["image", 'img[alt="هدفون بی‌سیم"]'],
  ["code", "iframe.sec-code"],
  ["styled", "text=فونت و رنگ دلخواه"],
];

/** Scrolls everything into view so lazy media loads, then freezes motion for a stable capture. */
async function settle(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    window.scrollTo(0, 0);
    document.querySelectorAll("video").forEach((v) => v.pause());
  });
  await page.waitForLoadState("networkidle");
}

async function shoot(page: Page, width: number) {
  if (!SHOTS) return;
  for (const [name, selector] of SECTION_SELECTORS) {
    const el = page.locator(selector).first();
    const box = el.locator("xpath=ancestor-or-self::*[contains(@class,'sf') or contains(@class,'bn-group') or contains(@class,'bn-carousel')][1]");
    const target = (await box.count()) ? box : el;
    await target.scrollIntoViewIfNeeded();
    await target.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
}

test("homepage section states (banners, carousel, grid, stacked, countdowns, video, image, code, badges, custom style)", async ({ page, baseURL, uiVerify }) => {
  test.setTimeout(300_000);
  const origin = new URL(baseURL!).origin;
  await page.goto("/");
  await login(page, origin);
  const badge = await page.context().request.post("/api/admin/badges", { headers: { origin }, data: { text: "ویژه", textColor: "#FFFFFF", bgColor: "#640211" } });
  expect(badge.ok(), await badge.text()).toBeTruthy();
  const { data } = await badge.json();
  try {
    await publishContent(page, origin, withSection(showcase(data.id)).flat());
    for (const width of [1440, 390, 360]) {
      await page.setViewportSize({ width, height: width > 1000 ? 900 : 844 });
      await page.emulateMedia({ reducedMotion: "reduce" }); // carousel holds its first slide
      await page.goto("/");
      await expect(page.getByText("حراج پایان پاییز").first()).toBeVisible();
      await expect(page.getByText("این حراج به پایان رسید")).toBeVisible(); // after-zero message rendered
      await expect(page.getByText("پس از صفر: بنر پنهان")).toHaveCount(0); // hide-banner mode
      await settle(page);
      // the code frame sizes itself to its content (one 24px-padded line), not the 240px placeholder
      await expect.poll(() => page.locator("iframe.sec-code").evaluate((f) => f.getBoundingClientRect().height)).toBeLessThan(140);
      await shoot(page, width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await uiVerify.snapshot(`sections-${width}`);
    }
  } finally {
    await resetHome(page, origin);
    await page.context().request.delete(`/api/admin/badges/${data.id}`, { headers: { origin } });
  }
});

test("section editor at 1440 and 390", async ({ page, baseURL, uiVerify }) => {
  test.setTimeout(180_000);
  const origin = new URL(baseURL!).origin;
  await page.goto("/");
  await login(page, origin);
  await resetHome(page, origin);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width > 1000 ? 1000 : 844 });
    await page.goto("/admin/sections");
    // On phones Puck folds the header actions (publish included) behind a toggle, so wait for the title.
    await expect(page.getByRole("heading", { name: "بخش‌های صفحهٔ اصلی" })).toBeVisible({ timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-${width}.png` });
    await uiVerify.snapshot(`editor-${width}`);
  }
});
