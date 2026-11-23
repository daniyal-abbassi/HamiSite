/**
 * Structured server logs: one JSON object per line on stdout/stderr, which PM2
 * (`logs/pm2-*.log`) or systemd's journal already keep on the host. Grep by `event`,
 * `errorId` or `userId` to retrace what happened. Never log secrets, cookies or bodies.
 * Set LOG_FILE (e.g. logs/app.log) to also append every line to a file, so local runs
 * survive a crash or a closed terminal.
 */
import { appendFileSync } from "node:fs";

type Level = "info" | "warn" | "error";

function serializeError(error: unknown) {
  if (error instanceof Error) return { name: error.name, message: error.message, stack: error.stack };
  return { message: String(error) };
}

export function log(level: Level, event: string, fields: Record<string, unknown> = {}) {
  const { error, ...rest } = fields;
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    event,
    ...rest,
    ...(error !== undefined ? { error: serializeError(error) } : {}),
  });
  if (process.env.LOG_FILE) {
    try {
      appendFileSync(process.env.LOG_FILE, line + "\n");
    } catch {
      // an unwritable log file must never break the request; stdout still has the line
    }
  }
  if (level === "info") console.log(line);
  else if (level === "warn") console.warn(line);
  else console.error(line);
}

/** Short id returned to the client on a 500 and written to the log, to match a report to its line. */
export const newErrorId = () => crypto.randomUUID().slice(0, 8);
