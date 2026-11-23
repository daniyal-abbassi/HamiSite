# HTTP Contract: Visual Section Manager

All routes follow the existing envelope in `lib/http.ts`:
- success: `{ success: true, data, meta? }`
- failure: `{ success: false, error: { message, code, details? } }`, with Persian `message`

Admin routes use `withAuth(handler, { roles: [Role.ADMIN] })`, exactly as
`app/api/admin/settings/card-to-card/route.ts` does. Every mutating admin route validates its
body with `zod` (`.strict()`). Same-origin only (docs/api/auth.md §2).

Shared error codes used below:

| Status | When |
|---|---|
| 400 | Body or layout invalid. `details.issues: { path, message, ratio?, required?, suggestion? }[]` |
| 401 / 403 | Not signed in / not an admin (existing `withAuth` behaviour) |
| 404 | Unknown layout key, version, badge, font, file or section |
| 409 | `expectedRev` mismatch. `details: { currentRev, updatedAt, updatedBy }` |
| 413 | Upload over its size limit |
| 422 | Publish blocked by a publish-only rule (font limit) or an unacknowledged empty page. `details.issues` as for 400, plus `details.needsConfirm?: "empty"` |

---

## Layout (admin)

### `GET /api/admin/layouts/[key]`
Returns the draft and its state. The default layout is returned (not stored) when no row exists.
```json
{ "key": "home", "draft": { "root": {}, "content": [] }, "draftRev": 7,
  "published": { "versionId": 12, "createdAt": "…", "createdBy": "…" } | null,
  "hasUnpublishedChanges": true,
  "warnings": [{ "path": "content.3.props.items.0.countdown.target", "message": "…" }] }
```

### `PUT /api/admin/layouts/[key]/draft`
Body: `{ "expectedRev": 7, "data": <Puck Data> }`. The whole layout is validated (data-model
§2.3, rules 1–4 and 7). On success: `{ draftRev: 8, warnings, deletedSectionIds: string[] }`.
Removed section ids are written to `DeletedSection` in the same transaction.

### `POST /api/admin/layouts/[key]/publish`
Body: `{ "expectedRev": 8, "note"?: string ≤ 200, "confirmEmpty"?: true }`. Validates the
current draft with all rules (1–7), creates a `SiteLayoutVersion(PUBLISH)`, points
`publishedVersionId` at it, then calls `revalidateHomepage()`.
Returns `{ versionId, summary }`. All of this happens in one transaction: either everything is
published or nothing is (FR-040).

### `POST /api/admin/layouts/[key]/discard`
Body: `{ "expectedRev": 8 }`. Draft := published data (or the default). Returns `{ draftRev }`.

### `GET /api/admin/layouts/[key]/versions`
The newest 20: `[{ id, source, summary, createdAt, createdBy, restoredFromId }]`.

### `POST /api/admin/layouts/[key]/versions/[id]/restore`
Body: `{ "expectedRev": n }`. Only allowed for the newest 20 (otherwise 404). Draft := version
data, a new `RESTORE` version is published, and the homepage is revalidated. Returns
`{ versionId, draftRev }`.

### `GET /api/admin/layouts/[key]/deleted`
Lazily purges rows older than 30 days, then returns
`[{ id, sectionId, type, label, deletedAt, deletedBy }]`.

### `POST /api/admin/layouts/[key]/deleted/[id]/restore`
Body: `{ "expectedRev": n }`. Re-inserts the section into the draft at its former index.
Returns `{ draftRev }`.

### `POST /api/admin/layouts/[key]/validate`
Body: `{ "data": <Puck Data>, "mode": "save" | "publish" }`. Dry run with the same validator.
Returns `{ issues, warnings }`. The editor uses it for live feedback; the editor also runs the
shared validator client-side, so this is the server-side truth check.

### `GET /api/admin/preview?key=home` · `DELETE /api/admin/preview`
GET: admin only. Enables Next.js `draftMode()` and redirects (307) to `/`. DELETE: disables it
and returns 204. The homepage reads the draft only when Draft Mode is on **and** the request's
session is an admin's (research R6).

---

## Media (admin and public)

### `POST /api/admin/site-media` (multipart)
Fields: `file`, `purpose`: `"image" | "video" | "poster"`, `width`, `height`.
- Images: JPG, PNG, WebP or AVIF, ≤ 8 MB. Videos: MP4 or WebM, ≤ 20 MB. Checked by magic bytes
  (`lib/media/sniff.ts`); the declared type alone is not trusted.
