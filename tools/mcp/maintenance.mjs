import dotenv from "dotenv";
import { PrismaClient, Prisma } from "@prisma/client";
import path from "node:path";
import { reconcileUpload } from "../../lib/mcp/upload-recovery.mjs";

dotenv.config({ quiet: true });
const args = process.argv.slice(2);
const limit = args.length === 0 ? 100 : args.length === 2 && args[0] === "--limit" && /^[1-9]\d{0,3}$/.test(args[1]) ? Number(args[1]) : 0;
const siteId = process.env.MCP_SITE_ID?.toLowerCase();
const day = 86400000;
const prisma = new PrismaClient();
try {
  if (!limit || limit > 1000 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(siteId ?? "")) throw new Error();
  const now = new Date();
  const report = { recoveredUploads: 0, clearedResults: 0, deletedTombstones: 0, deletedAuditEvents: 0, deletedBuckets: 0 };
  let remaining = limit;
  const pending = await prisma.mcpOperation.findMany({
    where: { state: "PENDING", tool: "media_upload", createdAt: { lt: new Date(now.getTime() - 600000) }, grant: { siteId } },
    orderBy: { createdAt: "asc" }, take: remaining, select: { grantId: true, operationId: true },
  });
  for (const upload of pending) {
    await reconcileUpload(prisma, { ...upload, siteId, mediaDir: path.resolve(process.env.SITE_MEDIA_DIR || "data/uploads/site-media"), recovery: true });
    report.recoveredUploads++;
    remaining--;
  }
  const candidates = await prisma.mcpOperation.findMany({
    where: { grant: { siteId }, state: { not: "PENDING" }, resultExpiresAt: { lte: now }, result: { not: Prisma.DbNull } },
    orderBy: { resultExpiresAt: "asc" }, take: remaining, select: { id: true, grantId: true, operationId: true, grant: { select: { authorizedById: true } } },
  });
  for (const candidate of candidates) {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${candidate.grant.authorizedById} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM mcp_grants WHERE id = ${candidate.grantId}::uuid FOR SHARE`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${candidate.grantId + ":" + candidate.operationId}, 0))`;
      const cleared = await tx.mcpOperation.updateMany({ where: { id: candidate.id, state: { not: "PENDING" }, resultExpiresAt: { lte: now }, result: { not: Prisma.DbNull } }, data: { result: Prisma.DbNull } });
      report.clearedResults += cleared.count;
      remaining -= cleared.count;
    });
  }
  if (remaining > 0) {
    const terminalBefore = new Date(now.getTime() - 90 * day);
    const expired = await prisma.mcpOperation.findMany({
      where: { state: { not: "PENDING" }, retainUntil: { lte: now }, grant: { siteId, OR: [{ revokedAt: { lte: terminalBefore } }, { expiresAt: { lte: terminalBefore } }] } },
      orderBy: { retainUntil: "asc" }, take: remaining, select: { id: true, grantId: true, operationId: true, grant: { select: { authorizedById: true } } },
    });
    for (const candidate of expired) {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${candidate.grant.authorizedById} FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM mcp_grants WHERE id = ${candidate.grantId}::uuid FOR SHARE`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${candidate.grantId + ":" + candidate.operationId}, 0))`;
        const deleted = await tx.mcpOperation.deleteMany({ where: {
          id: candidate.id, state: { not: "PENDING" }, retainUntil: { lte: now },
          grant: { siteId, OR: [{ revokedAt: { lte: terminalBefore } }, { expiresAt: { lte: terminalBefore } }] },
        } });
        report.deletedTombstones += deleted.count;
        remaining -= deleted.count;
      });
    }
  }
  if (remaining > 0) {
    const events = await prisma.mcpAuditEvent.findMany({ where: { createdAt: { lt: new Date(now.getTime() - 180 * day) }, OR: [{ grant: { siteId } }, { grantId: null }] }, orderBy: { createdAt: "asc" }, take: remaining, select: { id: true } });
    const deleted = await prisma.mcpAuditEvent.deleteMany({ where: { id: { in: events.map((row) => row.id) } } });
    report.deletedAuditEvents = deleted.count;
    remaining -= deleted.count;
  }
  if (remaining > 0) {
    const buckets = await prisma.mcpRateBucket.findMany({ where: { key: { startsWith: `${siteId}:` }, expiresAt: { lt: new Date(now.getTime() - 3600000) } }, orderBy: { expiresAt: "asc" }, take: remaining, select: { key: true } });
    report.deletedBuckets = (await prisma.mcpRateBucket.deleteMany({ where: { key: { in: buckets.map((row) => row.key) } } })).count;
  }
  process.stdout.write(JSON.stringify(report) + "\n");
} catch {
  process.stderr.write("MCP maintenance stopped. Verify the site/database and retry; completed bounded actions may already be committed.\n");
  process.exitCode = 1;
} finally { await prisma.$disconnect(); }
