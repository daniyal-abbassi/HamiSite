/**
 * Upload type detection by file content (magic bytes), not by name or declared type alone.
 * Shared by catalogue images and homepage section media (spec 049 research R8).
 */

/** Image extension for a declared MIME type, only when the bytes agree. Unchanged from the catalogue route. */
export function extensionFor(type: string, bytes: Buffer): string | null {
  if (type === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return ".jpg";
  if (type === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return ".png";
  if (type === "image/webp" && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return ".webp";
  if (type === "image/avif" && bytes.toString("ascii", 4, 12).includes("ftyp") && bytes.toString("ascii", 8, 16).includes("avif")) return ".avif";
  return null;
}

/** Video extension when the bytes are an MP4 (ISO-BMFF `ftyp`, not AVIF/HEIC) or WebM (EBML). */
export function videoExtensionFor(type: string, bytes: Buffer): string | null {
  const brand = bytes.toString("ascii", 8, 12);
  if (type === "video/mp4" && bytes.toString("ascii", 4, 8) === "ftyp" && !/^(avif|avis|heic|heix|mif1)$/.test(brand)) return ".mp4";
  if (type === "video/webm" && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return ".webm";
  return null;
}

export const MEDIA_CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf",
};
