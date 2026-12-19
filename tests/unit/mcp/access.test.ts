import { describe, expect, it } from "vitest";
import { mcpConfig } from "@/lib/mcp/access";

const valid = {
  MCP_ENABLED: "true",
  MCP_SITE_ID: "4879894f-b17d-45cd-a4d5-b74a78f1ad32",
  MCP_SITE_NAME: "Test shop",
  MCP_ENVIRONMENT: "test",
  APP_BASE_URL: "http://127.0.0.1:3000",
};

describe("MCP configuration trust boundary", () => {
  it("is disabled by default without requiring connection settings", () => {
    expect(mcpConfig({})).toBeNull();
    expect(mcpConfig({ MCP_ENABLED: "false" })).toBeNull();
  });

  it("accepts explicit instance identity and exact trusted origins", () => {
    expect(mcpConfig({ ...valid, MCP_ALLOWED_ORIGINS: "https://admin.example.com" }))
      .toMatchObject({ siteId: valid.MCP_SITE_ID, allowedOrigins: [valid.APP_BASE_URL, "https://admin.example.com"] });
  });

  it.each([
    { MCP_ENABLED: "yes" }, { MCP_SITE_ID: "not-an-id" }, { MCP_SITE_NAME: " " },
    { MCP_ENVIRONMENT: "unknown" }, { APP_BASE_URL: "http://shop.example.com" },
    { APP_BASE_URL: "https://user:secret@shop.example.com" },
    { APP_BASE_URL: "https://shop.example.com/path" },
    { APP_BASE_URL: "https://shop.example.com?token=secret" },
    { MCP_ALLOWED_ORIGINS: "*" }, { MCP_ALLOWED_ORIGINS: "https://*.example.com" },
    { MCP_ENVIRONMENT: "production" },
  ])("rejects unsafe enabled configuration: %o", (patch) => {
    expect(() => mcpConfig({ ...valid, ...patch })).toThrow();
  });
});
