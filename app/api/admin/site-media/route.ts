import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Role } from "@prisma/client";
import { withAuth } from "@/lib/auth";
import { ApiError, ok } from "@/lib/http";
import { extensionFor, videoExtensionFor } from "@/lib/media/sniff";
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, SITE_MEDIA_DIR } from "@/lib/media/site-media";

const IMAGE_FORMATS = "JPG، PNG، WebP یا AVIF";
const VIDEO_FORMATS = "MP4 یا WebM";

function dimension(raw: FormDataEntryValue | null): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 10000) throw new ApiError(400, "ابعاد رسانه معتبر نیست.");
  return n;
}

/**
 * Upload banner / image-section media (spec 049 FR-015/016, contract "Media"). The type is
 * decided by the file's bytes; width/height come from the browser and only feed aspect-ratio.
 */
export const POST = withAuth(
  async (request) => {
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    const purpose = form?.get("purpose");
    if (!(file instanceof File) || file.size === 0) throw new ApiError(400, "یک فایل انتخاب کنید.");
    if (purpose !== "image" && purpose !== "video" && purpose !== "poster") throw new ApiError(400, "نوع رسانه معتبر نیست.");
    const width = dimension(form!.get("width"));
    const height = dimension(form!.get("height"));

    const isVideo = purpose === "video";
    const limit = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (file.size > limit) {
      throw new ApiError(413, isVideo ? "حداکثر حجم ویدیو ۲۰ مگابایت است." : "حداکثر حجم تصویر ۸ مگابایت است.");
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const extension = isVideo ? videoExtensionFor(file.type, bytes) : extensionFor(file.type, bytes);
    if (!extension) throw new ApiError(400, `فرمت فایل باید ${isVideo ? VIDEO_FORMATS : IMAGE_FORMATS} باشد.`);

    const filename = `${randomUUID()}${extension}`;
    await mkdir(SITE_MEDIA_DIR, { recursive: true });
    await writeFile(path.join(SITE_MEDIA_DIR, filename), bytes, { flag: "wx" });
    return ok({ url: `/api/site-media/${filename}`, kind: isVideo ? "video" : "image", width, height, bytes: bytes.length });
  },
  { roles: [Role.ADMIN] },
);
