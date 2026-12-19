import { Role, McpAuditOutcome, Prisma } from "@prisma/client";
import { z } from "zod";
import { withAuth } from "@/lib/auth";
import { ok } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { mcpError, tools, uuid } from "@/lib/mcp/schemas";

const filters = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  grantId: uuid.optional(), operationId: uuid.optional(),
  tool: z.string().max(80).refine((value) => Object.prototype.hasOwnProperty.call(tools, value) || ["grant.create", "grant.narrow", "grant.revoke"].includes(value)).optional(),
  outcome: z.nativeEnum(McpAuditOutcome).optional(),
  from: z.string().datetime().optional(), to: z.string().datetime().optional(),
}).strict();

export const GET = withAuth(async (request) => {
  const siteId = uuid.safeParse(process.env.MCP_SITE_ID);
  if (!siteId.success) throw mcpError(503, "SERVICE_UNAVAILABLE");
  const parsed = filters.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) throw mcpError(400, "VALIDATION_FAILED");
  const { page, pageSize, grantId, operationId, tool, outcome, from, to } = parsed.data;
  if (from && to && new Date(from) > new Date(to)) throw mcpError(400, "VALIDATION_FAILED");
  const where: Prisma.McpAuditEventWhereInput = {
    OR: [{ grant: { siteId: siteId.data.toLowerCase() } }, { grantId: null }],
    grantId, operationId, tool, outcome,
    ...((from || to) ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
  };
  const [total, events] = await prisma.$transaction([
    prisma.mcpAuditEvent.count({ where }),
    prisma.mcpAuditEvent.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
      select: { id: true, actorIdSnapshot: true, grantId: true, operationId: true, tool: true, target: true, outcome: true, errorCode: true, createdAt: true, grant: { select: { authorizedById: true } } },
    }),
  ]);
  const response = ok(events, { page, pageSize, total, hasNextPage: page * pageSize < total });
  response.headers.set("Cache-Control", "no-store");
  return response;
}, { roles: [Role.ADMIN] });
