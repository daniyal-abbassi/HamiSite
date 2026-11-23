# Feature Specification: Visual Section Manager

**Feature Branch**: `049-visual-section-manager`

**Created**: 2026-11-24

**Status**: Draft — clarified 2026-11-24

**Input**: User description: "Add a feature that lets the site owner manage the different visual sections of the website from the admin dashboard, without writing any code. Manage visual sections (add, delete, move/reorder, hide/show, resize, and more); control the site's content dynamically so unused content can be removed without editing code; banner management (add, delete, upload, several sliding banners side by side, display style); add badges and labels; add a new section and choose its type — image, code, banner, or multiple banners. Example only: the Black Friday banner and the expired countdown banner under the Hero are no longer used and today removing them requires a code change. All management happens from the admin dashboard. Follow engineering practices compatible with the existing project; search for and use existing frameworks, databases or infrastructure instead of re-inventing the wheel."

## Context

Today every visual section of the storefront is fixed in code. The homepage is a hard-coded
sequence — Hero, Black Friday hero video, Black Friday banner with countdown, featured
products, brand film, discounted products, category hub, brand showcase, closing band — and
any change to it (removing the expired Black Friday banner, reordering, adding a campaign)
needs a developer and a deployment. The Black Friday countdown currently reads «بلک‌فرایدی
شروع شد!» indefinitely after the sale date, which is exactly the stale content this feature
must let the owner remove alone.

This feature turns those sections into records the owner manages from the admin dashboard.

## Clarifications

### Session 2026-11-24

- Q: Which pages are in scope? → A: Homepage and its announcement bar (ticker; it appears only
  in the homepage hero, corrected during planning). Other
  pages later, on the same model.
- Q: What may a "code" section contain? → A: Full HTML, styling and scripts, rendered in an
  isolated frame with no access to the shop page, sessions or shopper data.
- Q: Where can badges attach? → A: Sections, banners and products (product cards and product
  page).
- Q: Should the owner be limited to preset colours and fonts? → A: No. The owner may use any
  colour and any font, including uploaded fonts. Safeguards (FR-055 to FR-069) keep these choices
  from breaking readability, layout, performance or the rest of the site.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Arrange and remove existing sections (Priority: P1)

The owner opens a «مدیریت بخش‌ها» (section manager) screen in the admin dashboard and sees the
homepage's sections as an ordered list that mirrors what shoppers see. They hide the Black
Friday video and banner, move the discounted-products rail above the featured rail, delete a
section they no longer need, and publish. Shoppers see the new arrangement without any
developer involvement.

**Why this priority**: This is the problem that triggered the feature — stale content that
cannot be removed without code. It delivers value on its own even before any new section
types exist, because every current section becomes controllable.

**Independent Test**: With only this story built, the owner can hide, show, reorder and delete
each current homepage section from the dashboard and confirm the public homepage reflects it.

**Acceptance Scenarios**:

1. **Given** the homepage shows the Black Friday banner, **When** the owner hides it and
   publishes, **Then** the public homepage no longer shows it and every other section keeps its
   order.
2. **Given** a list of sections, **When** the owner moves a section to a new position (by
   dragging, or with move-up / move-down controls for keyboard and touch users) and publishes,
   **Then** the public homepage renders sections in the new order.
3. **Given** a hidden section, **When** the owner shows it again and publishes, **Then** it
   reappears with its previous content and settings intact.
4. **Given** the owner deletes a section, **When** they confirm the deletion, **Then** it is
   removed from the page and can be restored from the recently-deleted list until it is
   permanently purged.
5. **Given** the feature is first switched on, **When** the owner opens the section manager,
   **Then** the list already contains the homepage's current sections in their current order,
   and the public homepage looks the same as before the feature shipped.
6. **Given** the announcement bar shows the Telegram ticker, **When** the owner edits its text
   and link, or switches it off, and publishes, **Then** the homepage shows the new
   announcement, or no bar and no empty gap.

---

### User Story 2 - Banner management with upload, sliders and display styles (Priority: P1)

