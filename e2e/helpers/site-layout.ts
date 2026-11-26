import { expect, type Page } from "@playwright/test";
import { DEFAULT_HOME_LAYOUT } from "../../lib/site-layout/defaults";

/**
 * Shared setup for the spec 049 e2e suites. Everything here publishes the homepage, so the
 * suites that use it run only against a throwaway database (E2E_THROWAWAY_DB=1).
 */
export const identifier = process.env.E2E_ADMIN_IDENTIFIER;
export const password = process.env.E2E_ADMIN_PASSWORD;
export const disposable = !!identifier && !!password && process.env.E2E_THROWAWAY_DB === "1";
export const SKIP_REASON = "set E2E_THROWAWAY_DB=1, E2E_ADMIN_IDENTIFIER and E2E_ADMIN_PASSWORD";

export async function login(page: Page, origin: string) {
  expect((await page.context().request.post("/api/auth/login", { headers: { origin }, data: { identifier, password } })).status()).toBe(200);
}

/** Publishes today's homepage, so every run starts and ends in the same state. */
export async function resetHome(page: Page, origin: string) {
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


/** Publishes `content` (today's homepage sections plus whatever the test adds) through the API. */
export async function publishContent(page: Page, origin: string, content: unknown[]) {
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
export async function uploadImage(page: Page, origin: string, color: string, width: number, height: number) {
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

export const sectionDefaults = {
  hidden: false, devices: "all", width: "full", height: "natural", spaceTop: "none", spaceBottom: "none",
  startsAt: null, endsAt: null, badgeIds: [], style: null,
};
export const banner = (id: string, media: unknown, extra: Record<string, unknown> = {}) => ({
  id, media, mobileMedia: null, alt: `بنر ${id}`, headline: "", body: "", ctaLabel: "", href: null,
  textPosition: "none", treatment: "brand-ink", overlay: null, style: null, countdown: null,
  startsAt: null, endsAt: null, badgeIds: [], ...extra,
});
export const withSection = (section: unknown) => [DEFAULT_HOME_LAYOUT.content[0], section, ...DEFAULT_HOME_LAYOUT.content.slice(1)];
