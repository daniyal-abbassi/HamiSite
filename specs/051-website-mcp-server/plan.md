# Implementation Plan: Reusable Website MCP Server

**Branch**: Working checkout `feat/049-visual-section-manager` | **Feature identifier**: `051-website-mcp-server` | **Date**: 2026-12-17 | **Spec**: [spec.md](spec.md)

**Input**: `specs/051-website-mcp-server/spec.md`

The setup script reports `BRANCH=051-website-mcp-server` because it resolves the active feature pointer. `git branch --show-current` still reports `feat/049-visual-section-manager`; this workflow neither creates nor switches a branch.

## Summary

Expose HAMI's existing homepage-content and customer-access operations through an authenticated MCP endpoint in the existing Next.js app. A small stdio bridge forwards tool discovery/calls to that endpoint, so local assistants never receive database credentials. Use the official SDK, per-connection bearer grants, existing validation and storage, and transactionally coupled mutation receipts/auditing. Keep browser-admin contracts intact. No additional deployed service, CMS, agent framework, OAuth authorization server, or management UI is required.

## Technical Context

**Language/Version**: TypeScript, repository range `^5.5.4` (installed 5.9.3); Node.js >=20 (local research host 26.13.0).

**Primary Dependencies**: Existing Next.js 15.5.25, Prisma 5.x, Zod 3.x and Node crypto/filesystem. Add exact initial pins `@modelcontextprotocol/server@2.5.0` and `@modelcontextprotocol/client@2.5.0`. SDK packages depend on their own Zod 4; preserve the app's Zod 3 imports. Use SDK `fromJsonSchema` for strict tool envelopes and bridge registration; parse nested layout data through the existing Zod 3 validator. Add Inspector 2.19.0 as a development validation tool. Verify published dependency/lockfile compatibility before implementation proceeds; do not upgrade the whole application's Zod.

**Storage**: Existing PostgreSQL through Prisma; four additive MCP tables for grants, operation receipts, audit events, and rate buckets. Existing persistent `SITE_MEDIA_DIR` for media. No external queue/cache or new database.

**Testing**: Existing Vitest and guarded database runner, existing layout/media/auth regression suites, SDK contract tests, subprocess stdio test, and real-client trials with Codex CLI 0.167.0, Claude Code 2.1.333, and MCP Inspector 2.19.0. These are selected test targets, not already proven compatible versions.

**Target Platform**: Existing Linux-hosted Node Next.js standalone server; portable local Node stdio bridge.

**Project Type**: Website with an MCP service endpoint and a small transport bridge.

**Performance Goals**: On a separate test instance with 10,000 synthetic customers/five connections: p95 reads <=2s; p95 draft/customer writes <=5s, excluding reasoning/media transfer. Document hardware, data preparation, and client versions with results.

**Constraints**: HAMI-instance binding; active-admin grants checked for every request and again inside mutations; no browser-cookie reuse for MCP; no arbitrary URLs/paths/code; customer allowlist; explicit publish revision; draft-only agent restoration; mutation audit and receipt atomicity. Database deployment uses reviewed `db:push` only. Existing owner edits, especially schema/package/test-tooling changes, must be read and preserved during implementation.

**Scale/Scope**: Single website per deployment, 13 tools, seven permission scopes, local stdio and remote Streamable HTTP, no browser UI changes. 100 maximum customer results/page, 20 retained versions as defined by existing code. See contracts for concrete traffic/input limits.

## Constitution Check

*Pre-research gate: PASS. Post-design gate: PASS; no exceptions requested.*

| Principle / constraint | Design evidence |
| --- | --- |
| I. Honest interface | Tools report persisted state, explicit failures, and revision/status receipts. No invented customer/content facts or media. |
| II. Persian RTL | Existing layout validation and Persian content preserved; human-readable business errors remain Persian with stable machine codes. No screen redesign. |
| III. Persisted authority and compatible admin operations | Shared Prisma business logic; additive tables; browser routes retain their session/origin protections and response envelopes. Agent writes have active-admin attribution. No payment scope expansion. |
| IV. Premium design | Existing storefront rendering retained; content remains within existing section and accessibility constraints. No generated admin UI or visual system. |
| Minimal dependencies / reference directories | Official MCP server/client packages only for runtime protocol handling; no CMS/agent framework. Reference-only directories remain excluded. |
| Database / deployment safety | No reset, reseed, baseline migration, or schema deployment during planning. Implementation reviews additive `db:push`; isolated tests only. |
| Existing checkout ownership | One agent; no worker pool or delegated work. No commits/pushes/branch switches. |

## Project Structure

### Documentation (this feature)

