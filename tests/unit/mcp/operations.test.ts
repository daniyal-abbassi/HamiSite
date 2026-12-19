import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createGrant, authorize } from "@/lib/mcp/access";
import { runMutation } from "@/lib/mcp/operations";
import { prisma } from "@/lib/prisma";
import { mcpFixture } from "../../helpers/mcp";

afterEach(() => vi.unstubAllEnvs());
async function writer() {
  const { admin } = await mcpFixture();
  const { token } = await createGrant(admin.id, { label: "writer", scopes: ["content:read", "content:draft"] });
  return authorize(new Request("http://localhost/api/mcp", { headers: { authorization: `Bearer ${token}` } }));
}

describe("MCP atomic effects and replay", () => {
  it("serializes concurrent delivery into one effect and one durable result", async () => {
    const access = await writer();
    const operationId = randomUUID();
    let executions = 0;
    const work = () => runMutation(access, "content_save_draft", { operationId, key: "home", expectedRev: 0 }, "home", async () => {
      executions++;
      return { draftRev: 1 };
    });
    expect(await Promise.all([work(), work()])).toEqual([{ draftRev: 1 }, { draftRev: 1 }]);
    expect(executions).toBe(1);
    expect(await prisma.mcpOperation.count()).toBe(1);
    expect(await prisma.mcpAuditEvent.count({ where: { operationId } })).toBe(2);
    await expect(runMutation(access, "content_save_draft", { operationId, key: "home", expectedRev: 2 }, "home", async () => ({})))
      .rejects.toMatchObject({ code: "OPERATION_ID_REUSED" });
  });

  it("rolls back effects and receipts on failure while recording a safe rejection", async () => {
    const access = await writer();
    const operationId = randomUUID();
    await expect(runMutation(access, "content_save_draft", { operationId }, "home", async (tx) => {
      await tx.user.update({ where: { id: access.actorId }, data: { firstName: "should roll back" } });
      throw new Error("must not leak this exception");
    })).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: access.actorId } })).firstName).toBeNull();
    expect(await prisma.mcpOperation.count()).toBe(0);
    const event = await prisma.mcpAuditEvent.findFirstOrThrow({ where: { operationId } });
    expect(event.outcome).toBe("REJECTED");
    expect(JSON.stringify(event)).not.toContain("must not leak");
  });

  it("never reexecutes after receipt expiry or authority revocation", async () => {
    const access = await writer();
    const operationId = randomUUID();
    const args = { operationId };
    await runMutation(access, "content_save_draft", args, "home", async () => ({ draftRev: 1 }));
    await prisma.mcpOperation.updateMany({ data: { resultExpiresAt: new Date(0) } });
    const work = vi.fn(async () => ({}));
    await expect(runMutation(access, "content_save_draft", args, "home", work)).rejects.toMatchObject({ code: "RESULT_EXPIRED" });
    await prisma.mcpGrant.update({ where: { id: access.grant.id }, data: { revokedAt: new Date() } });
    await expect(runMutation(access, "content_save_draft", args, "home", work)).rejects.toMatchObject({ status: 401 });
    expect(work).not.toHaveBeenCalled();
  });
  it("rolls back a committed candidate effect when the durable audit insert fails", async () => {
    const access = await writer();
    const operationId = randomUUID();
    await prisma.$executeRawUnsafe(`CREATE FUNCTION mcp_test_reject_success() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.tool = 'content_save_draft' AND NEW.outcome = 'SUCCEEDED' THEN
          RAISE EXCEPTION 'injected MCP audit failure';
        END IF;
        RETURN NEW;
      END $$`);
    try {
      await prisma.$executeRawUnsafe(`CREATE TRIGGER mcp_test_reject_success BEFORE INSERT ON mcp_audit_events
        FOR EACH ROW EXECUTE FUNCTION mcp_test_reject_success()`);
      await expect(runMutation(access, "content_save_draft", { operationId }, "home", async (tx) => {
        await tx.user.update({ where: { id: access.actorId }, data: { firstName: "rollback candidate" } });
        return { draftRev: 1 };
      })).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
      expect((await prisma.user.findUniqueOrThrow({ where: { id: access.actorId } })).firstName).toBeNull();
      expect(await prisma.mcpOperation.count({ where: { operationId } })).toBe(0);
      expect((await prisma.mcpAuditEvent.findFirstOrThrow({ where: { operationId } })).outcome).toBe("REJECTED");
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER IF EXISTS mcp_test_reject_success ON mcp_audit_events");
      await prisma.$executeRawUnsafe("DROP FUNCTION mcp_test_reject_success()");
    }
  });

});
