# Quickstart and Validation: Website MCP Server

**State**: Design instructions for the implementation phase. Proposed MCP routes/scripts/tests do not exist yet; this document does not claim that commands have already passed.

## Prerequisites

- Implement [plan.md](plan.md) and [contracts](contracts/) first. Node>=20, existing app dependencies, PostgreSQL and persistent media directory are required.
- Prepare a separate non-production database with a database name containing a distinct `test` segment. It must differ from the development database, not merely its schema. Use the repository's guarded test tooling; never reseed/reset development or production.
- Have a known test ADMIN, two distinct customer accounts and one staff account from a scoped test fixture or existing non-production accounts. Do not copy real customer data into performance fixtures.
- Have Codex CLI0.167.0, Claude Code2.1.333, and Inspector2.19.0 available; record actual versions if implementation uses newer clients. Updating installed user-wide clients is not part of this feature.

## Build and targeted checks

From the repository root, after implementation:

```bash
npm ci
npm run db:generate
npm run typecheck
npm test -- tests/api/mcp.test.ts tests/unit/mcp tests/mcp/stdio.test.ts tests/api/site-layout.test.ts tests/api/site-media.test.ts tests/api/auth.test.ts tests/api/auth-profile.test.ts
```

The existing runner validates the test database before cleanup. Add MCP FK cleanup in `tests/helpers/db.ts`. No direct `vitest` invocation should bypass the guard. Use focused fixtures within tests; never run `db:seed` to make these checks pass. Include existing grant/admin-origin and role-update regression coverage as part of the MCP suite.

Before a production-style build, identify the current Next server and preserve its launch settings:

```bash
pgrep -af 'next-server|next dev|next start'
npm run deploy:build
```

Restart the existing server after the build using its established launcher; then verify chunk loading and actual interaction in a browser. Do not serve from a build directory while rewriting it.

## Configure a non-production website

Set in that instance's environment: `MCP_ENABLED=true`, a fresh `MCP_SITE_ID` UUID, a nonsecret `MCP_SITE_NAME`, `MCP_ENVIRONMENT=test`, and its exact `APP_BASE_URL`. Retain the existing test DATABASE_URL and persistent SITE_MEDIA_DIR. The bridge uses a matching expected site id. Run:

```bash
npm run deploy:preflight
npm run db:push
npm run dev
```

Run `db:push` only against the reviewed additive schema on this selected instance; reject any data-loss prompt. Check the actual server port; do not silently use a stale port3000 server. Remote deployment uses HTTPS and the body/time/proxy limits in the access contract. Loopback HTTP is allowed for development.

## Issue read-only and write grants

Use an existing authenticated non-production ADMIN session and its normal origin protections. `HAMI_ADMIN_COOKIE_FILE` points to a private cookie file obtained through the existing login flow; never put its contents into source/chat. The proposed admin endpoint returns a plaintext token once. Keep the response in a private local file or secret store, not logs.

Example safe metadata request (no token issuance):

```bash
curl --fail-with-body --cookie "$HAMI_ADMIN_COOKIE_FILE"   "$HAMI_SITE_ORIGIN/api/admin/mcp/grants?page=1&pageSize=25"
```

Create a grant with POST and strict JSON such as `{"label":"MCP test reader"}` for defaults. For a test writer explicitly request the seven scopes listed in [access-and-transport.md](contracts/access-and-transport.md). Use a private response file with owner-only permissions for token issuance. Grant management is authenticated browser-admin HTTP; agent bearer tokens cannot create, inspect or expand grants. No new UI is required.

Load only the issued secret into the launching environment as `HAMI_MCP_TOKEN`; keep `HAMI_MCP_URL` fixed to the chosen instance's `/api/mcp` and `HAMI_MCP_SITE_ID` equal to its configured id. Use the client configuration examples below, which contain references rather than token values.

## Connect clients

