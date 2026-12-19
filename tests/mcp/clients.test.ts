import { afterEach, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createGrant, changeGrant } from "@/lib/mcp/access";
import { scopes } from "@/lib/mcp/schemas";
import { layoutSchema } from "@/lib/site-layout/schema";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";
import { prisma } from "@/lib/prisma";
import { mcpFixture, startMcpHttp } from "../helpers/mcp";

afterEach(() => vi.unstubAllEnvs());
const trial = process.env.RUN_MCP_CLIENT_TRIALS === "1" ? it : it.skip;
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";

async function cli(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("MCP client trial timed out")); }, 150000);
    child.stdout.on("data", (value) => { stdout += String(value); });
    child.stderr.on("data", (value) => { stderr += String(value); });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else {
        let detail = stderr;
        if (!detail) {
          try { detail = String(JSON.parse(stdout).result ?? "Client returned no diagnostic"); }
          catch { detail = "Client returned an unreadable diagnostic"; }
        }
        reject(new Error(`MCP client exited ${code}: ${detail.replaceAll(env.HAMI_MCP_TOKEN ?? "private-token", "<redacted>").slice(-2000)}`));
      }
    });
  });
}

vi.hoisted(() => {
  const { mkdtempSync } = require("node:fs");
  process.env.SITE_MEDIA_DIR = mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "hami-mcp-clients-"));
});

async function workflow(call: (name: string, args: Record<string, unknown>) => Promise<any>, customerId: number, label: string) {
  const invoke = async (name: string, args: Record<string, unknown>) => {
    const result = await call(name, args);
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent?.ok).toBe(true);
    return result.structuredContent.data;
  };
  const media = await invoke("media_upload", { purpose: "image", mimeType: "image/png", width: 1, height: 1, dataBase64: png, operationId: crypto.randomUUID() });
  const data = layoutSchema.parse({ ...DEFAULT_HOME_LAYOUT, root: { props: { title: label } }, content: [...DEFAULT_HOME_LAYOUT.content, {
    type: "Banners", props: { id: "client-banner", items: [{ id: "client-banner-image", media: { url: media.url, kind: "image", width: 1, height: 1 }, alt: "تصویر آزمایشی اتصال", headline: "بنر آزمایشی اتصال", textPosition: "center" }] },
  }] });
  const saved = await invoke("content_save_draft", { key: "home", expectedRev: 0, data, operationId: crypto.randomUUID() });
  const before = await invoke("content_get", { key: "home", view: "published" });
  expect(JSON.parse(before.documentFragment).root.props.title).not.toBe(label);
  const publicationId = crypto.randomUUID();
  const published = await invoke("content_publish", { key: "home", expectedRev: saved.draftRev, operationId: publicationId });
  const replay = await invoke("content_publish", { key: "home", expectedRev: saved.draftRev, operationId: publicationId });
  expect(replay.versionId).toBe(published.versionId);
  const versions = await invoke("content_list_versions", { key: "home" });
  const restored = await invoke("content_restore_draft", { key: "home", expectedRev: saved.draftRev, versionId: versions.versions.at(-1).id, operationId: crypto.randomUUID() });
  await invoke("customers_set_active", { id: customerId, isActive: false, operationId: crypto.randomUUID() });
  expect((await prisma.user.findUniqueOrThrow({ where: { id: customerId } })).isActive).toBe(false);
  await invoke("customers_set_active", { id: customerId, isActive: true, operationId: crypto.randomUUID() });
  const customer = await invoke("customers_get", { id: customerId });
  expect(customer.isActive).toBe(true);
  expect((await prisma.siteLayout.findUniqueOrThrow({ where: { key: "home" } })).draftRev).toBe(restored.draftRev);
  return { versionId: published.versionId, draftRev: restored.draftRev, publicationId, mediaUrl: media.url };
}

