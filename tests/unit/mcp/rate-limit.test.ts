import { afterEach, expect, it, vi } from "vitest";
import { createGrant, authorize } from "@/lib/mcp/access";
import { consumeQuota } from "@/lib/mcp/rate-limit";
import { prisma } from "@/lib/prisma";
import { mcpFixture } from "../../helpers/mcp";

afterEach(() => vi.unstubAllEnvs());
it("persists quota consumption even for rejected attempts", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "reader" });
  const access = await authorize(new Request("http://localhost/api/mcp", { headers: { authorization: `Bearer ${token}` } }));
  for (let i = 0; i < 60; i++) await consumeQuota(access, "site_info");
  await expect(consumeQuota(access, "site_info")).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED" });
  const buckets = await prisma.mcpRateBucket.findMany();
  expect(buckets).toHaveLength(2);
  expect(buckets.every((bucket) => bucket.count === 61n)).toBe(true);
});
