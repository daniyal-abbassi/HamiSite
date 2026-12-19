import { afterEach, describe, expect, it, vi } from "vitest";
import { POST, GET } from "@/app/api/mcp/route";
import { createGrant } from "@/lib/mcp/access";
import { mcpFixture } from "../helpers/mcp";
import { prisma } from "@/lib/prisma";

afterEach(() => vi.unstubAllEnvs());
export const message = (token: string, method: string, params?: unknown) => new Request("http://localhost/api/mcp", {
  method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }),
});
export async function body(response: Response) {
  const text = await response.text();
  if (text.startsWith("{")) return JSON.parse(text);
  const data = text.split("\n").find((line) => line.startsWith("data: "));
  if (!data) throw new Error("Expected a JSON-RPC response");
  return JSON.parse(data.slice(6));
}

describe("MCP HTTP boundary", () => {
  it("bounds in-flight requests and releases admission after cancellation", async () => {
    const { admin } = await mcpFixture();
    const { token } = await createGrant(admin.id, { label: "reader" });
    let reading = 0;
    const aborts = Array.from({ length: 5 }, () => new AbortController());
    const pending = aborts.map((abort) => POST(new Request("http://localhost/api/mcp", {
      method: "POST", headers: { authorization: `Bearer ${token}` }, signal: abort.signal,
      body: new ReadableStream({ pull() { reading++; return new Promise(() => {}); } }, { highWaterMark: 0 }), duplex: "half",
    } as RequestInit)));
    try {
      await vi.waitFor(() => expect(reading).toBe(5));
      const busy = await POST(message(token, "tools/list"));
      expect(busy.status).toBe(503);
      expect(busy.headers.get("retry-after")).toBe("1");
    } finally { aborts.forEach((abort) => abort.abort()); await Promise.all(pending); }
    expect((await body(await POST(message(token, "tools/list")))).result.tools.length).toBeGreaterThan(0);
  });
  it("counts denied mutation attempts and records a single redacted rejection", async () => {
    const { admin } = await mcpFixture();
    const { token, grant } = await createGrant(admin.id, { label: "reader" });
    const operationId = crypto.randomUUID();
    const response = await POST(message(token, "tools/call", { name: "content_publish", arguments: { operationId, unexpectedSecret: "must-stay-private" } }));
    expect(response.status).toBe(403);
    const events = await prisma.mcpAuditEvent.findMany({ where: { operationId } });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain("must-stay-private");
    const bucket = await prisma.mcpRateBucket.findFirst({ where: { key: { startsWith: `${grant.siteId}:${grant.id}:write:` } } });
    expect(bucket?.count).toBe(1n);
  });

  it.each(["2025-03-26", "2025-06-18", "2025-11-25", "2026-07-28"])("accepts the selected protocol revision %s", async (version) => {
    const { admin } = await mcpFixture();
    const { token } = await createGrant(admin.id, { label: "protocol reader" });
    const request = message(token, "tools/list", version === "2026-07-28" ? {
      _meta: { "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientCapabilities": {} },
    } : undefined);
    request.headers.set("MCP-Protocol-Version", version);
    if (version === "2026-07-28") request.headers.set("Mcp-Method", "tools/list");
    const result = await body(await POST(request));
    expect(result.error).toBeUndefined();
    expect(result.result.tools.length).toBeGreaterThan(0);
  });

  it("rejects unsupported revisions, malformed JSON and streamed oversize bodies", async () => {
    const { admin } = await mcpFixture();
    const { token } = await createGrant(admin.id, { label: "boundary reader" });
    const request = message(token, "tools/list");
    request.headers.set("MCP-Protocol-Version", "1900-01-01");
    expect((await POST(request)).status).toBe(400);
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    expect((await POST(new Request("http://localhost/api/mcp", { method: "POST", headers, body: "{" }))).status).toBe(400);
    expect((await POST(message(token, "unknown", { padding: "x".repeat(8 * 1024 * 1024) }))).status).toBe(413);
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(29 * 1024 * 1024)); controller.close(); } });
    const huge = new Request("http://localhost/api/mcp", { method: "POST", headers: { ...headers, "content-length": "1" }, body: stream, duplex: "half" } as RequestInit);
    expect((await POST(huge)).status).toBe(413);
  });
  it("is disabled by default, denies cookie-only access, and rejects unsafe origins", async () => {
    vi.stubEnv("MCP_ENABLED", "false");
    expect((await POST(message("bad", "tools/list"))).status).toBe(404);
    const { admin } = await mcpFixture();
    const { token } = await createGrant(admin.id, { label: "reader" });
    const anonymous = message(token, "tools/list"); anonymous.headers.delete("authorization");
    expect((await POST(anonymous)).status).toBe(401);
    const unsafe = message(token, "tools/list"); unsafe.headers.set("origin", "https://evil.example");
    expect((await POST(unsafe)).status).toBe(403);
    expect((await GET()).status).toBe(405);
  });

  it("discovers only implemented permitted tools and serves a real website read", async () => {
    const { admin } = await mcpFixture();
    const { token } = await createGrant(admin.id, { label: "reader" });
    const response = await POST(message(token, "tools/list"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const names = (await body(response)).result.tools.map((tool: { name: string }) => tool.name);
    expect(names).toContain("content_get");
    expect(names).not.toContain("content_publish");
    const data = (await body(await POST(message(token, "tools/call", { name: "site_info", arguments: {} })))).result.structuredContent;
    expect(data.ok).toBe(true);
    expect(data.siteId).toBe(process.env.MCP_SITE_ID);
    const read = (await body(await POST(message(token, "tools/call", { name: "content_get", arguments: { key: "home", view: "draft" } })))).result;
    expect(read.structuredContent.ok).toBe(true);
    expect(JSON.parse(read.structuredContent.data.documentFragment).content).toBeInstanceOf(Array);
    const denied = await body(await POST(message(token, "tools/call", { name: "content_publish", arguments: {} })));
    expect(denied.error || denied.result?.isError).toBeTruthy();
  });
});
