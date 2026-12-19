# Tasks: Reusable Website MCP Server

**Input**: Design documents from `specs/051-website-mcp-server/`.
**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [tool contract](contracts/mcp-tools.md), [access contract](contracts/access-and-transport.md), [quickstart.md](quickstart.md).
**Tests**: Required by specification acceptance scenarios and SC-001–008, including real transaction/race tests and three-client trials. Write each story's test cases first and observe the expected failures before implementing its behavior. Shared fixtures must use the existing guarded runner and a separate test database.
**Organization**: Setup -> foundation -> US1 (P1) -> US4 (P1) -> US2 (P1) -> US3 (P2) -> release validation. US4 precedes write stories so access inspection/retention is in place before content/customer mutations are exposed.
**Tracking**: This is the explicitly requested SpecKit implementation artifact. Beads remains the durable issue tracker; `bd prime` currently fails with `bd: command not found`. No Beads issue IDs are claimed and no substitute tracker is created.

## Format: `[ID] [P?] [Story] Description`

All task paths below are relative to the repository root. `[P]` marks independent file work within the stated phase, not permission to spawn agents. This checkout has one agent; execute tasks sequentially. In particular, do not run database-backed test suites concurrently: their shared setup resets the isolated test database. Never commit, push, switch branches, restore, stash, or stage the owner's files as an automatic task side effect.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Verify the checkout and prepare only the runtime dependencies/configuration needed by the approved plan.

- [X] T001 Re-read `AGENTS.md`, `CLAUDE.md`, `.specify/memory/constitution.md` and `specs/051-website-mcp-server/plan.md`; inspect `git status --short`, query graphify before source navigation, and enumerate save/publish/restore/upload/auth callers and existing tests before edits. Preserve all owner changes, especially `prisma/schema.prisma`, `package.json`, `tests/setup.ts` and database tooling; do not touch reference-only directories.

- [X] T002 Add exact runtime pins `@modelcontextprotocol/server@2.5.0` and `@modelcontextprotocol/client@2.5.0`, plus development Inspector `2.19.0`, in `package.json` and `package-lock.json`; verify Node >=20, SDK exports/engines and Next bundling, retaining current application Zod 3 imports and avoiding framework/client upgrades.

- [X] T003 Add disabled-by-default MCP configuration validation to `lib/mcp/access.ts`, `.env.example` and `tools/deploy/preflight.mjs`: require site UUID/name/environment and canonical `APP_BASE_URL` when enabled, explicit exact-origin allowlist, and existing persistent media storage. Do not copy secrets into examples or change existing client configuration files.


## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Persistence, authentication, authorization, receipts, audit, quotas and operator grant lifecycle shared by all stories. Complete T004–T015 before story integration. Keep unimplemented tools undiscoverable rather than registering success stubs.

Schema tasks quote the field constraints from the approved data model. Apply constraints in application validation and database uniqueness/FKs/indexes as appropriate; do not assume Prisma enforces string length or JSON shape automatically.

- [X] T004 Add `McpGrant` and required `User` relations/indexes to `prisma/schema.prisma` with these exact field constraints: id: "UUID primary key, public token prefix"; siteId: "Text matching configured `MCP_SITE_ID`; immutable"; label: "Trimmed 1–80 characters, operator description"; tokenDigest: "Unique 64-character SHA-256 hex; never expose through DTOs"; authorizedById: "Existing User FK, onDelete Restrict"; scopes: "Validated string array from the seven-scope allowlist"; createdAt / expiresAt: "UTC; expiry > creation, default 30 days, maximum 90 days"; revokedAt: "Nullable UTC; terminal revocation"; updatedAt: "UTC for grant changes". Keep rotation/revocation terminal; no cascade removal of grant-author evidence. Depends on T001–T003.

