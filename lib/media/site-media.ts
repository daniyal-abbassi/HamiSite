import path from "node:path";

/** Uploaded section media and fonts (spec 049). Must persist across deploys, like catalogue uploads. */
export const SITE_MEDIA_DIR = path.resolve(process.env.SITE_MEDIA_DIR || path.join(process.cwd(), "data/uploads/site-media"));
export const SITE_FONT_DIR = path.join(SITE_MEDIA_DIR, "fonts");

export const SITE_MEDIA_FILENAME = /^[0-9a-f-]+\.(jpg|png|webp|avif|mp4|webm|woff2|woff|ttf|otf)$/;
export const FONT_EXTENSIONS = new Set(["woff2", "woff", "ttf", "otf"]);

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
export const MAX_FONT_BYTES = 2 * 1024 * 1024;

/** Absolute path for a public filename, or null when it is not one of ours. */
export function siteMediaPath(filename: string): string | null {
  const m = SITE_MEDIA_FILENAME.exec(filename);
  if (!m) return null;
  return path.join(FONT_EXTENSIONS.has(m[1]) ? SITE_FONT_DIR : SITE_MEDIA_DIR, filename);
}
