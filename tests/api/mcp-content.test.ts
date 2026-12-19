import { afterEach, expect, it, vi } from "vitest";
import { createGrant } from "@/lib/mcp/access";
import { prisma } from "@/lib/prisma";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";
import { getPublishedLayout, saveDraft } from "@/lib/site-layout/store";
import { mcpFixture, callMcp } from "../helpers/mcp";
import { scopes } from "@/lib/mcp/schemas";
import { layoutSchema } from "@/lib/site-layout/schema";

afterEach(() => vi.unstubAllEnvs());
it("reports a field issue for unavailable media and refuses to save it", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "content writer", scopes: [...scopes] });
  const data = layoutSchema.parse({ ...DEFAULT_HOME_LAYOUT, content: [...DEFAULT_HOME_LAYOUT.content, {
    type: "Image", props: { id: "missing-media", alt: "تصویر آزمایشی", media: { kind: "image", url: `/api/site-media/${crypto.randomUUID()}.png`, width: 800, height: 600 } },
  }] });
  const validation = await callMcp(token, "content_validate", { key: "home", expectedRev: 0, mode: "save", data });
  expect(validation.structuredContent.data.issues.some((issue: { path: string }) => issue.path.endsWith("media.url"))).toBe(true);
  const saved = await callMcp(token, "content_save_draft", { key: "home", expectedRev: 0, operationId: crypto.randomUUID(), data });
  expect(saved.structuredContent.error.code).toBe("VALIDATION_ERROR");
  expect(await prisma.siteLayout.count()).toBe(0);
});
it("keeps drafts private, serializes duplicate publication, rejects stale saves and restores only a draft", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "content writer", scopes: [...scopes] });
  const data = structuredClone(DEFAULT_HOME_LAYOUT);
  data.root.props.title = "پیشنهاد ویژهٔ فارسی";
  const save = await callMcp(token, "content_save_draft", { key: "home", expectedRev: 0, operationId: crypto.randomUUID(), data });
  expect(save.isError).not.toBe(true);
  expect(save.structuredContent.data.draftRev).toBe(1);
  expect((await getPublishedLayout("home")).root.props.title).not.toBe(data.root.props.title);
  const publishedBefore = await prisma.siteLayoutVersion.count({ where: { source: "PUBLISH" } });
  const args = { key: "home", expectedRev: 1, operationId: crypto.randomUUID() };
  const [first, replay] = await Promise.all([callMcp(token, "content_publish", args), callMcp(token, "content_publish", args)]);
  expect(first.isError).not.toBe(true);
  expect(replay.structuredContent.data.versionId).toBe(first.structuredContent.data.versionId);
  expect(await prisma.siteLayoutVersion.count({ where: { source: "PUBLISH" } })).toBe(publishedBefore + 1);
  expect((await getPublishedLayout("home")).root.props.title).toBe(data.root.props.title);
  const stale = await callMcp(token, "content_save_draft", { key: "home", expectedRev: 0, operationId: crypto.randomUUID(), data });
  expect(stale.structuredContent.error.code).toBe("CONFLICT");
  const versions = await callMcp(token, "content_list_versions", { key: "home" });
  expect(JSON.stringify(versions)).not.toContain("createdById");
  const restored = await callMcp(token, "content_restore_draft", { key: "home", versionId: versions.structuredContent.data.versions.at(-1).id, expectedRev: 1, operationId: crypto.randomUUID() });
  expect(restored.isError).not.toBe(true);
  expect(restored.structuredContent.data.draftRev).toBe(2);
  expect((await getPublishedLayout("home")).root.props.title).toBe(data.root.props.title);
  expect(await prisma.mcpAuditEvent.count({ where: { outcome: "SUCCEEDED", operationId: args.operationId } })).toBe(1);
});

it("preserves existing Code sections and rejects unknown fields without echoing private input", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "writer", scopes: [...scopes] });
  const original = structuredClone(DEFAULT_HOME_LAYOUT);
  original.content.push({ type: "Code", props: { id: "owner-code", label: "کد مالک", hidden: false, html: "<p>owner</p>", maxHeight: 480 } } as never);
  await saveDraft("home", 0, original, admin.id);
  const changed = structuredClone(original);
  changed.content.pop();
  const result = await callMcp(token, "content_save_draft", { key: "home", data: changed, expectedRev: 1, operationId: crypto.randomUUID() });
  expect(result.structuredContent.error.code).toBe("UNSUPPORTED_CONTENT");
  const old = await prisma.siteLayoutVersion.findFirstOrThrow({ orderBy: { id: "asc" } });
  const restored = await callMcp(token, "content_restore_draft", { key: "home", versionId: old.id, expectedRev: 1, operationId: crypto.randomUUID() });
  expect(restored.structuredContent.error.code).toBe("UNSUPPORTED_CONTENT");
  const invalid = await callMcp(token, "content_validate", { key: "home", data: { ...original, "must-stay-private": "must-stay-private" }, expectedRev: 1, mode: "save" });
  expect(invalid.isError).toBe(true);
  expect(JSON.stringify(invalid)).not.toContain("must-stay-private");
  expect((await prisma.siteLayout.findUniqueOrThrow({ where: { key: "home" } })).draftRev).toBe(1);
});

it("allows publish-only grants without granting draft edits and keeps empty-page confirmation", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "publisher", scopes: ["content:read", "content:publish"] });
  const empty = { root: { props: { title: "" } }, content: [] };
  await saveDraft("home", 0, empty, admin.id);
  const denied = await callMcp(token, "content_save_draft", { key: "home", expectedRev: 1, data: empty, operationId: crypto.randomUUID() });
  expect(denied.isError).toBe(true);
  const unconfirmed = await callMcp(token, "content_publish", { key: "home", expectedRev: 1, operationId: crypto.randomUUID() });
  expect(unconfirmed.isError).toBe(true);
  const published = await callMcp(token, "content_publish", { key: "home", expectedRev: 1, operationId: crypto.randomUUID(), confirmEmpty: true });
  expect(published.isError).not.toBe(true);
  expect((await getPublishedLayout("home")).content).toEqual([]);
});
