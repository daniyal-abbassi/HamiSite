import { Role } from "@prisma/client";
import { withAuth } from "@/lib/auth";
import { ApiError, ok } from "@/lib/http";
import { inspectSiteMedia, persistSiteMedia, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from "@/lib/media/site-media";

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
    return ok(await persistSiteMedia(bytes, inspectSiteMedia(bytes, file.type, purpose, width, height)));
  },
  { roles: [Role.ADMIN] },
);
