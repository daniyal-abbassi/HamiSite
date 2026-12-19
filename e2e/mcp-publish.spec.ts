import { expect, test } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";

test.skip(!process.env.MCP_BROWSER_STATE, "prepare the isolated browser fixture with the guarded test runner");
test("compiled MCP keeps drafts private, publishes working Persian media and restores only a draft", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const state = JSON.parse(await readFile(process.env.MCP_BROWSER_STATE!, "utf8"));
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("response", (response) => {
    if (response.url().includes("/_next/static/") && response.status() >= 400) failures.push(`client chunk HTTP ${response.status()}`);
  });
  const call = async (name: string, args: Record<string, unknown>) => {
    const response = await page.request.post(`${state.origin}/api/mcp`, {
      headers: { authorization: `Bearer ${state.token}`, accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
    expect(response.status()).toBe(200);
    const text = await response.text();
    const wire = JSON.parse(text.startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data: "))!.slice(6));
    expect(wire.result.isError).not.toBe(true);
    return wire.result.structuredContent.data;
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(state.origin);
  await expect(page.getByText("بنر آزمایشی اتصال", { exact: true })).toHaveCount(0);
  const args = { key: "home", expectedRev: state.expectedRev, operationId: crypto.randomUUID() };
  const published = await call("content_publish", args);
  expect((await call("content_publish", args)).versionId).toBe(published.versionId);
  await page.reload();
  const banner = page.getByText("بنر آزمایشی اتصال", { exact: true });
  await expect(banner).toBeVisible();
  await banner.scrollIntoViewIfNeeded();
  const image = page.getByAltText("تصویر آزمایشی اتصال", { exact: true });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect((await page.request.get(`${state.origin}${state.mediaUrl}`)).status()).toBe(200);
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await banner.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `specs/051-website-mcp-server/verification/banner-${width}.png` });
  }
  await page.getByRole("link", { name: "بنر آزمایشی اتصال", exact: true }).click();
  await expect(page).toHaveURL(/\/shop$/);
  const restored = await call("content_restore_draft", { key: "home", expectedRev: state.expectedRev, versionId: state.restoreVersionId, operationId: crypto.randomUUID() });
  await page.goto(state.origin);
  await expect(banner).toBeVisible();
  const login = await page.request.post(`${state.origin}/api/auth/login`, { headers: { origin: state.origin }, data: { identifier: "test.admin", password: "Password@123" } });
  expect(login.status()).toBe(200);
  const cookie = (login.headers()["set-cookie"] ?? "").split(";")[0];
  for (const isActive of [false, true]) {
    await call("customers_set_active", { id: state.customerId, isActive, operationId: crypto.randomUUID() });
    const adminView = await page.request.get(`${state.origin}/api/admin/users/${state.customerId}`, { headers: { cookie } });
    expect(adminView.status()).toBe(200);
    expect((await adminView.json()).data.isActive).toBe(isActive);
  }
  expect(failures).toEqual([]);
  await mkdir("specs/051-website-mcp-server/verification", { recursive: true });
  await writeFile("specs/051-website-mcp-server/verification/browser.json", JSON.stringify({ versionId: published.versionId, restoredDraftRev: restored.draftRev, liveContentRetained: true,
    customerAdminApiRoundTrip: true, clientChunkFailures: failures, widths: [360, 390, 1280] }, null, 2) + "\n");
});
