import { vi } from "vitest";
import { seedMinimal } from "./seed";

export const MCP_SITE_ID = "4879894f-b17d-45cd-a4d5-b74a78f1ad32";
export async function mcpFixture() {
  vi.stubEnv("MCP_ENABLED", "true");
  vi.stubEnv("MCP_SITE_ID", MCP_SITE_ID);
  vi.stubEnv("MCP_SITE_NAME", "فروشگاه آزمایشی");
  vi.stubEnv("MCP_ENVIRONMENT", "test");
  vi.stubEnv("APP_BASE_URL", "http://localhost");
  return seedMinimal();
}

export async function callMcp(token: string, name: string, args: Record<string, unknown> = {}) {
  const { POST } = await import("@/app/api/mcp/route");
  const response = await POST(new Request(`${process.env.APP_BASE_URL}/api/mcp`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  }));
  const text = await response.text();
  const json = JSON.parse(text.startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data: "))!.slice(6));
  return json.result ?? { isError: true, structuredContent: { ok: false, error: json.error } };
}

export async function startMcpHttp() {
  const { createServer } = await import("node:http");
  const { POST, GET } = await import("@/app/api/mcp/route");
  const server = createServer(async (request, response) => {
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing test port");
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const headers = new Headers();
      for (const [key, value] of Object.entries(request.headers)) if (value) headers.set(key, Array.isArray(value) ? value.join(",") : value);
      const result = request.method === "POST"
        ? await POST(new Request(`http://127.0.0.1:${address.port}${request.url}`, { method: "POST", headers, body: Buffer.concat(chunks) }))
        : await GET();
      response.writeHead(result.status, Object.fromEntries(result.headers));
      if (result.body) {
        const reader = result.body.getReader();
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
          response.write(next.value);
        }
      }
      response.end();
    } catch { response.writeHead(500); response.end(); }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  const origin = `http://127.0.0.1:${address.port}`;
  vi.stubEnv("APP_BASE_URL", origin);
  return { origin, close: () => new Promise<void>((done, fail) => { server.closeAllConnections(); server.close((error) => error ? fail(error) : done()); }) };
}
