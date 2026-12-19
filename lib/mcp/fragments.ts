import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Access } from "./access";
import { canonical, digest } from "./operations";
import { mcpError, successResult } from "./schemas";

const limit = 512 * 1024;
const cursorSchema = z.object({ offset: z.number().int().min(0), snapshotDigest: z.string().regex(/^[0-9a-f]{64}$/), key: z.literal("home"), view: z.enum(["draft", "published"]) }).strict();
type Snapshot = { data: unknown; fallback: boolean; draftRev: number; publishedVersionId: number | null };

export function contentFragment(access: Access, view: "draft" | "published", snapshot: Snapshot, correlationId: string, cursor?: string) {
  const document = canonical(snapshot.data);
  const snapshotDigest = digest(canonical({ key: "home", view, document, revision: view === "draft" ? snapshot.draftRev : snapshot.publishedVersionId }));
  const sign = (payload: string) => createHmac("sha256", Buffer.from(access.grant.tokenDigest, "hex")).update(`${access.config.siteId}:${payload}`).digest();
  const encode = (offset: number) => {
    const payload = Buffer.from(JSON.stringify({ offset, snapshotDigest, key: "home", view })).toString("base64url");
    return `${payload}.${sign(payload).toString("base64url")}`;
  };
  let offset = 0;
  if (cursor) {
    try {
      if (cursor.length > 2048) throw new Error();
      const parts = cursor.split(".");
      if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) throw new Error();
      const signature = Buffer.from(parts[1], "base64url");
      if (!timingSafeEqual(sign(parts[0]), signature)) throw new Error();
      const parsed = cursorSchema.parse(JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")));
      if (parsed.view !== view) throw new Error();
      if (parsed.snapshotDigest !== snapshotDigest) throw mcpError(409, "CONFLICT");
      offset = parsed.offset;
      if (offset > document.length || (offset > 0 && /[\uD800-\uDBFF]/.test(document[offset - 1]))) throw new Error();
    } catch (error) {
      if (error instanceof Error && "status" in error) throw error;
      throw mcpError(400, "VALIDATION_FAILED");
    }
  }
  let length = Math.min(document.length - offset, 128 * 1024);
  for (;;) {
    let end = offset + length;
    if (end < document.length && /[\uD800-\uDBFF]/.test(document[end - 1])) end++;
    const result = successResult(access.config.siteId, {
      key: "home", view, documentFragment: document.slice(offset, end), snapshotDigest,
      draftRev: snapshot.draftRev, publishedVersionId: snapshot.publishedVersionId, fallback: snapshot.fallback,
      nextCursor: end < document.length ? encode(end) : null,
    }, correlationId);
    if (Buffer.byteLength(JSON.stringify(result)) <= limit) return result;
    if (length <= 1) throw mcpError(413, "PAYLOAD_TOO_LARGE");
    length = Math.max(1, Math.floor(length / 2));
  }
}