The owner creates a banner by uploading an image (or a short video) for desktop and an
optional separate one for mobile, writes alternative text, optionally adds a headline, a call
to action and a link, and chooses a display style. They can place several banners in one
section that slide one after another or sit side by side, and reorder, edit or delete any
banner in that group.

**Why this priority**: Banners are the most frequent campaign content and the explicit focus of
the request. Without them the owner can only remove content, not replace it.

**Independent Test**: The owner creates a banner section from uploaded media, a second section
with three sliding banners, and confirms both render correctly on desktop and on a 360px-wide
phone.

**Acceptance Scenarios**:

1. **Given** the owner uploads a valid image and enters alternative text, **When** they save
   the banner, **Then** it appears in the section with the chosen display style.
2. **Given** a banner section with three banners in carousel style, **When** a shopper views
   it, **Then** banners advance automatically, can be moved manually (swipe, arrows, indicator
   dots), pause on hover/focus, and do not auto-advance for shoppers who prefer reduced motion.
3. **Given** a banner section in side-by-side style with two or three banners, **When** viewed
   on a phone, **Then** the banners stack or become swipeable instead of shrinking illegibly.
4. **Given** a banner has a separate mobile image, **When** viewed on a phone, **Then** the
   mobile image is shown; otherwise the desktop image is used.
5. **Given** the owner uploads a file of an unsupported type or over the size limit, **When**
   they try to save, **Then** the upload is rejected with a Persian message naming the
   accepted formats and limit, and nothing changes on the site.
6. **Given** a banner has a link, **When** a shopper activates it, **Then** they go to that
   destination; internal links stay in the same tab and external links open in a new one.

---

### User Story 3 - Scheduling and automatic expiry (Priority: P2)

The owner gives any section or banner an optional start and end date/time (Tehran time). A
campaign appears automatically when it starts and disappears automatically when it ends. A
countdown can be attached to a banner, counting down to a chosen moment, with a chosen
behaviour when it reaches zero.

**Why this priority**: The Black Friday example went stale because nothing removed it when the
moment passed. Scheduling prevents the next campaign from repeating that, but the owner can
already fix staleness manually with Story 1.

**Independent Test**: Schedule a banner to end five minutes from now and confirm it disappears
from the public page within the freshness window without anyone touching it.

**Acceptance Scenarios**:

1. **Given** a section scheduled to start in the future, **When** a shopper visits before the
   start time, **Then** it is not shown; after the start time it is shown.
2. **Given** a banner with an end time, **When** the end time passes, **Then** shoppers no
   longer see it, and the dashboard marks it «پایان‌یافته» (ended).
3. **Given** a banner with a countdown, **When** the countdown reaches zero, **Then** the
   banner follows the owner's chosen behaviour — hide the banner, hide only the countdown, or
   show a replacement message the owner wrote — and never shows negative or frozen-zero time.
4. **Given** the dashboard list, **When** the owner views it, **Then** each item shows its
   status: live, scheduled, hidden, ended, or draft.

---

### User Story 4 - Add new sections and choose their type (Priority: P2)

The owner adds a new section at any position and picks its type from a catalogue: single
image, single banner, multiple banners, custom code, or one of the existing built-in sections
(for example, a product rail). Each type shows only the settings that make sense for it.

**Why this priority**: Adding new content without a developer is the second half of
"dynamic content". It builds on the banner capability of Story 2.

**Independent Test**: The owner adds one section of each type between two existing sections and
confirms each renders in the chosen position.

**Acceptance Scenarios**:

1. **Given** the section manager, **When** the owner chooses «افزودن بخش» between two sections
   and picks a type, **Then** a new section of that type is created at that position in draft.
2. **Given** a new image section, **When** the owner uploads an image with alternative text,
   **Then** it renders as a standalone image section with no banner-specific controls.
3. **Given** a custom code section, **When** the owner saves content, **Then** it is handled
   under the safety rules in FR-030 to FR-033.
