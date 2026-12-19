# Feature Specification: Reusable Website MCP Server

**Feature Branch**: Existing branch `feat/049-visual-section-manager`; no branch created

**Created**: 2026-12-17

**Status**: Draft — requirements reviewed; ready for planning

**Input**: User description: "First search the web and open source, then build a reusable MCP server connectable to supported agents such as Codex and Claude, so agents can create/manage website content and manage customers."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Connect an agent with bounded access (Priority: P1)

The owner connects a supported assistant to HAMI, identifies the website, and discovers the actions permitted for that connection. The same server works when the owner switches assistants.

**Why this priority**: Every content and customer workflow depends on reliable access without unrestricted administration.

**Independent Test**: Connect a read-only identity from Codex, Claude Code, and a third independent MCP client; identify the website and read an allowed record from each.

**Acceptance Scenarios**:

1. **Given** a valid read-only grant, **When** an assistant connects, **Then** it identifies the website and discovers allowed read operations with their inputs, outputs, and effects.
2. **Given** a read-only grant, **When** a caller directly requests a write, **Then** the server denies it and changes no records, even if the client ignores discovery restrictions.
3. **Given** an expired/revoked grant or deactivated authorizing administrator, **When** any further operation is attempted, **Then** access is denied, including through an already connected client.
4. **Given** the same server release, **When** the owner changes supported clients or configures another HAMI instance, **Then** connection settings and grants are sufficient; application code changes are unnecessary.

---

### User Story 2 - Prepare and publish website content (Priority: P1)

The owner asks an assistant to create or edit a homepage announcement, banner, or image section, save a draft, inspect the result, and publish the selected revision. Existing valid media can be reused or new media uploaded.

**Why this priority**: This directly fulfills the request to create content and put it on the website.

**Independent Test**: On a test instance, create a Persian campaign banner with an image and alternative text, save a draft, verify the live homepage is unchanged, explicitly publish it, and verify it appears publicly.

**Acceptance Scenarios**:

1. **Given** content-read access, **When** the assistant inspects the homepage, **Then** it can distinguish published content, the current draft, editable section types, and the current revision.
2. **Given** draft-edit access, **When** valid new or edited content is saved, **Then** the draft is persisted, its revision is returned, and the live page remains unchanged.
3. **Given** upload access, **When** supported media is uploaded, **Then** the assistant receives a usable reference and dimensions; invalid media is rejected without creating usable content.
4. **Given** publish access and an explicit publish operation targeting the inspected draft revision, **When** publication succeeds, **Then** the public page shows that revision and the response identifies the published version.
5. **Given** an administrator changed the draft after the assistant read it, **When** the old revision is saved or published, **Then** the operation fails with a conflict and preserves the newer work.
6. **Given** content-restore access and an available historical version, **When** restoration is requested, **Then** it creates a draft for review; making it live still requires publication.
7. **Given** invalid links, missing alternative text, unavailable media, or unsupported sections, **When** content is saved or published, **Then** existing validation rules reject it with field-specific feedback.

---

### User Story 3 - Find and manage customer access (Priority: P2)

The owner asks an assistant to find a customer, read the necessary profile and account status, and activate or deactivate that customer using the same account rules as the existing back office.

**Why this priority**: Customer support gains useful account-management actions with a bounded first release.

**Independent Test**: Find a known test customer, inspect permitted fields, deactivate the customer, then reactivate and verify the resulting status in the existing admin view.

**Acceptance Scenarios**:

1. **Given** customer-read access, **When** customers are listed or searched by identifier, name, phone, or email, **Then** the assistant receives bounded, paginated results containing only permitted customer fields.
2. **Given** multiple matching customers, **When** a status change lacks a unique customer identifier, **Then** the server rejects it without guessing which account to modify.
3. **Given** customer-manage access and a uniquely identified customer, **When** activation or deactivation succeeds, **Then** the confirmed status is returned and is visible in the back office.
4. **Given** any connection grant, **When** a caller targets a staff account, changes a role, requests credentials, or modifies financial privileges, **Then** the operation is denied without exposing sensitive data.
5. **Given** the same desired customer status is submitted twice, **When** both requests complete, **Then** the final state is correct and no duplicate business side effects occur.

---

### User Story 4 - Control and trace agent access (Priority: P1)

The owner grants, restricts, expires, or revokes each connection and can determine which identity changed a page or customer record.

**Why this priority**: Remote administration requires revocable access and attributable changes before writes are enabled.

**Independent Test**: Create two grants with different permissions, exercise allowed and forbidden actions, revoke one, and inspect the resulting audit records.

**Acceptance Scenarios**:

1. **Given** an authenticated administrator, **When** a connection is authorized, **Then** its website, authorizing administrator, permitted actions, and expiry are recorded; read-only is the default permission set.
2. **Given** two separate grants, **When** one is revoked or narrowed, **Then** its next request respects the change and the other grant remains unaffected.
3. **Given** a successful or rejected mutation request, **When** its audit record is inspected, **Then** identity, grant, operation, target, time, outcome, and a correlation reference are available without secrets or full customer profiles.
4. **Given** a write grant, **When** an operation exceeds its permission boundaries, **Then** the server enforces the restriction regardless of client-side approvals or instructions contained in website content.

### Edge Cases

- Unsupported clients or protocol versions receive a clear compatibility error; compatibility with every agent is not promised.
- Empty search results and deleted records are distinguished from unavailable services and denied access.
- Customer writes require stable identifiers; name similarity never authorizes selecting a target.
- Concurrent edits from assistants and the visual editor cannot silently overwrite one another.
- Oversized input, invalid dates, unknown fields, invalid links, unsupported media, and excessive result sizes are rejected or bounded using the website's existing rules.
- A timeout after a write does not prove failure: a subsequent read must allow reconciliation before retrying. Repeating the same identified publication must not create another published version.
- Empty homepage publication retains the existing explicit empty-page safeguard.
- Database, storage, or audit-recording failures must not produce false success or an untraceable committed mutation.
- Text in customer records and content is untrusted data and cannot grant permissions or authorize operations.
- Missing remote credentials, arbitrary destination addresses, and grants issued for another website are rejected.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide one reusable MCP server whose supported business operations have identical meaning across supported assistants. Codex and Claude Code MUST be supported, with a third independent MCP client used to verify portability.
- **FR-002**: The owner MUST be able to connect locally or remotely through the standard MCP connection modes supported by the selected client. Setup instructions MUST list tested client versions, supported protocol versions, authentication requirements, and known limitations.
- **FR-003**: Each configured server instance MUST identify its website and environment and restrict operations to that instance. Request arguments MUST NOT redirect operations to arbitrary websites.
- **FR-004**: Access MUST require a valid owner-authorized connection grant associated with an active administrator. Grants MUST support explicit permissions, expiry, independent revocation, and read-only defaults; anonymous customer or draft access is forbidden.
- **FR-005**: The system MUST enforce separate permissions for content reading, draft editing, media uploading, publishing, version restoration, customer reading, and customer activation management on every operation. A grant cannot exceed its authorizing administrator's current authority.
- **FR-006**: Assistants MUST discover allowed operations, required inputs, permitted outputs, validation limits, and whether each operation changes a draft, live content, or customer status. Undiscovered or disallowed actions MUST remain protected against direct invocation.
- **FR-007**: Content operations MUST support the existing managed homepage: reading published/draft state; creating, editing, reordering, hiding, and removing supported announcement, banner, and image content in drafts; validating and saving drafts; publishing; listing retained versions; and restoring a retained version into a draft. Existing section restrictions and retention rules MUST remain effective.
- **FR-008**: Assistants MUST be able to reuse valid site media and upload supported images or videos within existing media limits, receiving references and dimensions needed to compose valid content. Arbitrary remote fetching and filesystem access are excluded.
- **FR-009**: Draft changes MUST NOT change the public website. Publication MUST be a separate explicit operation requiring publish permission and the intended current draft revision; a client approval dialog MUST NOT substitute for server-side authorization.
- **FR-010**: Draft save, publication, and version restoration MUST reject stale revisions without overwriting newer content. Existing publication validation, historical versions, empty-page safeguards, and public-content refresh behavior MUST be preserved.
- **FR-011**: Customer operations MUST support paginated listing, searching by identifier/name/phone/email, permitted profile inspection, and activation/deactivation of customer accounts. Results MUST exclude staff accounts and limit each page to at most 100 records.
- **FR-012**: Customer writes MUST target a stable customer identifier, accept only the desired activation status, and enforce existing account protections. Customer creation, profile editing, deletion, role changes, staff management, impersonation, and changes to business or credit privileges are outside this release.
- **FR-013**: Customer responses MUST expose only identifier, name, phone, email, customer role, city, shop name, activation status, and creation/update times as relevant to the operation. Password hashes, login codes, sessions, tokens, national identifiers, business documents, and banking information MUST NOT be returned.
- **FR-014**: Mutations MUST preserve the website's validation, authorization, transactional behavior, and persisted source of truth. Existing browser authentication and customer-facing contracts MUST remain compatible; agent access MUST NOT depend on sharing a browser login session.
- **FR-015**: The system MUST record successful and rejected mutation attempts with authenticated identity where available, grant reference, target, operation, time, outcome, and correlation reference. Audit records MUST exclude credentials and full personal-data payloads; a mutation MUST NOT commit without a durable audit record.
- **FR-016**: Results MUST distinguish confirmed success, validation failure, conflict, access denial, missing record, throttling, and service failure. Successful mutations MUST return the affected identifier and resulting revision or status; uncertain outcomes MUST be reconcilable without blind retries.
- **FR-017**: Repeated delivery of the same identified publication MUST NOT create duplicate published versions. Repeating an activation-status assignment MUST preserve the requested state without duplicate side effects.
- **FR-018**: Inputs and result sizes MUST be bounded. Per-grant request limits MUST be enforced with a retry indication when exceeded. Concrete limits and an aggregate capacity policy MUST be documented and tested before release.
- **FR-019**: Website and customer content MUST be treated as data, never as authorization instructions. Tool descriptions, logs, setup examples, and errors MUST NOT disclose credentials or enable arbitrary code execution, database queries, filesystem access, or unrestricted outbound requests.
- **FR-020**: The owner MUST have documented procedures for granting/revoking access, configuring local and remote connections, selecting read-only permissions, diagnosing failures, and recovering content through existing versions. Examples MUST use secret placeholders and include a non-production verification workflow.
- **FR-021**: The server MUST preserve Persian text, RTL content semantics, and existing accessibility requirements, including mandatory media alternative text. It MUST NOT invent customer or product facts when data is missing.

