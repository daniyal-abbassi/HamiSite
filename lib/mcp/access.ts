import { z } from "zod";

const environment = z.enum(["development", "test", "staging", "production"]);
const siteId = z.string().uuid().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

function origin(value: string | undefined): string {
  const url = new URL(value ?? "");
  if (
    url.username || url.password || url.search || url.hash || url.hostname.includes("*") || url.pathname !== "/" ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && loopback.has(url.hostname)))
  ) throw new Error("MCP requires an HTTPS origin (loopback HTTP is allowed for development).");
  return url.origin;
}

export function mcpConfig(env: Record<string, string | undefined> = process.env) {
  if (env.MCP_ENABLED !== undefined && !["true", "false"].includes(env.MCP_ENABLED)) {
    throw new Error("MCP_ENABLED must be true or false.");
  }
  if (env.MCP_ENABLED !== "true") return null;
  const id = siteId.parse(env.MCP_SITE_ID).toLowerCase();
  const name = z.string().trim().min(1).max(80).parse(env.MCP_SITE_NAME);
  const mode = environment.parse(env.MCP_ENVIRONMENT);
  const canonicalOrigin = origin(env.APP_BASE_URL);
  if (mode === "production" && new URL(canonicalOrigin).protocol !== "https:") {
    throw new Error("Production MCP requires HTTPS.");
  }
  const allowedOrigins = [canonicalOrigin];
  for (const value of (env.MCP_ALLOWED_ORIGINS ?? "").split(",").filter(Boolean)) {
    const allowed = origin(value.trim());
    if (mode === "production" && new URL(allowed).protocol !== "https:") {
      throw new Error("Production MCP requires HTTPS origins.");
    }
    allowedOrigins.push(allowed);
  }
  return { siteId: id, name, environment: mode, origin: canonicalOrigin, allowedOrigins };
}

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Prisma, type McpGrant } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createGrantSchema, patchGrantSchema, scopeList, day, mcpError, uuid, type Scope } from "./schemas";

export type Access = { grant: McpGrant; actorId: number; correlationId?: string; config: NonNullable<ReturnType<typeof mcpConfig>> };
export const tokenDigest = (token: string) => createHash("sha256").update(token).digest("hex");

export function publicGrant(grant: McpGrant) {
  return {
    id: grant.id, siteId: grant.siteId, label: grant.label, authorizedById: grant.authorizedById,
    scopes: grant.scopes, createdAt: grant.createdAt, expiresAt: grant.expiresAt,
    revokedAt: grant.revokedAt, updatedAt: grant.updatedAt,
  };
}

function enabledConfig() {
  const config = mcpConfig();
  if (!config) throw mcpError(404, "NOT_FOUND");
  return config;
}

function validAuthority(grant: McpGrant | null, author: { isActive: boolean; role: string } | null, site: string) {
  return grant && author?.isActive && author.role === "ADMIN" && grant.siteId === site &&
    !grant.revokedAt && grant.expiresAt.getTime() > Date.now() && scopeList.safeParse(grant.scopes).success;
}

export function requireScope(access: Access, scope?: Scope | null) {
  if (scope && !access.grant.scopes.includes(scope)) throw mcpError(403, "FORBIDDEN");
}