4. **Given** a built-in section type that can exist only once (for example, the Hero), **When**
   it is already on the page, **Then** the catalogue does not offer adding a second one.

---

### User Story 5 - Size, spacing and visibility per device (Priority: P2)

For each section the owner chooses a width (full-bleed edge to edge, or contained to the page
width), a height preset (compact, standard, tall, or natural height of the content), spacing
above and below from a fixed set of steps, and on which devices it appears (all, desktop only,
mobile only).

**Why this priority**: "Resize" is explicitly requested, and device visibility is the most common
reason a campaign looks right on desktop but wrong on phones.

**Independent Test**: Set one banner to contained/compact/mobile-only and confirm it shows only
on a phone at the chosen size while desktop is unaffected.

**Acceptance Scenarios**:

1. **Given** a banner section, **When** the owner changes its height preset from standard to
   compact and publishes, **Then** the section renders at the compact height on all devices it
   is visible on, without distorting the image.
2. **Given** a section set to mobile-only, **When** viewed on desktop, **Then** it is not shown
   and leaves no empty gap.
3. **Given** any size choice, **When** the page is viewed, **Then** the section's space is
   reserved before its media loads, so content below it does not jump.

---

### User Story 6 - Badges and labels (Priority: P3)

The owner creates reusable badges/labels — short Persian text with its own text and background
colour, either from the brand palette or any custom colour (for example «جدید», «حراج», «فقط حضوری», «پیشنهاد ویژه») — and
attaches them to sections, banners and individual products (shown on product cards and the
product page). A badge can have its own start/end time.

**Why this priority**: Requested explicitly, but it decorates content that Stories 1–4 make
manageable first.

**Independent Test**: Create a «جدید» badge, attach it to a banner and to a product, and confirm it
appears on the banner, on that product's card and on its product page, and disappears when
removed or when its end time passes.

**Acceptance Scenarios**:

1. **Given** a badge exists, **When** the owner attaches it to a banner and publishes, **Then**
   the badge appears on that banner in the chosen style.
2. **Given** a badge attached to several items, **When** the owner edits its text, **Then**
   every item shows the updated text.
3. **Given** a badge exists, **When** the owner attaches it to a product (from the product's edit
   screen or from the badge screen), **Then** the badge shows on that product's card wherever
   the card appears and on the product page.
4. **Given** a badge attached to items, **When** the owner deletes it, **Then** the dashboard
   warns how many items use it and, on confirmation, removes it from all of them.

---

### User Story 7 - Draft, preview and safe publish (Priority: P1)

The owner's changes are kept as a draft until they press «انتشار» (publish). Before publishing
they can preview exactly how the page will look on desktop and on a phone. After publishing
they can restore an earlier published version if something went wrong.

**Why this priority**: Without it, every edit goes live half-finished in front of shoppers, and a
mistake has no way back without a developer — the exact dependency this feature removes. It is
needed by every other story.

**Independent Test**: Make several edits, confirm the public page is unchanged, preview them,
publish, then restore the previous version and confirm the public page reverts.

**Acceptance Scenarios**:

1. **Given** unpublished edits, **When** a shopper visits, **Then** they see the last published
   version only.
2. **Given** unpublished edits, **When** the owner opens preview, **Then** they see the draft at
   desktop and phone widths, clearly marked as a preview.
3. **Given** a published version, **When** the owner restores an earlier version and publishes,
   **Then** the public page matches that earlier version.
4. **Given** the owner has unpublished edits, **When** they choose «لغو تغییرات» (discard),
   **Then** the draft returns to the current published version.
5. **Given** two administrators edit the same page draft, **When** the second saves over changes
   they had not seen, **Then** they are warned and shown that the draft changed instead of
   silently overwriting it.

---

### User Story 8 - Custom colours and fonts, safely (Priority: P2)

The owner is not limited to preset styles. For any banner, section background, call-to-action
button, badge or announcement bar they can pick any colour, either from the brand palette or a
custom one, and any font: one of the site's own fonts, one from a built-in library of
Persian fonts, or a font file they upload. Each choice affects only the item it was made on.
Wherever a choice would make the site unreadable, slow or broken, the dashboard catches it
before publishing.

