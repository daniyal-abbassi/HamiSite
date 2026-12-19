import { createHash, randomUUID } from "node:crypto";
import { Prisma, type McpAuditOutcome } from "@prisma/client";
import { ApiError } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { lockAccess, requireScope, type Access } from "./access";
import { day, mcpError, tools, uuid, type ToolName } from "./schemas";

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
export const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

export async function audit(tx: Prisma.TransactionClient, access: Access, tool: ToolName, operationId: string | null, target: string | null, outcome: McpAuditOutcome, errorCode?: string) {
  return tx.mcpAuditEvent.create({ data: {
    id: access.correlationId, actorUserId: access.actorId, actorIdSnapshot: access.actorId, grantId: access.grant.id,
    operationId, tool, target: target && /^[A-Za-z0-9._:-]{1,128}$/.test(target) ? target : null,
    outcome, errorCode,
  } });
}

export async function rejectAttempt(access: Access, tool: ToolName, operationId: unknown, target: string | null, error: unknown) {
  const code = error instanceof ApiError ? error.code ?? "VALIDATION_ERROR" : "SERVICE_UNAVAILABLE";
  try {
    await prisma.$transaction(async (tx) => {
      if (access.correlationId && await tx.mcpAuditEvent.findUnique({ where: { id: access.correlationId }, select: { id: true } })) return;
      await audit(tx, access, tool, uuid.safeParse(operationId).success ? String(operationId) : null, target, "REJECTED", code);
    });
  } catch {
    log("error", "mcp.audit_unavailable", { correlationId: randomUUID(), tool });
  }
}

export async function lockOperation(tx: Prisma.TransactionClient, access: Access, operationId: string) {
  // Serialize missing rows too, before the unique receipt exists.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${access.grant.id + ":" + operationId}, 0))`;
  return tx.mcpOperation.findUnique({ where: { grantId_operationId: { grantId: access.grant.id, operationId } } });
}

export async function runMutation(
  access: Access, tool: ToolName, args: Record<string, unknown>, target: string | null,
  work: (tx: Prisma.TransactionClient, current: Access) => Promise<object>,
) {
  if (!tools[tool].mutation || !uuid.safeParse(args.operationId).success) throw mcpError(400, "VALIDATION_FAILED");
  const operationId = String(args.operationId);
  const { operationId: _operationId, ...input } = args;
  const inputDigest = digest(canonical(input));
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await lockAccess(tx, access, tools[tool].scope);
      const previous = await lockOperation(tx, current, operationId);
      if (previous) {
        if (previous.tool !== tool || previous.inputDigest !== inputDigest) throw mcpError(409, "OPERATION_ID_REUSED");
        if (previous.state === "PENDING") throw mcpError(409, "OPERATION_IN_PROGRESS");
        if (previous.state === "FAILED") throw mcpError(409, "CONFLICT");
        if (!previous.result || !previous.resultExpiresAt || previous.resultExpiresAt.getTime() <= Date.now()) throw mcpError(410, "RESULT_EXPIRED");
        await audit(tx, current, tool, operationId, previous.target, "REPLAYED");
        return previous.result;
      }
      const result = await work(tx, current);
      const encoded = JSON.stringify(result);
      if (Buffer.byteLength(encoded) > 8 * 1024) throw mcpError(413, "PAYLOAD_TOO_LARGE");
      const receipt = JSON.parse(encoded) as Prisma.InputJsonValue;
      const now = new Date();
      await tx.mcpOperation.create({ data: {
        grantId: current.grant.id, operationId, tool, inputDigest, target,
        state: "SUCCEEDED", result: receipt, completedAt: now,
        resultExpiresAt: new Date(now.getTime() + 30 * day),
        retainUntil: new Date(current.grant.expiresAt.getTime() + 90 * day),
      } });
      await audit(tx, current, tool, operationId, target, "SUCCEEDED");
      return receipt;
    }, { timeout: 10000 });
  } catch (error) {
    await rejectAttempt(access, tool, operationId, target, error);
    throw error instanceof ApiError ? error : mcpError(503, "SERVICE_UNAVAILABLE");
  }
}

export async function operationResult(access: Access, operationId: string) {
  return prisma.$transaction(async (tx) => {
    const current = await lockAccess(tx, access);
    const receipt = await tx.mcpOperation.findUnique({ where: { grantId_operationId: { grantId: current.grant.id, operationId } } });
    if (!receipt || !Object.prototype.hasOwnProperty.call(tools, receipt.tool)) throw mcpError(404, "NOT_FOUND");
    requireScope(current, tools[receipt.tool as ToolName].scope);
    if (receipt.state === "SUCCEEDED" && (!receipt.result || !receipt.resultExpiresAt || receipt.resultExpiresAt.getTime() <= Date.now())) throw mcpError(410, "RESULT_EXPIRED");
    return { operationId, state: receipt.state, tool: receipt.tool, target: receipt.target, result: receipt.result, errorCode: receipt.errorCode };
  }, { timeout: 10000 });
}