Codex direct HTTP configuration (place in private test configuration, not the owner's existing project file):

```toml
[mcp_servers.hami_test]
url = "http://127.0.0.1:3000/api/mcp"
bearer_token_env_var = "HAMI_MCP_TOKEN"
```

Claude Code HTTP entry, using its environment expansion in a private MCP JSON configuration:

```json
{
  "mcpServers": {
    "hami_test": {
      "type": "http",
      "url": "http://127.0.0.1:3000/api/mcp",
      "headers": { "Authorization": "Bearer ${HAMI_MCP_TOKEN}" }
    }
  }
}
```

For local stdio in either client use command `node`, args containing the absolute checkout path ending `/tools/mcp/stdio.mjs`, and inherited `HAMI_MCP_URL`, `HAMI_MCP_TOKEN`, `HAMI_MCP_SITE_ID`. The bridge does not require `.env`, browser cookies, DATABASE_URL or filesystem access to upload inputs. Test it with:

```bash
npm run --silent mcp:stdio
```

A bridge launched without an MCP client waits for protocol input and emits no ordinary stdout logging; use the subprocess test or Inspector for a real connection. A wrong expected site id must fail before business tools become available.

Run independent Inspector validation using the chosen pinned version:

```bash
npx --yes @modelcontextprotocol/inspector@2.19.0
```

Configure its Streamable HTTP endpoint and Authorization header locally, then repeat with the stdio bridge. Keep Inspector bound locally, retain its own access protections, and do not save screenshots containing secrets. Record negotiated protocol version, SDK version, direct/bridge mode and exact client version for every trial. Tested targets include2025-era stateless compatibility and2026-07-28; unsupported/untested versions are reported accurately.

## End-to-end acceptance scenarios

1. **Connection and permissions**: From each client call `site_info`, check environment/siteId, list tools, read allowed content/customer data. With the read-only grant, attempt a direct write and confirm denial with zero effects. Narrow a live writer grant and repeat using a cached tool definition; denial must occur without reconnecting.
2. **Content**: Read all cursor-based draft fragments at one snapshot and concatenate documentFragment strings, then JSON.parse the complete layout. Create a Persian banner with valid media, alternative text and safe link; validate and save it using a new operationId. Check live content is unchanged. Explicitly publish that revision with a new operationId. Check public content and its media in a real browser at390px and desktop; include hydration/interactive controls. Restore an available version with `content_restore_draft`; the live version must remain unchanged until publish.
3. **Concurrency/retry**: Edit the draft from the browser between read and save/publish; expect CONFLICT. Submit two identical publication calls concurrently using the same operationId; both reconcile to one version. Repeat after a simulated lost response. Reuse an operationId with altered arguments; expect OPERATION_ID_REUSED. Expire its receipt payload and confirm a tombstone prevents reexecution.
4. **Protected content and uploads**: Reject added/modified/removed Code sections, including historical restore attempts. Reject bad media signatures, SVG, oversized bytes, paths and remote URLs. Upload a valid image/poster/video where the client supports its size. Simulate interruption around staging/rename/receipt commit and run bounded maintenance; one completed receipt/file or a traceable failed intent is allowed, duplicate uploads are not.
5. **Customer access**: Find both customers via name, exact phone/email and explicit id. Get the minimum DTO. Deactivate/reactivate one through each client and verify the browser-admin state. Missing identifiers and staff ids must fail safely; no sensitive fields appear. Race a status change against customer promotion; a committed staff account must not receive the agent's customer update.
6. **Revocation/audit**: Revoke the grant in a separate authenticated admin session, then retry a read/write through the already connected client. Deny both. Test expiry, author deactivation and wrong-site tokens. Inspect audit events; every committed effect has a success event, rejected writes have safe outcomes, no token/PII payload is logged. Inject audit-insert failure and prove database mutation rollback.
7. **Operational bounds**: Exceed per-grant and aggregate quotas, omit/misstate Content-Length, cross request/result size limits, disconnect clients and restart the app. Expect bounded errors, Retry-After, durable limits and receipt reconciliation. Confirm invalid Origin/Host rejection and that existing admin cookie/origin protections still work.

## Performance and final readiness

Implement the performance fixture as `tests/mcp/performance.test.ts`, one isolated scenario with10000 synthetic customers and five concurrent client identities; reset only its guarded test database, not the development instance. Record p95 read/write latency, payload sizes, process count and host characteristics:

```bash
npm test -- tests/mcp/performance.test.ts
npm run mcp:maintenance -- --limit 100
```

Require <=2s p95 reads and<=5s p95 draft/customer writes. Media transfer and assistant reasoning are excluded. Test both a normal response and a busy/limited response. Cleanup only fixture-owned rows/media.

Release evidence must include three-client workflow results, negotiated versions, upload-size limitations, direct/stdio test outcomes, transaction/concurrency/audit results, browser proof and relevant regression checks. An installed SDK or successful tools/list alone is not release acceptance. If any required client cannot complete the workflow, resolve compatibility before claiming it supported.

Disable `MCP_ENABLED` to turn off access during rollback; retain additive tables, content, media and replay tombstones. Schedule bounded maintenance hourly through the existing host scheduler only at deployment time. No deployment, client reconfiguration, token issuance or scheduling is performed by this planning command.

Recovery validation must include successful commit followed by lost commit acknowledgment; reconciliation must retain the successful file. Verify pending upload recovery with the original request unavailable. Content fragments must reconstruct exactly for Persian text/escaping/oversized sections while the complete encoded tool result stays within512 KiB. Grant-management HTTP writes are exempt from MCP tool operationId rules.
