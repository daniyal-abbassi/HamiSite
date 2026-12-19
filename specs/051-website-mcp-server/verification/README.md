# Feature 051 implementation evidence

Verified 2026-12-20. The 13-tool implementation is built and locally verified. The final three-client release gate remains open because the signed-in Claude Code account is on hold before inference or MCP tool use. See T023/T046/T049/T050 and [the operator guide](../../../docs/mcp-server.md).

## Implemented scope

- Per-request scoped HTTP SDK server, legacy stateless compatibility and a fixed-destination stdio bridge.
- Site identity, bearer-only grants, live scope/admin checks, administrator grant/audit endpoints and committed PostgreSQL quotas.
- Bounded snapshot-bound layout fragments; strict editor-derived input schemas; draft validation/save, explicit publish, historical version listing and draft-only restoration.
- Code preservation, stale revision refusal, empty-publication confirmation, field issues for unavailable media and unchanged existing browser restoration behavior.
- Shared browser/MCP media validation, canonical base64 input, durable upload intent, staging, finalization and host maintenance using the same operation locks. A lost commit acknowledgment preserves a successful file/receipt.
- Minimal customer search/profile projection and activation-only updates, with staff exclusion and role recheck after target locking.
- Atomic database mutation/receipt/audit, replay and expired-result refusal, bounded retention cleanup, safe errors and bridge error-category preservation.

No additional UI, OAuth service, arbitrary URL/path/SQL tools, payment operations or third-party framework was added. Existing package pins and owner edits were preserved.

## Validation results

| Check | Result |
| --- | --- |
| Full project `npm run typecheck` | Passed. The previous MCP fragment-result `unknown` errors were fixed by preserving the result helper's generic data type. |
| Guarded MCP/layout/media/auth/profile/admin-user regression command below | 135 passed, 7 opt-in tests skipped across 22 files. |
| Expanded `tests/api/mcp-media.test.ts` after the broad run | 8 passed, including exact decoded 8 MiB images/20 MiB videos, oversize refusal, storage failure, interrupted rename, live-intent exclusion, revoked pending upload, lost committed acknowledgment and concurrent recovery. Boundary fixtures test byte limits/sniffing; they do not claim decoded video playback. |
| Expanded `tests/mcp/stdio.test.ts` after the broad run | 9 passed, including a full 20 MiB video byte fixture and live scope-denial error preservation. The latter regression failed before the bridge error-category fix. |
| `node --test tools/database/safety.test.mjs` | 6 passed; reset/migrate/seed shortcuts refuse before reaching the deliberately invalid database URL. |
| Real Codex 0.179.0 app-server client | HTTP and stdio content/customer workflows passed without a model-generated turn; scope narrowing and live revocation denied later calls. |
| Real Inspector 2.19.0 CLI | HTTP and stdio content/customer workflows passed; revoked credentials denied. |
| Claude Code 2.1.333 | Blocked: signed-in account on hold before inference/tool execution. No alternative credential or provider was used. |
| Isolated `npm run deploy:build` | Passed; Next compiled/type-validated/static-generated, standalone assets copied. |
| Actual `.next/standalone/server.js` | Started and served compiled MCP upload/draft/publish/restore and browser acceptance successfully. SDK/recovery code worked from the artifact. |
| Deployment preflight on an isolated staging configuration | 9/9 passed. The preflight detector now recognizes the existing `node tools/database/refuse-reset.mjs` guard. Loopback canonical URL rejection is intentional and was not relaxed. |
| Compiled production Playwright acceptance | Passed: private draft, public publication, one version on replay, decoded media, working banner link, draft-only restore, and activation matching the existing session-authenticated admin API. |
| 360/390/1280px browser captures | No horizontal overflow; no page errors or failed client chunks; inspected captures. |
| `git diff --check` | Passed. |
| `graphify update .` | Completed; optional SQL extractor unavailable. |

The broad guarded command was:

```bash
npm test -- tests/api/mcp.test.ts tests/api/mcp-grants.test.ts tests/api/mcp-access.test.ts tests/api/mcp-audit.test.ts tests/api/mcp-content.test.ts tests/api/mcp-media.test.ts tests/api/mcp-customers.test.ts tests/unit/mcp tests/mcp tests/api/site-layout.test.ts tests/api/site-media.test.ts tests/api/auth.test.ts tests/api/auth-profile.test.ts tests/api/admin-users.test.ts
```