- [X] T005 Add `McpOperation` to `prisma/schema.prisma` with these exact field constraints: id: "Internal UUID primary key"; grantId: "Grant FK, Restrict"; operationId: "Caller UUID, unique with grantId"; tool: "Allowlisted mutation name"; inputDigest: "SHA-256 of canonical validated business input, excluding operationId; upload hashes bytes/metadata"; target: "Safe record identifier/layout key or generated upload filename; no arbitrary paths"; state: "PENDING, SUCCEEDED, FAILED"; result: "Nullable bounded JSON receipt, <=8 KiB; identifiers/revision/status/media metadata only"; errorCode: "Nullable allowlisted code; no raw messages or personal data"; createdAt / completedAt: "UTC; completedAt nullable only for pending uploads"; resultExpiresAt: "30 days after completion"; retainUntil: "At least grant terminal time +90 days, and after result expiry"; mediaDigest / mediaBytes: "Nullable SHA-256/size for upload recovery only"; uploadIntent: "Immutable validated JSON required for uploads before IO: purpose, detected MIME/kind/extension, width/height, byte count, SHA-256, generated final/staging basenames; retained until recovery completes". Enforce unique `(grantId, operationId)` and indexes `(state, createdAt)`, `resultExpiresAt`, `retainUntil`; grant FK Restrict. Depends on T004.

- [X] T006 Add `McpAuditEvent` to `prisma/schema.prisma` with these exact field constraints: id: "UUID event/correlation reference"; actorUserId: "Nullable User FK SetNull"; actorIdSnapshot: "Nullable original numeric user id"; grantId: "Nullable Grant FK Restrict; null for unknown/invalid identities"; operationId: "Nullable UUID provided for mutations"; tool / target: "Allowlisted operation name and validated record identifier; invalid target omitted"; outcome: "STARTED, SUCCEEDED, REJECTED, REPLAYED, RECOVERED"; errorCode: "Nullable allowlisted error code"; createdAt: "UTC timestamp". Keep event data append-only and indexes `(grantId, createdAt)`, `(actorIdSnapshot, createdAt)`, `(operationId, createdAt)`; admin grant-lifecycle events must distinguish the acting administrator from the grant author. Depends on T004–T005.

- [X] T007 Add `McpRateBucket` to `prisma/schema.prisma` using the exact model constraint "Key primary string containing scope/grant/window; integer count >=0, windowStartedAt, expiresAt." Keep MCP counters independent of OTP quotas and include expiry lookup indexing. Depends on T006.

- [X] T008 Update `tests/helpers/db.ts` to delete MCP audits/operations/rate buckets/grants before users, create scoped synthetic fixtures in `tests/helpers/mcp.ts`, generate Prisma client and apply only reviewed additive `db:push` to the guarded separate test database. Do not reset/reseed development or production; reject data-loss prompts. Depends on T004–T007.

- [X] T009 Define all 13 strict tool envelopes, seven scopes and dependency rules, machine error codes, text/structured result equivalence, mutation UUID/revision rules and annotations in `lib/mcp/schemas.ts` using SDK `fromJsonSchema`. Enforce `key=home`, positive ids, `expectedRev>=0`, `note<=200`, unknown-key rejection and operation receipt output <=8 KiB; reuse existing nested business validators rather than duplicating them. Depends on T002 and T008.

- [X] T010 Implement credential generation/resolution and transaction-time active-admin/site/scope checks in `lib/mcp/access.ts`: `hami_mcp_<grantUuid>.<base64urlRandom32Bytes>`, SHA-256 of exact token, constant-time digest comparison, default read scopes, seven-scope allowlist/dependencies, 30-day default/90-day maximum expiry, no cookies/URL tokens/authority cache. Use actor User FOR SHARE then Grant FOR SHARE in mutation transactions. Depends on T009.

- [X] T011 Implement safe audit insertion and correlation/error envelopes in `lib/mcp/operations.ts`: allowlisted tool/target/outcome/code only, actor snapshot and grant identity, no tokens/digests/customer profiles/content/raw arguments, durable successful mutation audit, separate post-rollback rejection logging, and fail-closed writes on unavailable audit storage. Handle known-grant and unknown-identity denials without claiming durable logs during a database outage. Depends on T010.

- [X] T012 Implement operation receipt reservation/replay/reconciliation in `lib/mcp/operations.ts`: canonical validated input digest excluding operationId, unique grant/operation key, authority checks before replay, receipt/business effect/audit in one Prisma transaction, changed-input conflict, terminal FAILED outcome, 30-day result retention, no replay after cleared result, and tombstones through 90 days after grant terminal time. Lock operation after actor/grant and before target; avoid nested independent business transactions. Depends on T011.

