import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { readEnv, validateTestDatabase } from "./test-database.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
try {
  const testEnv = readEnv(root, ".env.test");
  const url = validateTestDatabase(process.env.DATABASE_URL || testEnv.DATABASE_URL, readEnv(root, ".env").DATABASE_URL);
  const args = process.argv.slice(2);
  const reset = args[0] === "--reset-schema";
  if (reset && args.length !== 1) throw new Error("Test reset does not accept additional arguments.");
  const watch = args[0] === "--watch";
  const binary = reset ? "prisma/build/index.js" : "vitest/vitest.mjs";
  const command = reset ? ["db", "push", "--force-reset", "--accept-data-loss"] : watch ? args.slice(1) : ["run", ...args];
  const r = spawnSync(process.execPath, [path.join(root, "node_modules", binary), ...command], {
    cwd: root, stdio: "inherit",
    env: {
      ...process.env, ...testEnv, DATABASE_URL: url.toString(),
      TELEGRAM_BOT_TOKEN: testEnv.TELEGRAM_BOT_TOKEN || "",
      TELEGRAM_ADMIN_IDS: testEnv.TELEGRAM_ADMIN_IDS || "",
      SMS_IR_API_KEY: testEnv.SMS_IR_API_KEY || "",
      ZARINPAL_MERCHANT_ID: testEnv.ZARINPAL_MERCHANT_ID || "",
    },
  });
  if (r.error) throw r.error;
  process.exitCode = r.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : "Test configuration is invalid");
  process.exitCode = 1;
}
