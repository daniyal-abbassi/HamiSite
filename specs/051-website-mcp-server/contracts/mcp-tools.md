# MCP Tools Contract

**Version**: 1 | **Server name**: `hami-website` | **Endpoint**: `/api/mcp`

This contract defines 13 tools, identical over HTTP and the local stdio bridge. Tool names remain stable across clients. Input envelopes are strict JSON objects (`additionalProperties:false`); validation includes existing business validators, not only advertised schemas. No generic execute, SQL, shell, filesystem, or arbitrary HTTP tool exists.

## Shared values and results

- `key`: literal `home` only.
- `id`, `versionId`: positive integer; `operationId`: caller-generated UUID, required for every mutation. Idempotency uses this value, never the JSON-RPC message id.
- `expectedRev`: integer >=0; `note`: optional trimmed <=200 characters.
- Every tool returns `structuredContent` plus a text content block containing the same JSON, for older clients. Success: `{ok:true, siteId, data, correlationId}`. Business failure: `{ok:false, siteId, error:{code,message,details?}, correlationId}` and MCP `isError:true`.
- Validation details contain only field paths and approved messages; never echo raw inputs, credentials, contents, database queries, or private profiles. Conflict details may contain `currentRev`; throttling details contain `retryAfterSeconds`.
- Transport authentication fails before dispatch with HTTP401/403. SDK protocol errors remain JSON-RPC errors; unsupported methods/versions never enter business handlers. All transport responses are `Cache-Control:no-store`.
- Tool descriptions and annotations identify readOnly/destructive/idempotent effects. Annotations are hints, not authority. All tools have `openWorldHint:false`; writes are idempotent only for a fixed operationId and identical validated arguments.

## Tool inventory

| Tool | Required scope | Input | Success data / behavior |
| --- | --- | --- | --- |
| `site_info` | Any active grant | `{}` | Configured siteId, site name, environment, canonical origin, protocol/server release, granted scopes, available tool names, validation limits, supported content types. No secrets or connection URLs with credentials. |
| `content_get` | content:read | `{key,view,cursor?}` | Canonical layout JSON string fragments with snapshotDigest, draftRev, publishedVersionId and nextCursor; concatenate all documentFragment strings then JSON.parse before editing/saving. Cursor validates view/key/snapshot; changed content returns CONFLICT. Full serialized tool result <=512 KiB including text/structured duplication. |
| `content_validate` | content:read | `{key,data,mode:"save"|"publish",expectedRev}` | Existing field issues/warnings, empty-page confirmation requirement, and agent editability issues; no persistence. Code preservation and reference checks use the stated current draft revision. |
| `content_save_draft` | content:draft | `{key,expectedRev,data,operationId}` | Save validated complete layout, preserving Code sections; return draftRev and existing warnings/deleted-section ids. Caller assembles a complete document from consistent pages before replacing a draft. No implicit publish. |
| `content_publish` | content:publish | `{key,expectedRev,note?,confirmEmpty?:true,operationId}` | Publish exactly the current inspected revision; return versionId, draftRev and committedAt. Replay returns same versionId; current authorization still required. |
| `content_list_versions` | content:read | `{key}` | Current restorable window (20 versions): id, source, summary, createdAt, restoredFromId. Omit administrator profile information. |
| `content_restore_draft` | content:restore | `{key,versionId,expectedRev,operationId}` | Validate retained snapshot, preserve Code guard, save only to draft and increment revision; return draftRev and restoredFromId. Does not call the existing immediate-publish browser restoration wrapper. |
| `media_list` | content:read | `{page?:1,pageSize?:25}` | Deduplicated valid references from current home draft/published content plus completed MCP uploads whose receipt metadata is retained. Include url/kind/dimensions where known, hasNextPage. Max100/page. No recursive directory listing or promise of historical inventory for every browser upload. |
| `media_upload` | media:upload | `{purpose:"image"|"video"|"poster",mimeType,width,height,dataBase64,operationId}` | Strict canonical base64 decoded bytes, byte-sniffed type and existing size/dimension checks. Return immutable site-media URL, kind, width, height, bytes, SHA-256. No remote URL, local path, caller filename, or inline script accepted. |
| `customers_list` | customers:read | `{id?,query?,page?:1,pageSize?:25}` | AND the optional exact id with query filtering, always constrained to RETAIL/WHOLESALE; stable createdAt/id descending ordering, total and hasNextPage. pageSize<=100. Query 1–100 chars: phone/email exact normalized match, otherwise case-insensitive contains on first/last name; id is an explicit field. No arbitrary filters or role option. |
| `customers_get` | customers:read | `{id}` | Allowlisted customer projection only, or NOT_FOUND for missing/staff ids. |
| `customers_set_active` | customers:manage | `{id,isActive:boolean,operationId}` | Recheck locked account role, update only isActive, return id/status/updatedAt. Already-requested status is a successful no-op. No role/profile/privilege fields allowed. |
| `operations_get` | Any active grant; original operation scope also required | `{operationId}` | Own grant's safe receipt/outcome only: PENDING/SUCCEEDED/FAILED, tool, safe target, small result or RESULT_EXPIRED. Other grants' ids return NOT_FOUND. No original arguments or personal fields. |