**Why this priority**: Campaigns such as Black Friday need their own look, which preset
treatments cannot always give. But the owner needs to do this without a developer, and without
risk to the rest of the storefront.

**Independent Test**: Give a banner a custom background and text colour and an uploaded font,
publish, and confirm: the banner shows them; every other part of the site is unchanged; a
colour pair with too little contrast is blocked with a suggested fix; and if the font file is
removed, the banner falls back to the site font with no broken text.

**Acceptance Scenarios**:

1. **Given** a banner, **When** the owner picks a custom background and text colour and
   publishes, **Then** only that banner uses those colours; the header, other sections and
   other pages are unchanged.
2. **Given** a text/background colour pair below the readability threshold (FR-057), **When**
   the owner tries to save it, **Then** saving is blocked, the measured contrast is shown in plain
   Persian, and the nearest colour that passes is offered with one tap.
3. **Given** the font picker, **When** the owner opens it, **Then** every font shows a live
   Persian preview sentence including Persian digits, and only fonts that support Persian are
   offered.
4. **Given** the owner uploads a font file, **When** it is not a valid font, is over the size
   limit, or lacks Persian letters, **Then** it is rejected with a message saying why; otherwise
   it joins the font library for reuse.
5. **Given** a section uses a custom font, **When** that font is slow or fails to load for a
   shopper, **Then** text shows immediately in the site font and swaps once the font arrives;
   text is never invisible and never shows as boxes.
6. **Given** the owner wants to undo their styling, **When** they choose «بازگشت به سبک پیش‌فرض»
   (reset to default style) on an item, **Then** its colours and fonts return to the site defaults.
7. **Given** the site is shown in its dark appearance, **When** an item has custom colours,
   **Then** the item keeps the owner's colours exactly as chosen (they are not inverted), and its
   contrast is checked as a pair on its own.

---

### Edge Cases

- **Media missing or broken**: If a banner's media file is missing or fails to load, the banner
  is hidden (or the carousel skips it); shoppers never see a broken-image icon or empty frame.
  The dashboard flags the item.
- **All banners in a group are hidden, ended or broken**: the whole section renders nothing and
  leaves no gap.
- **Layout data unavailable** (for example, stored layout cannot be read): the storefront falls
  back to the last successfully served layout, or failing that to the built-in default layout,
  rather than an empty or broken page.
- **Empty page**: the owner may hide every section; the dashboard warns before publishing a page
  with no visible sections.
- **Built-in data sections with no data** (for example, a discounted-products rail with no
  discounted products): the section renders nothing, as today.
- **Start time after end time**: rejected at save with a clear message.
- **Countdown target already in the past at save time**: warned before saving.
- **Long Persian text** in headlines, buttons and badges: limited lengths are enforced so text
  never overflows its banner on a 360px screen.
- **Invalid or unsafe links** (empty, malformed, or script-scheme links): rejected at save.
- **Custom colour with transparency over media**: when text sits on an image or video, contrast
  is checked against the overlay colour the owner chose. If they choose no overlay, a
  readability scrim is required behind the text.
- **Font in use is deleted**: the dashboard lists every item using the font before confirming.
  On deletion those items fall back to the site font.
- **Too many fonts on one page**: when the published page would load more extra fonts than the
  per-page limit (FR-064), publishing is blocked and the dashboard names the items to change.
- **Font with Persian letters but no Persian digits**: digits fall back to the site font, so
  prices and countdowns still show Persian numerals.
- **Very large uploads or many slides**: limits on file size and banners per group (see
  Assumptions) are enforced with clear messages.
- **A deleted section is referenced by a scheduled change or by a badge**: references are
  removed with it; nothing renders a dangling item.
- **Session expires while editing**: the unsaved draft change is not lost silently; the owner is
  asked to sign in again and their pending edit is preserved or clearly reported as not saved.

## Requirements *(mandatory)*

