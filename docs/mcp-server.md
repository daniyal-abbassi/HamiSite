# Website MCP server

For step-by-step setup, client configuration and tool workflows, start with the
[MCP README](../tools/mcp/README.md). This guide covers host operations and release evidence.

HAMI exposes 13 tools at `POST /api/mcp` and through `node tools/mcp/stdio.mjs`. It is disabled unless `MCP_ENABLED=true`. The implementation is HAMI-specific and works across separately configured HAMI instances; it is not an arbitrary website connector.

## Runtime configuration

Use Node 20 or newer and the existing PostgreSQL database. Configure these privately on the selected instance:

```dotenv
MCP_ENABLED=true
MCP_SITE_ID=<stable-deployment-uuid>
MCP_SITE_NAME=HAMI staging
MCP_ENVIRONMENT=staging
APP_BASE_URL=https://staging.example.com
SITE_MEDIA_DIR=/srv/hami/shared/site-media
```

Keep the site UUID across normal releases. A cloned database on a different deployment needs a new UUID and fresh grants. `MCP_ALLOWED_ORIGINS` may add comma-separated exact trusted origins; wildcards are rejected. HTTPS is required remotely. Loopback HTTP is allowed for development/tests; production preflight intentionally rejects localhost as the public canonical URL.

Back up and review the additive schema before `npm run db:push`. Never reset/reseed a real database. Run `npm run deploy:preflight`, then `npm run deploy:build`, using the established host process manager. Preserve the external media directory across releases. A build rewrites `.next`; use an isolated build or restart the existing dev server afterwards. The HTTP service runs inside the existing standalone Next server. Keep the release root and its installed runtime dependencies for the operator maintenance command and local bridge.

## Issue, restrict and revoke grants

Use an existing active ADMIN browser session and its normal origin protections. Bearer credentials cannot administer grants. No new management screen or approval queue is introduced.

| Endpoint | Action |
| --- | --- |
| `GET /api/admin/mcp/grants?page=1&pageSize=25` | List safe metadata, up to 100 per page. |
| `POST /api/admin/mcp/grants` | Issue `{label,scopes?,expiresAt?}`; return plaintext token once. |
| `PATCH /api/admin/mcp/grants/{id}` | Narrow scopes, shorten expiry or send `{"revoke":true}`. |
| `GET /api/admin/mcp/audit` | Inspect redacted, paginated evidence. |

Default scopes are `content:read` and `customers:read`, with 30-day expiry and a 90-day maximum. Write scopes require explicit assignment:

| Scope | Dependencies |
| --- | --- |
| `content:read` | None |
| `content:draft`, `content:publish`, `media:upload` | `content:read` |
| `content:restore` | `content:read`, `content:draft` |
| `customers:read` | None |
| `customers:manage` | `customers:read` |

Store the issuance response in a private file/secret store, never source, chat or logs. If it is lost, revoke the grant from the safe listing and issue another. Rotation means a new grant followed by revocation of the old one. Grants cannot be widened, extended, retrieved in plaintext or reactivated. Revocation, expiry and administrator deactivation/demotion affect the next operation, including existing client connections. An already committed mutation is not retroactively cancelled.

Audit supports `grantId`, `operationId`, `tool`, `outcome`, `from`, `to`, `page`, `pageSize`. It includes the acting administrator snapshot and originating grant author without profiles, credentials, content bodies or uploaded bytes. Authenticated administrators can inspect historical evidence even when MCP is disabled.

## Connect clients

Set `HAMI_MCP_TOKEN` privately in the client process environment. For stdio also set `HAMI_MCP_URL=https://staging.example.com/api/mcp` and `HAMI_MCP_SITE_ID=<expected-site-uuid>`. The bridge refuses redirects, URL credentials, query strings, fragments, other paths and non-loopback plain HTTP. It verifies site identity before exposing tools and writes protocol frames only to stdout.

