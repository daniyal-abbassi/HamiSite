import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getLayout } from "@/app/api/admin/layouts/[key]/route";
import { PUT as putDraft } from "@/app/api/admin/layouts/[key]/draft/route";
import { POST as publish } from "@/app/api/admin/layouts/[key]/publish/route";
import { POST as discard } from "@/app/api/admin/layouts/[key]/discard/route";
import { POST as validate } from "@/app/api/admin/layouts/[key]/validate/route";
import { GET as listVersions } from "@/app/api/admin/layouts/[key]/versions/route";
import { POST as restoreVersion } from "@/app/api/admin/layouts/[key]/versions/[id]/restore/route";
import { GET as listDeleted } from "@/app/api/admin/layouts/[key]/deleted/route";
import { POST as restoreDeleted } from "@/app/api/admin/layouts/[key]/deleted/[id]/restore/route";
import { GET as embed } from "@/app/api/embed/code/[sectionId]/route";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";
import { getPublishedLayout } from "@/lib/site-layout/store";
import type { Layout } from "@/lib/site-layout/schema";
import { prisma } from "@/lib/prisma";
import { ctx, getRequest, jsonRequest, loginAs } from "../helpers/request";
import { seedMinimal } from "../helpers/seed";

const BASE = "http://localhost/api/admin/layouts/home";
const home = () => ctx({ key: "home" });
let admin: string;
let retail: string;

beforeEach(async () => {
  const seed = await seedMinimal();
  admin = await loginAs(seed.admin);
  retail = await loginAs(seed.retail);
});

const body = async (res: Response) => (await res.json()) as { success: boolean; data: any; error?: { message: string; code: string; details?: any } };
const clone = (): Layout => JSON.parse(JSON.stringify(DEFAULT_HOME_LAYOUT));
const save = (data: unknown, expectedRev: number, cookie = admin) => putDraft(jsonRequest(`${BASE}/draft`, "PUT", { expectedRev, data }, cookie), home());
const pub = (expectedRev: number, extra: Record<string, unknown> = {}) => publish(jsonRequest(`${BASE}/publish`, "POST", { expectedRev, ...extra }, admin), home());

describe("layout admin API — access", () => {
  it("rejects signed-out (401) and non-admin (403) on every route", async () => {
    for (const cookie of [undefined, retail]) {
      const expected = cookie ? 403 : 401;
      expect((await getLayout(getRequest(BASE, cookie), home())).status).toBe(expected);
      expect((await putDraft(jsonRequest(`${BASE}/draft`, "PUT", { expectedRev: 0, data: clone() }, cookie), home())).status).toBe(expected);
      expect((await listVersions(getRequest(`${BASE}/versions`, cookie), home())).status).toBe(expected);
      expect((await listDeleted(getRequest(`${BASE}/deleted`, cookie), home())).status).toBe(expected);
    }
  });

  it("404s for a layout key that is not managed", async () => {
    expect((await getLayout(getRequest("http://localhost/api/admin/layouts/shop", admin), ctx({ key: "shop" }))).status).toBe(404);
  });
});

