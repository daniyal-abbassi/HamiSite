import { beforeEach, describe, expect, it, vi } from "vitest";

// Uploads go to a throwaway directory, never data/uploads.
vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { mkdtempSync: mk } = require("node:fs") as typeof import("node:fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { tmpdir: tmp } = require("node:os") as typeof import("node:os");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require("node:path") as typeof import("node:path");
  process.env.SITE_MEDIA_DIR = mk(p.join(tmp(), "hami-site-media-"));
});

import { POST as upload } from "@/app/api/admin/site-media/route";
import { GET as serve } from "@/app/api/site-media/[filename]/route";
import { ctx, getRequest, loginAs } from "../helpers/request";
import { seedMinimal } from "../helpers/seed";

let admin: string;
let retail: string;
beforeEach(async () => {
  const seed = await seedMinimal();
  admin = await loginAs(seed.admin);
  retail = await loginAs(seed.retail);
});

const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(64, 3)]);
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 4)]);
const GIF = Buffer.from("GIF89a" + "x".repeat(64));

function form(bytes: Buffer, type: string, purpose: string, dims: [string, string] = ["1600", "900"], name = "file.bin") {
  const fd = new FormData();
  fd.set("file", new File([new Uint8Array(bytes)], name, { type }));
  fd.set("purpose", purpose);
  fd.set("width", dims[0]);
  fd.set("height", dims[1]);
  return fd;
}
const post = (fd: FormData, cookie = admin) => upload(new Request("http://localhost/api/admin/site-media", { method: "POST", body: fd, headers: { cookie } }), ctx());
const json = async (res: Response) => (await res.json()) as { success: boolean; data: any; error?: { message: string } };

describe("POST /api/admin/site-media", () => {
  it.each([
    [PNG, "image/png", "image", "image"],
    [JPG, "image/jpeg", "image", "image"],
    [MP4, "video/mp4", "video", "video"],
    [WEBM, "video/webm", "video", "video"],
  ])("accepts a real %#", async (bytes, type, purpose, kind) => {
    const res = await post(form(bytes as Buffer, type as string, purpose as string));
    const body = await json(res);
    expect(res.status).toBe(200);
    expect(body.data).toMatchObject({ kind, width: 1600, height: 900, bytes: (bytes as Buffer).length });
    expect(body.data.url).toMatch(/^\/api\/site-media\/[0-9a-f-]+\.(png|jpg|mp4|webm)$/);
  });

  it("rejects a GIF and a text file renamed to .png, naming the formats", async () => {
    for (const [bytes, type] of [[GIF, "image/gif"], [Buffer.from("not an image at all"), "image/png"]] as const) {
      const res = await post(form(bytes, type, "image"));
      expect(res.status).toBe(400);
      expect((await json(res)).error?.message).toContain("JPG، PNG، WebP یا AVIF");
    }
  });

  it("enforces 8 MB images and 20 MB videos with Persian messages", async () => {
    const bigImage = Buffer.concat([PNG, Buffer.alloc(9 * 1024 * 1024)]);
    const r1 = await post(form(bigImage, "image/png", "image"));
    expect(r1.status).toBe(413);
    expect((await json(r1)).error?.message).toContain("۸ مگابایت");
    const bigVideo = Buffer.concat([MP4, Buffer.alloc(21 * 1024 * 1024)]);
    const r2 = await post(form(bigVideo, "video/mp4", "video"));
    expect(r2.status).toBe(413);
    expect((await json(r2)).error?.message).toContain("۲۰ مگابایت");
  });

  it("rejects dimensions outside 1–10000 and non-admins", async () => {
    expect((await post(form(PNG, "image/png", "image", ["0", "10"]))).status).toBe(400);
    expect((await post(form(PNG, "image/png", "image", ["10001", "10"]))).status).toBe(400);
    expect((await post(form(PNG, "image/png", "image"), retail)).status).toBe(403);
  });
});

describe("GET /api/site-media/[filename]", () => {
  it("serves whole files and byte ranges (206/416), immutable and nosniff", async () => {
    const { data } = await json(await post(form(MP4, "video/mp4", "video")));
    const filename = data.url.split("/").pop();
    const get = (range?: string) => serve(new Request(`http://localhost${data.url}`, { headers: range ? { range } : {} }), { params: Promise.resolve({ filename }) });

    const full = await get();
    expect(full.status).toBe(200);
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(full.headers.get("content-type")).toBe("video/mp4");
    expect(full.headers.get("x-content-type-options")).toBe("nosniff");
    expect(full.headers.get("cache-control")).toContain("immutable");
    expect(full.headers.get("access-control-allow-origin")).toBeNull();

    const part = await get("bytes=0-1");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 0-1/${MP4.length}`);
    expect(Buffer.from(await part.arrayBuffer())).toEqual(MP4.subarray(0, 2));

    const suffix = await get("bytes=-4");
    expect(suffix.status).toBe(206);
    expect(Buffer.from(await suffix.arrayBuffer())).toEqual(MP4.subarray(MP4.length - 4));

    expect((await get(`bytes=${MP4.length + 10}-`)).status).toBe(416);
  });

  it("404s for names outside the pattern and for missing files", async () => {
    const get = (filename: string) => serve(getRequest(`http://localhost/api/site-media/${filename}`), { params: Promise.resolve({ filename }) });
    expect((await get("..%2F..%2Fetc%2Fpasswd")).status).toBe(404);
    expect((await get("abc.html")).status).toBe(404);
    expect((await get("0000-0000.png")).status).toBe(404);
  });
});