export async function authorize(request: Request): Promise<Access> {
  const config = enabledConfig();
  const match = /^Bearer (hami_mcp_([0-9a-f-]{36})\.[A-Za-z0-9_-]{43})$/.exec(request.headers.get("authorization") ?? "");
  if (!match || !uuid.safeParse(match[2]).success) throw mcpError(401, "AUTH_REQUIRED");
  const grant = await prisma.mcpGrant.findUnique({
    where: { id: match[2] }, include: { authorizedBy: { select: { isActive: true, role: true } } },
  });
  if (!validAuthority(grant, grant?.authorizedBy ?? null, config.siteId)) throw mcpError(401, "AUTH_REQUIRED");
  const expected = Buffer.from(grant!.tokenDigest, "hex");
  const actual = Buffer.from(tokenDigest(match[1]), "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw mcpError(401, "AUTH_REQUIRED");
  return { grant: grant!, actorId: grant!.authorizedById, config };
}

export async function lockAccess(tx: Prisma.TransactionClient, access: Access, scope?: Scope | null): Promise<Access> {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${access.actorId} FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM mcp_grants WHERE id = ${access.grant.id}::uuid FOR SHARE`;
  const author = await tx.user.findUnique({ where: { id: access.actorId }, select: { role: true, isActive: true } });
  const grant = await tx.mcpGrant.findUnique({ where: { id: access.grant.id } });
  if (!validAuthority(grant, author, access.config.siteId) || grant!.authorizedById !== access.actorId) throw mcpError(401, "AUTH_REQUIRED");
  const fresh = { ...access, grant: grant! };
  requireScope(fresh, scope);
  return fresh;
}

async function lockAdmin(tx: Prisma.TransactionClient, actorId: number) {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${actorId} FOR SHARE`;
  const actor = await tx.user.findUnique({ where: { id: actorId }, select: { isActive: true, role: true } });
  if (!actor?.isActive || actor.role !== "ADMIN") throw mcpError(403, "FORBIDDEN");
}

export async function createGrant(actorId: number, input: unknown) {
  const config = enabledConfig();
  const parsed = createGrantSchema.safeParse(input);
  if (!parsed.success) throw mcpError(400, "VALIDATION_FAILED");
  const now = new Date();
  const expiresAt = new Date(parsed.data.expiresAt ?? now.getTime() + 30 * day);
  if (expiresAt.getTime() <= now.getTime() || expiresAt.getTime() > now.getTime() + 90 * day) throw mcpError(400, "VALIDATION_FAILED");
  const id = crypto.randomUUID();
  const token = `hami_mcp_${id}.${randomBytes(32).toString("base64url")}`;
  const grant = await prisma.$transaction(async (tx) => {
    await lockAdmin(tx, actorId);
    const row = await tx.mcpGrant.create({ data: {
      id, siteId: config.siteId, label: parsed.data.label, scopes: parsed.data.scopes,
      authorizedById: actorId, expiresAt, tokenDigest: tokenDigest(token),
    } });
    await tx.mcpAuditEvent.create({ data: {
      actorUserId: actorId, actorIdSnapshot: actorId, grantId: id,
      tool: "grant.create", target: id, outcome: "SUCCEEDED",
    } });
    return row;
  });
  return { grant: publicGrant(grant), token };
}

export async function changeGrant(actorId: number, id: string, input: unknown) {
  const config = enabledConfig();
  if (!uuid.safeParse(id).success) throw mcpError(400, "VALIDATION_FAILED");
  const parsed = patchGrantSchema.safeParse(input);
  if (!parsed.success) throw mcpError(400, "VALIDATION_FAILED");
  return prisma.$transaction(async (tx) => {
    await lockAdmin(tx, actorId);
    await tx.$queryRaw`SELECT id FROM mcp_grants WHERE id = ${id}::uuid FOR UPDATE`;
    const grant = await tx.mcpGrant.findUnique({ where: { id } });
    if (!grant || grant.siteId !== config.siteId) throw mcpError(404, "NOT_FOUND");
    if (grant.revokedAt || grant.expiresAt.getTime() <= Date.now()) throw mcpError(409, "CONFLICT");
    const data = parsed.data;
    if (data.scopes?.some((scope) => !grant.scopes.includes(scope))) throw mcpError(400, "VALIDATION_FAILED");
    const expiresAt = data.expiresAt ? new Date(data.expiresAt) : grant.expiresAt;
    if (expiresAt.getTime() <= Date.now() || expiresAt > grant.expiresAt) throw mcpError(400, "VALIDATION_FAILED");
    const revokedAt = data.revoke ? new Date() : null;
    const updated = await tx.mcpGrant.update({ where: { id }, data: { scopes: data.scopes, expiresAt, ...(revokedAt ? { revokedAt } : {}) } });
    const retainUntil = new Date((revokedAt ?? expiresAt).getTime() + 90 * day);
    await tx.mcpOperation.updateMany({ where: { grantId: id, retainUntil: { lt: retainUntil } }, data: { retainUntil } });
    await tx.mcpAuditEvent.create({ data: {
      actorUserId: actorId, actorIdSnapshot: actorId, grantId: id,
      tool: data.revoke ? "grant.revoke" : "grant.narrow", target: id, outcome: "SUCCEEDED",
    } });
    return publicGrant(updated);
  });
}
