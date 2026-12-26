# COLLAB-0: Nexus-Collab & Productivity Architecture Specification

**Status:** Architecture Specification (Design Phase — Zero Implementation Code)
**Platform Layer:** First-Class Modular Ecosystem built natively in Rust on **Nexus-IO**, **Nexus-IDP**, **Nexus-DB**, **Nexus S3 / CAS**, and **Nexus-Shell / Nexus-UX**.
**Clean-Room Licensing Mandate:** 100% clean-room Rust & TypeScript implementation under Aerea-Nexus licensing. Zero GPL, AGPL, or proprietary source code reuse from Gromox, Proton, ONLYOFFICE/Euro-Office, or third-party suites; external systems serve strictly as capability and protocol-interoperability references.

---

## 1. Architectural Thesis: One Platform Substrate, Zero Parallel Infrastructure

Nexus-Collab brings complete enterprise communications, groupware, real-time messaging, video conferencing, and collaborative office productivity to Aerea-Nexus **without introducing a second database, user directory, blob store, or orchestration daemon**.

| Concern | Authoritative Aerea-Nexus Subsystem | Explicitly Prohibited Anti-Pattern |
| :--- | :--- | :--- |
| **Users, Organizations, Domains, Groups, RBAC, OAuth2/OIDC, Passkeys, MFA** | **Nexus-IDP / Nexus-IAM** (`nexus::system`) | Separate MySQL/LDAP/SQLite mail user tables |
| **Mailboxes, Folders, Threads, Flags, Calendar Events, Contacts, Tasks, Chat Channels, Document ACLs, Delta Sync Watermarks** | **Nexus-DB** (`io/crates/nexus-db`, sharded per org/tenant, term-fenced binary WAL replication) | Per-user SQLite mailbox files or parallel NoSQL stores |
| **MIME Bodies, Attachments, Inline Media, Chat Files, Recordings, CRDT Snapshots, OOXML/ODF/PDF Blobs** | **Nexus S3 / CAS** (`CasStore` / `BlobBridge`, BLAKE3 content-addressed, single-instance deduplication, HRW placement) | Local filesystem Maildir silos outside CAS |
| **Real-Time Push & Resumable Event Streams** | **`OrderedLiveStream`** (WebSocket primary + optional SSE adapter, `group_id:shard_id:lsn` cursors) | Ad-hoc polling or unresumable in-memory pub/sub |
| **SFU Media Routing, Document Conversion, Full-Text & Semantic Search, AI Assistance** | **Nexus-IO Mesh Compute & Cells** (`OpenRaftHostGuard` capacity authority, CPU/GPU sharding, WireGuard PQ-PSK mesh) | Unmanaged sidecar daemons bypassing placement/fencing |
| **Client Workspace & Device Peripherals** | **Nexus-Shell + Nexus-UX** (strict CSP, zero `'unsafe-eval'`, `$sql`, `$native`, consent-gated camera/mic `NXDF` leases) | Separate non-Nexus SPA frameworks or native logic duplication |

---

## 2. Capability Pillars & Modular Crate Boundaries

Nexus-Collab is structured as modular, feature-gated Rust crates/modules mounted into the Nexus-IO daemon (never bloating minimal edge/embedded profiles):

```mermaid
flowchart TD
    Shell["Nexus-Shell / Nexus-UX Apps (Mail · Calendar · Contacts · Chat · Meet · Docs/Sheets/Slides)"]
    Proto["Protocol & Compatibility Gateways (JMAP · SMTP/IMAP · CalDAV/CardDAV · MS Graph v1.0 · WebRTC SFU)"]
    Core["Nexus-Collab Domain Services (collab-mail · collab-calendar · collab-contacts · collab-chat · collab-meet · collab-office)"]
    Sub["Aerea-Nexus Substrate (Nexus-IDP · Nexus-DB · Nexus S3/CAS · OrderedLiveStream · Nexus-IO Mesh/Cells)"]

    Shell --> Proto
    Shell --> Core
    Proto --> Core
    Core --> Sub
```