- [X] T013 Implement committed PostgreSQL quota counters in `lib/mcp/rate-limit.ts`: per grant 60 reads/30 mutation attempts/6 uploads per minute and 128 MiB decoded uploads/hour; aggregate 600/150/20 per minute and 1 GiB/hour. Count invalid/replayed attempts, keep counters outside rolled-back business transactions, return Retry-After/retryAfterSeconds and use deterministic UTC windows. Depends on T012.

- [X] T014 Implement `GET/POST app/api/admin/mcp/grants/route.ts` and `PATCH app/api/admin/mcp/grants/[id]/route.ts` with existing ADMIN `withAuth`/origin checks and API envelopes: label "Trimmed 1–80 characters, operator description", optional validated scopes/expiry, metadata pages default 25/max 100, one-time plaintext issuance, subset-only narrowing, earlier expiry, terminal revocation, grant FOR UPDATE and atomic admin audit. No bearer-admin access, reactivation or expiry extension; disabled MCP returns404. Depends on T010–T013.

- [X] T015 Add and run foundation checks in `tests/unit/mcp/access.test.ts`, `tests/unit/mcp/operations.test.ts` and `tests/api/mcp-grants.test.ts` for model/input constraints, token redaction, default scopes/dependencies, expiry/site binding, grant management origin/role gates, duplicate keys and audit rollback; use real PostgreSQL for locking/uniqueness. Run through `npm test --` with `tests/helpers/mcp.ts`, not unguarded Vitest. Depends on T014.


## Phase 3: User Story 1 — Connect an agent with bounded access (Priority: P1; read-only MVP)

**Goal**: Configure the same release from Codex, Claude Code and Inspector, identify the correct website, discover permitted tools and read homepage data without write authority.

**Independent Test**: Issue a read-only grant through the real admin endpoint; connect each client over direct HTTP and the stdio bridge, call site_info and content_get, and reject direct write attempts and expired/revoked/wrong-site grants. No content write or customer write implementation is needed.

### Tests for User Story 1


- [X] T016 [P] [US1] Write initially failing SDK/API transport tests in `tests/api/mcp.test.ts` and schema/error tests in `tests/unit/mcp/schemas.test.ts`: scoped discovery/direct-call denial, no-cookie fallback, wrong host/origin/site, disabled404, authentication401/403, no-store, malformed/unknown protocol requests, selected 2025 revisions and 2026-07-28, bounded bodies/results, Persian/escaped oversized-fragment reconstruction, monotonic cursor progress and safe errors. Foundation complete first; independent of T017.

- [X] T017 [P] [US1] Write initially failing subprocess tests in `tests/mcp/stdio.test.ts` for environment-only fixed endpoint, wrong expected site id, redirect/userinfo/query/fragment rejection, HTTPS or loopback HTTP, protocol-only stdout, preserved tool schemas/results, closed stdin/signals/timeouts/reconnect and no secret logging. Foundation complete first; independent of T016.


### Implementation for User Story 1

- [X] T018 [US1] Add consistent paginated draft/published read helpers to `lib/site-layout/store.ts` and read-only handlers in `lib/mcp/server.ts`: `content_get` cursor-based canonical JSON fragments with snapshot digests, exact reconstruction and surrogate-safe offsets; enforce <=512 KiB on the full UTF-8 tool result including duplicated text/structured output, split oversized sections and reject changed snapshots. Do not change existing browser store callers. Depends on T016 and foundation.

- [X] T019 [US1] Create per-request scoped SDK registration/dispatch in `lib/mcp/server.ts` for `site_info`, `content_get`, `operations_get` and only implemented permitted tools; expose actual schemas/limits and trusted instance metadata, recheck per-call permissions, enforce own-grant/original-scope receipt access and retain structuredContent/text equivalence. Treat website/customer text as data. Depends on T018.

- [X] T020 [US1] Mount `app/api/mcp/route.ts` in Node runtime using `createMcpHandler` with stateless legacy compatibility; validate fixed host/origins, bearer grant, streamed 28 MiB upload/8 MiB other-body caps regardless of Content-Length, quotas and per-process 5-request/2-upload admission, 10s business/60s request deadlines. Pass identity request-locally; audit identifiable SDK-rejected mutation attempts once, return proper401/403/429/503 and legacy GET/DELETE405 without weakening browser auth/middleware. Depends on T019.

