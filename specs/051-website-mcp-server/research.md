# Research evidence: Website MCP Server

**Researched**: 2026-12-17
**Purpose**: Source evidence and resolved implementation decisions for `/speckit-plan`.

**Planning research updated**: 2026-12-17. No dependencies installed or application code changed.

## Standards and client interoperability

- The [MCP transport specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) defines stdio and Streamable HTTP bindings. Protocol semantics are shared across transports, but older revisions have different lifecycle behavior. **Implication**: support local and remote use, and test actual client/protocol combinations rather than assuming every MCP client is interchangeable.
- The [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) describes OAuth-based authorization for HTTP and environment-sourced credentials for stdio. **Implication**: local process access and remote sign-in need distinct documented setup; existing browser cookies are not a portable MCP credential strategy. Remote credential choice must be validated against each target client during planning. This authorization page describes client/server interoperability, not HAMI business permissions.
- [Official OpenAI documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) lists stdio and Streamable HTTP support for Codex hosts, including bearer-token and OAuth support for HTTP. It distinguishes direct local configuration from ChatGPT web plugins. **Implication**: Codex interoperability does not automatically imply a ChatGPT web integration; the latter is outside this first-release compatibility promise.
- [Claude Code's MCP documentation](https://code.claude.com/docs/en/mcp) documents local stdio and remote HTTP connections and client-side permission controls. **Implication**: test Claude Code directly; server authorization must hold independently of client approval settings.

## Open-source candidates and patterns

| Source | Relevant evidence | Assessment for HAMI |
| --- | --- | --- |
| [Official TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | Official server/client SDK with transport and authorization support; its current README identifies v2 as stable and v1 as a separately maintained line. | Preferred starting candidate given HAMI's existing TypeScript code. Verify package versions, licenses, and target-client compatibility during planning; do not copy older v1 tutorials blindly. |
| [WordPress MCP Adapter](https://github.com/WordPress/mcp-adapter) | Exposes registered website abilities, with transport authentication and individual ability permission checks. Supports HTTP and stdio. | Useful reference for exposing existing website actions selectively. It targets WordPress/PHP and is not a drop-in integration for HAMI. No reason to port its CMS framework. |
| [GitHub MCP Server](https://github.com/github/github-mcp-server) | Supports selecting toolsets or individual tools and a read-only mode that overrides write selections. | Useful precedent for bounded tool discovery and read-only defaults. It serves GitHub rather than HAMI records, so reuse the pattern rather than fork the server. |

No reviewed server is established as a ready-made connector for this custom website. This is a scoped assessment of the reviewed projects, not an exhaustive claim about every public repository. No third-party code was installed or copied.

## Existing HAMI capabilities inspected

Navigation began with `graphify query "admin content layout draft publish customer user management authorization"`, followed by focused source reads.

- `lib/site-layout/store.ts`: only `home` is currently a managed layout key. Drafts have revision checks; publication and version operations already exist. Preserve its transactional safeguards. Source inspection confirmed existing restoration also publishes immediately; MCP needs a separate draft-only operation, detailed below.
- `lib/site-layout/schema.ts`: announcements, banners, images, existing built-in sections, and embedded-code sections already have validation. The first release intentionally excludes agent-authored embedded code and new CMS content types.
- `app/api/admin/layouts/[key]/draft/route.ts`: saves validated layout data with an expected revision.
- `app/api/admin/layouts/[key]/publish/route.ts`: publication receives an expected revision and retains the explicit empty-page safeguard.
- `lib/site-layout/route-helpers.ts`: existing layout routes depend on admin authorization through the browser-oriented authentication layer.
- `app/api/admin/users/route.ts`: existing admin listing supports pagination and role filtering, but does not implement the proposed name/phone/email search. Search and customer-only filtering are new bounded requirements.
- `app/api/admin/users/[id]/route.ts`: existing updates include both roles and activation. The MCP contract deliberately narrows this to customer activation only and must not expose the broad updater unchecked.
- `lib/auth.ts`: `sanitizeUser` removes credentials but still returns fields such as national identifiers and business-license numbers. Reusing its entire output would violate the proposed minimal customer-field contract.

## Resolved planning decisions

### 1. SDK and deployment

**Decision**: Use official server/client2.5.0 in the existing Next.js Node app, with a web-standard MCP handler and a small SDK-based stdio bridge. Pin Inspector2.19.0 for independent client testing. Preserve application Zod3 and use SDK `fromJsonSchema` for strict tool envelopes; nested layout validation remains in the existing validator.

**Evidence**: `npm view @modelcontextprotocol/server version engines peerDependencies --json` and the matching client query returned2.5.0, Node>=20; dependencies show SDK-private Zod^4.2.0. Installed repository versions are Zod3.25.76 and TypeScript5.9.3. The [SDK web-runtime guide](https://ts.sdk.modelcontextprotocol.io/v2/serving/web-standard.html) documents Request/Response integration, per-request factories, explicit host/origin guards, and caller-supplied verified auth. The [schema guide](https://ts.sdk.modelcontextprotocol.io/v2/advanced/schema-libraries.html) documents validated JSON Schema registration.

**Rationale**: Reuse the deployed runtime and official protocol handling without globally upgrading existing validation or adding another HTTP framework.

**Alternatives considered**: v1 SDK (older separately maintained line); separate Express/FastMCP service (extra deployment and business wiring); WordPress adapter fork (wrong platform); upgrading the entire app to Zod4 (unrelated blast radius).

### 2. Authentication and lifecycle

**Decision**: Manually provisioned bearer grants, one per connection, bound to deployment siteId and current active ADMIN. Store SHA-256 token digests; default30-day expiry, maximum90 days; subset-only scope updates and terminal revocation. Existing session-protected admin endpoints issue/restrict grants and inspect audit records. Stdio reads its token from environment and forwards it only to its fixed endpoint.

**Evidence**: The [official OpenAI MCP guide](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) documents bearer-token environment configuration, and [Claude Code's HTTP setup](https://code.claude.com/docs/en/mcp) documents bearer headers. Existing `withAuth` enforces origin/session/ADMIN gates for browser administration. MCP's standard OAuth flow is a separate interoperability option, not HAMI authorization rules.

**Rationale**: Meets the selected clients' supported connection modes, revocation and ownership without building an OAuth authorization server. Reject unknown origins and hosts independently of cookie-authenticated routes.

**Alternatives considered**: Browser session copying (nonportable and overprivileged); direct client database access (bypasses validation); public/anonymous endpoint (violates spec); OAuth server (unneeded for named v1 clients). OAuth-only hosted clients are explicitly not claimed supported.

### 3. Protocol compatibility and clients

**Decision**: Use SDK stateless legacy compatibility with2026-07-28 and supported2025 revisions; no persistent protocol sessions or separate legacy SSE service. Test Codex0.167.0, Claude Code2.1.333 and Inspector2.19.0. Installed CLI versions were read locally; no connection was configured or tested during planning.

**Evidence**: The [legacy compatibility guide](https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients.html) documents stateless2025-era compatibility and405 for legacy GET/DELETE. The current [HTTP binding](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) distinguishes newer per-request metadata from older session behavior.

**Rationale**: Use a maintained compatibility layer rather than hand-coded handshakes; retain the same tool semantics across transports.

**Alternatives considered**: Modern-only endpoint (avoidable client exclusion); handwritten2025 initialize handling (protocol drift); persistent sessions (no feature needs them). Actual tests, rather than documentation alone, decide the release compatibility table.

### 4. Transactions, replay and audit

**Decision**: Add grant, operation-receipt, audit-event and rate-bucket tables. Extract only save/publish transaction cores needed for atomic agent mutation+receipt+audit. Use caller operationId plus canonical-input digest; retain small results30 days and replay tombstones through90 days after grant terminal time. Revalidate the public page after committed publication and its replay.

**Rationale**: Existing layout transaction wrappers cannot be composed with an independent audit transaction. Existing publication also does not increment draftRev, so expectedRev alone cannot prevent duplicate publications. A unique receipt resolves concurrent/lost-response replay without changing browser semantics. Separate audit rows retain rejected and replay attempts, while receipts represent one effect.

**Alternatives considered**: Existing log-only admin audit (not atomic); retrying routes directly (duplicate effects); JSON-RPC id as idempotency key (transport rather than business identity); permanent full-input storage (unnecessary content/PII retention). Database-down rejection audit cannot be durable; fail closed for mutations and emit only a redacted infrastructure event.

### 5. Restore and protected content

**Decision**: Add a draft-only historical restoration operation sharing existing lookup/validation/save logic. Preserve existing browser restore behavior. Agent saves/restores preserve embedded Code sections exactly by id/content under the layout lock.

**Evidence**: `restoreVersion` currently creates a RESTORE version AND changes publishedVersionId and draft. Calling it from the agent would immediately make historical content live. Its browser route and existing tests depend on that behavior.

**Rationale**: Meet explicit draft/publish separation without breaking the visual editor. Enforce the executable-content boundary even when writing a complete layout or restoring history.

**Alternatives considered**: Changing browser restore globally (contract regression); exposing restore unchanged (unauthorized publication); raw JSON pass-through (Code edits can be smuggled through broad layout saves).

### 6. Customer and media reuse

**Decision**: Customer selectors constrain RETAIL/WHOLESALE before querying and use explicit field selection; activation is the only write. Extract existing media byte validation/persistence into a shared helper. Transfer media as bounded base64 tool input, with generated filenames, durable upload intent, staging, and recovery. Media discovery combines current content references with retained successful upload receipts.

**Rationale**: Existing `sanitizeUser` includes national/business identifiers; the broad admin PATCH accepts roles. Neither is a safe MCP contract without narrowing. Existing media limits are8MiB image/poster,20MiB video and dimensions1–10000; byte sniffing and filename rules already exist. Upload dimensions are caller-provided, not decoder-verified. Staging and durable intents address filesystem/database crash boundaries without a new media library or worker service.

**Alternatives considered**: Proxying arbitrary admin routes (too broad); changing global customer DTO (breaks browser clients); URL-fetch uploads (SSRF/new dependency); accepting local paths (nonportable/filesystem authority); new asset CMS/table (not needed for bounded reuse). Large base64 payloads have client-specific limits that must be recorded in real trials.

### 7. Operational limits and validation

**Decision**: Use PostgreSQL counters patterned on existing OTP row-locking, separate quota records and committed limiter transactions. Limits:60 reads/30 mutation attempts/6 uploads per grant per minute; aggregate600/150/20 respectively; media128MiB/grant/hour and1GiB/site/hour. Body cap28MiB upload,8MiB other tools; result pages512KiB max, customer pages100 max. Per-process admission5 requests/2 uploads; existing host scheduling runs bounded maintenance hourly.

**Rationale**: Concrete limits satisfy the specification without adding Redis or a background service. Cross-process quotas remain durable. Retention and orphan recovery run from a small operator script. Reverse-proxy pre-auth limits protect requests before grant resolution.

**Alternatives considered**: In-memory-only throttling (restart/multiple-process bypass); unbounded queues and uploads (memory exposure); fresh development reseed for testing (data loss). Existing guarded test tooling requires separate test/development database identities, stronger than the older separate-schema guidance. Use it unchanged.

### Research completion

All engineering unknowns from the specification are resolved in [plan.md](plan.md), [data-model.md](data-model.md) and [contracts](contracts/). Implementation still must prove SDK bundling, exact protocol negotiation, browser regressions, client uploads, and performance; those are acceptance gates rather than unanswered design questions. Research was performed by the single checkout owner in accordance with AGENTS.md; no research agents were spawned.

## Workflow status

- Active template resolved using `specify preset resolve spec-template`: `.specify/templates/spec-template.md`.
- Sequential numbering selected from `.specify/init-options.json`; the next available feature is `051`.
- `.specify/extensions.yml` does not exist: no pre- or post-specification hooks apply.
- Beads tracking is unavailable: `bd prime` returned `zsh: command not found: bd`. Neither the project nor global Beads skill file was present at the instructed paths. No alternative task tracker was created.
- Existing uncommitted changes belong to the owner and were left intact. No branch, commit, push, database change, or live publication was performed.
- Planning setup resolved feature051 through `.specify/feature.json`; its reported branch is a feature identifier, while the actual checkout remains `feat/049-visual-section-manager`. No planning extension hooks exist either.

## Follow-up analysis remediation

U1: Distinguish confirmed rollback from lost commit acknowledgment; reconcile persisted receipts under authority/operation locks before cleanup. U2: Persist complete uploadIntent metadata before IO so recovery does not depend on lost client arguments. U3: Use snapshot-bound JSON document fragments with actual encoded-result sizing instead of section-count pages. I1: Scope operationId guarantees to MCP tool mutations; retain the documented browser-admin grant exception. The authoritative details are in [contracts](contracts/); T005/T012/T014/T016/T018/T030/T035/T037 cover the corresponding implementation and failure checks.
