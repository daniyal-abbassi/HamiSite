# HAMI Website MCP

Connect an MCP client to HAMI to manage homepage drafts, publish content, upload media, and inspect or activate customer accounts. Access is controlled by an administrator-issued grant.

| Connection | Address or command | Runs on |
| --- | --- | --- |
| Streamable HTTP | `https://your-site.example/api/mcp` | The website's Next.js server |
| stdio bridge | `node /absolute/path/to/HamiSite/tools/mcp/stdio.mjs` | Your computer, forwarding requests to the website |

The website must be running and reachable for either connection. MCP is disabled by default.

## 1. Enable MCP on the website

Use the existing HAMI installation with Node.js 20+, installed dependencies, PostgreSQL, and an active ADMIN account. Configure the website's private environment:

```dotenv
MCP_ENABLED=true
MCP_SITE_ID=<generate-a-stable-uuid>
MCP_SITE_NAME=HAMI staging
MCP_ENVIRONMENT=staging
APP_BASE_URL=https://staging.example.com
SITE_MEDIA_DIR=/srv/hami/shared/site-media
```

Generate a UUID once with:

```bash
node -p 'require("node:crypto").randomUUID()'
```

Keep `MCP_SITE_ID` unchanged across releases of the same website. Give a separately deployed instance its own UUID and grants. `MCP_ENVIRONMENT` accepts `development`, `test`, `staging`, or `production`.

HTTPS is required for remote connections. Loopback HTTP, such as `http://127.0.0.1:3000`, is supported for development/tests. Production deployment preflight requires a public canonical URL. If needed, `MCP_ALLOWED_ORIGINS` adds comma-separated exact trusted origins; wildcards are rejected.

