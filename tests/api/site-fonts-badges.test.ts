import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require("node:fs") as typeof import("node:fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const os = require("node:os") as typeof import("node:os");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require("node:path") as typeof import("node:path");
  process.env.SITE_MEDIA_DIR = fs.mkdtempSync(p.join(os.tmpdir(), "hami-site-fonts-"));
});

import { GET as listFonts, POST as uploadFont } from "@/app/api/admin/fonts/route";
import { DELETE as deleteFont } from "@/app/api/admin/fonts/[id]/route";
import { GET as listBadges, POST as createBadge } from "@/app/api/admin/badges/route";
import { DELETE as deleteBadge, PATCH as patchBadge } from "@/app/api/admin/badges/[id]/route";
import { PUT as putProductBadges } from "@/app/api/admin/products/[id]/badges/route";
import { PUT as putDraft } from "@/app/api/admin/layouts/[key]/draft/route";
import { GET as getLayout } from "@/app/api/admin/layouts/[key]/route";
import { queryProducts } from "@/lib/catalog-db";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";
import { prisma } from "@/lib/prisma";
import { ctx, getRequest, jsonRequest, loginAs } from "../helpers/request";
import { seedMinimal, type SeedResult } from "../helpers/seed";

const FONTS = path.join(process.cwd(), "public/fonts");
const PERSIAN = readFileSync(path.join(FONTS, "vazirmatn-arabic-wght-normal.woff2"));
const LATIN_ONLY = readFileSync(path.join(FONTS, "dm-mono-latin-400-normal.woff2"));

let seed: SeedResult;
let admin: string;
let retail: string;
beforeEach(async () => {
  seed = await seedMinimal();
  admin = await loginAs(seed.admin);
  retail = await loginAs(seed.retail);
});

const json = async (res: Response) => (await res.json()) as { success: boolean; data: any; error?: { message: string; details?: any } };

function fontForm(bytes: Buffer, family: string, rights = true) {
  const fd = new FormData();
  fd.set("file", new File([new Uint8Array(bytes)], "font.woff2", { type: "font/woff2" }));
  fd.set("family", family);
  fd.set("rightsConfirmed", rights ? "true" : "false");
  return fd;
}
const postFont = (fd: FormData, cookie = admin) => uploadFont(new Request("http://localhost/api/admin/fonts", { method: "POST", body: fd, headers: { cookie } }), ctx());

describe("fonts API", () => {
  it("accepts a Persian WOFF2 and lists it with the four built-ins", async () => {
    const res = await json(await postFont(fontForm(PERSIAN, "Campaign Sans")));
    expect(res.data).toMatchObject({ family: "Campaign Sans", hasPersianDigits: true });
    expect(res.data.ref).toMatch(/^upload:\d+$/);
    const list = await json(await listFonts(getRequest("http://localhost/api/admin/fonts", admin), ctx()));
    expect(list.data.filter((f: { source: string }) => f.source !== "upload")).toHaveLength(4);
    expect(list.data.some((f: { family: string }) => f.family === "Campaign Sans")).toBe(true);
  });

  it.each([
    ["a Latin-only font", fontForm(LATIN_ONLY, "Latin"), 400, "این فونت حروف فارسی ندارد."],
    ["a non-font file", fontForm(Buffer.from("not a font".repeat(20)), "Junk"), 400, "فونت معتبر"],
    ["a missing rights confirmation", fontForm(PERSIAN, "NoRights", false), 400, "حق استفاده"],
    ["a family with CSS characters", fontForm(PERSIAN, 'X"; } body{'), 400, "نام فونت"],
  ])("rejects %s", async (_name, fd, status, message) => {
    const res = await postFont(fd);
    expect(res.status).toBe(status);
    expect((await json(res)).error?.message).toContain(message);
  });

  it("rejects fonts over 2 MB, duplicate families, and non-admins", async () => {
    expect((await postFont(fontForm(Buffer.concat([PERSIAN, Buffer.alloc(2 * 1024 * 1024)]), "Big"))).status).toBe(413);
    await postFont(fontForm(PERSIAN, "Twice"));
    expect((await postFont(fontForm(PERSIAN, "Twice"))).status).toBe(400);
    expect((await postFont(fontForm(PERSIAN, "Other"), retail)).status).toBe(403);
  });

  it("409s deleting a font in use, then strips it from the draft and badges on confirm", async () => {
    const { data: font } = await json(await postFont(fontForm(PERSIAN, "InUse")));
    const id = font.ref.slice(7);
    const data = JSON.parse(JSON.stringify(DEFAULT_HOME_LAYOUT));
    data.content[4].props.style = { headingFont: font.ref };
    expect((await putDraft(jsonRequest("http://localhost/x", "PUT", { expectedRev: 0, data }, admin), ctx({ key: "home" }))).status).toBe(200);
    await prisma.badge.create({ data: { text: "تست", textColor: "#FFFFFF", bgColor: "#640211", font: font.ref } });

    const blocked = await deleteFont(new Request(`http://localhost/api/admin/fonts/${id}`, { method: "DELETE", headers: { cookie: admin } }), ctx({ id }));
    expect(blocked.status).toBe(409);
    const usage = (await json(blocked)).error?.details.usage;
    expect(usage.sections).toHaveLength(1);
    expect(usage.badges).toHaveLength(1);

    const ok = await deleteFont(new Request(`http://localhost/api/admin/fonts/${id}?confirm=1`, { method: "DELETE", headers: { cookie: admin } }), ctx({ id }));
    expect(ok.status).toBe(200);
    const layout = await json(await getLayout(getRequest("http://localhost/x", admin), ctx({ key: "home" })));
    expect(layout.data.draft.content[4].props.style?.headingFont ?? null).toBeNull();
    expect(layout.data.draftRev).toBe(2); // the strip bumped the revision
    expect((await prisma.badge.findFirstOrThrow()).font).toBeNull();
  });
});