### Pillar A — Mail & Groupware (`collab-mail`, `collab-calendar`, `collab-contacts`, `collab-tasks`)
- **Mail:** Multi-domain mailboxes, shared/delegated mailboxes, folders & labels, deterministic thread grouping (`References`/`In-Reply-To`/normalized subject), Sieve-equivalent server rules, full-text + HNSW semantic search (on indexed tenants), out-of-office auto-replies, immutable BLAKE3 deduplicated MIME & attachment storage in CAS.
- **Transport & Delivery:** Native Rust SMTP MTA/Submission (ports 25/465/587 with mandatory STARTTLS/implicit TLS, SPF, DKIM signing/verification, DMARC evaluation, ARC, MTA-STS, DANE, bounce/DSN handling, rate limiting & outbound queue backed by Nexus-DB + OpenRaft dispatch intents).
- **Client Protocols:**
  - **JMAP (RFC 8620 / 8621 / 8984)** — primary modern protocol for web/mobile mail, calendar, and contacts.
  - **IMAP4rev2 (RFC 9051)** with `IDLE`, `CONDSTORE`/`QRESYNC` mapped directly to Nexus-DB WAL LSNs (and optional POP3 compatibility).
  - **CalDAV (RFC 4791) & CardDAV (RFC 6352)** with iTIP/iMIP scheduling invitations, recurring RRULE expansion, free/busy lookups, room/equipment resource booking, and Global Address List (GAL) backed by Nexus-IAM.
  - **Exchange Interoperability (Phased):** EWS / ActiveSync (EAS) / MAPI-over-HTTP prioritized strictly by enterprise client demand after JMAP + MS Graph + IMAP/CalDAV/CardDAV reach conformance.

