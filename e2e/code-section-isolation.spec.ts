import { expect, test, type APIRequestContext } from "@playwright/test";

/**
 * Security gate for owner code sections (spec 049 T063, quickstart §5). Publishes a Code
 * section whose script probes everything the sandbox must deny, then removes it again.
 * It publishes the homepage and adds two versions, so run it only against a throwaway
 * database. Needs an admin account: E2E_ADMIN_IDENTIFIER / E2E_ADMIN_PASSWORD.
 */
const identifier = process.env.E2E_ADMIN_IDENTIFIER;
const password = process.env.E2E_ADMIN_PASSWORD;
// Both specs publish the homepage: they run only when the caller says the database is disposable.
test.skip(
  !identifier || !password || process.env.E2E_THROWAWAY_DB !== "1",
  "set E2E_THROWAWAY_DB=1, E2E_ADMIN_IDENTIFIER and E2E_ADMIN_PASSWORD",
);
test.describe.configure({ mode: "serial" });

const SECTION_ID = "e2e-code-probe";
const PROBE = `<p>probe</p><style>body{background:rgb(255,0,0)!important;margin:77px!important}</style>
<script>(async () => {
  const r = {};
  try { r.cookie = document.cookie; } catch (e) { r.cookie = "SecurityError"; }
  try { localStorage.getItem("x"); r.storage = "ok"; } catch (e) { r.storage = "threw"; }
  try { r.me = (await fetch("/api/auth/me", { credentials: "include" })).status; } catch (e) { r.me = "threw"; }
  try {
    r.cart = (await fetch("/api/cart/items", { method: "POST", credentials: "include",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ variantId: 1, quantity: 1 }) })).status;
  } catch (e) { r.cart = "threw"; }
  try { parent.document.title; r.parentDoc = "read"; } catch (e) { r.parentDoc = "threw"; }
  try { top.location.href = "https://example.com/"; r.top = "assigned"; } catch (e) { r.top = "threw"; }
  parent.postMessage({ type: "e2e-probe", r }, "*");
})();</script>`;

type Section = { type: string; props: Record<string, unknown> };
const LAYOUT = "/api/admin/layouts/home";

async function json<T>(
  res: Awaited<ReturnType<APIRequestContext["get"]>>,
): Promise<T> {
  expect(
    res.ok(),
    `${res.url()} → ${res.status()} ${await res.text()}`,
  ).toBeTruthy();
  return ((await res.json()) as { data: T }).data;
}

/** Saves `edit(content)` as the draft and publishes it. */
async function publishWith(
  api: APIRequestContext,
  origin: string,
  edit: (c: Section[]) => Section[],
) {
  const state = await json<{
    draftRev: number;
    draft: { root: unknown; content: Section[] };
  }>(await api.get(LAYOUT));
  const headers = { origin };
  const saved = await json<{ draftRev: number }>(
    await api.put(`${LAYOUT}/draft`, {
      headers,
      data: {
        expectedRev: state.draftRev,
        data: { ...state.draft, content: edit(state.draft.content) },
      },
    }),
  );
  await json(
    await api.post(`${LAYOUT}/publish`, {
      headers,
      data: { expectedRev: saved.draftRev, note: "e2e code-section probe" },
    }),
  );
}

test("a published code section cannot reach the shop's session, storage, DOM or navigation", async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const api = page.context().request;
  expect(
    (
      await api.post("/api/auth/login", {
        headers: { origin },
        data: { identifier, password },
      })
    ).status(),
  ).toBe(200);
  const cartBefore = await (await api.get("/api/cart")).text();
  // Publishing goes through the draft; never push someone's unfinished edits live.
  const { data: before } = await (await api.get(LAYOUT)).json();
  const unfinished =
    before.hasUnpublishedChanges ||
    (before.published === null && before.draftRev > 0);
  expect(
    unfinished,
    "the homepage draft has unpublished edits; refusing to publish them",
  ).toBe(false);

  const without = (c: Section[]) => c.filter((s) => s.props.id !== SECTION_ID);
  await publishWith(api, origin, (c) => [
    {
      type: "Code",
      props: {
        id: SECTION_ID,
        label: "probe",
        hidden: false,
        devices: "all",
        width: "full",
        height: "natural",
        spaceTop: "none",
        spaceBottom: "none",
        startsAt: null,
        endsAt: null,
        badgeIds: [],
        style: null,
        html: PROBE,
        maxHeight: 480,
      },
    },
    ...without(c),
  ]);

  try {
    await page.addInitScript(() => {
      window.addEventListener("message", (e) => {
        if ((e.data as { type?: string })?.type === "e2e-probe")
          (window as unknown as { __probe: unknown }).__probe = e.data.r;
      });
    });
    const response = await page.goto("/");
    const csp = response!.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("'nonce-");
    expect(csp).toContain("'strict-dynamic'");

    const bodyStyle = () =>
      page.evaluate(() => [
        getComputedStyle(document.body).backgroundColor,
        getComputedStyle(document.body).margin,
      ]);
    const styleBefore = await bodyStyle();

    const frame = page.locator(`iframe[src*="${SECTION_ID}"]`);
    await expect(frame).toHaveAttribute("sandbox", /allow-scripts/);
    expect(await frame.getAttribute("sandbox")).not.toMatch(
      /allow-same-origin|allow-top-navigation/,
    );
    await frame.scrollIntoViewIfNeeded(); // the frame is lazy

    const probe = (await page
      .waitForFunction(
        () => (window as unknown as { __probe?: unknown }).__probe,
        null,
        { timeout: 30_000 },
      )
      .then((h) => h.jsonValue())) as Record<string, unknown>;

    expect(["", "SecurityError"]).toContain(probe.cookie);
    expect(probe.storage).toBe("threw");
    expect([401, "threw"]).toContain(probe.me); // opaque origin: no session cookie, no readable response
    expect(probe.cart).not.toBe(200);
    expect(probe.cart).not.toBe(201);
    expect(probe.parentDoc).toBe("threw");
    expect(new URL(page.url()).origin).toBe(origin); // top navigation blocked
    expect(await bodyStyle()).toEqual(styleBefore);
    expect(await (await api.get("/api/cart")).text()).toBe(cartBefore);

    // The document itself is sandboxed at the header level, even when opened directly.
    const embed = await api.get(`/api/embed/code/${SECTION_ID}?key=home`);
    expect(embed.headers()["content-security-policy"]).toMatch(
      /^sandbox allow-scripts /,
    );
    expect(embed.headers()["content-security-policy"]).not.toMatch(
      /allow-same-origin|allow-top-navigation/,
    );
  } finally {
    await publishWith(api, origin, without);
  }
});
