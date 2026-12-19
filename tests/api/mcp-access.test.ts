import { afterEach, expect, it, vi } from "vitest";
import { createGrant, changeGrant, authorize } from "@/lib/mcp/access";
import { runMutation } from "@/lib/mcp/operations";
import { prisma } from "@/lib/prisma";
import { mcpFixture } from "../helpers/mcp";

afterEach(() => vi.unstubAllEnvs());
const request = (token: string) => new Request("http://localhost/api/mcp", { headers: { authorization: `Bearer ${token}` } });

it("applies scope narrowing and site/admin changes to previously resolved connections", async () => {
  const { admin } = await mcpFixture();
  const first = await createGrant(admin.id, { label: "writer", scopes: ["content:read", "content:draft"] });
  const second = await createGrant(admin.id, { label: "independent" });
  const access = await authorize(request(first.token));
  await changeGrant(admin.id, first.grant.id, { scopes: ["content:read"] });
  await expect(runMutation(access, "content_save_draft", { operationId: crypto.randomUUID() }, "home", async () => ({})))
    .rejects.toMatchObject({ status: 403 });
  await changeGrant(admin.id, first.grant.id, { revoke: true });
  await expect(authorize(request(first.token))).rejects.toMatchObject({ status: 401 });
  expect((await authorize(request(second.token))).grant.id).toBe(second.grant.id);
  vi.stubEnv("MCP_SITE_ID", crypto.randomUUID());
  await expect(authorize(request(second.token))).rejects.toMatchObject({ status: 401 });
  vi.stubEnv("MCP_SITE_ID", second.grant.siteId);
  await prisma.user.update({ where: { id: admin.id }, data: { role: "AGENT" } });
  await expect(authorize(request(second.token))).rejects.toMatchObject({ status: 401 });
  await prisma.user.update({ where: { id: admin.id }, data: { role: "ADMIN", isActive: false } });
  await expect(authorize(request(second.token))).rejects.toMatchObject({ status: 401 });
});

it("orders a mutation before a concurrent revocation and rejects subsequent replays", async () => {
  const { admin } = await mcpFixture();
  const { token, grant } = await createGrant(admin.id, { label: "writer", scopes: ["content:read", "content:draft"] });
  const access = await authorize(request(token));
  let release!: () => void;
  let entered!: () => void;
  const barrier = new Promise<void>((done) => { release = done; });
  const locked = new Promise<void>((done) => { entered = done; });
  const args = { operationId: crypto.randomUUID() };
  const write = runMutation(access, "content_save_draft", args, "home", async () => {
    entered();
    await barrier;
    return { draftRev: 1 };
  });
  await locked;
  const revoke = changeGrant(admin.id, grant.id, { revoke: true });
  try {
    await vi.waitFor(async () => {
      const waiting = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%mcp_grants%'`;
      expect(Number(waiting[0].count)).toBeGreaterThan(0);
    });
  } finally { release(); }
  expect(await write).toEqual({ draftRev: 1 });
  await revoke;
  const effect = vi.fn(async () => ({}));
  await expect(runMutation(access, "content_save_draft", args, "home", effect)).rejects.toMatchObject({ status: 401 });
  expect(effect).not.toHaveBeenCalled();
});