```text
specs/051-website-mcp-server/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── checklists/requirements.md
└── contracts/
    ├── mcp-tools.md
    └── access-and-transport.md
```

`tasks.md` is produced by `/speckit-tasks`, not by this command.

### Source Code (repository root; proposed changes)

```text
app/api/mcp/route.ts                     # Node Request/Response SDK endpoint
app/api/admin/mcp/grants/route.ts        # existing withAuth: list/create
app/api/admin/mcp/grants/[id]/route.ts   # existing withAuth: narrow/revoke
app/api/admin/mcp/audit/route.ts         # admin-only paginated inspection
lib/mcp/
  server.ts                             # scoped tool registration and dispatcher
  schemas.ts                            # tool envelopes, permission map, DTO selection
  access.ts                             # bearer lookup and active-admin/grant checks
  operations.ts                         # receipts, transactional audit, outcome reconciliation
  rate-limit.ts                         # PostgreSQL counters using existing locking pattern
  customers.ts                          # narrow queries and activation updates
  media.ts                              # upload intent/recovery and bounded media discovery
lib/site-layout/store.ts                # extract transaction-capable cores; draft-only restore
lib/media/site-media.ts                 # shared upload validation/write helper
app/api/admin/site-media/route.ts        # reuse helper without changing browser contract
tools/mcp/stdio.mjs                     # SDK tools proxy, no DB/Next imports
tools/mcp/maintenance.mjs               # bounded receipt/bucket/media recovery cleanup
tests/api/mcp.test.ts                    # endpoint/grants/permissions/transactions/media
tests/unit/mcp/*.test.ts                 # schemas and trust-boundary checks
tests/mcp/stdio.test.ts                  # actual subprocess framing and forwarding
tests/mcp/performance.test.ts            # isolated 10k-customer/five-client load fixture
prisma/schema.prisma                    # additive MCP entities/relations
```

Also reach `package.json`/lockfile (dependencies and `mcp:stdio`, `mcp:maintenance` scripts), `tests/helpers/db.ts` (delete MCP children before users), existing layout/media/auth tests, `.env.example`, deployment preflight (disabled-by-default MCP configuration checks), and `docs/mcp-server.md` (actual setup/recovery/compatibility evidence). Do not automatically rewrite the owner's `.mcp.json` or `.codex/config.toml`.

**Structure Decision**: Mount `/api/mcp` in the current app, already excluded from page middleware. The SDK's fetch handler uses Next's native Request/Response; a separate HTTP framework/process is unnecessary. The local bridge contains transport forwarding only. Existing browser `restoreVersion` must keep its immediate-publication behavior; add a separate `restoreVersionToDraft` business operation that reuses common validation/save internals.

## Phase 0 — Research decisions

[research.md](research.md) records standards, inspected source, published package versions and alternatives. Decisions resolve transport, authentication, transactional reuse, restoration, uploads, bounded discovery, retries, rate limits, test clients, and deployment. No open product clarifications remain.

## Phase 1 — Design

### Request and authorization flow

Feature off unless `MCP_ENABLED=true`. Validate configured origin/host, enforce streamed body limits, and validate bearer token without cookies. Resolve active grant/authorizing ADMIN on every HTTP request. Build a fresh scoped SDK server per request with `createMcpHandler` and stateless legacy compatibility. Every call rechecks its permission even if a cached tools list showed it earlier. The stdio bridge obtains remote tools and forwards calls through the SDK; it does not cache authority or fall back to direct database access.

Use a 256-bit random token with a public grant-id prefix, storing only the SHA-256 digest of the complete token; return plaintext once on authenticated creation. Thirty-day default lifetime, 90-day maximum. Grants bind to `MCP_SITE_ID` and can only be narrowed, shortened, or revoked; broader access requires a new token. All seven scopes require explicit admin assignment except default read scopes. Scope dependencies are defined in the access contract.

### Mutation consistency and retries

All MCP tool mutations require caller-generated `operationId` UUID. Browser-admin grant issuance/narrowing/revocation use existing session-based administrative contracts without operationId; lost issuance responses require revocation and replacement, not replay. The dispatcher normalizes validated input and hashes it; media uses the bytes' SHA-256 plus metadata instead of retaining payload bytes. PostgreSQL uniqueness and row locks serialize the same `(grantId, operationId)`. Reuse with changed tool/arguments is a conflict. Successful small receipts are retained for 30 days; idempotency tombstones remain until 90 days after grant expiry/revocation, so expired receipts cannot cause reexecution. A replay after payload expiry returns `RESULT_EXPIRED`, never reexecutes. Auth/permission checks precede replay, including after revocation.

