import { beforeEach } from "vitest";
import { fileURLToPath } from "node:url";
import { resetDb } from "./helpers/db";
import { readEnv, validateTestDatabase } from "../tools/testing/test-database.mjs";

// API fixtures delete table contents before every test, including direct Vitest runs.
// Validate the real database identity before registering that cleanup hook.
const root = fileURLToPath(new URL("../", import.meta.url));
validateTestDatabase(process.env.DATABASE_URL, readEnv(root, ".env").DATABASE_URL);

beforeEach(async () => {
  await resetDb();
});