- [X] T021 [US1] Implement `tools/mcp/stdio.mjs` as an SDK tools/list/tools/call proxy with expected-site validation, cancellation, same operationId on retries, remote permission enforcement, reconnect discovery and redacted stderr; add `mcp:stdio` in `package.json` and document `node` or `npm run --silent` launch so stdout contains only protocol frames. Do not import Prisma/Next or expose local file/path upload arguments. Depends on T017 and T020.

- [X] T022 [US1] Run and complete `tests/api/mcp.test.ts`, `tests/unit/mcp/schemas.test.ts` and `tests/mcp/stdio.test.ts` through the guarded runner; prove two separately configured site ids cannot share grants and test failed/expired/revoked credentials on an already connected client. Correct interoperability failures before proceeding; preserve the read-only discovery surface. Depends on T021.

- [ ] T023 [US1] Perform read-only site_info/content_get and direct-write-denial trials in Codex CLI0.167.0, Claude Code2.1.333 and Inspector2.19.0 using direct HTTP and stdio; record actual versions, negotiated revisions, setup duration <=15 minutes, limitations and outcomes in `docs/mcp-server.md`. Use private temporary configs, leaving `.mcp.json` and `.codex/config.toml` intact; do not claim an untested client supported. Depends on T022.


**Checkpoint**: A useful read-only integration can be demonstrated without any live content or customer changes.

## Phase 4: User Story 4 — Control and trace agent access (Priority: P1)

**Goal**: Complete operator audit inspection, lifecycle race guarantees and retention before enabling write tools.

**Independent Test**: With two real grants, narrow/revoke one during an active connection and confirm the other is unaffected; inspect redacted attributable events. Verify receipts and authority primitives with transaction fixtures while write handlers remain undiscoverable.

### Tests for User Story 4


- [X] T024 [P] [US4] Write initially failing lifecycle/race cases in `tests/api/mcp-access.test.ts` for live narrowing/revocation, author demotion/deactivation, wrong-site tokens, two-grant independence, no bearer access to admin endpoints, and mutation-vs-revocation transaction ordering using barrier-controlled PostgreSQL tests. Depends on US1; independent of T025.

- [X] T025 [P] [US4] Write initially failing audit/retention tests in `tests/api/mcp-audit.test.ts` for admin-only inspection/filtering, actor versus author attribution, safe SDK-stage rejection events, no duplicate denial events, no credential/PII leakage, receipt expiry/tombstone replay refusal and audit-insert failure rollback. Depends on US1; independent of T024.


### Implementation for User Story 4

- [X] T026 [US4] Add ADMIN-only paginated/filterable `app/api/admin/mcp/audit/route.ts`, then complete any lifecycle/locking/audit-boundary gaps identified by T024–T025 in `lib/mcp/access.ts`, `lib/mcp/operations.ts` and existing MCP grant routes. Audit pages default 25/max 100, with grantId/operationId/tool/outcome/from/to filters; no sensitive payloads, and disabled MCP may retain admin incident inspection. Depends on T024–T025.

- [X] T027 [US4] Implement bounded metadata maintenance in `tools/mcp/maintenance.mjs` and `package.json`: `--limit 100`, receipt JSON cleanup after 30 days, tombstones only after90 days beyond terminal grant time and never for active grants, audit 180-day retention, buckets prunable after1 hour. Use existing Prisma models/locks, avoid destructive grant cascades, and leave upload-intent reconciliation for T037 rather than adding a placeholder worker. Depends on T026.

- [X] T028 [US4] Run lifecycle/audit/maintenance tests including retained-tombstone replay and committed-revocation ordering, and document grant issuance/narrowing/revocation/rotation, lost issuance responses, safe audit lookup and hourly host-maintenance setup in `docs/mcp-server.md`. Verify all US4 acceptance scenarios using `tests/api/mcp-access.test.ts` and `tests/api/mcp-audit.test.ts`; do not install a scheduler or publish credentials. Depends on T027.


**Checkpoint**: Operator controls and attribution work independently of content/customer write handlers.

## Phase 5: User Story 2 — Prepare and publish website content (Priority: P1)

**Goal**: Validated Persian homepage drafting, media upload/reuse, explicit publication and draft-only historical restoration with safe retries.