describe("layout admin API — draft, publish, conflict", () => {
  it("returns the default homepage with rev 0 when nothing is stored", async () => {
    const res = await body(await getLayout(getRequest(BASE, admin), home()));
    expect(res.data.draftRev).toBe(0);
    expect(res.data.draft.content.map((s: { type: string }) => s.type)).toEqual(DEFAULT_HOME_LAYOUT.content.map((s) => s.type));
    expect(res.data.published).toBeNull();
  });

  it("serves the default to shoppers until something is published", async () => {
    expect(await getPublishedLayout("home")).toEqual(DEFAULT_HOME_LAYOUT);
  });

  it("rejects an invalid layout with 400 and issues", async () => {
    const data = clone();
    (data.content[3].props as { label: string }).label = "x".repeat(61);
    const res = await save(data, 0);
    expect(res.status).toBe(400);
    expect((await body(res)).error?.details.issues.length).toBeGreaterThan(0);
  });

  it("saves, bumps the revision, then 409s a stale revision with currentRev", async () => {
    const first = await body(await save(clone(), 0));
    expect(first.data.draftRev).toBe(1);
    const stale = await save(clone(), 0);
    expect(stale.status).toBe(409);
    expect((await body(stale)).error?.details.currentRev).toBe(1);
  });

  it("writes an admin.action audit line for each save, including a refused one", async () => {
    const info = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await save(clone(), 0);
    await save(clone(), 0); // stale → 409
    const lines = [...info.mock.calls, ...warn.mock.calls]
      .map(([l]) => (typeof l === "string" && l.startsWith("{") ? JSON.parse(l) : null))
      .filter((l) => l?.event === "admin.action");
    info.mockRestore();
    warn.mockRestore();
    expect(lines.map((l) => [l.method, l.path, l.status, l.level])).toEqual([
      ["PUT", "/api/admin/layouts/home/draft", 200, "info"],
      ["PUT", "/api/admin/layouts/home/draft", 409, "warn"],
    ]);
    expect(typeof lines[0].userId).toBe("number");
  });

  it("records removed sections and restores them at their former index", async () => {
    const data = clone();
    const removed = data.content.splice(1, 2); // both Black Friday sections
    const saved = await body(await save(data, 0));
    expect(saved.data.deletedSectionIds).toEqual(removed.map((s) => s.props.id));

    const list = await body(await listDeleted(getRequest(`${BASE}/deleted`, admin), home()));
    expect(list.data.map((r: { sectionId: string }) => r.sectionId).sort()).toEqual(["bf-banner", "bf-video"]);

    const video = list.data.find((r: { sectionId: string }) => r.sectionId === "bf-video");
    const restored = await body(await restoreDeleted(jsonRequest(`${BASE}/deleted/${video.id}/restore`, "POST", { expectedRev: saved.data.draftRev }, admin), ctx({ key: "home", id: String(video.id) })));
    const draft = await body(await getLayout(getRequest(BASE, admin), home()));
    expect(restored.data.draftRev).toBe(saved.data.draftRev + 1);
    expect(draft.data.draft.content[1].props.id).toBe("bf-video");
  });

  it("purges recently-deleted rows older than 30 days on read", async () => {
    await prisma.deletedSection.create({
      data: { layoutKey: "home", sectionId: "old", item: {}, formerIndex: 0, deletedAt: new Date(Date.now() - 31 * 86_400_000) },
    });
    const list = await body(await listDeleted(getRequest(`${BASE}/deleted`, admin), home()));
    expect(list.data).toEqual([]);
    expect(await prisma.deletedSection.count()).toBe(0);
  });

  it("publishes the draft as a version and shoppers get it", async () => {
    const data = clone();
    data.content.splice(1, 2);
    const { data: saved } = await body(await save(data, 0));
    const res = await body(await pub(saved.draftRev));
    expect(res.success).toBe(true);
    expect(res.data.summary).toContain("۲ بخش حذف شد");
    const live = await getPublishedLayout("home");
    expect(live.content.map((s) => s.props.id)).not.toContain("bf-video");
    // version #1 is the default (created on first write) + this publish
    expect(await prisma.siteLayoutVersion.count()).toBe(2);
  });

  it("asks for confirmation before publishing a page with nothing visible", async () => {
    const data = clone();
    data.content.forEach((s) => (s.props.hidden = true));
    const { data: saved } = await body(await save(data, 0));
    const blocked = await pub(saved.draftRev);
    expect(blocked.status).toBe(422);
    expect((await body(blocked)).error?.details.needsConfirm).toBe("empty");
    expect((await pub(saved.draftRev, { confirmEmpty: true })).status).toBe(200);
  });

  it("rejects a second singleton section", async () => {
    const data = clone();
    data.content.push({ ...data.content[4], props: { ...data.content[4].props, id: "brand-film-2" } } as never);
    expect((await save(data, 0)).status).toBe(400);
  });
});