For a first installation, back up the database, review the additive Prisma schema changes, and apply them using `npm run db:push`. Never use reset or reseed commands on real data. Follow the [deployment and storage guidance](../../docs/mcp-server.md#runtime-configuration), then restart the website process to load its environment. Keep `SITE_MEDIA_DIR` outside the release directory so uploaded files survive deployments.

## 2. Obtain an access grant

An active administrator issues grants through the existing session-authenticated admin API. The default grant permits content/customer reads, expires after 30 days, and cannot publish or change customers. The maximum lifetime is 90 days.

Use your normal admin login flow to obtain a private cookie jar. In the following Bash example, replace the domain and paths; the cookie jar must belong to that website. Choose a new grant-response file in a private directory outside the repository:

```bash
export HAMI_SITE_ORIGIN="https://staging.example.com"
export HAMI_ADMIN_COOKIE_FILE="/absolute/private/admin.cookies"
export HAMI_MCP_GRANT_FILE="/absolute/private/hami-grant.json"

umask 077
```

### Create an admin cookie jar if needed

The website's password login API can create a new cookie jar. Store this JSON in a private file outside the repository, replacing both placeholders:

```json
{"identifier":"<admin-username>","password":"<admin-password>"}
```

Protect that credentials file with owner-only permissions. With `HAMI_SITE_ORIGIN` and `HAMI_ADMIN_COOKIE_FILE` set above, run:

```bash
export HAMI_ADMIN_LOGIN_FILE="/absolute/private/admin-login.json"
curl --fail-with-body \
  --cookie-jar "$HAMI_ADMIN_COOKIE_FILE" \
  --header "Origin: $HAMI_SITE_ORIGIN" \
  --header "Content-Type: application/json" \
  --data-binary "@$HAMI_ADMIN_LOGIN_FILE" \
  --output /dev/null \
  "$HAMI_SITE_ORIGIN/api/auth/login"
```

Continue after a successful login using an active administrator account. Remove the temporary credentials file when finished or use your existing secret-handling process.

### Issue a read-only grant

Using the private admin cookie jar:

```bash
curl --fail-with-body \
  --cookie "$HAMI_ADMIN_COOKIE_FILE" \
  --header "Origin: $HAMI_SITE_ORIGIN" \
  --header "Content-Type: application/json" \
  --data '{"label":"My assistant reader"}' \
  --output "$HAMI_MCP_GRANT_FILE" \
  "$HAMI_SITE_ORIGIN/api/admin/mcp/grants"
```

Continue only after a successful response. The private file contains this envelope:

```json
{
  "success": true,
  "data": {
    "grant": { "id": "<grant-uuid>", "scopes": ["content:read", "customers:read"] },
    "token": "<one-time-issued-token>"
  }
}
```

The example omits additional grant metadata. The token is returned once. Keep it in your secret manager or private client environment; exclude it from source control, chat, logs, and shared configuration files. If the issuance response is lost, revoke that grant and issue a replacement.

Load the token from the private response without printing it:

```bash
export HAMI_MCP_TOKEN="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.env.HAMI_MCP_GRANT_FILE, "utf8")).data.token')"
export HAMI_MCP_URL="$HAMI_SITE_ORIGIN/api/mcp"
export HAMI_MCP_SITE_ID="<same-uuid-as-the-website>"
```

Start the MCP client from the environment containing these variables. GUI-launched clients may need their own secret/environment configuration.

### Request write permissions

Choose only the scopes needed for the connection. When issuing a grant, include a `scopes` array with the required dependencies:

| Scope | Permits | Requires |
| --- | --- | --- |
| `content:read` | Read/validate content, list versions and media | None |
| `content:draft` | Save homepage drafts | `content:read` |
| `content:publish` | Explicitly publish a draft revision | `content:read` |
| `content:restore` | Restore a version into a draft | `content:read`, `content:draft` |
| `media:upload` | Upload supported image/video bytes | `content:read` |
| `customers:read` | Search and read customer profiles | None |
| `customers:manage` | Activate/deactivate customers | `customers:read` |

For example, a content connection that can draft, upload, publish and restore uses this issuance body:

```json
{
  "label": "Homepage editor",
  "scopes": [
    "content:read",
    "content:draft",
    "media:upload",
    "content:publish",
    "content:restore"
  ]
}
```

An optional `expiresAt` is a UTC ISO timestamp within the permitted lifetime. Existing grants can be narrowed or revoked. Adding permissions or extending expiry requires a new grant.

## 3. Connect your client

Merge an entry into your chosen client configuration, preserving existing servers. These examples use placeholders and environment-variable references.

### Codex over HTTP

```toml
[mcp_servers.hami]
url = "https://staging.example.com/api/mcp"
bearer_token_env_var = "HAMI_MCP_TOKEN"
```

Launch Codex with `HAMI_MCP_TOKEN` available. See the [official Codex MCP documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) for configuration locations and host-specific setup.

### Codex over stdio

On the client computer, install the checkout's dependencies with `npm ci`. Configure:

```toml
[mcp_servers.hami]
command = "node"
args = ["/absolute/path/to/HamiSite/tools/mcp/stdio.mjs"]
env_vars = ["HAMI_MCP_URL", "HAMI_MCP_TOKEN", "HAMI_MCP_SITE_ID"]
```

The three variables must be present in the Codex process environment. The bridge verifies the expected site UUID before exposing tools.

### Claude Code over HTTP

```json
{
  "mcpServers": {
    "hami": {
      "type": "http",
      "url": "https://staging.example.com/api/mcp",
      "headers": {
        "Authorization": "Bearer ${HAMI_MCP_TOKEN}"
      }
    }
  }
}
```

Claude Code supports environment expansion in its MCP configuration; see its [official setup documentation](https://code.claude.com/docs/en/mcp). This is a configuration example: the project's full Claude workflow verification remains blocked by the test account's hold.

### Other stdio clients

Set the server command to `node`, its argument to the absolute `stdio.mjs` path, and supply `HAMI_MCP_URL`, `HAMI_MCP_TOKEN`, and `HAMI_MCP_SITE_ID` through that client's private environment settings. Those variables are sufficient for the bridge; it does not load the website's `.env` file.

The equivalent npm launcher is:

```bash
npm run --silent mcp:stdio
```

Use `--silent` to keep ordinary npm output out of the protocol stream. Launch it through an MCP client; running it alone waits for protocol input.

## 4. Check the connection

Ask the connected assistant:

> Call `site_info`. Show the website name, site UUID, environment, and permitted tools. Then read the published homepage without changing it.

Confirm the returned site UUID/environment before requesting changes. Only tools allowed by the grant are advertised, and the server checks permissions again on every call.

For a direct HTTP probe, this Bash command sends a legacy-compatible JSON-RPC request:

```bash
curl --fail-with-body \
  --header "Authorization: Bearer $HAMI_MCP_TOKEN" \
  --header "Content-Type: application/json" \
  --header "Accept: application/json, text/event-stream" \
  --header "MCP-Protocol-Version: 2025-11-25" \
  --data '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"site_info","arguments":{}}}' \
  "$HAMI_MCP_URL"
```

The response may be JSON or an event stream with a `data:` JSON line. A successful tool result contains `structuredContent` and an equivalent JSON text block:

```json
{
  "ok": true,
  "siteId": "<website-uuid>",
  "data": {},
  "correlationId": "<request-reference>"
}
```

Here `data` is only a placeholder for the tool-specific result. Use an MCP client for normal protocol negotiation, discovery, and tool calls.

## Available tools

| Tool | Purpose | Scope |
| --- | --- | --- |
| `site_info` | Website identity, available tools, schema and limits | Any active grant |
| `content_get` | Read draft/published homepage fragments | `content:read` |
| `content_validate` | Check a candidate document without saving | `content:read` |
| `content_save_draft` | Save a complete draft with revision checking | `content:draft` |
| `content_publish` | Publish an explicitly selected current revision | `content:publish` |
| `content_list_versions` | List the 20-version restorable window | `content:read` |
| `content_restore_draft` | Restore a retained version into a draft | `content:restore` |
| `media_list` | List reusable media references | `content:read` |
| `media_upload` | Upload supported base64 image/video bytes | `media:upload` |
| `customers_list` | Search/paginate retail and wholesale customers | `customers:read` |
| `customers_get` | Read an allowed customer profile by id | `customers:read` |
| `customers_set_active` | Change only a customer's activation status | `customers:manage` |
| `operations_get` | Reconcile an operation from this grant | Its original operation scope |

The homepage key is always `home`. Inputs reject unknown fields. Tool schemas are discoverable from the server; the [complete tool contract](../../specs/051-website-mcp-server/contracts/mcp-tools.md) lists inputs and result fields.

## Common workflows

### Edit and publish the homepage

1. Call `site_info`, then `content_get` with `{"key":"home","view":"draft"}`.
2. Follow every `nextCursor`. Concatenate `documentFragment` strings in order and JSON.parse the complete document. Keep its `draftRev`.
3. Use `media_list` to reuse media, or `media_upload` to upload bytes. Upload accepts `purpose`, `mimeType`, `width`, `height`, `dataBase64`, and `operationId`; dimensions are caller-declared aspect-ratio values.
4. Edit the complete document while preserving protected Code sections. Include meaningful alternative text for images.
5. Call `content_validate` with `key`, `data`, `expectedRev`, and `mode:"save"`; resolve its field issues.
6. Call `content_save_draft` with `key`, `data`, `expectedRev`, and a fresh UUID `operationId`. This returns a new `draftRev` and leaves the public page unchanged.
7. After reviewing the draft, call `content_publish` with `key`, that current `expectedRev`, and a new UUID `operationId`. An empty page additionally requires `confirmEmpty:true`.

Example request to the assistant:

> Read the current homepage and propose a Persian banner using existing media. Save it as a draft and report the revision. Wait for my instruction before publishing.

Publication is a separate server action; there is no added website approval queue. Code sections may be moved, but agents cannot create, alter, duplicate or remove them.

### Restore earlier content

Call `content_list_versions`, choose an available version, then call `content_restore_draft` with `key`, `versionId`, the current `expectedRev`, and a fresh `operationId`. It returns a new draft revision. Review and publish separately to change the live page.

### Find and manage a customer

Start with `customers_list`, for example `{"query":"customer@example.com","page":1,"pageSize":25}`. Phone/email matching is exact after normalization; name searches use case-insensitive contains. Persian/Arabic phone digits are supported.

Inspect the returned customer with `customers_get`. After confirming the exact id, `customers_set_active` accepts only `id`, `isActive`, and `operationId`. Repeating the current status is a successful no-op. Staff accounts, roles, profile edits, account deletion, and financial privileges are outside this toolset.

### Handle a timeout or conflict

Generate a UUID for each new mutation:

```bash
node -p 'require("node:crypto").randomUUID()'
```

Keep the same `operationId` and identical arguments when reconciling an uncertain request. Call `operations_get` with that id. `PENDING` means the outcome is unresolved; `SUCCEEDED` returns the retained result; `FAILED` is terminal. A timed-out response alone does not establish failure.

On `CONFLICT`, read the current revision and review the newer content before preparing another mutation. Never force an old full document over a newer draft. `OPERATION_ID_REUSED` means an existing id was submitted with different input. `RESULT_EXPIRED` requires reading current state; its old id cannot execute again.

## Revoke access and inspect activity

These endpoints require the existing active ADMIN session cookie:

| Request | Action |
| --- | --- |
| `GET /api/admin/mcp/grants?page=1&pageSize=25` | List grant metadata |
| `PATCH /api/admin/mcp/grants/<grant-id>` with `{"revoke":true}` | Revoke a grant |
| The same PATCH with `{"scopes":["content:read"]}` | Narrow a grant |
| `GET /api/admin/mcp/audit?grantId=<grant-id>&pageSize=25` | Inspect its audit events |

Bearer tokens cannot administer grants. Revocation, expiry, or administrator deactivation/demotion affects the next operation, including existing connections. Tokens cannot be retrieved after issuance. Successful mutation audits and receipts are committed with their database changes.

## Limits and maintenance

| Limit | Value |
| --- | --- |
| Reads/discovery per grant | 60 per UTC minute |
| Mutation attempts per grant | 30 per UTC minute |
| Upload attempts per grant | 6 per UTC minute |
| Decoded upload bytes per grant | 128 MiB per UTC hour |
| Image/poster | 8 MiB decoded; JPEG, PNG, WebP or AVIF |
| Video | 20 MiB decoded; MP4 or WebM |
| Declared width/height | Integers from 1 to 10,000 |
| Request body | 8 MiB normally; 28 MiB for uploads |
| Customer/media page | Up to 100 records; default 25 |
| Retained result | 30 days |

Site-wide quotas and per-process admission limits also apply. The [operator guide](../../docs/mcp-server.md#limits-and-host-boundary) lists aggregate limits, proxy settings and deadlines.

From the website release root, using its trusted database/media environment:

```bash
npm run mcp:maintenance -- --limit 100
```

Configure the existing host scheduler to run this hourly. It performs bounded receipt/bucket cleanup and upload recovery. Preserve pending intents, replay tombstones and existing media during recovery or rollback; see [the recovery guide](../../docs/mcp-server.md#retry-and-recovery).

## Troubleshooting

| Symptom | Check or next action |
| --- | --- |
| HTTP 404 from `/api/mcp` | Check `MCP_ENABLED=true`, the deployed route, and whether the website was restarted. |
| GET `/api/mcp` returns 405 | Use an MCP client or POST probe; GET/DELETE session operations are unsupported. |
| HTTP 401 / `AUTH_REQUIRED` | Check the bearer token, site UUID binding, expiry/revocation, and the authorizing administrator's active ADMIN status. |
| HTTP 403 / `FORBIDDEN` | Check the grant scopes and the exact configured Host/Origin. Wider access needs a new grant. |
| A tool is missing | Discovery is scope-filtered. Reconnect after permission/configuration changes if the client caches its tool list. |
| `VALIDATION_ERROR` or SDK invalid-arguments error | Use the discovered schema, exact field names/types and `key:"home"`; inspect field issues where returned. |
| `UNSUPPORTED_CONTENT` | Preserve protected Code sections and existing section restrictions. |
| Missing media issue | Upload a supported file or choose an existing reference; confirm persistent storage is available. |
| HTTP 413 / `PAYLOAD_TOO_LARGE` | Check decoded file size, encoded request size and the reverse-proxy body cap. |
| HTTP 429 / `RATE_LIMITED` | Wait for `Retry-After` or `retryAfterSeconds`; retries also consume quota. |
| HTTP 503 / `SERVICE_UNAVAILABLE` | Check admission, database, audit and media storage; reconcile uncertain writes using their original operation id. |
| stdio exits at startup | Check all three `HAMI_MCP_*` variables, the exact `/api/mcp` URL, expected site id and installed Node dependencies. |
| stdio waits without printing anything | Start it through an MCP client; it is waiting for protocol input. |
| Claude account-hold error | Restore authorized Claude account access; server credentials do not resolve a client account restriction. |

## Compatibility and verification

Codex **0.179.0** and MCP Inspector **2.19.0** completed HTTP and stdio content/customer workflows. Claude Code **2.1.333** configuration is documented, but its full workflow remains unverified because the test account is on hold.

Server wire tests cover **2025-03-26**, **2025-06-18**, **2025-11-25**, and **2026-07-28**. Let the client negotiate normally; the 2026 revision requires its per-request envelope and headers. This release uses bearer grants; OAuth-only hosted connectors are outside the verified client set.

See [verification evidence](../../specs/051-website-mcp-server/verification/README.md) for builds, isolated tests, browser captures, performance results and remaining acceptance work. For deeper operational details, use [docs/mcp-server.md](../../docs/mcp-server.md).