### Functional Requirements

**Section management**

- **FR-001**: The admin dashboard MUST provide a section manager listing each managed page's
  sections in display order, with each section's type, title, status (live, scheduled, hidden,
  ended, draft) and device visibility.
- **FR-002**: Administrators MUST be able to add, edit, hide, show, reorder and delete sections.
  Reordering MUST be possible both by drag-and-drop and by keyboard/touch-friendly move controls.
- **FR-003**: Deleting a section MUST require confirmation and MUST move it to a recently-deleted
  list from which it can be restored for at least 30 days.
- **FR-004**: The current homepage sections MUST be imported as the starting layout when the
  feature is introduced, so that the public homepage is visually unchanged on first release.
  This includes the Black Friday video and banner, which the owner can then hide or delete.
- **FR-005**: Built-in sections (Hero, product rails, brand film, category hub, brand showcase,
  closing band) MUST be manageable for order, visibility, size and spacing. Their internal
  content remains as today except where this specification makes it editable.
- **FR-006**: Built-in sections that can exist only once MUST NOT be added twice.
- **FR-007**: Pages in scope are the homepage and its announcement bar (today's Telegram
  ticker, which sits at the top of the homepage hero; it is not shown on other pages). The shop listing, product pages and other pages are out of scope for this
  feature; the section model MUST allow further pages to be added later without changing how
  sections themselves are managed.
- **FR-008**: The announcement bar MUST be manageable from the dashboard: turned on/off, its text
  (limited length), optional icon from the site's icon set, optional link, and optional
  schedule. Several announcements MAY be queued, each with its own schedule; when none is active
  the bar is not shown and leaves no gap.

**Section types**

- **FR-010**: When adding a section, administrators MUST choose its type from: single image,
  single banner, multiple banners, custom code, or an available built-in section.
- **FR-011**: Each type MUST present only the settings relevant to it.

**Banners and media**

- **FR-015**: Administrators MUST be able to upload banner media from the dashboard: images in
  common web formats, and short videos for video banners, each with a size limit.
- **FR-016**: Uploads MUST be validated by actual file content, not only by name or declared
  type, and rejected with a Persian error message on failure.
- **FR-017**: Each banner MUST support: desktop media, optional mobile media, required
  alternative text (for images) or poster image (for videos), optional headline, optional
  supporting text, optional call-to-action label, optional link, and optional badges.
- **FR-018**: A multiple-banners section MUST support at least these display styles: carousel
  (one at a time, sliding), side-by-side grid (two or three across), and stacked. The owner MUST
  be able to add, remove, edit and reorder banners within the group.
- **FR-019**: Carousels MUST offer owner settings for auto-advance on/off and interval, and MUST
  provide manual navigation, pause on hover/focus, keyboard operability, and no auto-advance for
  shoppers who prefer reduced motion.
- **FR-020**: Banner display style options MUST include text position over the media
  (start, centre, end, or none), ready-made brand treatments as one-tap starting points, and
  custom colours and fonts under the rules in FR-055 to FR-069.
- **FR-021**: Links MUST be validated: internal paths or `https` external addresses only.
- **FR-022**: Uploaded media no longer referenced by any section, banner or version MAY be
  cleaned up, but media referenced by any restorable version MUST be kept.

**Scheduling and countdowns**

- **FR-025**: Every section, banner and badge MUST support optional start and end date/time,
  entered and displayed in Tehran time with Persian (Solar Hijri) dates.
- **FR-026**: Items outside their schedule MUST NOT be shown to shoppers, and MUST stop showing
  within the freshness window in SC-004 after their end time without manual action.
- **FR-027**: Banners MUST support an optional countdown to an owner-chosen moment, with an
  owner-chosen on-zero behaviour: hide the banner, hide only the countdown, or replace it with
  an owner-written message. A countdown MUST never display a negative value.

**Custom code sections**

- **FR-030**: Custom code sections MAY contain arbitrary owner-written markup, styling and
  scripts. They MUST be rendered inside an isolated frame, treated as a separate origin from the
  shop, so scripts run only inside that frame.
