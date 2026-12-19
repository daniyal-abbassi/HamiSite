import { afterEach, expect, it, vi } from "vitest";
import { readFile, writeFile, rename, unlink, mkdir } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Prisma } from "@prisma/client";

vi.hoisted(() => {
  const { mkdtempSync } = require("node:fs");
  process.env.SITE_MEDIA_DIR = mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "hami-mcp-media-"));
});

import { createGrant } from "@/lib/mcp/access";
import { scopes } from "@/lib/mcp/schemas";
import { prisma } from "@/lib/prisma";
import { SITE_MEDIA_DIR } from "@/lib/media/site-media";
import { mcpFixture, callMcp } from "../helpers/mcp";
import { reconcileUpload } from "@/lib/mcp/upload-recovery.mjs";

const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64, 1)]);
const input = () => ({ operationId: crypto.randomUUID(), purpose: "image", mimeType: "image/png", width: 800, height: 600, dataBase64: png.toString("base64") });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("uploads once, returns the original receipt on replay and lists deduplicated media", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "media writer", scopes: [...scopes] });
  const args = input();
  const result = await callMcp(token, "media_upload", args);
  expect(result.isError).not.toBe(true);
  const media = result.structuredContent.data;
  expect(await readFile(path.join(SITE_MEDIA_DIR, media.url.split("/").at(-1)))).toEqual(png);
  expect((await callMcp(token, "media_upload", args)).structuredContent.data).toEqual(media);
  const changed = await callMcp(token, "media_upload", { ...args, width: 801 });
  expect(changed.structuredContent.error.code).toBe("OPERATION_ID_REUSED");
  const listed = await callMcp(token, "media_list", {});
  expect(listed.structuredContent.data.items.filter((item: { url: string }) => item.url === media.url)).toHaveLength(1);
  expect(JSON.stringify(listed)).not.toContain(args.dataBase64);
});

it("rejects malformed or spoofed media before creating an upload intent", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "media writer", scopes: [...scopes] });
  for (const patch of [{ dataBase64: "not base64" }, { dataBase64: "<svg/>" }, { mimeType: "text/html" }, { width: 0 }, { path: "/etc/passwd" }]) {
    expect((await callMcp(token, "media_upload", { ...input(), ...patch })).isError).toBe(true);
  }
  expect(await prisma.mcpOperation.count({ where: { tool: "media_upload" } })).toBe(0);
});

it("preserves the successful file when commit acknowledgment is lost", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "media writer", scopes: [...scopes] });
  const transaction = prisma.$transaction.bind(prisma);
  let interrupted = false;
  vi.spyOn(prisma, "$transaction").mockImplementation((async (...args: Parameters<typeof transaction>) => {
    const result = await (transaction as Function)(...args);
    if (!interrupted && result?.state === "SUCCEEDED") { interrupted = true; throw new Error("lost commit acknowledgment"); }
    return result;
  }) as typeof prisma.$transaction);
  const args = input();
  const result = await callMcp(token, "media_upload", args);
  expect(result.isError).not.toBe(true);
  expect(interrupted).toBe(true);
  const media = result.structuredContent.data;
  expect(await readFile(path.join(SITE_MEDIA_DIR, media.url.split("/").at(-1)))).toEqual(png);
  expect((await callMcp(token, "media_upload", args)).structuredContent.data).toEqual(media);
  expect((await prisma.mcpOperation.findFirstOrThrow({ where: { operationId: args.operationId } })).state).toBe("SUCCEEDED");
});

it("recovers interrupted renames and leaves fresh pending uploads alone", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "media writer", scopes: [...scopes] });
  const args = input();
  const uploaded = await callMcp(token, "media_upload", args);
  const media = uploaded.structuredContent.data;
  await prisma.mcpOperation.updateMany({ where: { operationId: args.operationId }, data: { state: "PENDING", result: Prisma.DbNull, completedAt: null } });
  const maintenance = () => JSON.parse(execFileSync(process.execPath, ["tools/mcp/maintenance.mjs", "--limit", "10"], { env: process.env, encoding: "utf8" }));
  expect(maintenance().recoveredUploads).toBe(0);
  await prisma.mcpOperation.updateMany({ where: { operationId: args.operationId }, data: { createdAt: new Date(Date.now() - 11 * 60000) } });
  expect(maintenance().recoveredUploads).toBe(1);
  expect((await prisma.mcpOperation.findFirstOrThrow({ where: { operationId: args.operationId } })).state).toBe("SUCCEEDED");
  expect(await readFile(path.join(SITE_MEDIA_DIR, media.url.split("/").at(-1)))).toEqual(png);
  expect(maintenance().recoveredUploads).toBe(0);
  expect(await prisma.mcpAuditEvent.count({ where: { operationId: args.operationId, outcome: "RECOVERED" } })).toBe(1);
});

