# Data Model: Website MCP Server

**Feature**: [spec.md](spec.md) | **Date**: 2026-12-17

All changes are additive to the current Prisma schema, preserving the owner's existing uncommitted changes. Store timestamps in UTC. Identifiers presented as UUIDs are validated before querying. Use PostgreSQL/Prisma transactions, not a second data store.

## Existing entities reused

- `User`: existing administrator authority and RETAIL/WHOLESALE customer records. Grant author must remain active ADMIN. New grant/audit relations must not cascade away evidence on user deletion; prefer Restrict for grant authors and nullable SetNull references with immutable numeric actor snapshot on audit rows.
- `SiteLayout`: existing `key=home`, draft JSON, `draftRev`, attribution, published-version pointer. No agent-specific copy of content.
- `SiteLayoutVersion`: immutable publication snapshots and existing 20-version restorable window. Draft restoration does not create a live version; the existing browser restore behavior remains unchanged.
- Existing filesystem media: existing filenames and byte-sniffed formats; no new public filename grammar.

## McpGrant (`mcp_grants`)

| Field | Type / invariant |
| --- | --- |
| id | UUID primary key, public token prefix |
| siteId | Text matching configured `MCP_SITE_ID`; immutable |
| label | Trimmed 1–80 characters, operator description |
| tokenDigest | Unique 64-character SHA-256 hex; never expose through DTOs |
| authorizedById | Existing User FK, onDelete Restrict |
| scopes | Validated string array from the seven-scope allowlist |
| createdAt / expiresAt | UTC; expiry > creation, default 30 days, maximum 90 days |
| revokedAt | Nullable UTC; terminal revocation |
| updatedAt | UTC for grant changes |

Token wire format: `hami_mcp_<grantUuid>.<base64urlRandom32Bytes>`. Hash the complete exact token, with constant-time digest comparison after selecting the grant id. Tokens are never stored plaintext, placed in URLs, logged, or returned after creation. Default scopes: `content:read`, `customers:read`. Administrators may choose a narrower explicit set. Scope dependencies are enforced at issuance and narrowing. Rotation creates a new grant and revokes the old one; there is no refresh token.

State: active -> expired by clock or revoked by administrator; no reactivation. Permission narrowing and earlier expiry update the same record; adding permissions or extending expiry is rejected. Administrator role/deactivation changes invalidate access without editing grants.

Indexes: unique tokenDigest; `(authorizedById, createdAt)`, `(siteId, expiresAt)`.

## McpOperation (`mcp_operations`)

| Field | Type / invariant |
| --- | --- |
| id | Internal UUID primary key |
| grantId | Grant FK, Restrict |
| operationId | Caller UUID, unique with grantId |
| tool | Allowlisted mutation name |
| inputDigest | SHA-256 of canonical validated business input, excluding operationId; upload hashes bytes/metadata |
| target | Safe record identifier/layout key or generated upload filename; no arbitrary paths |
| state | PENDING, SUCCEEDED, FAILED |
| result | Nullable bounded JSON receipt, <=8 KiB; identifiers/revision/status/media metadata only |
| errorCode | Nullable allowlisted code; no raw messages or personal data |
| createdAt / completedAt | UTC; completedAt nullable only for pending uploads |
| resultExpiresAt | 30 days after completion |
| retainUntil | At least grant terminal time +90 days, and after result expiry |
| mediaDigest / mediaBytes | Nullable SHA-256/size for upload recovery only |
| uploadIntent | Immutable validated JSON required for uploads before IO: purpose, detected MIME/kind/extension, width/height, byte count, SHA-256, generated final/staging basenames; retained until recovery completes |

For database writes, insertion, business effect, receipt success and success audit commit together; PENDING is not committed separately. A rollback leaves no committed effect; record the rejection in `McpAuditEvent`. For uploads only, PENDING is a durable intent preceding file writes. Recovery may transition PENDING -> SUCCEEDED/FAILED after reconciliation. FAILED is terminal for that operationId. A completed retry with equal digest returns its receipt; unequal digest conflicts. A tombstone with cleared result returns RESULT_EXPIRED without executing again.

Unique `(grantId, operationId)`; indexes `(state, createdAt)`, `resultExpiresAt`, `retainUntil`. Cleanup may clear result JSON while keeping the digest, outcome, and target. Never prune keys for an active grant. Extending retention when a grant becomes terminal is part of grant-management transaction semantics.

## McpAuditEvent (`mcp_audit_events`)