describe("badges API", () => {
  const create = (body: unknown, cookie = admin) => createBadge(jsonRequest("http://localhost/api/admin/badges", "POST", body, cookie), ctx());
  const valid = { text: "جدید", textColor: "#FFFFFF", bgColor: "#640211" };

  it("creates, lists with usage, and edits a badge", async () => {
    const { data: badge } = await json(await create(valid));
    expect(badge).toMatchObject({ text: "جدید", font: null });
    const patched = await json(await patchBadge(jsonRequest(`http://localhost/api/admin/badges/${badge.id}`, "PATCH", { text: "تازه" }, admin), ctx({ id: String(badge.id) })));
    expect(patched.data.text).toBe("تازه");
    const list = await json(await listBadges(getRequest("http://localhost/api/admin/badges", admin), ctx()));
    expect(list.data[0].usage).toEqual({ products: 0, sections: 0 });
  });

  it.each([
    ["empty text", { ...valid, text: "  " }],
    ["text over 24", { ...valid, text: "x".repeat(25) }],
    ["a non-hex colour", { ...valid, bgColor: "red" }],
    ["a low-contrast pair", { ...valid, textColor: "#777777", bgColor: "#888888" }],
    ["start after end", { ...valid, startsAt: "2026-12-02T00:00:00.000Z", endsAt: "2026-12-01T00:00:00.000Z" }],
  ])("rejects %s", async (_name, body) => {
    expect((await create(body)).status).toBe(400);
  });

  it("returns a suggestion for a low-contrast pair", async () => {
    const res = await json(await create({ ...valid, textColor: "#777777", bgColor: "#888888" }));
    expect(res.error?.details.issues[0].suggestion).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("is admin-only", async () => {
    expect((await create(valid, retail)).status).toBe(403);
  });

  it("attaches ordered badges to a product; the storefront DTO shows only active ones", async () => {
    const a = (await json(await create(valid))).data;
    const b = (await json(await create({ ...valid, text: "حراج" }))).data;
    const ended = (await json(await create({ ...valid, text: "قدیمی", endsAt: "2020-01-01T00:00:00.000Z" }))).data;
    const pid = String(seed.product.id);
    const put = (badgeIds: number[]) => putProductBadges(jsonRequest(`http://localhost/api/admin/products/${pid}/badges`, "PUT", { badgeIds }, admin), ctx({ id: pid }));

    expect((await put([b.id, ended.id, a.id])).status).toBe(200);
    expect((await put([999999])).status).toBe(404);
    expect((await put([1, 2, 3, 4, 5, 6])).status).toBe(400);

    const { data } = await queryProducts({ page: 1, pageSize: 50 } as never);
    const product = data.find((p) => p.id === seed.product.id)!;
    expect(product.badges.map((x) => x.text)).toEqual(["حراج", "جدید"]);
  });

  it("409s deleting a badge in use, then removes it from products and drafts on confirm", async () => {
    const badge = (await json(await create(valid))).data;
    const pid = String(seed.product.id);
    await putProductBadges(jsonRequest("http://localhost/x", "PUT", { badgeIds: [badge.id] }, admin), ctx({ id: pid }));
    const data = JSON.parse(JSON.stringify(DEFAULT_HOME_LAYOUT));
    data.content[4].props.badgeIds = [badge.id];
    await putDraft(jsonRequest("http://localhost/x", "PUT", { expectedRev: 0, data }, admin), ctx({ key: "home" }));

    const del = (q = "") => deleteBadge(new Request(`http://localhost/api/admin/badges/${badge.id}${q}`, { method: "DELETE", headers: { cookie: admin } }), ctx({ id: String(badge.id) }));
    const blocked = await del();
    expect(blocked.status).toBe(409);
    expect((await json(blocked)).error?.details.usage).toEqual({ products: 1, sections: 1 });
    expect((await del("?confirm=1")).status).toBe(200);
    expect(await prisma.productBadge.count()).toBe(0);
    const layout = await json(await getLayout(getRequest("http://localhost/x", admin), ctx({ key: "home" })));
    expect(layout.data.draft.content[4].props.badgeIds).toEqual([]);
  });
});