HTTP authentication/permission/payload/throttling failures retain their machine-code category through the bridge, with safe correlation and retry metadata. Transport failures require reconciliation of uncertain writes using the same operation id.

Codex HTTP configuration uses its bearer environment setting, as described in the [official MCP documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli):

```toml
[mcp_servers.hami]
url = "https://staging.example.com/api/mcp"
bearer_token_env_var = "HAMI_MCP_TOKEN"
```

For stdio use command `node`, args `[/absolute/path/to/HamiSite/tools/mcp/stdio.mjs]`, and pass the three `HAMI_MCP_*` environment variables. `npm run --silent mcp:stdio` is also supported; ordinary npm output must not enter the protocol stream.

Claude Code HTTP entry:

```json
{"mcpServers":{"hami":{"type":"http","url":"https://staging.example.com/api/mcp","headers":{"Authorization":"Bearer ${HAMI_MCP_TOKEN}"}}}}
```

For isolated Claude trials use its [documented private MCP configuration flags](https://code.claude.com/docs/en/cli-reference). Inspector accepts a private `--config`/`--server` entry; see the [official Inspector project](https://github.com/modelcontextprotocol/inspector). Never overwrite the owner's existing project/client configurations during a trial.

This release uses manually provisioned bearer grants. OAuth-only hosted connectors are outside the verified client set.

## Content and customer operations

Read `site_info` first and verify site/environment. It returns permitted tool names, the editor-derived layout schema, protocol revisions and concrete limits. Discovery and annotations do not confer permission.

`content_get` returns canonical JSON string fragments. Follow `nextCursor`, concatenate `documentFragment` values in order, then JSON.parse once. Do not mix snapshots/views or guess offsets; restart on `CONFLICT`.

Validate/save a full homepage draft using its inspected `expectedRev`. Saving never publishes. `content_publish` is separate and requires the intended current revision; publishing an empty page additionally requires `confirmEmpty:true`. Historical restoration creates only a draft. The existing browser restore retains its original immediate-publication behavior. Code sections can move but cannot be added, edited, duplicated or removed by an agent. Existing singleton/addability, media, alternative-text, schedule and contrast checks remain effective. Missing media produces field issues.

`media_upload` accepts canonical base64 bytes and declared aspect-ratio dimensions, not URLs, paths or filenames. It reuses existing byte sniffing and generated filenames. Dimensions are caller-declared, not decoder measurements. `media_list` paginates valid explicit draft/published references and retained successful upload receipts, rather than listing a directory.

Customer search uses exact normalized phone/email or case-insensitive name matching; an explicit id is combined with the query. Only RETAIL/WHOLESALE accounts are accessible. Responses contain only id, names, phone/email, customer role, city/shop name, activation state and timestamps. Only activation can be changed, by stable id; staff, roles, profiles and financial privileges are protected. Assigning the existing status is a confirmed no-op.

## Retry and recovery

Every tool mutation requires a caller UUID `operationId`. Preserve it and identical input after a timeout; use `operations_get` to reconcile. Never blindly retry with a new UUID. Successful receipts last 30 days; retained tombstones prevent old operations executing again after payload expiry. A reused id with changed committed input conflicts. Current authorization is checked before replay.

Database effects, receipts and success audits commit in one transaction. Uploads first persist an immutable PENDING intent, then stage bytes, recheck authority and finalize the same generated filename. Lost commit acknowledgment triggers locked reconciliation before any compensation. Confirmed successes preserve their files; unavailable database state never authorizes cleanup.

Run from the release root with trusted host database/media credentials:

```bash
npm run mcp:maintenance -- --limit 100
```

Schedule it hourly using the existing host scheduler. It recovers pending uploads older than ten minutes, clears expired receipts, retains keys for active grants and through 90 days after grant terminal time, keeps audit events 180 days, and removes rate buckets after an extra hour. Cleanup is bounded across categories. Recovery checks intent grammar, byte count and SHA-256, locks the same operation, refuses inactive grants, and preserves referenced/legacy files. An error may follow earlier committed bounded actions; inspect the operation/audit and rerun. Do not recursively clean the media directory.

## Limits and host boundary

| Limit | Per grant | Aggregate per site |
| --- | --- | --- |
| Read/discovery per UTC minute | 60 | 600 |
| Mutation attempts per UTC minute | 30 | 150 |
| Upload attempts per UTC minute | 6 | 20 |
| Decoded upload bytes per UTC hour | 128 MiB | 1 GiB |

Retries, replay and identifiable invalid attempts consume committed PostgreSQL counters. HTTP 429 includes `Retry-After`. Per Node process, five requests/two upload operations are admitted; excess returns retryable 503. Inputs are capped at 8 MiB, uploads at 28 MiB on the wire, images/posters at 8 MiB decoded, and videos at 20 MiB decoded. Layout results are at most 512 KiB including duplicated text/structured content; receipts are at most 8 KiB. Customer/media pages are at most 100 records. Business transactions have ten-second deadlines and whole requests/bridge calls have sixty-second deadlines.

At the reverse proxy enforce a 28 MiB body cap, 60-second timeout and pre-auth IP limit of 60/minute with burst 20. Preserve response streaming, use the canonical Host, and strip untrusted forwarding headers. These host settings were documented, not installed. Disable access with `MCP_ENABLED=false`; retain additive tables, receipts/tombstones, audit and media during rollback.

## Verification and release status

Evidence is in [feature verification](../specs/051-website-mcp-server/verification/). Real Codex 0.179.0 app-server and Inspector 2.19.0 CLI completed HTTP and stdio upload/draft/publish/replay/restore/customer workflows. Codex also verified narrowed authority and revocation without restarting its thread. The planned older Codex 0.167.0 was not installed/tested.

Claude Code 2.1.333 is installed, but its signed-in account reports an account hold before inference/tool execution. Its end-to-end trials remain blocked; full three-client compatibility is not claimed. Restore authorized Claude account access and rerun the opt-in trials to finish SC-001/002/005 and the release gate.

The compiled standalone HTTP service passed a real browser draft/publish/restore flow at 360, 390 and 1280 pixels, with decoded media, working navigation, no failed client chunks/page errors, and customer activation reflected through the existing admin API. Captures contain a clearly synthetic one-pixel image/Persian test banner on the isolated test instance.

The performance fixture adds 10,000 synthetic customers to the two baseline customers, uses five active SDK HTTP connections and one Node HTTP process, and records hardware, 25 reads and 30 status/draft assignments in [performance.json](../specs/051-website-mcp-server/verification/performance.json). It runs below quotas; 429/admission cases have separate tests.

Use the guarded runner for all MCP tests:

```bash
npm test -- tests/api/mcp.test.ts tests/api/mcp-grants.test.ts tests/api/mcp-access.test.ts tests/api/mcp-audit.test.ts tests/api/mcp-content.test.ts tests/api/mcp-media.test.ts tests/api/mcp-customers.test.ts tests/unit/mcp tests/mcp
RUN_MCP_CLIENT_TRIALS=1 npm test -- tests/mcp/clients.test.ts -t 'Codex|Inspector'
# After authorized Claude account access is restored:
RUN_MCP_CLIENT_TRIALS=1 npm test -- tests/mcp/clients.test.ts -t 'Claude Code'
```

The frontend-only runner deliberately excludes the database-backed MCP subtree. The browser fixture is opt-in and accepts a private `MCP_BROWSER_STATE` file plus `MCP_BROWSER_ORIGIN`, targeting only an isolated test database/service.

No live deployment, production token issuance, real customer mutation, scheduler installation, schema reset, commit or push was performed. The existing Telegram changes and unrelated owner edits were preserved. Beads remains unavailable (`bd: command not found`); SpecKit records implementation and remaining acceptance work.
