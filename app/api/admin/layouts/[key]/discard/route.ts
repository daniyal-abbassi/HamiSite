import { z } from "zod";
import { ok } from "@/lib/http";
import { layoutRoute, parseBody } from "@/lib/site-layout/route-helpers";
import { discardDraft } from "@/lib/site-layout/store";

const body = z.object({ expectedRev: z.number().int().min(0) }).strict();

/** Reset the draft to what is published (or the default). */
export const POST = layoutRoute(async (request, { key, user }) => {
  const { expectedRev } = await parseBody(request, body);
  return ok(await discardDraft(key, expectedRev, user.id));
});
