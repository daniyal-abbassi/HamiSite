import { afterEach, expect, it, vi } from "vitest";
import { createGrant, authorize } from "@/lib/mcp/access";
import { contentFragment } from "@/lib/mcp/fragments";
import { layoutSchema } from "@/lib/site-layout/schema";
import { mcpFixture } from "../../helpers/mcp";

afterEach(() => vi.unstubAllEnvs());
it("reconstructs oversized Persian/escaped sections exactly within the full encoded-result budget", async () => {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "reader" });
  const access = await authorize(new Request("http://localhost/api/mcp", { headers: { authorization: `Bearer ${token}` } }));
  const data = layoutSchema.parse({ content: ["a", "b"].map((id) => ({ type: "Code", props: { id, html: 'نام"\\\n😀'.repeat(10000) } })) });
  const snapshot = { data, fallback: false, draftRev: 4, publishedVersionId: null };
  let cursor: string | undefined;
  let joined = "";
  let pages = 0;
  do {
    const result = contentFragment(access, "draft", snapshot, "fixed-correlation", cursor);
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(512 * 1024);
    const chunk = result.structuredContent.data;
    expect(chunk.documentFragment.length).toBeGreaterThan(0);
    joined += chunk.documentFragment;
    expect(chunk.nextCursor).not.toBe(cursor);
    cursor = chunk.nextCursor ?? undefined;
    pages++;
    expect(pages).toBeLessThan(30);
  } while (cursor);
  expect(pages).toBeGreaterThan(1);
  expect(JSON.parse(joined)).toEqual(data);
  const next = contentFragment(access, "draft", snapshot, "fixed-correlation").structuredContent.data.nextCursor!;
  expect(() => contentFragment(access, "draft", { ...snapshot, draftRev: 5 }, "other", next)).toThrow(expect.objectContaining({ code: "CONFLICT" }));
  expect(() => contentFragment(access, "published", snapshot, "other", next)).toThrow();
  expect(() => contentFragment(access, "draft", snapshot, "other", "a" + next.slice(1))).toThrow();
});
