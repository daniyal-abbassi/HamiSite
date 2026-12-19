import { afterEach, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { createGrant, changeGrant } from "@/lib/mcp/access";
import { prisma } from "@/lib/prisma";
import { day } from "@/lib/mcp/schemas";
import { mcpFixture } from "../helpers/mcp";
import { ctx, getRequest, loginAs } from "../helpers/request";

afterEach(() => vi.unstubAllEnvs());
it("offers paginated redacted audit evidence only to authenticated administrators", async () => {
  const { GET } = await import("@/app/api/admin/mcp/audit/route");
  const { admin, retail } = await mcpFixture();
  const issued = await createGrant(admin.id, { label: "audited" });
  await changeGrant(admin.id, issued.grant.id, { revoke: true });
  const url = `http://localhost/api/admin/mcp/audit?grantId=${issued.grant.id}&pageSize=1`;
  expect((await GET(getRequest(url), ctx())).status).toBe(401);
  expect((await GET(getRequest(url, await loginAs(retail)), ctx())).status).toBe(403);
  const result = await GET(getRequest(url, await loginAs(admin)), ctx());
  const body = await result.json();
  expect(body.data).toHaveLength(1);
  expect(body.meta.total).toBe(2);
  expect(body.data[0].actorIdSnapshot).toBe(admin.id);
  expect(JSON.stringify(body)).not.toContain(issued.token);
  vi.stubEnv("MCP_ENABLED", "false");
  expect((await GET(getRequest(url, await loginAs(admin)), ctx())).status).toBe(200);
});

it("runs bounded maintenance without deleting live-grant replay tombstones", async () => {
  const { admin } = await mcpFixture();
  const { grant } = await createGrant(admin.id, { label: "retained" });
  const operation = await prisma.mcpOperation.create({ data: {
    grantId: grant.id, operationId: crypto.randomUUID(), tool: "content_publish", inputDigest: "a".repeat(64),
    state: "SUCCEEDED", result: { versionId: 1 }, completedAt: new Date(Date.now() - 31 * day),
    resultExpiresAt: new Date(0), retainUntil: new Date(0),
  } });
  const output = execFileSync(process.execPath, ["tools/mcp/maintenance.mjs", "--limit", "10"], { env: process.env, encoding: "utf8" });
  expect(JSON.parse(output).clearedResults).toBe(1);
  expect((await prisma.mcpOperation.findUniqueOrThrow({ where: { id: operation.id } })).result).toBeNull();
  expect(await prisma.mcpOperation.count({ where: { id: operation.id } })).toBe(1);
});
