import { afterEach, expect, it, vi } from "vitest";
import { writeFile } from "node:fs/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createGrant } from "@/lib/mcp/access";
import { scopes } from "@/lib/mcp/schemas";
import { layoutSchema } from "@/lib/site-layout/schema";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";
import { prisma } from "@/lib/prisma";
import { mcpFixture } from "../helpers/mcp";

afterEach(() => vi.unstubAllEnvs());
it.skipIf(!process.env.MCP_BROWSER_ORIGIN || !process.env.MCP_BROWSER_STATE)("prepares an unpublished banner through the compiled MCP endpoint", async () => {
  const origin = process.env.MCP_BROWSER_ORIGIN!;
  const stateFile = process.env.MCP_BROWSER_STATE!;
  const { admin, retail } = await mcpFixture();
  vi.stubEnv("APP_BASE_URL", origin);
  const { token } = await createGrant(admin.id, { label: "compiled browser trial", scopes: [...scopes] });
  const client = new Client({ name: "browser-acceptance", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`), { authProvider: { token: async () => token } }));
  try {
    const upload = await client.callTool({ name: "media_upload", arguments: {
      operationId: crypto.randomUUID(), purpose: "image", mimeType: "image/png", width: 1, height: 1,
      dataBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    } });
    expect(upload.isError).not.toBe(true);
    const media = (upload.structuredContent as { data: { url: string } }).data;
    const data = layoutSchema.parse({ ...DEFAULT_HOME_LAYOUT, content: [...DEFAULT_HOME_LAYOUT.content, {
      type: "Banners", props: { id: "compiled-trial-banner", items: [{ id: "compiled-trial-image", media: { url: media.url, kind: "image", width: 1, height: 1 },
        alt: "تصویر آزمایشی اتصال", headline: "بنر آزمایشی اتصال", textPosition: "center", ctaLabel: "بررسی اتصال", href: "/shop" }] },
    }] });
    const save = await client.callTool({ name: "content_save_draft", arguments: { key: "home", expectedRev: 0, operationId: crypto.randomUUID(), data } });
    expect(save.isError).not.toBe(true);
    const oldest = await prisma.siteLayoutVersion.findFirstOrThrow({ orderBy: { id: "asc" } });
    await writeFile(stateFile, JSON.stringify({ origin, token, customerId: retail.id, restoreVersionId: oldest.id, mediaUrl: media.url, expectedRev: 1 }), { mode: 0o600 });
  } finally { await client.close(); }
});
