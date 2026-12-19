# Access, Administration, and Transport Contract

## Instance configuration

`MCP_ENABLED` defaults false. Enabled instances require `MCP_SITE_ID` (stable deployment UUID), `MCP_SITE_NAME`, `MCP_ENVIRONMENT` (`development|test|staging|production`), and canonical `APP_BASE_URL`. Host/origin allowlists derive from that configured origin, not request-supplied forwarding headers. Optional `MCP_ALLOWED_ORIGINS` is an explicit list of exact trusted origins; no wildcard browser-origin access. Reject invalid configuration at preflight. Existing `DATABASE_URL` and `SITE_MEDIA_DIR` remain authoritative. No MCP client receives database access.

Tokens bind to siteId, and cloning a database to another deployment requires a new siteId and fresh grants. Keep the same siteId for normal releases of the same website. Stdio bridge environment uses `HAMI_MCP_URL` (fixed `/api/mcp` URL), `HAMI_MCP_TOKEN`, and `HAMI_MCP_SITE_ID` (expected id). Bridge verifies site_info identity at startup; only HTTPS destinations, or loopback HTTP for local development. Reject URL userinfo, fragment and query, automatic redirects and destination changes. API callers have no destination selector.

## Grant authorization and administration

Browser-admin endpoints use existing `withAuth` with ADMIN role and existing same-origin/session protections. Bearer credentials never authorize grant management. Disabled MCP returns404 on the MCP and grant-management surfaces; existing audit inspection may remain available to authenticated ADMINs for incident review. There is no new approval queue or management screen.

| Endpoint | Contract |
| --- | --- |
| `GET /api/admin/mcp/grants?page=1&pageSize=25` | Safe grant metadata only, max100/page; never digest/token. |
| `POST /api/admin/mcp/grants` | Strict `{label,scopes?,expiresAt?}`; author is authenticated active administrator, siteId from configuration. Defaults to content/customer read and30 days, max90 days. Return safe metadata plus plaintext token once; no-store. Create audit event atomically. |
| `PATCH /api/admin/mcp/grants/{id}` | Strict `{scopes?,expiresAt?,revoke?:true}` with at least one field. Scope subset only, earlier valid expiry only, revocation terminal; no token retrieval/reactivation. Authenticated ADMIN may restrict any grant on this configured site. Record acting administrator and originating grant author separately in audit evidence. |
| `GET /api/admin/mcp/audit` | Admin-only paginated redacted events; filters page/pageSize/grantId/operationId/tool/outcome/from/to. Max100/page. No credential digests or raw request content. |

Validation errors preserve existing admin API envelope/status conventions. Grant creation and mutation success include a durable admin audit event in the same transaction. Issuance plaintext is never written to ordinary logs. If a creation response is lost, revoke its grant from the safe listing and create another; plaintext cannot be recovered.

| Scope | Dependencies |
| --- | --- |
| content:read | None |
| content:draft | content:read |
| media:upload | content:read |
| content:publish | content:read |
| content:restore | content:read and content:draft |
| customers:read | None |
| customers:manage | customers:read |

Explicit invalid combinations are rejected rather than expanded silently. Revocation/expiry/administrator deactivation takes effect at the next operation even on existing client sessions. For already-running mutations, the authority transaction lock defines ordering: a committed earlier mutation may finish before a concurrent revocation, but a revocation that commits first prevents the mutation. Do not claim retroactive cancellation of committed work.

## HTTP transport

- `POST /api/mcp` uses official SDK `createMcpHandler` in Node runtime, stateless legacy mode, factory per request. Pass verified identity as request-scoped authInfo/closure, never a global current-grant variable.
- Authenticate every request with `Authorization: Bearer <token>`; missing/bad/expired/revoked token returns401 with `WWW-Authenticate: Bearer`. A valid identity lacking permission returns403 or a safe tool-level denial, depending on dispatch stage. No token query parameter, cookie fallback, CORS credential wildcard or browser-origin bypass.
- Configure server SDK defaults for legacy stateless2025-era requests; target protocol revisions2025-03-26,2025-06-18,2025-11-25 and2026-07-28 subject to actual SDK/client tests. Unsupported revisions return the SDK's explicit protocol error. No custom handshake emulation, session store or legacy `/sse` service.
- Standard POST requests accept `application/json` and `text/event-stream` responses. Forward request-scoped streams/cancellation using SDK semantics. Legacy GET/DELETE session operations return405. New revisions do not establish persistent sessions. MCP notifications use SDK responses; no bespoke method semantics.
- Validate Host and any supplied Origin against configured exact hosts/origins before parsing a business payload. Missing Origin is allowed for authenticated non-browser clients. Do not use page middleware or `assertSameOrigin` designed for cookie writes as the MCP verifier; do not weaken either for existing routes.
- Responses are no-store, redact internal failures, preserve correlation ids, and have explicit payload/time limits. No MCP resources, prompts, sampling, elicitation, subscriptions or server-initiated features are required in v1; all core value is in tools.
- This first release uses manually provisioned, revocable bearer grants. It does NOT implement OAuth authorization-server discovery/sign-in. OAuth-only hosts and ChatGPT/claude.ai hosted connectors are outside the verified client set; generic MCP compatibility is limited to clients capable of bearer HTTP or local stdio.

