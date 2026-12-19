import path from "node:path";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { ApiError } from "@/lib/http";
import { extensionFor, videoExtensionFor } from "./sniff";

/** Uploaded section media and fonts (spec 049). Must persist across deploys, like catalogue uploads. */
export const SITE_MEDIA_DIR = path.resolve(process.env.SITE_MEDIA_DIR || path.join(process.cwd(), "data/uploads/site-media"));
export const SITE_FONT_DIR = path.join(SITE_MEDIA_DIR, "fonts");

export const SITE_MEDIA_FILENAME = /^[0-9a-f-]+\.(jpg|png|webp|avif|mp4|webm|woff2|woff|ttf|otf)$/;
export const FONT_EXTENSIONS = new Set(["woff2", "woff", "ttf", "otf"]);

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
export const MAX_FONT_BYTES = 2 * 1024 * 1024;

export function inspectSiteMedia(bytes: Buffer, mimeType: string, purpose: "image" | "poster" | "video", width: number, height: number) {
  if (![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= 10000)) throw new ApiError(400, "ابعاد رسانه معتبر نیست.");
  if (!bytes.length) throw new ApiError(400, "یک فایل انتخاب کنید.");
  const isVideo = purpose === "video";
  if (bytes.length > (isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)) throw new ApiError(413, isVideo ? "حداکثر حجم ویدیو ۲۰ مگابایت است." : "حداکثر حجم تصویر ۸ مگابایت است.");
  const extension = isVideo ? videoExtensionFor(mimeType, bytes) : extensionFor(mimeType, bytes);
  if (!extension) throw new ApiError(400, `فرمت فایل باید ${isVideo ? "MP4 یا WebM" : "JPG، PNG، WebP یا AVIF"} باشد.`);
  return { kind: isVideo ? "video" as const : "image" as const, extension, mimeType, width, height, bytes: bytes.length };
}

export async function persistSiteMedia(bytes: Buffer, media: ReturnType<typeof inspectSiteMedia>) {
  const filename = `${randomUUID()}${media.extension}`;
  await mkdir(SITE_MEDIA_DIR, { recursive: true });
  await writeFile(path.join(SITE_MEDIA_DIR, filename), bytes, { flag: "wx" });
  return { url: `/api/site-media/${filename}`, kind: media.kind, width: media.width, height: media.height, bytes: media.bytes };
}

/** Absolute path for a public filename, or null when it is not one of ours. */
export function siteMediaPath(filename: string): string | null {
  const m = SITE_MEDIA_FILENAME.exec(filename);
  if (!m) return null;
  return path.join(FONT_EXTENSIONS.has(m[1]) ? SITE_FONT_DIR : SITE_MEDIA_DIR, filename);
}
