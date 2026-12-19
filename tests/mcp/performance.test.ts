import { afterEach, expect, it, vi } from "vitest";
import { cpus, totalmem } from "node:os";
import { performance } from "node:perf_hooks";
import { mkdir, writeFile } from "node:fs/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { prisma } from "@/lib/prisma";
import { createGrant } from "@/lib/mcp/access";
import { scopes } from "@/lib/mcp/schemas";
import { DEFAULT_HOME_LAYOUT } from "@/lib/site-layout/defaults";
import { mcpFixture, startMcpHttp } from "../helpers/mcp";

afterEach(() => vi.unstubAllEnvs());
it("keeps five-client reads and writes within the agreed latency bounds with 10000 customers", async () => {
  const { admin } = await mcpFixture();
  const http = await startMcpHttp();
  const prefix = `mcp-perf-${crypto.randomUUID()}-`;
  const clients: Client[] = [];
  const reads: number[] = [];
  const writes: number[] = [];
  try {
    for (let offset = 0; offset < 10000; offset += 500) {
      await prisma.user.createMany({ data: Array.from({ length: 500 }, (_, i) => ({
        username: `${prefix}${offset + i}`, phoneNumber: `+989${String(100000000 + offset + i)}`,
        passwordHash: "disabled-test-account", role: "RETAIL" as const, firstName: `آزمایش ${offset + i}`,
      })) });
    }
    const targets = await prisma.user.findMany({ where: { username: { startsWith: prefix } }, take: 5, select: { id: true } });
    for (let i = 0; i < 5; i++) {
      const { token } = await createGrant(admin.id, { label: `performance ${i}`, scopes: [...scopes] });
      const client = new Client({ name: `performance-${i}`, version: "1" });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${http.origin}/api/mcp`), { authProvider: { token: async () => token } }));
      clients.push(client);
    }
    await Promise.all(clients.map(async (client, i) => {
      for (let n = 0; n < 5; n++) {
        let started = performance.now();
        const read = await client.callTool({ name: "customers_list", arguments: { page: n + 1, pageSize: 25 } });
        expect(read.isError).not.toBe(true);
        reads.push(performance.now() - started);
        started = performance.now();
        const write = await client.callTool({ name: "customers_set_active", arguments: { id: targets[i].id, isActive: n % 2 === 0, operationId: crypto.randomUUID() } });
        expect(write.isError).not.toBe(true);
        writes.push(performance.now() - started);
      }
    }));
    for (const [i, client] of clients.entries()) {
      const data = structuredClone(DEFAULT_HOME_LAYOUT);
      data.root.props.title = `آزمایش کارایی ${i}`;
      const started = performance.now();
      const saved = await client.callTool({ name: "content_save_draft", arguments: { key: "home", expectedRev: i, data, operationId: crypto.randomUUID() } });
      expect(saved.isError).not.toBe(true);
      writes.push(performance.now() - started);
    }
    const p95 = (values: number[]) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
    const report = { customers: 10000, connections: 5, processes: 1, node: process.version,
      cpu: cpus()[0]?.model, logicalCpus: cpus().length, memoryGiB: Math.round(totalmem() / 1024 ** 3),
      reads: reads.length, writes: writes.length, readP95Ms: p95(reads), writeP95Ms: p95(writes), customerPageSize: 25 };
    console.info("MCP_PERFORMANCE", JSON.stringify(report));
    await mkdir("specs/051-website-mcp-server/verification", { recursive: true });
    await writeFile("specs/051-website-mcp-server/verification/performance.json", JSON.stringify(report, null, 2) + "\n");
    expect(report.readP95Ms).toBeLessThanOrEqual(2000);
    expect(report.writeP95Ms).toBeLessThanOrEqual(5000);
  } finally {
    await Promise.allSettled(clients.map((client) => client.close()));
    await http.close();
    await prisma.user.deleteMany({ where: { username: { startsWith: prefix } } });
  }
}, 120000);