**Independent Test**: Create a banner draft with valid image/alt text, confirm the public page is unchanged, explicitly publish the intended revision, then restore a retained version into a draft without publishing. Concurrent stale saves/publications fail without loss; duplicate publication has one effect.

### Tests for User Story 2


- [X] T029 [P] [US2] Write initially failing content and transaction tests in `tests/api/mcp-content.test.ts`: schema/field failures, stale pagination/revisions, draft/live separation, publish-only grants, empty-page confirmation, restore-to-draft with retained 20-version window, Code preservation/creation/edit/removal denial, duplicate concurrent publication, altered-input replay, lost response/revalidation and audit failure rollback. Depends on US1+US4; independent of T030.

- [X] T030 [P] [US2] Write initially failing media/recovery cases in `tests/api/mcp-media.test.ts`: strict canonical base64, 8 MiB images/posters/20 MiB videos, dimension 1–10000, signature/MIME spoofing and SVG/HTML/font/path/URL rejection,28 MiB wire cap, quotas, deduplicated media discovery and crash points around staging/rename/receipt finalization, especially a lost acknowledgment after an actual committed success; prove successful files/receipts survive recovery. Depends on US1+US4; independent of T029.


### Implementation for User Story 2

- [X] T031 [US2] Extract narrowly named transaction-capable save/publish cores in `lib/site-layout/store.ts` while preserving existing browser wrappers, validation, deleted-section history, response envelopes, transaction behavior and post-commit refresh. Re-read all store callers and keep existing browser restoreVersion immediate-publication semantics; prove unchanged behavior in `tests/api/site-layout.test.ts`. Depends on T029.

- [X] T032 [US2] Implement revision-locked agent draft validation/save and separate `restoreVersionToDraft` in `lib/site-layout/store.ts` using shared cores: reject unknown nested keys before existing stripping parsers, preserve Code sections by stable id/full data, respect singleton/addability/media rules, bump draftRev only for draft writes, and leave publishedVersionId untouched during agent restore. Code can move but cannot be added/altered/duplicated/removed. Depends on T031.

- [X] T033 [US2] Register content_validate/content_save_draft/content_publish/content_list_versions/content_restore_draft in `lib/mcp/server.ts` with existing schemas/scope map; compose business effect, receipt and audit through `lib/mcp/operations.ts` in one transaction, preserve explicit expectedRev/confirmEmpty/note, report confirmed version/revision only and revalidate homepage after committed publish and its successful replay. Depends on T032.

- [X] T034 [US2] Extract existing upload validation/generated-name persistence into `lib/media/site-media.ts` and reuse it from `app/api/admin/site-media/route.ts` without changing browser contracts, byte-sniffing formats,8/20 MiB limits, dimension 1–10000 or public filename grammar. Keep dimensions explicitly caller-declared and add regression coverage to `tests/api/site-media.test.ts`. Depends on T030 and T033.

- [X] T035 [US2] Implement `lib/mcp/media.ts` upload intents/staging/finalization: byte/digest validation and quota consumption before IO, durable PENDING receipt/STARTED audit, generated safe filename, non-public staging, authority recheck and atomic rename, success audit/receipt before returning a URL, compensation only after a confirmed rollback and locked receipt reconciliation; unknown commit outcomes preserve files/intents. Persist immutable uploadIntent metadata before IO and recover without original request arguments. Same grant/operation/digest must never create a second asset; never log/return base64 or touch existing media. Depends on T034.

- [X] T036 [US2] Register media_upload/media_list in `lib/mcp/server.ts` using `lib/mcp/media.ts`: content:read discovery of deduplicated current draft/published references plus retained successful upload receipts, default 25/max 100 results, metadata only, media:upload writes and strict no URL/path/filename input. Match direct HTTP and stdio upload limits; finish contextual field-validation feedback for content. Depends on T035.

- [X] T037 [US2] Extend `tools/mcp/maintenance.mjs` with upload-intent reconciliation older than 10 minutes, shared operation locking and generated-name/hash checks; complete or fail/remove only traceable interrupted uploads, refuse completion for inactive grants and record RECOVERED events. Add live-intent/concurrent-recovery/finalization-failure tests to `tests/api/mcp-media.test.ts`; never recursively delete storage or legacy/referenced assets. Depends on T036.

