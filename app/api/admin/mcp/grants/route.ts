import { Role } from "@prisma/client";
import { z } from "zod";
import { withAuth } from "@/lib/auth";
import { ok, readJson } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { createGrant, mcpConfig, publicGrant } from "@/lib/mcp/access";
import { mcpError } from "@/lib/mcp/schemas";

const pagination = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
}).strict();

export const GET = withAuth(async (request) => {
  const config = mcpConfig();
  if (!config) throw mcpError(404, "NOT_FOUND");
  const parsed = pagination.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) throw mcpError(400, "VALIDATION_FAILED");
  const { page, pageSize } = parsed.data;
  const where = { siteId: config.siteId };
  const [total, grants] = await prisma.$transaction([
    prisma.mcpGrant.count({ where }),
    prisma.mcpGrant.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  const response = ok(grants.map(publicGrant), { page, pageSize, total, hasNextPage: page * pageSize < total });
  response.headers.set("Cache-Control", "no-store");
  return response;
}, { roles: [Role.ADMIN] });

export const POST = withAuth(async (request, { user }) => {
  const response = ok(await createGrant(user.id, await readJson(request)));
  response.headers.set("Cache-Control", "no-store");
  return response;
}, { roles: [Role.ADMIN] });
