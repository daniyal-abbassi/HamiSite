import { expect, it } from "vitest";
import { createMcpHandler, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { tools } from "@/lib/mcp/schemas";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";

it("exposes strict editor-derived schemas and rejects unknown nested document fields", async () => {
  let called = false;
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "schema-test", version: "1" });
    server.registerTool("content_validate", { inputSchema: fromJsonSchema(tools.content_validate.schema) }, async () => {
      called = true; return { content: [] };
    });
    return server;
  });
  try {
    const request = new Request("http://localhost/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "content_validate", arguments: { key: "home", expectedRev: 0, mode: "save", data: { ...DEFAULT_HOME_LAYOUT, unrecognized: "do not strip" } } } }),
    });
    const response = await handler.fetch(request);
    expect(await response.text()).toMatch(/isError|error/);
    expect(called).toBe(false);
  } finally { await handler.close(); }
});
