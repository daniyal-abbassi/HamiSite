import { randomUUID } from "node:crypto";
import { mkdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { inspectSiteMedia, SITE_MEDIA_DIR, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from "@/lib/media/site-media";
import { getLayoutSnapshot } from "@/lib/site-layout/store";
import { lockAccess, type Access } from "./access";
import { audit, canonical, digest, lockOperation } from "./operations";
import { day, mcpError } from "./schemas";
import { reconcileUpload } from "./upload-recovery.mjs";

export async function uploadMedia(access: Access, args: Record<string, unknown>) {
  const encoded = String(args.dataBase64);
  const purpose = args.purpose as "image" | "poster" | "video";
  const limit = purpose === "video" ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (encoded.length > Math.ceil(limit / 3) * 4) throw mcpError(413, "PAYLOAD_TOO_LARGE");
  if (encoded.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw mcpError(400, "VALIDATION_FAILED");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64") !== encoded) throw mcpError(400, "VALIDATION_FAILED");
  const media = inspectSiteMedia(bytes, String(args.mimeType), purpose, Number(args.width), Number(args.height));
  const { extension, ...metadata } = media;
  const sha256 = digest(bytes);
  const operationId = String(args.operationId);
  const inputDigest = digest(canonical({ ...metadata, purpose, sha256 }));
  const filename = `${randomUUID()}${extension}`;
  const stagingFilename = `${operationId}.part`;
  const reserved = await prisma.$transaction(async (tx) => {
    const current = await lockAccess(tx, access, "media:upload");
    const previous = await lockOperation(tx, current, operationId);
    if (previous) {
      if (previous.tool !== "media_upload" || previous.inputDigest !== inputDigest) throw mcpError(409, "OPERATION_ID_REUSED");
      if (previous.state === "PENDING") throw mcpError(409, "OPERATION_IN_PROGRESS");
      if (previous.state === "FAILED") throw mcpError(409, "CONFLICT");
      if (!previous.result || !previous.resultExpiresAt || previous.resultExpiresAt <= new Date()) throw mcpError(410, "RESULT_EXPIRED");
      await audit(tx, current, "media_upload", operationId, previous.target, "REPLAYED");
      return previous.result;
    }
    await tx.mcpOperation.create({ data: {
      grantId: current.grant.id, operationId, tool: "media_upload", inputDigest, target: filename,
      state: "PENDING", mediaDigest: sha256, mediaBytes: bytes.length,
      retainUntil: new Date(current.grant.expiresAt.getTime() + 90 * day),
      uploadIntent: { ...metadata, extension, purpose, sha256, filename, stagingFilename },
    } });
    await audit(tx, { ...current, correlationId: undefined }, "media_upload", operationId, filename, "STARTED");
    return null;
  }, { timeout: 10000 });
  if (reserved) return reserved;
  const options = { siteId: access.config.siteId, grantId: access.grant.id, operationId, mediaDir: SITE_MEDIA_DIR, correlationId: access.correlationId };
  try {
    await mkdir(path.join(SITE_MEDIA_DIR, ".staging"), { recursive: true });
    await writeFile(path.join(SITE_MEDIA_DIR, ".staging", stagingFilename), bytes, { flag: "wx" });
  } catch {
    // Reconciliation first establishes committed state before cleaning an operation-owned file.
    await reconcileUpload(prisma, options).catch(() => {});
    throw mcpError(503, "SERVICE_UNAVAILABLE");
  }
  let completed;
  try { completed = await reconcileUpload(prisma, options); }
  catch { completed = await reconcileUpload(prisma, options).catch(() => null); }
  if (!completed || completed.state !== "SUCCEEDED" || !completed.result) throw mcpError(503, "SERVICE_UNAVAILABLE");
  return completed.result;
}

export async function listMedia(access: Access, page = 1, pageSize = 25) {
  const [draft, published] = await Promise.all([getLayoutSnapshot("home", "draft"), getLayoutSnapshot("home", "published")]);
  const refs = new Map<string, Record<string, unknown>>();
  const collect = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(collect); return; }
    const media = value as Record<string, unknown>;
    if (typeof media.url === "string" && /^\/(?:api\/site-media|images|videos)\//.test(media.url) && !media.url.includes("..") && !/[\\?#]/.test(media.url) && (media.kind === "image" || media.kind === "video")) {
      if (!media.url.startsWith("/api/site-media/") || /^[0-9a-f-]+\.(jpg|png|webp|avif|mp4|webm)$/.test(media.url.slice("/api/site-media/".length))) {
        refs.set(media.url, { url: media.url, kind: media.kind, ...(typeof media.width === "number" ? { width: media.width } : {}), ...(typeof media.height === "number" ? { height: media.height } : {}) });
      }
    }
    if (typeof media.poster === "string") collect({ url: media.poster, kind: "image" });
    Object.values(media).forEach(collect);
  };
  collect(draft.data); collect(published.data);
  const items = [];
  for (const media of refs.values()) {
    const url = media.url as string;
    const filename = url.startsWith("/api/site-media/") ? path.join(SITE_MEDIA_DIR, path.basename(url)) : path.join(process.cwd(), "public", url);
    try { if ((await stat(filename)).isFile()) items.push(media); } catch { /* Missing references are not reusable media. */ }
  }
  const offset = (page - 1) * pageSize;
  const selected = items.slice(offset, offset + pageSize + 1);
  if (selected.length <= pageSize) {
    const uploads = await prisma.mcpOperation.findMany({
      where: {
        tool: "media_upload", state: "SUCCEEDED", resultExpiresAt: { gt: new Date() }, grant: { siteId: access.config.siteId },
        result: { not: Prisma.DbNull },
        NOT: items.map((item) => ({ result: { path: ["url"], equals: item.url as string } })),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: Math.max(0, offset - items.length), take: pageSize + 1 - selected.length,
      select: { result: true },
    });
    for (const upload of uploads) {
      const media = upload.result as Record<string, unknown>;
      if (media && typeof media.url === "string") selected.push({ url: media.url, kind: media.kind, width: media.width, height: media.height });
    }
  }
  return { items: selected.slice(0, pageSize), page, pageSize, hasNextPage: selected.length > pageSize };
}