- [X] T038 [US2] Run content/media/transaction suites and existing `tests/api/site-layout.test.ts` and `tests/api/site-media.test.ts`; demonstrate a Persian banner draft/publish/restore with one supported client and verify working media/public content before and after each step. Record revision/version/operation ids and browser outcome in `docs/mcp-server.md`; all three-client full workflows are additionally required by T046. Depends on T037.


**Checkpoint**: Content workflow is complete and independently verifiable; restoring history through MCP cannot publish implicitly.

## Phase 6: User Story 3 — Find and manage customer access (Priority: P2)

**Goal**: Minimal customer search/profile reads and activation management, excluding staff/roles/financial authority.

**Independent Test**: Find a known synthetic customer by explicit id/name/exact normalized phone/email, inspect only allowed fields, deactivate/reactivate it and verify the existing admin state. Staff targets, ambiguous/missing ids and unexpected fields fail safely.

### Tests for User Story 3


- [X] T039 [P] [US3] Write initially failing customer integration tests in `tests/api/mcp-customers.test.ts` for scope denial, strict inputs, paging/search, exact output field allowlist, excluded ADMIN/AGENT records, stable-id writes, same-status no-op, duplicate operation delivery, audit rollback and status-update versus promotion/deletion races. Depends on US1+US4; independent of T040 and content behavior.

- [X] T040 [P] [US3] Write initially failing pure filtering/normalization cases in `tests/unit/mcp/customers.test.ts`: "Text query length 1–100; optional exact id is a positive integer; page >=1, pageSize 1–100 (default 25)." Cover Persian/Arabic digits, exact phone/email matching, name contains, empty/malformed input and no arbitrary role/filter selector. Depends on foundation; independent of T039.


### Implementation for User Story 3

- [X] T041 [US3] Implement customer list/get in `lib/mcp/customers.ts` with RETAIL/WHOLESALE filter before every lookup and explicit database select of id/firstName/lastName/phoneNumber/email/role/city/shopName/isActive/createdAt/updatedAt only. Reuse existing normalization where available, exact phone/email and case-insensitive name matching, explicit id AND query, stable createdAt/id ordering and default 25/max 100 pages. Never return sanitizeUser wholesale or mutate stored customer data while searching. Depends on T039–T040.

- [X] T042 [US3] Implement activation-only mutation in `lib/mcp/customers.ts` with required stable id/isActive/operationId, locked target and current-role recheck after actor/grant/receipt locks, no-op for same status and atomic effect/receipt/audit. Forbid ADMIN/AGENT, profile/role/credit changes and stale deleted-account recreation; safe receipt includes id/status/time only. Depends on T041.

- [X] T043 [US3] Register customers_list/customers_get/customers_set_active in `lib/mcp/server.ts` and run `tests/api/mcp-customers.test.ts` plus `tests/unit/mcp/customers.test.ts` through the guarded runner. Verify search/read/status round-trip against existing browser-admin behavior, audit redaction, promotion race safety and grant scope narrowing; keep existing `app/api/admin/users/[id]/route.ts` role contract intact. Depends on T042; integrate after US2 edits to the shared server file.


**Checkpoint**: Customer support workflow works independently of content mutation logic, with no staff/profile/financial write surface.

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Complete release evidence and relevant quality gates for the whole approved feature; these tasks do not authorize a live deployment or modifying the owner's client configuration.

- [X] T044 Implement/run `tests/mcp/performance.test.ts` with 10000 synthetic customers and five active connections in one isolated guarded scenario; measure p95 reads<=2s and draft/customer writes<=5s excluding media/reasoning. Exercise below documented quotas and assert429/503 separately so quota failures are not counted as successful fast reads; report hardware/process count/dataset/request sizes and remove only fixture-owned rows/media. Record evidence in `docs/mcp-server.md`. Depends on all stories.

- [X] T045 Complete cross-cutting regressions in `tests/api/mcp.test.ts`, `tests/api/mcp-audit.test.ts`, `tests/api/mcp-media.test.ts` and `tests/mcp/stdio.test.ts`: all 13 strict schemas, forged/missing Content-Length, input/result caps, quotas across process restarts, invalid-origin/no-origin cases, unknown tools/versions, cancellation, stale discovery, untrusted text, expired receipts/tombstones, storage/service failure and absent credentials. Assert no raw secrets/private inputs in errors/stdout/logs/audits. Depends on T044.

