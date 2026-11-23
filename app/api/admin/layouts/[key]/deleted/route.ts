import { ok } from "@/lib/http";
import { layoutRoute } from "@/lib/site-layout/route-helpers";
import { listDeleted } from "@/lib/site-layout/store";

/** Recently deleted sections; rows older than 30 days are purged first (FR-003). */
export const GET = layoutRoute(async (_request, { key }) => {
  const rows = await listDeleted(key);
  return ok(rows.map((r) => ({ ...r, deletedAt: r.deletedAt.toISOString() })));
});
