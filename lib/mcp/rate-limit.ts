import { prisma } from "@/lib/prisma";
import { mcpError, tools, type ToolName } from "./schemas";
import type { Access } from "./access";

export async function consumeQuota(access: Access, name: string, mediaBytes = 0) {
  if (!Number.isSafeInteger(mediaBytes) || mediaBytes < 0) throw mcpError(400, "VALIDATION_FAILED");
  const tool = Object.prototype.hasOwnProperty.call(tools, name) ? tools[name as ToolName] : undefined;
  const kind = tool?.mutation ? "write" : "read";
  const now = new Date();
  const minute = Math.floor(now.getTime() / 60000) * 60000;
  const hour = Math.floor(now.getTime() / 3600000) * 3600000;
  const buckets = [
    { owner: access.grant.id, kind, start: minute, duration: 60000, amount: 1n, limit: kind === "write" ? 30n : 60n },
    { owner: "site", kind, start: minute, duration: 60000, amount: 1n, limit: kind === "write" ? 150n : 600n },
  ];
  if (name === "media_upload") {
    buckets.push(
      { owner: access.grant.id, kind: "upload", start: minute, duration: 60000, amount: 1n, limit: 6n },
      { owner: "site", kind: "upload", start: minute, duration: 60000, amount: 1n, limit: 20n },
      { owner: access.grant.id, kind: "bytes", start: hour, duration: 3600000, amount: BigInt(mediaBytes), limit: 128n * 1024n * 1024n },
      { owner: "site", kind: "bytes", start: hour, duration: 3600000, amount: BigInt(mediaBytes), limit: 1024n * 1024n * 1024n },
    );
  }
  // Fixed lock order prevents grant/site bucket inversions across concurrent calls.
  const entries = buckets.map((bucket) => ({ ...bucket, key: `${access.config.siteId}:${bucket.owner}:${bucket.kind}:${bucket.start}` })).sort((a, b) => a.key.localeCompare(b.key));
  const retryAfterSeconds = await prisma.$transaction(async (tx) => {
    let retry = 0;
    for (const bucket of entries) {
      const end = new Date(bucket.start + bucket.duration);
      const rows = await tx.$queryRaw<Array<{ count: bigint }>>`
        INSERT INTO mcp_rate_buckets (key, count, "windowStartedAt", "expiresAt")
        VALUES (${bucket.key}, ${bucket.amount}, ${new Date(bucket.start)}, ${end})
        ON CONFLICT (key) DO UPDATE SET count = mcp_rate_buckets.count + EXCLUDED.count
        RETURNING count
      `;
      if (!rows[0]) throw mcpError(503, "SERVICE_UNAVAILABLE");
      if (rows[0].count > bucket.limit) retry = Math.max(retry, Math.max(1, Math.ceil((end.getTime() - now.getTime()) / 1000)));
    }
    return retry;
  }, { timeout: 10000 });
  // Reject only after commit, so rejected attempts cannot roll back their quota.
  if (retryAfterSeconds) throw mcpError(429, "RATE_LIMITED", { retryAfterSeconds });
}