it("does not finalize an interrupted upload for a revoked grant", async () => {
  const { admin } = await mcpFixture();
  const { token, grant } = await createGrant(admin.id, { label: "media writer", scopes: [...scopes] });
  const args = input();
  const uploaded = await callMcp(token, "media_upload", args);
  const filename = uploaded.structuredContent.data.url.split("/").at(-1);
  await prisma.mcpOperation.updateMany({ where: { operationId: args.operationId }, data: { state: "PENDING", result: Prisma.DbNull, completedAt: null, createdAt: new Date(0) } });
  await prisma.mcpGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
  execFileSync(process.execPath, ["tools/mcp/maintenance.mjs"], { env: process.env, encoding: "utf8" });
  expect((await prisma.mcpOperation.findFirstOrThrow({ where: { operationId: args.operationId } })).state).toBe("FAILED");
  await expect(readFile(path.join(SITE_MEDIA_DIR, filename))).rejects.toMatchObject({ code: "ENOENT" });
});

it("enforces decoded image/video boundaries through HTTP before filesystem writes", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "media boundaries", scopes: [...scopes] });
  for (const [purpose, mimeType, max] of [["image", "image/png", 8 * 1024 * 1024], ["video", "video/mp4", 20 * 1024 * 1024]] as const) {
    const bytes = Buffer.alloc(max);
    (purpose === "image" ? png : Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109])).copy(bytes);
    const result = await callMcp(token, "media_upload", { ...input(), purpose, mimeType, dataBase64: bytes.toString("base64") });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent.data.bytes).toBe(max);
    const oversized = await callMcp(token, "media_upload", { ...input(), purpose, mimeType, dataBase64: Buffer.concat([bytes, Buffer.from([0])]).toString("base64") });
    expect(oversized.isError).toBe(true);
  }
  expect(await prisma.mcpOperation.count({ where: { state: "SUCCEEDED" } })).toBe(2);
}, 60000);

it("returns no success reference when storage is unavailable", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "storage failure", scopes: [...scopes] });
  const staging = path.join(SITE_MEDIA_DIR, ".staging");
  const backup = path.join(SITE_MEDIA_DIR, ".staging-test-backup");
  await mkdir(staging, { recursive: true });
  await rename(staging, backup);
  try {
    await writeFile(staging, "blocked staging path");
    const result = await callMcp(token, "media_upload", input());
    expect(result.isError).toBe(true);
    expect(result.structuredContent.error.code).toBe("SERVICE_UNAVAILABLE");
    expect(await prisma.mcpOperation.count({ where: { state: "SUCCEEDED" } })).toBe(0);
  } finally { await unlink(staging); await rename(backup, staging); }
});

it("serializes concurrent recovery into a single recovered outcome", async () => {
  const { admin } = await mcpFixture();
  const { token, grant } = await createGrant(admin.id, { label: "recovery race", scopes: [...scopes] });
  const args = input();
  expect((await callMcp(token, "media_upload", args)).isError).not.toBe(true);
  await prisma.mcpOperation.updateMany({ where: { operationId: args.operationId }, data: { state: "PENDING", result: Prisma.DbNull, completedAt: null } });
  const options = { siteId: grant.siteId, grantId: grant.id, operationId: args.operationId, mediaDir: SITE_MEDIA_DIR, recovery: true };
  const results = await Promise.all([reconcileUpload(prisma, options), reconcileUpload(prisma, options)]);
  expect(results.every((result) => result.state === "SUCCEEDED")).toBe(true);
  expect(await prisma.mcpAuditEvent.count({ where: { operationId: args.operationId, outcome: "RECOVERED" } })).toBe(1);
});
