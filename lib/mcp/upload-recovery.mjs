import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const intentSchema = z.object({
  purpose: z.enum(["image", "poster", "video"]), kind: z.enum(["image", "video"]),
  mimeType: z.string().max(100), extension: z.enum([".jpg", ".png", ".webp", ".avif", ".mp4", ".webm"]),
  width: z.number().int().min(1).max(10000), height: z.number().int().min(1).max(10000),
  bytes: z.number().int().positive().max(20 * 1024 * 1024), sha256: z.string().regex(/^[0-9a-f]{64}$/),
  filename: z.string().regex(new RegExp(`^${uuid}\\.(jpg|png|webp|avif|mp4|webm)$`)),
  stagingFilename: z.string().regex(new RegExp(`^${uuid}\\.part$`)),
}).strict();
const mimeTypes = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".avif": "image/avif", ".mp4": "video/mp4", ".webm": "video/webm" };

async function verified(filename, intent) {
  let file;
  try {
    file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== intent.bytes) return false;
    return createHash("sha256").update(await file.readFile()).digest("hex") === intent.sha256;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  } finally { await file?.close(); }
}

// Used by requests and host maintenance: a thrown commit never authorizes compensation.
export async function reconcileUpload(prisma, { siteId, grantId, operationId, mediaDir, correlationId, recovery = false }) {
  const identity = await prisma.mcpGrant.findUnique({ where: { id: grantId }, select: { authorizedById: true, siteId: true } });
  if (!identity || identity.siteId !== siteId) throw new Error("Upload identity unavailable");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${identity.authorizedById} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM mcp_grants WHERE id = ${grantId}::uuid FOR SHARE`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${grantId + ":" + operationId}, 0))`;
    const operation = await tx.mcpOperation.findUnique({ where: { grantId_operationId: { grantId, operationId } } });
    if (!operation || operation.tool !== "media_upload") throw new Error("Upload receipt unavailable");
    if (operation.state !== "PENDING") return { state: operation.state, result: operation.result };
    if (Buffer.byteLength(JSON.stringify(operation.uploadIntent)) > 2048) throw new Error("Invalid upload intent");
    const intent = intentSchema.parse(operation.uploadIntent);
    const video = intent.purpose === "video";
    if (intent.sha256 !== operation.mediaDigest || intent.bytes !== operation.mediaBytes ||
      intent.stagingFilename !== `${operationId}.part` || !intent.filename.endsWith(intent.extension) ||
      mimeTypes[intent.extension] !== intent.mimeType || (intent.kind === "video") !== video ||
      intent.mimeType.startsWith("video/") !== video || (!video && intent.bytes > 8 * 1024 * 1024)) throw new Error("Invalid upload intent");
    const grant = await tx.mcpGrant.findUniqueOrThrow({ where: { id: grantId }, include: { authorizedBy: { select: { role: true, isActive: true } } } });
    const active = grant.siteId === siteId && !grant.revokedAt && grant.expiresAt > new Date() &&
      grant.authorizedBy.isActive && grant.authorizedBy.role === "ADMIN" && grant.scopes.includes("media:upload") && grant.scopes.includes("content:read");
    const final = path.join(mediaDir, intent.filename);
    const staging = path.join(mediaDir, ".staging", intent.stagingFilename);
    let ready = false;
    if (active) {
      ready = await verified(final, intent);
      if (!ready && await verified(staging, intent)) { await rename(staging, final); ready = true; }
    }
    const result = ready ? { url: `/api/site-media/${intent.filename}`, kind: intent.kind, width: intent.width, height: intent.height, bytes: intent.bytes, sha256: intent.sha256 } : null;
    const now = new Date();
    const state = ready ? "SUCCEEDED" : "FAILED";
    const errorCode = ready ? null : active ? "SERVICE_UNAVAILABLE" : "AUTH_REQUIRED";
    await tx.mcpOperation.update({ where: { id: operation.id }, data: {
      state, ...(result ? { result } : {}), errorCode, completedAt: now,
      resultExpiresAt: new Date(now.getTime() + 30 * 86400000),
    } });
    await tx.mcpAuditEvent.create({ data: {
      id: correlationId ?? randomUUID(), actorUserId: grant.authorizedById, actorIdSnapshot: grant.authorizedById,
      grantId, operationId, tool: "media_upload", target: intent.filename,
      outcome: recovery ? "RECOVERED" : ready ? "SUCCEEDED" : "REJECTED", errorCode,
    } });
    if (!ready) {
      await tx.$queryRaw`SELECT key FROM site_layouts WHERE key = 'home' FOR SHARE`;
      const layouts = await tx.siteLayout.findMany({ select: { draft: true } });
      const versions = await tx.siteLayoutVersion.findMany({ select: { data: true } });
      if (!JSON.stringify([layouts, versions]).includes(`/api/site-media/${intent.filename}`)) {
        for (const filename of [staging, final]) {
          try { await unlink(filename); } catch (error) { if (error.code !== "ENOENT") throw error; }
        }
      }
    }
    return { state, result };
  }, { timeout: 10000 });
}