| Field | Type / invariant |
| --- | --- |
| id | UUID event/correlation reference |
| actorUserId | Nullable User FK SetNull |
| actorIdSnapshot | Nullable original numeric user id |
| grantId | Nullable Grant FK Restrict; null for unknown/invalid identities |
| operationId | Nullable UUID provided for mutations |
| tool / target | Allowlisted operation name and validated record identifier; invalid target omitted |
| outcome | STARTED, SUCCEEDED, REJECTED, REPLAYED, RECOVERED |
| errorCode | Nullable allowlisted error code |
| createdAt | UTC timestamp |

Append-only application behavior; 180-day default retention, independent of receipt payload cleanup. No customer fields, content bodies, bearer digests, raw request parameters, or uploaded bytes. Use correlation ids in infrastructure logs. Unknown/malformed tokens do not get copied into identity columns. Known-grant denials are persisted when the database is available; infrastructure failures are distinguished from durable audit success.

Indexes `(grantId, createdAt)`, `(actorIdSnapshot, createdAt)`, `(operationId, createdAt)`. Audit reads are authenticated browser-admin only, paginated 25/default and 100/max, filterable by grant, operationId, safe tool, outcome, and UTC date range.

## McpRateBucket (`mcp_rate_buckets`)

Key primary string containing scope/grant/window; integer count >=0, windowStartedAt, expiresAt. Use database upsert/increment with row locking patterned on existing OTP buckets, without sharing their records or quotas. Grant read, write, and upload quotas commit in a separate short limiter transaction so a denied business transaction cannot roll back consumption. Apply the aggregate admission counter as a separate bucket in the same limiter transaction. Rejections return retry time to the next UTC window; cleanup removes expired buckets after one hour. Reverse proxy separately handles unauthenticated traffic.

## Customer projection and validation

Select only `id`, `firstName`, `lastName`, `phoneNumber`, `email`, `role`, `city`, `shopName`, `isActive`, `createdAt`, `updatedAt`. Never serialize `sanitizeUser()` wholesale. Roles always RETAIL/WHOLESALE, including single-customer reads. Text query length 1–100; optional exact id is a positive integer; page >=1, pageSize 1–100 (default25). Name search uses case-insensitive contains over existing name fields; phone/email matching uses normalized exact match, not a data export. Normalize Persian/Arabic digits in phone queries using existing normalization where available; do not rewrite stored data.

Customer activation update: row lock -> recheck customer role -> set isActive only -> append success receipt/audit in same transaction. Same status is a successful no-op. No role writes, staff selection, deleted-account recreation, or customer data in receipts.

## Content invariants

Layout constraints continue through existing `layoutSchema`, `validateLayout`, singleton/addability restrictions and referential media checks. Agent input additionally rejects unknown nested keys. Under the layout lock, compare all Code sections by id and full data; their set/content cannot change. Retained version reads obey the current 20-version visibility window. Restoring a historical version validates it and applies the same Code guard before writing only draft JSON and incrementing draftRev. Existing publishedVersionId is untouched until explicit publish.

Publication receipt includes siteId, layout key, operationId, versionId, expected draft revision and committed time; no content snapshot. Revalidation after commit/replay is safe to repeat. Customer receipt includes only id, resulting status and time. Upload receipt includes generated media reference, byte count, kind, dimensions, and digest; durable file intent protects crash recovery.

## Test and deployment implications

Add tables with reviewed `db:push`; no migration baseline/reset/reseed. Extend guarded test cleanup order: audits and operations, rate buckets, grants, then existing users. Avoid cascade cleanup that would hide missing FK handling. Dedicated synthetic performance data goes into a separate test database and is deleted only by its explicit fixture ownership ids.

## Upload intent and reconciliation invariants

PENDING uploads must persist strict uploadIntent metadata (<=2 KiB) before IO: purpose, detected MIME/kind/extension, validated width/height, byte count, SHA-256, server-generated final/staging basenames. Retain it independently of result JSON until recovery completes, then retain it with the operation tombstone. Validate filename grammar, enum/dimension limits and digest/size consistency as specified in [the access contract](contracts/access-and-transport.md#upload-recovery).

A thrown commit/connection error does not establish rollback. Under actor/grant/operation locks, reconciliation must check committed state using a fresh connection before any cleanup. SUCCEEDED is immutable and its file must survive; unresolved outcomes stay pending without deletion/reexecution. See the same contract for revoked-grant handling and exact failure tests.