The seven skipped cases are six opt-in real-client trials and the separate compiled-browser fixture; real-client and browser results are recorded separately above. One earlier broad-run process ended with SIGTERM before a summary; its complete rerun passed. The frontend-only configuration excludes the database-backed MCP subtree, which must use the guarded runner.

## Client, browser and performance artifacts

- [Codex HTTP](codex-http.json), [Codex stdio](codex-stdio.json)
- [Inspector HTTP](inspector-http.json), [Inspector stdio](inspector-stdio.json)
- [Claude blocker](claude-blocked.json)
- [Compiled browser workflow](browser.json)
- [360px banner](banner-360.png), [390px banner](banner-390.png), [1280px banner](banner-1280.png)
- [10,000 synthetic customer performance trial](performance.json)

Client artifacts record operation/version references from isolated fixtures, not production identifiers. Captures use a valid synthetic one-pixel image and explicitly named Persian test banner. Performance used five active SDK HTTP connections, one Node HTTP process, 10,000 synthetic customers plus two baseline customers, 25 reads and 30 status/draft assignments. Exact p95 values, hardware and runtime are in the JSON; reads passed <=2s and writes <=5s. Quota/admission errors are tested separately and are not counted as successful fast reads.

Wire tests explicitly exercised 2025-03-26, 2025-06-18, 2025-11-25 and the correctly enveloped 2026-07-28 revision. Final per-client negotiated revision/setup timing observations still belong to T023/T046/T050. The planned older Codex 0.167.0 was not installed/tested. Native Codex/Inspector trials exercised a small valid image; maximum-size HTTP/SDK-stdio uploads have separate byte-boundary tests rather than an unproved claim about every host client's limit.

## Requirement review

Twenty-one FRs, eight SCs, the ten core plan decisions (identity, scopes, transport, quotas, receipts, atomic audit, content guard, media recovery, customers, deployment) and four constitutional principles were reviewed.

| Requirement group | Evidence |
| --- | --- |
| FR-001–003 / SC-001 | Raw protocol/SDK tests, fixed instance/URL checks and real Codex/Inspector trials. Claude remains open. |
| FR-004–006 / SC-003 | Grant/admin endpoint tests, per-request scopes, two-grant/site/admin-state denial, revocation ordering and stale-client denial. |
| FR-007–010 / SC-002/004 | Content/media tests, concurrent publication replay, Code/restore guard, stale save, missing media, publish-only grant and empty safeguard; compiled browser publication. Three-client SC-002 remains open. |
| FR-011–013 / SC-005 | Customer field allowlist, normalized exact queries, no-op/replay, protected staff and a barrier-controlled promotion race; real client and existing admin API round-trip. Claude remains open. |
| FR-014–017 / SC-006/008 | Shared business cores, existing browser/auth regressions, audit-failure rollback, safe SDK-stage rejection, retained receipts/tombstones, lost upload acknowledgment and explicit recovery. |
| FR-018 / SC-007 | SQL quotas, forged/missing lengths, streamed body caps, five-request admission/cancellation, media boundaries and the 10k/five-client benchmark. |
| FR-019–021 | Strict scopes/schemas, fixed endpoint/no local path, staff/secret exclusion, redacted errors/audit, Persian content/media/browser proof and operator procedures. |

Convergence found one remaining acceptance gap, recorded as T050. No new application feature scope was inferred. The implementation is not declared fully released while the required Claude trial is unavailable.

## Workspace and deployment safety

The existing dev server's build directory was preserved. Production-style building and serving used `/tmp/hami-mcp-build._lk5gawv`; all mutation/locking fixtures used the guarded separate test database. The isolated QA server was stopped afterwards and its private credential file removed.

No live deployment, production schema command, blind reseed, real-customer mutation, host scheduler, owner-client configuration edit, commit or push occurred. Existing unrelated owner changes and the Telegram repair were preserved. `bd prime` is unavailable (`bd: command not found`); no replacement tracker was created. `.specify/extensions.yml` is absent, so no implementation/convergence hooks apply.