## Content envelope and guard

`data` is the current managed layout document, validated by the existing `layoutSchema` and `validateLayout`. Expose the actual supported schema/limits through `site_info` and tool input descriptions; avoid a second copy of business validation rules. Enforce additional-property rejection for agent documents recursively before the existing parser can strip unknown keys. Existing section singleton/addability restrictions and media reference validation continue to apply.

Agent-editable additions are announcements within the existing Hero, Banners and Image sections. Existing other built-ins may be preserved/reordered/hidden/removed according to existing rules; forbidden legacy/Hero additions remain forbidden. Existing Code sections may be moved but their ids and full serialized data must be unchanged. Creating/editing/removing Code is rejected, including when a historical snapshot would change Code. Restoring such a version returns a clear unsupported-content error; an administrator can use the existing browser workflow separately.

Use the current constraints for Persian content, required image alternative text, video posters, links, schedule validity, media dimensions1–10000, 60 maximum sections, and maximum10 banners/section. Do not silently drop fields, truncate layouts, or default missing facts to invented values. A publish-only grant may publish a valid existing draft, but cannot save edits or restore it.

## Media transport limits

Image/poster decoded bytes <=8MiB; video <=20MiB. Type checks reuse existing JPEG/PNG/WebP/AVIF and MP4/WebM sniffers; SVG/HTML/fonts and content-type spoofing are rejected. Strict base64 length check precedes allocation, then decoded size and sniffing are checked. Width/height follow the existing contract and are caller-declared aspect-ratio values, not verified claims from a media decoder.

Maximum MCP request body28MiB for upload; other tool requests8MiB. Enforce a streamed hard cap regardless of Content-Length; reverse-proxy cap is also28MiB. Configure stdio/SDK message limits accordingly and test exact boundaries. A client with a lower practical upload limit is documented with that limit; upload bytes are never logged or mirrored in results. Draft references must point to existing supported site media or permitted static assets.

## Machine error codes

`VALIDATION_ERROR`, `CONFLICT`, `FORBIDDEN`, `AUTH_REQUIRED`, `NOT_FOUND`, `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_CONTENT`, `SERVICE_UNAVAILABLE`, `OPERATION_IN_PROGRESS`, `RESULT_EXPIRED`, `OPERATION_ID_REUSED`. SDK errors cover malformed JSON-RPC, unsupported methods/protocols and unknown tools. Business messages are Persian; codes and protocol field names are stable English.

A timeout/cancelled response never proves the business transaction failed. Read `operations_get` using the SAME operationId, or replay identical input. Never automatically replace operationId after an uncertain result. Once its receipt expires, consult current content/customer state; the tombstone prevents execution with the old id.

## Acceptance coverage

Contract tests exercise list/call from a raw SDK client, schema rejection before writes, permission narrowing despite stale discovery, both protocol eras, pagination consistency, full-layout saves, Code preservation, stale publish/restore, duplicate requests, and byte-boundary uploads. Real-client workflows must also prove a published Persian banner and customer status round-trip. No compatibility claim is based only on tools/list succeeding.

## Fragment sizing

Content reads use cursor-based document fragments rather than fixed section pages. Serialize the validated layout once as canonical JSON for the requested view; return documentFragment (a plain string), snapshotDigest, draftRev, publishedVersionId and nextCursor. Clients concatenate fragments in order and JSON.parse the complete string before saving. A cursor contains a validated UTF-16 offset and snapshot digest, authenticated with the grant token digest; require the same view/key and reject a changed snapshot with CONFLICT. Never split a surrogate pair. Enforce 512 KiB on the UTF-8 serialization of the complete MCP tool result, including both structuredContent and its equivalent text block (excluding JSON-RPC/HTTP framing). Size each fragment against the actual encoded result, reducing it until it fits; a large section may span fragments, with no omission, duplication or guessed page offset. Empty documents still return a terminal fragment. Test Persian text, escaping, one oversized section, multiple sections, exact reconstruction, changed snapshots and monotonic cursor progress.

Cursor encoding is base64url of `{offset,snapshotDigest,key,view}` with an HMAC-SHA256 signature using the server-held grant token digest. Validate signature, site/grant context, scalar-boundary offset and snapshot before slicing. Unknown/malformed/out-of-range cursors fail validation, never reset silently. documentFragment is serialized-layout text, not base64; each successful nonterminal call advances the offset. The initial call omits cursor and the terminal response returns nextCursor=null. A new snapshot requires restarting reconstruction.

Upload commit/recovery and immutable pending metadata follow [access-and-transport.md](access-and-transport.md#upload-recovery). media_upload replay returns the original completed receipt rather than rewriting the file.
