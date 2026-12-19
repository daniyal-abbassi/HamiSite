import { expect, test, type Page } from "@playwright/test";

const origin = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
const initData = "browser-test-telegram-context";
const user = { id: 12345678, first_name: "مدیر آزمایشی" };

async function telegram(page: Page, data = initData) {
  await page.route("https://telegram.org/js/telegram-web-app.js", async (route) => {
    // Let hydration finish first: the original provider only checked the SDK on mount.
    await new Promise((resolve) => setTimeout(resolve, 750));
    await route.fulfill({
      contentType: "application/javascript",
      body: `window.Telegram = { WebApp: { initData: ${JSON.stringify(data)},
        themeParams: {}, ready() {}, expand() {}, close() {},
        BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} } } };`,
    });
  });
}

test("delayed SDK authenticates before mounting the dashboard and forwards credentials across tabs", async ({ page }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await telegram(page);
  await page.route("**/api/tma/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    requests.push(path);
    if (path === "/api/tma/auth") {
      expect(request.postDataJSON()).toEqual({ initData });
      return route.fulfill({ json: { ok: true, user } });
    }
    expect(request.headers()["x-telegram-init-data"]).toBe(initData);
    if (path === "/api/tma/dashboard") {
      return route.fulfill({ json: { ok: true, metrics: {
        todayRevenue: 0, pendingCount: 0, todayCompletedCount: 0, lowStockAlerts: 0,
      }, recentOrders: [] } });
    }
    return route.fulfill({ json: { ok: true, orders: [], products: [] } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/tma`);
  await expect(page.getByRole("heading", { name: "داشبورد حامی" })).toBeVisible();
  expect(requests[0]).toBe("/api/tma/auth");
  await expect(page.getByText("فروش تایید شده امروز")).toBeVisible();
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `specs/024-telegram-admin-miniapp/verification/dashboard-${width}.png`, fullPage: true });
  }
  await page.getByRole("navigation").getByRole("link", { name: "سفارش‌ها" }).click();
  await expect(page.getByRole("heading", { name: "سفارش‌های فروشگاه" })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "کالاها" }).click();
  await expect(page.getByRole("heading", { name: "کاتالوگ و انبار" })).toBeVisible();
  await expect.poll(() => requests).toEqual(expect.arrayContaining(["/api/tma/dashboard", "/api/tma/orders", "/api/tma/products"]));
  expect(errors).toEqual([]);
});

test("order and inventory mutations retain the Telegram credentials", async ({ page }) => {
  await telegram(page);
  const mutations: unknown[] = [];
  const product = { id: 1, name: "کالای آزمایشی", available: true, price: 1000, stock: 2,
    hasVariants: true, variants: [{ id: 2, color: "مشکی", storage: "۱۲۸", price: 1000, stock: 2 }] };
  const order = { id: 1, orderNumber: "1001", customerName: "مشتری آزمایشی", phone: "09120000000",
    status: "PENDING", paymentStatus: "PAID", createdAt: "2026-12-20T00:00:00Z", items: [], totalAmount: 1000 };
  await page.route("**/api/tma/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/tma/auth") return route.fulfill({ json: { ok: true, user } });
    expect(request.headers()["x-telegram-init-data"]).toBe(initData);
    if (request.method() === "PATCH") {
      mutations.push(request.postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { ok: true, order, products: [product] } });
  });
  await page.goto(`${origin}/tma/orders/1`);
  await page.getByRole("button", { name: "تغییر وضعیت", exact: true }).click();
  await page.getByRole("button", { name: /تغییر به در حال پردازش/ }).click();
  await expect.poll(() => mutations).toContainEqual({ status: "PROCESSING" });
  await page.getByRole("navigation").getByRole("link", { name: "کالاها" }).click();
  await page.getByRole("button", { name: "موجود در سایت", exact: true }).click();
  await expect.poll(() => mutations).toContainEqual({ available: false });
  await page.getByRole("button", { name: "مدیریت قیمت و موجودی" }).click();
  await page.locator("button").filter({ has: page.locator("svg.lucide-plus") }).click();
  await expect.poll(() => mutations).toContainEqual({ variantId: 2, stock: 3 });
  await page.getByRole("button", { name: "ویرایش قیمت و تخفیف" }).click();
  await page.locator('input[type="number"]').first().fill("2000");
  await page.getByRole("button", { name: "ذخیره تغییرات" }).click();
  await expect.poll(() => mutations).toContainEqual({ variantId: 2, price: 2000, compareAtPrice: null, stock: 3 });
});

test("an authenticated non-admin sees access denied without loading management data", async ({ page }) => {
  await telegram(page);
  const requests: string[] = [];
  await page.route("**/api/tma/**", (route) => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 403, json: { ok: false, error: "NOT_AN_ADMIN", user } });
  });
  await page.goto(`${origin}/tma`);
  await expect(page.getByRole("heading", { name: "دسترسی محدود شده است" })).toBeVisible();
  expect(requests).toEqual(["/api/tma/auth"]);
  await expect(page.getByRole("navigation")).toHaveCount(0);
});

test("a stalled SDK download stops loading and offers retry", async ({ page }) => {
  await page.route("https://telegram.org/js/telegram-web-app.js", () => {});
  await page.goto(`${origin}/tma`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("در حال اتصال به تلگرام...")).toBeVisible();
  await expect(page.getByRole("button", { name: "تلاش دوباره" })).toBeVisible({ timeout: 20000 });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.screenshot({ path: "specs/024-telegram-admin-miniapp/verification/startup-error-360.png", fullPage: true });
});

test("missing launch data shows the production fallback or the development-only mock", async ({ page }) => {
  await telegram(page, "");
  const requests: string[] = [];
  await page.route("**/api/tma/**", (route) => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { ok: true, user, metrics: {
      todayRevenue: 0, pendingCount: 0, todayCompletedCount: 0, lowStockAlerts: 0,
    }, recentOrders: [] } });
  });
  await page.goto(`${origin}/tma`);
  const mock = page.getByRole("button", { name: "ورود آزمایشی مدیر (Dev Mock)" });
  await expect(mock.or(page.getByRole("button", { name: "تلاش دوباره" }))).toBeVisible();
  expect(requests).toEqual([]);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  if (await mock.isVisible()) {
    const dataRequest = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/tma/dashboard");
    await mock.click();
    expect((await dataRequest).headers()["x-telegram-init-data"]).toBe("dev_mock_admin");
    await expect(page.getByRole("heading", { name: "داشبورد حامی" })).toBeVisible();
  }
});

test("rejected Telegram authentication never mounts management pages", async ({ page }) => {
  await telegram(page);
  const requests: string[] = [];
  await page.route("**/api/tma/**", async (route) => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 401, json: { ok: false, error: "INVALID_HASH" } });
  });
  await page.goto(`${origin}/tma/orders/1`);
  await expect(page.getByRole("button", { name: "تلاش دوباره" })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  expect(requests).toEqual(["/api/tma/auth"]);
});

test("SDK download failure offers a working retry", async ({ page }) => {
  let attempts = 0;
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) => {
    attempts++;
    return route.abort();
  });
  await page.goto(`${origin}/tma`);
  await expect(page.getByRole("button", { name: "تلاش دوباره" })).toBeVisible();
  await page.getByRole("button", { name: "تلاش دوباره" }).click();
  await expect.poll(() => attempts).toBe(2);
});

test("Telegram framing has no conflicting legacy denial and storefront stays protected", async ({ request }) => {
  for (const path of ["/tma", "/tma/orders", "/tma/products"]) {
    const response = await request.get(`${origin}${path}`);
    expect(response.headers()["x-frame-options"]).toBeUndefined();
    expect(response.headers()["content-security-policy"]).toContain("frame-ancestors 'self' https://web.telegram.org https://*.telegram.org");
  }
  const storefront = await request.get(`${origin}/login`);
  expect(storefront.headers()["x-frame-options"]).toBe("DENY");
  expect(storefront.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  const similarPrefix = await request.get(`${origin}/tma-other`);
  expect(similarPrefix.headers()["x-frame-options"]).toBe("DENY");
  expect(similarPrefix.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
});
