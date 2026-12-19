import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

export function readEnv(root, file) {
  const target = path.join(root, file);
  return fs.existsSync(target) ? dotenv.parse(fs.readFileSync(target)) : {};
}

export function validateTestDatabase(value, developmentUrl) {
  if (!value) throw new Error("Missing test DATABASE_URL. Run npm run test:setup or configure .env.test with a separate test database.");
  const url = new URL(value);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !/(?:^|[_-])test(?:$|[_-])/i.test(name)) {
    throw new Error("Refusing database cleanup: the PostgreSQL database name must contain a separate test segment.");
  }
  const identity = (u) => `${["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ? "loopback" : u.hostname}:${u.port || "5432"}/${decodeURIComponent(u.pathname.slice(1))}`;
  if (developmentUrl && identity(url) === identity(new URL(developmentUrl))) {
    throw new Error("Refusing database cleanup: test and development must use different databases, not just different schemas.");
  }
  return url;
}
