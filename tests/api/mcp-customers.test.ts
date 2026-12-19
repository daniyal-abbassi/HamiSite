import { afterEach, expect, it, vi } from "vitest";
import { createGrant } from "@/lib/mcp/access";
import { prisma } from "@/lib/prisma";
import { mcpFixture, callMcp } from "../helpers/mcp";

afterEach(() => vi.unstubAllEnvs());
it("searches exact normalized customer identifiers and exposes only the permitted fields", async () => {
  const { admin, retail } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "support", scopes: ["customers:read", "customers:manage"] });
  await prisma.user.update({ where: { id: retail.id }, data: { firstName: "مشتری فارسی", email: "customer@example.com" } });
  const results = await callMcp(token, "customers_list", { query: "۰۹۱۲۰۰۰۰۱۰۲" });
  expect(results.isError).not.toBe(true);
  expect(results.structuredContent.data.items.map((row: { id: number }) => row.id)).toEqual([retail.id]);
  expect(Object.keys(results.structuredContent.data.items[0]).sort()).toEqual(["id", "firstName", "lastName", "phoneNumber", "email", "role", "city", "shopName", "isActive", "createdAt", "updatedAt"].sort());
  expect((await callMcp(token, "customers_get", { id: admin.id })).structuredContent.error.code).toBe("NOT_FOUND");
  const all = await callMcp(token, "customers_list");
  expect(all.structuredContent.data.items).toHaveLength(2);
  expect(JSON.stringify(all)).not.toContain("passwordHash");
  const none = await callMcp(token, "customers_list", { id: retail.id, query: "other@example.com" });
  expect(none.structuredContent.data.total).toBe(0);
});

it("changes activation only, replays the original receipt and treats repeated desired status as a no-op", async () => {
  const { admin, retail } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "support", scopes: ["customers:read", "customers:manage"] });
  const args = { id: retail.id, isActive: false, operationId: crypto.randomUUID() };
  const changed = await callMcp(token, "customers_set_active", args);
  expect(changed.isError).not.toBe(true);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: retail.id } })).isActive).toBe(false);
  expect((await callMcp(token, "customers_set_active", args)).structuredContent.data).toEqual(changed.structuredContent.data);
  const again = await callMcp(token, "customers_set_active", { ...args, operationId: crypto.randomUUID() });
  expect(again.structuredContent.data.updatedAt).toBe(changed.structuredContent.data.updatedAt);
  expect((await callMcp(token, "customers_set_active", { ...args, id: admin.id, operationId: crypto.randomUUID() })).structuredContent.error.code).toBe("NOT_FOUND");
  expect((await callMcp(token, "customers_set_active", { ...args, role: "ADMIN", operationId: crypto.randomUUID() })).isError).toBe(true);
  const restored = await callMcp(token, "customers_set_active", { ...args, isActive: true, operationId: crypto.randomUUID() });
  expect(restored.structuredContent.data.isActive).toBe(true);
});

it("rechecks the customer role after waiting for a concurrent promotion", async () => {
  const { admin, retail } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "support", scopes: ["customers:read", "customers:manage"] });
  let release!: () => void;
  let entered!: () => void;
  const barrier = new Promise<void>((done) => { release = done; });
  const locked = new Promise<void>((done) => { entered = done; });
  const promotion = prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: retail.id }, data: { role: "AGENT" } });
    entered();
    await barrier;
  });
  await locked;
  const activation = callMcp(token, "customers_set_active", { id: retail.id, isActive: false, operationId: crypto.randomUUID() });
  try {
    await vi.waitFor(async () => {
      const waiting = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%users%'`;
      expect(Number(waiting[0].count)).toBeGreaterThan(0);
    });
  } finally { release(); }
  await promotion;
  expect((await activation).structuredContent.error.code).toBe("NOT_FOUND");
  expect((await prisma.user.findUniqueOrThrow({ where: { id: retail.id } })).isActive).toBe(true);
});