- **FR-031**: Custom code MUST NOT be able to read or act on shoppers' signed-in sessions,
  cookies, stored data, cart, checkout or account data, MUST NOT be able to navigate or redirect
  the shop page itself, and MUST NOT be able to change the layout of anything outside its own
  frame. The frame's height is set by the owner's height preset, or fits its content within a
  maximum height.
- **FR-034**: The dashboard MUST show the owner, when editing a code section, a plain Persian
  note that scripts in it run isolated and that third-party widgets needing access to the shop
  page itself (for example, site-wide chat or analytics) will not work from a code section.
- **FR-032**: Only administrators MAY create or edit custom code sections, and every change to
  one MUST be recorded in the change log (FR-041).
- **FR-033**: A custom code section that fails to render MUST be hidden for shoppers rather than
  breaking the page.

**Size, spacing and visibility**

- **FR-035**: Each section MUST support: width (full-bleed or contained), height preset (compact,
  standard, tall, natural), spacing above and below from a fixed set of steps, and device
  visibility (all, desktop only, mobile only).
- **FR-036**: Every section's media MUST reserve its space before loading so the page does not
  shift as content arrives.

**Badges and labels**

- **FR-038**: Administrators MUST be able to create, edit and delete reusable badges with
  Persian text (limited length), a text colour, a background colour and, optionally, a font.
  These follow the same colour and font rules as banners (FR-055 to FR-069).
- **FR-039**: Badges MUST be attachable to sections, banners and products, with optional
  schedule. Product badges MUST appear on that product's card wherever product cards are shown
  and on its product page, and MUST be manageable from both the product edit screen and the badge
  screen. Up to 2 badges show per product card. Deleting a badge MUST show how many
  items use it before confirming.

**Custom colours and fonts**

- **FR-055**: The owner MUST be able to set any colour for: section background, banner overlay,
  headline and body text, call-to-action button (fill, text, border), badge text and
  background, and announcement bar background and text. Colours are entered with a visual picker,
  a colour code, or chosen from the brand palette and the owner's recently used colours.
- **FR-056**: Custom colours and fonts MUST be confined to the item they are set on. They MUST
  NOT change the site's global theme, header, footer, navigation, checkout, account or admin
  screens, or any other section.
- **FR-057**: Every text/background pair MUST be checked for readability before saving: at least
  4.5:1 contrast for normal text, and 3:1 for large headline text and button outlines. Failing
  pairs MUST be blocked, not just warned about, and the dashboard MUST suggest the nearest passing
  colour.
- **FR-058**: Text placed over an image or video MUST have an overlay colour or readability scrim
  so the contrast check in FR-057 has a known background. Without one, saving is blocked.
- **FR-059**: Focus outlines on owner-styled buttons and links MUST stay visible against the
  owner's chosen background.
- **FR-060**: The font picker MUST offer: the site's own fonts, a built-in library of
  Persian-capable fonts hosted by the site itself, and fonts the owner uploads. Each MUST show a
  live preview in Persian including Persian digits. Fonts MUST be served by the site itself, so no
  shopper's browser depends on an outside font service.
- **FR-061**: Owners MUST be able to choose a font separately for headline, body text and
  call-to-action on each banner or section, and a font for each badge and the announcement bar.
- **FR-062**: Uploaded fonts MUST be validated by their content: a real web font file, at most
  2 MB, and containing Persian letters. Invalid files MUST be rejected with a Persian message
  saying why. The owner MUST confirm they have the right to use the font on the web when
  uploading it.
- **FR-063**: When a custom font is missing, slow or fails to load, text MUST appear immediately
  in the site font and switch once the font loads. Text MUST never be invisible, and characters
  the font lacks (including digits) MUST fall back to the site font.
- **FR-064**: A published page MUST load at most 3 extra font families beyond the site's own
  fonts. Publishing a page over this limit MUST be blocked, and the dashboard MUST name the items
  responsible.