trial.each(["http", "stdio"])("Codex executes the content/customer workflow through %s", async (transport) => {
  const { admin, retail } = await mcpFixture();
  const http = await startMcpHttp();
  const { token, grant } = await createGrant(admin.id, { label: `Codex ${transport} trial`, scopes: [...scopes] });
  const directory = await mkdtemp(path.join(tmpdir(), "hami-codex-trial-"));
  const child = spawn("codex", ["app-server", "--disable", "apps", "--log-dir", path.join(directory, "logs")], {
    cwd: directory, stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, HAMI_MCP_TOKEN: token, HAMI_MCP_URL: `${http.origin}/api/mcp`, HAMI_MCP_SITE_ID: process.env.MCP_SITE_ID! },
  });
  let diagnostics = "";
  child.stderr.on("data", (value) => { diagnostics += String(value); });
  let nextId = 0;
  const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  createInterface({ input: child.stdout }).on("line", (line) => {
    let response;
    try { response = JSON.parse(line); } catch { return; }
    const waiter = pending.get(response.id);
    if (waiter) {
      pending.delete(response.id);
      if (response.error) waiter.reject(new Error(`Codex RPC error ${response.error.code}: ${response.error.message}`));
      else waiter.resolve(response.result);
    }
  });
  child.on("exit", () => { for (const waiter of pending.values()) waiter.reject(new Error("Codex trial exited before responding")); });
  const rpc = (method: string, params: unknown) => new Promise<any>((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  try {
    await rpc("initialize", { clientInfo: { name: "hami-compatibility-trial", version: "1" }, capabilities: { experimentalApi: true } });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} }) + "\n");
    const server = transport === "http"
      ? { url: `${http.origin}/api/mcp`, bearer_token_env_var: "HAMI_MCP_TOKEN" }
      : { command: process.execPath, args: [path.resolve("tools/mcp/stdio.mjs")], env_vars: ["HAMI_MCP_TOKEN", "HAMI_MCP_URL", "HAMI_MCP_SITE_ID"] };
    const thread = await rpc("thread/start", { cwd: directory, ephemeral: true, approvalPolicy: "never", config: { mcp_servers: { hami_trial: server } } });
    const status = await rpc("mcpServerStatus/list", { threadId: thread.thread.id, serverName: "hami_trial" });
    expect(JSON.stringify(status)).toContain("content_get");
    const identity = await rpc("mcpServer/tool/call", { threadId: thread.thread.id, server: "hami_trial", tool: "site_info", arguments: {} });
    expect(identity.structuredContent).toMatchObject({ ok: true, siteId: process.env.MCP_SITE_ID });
    const read = await rpc("mcpServer/tool/call", { threadId: thread.thread.id, server: "hami_trial", tool: "content_get", arguments: { key: "home", view: "draft" } });
    expect(read.structuredContent.ok).toBe(true);
    const call = (tool: string, args: Record<string, unknown>) => rpc("mcpServer/tool/call", { threadId: thread.thread.id, server: "hami_trial", tool, arguments: args });
    const receipt = await workflow(call, retail.id, `آزمایش Codex ${transport}`);
    await changeGrant(admin.id, grant.id, { scopes: ["content:read", "customers:read"] });
    const denied = await call("customers_set_active", { id: retail.id, isActive: false, operationId: crypto.randomUUID() }).catch(() => null);
    expect(denied?.structuredContent?.ok ?? false).toBe(false);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: retail.id } })).isActive).toBe(true);
    await changeGrant(admin.id, grant.id, { revoke: true });
    const revoked = await call("site_info", {}).catch(() => null);
    expect(revoked?.structuredContent?.ok ?? false).toBe(false);
    await mkdir("specs/051-website-mcp-server/verification", { recursive: true });
    await writeFile(`specs/051-website-mcp-server/verification/codex-${transport}.json`, JSON.stringify({ client: "Codex 0.179.0 app-server", transport, ...receipt, narrowedWriteDenied: true, liveRevocationDenied: true }, null, 2) + "\n");
    expect(diagnostics).not.toContain(token);
  } finally {
    child.stdin.end(); child.kill("SIGTERM");
    await http.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 120000);

trial.each(["http", "stdio"])("Inspector executes the content/customer workflow through %s", async (transport) => {
  const { admin, retail } = await mcpFixture();
  const http = await startMcpHttp();
  const { token, grant } = await createGrant(admin.id, { label: `Inspector ${transport} trial`, scopes: [...scopes] });
  const directory = await mkdtemp(path.join(tmpdir(), "hami-inspector-trial-"));
  const config = path.join(directory, "mcp.json");
  const entry = transport === "http"
    ? { type: "http", url: `${http.origin}/api/mcp`, headers: { Authorization: `Bearer ${token}` } }
    : { command: process.execPath, args: [path.resolve("tools/mcp/stdio.mjs")], env: { HAMI_MCP_TOKEN: token, HAMI_MCP_URL: `${http.origin}/api/mcp`, HAMI_MCP_SITE_ID: process.env.MCP_SITE_ID! } };
  await writeFile(config, JSON.stringify({ mcpServers: { hami_trial: entry } }), { mode: 0o600 });
  const launcher = path.resolve("node_modules/@modelcontextprotocol/inspector/clients/launcher/build/index.js");
  const call = async (tool: string, args: Record<string, unknown>) => {
    const result = await cli(process.execPath, [launcher, "--cli", "--config", config, "--server", "hami_trial", "--method", "tools/call", "--tool-name", tool,
      ...Object.entries(args).flatMap(([key, value]) => ["--tool-arg", `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`]),
    ], directory, { ...process.env, HAMI_MCP_TOKEN: token });
    expect(result.stderr).not.toContain(token);
    return JSON.parse(result.stdout);
  };
  try {
    const identity = await call("site_info", {});
    expect(identity.structuredContent).toMatchObject({ ok: true, siteId: process.env.MCP_SITE_ID });
    const receipt = await workflow(call, retail.id, `آزمایش Inspector ${transport}`);
    await changeGrant(admin.id, grant.id, { revoke: true });
    const denied = await call("site_info", {}).catch(() => null);
    expect(denied?.structuredContent?.ok ?? false).toBe(false);
    await mkdir("specs/051-website-mcp-server/verification", { recursive: true });
    await writeFile(`specs/051-website-mcp-server/verification/inspector-${transport}.json`, JSON.stringify({ client: "MCP Inspector 2.19.0 CLI", transport, ...receipt, revocationDenied: true }, null, 2) + "\n");
  } finally { await http.close(); await rm(directory, { recursive: true, force: true }); }
}, 180000);