- [ ] T046 Execute the full `specs/051-website-mcp-server/quickstart.md` workflows on one release in Codex/Claude Code/Inspector via direct HTTP and local stdio: identity/read-only denial, Persian banner upload/draft/publish/restore, customer status round-trip and live revocation. Verify public media, hydration/interaction and Persian RTL at360–390px and desktop in a real browser; record exact versions/protocols/setup timings/upload limits and observed outcomes in `docs/mcp-server.md`. Fix any required-client failure before claiming support; use private test configs only. Depends on T045.

- [X] T047 Finish operator/release guidance in `docs/mcp-server.md` and `.env.example`, verify `tools/deploy/preflight.mjs` and standalone tracing using a non-production build, and document HTTPS/host-origin trust, reverse-proxy 60/minute burst20 pre-auth limits,28 MiB body/60s timeout, persistent media, hourly bounded maintenance and MCP_ENABLED rollback retaining data/tombstones. Do not deploy, alter host scheduler, issue production tokens or run production schema commands. Depends on T046.

- [X] T048 Run `npm run typecheck`, relevant guarded MCP/layout/media/auth/profile regression suites and `npm run deploy:build` from `package.json`; coordinate any necessary Next-server restart after build and verify working browser chunks. Run `graphify update .` after code changes per `CLAUDE.md`, review generated output scope and record exact gate results/limitations in `docs/mcp-server.md`. Do not repeat passing broad suites without a new failure/change. Depends on T047.

- [ ] T049 Reconcile actual implementation and evidence with `specs/051-website-mcp-server/spec.md`, `plan.md`, `contracts/`, `quickstart.md` and `tasks.md`, updating statuses only for work proved complete. Map every FR/SC to implemented validation, preserve owner changes after a final `git status --short`, and update Beads if available; otherwise report its exact unavailability and remaining work without claiming issue completion. No automatic commit/push. Depends on T048.


## Dependencies & Execution Order

### Phase dependencies

| Phase | Tasks | Prerequisite | Completion outcome |
| --- | --- | --- | --- |
| Setup | T001–T003 | Existing approved artifacts | Safe checkout/config/dependency preparation |
| Foundation | T004–T015 | Setup | Shared secure persistence and operator grant issuance |
| US1 (P1) | T016–T023 | Foundation | Independently demonstrable read-only HTTP/stdio integration |
| US4 (P1) | T024–T028 | US1 | Complete operator audit/lifecycle/retention controls |
| US2 (P1) | T029–T038 | US1 + US4 | Content/media workflow with audited atomic writes |
| US3 (P2) | T039–T043 | US1 + US4; integrate shared server edits after US2 | Customer read/activation workflow |
| Cross-cutting | T044–T049 | All stories | Performance, real-client/browser proof, deployment readiness and handoff |

Dependency graph: `Setup -> Foundation -> US1 -> US4 -> {US2, US3} -> Final validation`. The braces indicate business independence, not concurrent editing permission. Actual single-agent implementation order is US1, US4, US2, US3. T039–T042 depend on shared access/receipt infrastructure, not content business behavior; T043 follows US2 because both stories register tools in `lib/mcp/server.ts`.

Within unmarked work, use task-number order plus explicit dependencies. Tests are authored before their story implementation. A deliberately failing test is a temporary red phase, not a phase-completion result. Schema/model tasks T004–T007 share a file and must be sequential. Shared registration/schema/audit files and `package.json` edits must also be sequential. No write handler is discoverable before its business transaction, permission, receipt and audit behavior is complete.

### Independent file opportunities per story

The template's parallel examples are retained as dependency information only; this project uses one agent, so author the paired files sequentially. Do not spawn workers or run resetting database suites simultaneously.

| Story | Independent authoring pair after prerequisites | Shared integration boundary |
| --- | --- | --- |
| US1 | T016 API/schema tests and T017 stdio subprocess tests | T018–T021 server/route/bridge integration follows |
| US4 | T024 lifecycle tests and T025 audit/retention tests | T026–T027 access/audit/maintenance integration follows |
| US2 | T029 content tests and T030 media/recovery tests | T031–T037 store/media/server/maintenance integration follows |
| US3 | T039 customer API tests and T040 pure normalization tests | T041–T043 narrow customer service and tool registration follow |