- **FR-065**: Font size and line height for owner-styled text MUST be chosen from named size steps
  (for example small, body, large, headline, display), not free numbers. Each step MUST resize
  for phone and desktop, so owner text never overflows on a 360px screen.
- **FR-066**: Each item MUST have a «بازگشت به سبک پیش‌فرض» (reset to default style) action that
  clears its custom colours and fonts.
- **FR-067**: Custom colours MUST stay exactly as chosen in both the light and dark appearance
  of the site and MUST NOT be inverted or re-themed automatically.
- **FR-068**: Owner-entered colour codes and font names MUST be validated as such. No other
  styling text may be entered through these controls (styling beyond this belongs in code
  sections, which are isolated by FR-030 and FR-031).
- **FR-069**: Deleting an uploaded font MUST first list every item that uses it. On confirmation,
  those items fall back to the site font. Fonts used by a restorable published version MUST be
  kept until that version is no longer restorable.

**Drafts, publishing, history and access**

- **FR-040**: All edits MUST be saved to a draft. Shoppers MUST see only the published version.
  Publishing MUST apply the whole draft at once, never a partial state.
- **FR-041**: The system MUST keep a change log of publishes and restores (who, when, what
  changed) and keep at least the last 20 published versions available for one-step restore.
- **FR-042**: Administrators MUST be able to preview the draft at desktop and phone widths
  before publishing; preview MUST NOT be visible to shoppers.
- **FR-043**: Concurrent edits to the same draft MUST be detected; a later save MUST NOT silently
  discard changes the editor has not seen.
- **FR-044**: Only signed-in users with the existing administrator role MAY access the section
  manager, uploads and preview. Every change request MUST be authorized server-side.
- **FR-045**: The section manager MUST be in Persian, right-to-left, usable on a phone, and every
  control MUST be operable by keyboard with visible focus.
- **FR-046**: After publishing, the public page MUST reflect the change within the freshness
  window in SC-003, without a deployment or server restart.

**Honest interface and resilience**

- **FR-050**: Shoppers MUST never see an ended campaign, an expired countdown, a broken media
  frame, or an empty placeholder in place of a hidden section.
- **FR-051**: Failure to load managed layout data MUST NOT take the storefront down: the page
  MUST fall back as described in Edge Cases.

### Key Entities

- **Page**: A storefront page whose layout is managed (initially the homepage). Has a published
  layout, a draft layout, and a history of published versions.
- **Section**: One block on a page. Attributes: type, position, title (for the dashboard),
  visibility (shown/hidden), device visibility, width, height preset, spacing, schedule, status,
  type-specific settings, attached badges, deleted-at (for the recently-deleted list).
- **Section type**: The catalogue entry a section is made from — single image, single banner,
  multiple banners, custom code, or a built-in section. Defines which settings apply and whether
  the type may appear more than once per page.
- **Banner**: A media item within a banner section. Attributes: desktop media, optional mobile
  media, alternative text or poster, headline, supporting text, call-to-action label, link, text
  position, colour treatment, optional countdown (target time, on-zero behaviour, replacement
  message), schedule, position within its group, badges.
- **Style settings**: The colours, fonts and size steps set on one section, banner, badge or the
  announcement bar. Absent values mean "use the site default".
- **Font**: A font available to the owner. Attributes: name, source (site, built-in library,
  uploaded), files, Persian support, uploader, rights confirmation, and the items using it.
- **Media asset**: An uploaded image or video. Attributes: kind, dimensions, size, uploader,
  upload time, and which sections/versions reference it.
- **Badge**: A reusable label. Attributes: text, style, schedule, and the sections, banners and
  products it is attached to.
- **Announcement**: A message in the homepage announcement bar. Attributes: text, optional icon,
  optional link, schedule, order, on/off.
- **Published version**: An immutable snapshot of a page's layout at publish time, with author,
  time and change summary; restorable.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The owner can remove a stale campaign (such as the Black Friday banner) from the
  live site in under 1 minute from opening the dashboard, with no developer involvement.
