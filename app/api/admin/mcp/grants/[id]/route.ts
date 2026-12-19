import { Role } from "@prisma/client";
import { withAuth } from "@/lib/auth";
import { ok, readJson } from "@/lib/http";
import { changeGrant } from "@/lib/mcp/access";

export const PATCH = withAuth<{ id: string }>(async (request, { user, params }) => {
  const response = ok(await changeGrant(user.id, params.id, await readJson(request)));
  response.headers.set("Cache-Control", "no-store");
  return response;
}, { roles: [Role.ADMIN] });
