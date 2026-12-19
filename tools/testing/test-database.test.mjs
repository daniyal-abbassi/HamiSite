import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateTestDatabase } from "./test-database.mjs";

test("accepts a separate named test database", () => {
  assert.equal(validateTestDatabase("postgresql://localhost/hami_site_api_test", "postgresql://localhost/hami_storefront").pathname, "/hami_site_api_test");
});

for (const value of [undefined, "", "postgresql://localhost/hami_production?schema=test", "postgresql://localhost/contest", "https://localhost/hami_test"]) {
  test(`rejects unsafe or missing test target: ${String(value)}`, () => assert.throws(() => validateTestDatabase(value)));
}

test("rejects the development database even under another schema or loopback alias", () => {
  assert.throws(() => validateTestDatabase("postgresql://localhost:55432/hami_test?schema=test", "postgresql://127.0.0.1:55432/hami_test?schema=public"), /different databases/);
});

test("credentials do not affect database identity", () => {
  assert.throws(() => validateTestDatabase("postgresql://tester:other@localhost/hami_test", "postgresql://owner:secret@localhost/hami_test"), /different databases/);
});

test("the actual schema-reset command refuses an unsafe target before Prisma starts", () => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("./run-tests.mjs", import.meta.url)), "--reset-schema"], {
    encoding: "utf8", env: { ...process.env, DATABASE_URL: "postgresql://localhost/hami_production", HAMI_ALLOW_DB_RESET: "1" },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Refusing database cleanup/);
  assert.doesNotMatch(r.stdout, /Prisma schema|Datasource/);
});