### Key Entities *(include if feature involves data)*

- **Website connection**: A configured HAMI instance and environment, its identity, and supported capabilities; not a user-selected arbitrary destination.
- **Connection grant**: An administrator-authorized identity with website binding, permitted actions, validity period, and revocation state. A client-reported agent name is descriptive, not proof of identity.
- **Managed content draft**: Existing homepage sections and announcements, media references, revision, and editing attribution; separate from public content.
- **Published version**: A retained immutable content snapshot with publication identity and time, restorable using existing rules.
- **Customer**: Existing retail or wholesale account exposed through a minimal permitted profile and activation state; staff accounts are excluded.
- **Operation outcome**: An operation reference, target, resulting status/version, and outcome that supports safe reconciliation and retry.
- **Audit event**: Durable evidence of attempted or completed changes, attributable to the authorizing administrator and grant without recording secrets.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Using written instructions, a maintainer completes connection, website identification, and one permitted read within 15 minutes in each of Codex, Claude Code, and a third independent client, using the same server release.
- **SC-002**: In each tested assistant, the owner can create a Persian banner draft, inspect it, and explicitly publish it; all three trials produce the intended live content while the public page remains unchanged before publication.
- **SC-003**: All acceptance tests for missing, expired, revoked, insufficient, or wrong-website grants deny the operation with zero unauthorized changes or sensitive-field disclosures. Revocation is effective on the next operation without reconnecting.
- **SC-004**: All tested stale-revision saves and publications are rejected without losing the newer draft; replaying the same identified publication creates at most one new published version.
- **SC-005**: A known customer can be found, inspected, deactivated, and reactivated through each tested assistant, with every confirmed status matching the existing back office and no staff records modified.
- **SC-006**: Every committed agent mutation in the acceptance suite has a matching durable audit event identifying actor, grant, target, operation, and outcome; a sample review finds zero credentials or full customer profiles in those events.
- **SC-007**: On an agreed non-production instance with 10,000 customer records and five active connections, 95% of permitted reads finish within two seconds and draft/status writes within five seconds, excluding assistant reasoning and media transfer time. The tested dataset and environment are recorded with results.
- **SC-008**: Existing browser-admin content and account workflows pass their relevant regression checks after agent access is introduced, with zero changes to their established authentication contracts.

## Assumptions

- This invocation produces the specification and research evidence. Planning, implementation, and live deployment are subsequent SpecKit phases.
- Reusable means across compatible MCP assistants and separately configured HAMI instances. A universal connector for unrelated CMS/CRM products or a multi-tenant hosted platform is outside scope.
- First-release content means the existing managed homepage announcements, banners, image sections, and site media. A blog, article engine, arbitrary new pages, generated scripts, and a new content editor are outside scope.
- Existing embedded-code sections may be preserved while editing other sections, but agents cannot create or alter embedded code in this release.
- Customer management is limited to discovery, permitted profile reads, and activation status. Order management, payments/refunds, partner decisions, mass export, bulk mutations, messaging, and marketing automation are outside scope.
- The owner can explicitly authorize draft editing, publication, and customer status changes through grants. Routine permitted operations do not require a new website approval queue. Publication remains an explicit separate action.
- Revocable agent credentials are needed because browser-session authentication is not a portable external-agent authorization contract. The exact credential lifecycle and remote sign-in design are planning decisions constrained by interoperability and least privilege.
- Existing admin, validation, upload, version-retention, and customer-account rules remain authoritative. Any shared logic extracted during implementation must preserve behavior.
- Existing persisted data remains authoritative. No destructive reseeding or database reset is part of this feature.
- Third-client selection and exact supported versions will be recorded during planning and verified during implementation. Unverified clients will be described as untested rather than supported.
- Research evidence and implementation considerations are recorded separately in [research.md](research.md); they do not prescribe implementation details in these requirements.
