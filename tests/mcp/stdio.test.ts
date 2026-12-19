import { afterEach, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createGrant, changeGrant } from "@/lib/mcp/access";
import { mcpFixture, startMcpHttp } from "../helpers/mcp";
import { scopes } from "@/lib/mcp/schemas";

vi.hoisted(() => {
  const { mkdtempSync } = require("node:fs");
  process.env.SITE_MEDIA_DIR = mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "hami-mcp-stdio-"));
});

afterEach(() => vi.unstubAllEnvs());
it("preserves access denials across the bridge after a live scope change", async () => {
  const { admin } = await mcpFixture();
  const http = await startMcpHttp();
  const { token, grant } = await createGrant(admin.id, { label: "stdio publisher", scopes: ["content:read", "content:publish"] });
  const transport = new StdioClientTransport({ command: process.execPath, args: [resolve("tools/mcp/stdio.mjs")], stderr: "pipe",
    env: { PATH: process.env.PATH ?? "", HAMI_MCP_URL: `${http.origin}/api/mcp`, HAMI_MCP_TOKEN: token, HAMI_MCP_SITE_ID: process.env.MCP_SITE_ID! } });
  const client = new Client({ name: "scope-change", version: "1" });
  try {
    await client.connect(transport);
    await changeGrant(admin.id, grant.id, { scopes: ["content:read"] });
    const result = await client.callTool({ name: "content_publish", arguments: { key: "home", expectedRev: 0, operationId: crypto.randomUUID() } });
    expect(result.structuredContent).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  } finally { await client.close(); await http.close(); }
});
it.each([
  "http://remote.example/api/mcp", "https://user:password@example.com/api/mcp",
  "https://example.com/api/mcp?token=private", "https://example.com/api/mcp#fragment", "https://example.com/other",
])("rejects unsafe bridge destinations without emitting credentials: %s", (url) => {
  const result = spawnSync(process.execPath, [resolve("tools/mcp/stdio.mjs")], {
    env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH ?? "", HAMI_MCP_URL: url, HAMI_MCP_TOKEN: "private-token", HAMI_MCP_SITE_ID: crypto.randomUUID() },
    encoding: "utf8", timeout: 5000,
  });
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).not.toContain("private-token");
  expect(result.stderr).not.toContain("password");
});
it("forwards real MCP tools through a protocol-only stdio subprocess", async () => {
  const { admin } = await mcpFixture();
  const http = await startMcpHttp();
  const { token } = await createGrant(admin.id, { label: "stdio reader" });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [resolve("tools/mcp/stdio.mjs")], stderr: "pipe",
    env: { PATH: process.env.PATH ?? "", HAMI_MCP_URL: `${http.origin}/api/mcp`, HAMI_MCP_TOKEN: token, HAMI_MCP_SITE_ID: process.env.MCP_SITE_ID! },
  });
  let diagnostics = "";
  transport.stderr?.on("data", (value) => { diagnostics += String(value); });
  const client = new Client({ name: "subprocess-test", version: "1" });
  try {
    await client.connect(transport);
    expect((await client.listTools()).tools.map((tool) => tool.name)).toContain("content_get");
    const result = await client.callTool({ name: "site_info", arguments: {} });
    expect(result.structuredContent).toMatchObject({ siteId: process.env.MCP_SITE_ID });
    expect(diagnostics).not.toContain(token);
  } finally { await client.close(); await http.close(); }
});

it("exits before exposing tools when the expected website identity differs", async () => {
  const { admin } = await mcpFixture();
  const http = await startMcpHttp();
  const { token } = await createGrant(admin.id, { label: "wrong-site test" });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [resolve("tools/mcp/stdio.mjs")], stderr: "pipe",
    env: { PATH: process.env.PATH ?? "", HAMI_MCP_URL: `${http.origin}/api/mcp`, HAMI_MCP_TOKEN: token, HAMI_MCP_SITE_ID: "00000000-0000-4000-8000-000000000001" },
  });
  const client = new Client({ name: "wrong-site-test", version: "1" });
  let diagnostics = "";
  transport.stderr?.on("data", (value) => { diagnostics += String(value); });
  try {
    await expect(client.connect(transport)).rejects.toThrow();
    expect(diagnostics).not.toContain(token);
  } finally { await client.close(); await http.close(); }
});

it("forwards a maximum-size video over stdio with the same HTTP upload limit", async () => {
  const { admin } = await mcpFixture();
  const http = await startMcpHttp();
  const { token } = await createGrant(admin.id, { label: "stdio media boundary", scopes: [...scopes] });
  const transport = new StdioClientTransport({ command: process.execPath, args: [resolve("tools/mcp/stdio.mjs")], stderr: "pipe",
    env: { PATH: process.env.PATH ?? "", HAMI_MCP_URL: `${http.origin}/api/mcp`, HAMI_MCP_TOKEN: token, HAMI_MCP_SITE_ID: process.env.MCP_SITE_ID! } });
  const client = new Client({ name: "stdio-boundary", version: "1" });
  try {
    await client.connect(transport);
    const bytes = Buffer.alloc(20 * 1024 * 1024);
    Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]).copy(bytes);
    const result = await client.callTool({ name: "media_upload", arguments: { operationId: crypto.randomUUID(), purpose: "video", mimeType: "video/mp4", width: 1, height: 1, dataBase64: bytes.toString("base64") } }, { timeout: 60000 });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({ ok: true, data: { bytes: bytes.length, kind: "video" } });
  } finally { await client.close(); await http.close(); }
}, 60000);
