import { randomUUID } from "node:crypto";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { ApiError } from "@/lib/http";
import { authorize, mcpConfig, requireScope, type Access } from "@/lib/mcp/access";
import { buildServer } from "@/lib/mcp/server";
import { consumeQuota } from "@/lib/mcp/rate-limit";
import { rejectAttempt } from "@/lib/mcp/operations";
import { mcpError, tools, type ToolName } from "@/lib/mcp/schemas";

export const runtime = "nodejs";
let active = 0;
let uploads = 0;
const maxBytes = 28 * 1024 * 1024;

async function readBody(request: Request, signal: AbortSignal) {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) throw mcpError(413, "PAYLOAD_TOO_LARGE");
  if (!request.body) throw mcpError(400, "VALIDATION_FAILED");
  const reader = request.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      if (signal.aborted) throw mcpError(503, "SERVICE_UNAVAILABLE");
      const next = await reader.read();
      if (signal.aborted) throw mcpError(503, "SERVICE_UNAVAILABLE");
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > maxBytes) { await reader.cancel(); throw mcpError(413, "PAYLOAD_TOO_LARGE"); }
      chunks.push(next.value);
    }
    let body: unknown;
    try { body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))); }
    catch { throw mcpError(400, "VALIDATION_FAILED"); }
    return { body, bytes };
  } finally { signal.removeEventListener("abort", cancel); reader.releaseLock(); }
}

export async function POST(request: Request) {
  const correlationId = randomUUID();
  let counted = false;
  let upload = false;
  let uploadCounted = false;
  let cleanup: (() => void) | undefined;
  let attempt: { access: Access; name: ToolName; operationId: unknown } | undefined;
  try {
    const config = mcpConfig();
    if (!config) throw mcpError(404, "NOT_FOUND");
    const canonical = new URL(config.origin);
    const requestUrl = new URL(request.url);
    const host = request.headers.get("host") ?? requestUrl.host;
    const origin = request.headers.get("origin");
    if (host.toLowerCase() !== canonical.host.toLowerCase() || (origin && !config.allowedOrigins.includes(origin))) throw mcpError(403, "FORBIDDEN");
    const access = { ...await authorize(request), correlationId };
    if (active >= 5) throw mcpError(503, "SERVICE_UNAVAILABLE", { retryAfterSeconds: 1 });
    active++; counted = true;
    const abort = new AbortController();
    const onAbort = () => abort.abort();
    request.signal.addEventListener("abort", onAbort, { once: true });
    if (request.signal.aborted) abort.abort();
    const timer = setTimeout(onAbort, 60000);
    cleanup = () => { clearTimeout(timer); request.signal.removeEventListener("abort", onAbort); };
    let parsed;
    try { parsed = await readBody(request, abort.signal); }
    catch (error) { await consumeQuota(access, "unknown"); throw error; }
    const { body, bytes } = parsed;
    const rpc = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
    const params = rpc.params && typeof rpc.params === "object" ? rpc.params as Record<string, unknown> : {};
    const name = rpc.method === "tools/call" && typeof params.name === "string" ? params.name : String(rpc.method ?? "unknown");
    const args = params.arguments && typeof params.arguments === "object" ? params.arguments as Record<string, unknown> : {};
    if (Object.prototype.hasOwnProperty.call(tools, name)) {
      const definition = tools[name as ToolName];
      if (definition.mutation) attempt = { access, name: name as ToolName, operationId: args.operationId };
    }
    upload = name === "media_upload";
    const decodedBytes = upload && typeof args.dataBase64 === "string" ? Math.max(0, Math.floor(args.dataBase64.length * 3 / 4) - (args.dataBase64.endsWith("==") ? 2 : args.dataBase64.endsWith("=") ? 1 : 0)) : 0;
    await consumeQuota(access, name, decodedBytes);
    if (!upload && bytes > 8 * 1024 * 1024) throw mcpError(413, "PAYLOAD_TOO_LARGE");
    if (upload && uploads >= 2) throw mcpError(503, "SERVICE_UNAVAILABLE", { retryAfterSeconds: 1 });
    if (upload) { uploads++; uploadCounted = true; }
    if (Object.prototype.hasOwnProperty.call(tools, name)) requireScope(access, tools[name as ToolName].scope);
    const handler = createMcpHandler(() => buildServer(access), {
      legacy: "stateless", maxRequestBodySize: maxBytes, logger: { debug() {}, warn() {} }, onerror() {},
    });
    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      cleanup?.();
      active--; if (uploadCounted) uploads--;
      await handler.close();
    };
    let response: Response;
    try { response = await handler.fetch(new Request(request.url, { method: "POST", headers: request.headers, signal: abort.signal }), { parsedBody: body }); }
    catch (error) { await release(); counted = false; uploadCounted = false; throw error; }
    if (!response.body) {
      await release(); counted = false; uploadCounted = false;
      return new Response(null, { status: response.status, headers: { ...Object.fromEntries(response.headers), "Cache-Control": "no-store" } });
    }
    const reader = response.body.getReader();
    let diagnostic = "";
    const observe = async () => {
      if (rpc.method !== "tools/call" || !Object.prototype.hasOwnProperty.call(tools, name) || !tools[name as ToolName].mutation) return;
      const line = diagnostic.startsWith("{") ? diagnostic : diagnostic.split("\n").find((value) => value.startsWith("data: "))?.slice(6);
      if (!line) return;
      try {
        const result = JSON.parse(line);
        if (result.error || result.result?.isError) await rejectAttempt(access, name as ToolName, args.operationId, null, mcpError(400, "VALIDATION_FAILED"));
      } catch { /* An incomplete transport response does not establish a rejected business effect. */ }
    };
    counted = false;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const next = await reader.read();
          if (next.done) { await observe(); await release(); controller.close(); }
          else { if (diagnostic.length < 65536) diagnostic += new TextDecoder().decode(next.value); controller.enqueue(next.value); }
        } catch { await release(); controller.error(new Error("MCP response interrupted")); }
      },
      async cancel() { try { await reader.cancel(); } finally { await release(); } },
    });
    const onTimeout = () => { void reader.cancel().catch(() => {}).then(release).catch(() => {}); };
    abort.signal.addEventListener("abort", onTimeout, { once: true });
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(stream, { status: response.status, headers });
  } catch (error) {
    cleanup?.();
    if (counted) active--;
    if (uploadCounted) uploads--;
    const safe = error instanceof ApiError ? error : mcpError(503, "SERVICE_UNAVAILABLE");
    const headers: Record<string, string> = { "Cache-Control": "no-store", "X-Correlation-Id": correlationId };
    if (attempt) await rejectAttempt(attempt.access, attempt.name, attempt.operationId, null, safe);
    if (safe.status === 401) headers["WWW-Authenticate"] = "Bearer";
    const retry = safe.details && typeof safe.details === "object" && "retryAfterSeconds" in safe.details ? Number(safe.details.retryAfterSeconds) : undefined;
    if (retry && Number.isFinite(retry)) headers["Retry-After"] = String(retry);
    return Response.json({ error: { code: safe.code ?? "SERVICE_UNAVAILABLE", message: safe.message }, correlationId }, { status: safe.status, headers });
  }
}

export async function GET() {
  return new Response(null, { status: mcpConfig() ? 405 : 404, headers: { Allow: "POST", "Cache-Control": "no-store" } });
}
export const DELETE = GET;