## Local stdio bridge

`node tools/mcp/stdio.mjs`, exposed as `npm run --silent mcp:stdio`, is the documented local launcher. Read URL/token/expected site id from environment only. The bridge uses the official client over HTTP and server over stdio, forwards scoped tools/list and tools/call, keeps schema/annotations/result envelopes, passes cancellation where supported, and checks server identity before exposing business tools. Use `fromJsonSchema` to register remotely supplied schemas; no additional schema conversion dependency. Credentials are only sent to the configured endpoint.

Only protocol frames go to stdout; redacted diagnostics go to stderr. Handle closed stdin, SIGINT, SIGTERM and HTTP disconnection without unhandled rejections. Never write credentials to disk or retry writes with a fresh operationId. Refresh discovery on reconnect, but remote per-call checks remain decisive after narrowing/revocation. Unknown protocol methods return normal method-not-found errors. No file-reading argument or local-path upload extension exists.

## Bounded request policy

Initial fixed limits per UTC minute:60 read/discovery requests and30 mutation attempts per grant; uploads additionally limited to6/minute and128MiB decoded media/hour per grant. These include retries/replays to bound abuse. Aggregate limits across grants/processes:600 read/discovery requests,150 mutation attempts,20 uploads/minute, and1GiB decoded media/hour. Classify even invalid attempts into their known tool class; unknown methods count against read/discovery limits.

Use committed PostgreSQL counters for authenticated limits so process restarts/cluster workers do not bypass limits. Return HTTP429 plus Retry-After before dispatch, or RATE_LIMITED with equivalent retryAfterSeconds for tool-stage limits. Per-process admission cap is5 simultaneous requests and2 uploads; return retryable503 rather than queueing unlimited bodies. Document the number of deployed processes with load results. Reverse proxy must enforce pre-auth IP limits (initial60/minute, burst20), maximum28MiB body and60s request timeout; do not infer client IP from arbitrary forwarding headers in app code.

Read/business transaction deadline10s; whole request60s allows media transfer. The bridge uses matching60s timeout and treats unknown outcomes as requiring receipt reconciliation. Rate counters are checked before full body decoding where possible; media quota counts declared/verified decoded bytes before file write. A malformed length must not bypass the streamed body cap. Identifiable mutation calls rejected by SDK schema validation before handler entry must still produce a safe rejection audit at the authenticated request boundary; omit unvalidated targets/arguments.

## Retention and maintenance

Grant tokens expire after at most90 days. Receipt payloads30 days; idempotency keys persist while a grant is active and through90 days after its expiry/revocation. Audit events180 days. Expired rate buckets are prunable after1 hour. A bounded `npm run mcp:maintenance -- --limit 100` cleans expired metadata and reconciles upload intents older than10 minutes; schedule hourly using the existing host scheduler, not a new worker service. It must take the same operation locks, avoid live upload intents, and recheck completion before touching files. Pending-upload recovery runs only with authenticated trusted host access and active target grant; revoked-grant uploads are failed/removed, never finalized. Recovery writes RECOVERED audit evidence.

Transient staging files and orphan final files are addressed only by their durable recorded generated names; never scan/delete arbitrary paths or delete existing referenced/legacy media. Completed upload metadata lives in receipts for30 days; referenced media remains discoverable from layout content after that window and physical media persists across releases.

## Upload recovery

Upload finalization must distinguish a confirmed rollback from an unknown commit outcome. If commit acknowledgment or the database connection is lost, do not delete, overwrite, mark FAILED, or reexecute the upload. Leave its durable intent and files intact and return a retryable unknown-outcome error. Reconcile under the same actor/grant/operation lock order using a new database connection: SUCCEEDED preserves the final file and returns the original receipt; PENDING is recovered once; confirmed FAILED may remove only the operation-owned unreferenced file. If the database cannot establish the outcome, defer cleanup. Compensation never runs merely because a commit call threw. Test lost commit acknowledgment AFTER an actual committed success and assert the receipt/file survive repeated recovery.

Before any filesystem write, commit uploadIntent JSON on the PENDING operation containing purpose, detected MIME/kind/extension, validated width/height, decoded byte count, SHA-256, and the generated final and staging basenames. Basenames are generated by the server, validated against fixed grammars, and resolved only within configured final/staging directories; no caller paths or payload bytes are stored. This immutable metadata survives clearing result JSON and is retained until recovery completes. Recovery reconstructs the same result solely from uploadIntent and verified bytes, without guessing dimensions or requiring the original client request.

For pending intents, validate a strict JSON object no larger than2 KiB. Width/height are integers1–10000; purpose and detected kind/MIME/extension must agree with existing byte sniffing. Final names obey SITE_MEDIA_FILENAME; staging names are the server-generated operation UUID plus `.part`. Verify that intent and independent byte-count/digest columns agree before recovery. Never clear uploadIntent while an operation is pending. Reconciliation follows actor User -> grant -> operation locks; with a revoked/expired/demoted author, preserve any already committed success but fail/clean only uncommitted pending work after establishing its outcome. An unavailable database never authorizes file cleanup.

Operation-id requirements apply only to MCP tool mutations. Browser-admin grant issuance/narrowing/revocation do not accept operationId; their explicit lost-response procedure remains unchanged.