- **SC-002**: The owner can create and publish a new three-banner carousel from their own images
  in under 5 minutes on first attempt.
- **SC-003**: Published changes are visible to shoppers within 60 seconds.
- **SC-004**: Scheduled items appear and disappear within 60 seconds of their start/end times,
  with zero manual actions.
- **SC-005**: After the feature ships, zero code changes or deployments are needed to add,
  remove, reorder, hide, resize or schedule homepage or announcement-bar content over a full campaign cycle.
- **SC-006**: On first release, the homepage is visually identical to the pre-feature homepage
  at 360px, 390px and desktop widths.
- **SC-007**: Homepage loading for shoppers is no slower than before the feature (largest content
  shown within the same time, ±10%) and layout shift stays at or below 0.05.
- **SC-008**: No shopper-visible broken media, negative countdowns or ended campaigns are
  observed across a scheduled-campaign test run.
- **SC-009**: A mistaken publish can be undone by the owner in under 30 seconds by restoring the
  previous version.
- **SC-010**: 100% of owner-styled text on published pages meets the contrast thresholds in
  FR-057. Zero items ship with text that is unreadable against its background.
- **SC-011**: Applying a custom colour and font to a banner takes the owner under 2 minutes, and
  changes nothing visible outside that banner.
- **SC-012**: A homepage using the maximum allowed custom fonts still meets SC-007 (load time
  within ±10%, layout shift ≤ 0.05).

## Assumptions

- **Users**: The only editor is a signed-in user with the existing administrator role; no new
  editor/marketer role is introduced in this feature.
- **Media limits**: Images up to 8 MB (matching the existing catalogue image limit) in JPG, PNG,
  WebP or AVIF; video banners up to 20 MB in a common web video format with a required poster
  image. Up to 10 banners per multiple-banners section.
- **Freshness**: The 60-second freshness target matches the homepage's current refresh behaviour;
  publishing may refresh immediately.
- **Time zone**: All schedules use Tehran time (UTC+3:30, no daylight saving), as the current
  countdown does.
- **Owner styling vs. the design system**: By owner decision, the owner may use any colour and
  any font. The rules against hard-coded colours and one-off values (UI Craft Rules) govern code
  written by developers; they do not restrict owner-authored content. Brand treatments remain the
  defaults and one-tap starting points. Safety is enforced by the guardrails in FR-055 to FR-069:
  readability, confinement to the item, size steps, a per-page font limit and font fallback.
- **Font library**: The built-in library starts with the site's existing self-hosted fonts
  (Vazirmatn, Estedad) plus a small set of openly licensed Persian fonts chosen during planning.
  Uploaded fonts are self-hosted like images. The owner is responsible for the licence of fonts
  they upload (FR-062).
- **Built-in sections**: Content inside built-in sections (e.g. which products the featured rail
  shows) stays driven by its current data source; this feature controls their placement, size and
  visibility, not their internal content.
- **Badge honesty**: Badges are owner-written labels. They MUST NOT replace the stock, price or
  discount information the site derives from catalogue data (constitution Principle I); a badge
  sits alongside that information, never in its place.
- **Code section trust**: The owner accepted that code sections may run scripts, on condition
  that they run isolated from the shop (FR-030, FR-031). Site-wide third-party scripts are out of
  scope.
- **Out of scope**: managing sections on shop listing, product or other pages; free-form drag-to-pixel page building, per-section custom CSS, A/B testing,
  multi-language content, analytics on banner clicks, and a separate marketing approval workflow.
- **Reuse over rebuild (owner constraint)**: Planning MUST first evaluate established,
  maintained open-source tooling — for example section/page-builder editors, drag-and-drop
  ordering, carousel, and media handling libraries — and the project's existing database,
  settings store, image upload path and admin dashboard, and adopt them where they fit the
  existing stack, before building anything custom. The choice and reasons are recorded in the
  plan's research.
- **Dependencies**: The existing admin dashboard, administrator authentication, media upload and
  storage, and homepage refresh mechanism are reused.