- `width`/`height` are measured by the browser before upload (`naturalWidth`/`naturalHeight`,
  or `videoWidth`/`videoHeight` on `loadedmetadata`). The server only requires integers in
  1–10000. They are used for `aspect-ratio` alone, so a wrong value cannot cause harm beyond
  cropping. A video banner requires a poster.

Returns `{ url, kind, width, height, bytes }`. Errors: 400 for type, 413 for size, with Persian
messages that name the accepted formats and the limit (US2-5).

### `GET /api/site-media/[filename]` (public)
`filename` must match `^[0-9a-f-]+\.(jpg|png|webp|avif|mp4|webm|woff2|woff|ttf|otf)$`.
Sends `Content-Type`, `X-Content-Type-Options: nosniff`, and
`Cache-Control: public, max-age=31536000, immutable`. Honours `Range: bytes=a-b` with
**206** + `Content-Range` and `Accept-Ranges: bytes`. An unsatisfiable range returns 416.
Fonts get `Access-Control-Allow-Origin` **not** set (same-origin use only).

---

## Fonts (admin)

### `GET /api/admin/fonts`
`[{ ref, family, source: "site" | "library" | "upload", previewUrl?, hasPersianDigits, usage? }]`.
The built-in fonts are included.

### `POST /api/admin/fonts` (multipart)
Fields: `file`, `family`, `rightsConfirmed: "true"`.
Validated with fontkit (research R4): it must parse, be ≤ 2 MB, cover the core Persian letter
set, and have a `family` name that is unique and matches FR-068. Missing `rightsConfirmed`
returns 400.
Returns `{ ref: "upload:<id>", family, hasPersianDigits }`.

### `DELETE /api/admin/fonts/[id]?confirm=1`
Without `confirm`: 409 with `details.usage: { sections: [{ layoutKey, sectionId, label }],
badges: [{ id, text }], versions: number }`. With `confirm=1`: strips the ref from the draft
and from badges (they fall back to the site font), and deletes the row. The file is kept
while any of the newest 20 versions still references it (FR-069).

---

## Badges (admin)

| Route | Body / result |
|---|---|
| `GET /api/admin/badges` | `[{ id, text, textColor, bgColor, font, startsAt, endsAt, usage: { products, sections } }]` |
| `POST /api/admin/badges` | `{ text, textColor, bgColor, font?, startsAt?, endsAt? }` → badge. Contrast is enforced. |
| `PATCH /api/admin/badges/[id]` | Partial of the above → badge |
| `DELETE /api/admin/badges/[id]?confirm=1` | Without confirm: 409 with `details.usage`. With confirm: deletes the badge, its product links and its draft references. |
| `PUT /api/admin/products/[id]/badges` | `{ badgeIds: number[] ≤ 5 }`, an ordered list. Replaces the product's set and calls `revalidateHomepage()`. |

The product edit screen (`components/admin/products/ProductForm.tsx`) uses the last route. The
badge screen attaches and detaches through the same route.

---

## Code-section embed (public, sandboxed)

### `GET /api/embed/code/[sectionId]?key=home[&draft=1]`
- Published: reads the section from the published version. 404 if it is missing, hidden or
  off-schedule.
- `draft=1`: admin session required (the iframe's own document request is same-site, so the
  session cookie is sent). Otherwise 404. Sends `Cache-Control: no-store`.
- Response: `text/html; charset=utf-8`. Body = the owner's HTML, followed by the
  height-reporter script.
- Headers (research R7):
  ```
  Content-Security-Policy: sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms;
                           default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'self'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  ```
- It lives under `/api/`, which is outside the middleware matcher, so the shop's nonce CSP is
  unaffected.

**Parent ↔ frame message**: the frame sends `{ type: "hami-embed-height", h: number }`. The
parent accepts it only when `event.source === iframe.contentWindow`, and clamps `h` to
`[0, maxHeight]`.

---

## Storefront rendering contract (no new public JSON API)

`app/(main)/page.tsx` becomes:

```text
layout = (draftMode on && admin) ? draft : published ?? DEFAULT_HOME_LAYOUT   // on read error → DEFAULT
<Render config={serverConfig} data={filterVisible(layout, now)} />
```

`revalidate = 60` is kept. Each built-in section keeps today's `guarded()` behaviour: a section
whose data source fails renders nothing.
