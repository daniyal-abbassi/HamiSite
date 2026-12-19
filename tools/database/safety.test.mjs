import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

for (const command of ["db:reset", "db:fresh", "db:reset:UNSAFE_missing_baseline", "db:migrate"]) {
  test(`${command} refuses before connecting to any database`, () => {
    const r = spawnSync("npm", ["run", command], { cwd: root, encoding: "utf8", env: { ...process.env, DATABASE_URL: "invalid-database-url" } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /shortcuts are disabled/);
  });
}

for (const production of [false, true]) {
  test(`seed refuses ${production ? "production even with acknowledgement" : "an unacknowledged import"}`, () => {
    const r = spawnSync("npm", ["run", "db:seed"], {
      cwd: root, encoding: "utf8",
      env: { ...process.env, NODE_ENV: production ? "production" : "development", HAMI_ALLOW_DESTRUCTIVE_SEED: production ? "1" : "", DATABASE_URL: "invalid-database-url" },
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Seed refused/);
    assert.doesNotMatch(r.stdout, /Seeding users/);
  });
}
