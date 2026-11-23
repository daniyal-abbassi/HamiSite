import { z } from "zod";
import { ok } from "@/lib/http";
import { layoutRoute, parseBody } from "@/lib/site-layout/route-helpers";
import { saveDraft } from "@/lib/site-layout/store";

const body = z.object({ expectedRev: z.number().int().min(0), data: z.unknown() }).strict();

/** PUT the whole draft; validated and revision-checked (FR-040/043). */
export const PUT = layoutRoute(async (request, { key, user }) => {
  const { expectedRev, data } = await parseBody(request, body);
  return ok(await saveDraft(key, expectedRev, data, user.id));
});
