import { z } from "zod";
import { ok } from "@/lib/http";
import { layoutRoute, parseBody, positiveId } from "@/lib/site-layout/route-helpers";
import { restoreVersion } from "@/lib/site-layout/store";

const body = z.object({ expectedRev: z.number().int().min(0) }).strict();

/** Restore one of the newest 20 versions: it becomes the draft and is published at once. */
export const POST = layoutRoute<{ key: string; id: string }>(async (request, { key, user, params }) => {
  const { expectedRev } = await parseBody(request, body);
  return ok(await restoreVersion(key, positiveId(params.id), expectedRev, user.id));
});