### Pillar B — Real-Time Chat / IM & Presence (`collab-chat`)
- **Domain Model:** Workspaces/Teams, public & private channels, group/1:1 direct messages, threaded replies, reactions, `@mentions`, pinned messages, edit/delete tombstones with audit history, and CAS-referenced attachments.
- **Delivery & Resumability:** Every committed message appends to the tenant's Nexus-DB shard WAL and fans out over **`OrderedLiveStream`** WebSockets using canonical `group_id:shard_id:lsn` cursors so reconnecting desktop/mobile clients resume gap-free without silent message loss.
- **Presence & Typing:** Ephemeral state coordinated over Nexus-IO mesh pub/sub (never written to OpenRaft's consensus log).
- **Optional E2EE Rooms:** MLS (RFC 9420) group key agreement with PQ-hybrid ciphersuite option; clearly flagged per room with client-side key verification.

### Pillar C — Meetings & Video Conferencing (`collab-meet`)
- **Media Plane (Native Rust WebRTC SFU):** ICE/STUN/TURN, DTLS-SRTP, simulcast/SVC layer selection, active-speaker detection, screen sharing, breakout rooms, waiting room/lobby authorization via Nexus-IAM.
- **Distributed Multi-Node Cascading:** Large or geographically dispersed meetings cascade encrypted RTP media streams across Nexus-IO nodes over the existing **WireGuard PQ-PSK mesh**, scheduled via `OpenRaftHostGuard` bandwidth/CPU reservations.
- **Physical Device Integration:** Captures camera/microphone/speaker via browser WebRTC on web, or via Nexus-IO's consent-gated **Hardware Capability Fabric (`NXDF` v1)** on native hosts (`C_effective = C_req ∩ C_op ∩ C_IAM ∩ C_OS`).
- **Recordings & AI Transcription:** Recordings stream directly into Nexus S3/CAS as chunked WebM/MP4 blobs with BLAKE3 verification; optional live captions & meeting summaries dispatch to Nexus-IO's GPU inference mesh when tenant policy allows.
- **Optional Media E2EE:** SFrame / WebRTC Encoded Transform (Insertable Streams) with explicit disabling of server-side cloud recording/transcription when E2EE is active.

### Pillar D — Collaborative Productivity Suite (`collab-office`: Docs, Sheets, Slides)
- **Storage & Collaboration Engine:**
  - Canonical document model backed by conflict-free CRDT operation logs stored in Nexus-DB (per-document shard/stream) with periodic compacted BLAKE3 snapshots in Nexus S3/CAS and full immutable version history.
  - Real-time cursor presence and CRDT delta sync over **`OrderedLiveStream`** WebSockets.
- **Format Interoperability (Clean-Room):**
  - Sandboxed WASM/Cell import & export pipelines for **OOXML** (`.docx`, `.xlsx`, `.pptx`), **ODF** (`.odt`, `.ods`, `.odp`), **Markdown**, **CSV**, and deterministic **PDF** export.
  - Strictly zero AGPL/GPL third-party engine code; browser-side editors built as strict-CSP Nexus-UX modules mounted in Nexus-Shell workspace tabs.

---

## 3. Canonical Data & Storage Contracts (Nexus-DB + Nexus S3/CAS)

### 3.1 Multi-Tenant Namespace & Sharding Boundary
Every organization/tenant maps to an isolated Nexus-DB namespace (`org:<org_id>:collab`) and S3 bucket/prefix (`collab-<org_id>`). Cross-tenant queries fail closed at the IAM authorization layer (`AuthContext`) before reaching storage.

### 3.2 Core Entity Families (Nexus-DB Tables)
- **Mail:** `collab_mailbox`, `collab_folder`, `collab_thread`, `collab_message` (envelope headers, flags, folder membership, `raw_mime_cid`, `text_preview`, `wal_lsn`), `collab_attachment` (`blob_cid`, `sha256`/`blake3`, `content_type`, `size_bytes`, `ref_count`), `collab_rule`, `collab_smtp_queue`.
- **Calendar & Contacts:** `collab_calendar`, `collab_event` (RFC 5545 / JSCalendar canonical JSON + indexed `start_utc`/`end_utc`/`rrule`), `collab_event_attendee`, `collab_address_book`, `collab_contact` (JSContact / vCard 4.0), `collab_task`.
- **Chat:** `collab_channel`, `collab_channel_member`, `collab_chat_message`, `collab_reaction`, `collab_read_cursor`.
- **Meetings:** `collab_meeting`, `collab_meeting_participant`, `collab_meeting_recording` (`blob_cid`, `transcript_cid`).
- **Productivity:** `collab_document` (`doc_type: doc|sheet|slide`, `head_snapshot_cid`, `head_op_lsn`, `acl_id`), `collab_doc_op`, `collab_doc_comment`, `collab_doc_version`.
- **Sync & Webhooks:** `collab_delta_token` (maps opaque external `deltaLink`/JMAP state token → canonical `group_id:shard_id:lsn`), `collab_webhook_subscription` (expiration, clientState, resource filter).

### 3.3 ZCZS Binary Blob & Attachment Contract
- Raw MIME messages, attachments, recordings, and office binaries are stored **exclusively in Nexus S3/CAS** via streaming `Bytes` ownership transfer (never base64-wrapped inside JSON or stuffed into OpenRaft consensus entries).
- Identical attachments sent to $N$ recipients within the same tenant/encryption domain store **one** BLAKE3 content-addressed blob referenced by $N$ metadata rows, with reference-counted / GC-safe tombstone deletion respecting legal holds.
- Every `GET` verifies the retrieved bytes against the authoritative BLAKE3 CID before returning (matching IO-C's S3 integrity invariant).

---

## 4. Interoperability & Migration Contracts

We enforce a strict architectural separation between **Live Client/API Compatibility** (allowing existing applications and mail/calendar clients to operate against Aerea-Nexus) and **Migration Connectors** (importing historical data from external clouds).

### 4.1 Live API Compatibility — Microsoft Graph v1.0 Subset (Operation-by-Operation)

| Domain | Supported Operations (v1.0) | Required OAuth2 Scopes (Nexus-IDP) | Pagination / Delta / Subscriptions |
| :--- | :--- | :--- | :--- |
| **Users & Org** | `GET /me`, `GET /users`, `GET /users/{id}`, `GET /groups`, `GET /groups/{id}/members` | `User.Read`, `User.ReadBasic.All`, `Group.Read.All` | `$top`, `$select`, `$filter` (eq/startsWith), `@odata.nextLink` |
| **Mail** | `GET/POST /me/messages`, `GET/PATCH/DELETE /me/messages/{id}`, `POST /me/sendMail`, `GET/POST /me/mailFolders`, `GET /me/mailFolders/{id}/messages/delta`, `GET/POST /me/messages/{id}/attachments` | `Mail.Read`, `Mail.ReadWrite`, `Mail.Send` | `@odata.nextLink`, `@odata.deltaLink` (backed by Nexus-DB WAL LSN; stale pruned cursors return `410 Gone` + `syncStateNotFound`), `POST /subscriptions` |
| **Calendar** | `GET/POST /me/calendars`, `GET/POST /me/events`, `GET/PATCH/DELETE /me/events/{id}`, `GET /me/calendarView?startDateTime=...&endDateTime=...`, `POST /me/calendar/getSchedule`, `GET /me/events/delta` | `Calendars.Read`, `Calendars.ReadWrite` | Expanded recurrence instances in `calendarView`, `@odata.deltaLink`, `POST /subscriptions` |
| **Contacts** | `GET/POST /me/contacts`, `GET/PATCH/DELETE /me/contacts/{id}`, `GET /me/contacts/delta` | `Contacts.Read`, `Contacts.ReadWrite` | `@odata.nextLink`, `@odata.deltaLink` |
| **Chat** | `GET/POST /me/chats`, `GET/POST /chats/{id}/messages`, `GET /chats/{id}/messages/delta` | `Chat.Read`, `Chat.ReadWrite` | `@odata.nextLink`, `@odata.deltaLink`, `POST /subscriptions` |
| **Meetings** | `POST /me/onlineMeetings`, `GET /me/onlineMeetings/{id}`, `GET /me/onlineMeetings/{id}/recordings` | `OnlineMeetings.ReadWrite` | Standard Graph resource JSON + join URL |
| **Files / Docs** | `GET /me/drive/root/children`, `GET/PUT/DELETE /me/drive/items/{id}/content`, `GET /me/drive/root/delta` | `Files.Read`, `Files.ReadWrite` | Backed directly by Nexus S3/CAS; `If-Match` / `If-None-Match` atomic ETag checks |
| **Cross-Cutting** | `POST /$batch` (max 20 sub-requests, per-request authz), `POST/PATCH/DELETE /subscriptions` | Per-resource scope | Standard OData error envelope `{ "error": { "code", "message", "innerError": { "request-id", "date" } } }`; unsupported OData clauses fail explicitly with `501 NotImplemented` or `400 BadRequest` (never silently ignored). |

### 4.2 Open Standards Conformance Targets
- **Mail:** RFC 5321/5322 (SMTP/MIME), RFC 6376 (DKIM), RFC 7208 (SPF), RFC 7489 (DMARC), RFC 8461 (MTA-STS), RFC 8620/8621 (JMAP), RFC 9051 (IMAP4rev2).
- **Groupware:** RFC 4791 (CalDAV), RFC 6352 (CardDAV), RFC 5545/5546 (iCalendar/iTIP), RFC 6350 (vCard 4.0), RFC 8984 (JSCalendar).
- **Real-Time & Media:** WebRTC 1.0 (ICE/STUN/TURN/DTLS-SRTP/Simulcast), MLS (RFC 9420) for optional E2EE rooms.

### 4.3 Migration & Coexistence Connectors (Strictly Decoupled from Serving APIs)
Implemented as resumable, checkpointed Nexus-IO background jobs (with BLAKE3 integrity verification and idempotent re-run keys):
1. **Microsoft 365 Connector:** Graph API delta pull (mail, calendars, contacts, OneDrive/SharePoint docs) + offline **PST/OST** parser import.
2. **Google Workspace Connector:** Gmail/Calendar/People/Drive API pull + offline **MBOX / ICS / vCard / Takeout** import.
3. **Proton Connector:** Standard IMAP/Bridge & Proton Export (MBOX/EML/ICS/vCard) import with optional client-side PGP key import.

---

## 5. Security, Privacy & Encryption Posture

Two explicitly selectable tenant security tiers (configured per org or per mailbox/room):

| Capability | Tier 1: Enterprise Managed (Envelope Encrypted) | Tier 2: Zero-Access E2EE (Proton-Style) |
| :--- | :--- | :--- |
| **At-Rest Encryption** | Per-tenant/per-object DEKs wrapped with org KEK (AES-256-GCM + X-Wing/ML-KEM PQ key wrapping) | Client-side public-key / MLS encryption before upload; server stores opaque ciphertext only |
| **Server-Side Full-Text & Semantic Search** | Supported natively in Nexus-DB (FTS + HNSW) | **Explicitly disabled server-side**; encrypted client-side local index (IndexedDB / WASM) |
| **Server-Side Spam / AV / DLP / Legal Hold** | Supported at ingress MTA and compliance layer | Ingress metadata-only checks; ciphertext archived under legal hold |
| **IMAP / CalDAV / MS Graph Compatibility** | Native direct protocol support | Requires local authenticated **Nexus Bridge** (running via local Nexus-IO daemon) |

**Mandatory Security Invariants:**
- Every protocol gateway (JMAP, IMAP, SMTP Submission, CalDAV/CardDAV, MS Graph, WebRTC signaling, Office WebSocket) enforces the **same Nexus-IAM authentication, RBAC capability checks, and live revocation checks** (no bypass by switching protocols).
- Strict CSP (zero `'unsafe-eval'`) and sanitized HTML email rendering (sandboxed `<iframe sandbox>` + DOMPurify-equivalent HTML sanitizer + remote image blocking by default) in Nexus-Shell Mail.
- Immutable compliance audit trail (`nexus::system`) for mailbox delegation, legal hold placement/release, eDiscovery export, and external sharing.

---

## 6. Phased Implementation Roadmap & Exit Gates

| Phase | Scope | Exit Gate |
| :--- | :--- | :--- |
| **COLLAB-1** | Canonical Nexus-DB schemas + CAS blob service + **JMAP Mail** + **SMTP MTA/Submission** (DKIM/SPF/DMARC) + **Nexus-Shell Mail app** | End-to-end multi-node mail send/receive, attachment CAS dedup, strict-CSP sanitized rendering, and multi-tenant isolation tests pass. |
| **COLLAB-2** | **Calendar & Contacts** (JMAP + CalDAV/CardDAV + iTIP scheduling) + **IMAP4rev2** (`IDLE`/`QRESYNC`) + **Migration Connectors** (MBOX/EML/ICS/vCard/PST) | External standard client interop (Thunderbird, Apple Mail/Calendar, DAVx5) + resumable import verification pass. |
| **COLLAB-3** | **Nexus-Chat** (`OrderedLiveStream` channels, DMs, threads, presence, CAS files) + **Nexus-Meet** (native Rust WebRTC SFU + WireGuard mesh cascade + CAS recordings) | Live multi-device audio/video call across Windows + Android + OCI, gap-free chat reconnect, and peripheral lease revocation pass. |
| **COLLAB-4** | **Microsoft Graph v1.0 Compatibility Gateway** (Mail/Calendar/Contacts/Chat/Meetings/Drive + `$batch` + `deltaLink` + `subscriptions`) + **M365 & Google Workspace live migration** | Automated Graph conformance suite (auth, pagination, delta LSN pruning `410`, batching, error envelopes) passes. |
| **COLLAB-5** | **Nexus-Office** (CRDT Docs, Sheets, Slides + clean-room OOXML/ODF/PDF WASM pipelines) + **Zero-Access E2EE / MLS & Local Bridge** | Multi-user concurrent CRDT editing under strict CSP, round-trip `.docx`/`.xlsx`/`.pptx` fidelity suite, and E2EE negative tests pass. |