trial.each(["http", "stdio"])("Claude Code executes the content/customer workflow through %s", async (transport) => {
  const { admin, retail } = await mcpFixture();
  const http = await startMcpHttp();
  const { token, grant } = await createGrant(admin.id, { label: `Claude Code ${transport} trial`, scopes: [...scopes] });
  const directory = await mkdtemp(path.join(tmpdir(), "hami-claude-trial-"));
  const config = path.join(directory, "mcp.json");
  const entry = transport === "http"
    ? { type: "http", url: `${http.origin}/api/mcp`, headers: { Authorization: `Bearer ${token}` } }
    : { command: process.execPath, args: [path.resolve("tools/mcp/stdio.mjs")], env: { HAMI_MCP_TOKEN: token, HAMI_MCP_URL: `${http.origin}/api/mcp`, HAMI_MCP_SITE_ID: process.env.MCP_SITE_ID! } };
  await writeFile(config, JSON.stringify({ mcpServers: { hami_trial: entry } }), { mode: 0o600 });
  const marker = `آزمایش Claude Code ${transport}`;
  const data = layoutSchema.parse({ ...DEFAULT_HOME_LAYOUT, root: { props: { title: marker } }, content: [...DEFAULT_HOME_LAYOUT.content, {
    type: "Banners", props: { id: "client-banner", items: [{ id: "client-banner-image", media: { url: "/api/site-media/REPLACE_WITH_UPLOADED_URL.png", kind: "image", width: 1, height: 1 }, alt: "تصویر آزمایشی اتصال", headline: "بنر آزمایشی اتصال", textPosition: "center" }] },
  }] });
  const ids = { upload: crypto.randomUUID(), save: crypto.randomUUID(), publish: crypto.randomUUID(), restore: crypto.randomUUID(), off: crypto.randomUUID(), on: crypto.randomUUID() };
  const prompt = `Run this isolated HAMI MCP integration trial using only hami_trial MCP tools. Do not edit local files. The grant explicitly permits these actions on a disposable test website.
1. Call site_info and content_get (key home, view draft). Verify siteId ${process.env.MCP_SITE_ID} and draftRev 0.
2. Call media_upload with operationId ${ids.upload}, purpose image, mimeType image/png, width 1, height 1, and this exact dataBase64: ${png}
3. Use this exact full layout, replacing only its banner media URL with the URL returned by upload. Call content_save_draft with key home, expectedRev 0, operationId ${ids.save}, data: ${JSON.stringify(data)}
4. Read content_get view published and confirm root title is not ${marker}. Call content_publish key home, expectedRev 1, operationId ${ids.publish}. Repeat precisely the same publish call and verify the same versionId.
5. Call content_list_versions key home. Restore the oldest listed version using content_restore_draft, key home, expectedRev 1, operationId ${ids.restore}. This must create draftRev 2 and leave the published banner live.
6. Call customers_get id ${retail.id}. Set that exact customer's isActive false with operationId ${ids.off}, read and confirm false, then set true with operationId ${ids.on}, read and confirm true.
Finish by returning a short confirmation with versionId and restored draftRev. All content/customer records are synthetic test fixtures.`;
  try {
    const result = await cli("claude", ["-p", prompt, "--mcp-config", config, "--strict-mcp-config", "--tools", "", "--allowedTools", "mcp__hami_trial__*", "--no-session-persistence", "--output-format", "json"], directory, { ...process.env, HAMI_MCP_TOKEN: token });
    expect(result.stderr).not.toContain(token);
    const response = JSON.parse(result.stdout);
    expect(response.is_error, JSON.stringify(response).slice(-2000)).not.toBe(true);
    const layout = await prisma.siteLayout.findUniqueOrThrow({ where: { key: "home" } });
    expect(layout.draftRev).toBe(2);
    const published = await prisma.siteLayoutVersion.findUniqueOrThrow({ where: { id: layout.publishedVersionId! } });
    expect((published.data as typeof data).root.props.title).toBe(marker);
    expect((layout.draft as typeof data).root.props.title).not.toBe(marker);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: retail.id } })).isActive).toBe(true);
    expect(await prisma.mcpOperation.count({ where: { grantId: grant.id, state: "SUCCEEDED" } })).toBe(6);
    await changeGrant(admin.id, grant.id, { revoke: true });
    await mkdir("specs/051-website-mcp-server/verification", { recursive: true });
    await writeFile(`specs/051-website-mcp-server/verification/claude-${transport}.json`, JSON.stringify({ client: "Claude Code 2.1.333", transport, versionId: published.id, restoredDraftRev: layout.draftRev, operationIds: ids, confirmedOperations: 6, customerRestored: true }, null, 2) + "\n");
  } finally { await http.close(); await rm(directory, { recursive: true, force: true }); }
}, 180000);
