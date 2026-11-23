import { z } from "zod";
import { ok } from "@/lib/http";
import { layoutRoute, parseBody } from "@/lib/site-layout/route-helpers";
import { publish } from "@/lib/site-layout/store";

const body = z
  .object({ expectedRev: z.number().int().min(0), note: z.string().trim().max(200).optional(), confirmEmpty: z.literal(true).optional() })
  .strict();

/** Publish the current draft in one transaction and revalidate the homepage. */
export const POST = layoutRoute(async (request, { key, user }) => {
  const { expectedRev, note, confirmEmpty } = await parseBody(request, body);
  return ok(await publish(key, expectedRev, user.id, { note, confirmEmpty }));
});
