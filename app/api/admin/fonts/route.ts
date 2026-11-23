import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Role } from "@prisma/client";
import * as fontkit from "fontkit";
import { withAuth } from "@/lib/auth";
import { ApiError, ok } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { MAX_FONT_BYTES, SITE_FONT_DIR } from "@/lib/media/site-media";
import { BUILTIN_FONTS, FAMILY_RE } from "@/lib/site-layout/fonts";

/** Core Persian letters every uploaded font must cover (spec 049 FR-062, research R4). */
const PERSIAN_LETTERS = "ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

const FORMAT_BY_TYPE: Record<string, { ext: string; format: string }> = {
  WOFF2: { ext: "woff2", format: "woff2" },
  WOFF: { ext: "woff", format: "woff" },
  TTF: { ext: "ttf", format: "truetype" },
  CFF: { ext: "otf", format: "opentype" },
};

export const GET = withAuth(
  async () => {
    const uploads = await prisma.siteFont.findMany({ orderBy: { createdAt: "desc" } });
    return ok([
      ...BUILTIN_FONTS.map((f) => ({ ref: f.ref, family: f.family, source: f.source, previewUrl: null, hasPersianDigits: true })),
      ...uploads.map((f) => ({
        ref: `upload:${f.id}`,
        family: f.family,
        source: "upload" as const,
        previewUrl: `/api/site-media/${f.fileName}`,
        format: f.format,
        hasPersianDigits: f.hasPersianDigits,
      })),
    ]);
  },
  { roles: [Role.ADMIN] },
);

export const POST = withAuth(
  async (request, { user }) => {
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    const family = String(form?.get("family") ?? "").trim();
    if (!(file instanceof File) || file.size === 0) throw new ApiError(400, "یک فایل فونت انتخاب کنید.");
    if (form?.get("rightsConfirmed") !== "true") throw new ApiError(400, "تأیید کنید که حق استفاده از این فونت در وب را دارید.");
    if (!FAMILY_RE.test(family)) throw new ApiError(400, "نام فونت فقط می‌تواند حروف، عدد، فاصله و خط تیره داشته باشد (حداکثر ۴۰ نویسه).");
    if (file.size > MAX_FONT_BYTES) throw new ApiError(413, "حداکثر حجم فونت ۲ مگابایت است.");

    const bytes = Buffer.from(await file.arrayBuffer());
    let font: fontkit.Font;
    try {
      const created = fontkit.create(bytes);
      if ("fonts" in created) throw new Error("collection"); // .ttc / .dfont: ask for a single font
      font = created as fontkit.Font;
    } catch {
      throw new ApiError(400, "این فایل یک فونت معتبر WOFF2، WOFF، TTF یا OTF نیست.");
    }
    const kind = FORMAT_BY_TYPE[(font as unknown as { type: string }).type];
    if (!kind) throw new ApiError(400, "این فایل یک فونت معتبر WOFF2، WOFF، TTF یا OTF نیست.");
    const has = (ch: string) => font.hasGlyphForCodePoint(ch.codePointAt(0)!);
    if (![...PERSIAN_LETTERS].every(has)) throw new ApiError(400, "این فونت حروف فارسی ندارد.");

    if (await prisma.siteFont.findUnique({ where: { family } })) throw new ApiError(400, "فونتی با این نام از قبل وجود دارد.");
    const fileName = `${randomUUID()}.${kind.ext}`;
    await mkdir(SITE_FONT_DIR, { recursive: true });
    await writeFile(path.join(SITE_FONT_DIR, fileName), bytes, { flag: "wx" });
    const row = await prisma.siteFont.create({
      data: {
        family,
        fileName,
        format: kind.format,
        bytes: bytes.length,
        hasPersianDigits: [...PERSIAN_DIGITS].every(has),
        rightsConfirmedAt: new Date(),
        uploadedById: user.id,
      },
    });
    return ok({ ref: `upload:${row.id}`, family: row.family, hasPersianDigits: row.hasPersianDigits, previewUrl: `/api/site-media/${fileName}` });
  },
  { roles: [Role.ADMIN] },
);
