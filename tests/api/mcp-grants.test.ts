import { afterEach, describe, expect, it, vi } from "vitest";
import { createGrant, changeGrant, authorize, publicGrant } from "@/lib/mcp/access";
import { prisma } from "@/lib/prisma";
import { mcpFixture } from "../helpers/mcp";

const request = (token: string) => new Request("http://localhost/api/mcp", { headers: { authorization: `Bearer ${token}` } });
afterEach(() => vi.unstubAllEnvs());

describe("MCP credential lifecycle", () => {
  it("returns the secret once and persists only its digest with read-only defaults", async () => {
    const { admin } = await mcpFixture();
    const created = await createGrant(admin.id, { label: "reader" });
    expect(created.token).toMatch(/^hami_mcp_/);
    expect(created.grant.scopes).toEqual(["content:read", "customers:read"]);
    const stored = await prisma.mcpGrant.findUniqueOrThrow({ where: { id: created.grant.id } });
    expect(stored.tokenDigest).toHaveLength(64);
    expect(JSON.stringify(publicGrant(stored))).not.toContain(stored.tokenDigest);
    expect(JSON.stringify(stored)).not.toContain(created.token);
    expect((await authorize(request(created.token))).actorId).toBe(admin.id);
  });

  it("rejects dependent scopes, unknown fields, invalid expiry and inactive authors", async () => {
    const { admin, retail } = await mcpFixture();
    for (const input of [{ label: "x", scopes: ["content:publish"] }, { label: "x", extra: true }, { label: "x", expiresAt: "2000-01-01T00:00:00.000Z" }]) {
      await expect(createGrant(admin.id, input)).rejects.toMatchObject({ status: 400 });
    }
    await expect(createGrant(retail.id, { label: "x" })).rejects.toMatchObject({ status: 403 });
  });

  it("enforces narrowing and terminal revocation on already-issued credentials", async () => {
    const { admin } = await mcpFixture();
    const a = await createGrant(admin.id, { label: "first" });
    const b = await createGrant(admin.id, { label: "second" });
    await changeGrant(admin.id, a.grant.id, { scopes: ["content:read"] });
    expect((await authorize(request(a.token))).grant.scopes).toEqual(["content:read"]);
    await expect(changeGrant(admin.id, a.grant.id, { scopes: ["content:read", "customers:read"] })).rejects.toMatchObject({ status: 400 });
    await changeGrant(admin.id, a.grant.id, { revoke: true });
    await expect(authorize(request(a.token))).rejects.toMatchObject({ status: 401 });
    await expect(changeGrant(admin.id, a.grant.id, { scopes: ["content:read"] })).rejects.toMatchObject({ status: 409 });
    expect((await authorize(request(b.token))).grant.id).toBe(b.grant.id);
  });

  it("rejects wrong-site tokens, expiry, altered secrets and author deactivation", async () => {
    const { admin } = await mcpFixture();
    const a = await createGrant(admin.id, { label: "reader" });
    await expect(authorize(request(a.token + "x"))).rejects.toMatchObject({ status: 401 });
    vi.stubEnv("MCP_SITE_ID", "5fe1a2de-6c8c-498d-ac8d-ab4291902988");
    await expect(authorize(request(a.token))).rejects.toMatchObject({ status: 401 });
    vi.stubEnv("MCP_SITE_ID", a.grant.siteId);
    await prisma.user.update({ where: { id: admin.id }, data: { isActive: false } });
    await expect(authorize(request(a.token))).rejects.toMatchObject({ status: 401 });
    await prisma.user.update({ where: { id: admin.id }, data: { isActive: true } });
    await prisma.mcpGrant.update({ where: { id: a.grant.id }, data: { expiresAt: new Date(0) } });
    await expect(authorize(request(a.token))).rejects.toMatchObject({ status: 401 });
  });
});

describe("MCP grant admin HTTP boundary", () => {
  it("rejects anonymous/bearer-only administration and preserves admin session/origin rules", async () => {
    const { POST, GET } = await import("@/app/api/admin/mcp/grants/route");
    const { PATCH } = await import("@/app/api/admin/mcp/grants/[id]/route");
    const { ctx, getRequest, jsonRequest, loginAs } = await import("../helpers/request");
    const { admin, retail } = await mcpFixture();
    const cookie = await loginAs(admin);
    expect((await GET(getRequest("http://localhost/api/admin/mcp/grants"), ctx())).status).toBe(401);
    expect((await POST(jsonRequest("http://localhost/api/admin/mcp/grants", "POST", { label: "x" }, await loginAs(retail)), ctx())).status).toBe(403);
    const badOrigin = jsonRequest("http://localhost/api/admin/mcp/grants", "POST", { label: "x" }, cookie);
    badOrigin.headers.set("origin", "https://untrusted.example");
    expect((await POST(badOrigin, ctx())).status).toBe(403);
    const issued = await POST(jsonRequest("http://localhost/api/admin/mcp/grants", "POST", { label: "reader" }, cookie), ctx());
    expect(issued.status).toBe(200);
    expect(issued.headers.get("cache-control")).toBe("no-store");
    const response = await issued.json();
    const token = response.data.token as string;
    const id = response.data.grant.id as string;
    const bearerOnly = new Request("http://localhost/api/admin/mcp/grants", { headers: { authorization: `Bearer ${token}` } });
    expect((await GET(bearerOnly, ctx())).status).toBe(401);
    const listed = await GET(getRequest("http://localhost/api/admin/mcp/grants", cookie), ctx());
    expect(JSON.stringify(await listed.json())).not.toContain(token);
    expect((await PATCH(jsonRequest(`http://localhost/api/admin/mcp/grants/${id}`, "PATCH", { revoke: true }, cookie), ctx({ id }))).status).toBe(200);
  });
});
