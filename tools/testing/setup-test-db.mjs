import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { readEnv, validateTestDatabase } from "./test-database.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
let admin;
try {
  const source = readEnv(root, ".env").DATABASE_URL;
  if (!source) throw new Error("Local test setup needs a development DATABASE_URL in .env.");
  const sourceUrl = new URL(source);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(sourceUrl.hostname)) throw new Error("Automatic test setup is restricted to local PostgreSQL.");
  const file = path.join(root, ".env.test");
  const existing = fs.existsSync(file);
  const target = new URL(source);
  target.pathname = "/hami_site_api_test";
  target.searchParams.set("schema", "public");
  const url = validateTestDatabase(existing ? readEnv(root, ".env.test").DATABASE_URL : target.toString(), source);
  if (url.hostname !== sourceUrl.hostname || url.port !== sourceUrl.port) throw new Error("Automatic test setup requires the same local PostgreSQL server as .env.");
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) throw new Error("Test database name has unsupported characters.");
  admin = new PrismaClient({ datasources: { db: { url: source } } });
  const found = await admin.$queryRaw`SELECT 1 FROM pg_database WHERE datname = ${name}`;
  if (!found.length) await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  await admin.$disconnect();
  const r = spawnSync(process.execPath, [path.join(root, "node_modules/prisma/build/index.js"), "db", "push"], {
    cwd: root, stdio: "inherit", env: { ...process.env, DATABASE_URL: url.toString() },
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error("Test schema setup failed; existing .env.test was preserved.");
  if (!existing) fs.writeFileSync(file, `DATABASE_URL=${JSON.stringify(url.toString())}\n`, { flag: "wx", mode: 0o600 });
  console.log(`Local test database ready: ${name}. Development data was not reset. Run npm test.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Test setup failed");
  process.exitCode = 1;
} finally {
  if (admin) await admin.$disconnect();
}
