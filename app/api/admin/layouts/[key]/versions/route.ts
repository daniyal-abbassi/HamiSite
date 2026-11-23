import { ok } from "@/lib/http";
import { layoutRoute } from "@/lib/site-layout/route-helpers";
import { listVersions } from "@/lib/site-layout/store";

/** The newest 20 published versions (FR-041). */
export const GET = layoutRoute(async (_request, { key }) => {
  const versions = await listVersions(key);
  return ok(versions.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() })));
});
