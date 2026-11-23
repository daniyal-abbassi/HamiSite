import { z } from "zod";
import { ok } from "@/lib/http";
import { layoutRoute, parseBody } from "@/lib/site-layout/route-helpers";
import { layoutSchema } from "@/lib/site-layout/schema";
import { loadLookup } from "@/lib/site-layout/store";
import { validateLayout } from "@/lib/site-layout/validate";

const body = z.object({ data: z.unknown(), mode: z.enum(["save", "publish"]) }).strict();

/** Dry-run validation; writes nothing. */
export const POST = layoutRoute(async (request) => {
  const { data, mode } = await parseBody(request, body);
  const parsed = layoutSchema.safeParse(data);
  if (!parsed.success) {
    return ok({ issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })), warnings: [] });
  }
  return ok(validateLayout(parsed.data, mode, await loadLookup()));
});