No setup/model task receives `[P]` because its dependency or shared file would make that marker misleading. Exactly eight test-authoring tasks are marked `[P]`.

## Requirement & Acceptance Traceability

| Requirements / outcomes | Principal task coverage |
| --- | --- |
| FR-001–003; SC-001 | T002–T003, T016–T023, T046 |
| FR-004–006; SC-003 | T004, T009–T010, T014–T015, T019–T020, T024–T028, T045 |
| FR-007–010; SC-002/004 | T018, T029–T038, T046 |
| FR-011–013; SC-005 | T039–T043, T046 |
| FR-014; SC-008 | T031–T034, T043, T048 |
| FR-015; SC-006 | T006, T011–T012, T015, T020, T025–T028, T033, T035, T042, T045 |
| FR-016–017; SC-004 | T005, T009, T012, T016–T022, T029, T033, T035, T039, T042 |
| FR-018; SC-007 | T007, T013, T020, T030, T035–T037, T044–T045 |
| FR-019 | T009–T011, T016–T017, T020–T021, T024–T026, T029–T030, T032, T035, T039–T043, T045 |
| FR-020 | T014, T023, T026–T028, T037–T038, T046–T049 |
| FR-021; SC-002 | T029–T038, T040–T041, T046 |

## Implementation Strategy

### MVP first

Complete T001–T023 and demonstrate US1: the same HAMI instance can be read from three supported client targets with revocable read-only grants and direct-write denial. Foundation includes real grant management, auditing and quotas, so this MVP does not depend on fake credentials or bypasses. Customer-specific tools remain absent until US3; homepage reads satisfy the independent allowed-record flow.

### Incremental delivery

After the read-only checkpoint, complete US4 operator inspection/retention, then US2 content publishing, then US3 customer access. Each story has its own tests and independent acceptance criteria above. Complete T044–T049 before describing the full feature as ready for release. Deployment, production token issuance, scheduling, committing and pushing remain separate actions governed by current user authorization.

### Scope limits

Do not add OAuth hosting, a blog/CMS, new pages/editor/admin UI, staff/role management, payments/refunds, messaging, bulk export, arbitrary HTTP/filesystem tools, generalized adapters or extra deployed services. If an implementation gap is found, resolve it against the existing contracts rather than silently expanding feature scope.

## Task Generation Validation

Generated 49 unchecked, sequentially numbered tasks: Setup 3; Foundation 12; US1 eight; US4 five; US2 ten; US3 five; Cross-cutting six. Every task has an explicit repository path; all 28 story tasks have the correct US label and all 21 shared tasks omit it. Eight independent-authoring tasks carry `[P]`. These are planned tasks, not executed implementation results.

Pre/post-task extension hooks: `.specify/extensions.yml` is absent, so none apply. Beads remains unavailable (`bd prime`: `command not found: bd`); issue synchronization/completion is not asserted. No code, database, dependency installation, client configuration, deployment, commit or push is performed by task generation.


## Authorized remediation acceptance

U1: T030/T035/T037 must simulate successful commit followed by lost acknowledgment, then verify locked reconciliation preserves the completed file. U2: T005/T030/T035/T037 persist and validate complete uploadIntent before IO and recover without original input. U3: T016/T018 test cursor-based UTF-8 bounded document fragments, escaping, oversized sections and exact reconstruction. I1: T012 applies operationId to MCP tool mutations; T014 intentionally preserves grant-management exception.

## Phase 8: Convergence

- [ ] T050 Complete the blocked Claude Code HTTP/stdio acceptance trials in `tests/mcp/clients.test.ts` after authorized account access is restored, record actual negotiated revisions/setup timing/upload observations in `docs/mcp-server.md`, then finish T023/T046/T049 per FR-001, FR-002, SC-001, SC-002 and SC-005 (partial). The installed Claude Code 2.1.333 account currently reports an account hold before inference/tool execution. Codex 0.179.0 and Inspector 2.19.0 completed both transports; planned Codex 0.167.0 was not available/tested.

Implementation evidence: [verification/README.md](verification/README.md). Forty-six original tasks are complete. T023/T046/T049 and convergence T050 remain open; the full three-client release is not certified. No deployment, scheduler change, production token issuance, commit or push was performed. Beads remains unavailable.