Extract narrowly named transaction-capable layout cores from existing save/publish bodies. Existing browser wrappers keep transaction boundaries, validation, results and revalidation. MCP wraps those cores, grant/actor checks, receipt completion, and success audit in ONE Prisma transaction. No nested independent transactions and no arbitrary audit callback added to unrelated code. Lock order: authorizing User FOR SHARE, Grant FOR SHARE, operation receipt, then layout/target customer. Grant narrowing/revocation locks that grant FOR UPDATE. Concurrent browser role/deactivation writes conflict with the actor lock; each already committed authority change affects the next mutation. Revalidation runs after successful commit and on successful publish replay, covering a lost post-commit response. Failed attempts are recorded in a separate short transaction after rollback, with only safe codes/targets. The authenticated request boundary observes identifiable tools/call validation/permission errors as well as handler errors, so SDK rejection before a business handler is still audited. Assign a safe correlation id before SDK dispatch; never log raw arguments. Avoid a second rejection event if the handler already recorded it. If audit persistence is unavailable, refuse new mutations and emit only a redacted infrastructure correlation event; a database outage cannot promise durable rejection events.

Uploads cannot transact filesystem and PostgreSQL together. Persist a PENDING upload receipt and attempt audit before writing a generated filename; use the shared byte-sniffing limits. Write into a non-public staging directory, recheck grant, rename atomically to the immutable final filename, then finalize the receipt/audit. No usable reference is returned before finalization. Durable intent records make interrupted renames traceable. Recovery determines file presence/hash from the recorded generated name, finishes or removes the orphan, and never creates another upload for that operation. Only a confirmed rollback permits compensation; an unknown commit outcome requires locked reconciliation before any cleanup. Never delete existing referenced media or legacy browser uploads.

### Content and customer boundaries

Read current draft/published state with revision; include supported schemas and constraints in discovery. Full-layout draft saves allow editing supported sections while preserving the existing structural restrictions. Compare embedded Code sections by stable id and full contents against the locked current draft: they may move but cannot be added, altered, duplicated, or removed by an agent. The same guard applies to historical draft restoration. Publish revalidates the current draft including that guard against the agent's intended revision. A permission to publish does not imply a permission to rewrite draft content.

Customer queries always constrain role to RETAIL/WHOLESALE before filtering or selecting by id. Select only allowed DTO fields at the database boundary. Activation writes use a locked customer row and recheck role immediately before update, preventing a concurrent promotion from becoming a staff update. Browser admin role-changing routes remain unchanged.

### Validation, deployment, and acceptance

Define strict object schemas with unknown-key rejection for tool envelopes and agent-supplied nested layout documents before the existing validator; the current layout validator strips unknown keys and is not sufficient alone for this boundary. Tool results have a structured envelope plus equivalent text for older clients. Permission/validation failures do not echo user-supplied secrets or complete inputs. Paginate large layout reads rather than truncating silently.

Use the current guarded test runner and separate test database. Concurrency checks must exercise real PostgreSQL transactions: stale revisions, duplicate publications, mid-flight grant revocation, customer promotion races, upload crash recovery, and audit-insert failure rollback. Run existing browser layout/media/auth regressions plus typecheck/build; a build requires the documented dev-server restart. Verify a published Persian banner at mobile and desktop in a real browser, including hydrated controls and working media. Keep performance fixtures separate from development and from tests that reset before each case.

Deploy inside the existing standalone bundle after preflight and reviewed additive `db:push`; preserve external persistent media storage. Reverse proxy allows `/api/mcp` POST bodies up to 28 MiB, strips untrusted forwarding headers, preserves streaming, and imposes pre-auth limits. Disable MCP to roll back access; leave additive tables/data in place. Do not remove schema or replay tombstones as a rollback step.

## Complexity Tracking

No constitutional violations. Four small additive tables are justified by independent credential lifecycle, operation replay protection, per-attempt audit history, and durable cross-process throttling. The bridge avoids a second business implementation. No OAuth server, generalized adapter/plugin architecture, background worker service, new UI, or unrelated admin refactor is included.

## Analysis remediation decisions

- U1/U2: Upload commit ambiguity is resolved by locked receipt reconciliation before compensation. Persist complete immutable uploadIntent metadata before IO; details and crash-test expectations are authoritative in [access-and-transport.md](contracts/access-and-transport.md#upload-recovery). Never delete a file solely because commit acknowledgment was lost.
- U3: Replace fixed section pages with snapshot-bound cursor fragments of canonical layout JSON. Enforce512 KiB on the complete encoded tool result including text/structured duplication, split oversized sections and reconstruct exactly; see [mcp-tools.md](contracts/mcp-tools.md#fragment-sizing).
- I1: operationId applies to MCP tool mutations. Session-authenticated browser-admin grant endpoints retain their explicit issuance/revocation exception and lost-response handling.