describe("layout admin API — versions, restore, discard, validate", () => {
  it("restores an earlier version, publishes it, and limits restore to the newest 20", async () => {
    const data = clone();
    data.content.splice(1, 2);
    const { data: saved } = await body(await save(data, 0));
    await pub(saved.draftRev);

    const versions = await body(await listVersions(getRequest(`${BASE}/versions`, admin), home()));
    const original = versions.data.at(-1);
    const res = await body(await restoreVersion(jsonRequest(`${BASE}/versions/${original.id}/restore`, "POST", { expectedRev: saved.draftRev }, admin), ctx({ key: "home", id: String(original.id) })));
    expect(res.success).toBe(true);
    expect((await getPublishedLayout("home")).content.map((s) => s.props.id)).toContain("bf-video");
    const restored = await prisma.siteLayoutVersion.findUniqueOrThrow({ where: { id: res.data.versionId } });
    expect(restored).toMatchObject({ source: "RESTORE", restoredFromId: original.id });

    // push the original out of the newest 20
    for (let i = 0; i < 20; i++) await prisma.siteLayoutVersion.create({ data: { layoutKey: "home", data: DEFAULT_HOME_LAYOUT as never, source: "PUBLISH" } });
    expect((await body(await listVersions(getRequest(`${BASE}/versions`, admin), home()))).data).toHaveLength(20);
    const tooOld = await restoreVersion(jsonRequest(`${BASE}/versions/${original.id}/restore`, "POST", { expectedRev: res.data.draftRev }, admin), ctx({ key: "home", id: String(original.id) }));
    expect(tooOld.status).toBe(404);
  });

  it("discards the draft back to the published version", async () => {
    const data = clone();
    data.content.splice(1, 2);
    const { data: saved } = await body(await save(data, 0));
    const res = await body(await discard(jsonRequest(`${BASE}/discard`, "POST", { expectedRev: saved.draftRev }, admin), home()));
    expect(res.data.draftRev).toBe(saved.draftRev + 1);
    const draft = await body(await getLayout(getRequest(BASE, admin), home()));
    expect(draft.data.draft.content).toHaveLength(DEFAULT_HOME_LAYOUT.content.length);
  });

  it("validates without writing", async () => {
    const data = clone();
    (data.content[4].props as { style: unknown }).style = { bg: "#888888", text: "#777777" };
    const res = await body(await validate(jsonRequest(`${BASE}/validate`, "POST", { data, mode: "save" }, admin), home()));
    expect(res.data.issues[0]).toMatchObject({ required: 4.5 });
    expect(await prisma.siteLayout.count()).toBe(0);
  });
});

describe("code-section embed", () => {
  const codeLayout = (props: Record<string, unknown> = {}) => {
    const data = clone();
    data.content.push({ type: "Code", props: { id: "code-1", label: "کد", hidden: false, devices: "all", width: "full", height: "natural", spaceTop: "none", spaceBottom: "none", startsAt: null, endsAt: null, badgeIds: [], style: null, html: "<p id=x>hi</p>", maxHeight: 480, ...props } } as never);
    return data;
  };
  const embedReq = (query: string, cookie?: string) => embed(getRequest(`http://localhost/api/embed/code/code-1?${query}`, cookie), ctx({ sectionId: "code-1" }));

  it("serves the published document in an opaque-origin sandbox", async () => {
    const { data: saved } = await body(await save(codeLayout(), 0));
    await pub(saved.draftRev);
    const res = await embedReq("key=home");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe(
      "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'self'",
    );
    expect(res.headers.get("content-security-policy")).not.toContain("allow-same-origin");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await res.text()).toContain("<p id=x>hi</p>");
  });

  it("404s for hidden, off-schedule, unknown or unpublished sections", async () => {
    expect((await embedReq("key=home")).status).toBe(404); // nothing published
    const { data: saved } = await body(await save(codeLayout({ endsAt: "2020-01-01T00:00:00.000Z" }), 0));
    await pub(saved.draftRev);
    expect((await embedReq("key=home")).status).toBe(404);
    expect((await embedReq("key=nope")).status).toBe(404);
  });

  it("serves the draft only to admins, never cached", async () => {
    await save(codeLayout(), 0);
    expect((await embedReq("key=home&draft=1")).status).toBe(404);
    expect((await embedReq("key=home&draft=1", retail)).status).toBe(404);
    const res = await embedReq("key=home&draft=1", admin);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
