# Nexus SaaS Application Strategy (v2026.02.04)
**Reference Implementations: Standing on the Shoulders of Giants**

> "Good artists copy. Great engineers adapt."

---

## Quick Summary: The Reverse-Engineering Strategy

Instead of building SaaS applications from scratch, we **reverse-engineer proven open-source platforms** and adapt them to Nexus-IO's architecture.

**Why this works**:
- **Battle-tested UX**: ProtonMail, Webiny, Flowise, Mautic have millions of users
- **Known patterns**: Email threading, CMS workflows, AI orchestration are solved problems
- **Faster development**: AI-assisted code conversion (TypeScript → Nexus-UX, PHP → SurrealDB)
- **Production quality**: We inherit years of bug fixes and edge case handling

**The Nexus advantage**:
- **SurrealDB multi-model**: Replace AWS Lambda + DynamoDB + Redis with one database
- **Native multitenancy**: Built-in namespace isolation (no custom tenant logic)
- **Graph relations**: Contacts, campaigns, workflows modeled naturally
- **Real-time everything**: Live queries replace polling/webhooks

---

## Implementation Status (As of 2026-02-04)

### Current Phase: Research & Planning

**Dependencies**: Phases 13-15 (Distributed Storage) must complete first  
**Reason**: SaaS apps require Garage for file storage, WireGuard for secure mesh

### Reference Platform Analysis

- ⏳ **ProtonMail WebClients** - 8 apps monorepo (Mail/Calendar/Drive/VPN/Pass/Wallet)
- ⏳ **Webiny** - Headless CMS with serverless GraphQL architecture
- ⏳ **Flowise** - Visual LLM workflow builder (LangChain orchestration)
- ⏳ **Mautic** - Marketing automation (contacts/campaigns/forms)
- ⏳ **Odoo/ERPNext** - ERP systems (accounting/inventory/HR)
- ⏳ **RustPBX + Jami** - VoIP stack integration

### Planned SaaS Applications (Phases 16-23)

**2026 Q3-Q4: Identity & Communications**
- [ ] Phase 16: Nexus Locker (identity gateway at `nexus.locker`)
- [ ] Phase 17: Nexus Suite (Mail/Calendar/Drive/VPN/Pass/Wallet)

**2027 Q1-Q2: Intelligence & Content**
- [ ] Phase 18: Nexus CMS (Webiny-inspired headless content management)
- [ ] Phase 19: Nexus AI (Flowise-inspired visual LLM workflows)

**2027 Q3-Q4: Enterprise & Commerce**
- [ ] Phase 20: Nexus Marketing (Mautic-inspired campaign automation)
- [ ] Phase 21: Nexus ERP (Odoo/ERPNext hybrid)
- [ ] Phase 22: Nexus Voice (RustPBX + Jami unified communications)
- [ ] Phase 23: Nexus Commerce (multi-tenant e-commerce)

---

## Part 1: The ProtonMail Suite (Phases 16-17)

### 1.1. The Complete Application Portfolio

**Repository**: https://github.com/ProtonMail/WebClients  
**Stack**: TypeScript (93.6%), React, Yarn Workspaces  
**Architecture**: Monorepo with 8 distinct applications

| Proton App | Nexus Service | Purpose | Our Approach |
|------------|---------------|---------|--------------|
| **Proton Account** | **Nexus Locker** | Identity hub, SSO | Gateway for all services |
| **Proton Mail** | **Nexus Mail** | Encrypted email | Full Nexus-UX rewrite |
| **Proton Calendar** | **Nexus Calendar** | Event management | Native Nexus-UX |
| **Proton Drive** | **Nexus Drive** | File storage | Garage S3 backend |
| **Proton VPN** | **Nexus VPN** | Network privacy | WireGuard mesh |
| **Proton Pass** | **Nexus Pass** | Password manager | Native Nexus-UX |
| **Proton Wallet** | **Nexus Wallet** | Crypto + ZA | Zenith Asset UI |
| **Proton Lumo** | *(Research TBD)* | New feature | Analyze on launch |

---

### 1.2. Phase 16: Nexus Locker (2026 Q3)

**Goal**: Identity gateway at `nexus.locker` domain

#### What It Is

Nexus Locker is your **private space on the decentralized web**:
- Single sign-on (SSO) for all Nexus services
- Self-sovereign identity with distributed key management
- WireGuard VPN peer credentials
- Service enablement dashboard (enable/disable Mail, Drive, AI, etc.)
- Storage quota management (Garage allocation)

**Inspiration**: Proton Account (the "my account" portal for ProtonMail users)

#### Schema Design

```sql
-- Nexus Locker: Identity Kernel
DEFINE TABLE locker SCHEMAFULL;
DEFINE FIELD email ON locker TYPE string;
DEFINE FIELD public_key ON locker TYPE string;  -- Ed25519 for E2EE
DEFINE FIELD vpn_config ON locker TYPE object;  -- WireGuard keys
DEFINE FIELD services_enabled ON locker TYPE array<string>;  -- ['mail', 'drive', 'ai']
DEFINE FIELD storage_quota_gb ON locker TYPE int DEFAULT 50;
DEFINE FIELD billing_tier ON locker TYPE string DEFAULT 'free';  -- free/utility/fluid
DEFINE INDEX email_unique ON locker FIELDS email UNIQUE;

-- Service usage tracking (for billing)
DEFINE TABLE usage SCHEMAFULL;
DEFINE FIELD locker ON usage TYPE record<locker>;
DEFINE FIELD service ON usage TYPE string;  -- 'mail', 'ai', 'storage'
DEFINE FIELD timestamp ON usage TYPE datetime;
DEFINE FIELD amount ON usage TYPE decimal;  -- ZA spent or GB used
DEFINE INDEX usage_by_locker ON usage FIELDS locker, timestamp;
```

#### UI/UX Design

**Dashboard** (Nexus-UX implementation):
```html
<!-- Unified service dashboard -->
<div data-signal="locker" data-value="sql('LIVE SELECT * FROM locker:$auth.id')">
  <h1>Welcome, {$locker.email}</h1>
  
  <!-- Service cards -->
  <div class="service-grid">
    <div class="service-card" data-for="service in ['mail', 'drive', 'ai', 'voice']">
      <h3>{service | uppercase}</h3>
      <p>Status: {$locker.services_enabled.includes(service) ? 'Active' : 'Disabled'}</p>
      <button data-on:click="sql('UPDATE locker:$auth.id SET services_enabled += $service')">
        Enable
      </button>
    </div>
  </div>
  
  <!-- Storage usage -->
  <div class="storage-widget">
    <h3>Storage</h3>
    <progress 
      data-var:value="$usage.storage_gb" 
      data-var:max="$locker.storage_quota_gb">
    </progress>
    <p>{$usage.storage_gb} / {$locker.storage_quota_gb} GB used</p>
  </div>
  
  <!-- VPN credentials -->
  <div class="vpn-config">
    <h3>VPN Access</h3>
    <button data-on:click="downloadWireGuardConfig()">
      Download WireGuard Config
    </button>
  </div>
</div>
```

#### Integration Points

**Authentication Flow**:
```
User visits nexus.mail → Redirects to nexus.locker → SSO login → Returns to nexus.mail
                                                                 ↓
                                                     Stores JWT in cookie (httpOnly, secure)
                                                                 ↓
                                              nexus.mail validates JWT with SurrealDB IAM
```

**VPN Provisioning**:
```rust
// Rust kernel: Generate WireGuard config on locker creation
pub async fn provision_vpn_for_locker(locker_id: &str) -> Result<WireguardConfig> {
    let keypair = generate_wireguard_keypair()?;
    let peer_ip = allocate_mesh_ip().await?;  // e.g., 10.200.0.42
    
    // Store in SurrealDB
    db.query("UPDATE locker SET vpn_config = $config WHERE id = $id")
        .bind("config", json!({
            "private_key": keypair.private,
            "public_key": keypair.public,
            "peer_ip": peer_ip,
            "mesh_peers": get_bootstrap_peers().await?,
        }))
        .bind("id", locker_id)
        .await?;
    
    Ok(WireguardConfig { ... })
}
```

---

### 1.3. Phase 17: Nexus Suite (2026 Q4 - 2027 Q1)

#### 1.3.1. Nexus Mail

**Goal**: Production-ready encrypted email with IMAP/SMTP bridge

**Inspiration**: Proton Mail (the core email application)

**Core Features**:
- Email CRUD (compose, send, receive, archive, delete)
- Thread grouping (Gmail-style conversations)
- OpenPGP encryption/decryption (E2EE)
- IMAP/SMTP protocol server (works with Thunderbird, Apple Mail)
- Offline-first sync (SurrealKV local cache)

**Schema Design**:
```sql
-- Email messages
DEFINE TABLE message SCHEMAFULL;
DEFINE FIELD from ON message TYPE string;
DEFINE FIELD to ON message TYPE array<string>;
DEFINE FIELD cc ON message TYPE array<string>;
DEFINE FIELD bcc ON message TYPE array<string>;
DEFINE FIELD subject ON message TYPE string;
DEFINE FIELD body_html ON message TYPE string;
DEFINE FIELD body_text ON message TYPE string;
DEFINE FIELD encrypted ON message TYPE bool DEFAULT false;
DEFINE FIELD thread_id ON message TYPE string;  -- For conversation grouping
DEFINE FIELD labels ON message TYPE array<string>;  -- ['inbox', 'work', 'personal']
DEFINE FIELD received_at ON message TYPE datetime;
DEFINE INDEX thread_idx ON message FIELDS thread_id;
DEFINE INDEX labels_idx ON message FIELDS labels;

-- Email folders (virtual, query-based)
DEFINE TABLE folder SCHEMAFULL;
DEFINE FIELD name ON folder TYPE string;  -- 'Inbox', 'Sent', 'Drafts'
DEFINE FIELD query ON folder TYPE string;  -- SurrealQL: "SELECT * FROM message WHERE 'inbox' IN labels"
DEFINE FIELD owner ON folder TYPE record<locker>;
```

**UX Implementation** (Nexus-UX):
```html
<!-- Email inbox with live query -->
<div class="mail-app" data-signal="messages" 
     data-value="sql('LIVE SELECT * FROM message WHERE owner = $auth.id AND inbox IN labels ORDER BY received_at DESC')">
  
  <!-- Sidebar: Folders -->
  <aside class="folders">
    <div data-for="folder in ['inbox', 'sent', 'drafts', 'archive']">
      <a href="#" data-on:click="setActiveFolder(folder)">
        {folder | capitalize}
        <span class="count">{$messages.filter(m => m.labels.includes(folder)).length}</span>
      </a>
    </div>
  </aside>
  
  <!-- Message list -->
  <main class="message-list">
    <div class="message-row" 
         data-for="msg in $messages.filter(m => activeFolder in m.labels)"
         data-on:click="openMessage(msg.id)">
      <span class="from">{msg.from}</span>
      <span class="subject">{msg.subject}</span>
      <span class="date">{msg.received_at | format('MMM D')}</span>
    </div>
  </main>
  
  <!-- Message viewer -->
  <article class="message-viewer" data-if="$activeMessage">
    <h2>{$activeMessage.subject}</h2>
    <p class="meta">From: {$activeMessage.from} | Date: {$activeMessage.received_at}</p>
    <div class="body" data-html="$activeMessage.body_html"></div>
  </article>
</div>
```

**Protocol Bridges**:
```rust
// Rust kernel: IMAP server for desktop client compatibility
use async_imap::Server;

pub async fn start_imap_server() -> Result<()> {
    let server = Server::bind("0.0.0.0:143").await?;
    
    server.on_login(|username, password| async move {
        // Validate against SurrealDB locker
        let locker = db.query("SELECT * FROM locker WHERE email = $email")
            .bind("email", username)
            .await?;
        
        verify_password(locker.password_hash, password)?;
        Ok(Session { locker_id: locker.id })
    });
    
    server.on_fetch(|session, mailbox, query| async move {
        // Translate IMAP FETCH to SurrealDB query
        let messages = db.query("SELECT * FROM message WHERE owner = $id AND $mailbox IN labels")
            .bind("id", session.locker_id)
            .bind("mailbox", mailbox)
            .await?;
        
        Ok(messages.to_imap_format())
    });
    
    server.run().await
}
```

---

#### 1.3.2. Nexus Calendar

**Goal**: Event management with recurrence rules and CalDAV support

**Inspiration**: Proton Calendar

**Core Features**:
- Event CRUD (create, edit, delete, recurring events)
- Calendar sharing (public/private calendars)
- CalDAV protocol support (sync with iOS Calendar, Google Calendar)
- Event reminders (email + push notifications)

**Schema Design**:
```sql
-- Calendar events
DEFINE TABLE event SCHEMAFULL;
DEFINE FIELD title ON event TYPE string;
DEFINE FIELD description ON event TYPE string;
DEFINE FIELD start_time ON event TYPE datetime;
DEFINE FIELD end_time ON event TYPE datetime;
DEFINE FIELD recurrence_rule ON event TYPE string;  -- RRULE format (RFC 5545)
DEFINE FIELD calendar ON event TYPE record<calendar>;
DEFINE FIELD attendees ON event TYPE array<string>;  -- Email addresses
DEFINE INDEX calendar_idx ON event FIELDS calendar, start_time;

-- Calendars (can have multiple per user)
DEFINE TABLE calendar SCHEMAFULL;
DEFINE FIELD name ON calendar TYPE string;
DEFINE FIELD owner ON calendar TYPE record<locker>;
DEFINE FIELD color ON calendar TYPE string DEFAULT '#3498db';
DEFINE FIELD shared_with ON calendar TYPE array<record<locker>>;
```

**UX Implementation**:
```html
<!-- Month view calendar -->
<div class="calendar-app" data-signal="events" 
     data-value="sql('LIVE SELECT * FROM event WHERE calendar.owner = $auth.id')">
  
  <!-- Month grid (simplified) -->
  <div class="month-view">
    <div class="day" data-for="day in daysInMonth">
      <span class="date">{day}</span>
      <div class="event-pill" 
           data-for="event in $events.filter(e => sameDay(e.start_time, day))"
           data-style:background-color="event.calendar.color">
        {event.title}
      </div>
    </div>
  </div>
  
  <!-- Event editor modal -->
  <dialog data-var:open="$editingEvent != null">
    <h2>{$editingEvent ? 'Edit Event' : 'New Event'}</h2>
    <input type="text" data-var:value="$editingEvent.title" placeholder="Event title">
    <input type="datetime-local" data-var:value="$editingEvent.start_time">
    <input type="datetime-local" data-var:value="$editingEvent.end_time">
    <button data-on:click="saveEvent()">Save</button>
  </dialog>
</div>
```

---

#### 1.3.3. Nexus Drive

**Goal**: File storage with Garage backend and end-to-end encryption

**Inspiration**: Proton Drive

**Core Features**:
- File upload/download (drag-drop interface)
- Folder hierarchy (unlimited nesting)
- File sharing (public links or specific users)
- Version history (track file changes)
- WebDAV protocol support

**Schema Design**:
```sql
-- Files (metadata in SurrealDB, bytes in Garage)
DEFINE TABLE file SCHEMAFULL;
DEFINE FIELD name ON file TYPE string;
DEFINE FIELD size_bytes ON file TYPE int;
DEFINE FIELD mime_type ON file TYPE string;
DEFINE FIELD garage_bucket ON file TYPE string;  -- e.g., 'drive-locker123'
DEFINE FIELD garage_key ON file TYPE string;  -- e.g., 'documents/invoice.pdf'
DEFINE FIELD owner ON file TYPE record<locker>;
DEFINE FIELD folder ON file TYPE option<record<folder>>;  -- NULL = root
DEFINE FIELD encrypted ON file TYPE bool DEFAULT true;
DEFINE FIELD uploaded_at ON file TYPE datetime;
DEFINE INDEX owner_idx ON file FIELDS owner, folder;

-- Folders (nested structure)
DEFINE TABLE folder SCHEMAFULL;
DEFINE FIELD name ON folder TYPE string;
DEFINE FIELD parent ON folder TYPE option<record<folder>>;  -- NULL = root
DEFINE FIELD owner ON folder TYPE record<locker>;
```

**File Upload Flow**:
```javascript
// Browser: Upload file to Nexus Drive
async function uploadFile(file) {
  // 1. Encrypt file in browser (E2EE)
  const encrypted = await encryptFile(file, userKey);
  
  // 2. Create metadata in SurrealDB
  const metadata = await sql(`
    CREATE file CONTENT {
      name: ${file.name},
      size_bytes: ${encrypted.byteLength},
      mime_type: ${file.type},
      garage_bucket: 'drive-${auth.id}',
      garage_key: 'files/${uuid()}',
      owner: locker:${auth.id},
      uploaded_at: time::now()
    }
  `);
  
  // 3. Upload encrypted bytes to Garage (S3 API)
  await fetch(`http://garage.internal.mesh/${metadata.garage_bucket}/${metadata.garage_key}`, {
    method: 'PUT',
    body: encrypted,
    headers: { 'Content-Type': 'application/octet-stream' }
  });
  
  return metadata;
}
```

---

#### 1.3.4. Nexus VPN

**Goal**: WireGuard mesh management UI

**Inspiration**: Proton VPN

**Core Features**:
- VPN profile download (WireGuard config)
- Kill-switch settings (block non-VPN traffic)
- Split-tunneling rules (allow LAN traffic outside VPN)
- Peer selection (choose exit node manually)

**UX Implementation**:
```html
<!-- VPN management dashboard -->
<div class="vpn-app" data-signal="vpn_status" 
     data-value="sql('LIVE SELECT * FROM locker:$auth.id')">
  
  <div class="status-indicator" data-class:connected="$vpn_status.vpn_config.connected">
    <h2>{$vpn_status.vpn_config.connected ? 'Connected' : 'Disconnected'}</h2>
    <p>IP: {$vpn_status.vpn_config.peer_ip}</p>
  </div>
  
  <button data-on:click="toggleVPN()">
    {$vpn_status.vpn_config.connected ? 'Disconnect' : 'Connect'}
  </button>
  
  <!-- Peer selection -->
  <div class="peer-list">
    <h3>Exit Nodes</h3>
    <div data-for="peer in $vpn_status.vpn_config.mesh_peers">
      <label>
        <input type="radio" name="exit_node" data-var:value="peer.ip">
        {peer.location} ({peer.latency}ms)
      </label>
    </div>
  </div>
  
  <!-- Download config -->
  <button data-on:click="downloadConfig()">
    Download WireGuard Config
  </button>
</div>
```

---

#### 1.3.5. Nexus Pass

**Goal**: Password manager with browser auto-fill

**Inspiration**: Proton Pass

**Core Features**:
- Password vault (E2EE storage)
- Password generator (configurable strength)
- Browser extension (auto-fill credentials)
- Secure notes (store API keys, credit cards)

**Schema Design**:
```sql
-- Password entries
DEFINE TABLE credential SCHEMAFULL;
DEFINE FIELD title ON credential TYPE string;  -- 'GitHub Login'
DEFINE FIELD url ON credential TYPE string;  -- 'https://github.com'
DEFINE FIELD username ON credential TYPE string;
DEFINE FIELD password_encrypted ON credential TYPE string;  -- AES-256 encrypted
DEFINE FIELD notes ON credential TYPE string;
DEFINE FIELD owner ON credential TYPE record<locker>;
DEFINE FIELD created_at ON credential TYPE datetime;
DEFINE INDEX owner_idx ON credential FIELDS owner;
```

**Browser Extension Integration**:
```javascript
// Browser extension: Auto-fill login form
chrome.webRequest.onBeforeRequest.addListener(async (details) => {
  const url = new URL(details.url);
  
  // Query SurrealDB for matching credential
  const creds = await sql(`
    SELECT username, password_encrypted 
    FROM credential 
    WHERE owner = locker:$auth.id 
      AND url CONTAINS '${url.hostname}'
  `);
  
  if (creds.length) {
    // Decrypt password with user's master key
    const password = await decrypt(creds[0].password_encrypted, masterKey);
    
    // Inject into form
    document.querySelector('input[type="password"]').value = password;
    document.querySelector('input[type="email"]').value = creds[0].username;
  }
});
```

---

#### 1.3.6. Nexus Wallet

**Goal**: Zenith Asset (ZA) management + crypto wallet

**Inspiration**: Proton Wallet

**Core Features**:
- ZA balance and transaction history
- Fiat-to-ZA conversion (credit card onramp)
- External wallet integration (BTC, ETH)
- Payment gateway for Nexus Commerce

**Schema Design**:
```sql
-- ZA transactions
DEFINE TABLE za_transaction SCHEMAFULL;
DEFINE FIELD from ON za_transaction TYPE record<locker>;
DEFINE FIELD to ON za_transaction TYPE record<locker>;
DEFINE FIELD amount ON za_transaction TYPE decimal;
DEFINE FIELD za_price_usd ON za_transaction TYPE decimal;  -- Exchange rate snapshot
DEFINE FIELD description ON za_transaction TYPE string;  -- 'AI inference', 'Storage quota'
DEFINE FIELD timestamp ON za_transaction TYPE datetime;
DEFINE INDEX from_idx ON za_transaction FIELDS from, timestamp;
DEFINE INDEX to_idx ON za_transaction FIELDS to, timestamp;

-- ZA balance (derived from transactions)
DEFINE TABLE za_balance AS 
  SELECT 
    owner,
    SUM(CASE WHEN from = owner THEN -amount ELSE amount END) AS balance
  FROM za_transaction
  GROUP BY owner;
```

**UX Implementation**:
```html
<!-- Wallet dashboard -->
<div class="wallet-app" data-signal="balance" 
     data-value="sql('LIVE SELECT * FROM za_balance WHERE owner = locker:$auth.id')">
  
  <h1>Your Balance</h1>
  <p class="balance">{$balance.balance} ZA</p>
  <p class="usd-equiv">≈ ${$balance.balance * $za_price_usd} USD</p>
  
  <!-- Buy ZA -->
  <button data-on:click="buyZA()">
    Buy ZA with Credit Card
  </button>
  
  <!-- Transaction history -->
  <div class="transaction-list" data-signal="txs" 
       data-value="sql('LIVE SELECT * FROM za_transaction WHERE from = $auth.id OR to = $auth.id ORDER BY timestamp DESC LIMIT 50')">
    <div class="tx-row" data-for="tx in $txs">
      <span>{tx.timestamp | format('MMM D, YYYY')}</span>
      <span>{tx.description}</span>
      <span class="amount" data-class:positive="tx.to == $auth.id">
        {tx.to == $auth.id ? '+' : '-'}{tx.amount} ZA
      </span>
    </div>
  </div>
</div>
```

---

## Part 2: Content & Intelligence (Phases 18-19)

### 2.1. Phase 18: Nexus CMS (2027 Q1)

**Goal**: Headless content management system for websites/apps

**Inspiration**: Webiny (serverless GraphQL CMS)

**Repository**: https://github.com/webiny/webiny-js  
**Stack**: TypeScript, GraphQL, DynamoDB (we replace with SurrealDB)

#### Core Features

- **Dynamic Content Models**: Define custom content types (Blog Post, Product, Event)
- **Draft/Published/Archived Workflows**: Content lifecycle management
- **Asset Management**: Images, videos, PDFs (stored in Garage)
- **GraphQL API**: Query content from any frontend
- **Nexus-UX Admin Panel**: Visual content editor

#### Schema Design

```sql
-- Content models (user-defined schemas)
DEFINE TABLE content_model SCHEMAFULL;
DEFINE FIELD name ON content_model TYPE string;  -- 'blog_post', 'product'
DEFINE FIELD fields ON content_model TYPE array<object>;  -- [{name: 'title', type: 'string'}, ...]
DEFINE FIELD owner ON content_model TYPE record<locker>;

-- Content entries (polymorphic storage)
DEFINE TABLE content SCHEMAFULL;
DEFINE FIELD model ON content TYPE record<content_model>;
DEFINE FIELD data ON content TYPE object FLEXIBLE;  -- Actual content data
DEFINE FIELD status ON content TYPE string DEFAULT 'draft';  -- draft/published/archived
DEFINE FIELD published_at ON content TYPE option<datetime>;
DEFINE FIELD owner ON content TYPE record<locker>;
DEFINE INDEX model_status_idx ON content FIELDS model, status;
```

#### Example Usage

```javascript
// 1. Define content model (Blog Post)
await sql(`
  CREATE content_model:blog_post CONTENT {
    name: 'blog_post',
    fields: [
      { name: 'title', type: 'string', required: true },
      { name: 'slug', type: 'string', required: true },
      { name: 'body', type: 'richtext' },
      { name: 'author', type: 'relation<locker>' },
      { name: 'featured_image', type: 'file' }
    ],
    owner: locker:$auth.id
  }
`);

// 2. Create content entry
await sql(`
  CREATE content CONTENT {
    model: content_model:blog_post,
    data: {
      title: 'Introducing Nexus-IO',
      slug: 'introducing-nexus-io',
      body: '<p>The future of...',
      author: locker:vylan,
      featured_image: file:hero_image123
    },
    status: 'draft',
    owner: locker:$auth.id
  }
`);

// 3. Publish content
await sql(`
  UPDATE content SET status = 'published', published_at = time::now()
  WHERE id = content:intro_post
`);

// 4. Query published content (GraphQL equivalent)
const posts = await sql(`
  SELECT 
    data.title,
    data.slug,
    data.body,
    ->featured_image.garage_key AS image_url,
    published_at
  FROM content
  WHERE model = content_model:blog_post
    AND status = 'published'
  ORDER BY published_at DESC
`);
```

#### Webiny Integration Strategy

**What we take from Webiny**:
- Content model builder UI (adapt to Nexus-UX)
- Rich text editor (TipTap integration)
- Asset pipeline (image optimization, CDN)

**What we replace**:
- AWS Lambda → Nexus-IO kernel (no serverless needed)
- DynamoDB → SurrealDB (richer query capabilities)
- S3 → Garage (self-hosted, zero fees)

---

### 2.2. Phase 19: Nexus AI (2027 Q1-Q2)

**Goal**: Visual LLM workflow builder for no-code AI orchestration

**Inspiration**: Flowise (drag-drop LangChain workflows)

**Repository**: https://github.com/FlowiseAI/Flowise  
**Stack**: TypeScript, React Flow, LangChain

#### Core Features

- **Visual Workflow Builder**: Drag-drop nodes (LLM, Tools, Memory, Chains)
- **InferMesh Integration**: Route inference to local GPU nodes (no OpenAI API fees)
- **LangChain Compatibility**: Support existing LangChain tools/agents
- **Vector Store**: SurrealDB for embeddings (cosine similarity search)
- **Workflow Deployment**: Save workflows as SurrealDB functions

#### Schema Design

```sql
-- AI workflows
DEFINE TABLE ai_workflow SCHEMAFULL;
DEFINE FIELD name ON ai_workflow TYPE string;
DEFINE FIELD nodes ON ai_workflow TYPE array<object>;  -- [{ type: 'LLM', model: 'llama-3' }, ...]
DEFINE FIELD edges ON ai_workflow TYPE array<object>;  -- [{ from: 'node1', to: 'node2' }, ...]
DEFINE FIELD owner ON ai_workflow TYPE record<locker>;

-- Workflow executions (audit log)
DEFINE TABLE ai_execution SCHEMAFULL;
DEFINE FIELD workflow ON ai_execution TYPE record<ai_workflow>;
DEFINE FIELD input ON ai_execution TYPE string;
DEFINE FIELD output ON ai_execution TYPE string;
DEFINE FIELD tokens_used ON ai_execution TYPE int;
DEFINE FIELD latency_ms ON ai_execution TYPE int;
DEFINE FIELD timestamp ON ai_execution TYPE datetime;
```

#### Example Workflow

```javascript
// Create workflow: "Customer Support Bot"
await sql(`
  CREATE ai_workflow:support_bot CONTENT {
    name: 'Customer Support Bot',
    nodes: [
      { id: 'input', type: 'Input', label: 'User Question' },
      { id: 'embeddings', type: 'VectorStore', model: 'all-MiniLM-L6-v2', collection: 'faq' },
      { id: 'llm', type: 'LLM', model: 'llama-3-8b', prompt: 'Answer the question based on context: {context}' },
      { id: 'output', type: 'Output' }
    ],
    edges: [
      { from: 'input', to: 'embeddings' },
      { from: 'embeddings', to: 'llm' },
      { from: 'llm', to: 'output' }
    ],
    owner: locker:$auth.id
  }
`);

// Execute workflow
const result = await sql(`
  RETURN fn::ai::execute(ai_workflow:support_bot, 'How do I reset my password?')
`);
```

#### InferMesh Integration

```rust
// Rust kernel: Route workflow LLM node to InferMesh
use infermesh::{InferenceRouter, GpuSignals};

pub async fn execute_llm_node(model: &str, prompt: &str) -> Result<String> {
    let router = InferenceRouter::new(&wireguard_mesh);
    
    // InferMesh selects optimal GPU node
    let node = router.route_inference(model, &GpuSignals::current()).await?;
    
    // Send prompt via WireGuard tunnel
    let response = node.infer(prompt).await?;
    
    // Log execution in SurrealDB
    db.query("CREATE ai_execution CONTENT { ... }").await?;
    
    Ok(response.text)
}
```

**Cost Comparison**:
```
Traditional (OpenAI API):
  - GPT-4: $0.03/1K tokens
  - 10M tokens/month = $3,000/month

Nexus AI (InferMesh + local Llama-3):
  - RTX 4090: $1,600 one-time
  - Electricity: ~$30/month
  - Break-even: 0.5 months (16 days)
```

---

## Part 3: Enterprise & Commerce (Phases 20-23)

### 3.1. Phase 20: Nexus Marketing (2027 Q2)

**Goal**: Campaign automation platform for email/SMS/web marketing

**Inspiration**: Mautic (open-source marketing automation)

**Repository**: https://github.com/mautic/mautic  
**Stack**: PHP/Symfony (we translate to SurrealDB functions + Nexus-UX)

#### Core Features

- **Contact/Lead Management**: Track website visitors, score leads
- **Visual Campaign Builder**: Drag-drop workflows (send email → wait 3 days → send SMS)
- **Email Template Editor**: WYSIWYG email designer
- **Form Builder**: Embed forms on websites (capture leads)
- **Analytics Dashboard**: Campaign performance tracking

#### Schema Design

```sql
-- Contacts (marketing database)
DEFINE TABLE contact SCHEMAFULL;
DEFINE FIELD email ON contact TYPE string;
DEFINE FIELD first_name ON contact TYPE string;
DEFINE FIELD last_name ON contact TYPE string;
DEFINE FIELD company ON contact TYPE option<string>;
DEFINE FIELD lead_score ON contact TYPE int DEFAULT 0;  -- 0-100 scoring
DEFINE FIELD tags ON contact TYPE array<string>;  -- ['customer', 'trial_user']
DEFINE FIELD owner ON contact TYPE record<locker>;
DEFINE INDEX email_idx ON contact FIELDS email;

-- Marketing campaigns
DEFINE TABLE campaign SCHEMAFULL;
DEFINE FIELD name ON campaign TYPE string;
DEFINE FIELD workflow ON campaign TYPE array<object>;  -- [{ type: 'send_email', delay: '3d' }, ...]
DEFINE FIELD status ON campaign TYPE string DEFAULT 'draft';  -- draft/active/paused/completed
DEFINE FIELD owner ON campaign TYPE record<locker>;

-- Campaign interactions (audit log)
DEFINE TABLE interaction SCHEMAFULL;
DEFINE FIELD contact ON interaction TYPE record<contact>;
DEFINE FIELD campaign ON interaction TYPE record<campaign>;
DEFINE FIELD step ON interaction TYPE string;  -- 'email_sent', 'email_opened', 'clicked_link'
DEFINE FIELD timestamp ON interaction TYPE datetime;
```

#### Campaign Workflow Example

```javascript
// Create drip campaign
await sql(`
  CREATE campaign:welcome_series CONTENT {
    name: 'Welcome Email Series',
    workflow: [
      { step: 1, type: 'send_email', template: 'email:welcome', delay: '0d' },
      { step: 2, type: 'wait', delay: '3d' },
      { step: 3, type: 'condition', if: 'email_opened', then: 4, else: 5 },
      { step: 4, type: 'send_email', template: 'email:feature_tour', delay: '0d' },
      { step: 5, type: 'send_email', template: 'email:reengagement', delay: '0d' }
    ],
    status: 'active',
    owner: locker:$auth.id
  }
`);

// Enroll contact in campaign
await sql(`
  RELATE contact:john_doe->enrolled_in->campaign:welcome_series
`);
```

#### Lunatic Integration (Fault-Tolerant Execution)

```rust
// Compile campaign workflow to WASM (Lunatic actor)
use lunatic::ap::process::spawn;

#[lunatic::main]
fn campaign_executor(campaign_id: String, contact_id: String) {
    spawn!(|campaign_id, contact_id| async move {
        let campaign = db.query("SELECT * FROM campaign WHERE id = $id")
            .bind("id", campaign_id)
            .await?;
        
        for step in campaign.workflow {
            match step.type {
                "send_email" => {
                    send_email(&contact_id, &step.template).await?;
                    log_interaction(&contact_id, &campaign_id, "email_sent").await?;
                }
                "wait" => {
                    tokio::time::sleep(parse_duration(&step.delay)).await;
                }
                "condition" => {
                    let opened = check_email_opened(&contact_id).await?;
                    if opened {
                        continue_at_step(step.then);
                    } else {
                        continue_at_step(step.else);
                    }
                }
            }
        }
    })(campaign_id, contact_id);
}
```

**Why Lunatic**: If the Nexus-IO process crashes mid-campaign, Lunatic restarts the actor on another node and resumes from the last checkpoint.

---

### 3.2. Phase 21: Nexus ERP (2027 Q3)

**Goal**: Enterprise resource planning (accounting, inventory, HR)

**Inspiration**: Odoo + ERPNext (two most popular open-source ERPs)

**Repositories**:
- Odoo: https://github.com/odoo/odoo (Python)
- ERPNext: https://github.com/frappe/erpnext (Python/Frappe framework)

#### Core Modules

**Accounting**:
- Chart of accounts (GL structure)
- Journal entries (double-entry bookkeeping)
- Invoicing (AR/AP)
- Financial reports (balance sheet, P&L, cash flow)

**Inventory**:
- Stock tracking (FIFO/LIFO)
- Warehouse management (multi-location)
- Purchase orders, goods receipt
- Stock valuation

**Sales/CRM**:
- Opportunity pipeline
- Quotations, sales orders
- Sales forecasting

**HR**:
- Payroll (salary structures, deductions)
- Attendance, leave management
- Employee records

#### Schema Design (Accounting Example)

```sql
-- Chart of accounts
DEFINE TABLE account SCHEMAFULL;
DEFINE FIELD code ON account TYPE string;  -- '1000' (Assets), '4000' (Revenue)
DEFINE FIELD name ON account TYPE string;  -- 'Cash', 'Sales Revenue'
DEFINE FIELD type ON account TYPE string;  -- 'asset', 'liability', 'equity', 'revenue', 'expense'
DEFINE FIELD parent ON account TYPE option<record<account>>;  -- Hierarchical structure
DEFINE FIELD company ON account TYPE record<company>;  -- Multi-company support

-- Journal entries (double-entry)
DEFINE TABLE journal_entry SCHEMAFULL;
DEFINE FIELD date ON journal_entry TYPE date;
DEFINE FIELD description ON journal_entry TYPE string;
DEFINE FIELD lines ON journal_entry TYPE array<object>;  -- [{account: '1000', debit: 100}, {account: '4000', credit: 100}]
DEFINE FIELD company ON journal_entry TYPE record<company>;
DEFINE FIELD created_by ON journal_entry TYPE record<locker>;

-- Invoices
DEFINE TABLE invoice SCHEMAFULL;
DEFINE FIELD customer ON invoice TYPE record<contact>;
DEFINE FIELD date ON invoice TYPE date;
DEFINE FIELD due_date ON invoice TYPE date;
DEFINE FIELD line_items ON invoice TYPE array<object>;  -- [{item: 'Widget', qty: 5, price: 10}, ...]
DEFINE FIELD total ON invoice TYPE decimal;
DEFINE FIELD status ON invoice TYPE string DEFAULT 'draft';  -- draft/sent/paid
DEFINE FIELD company ON invoice TYPE record<company>;
```

#### Ballista Integration (Multi-Company Reporting)

```rust
// Distributed query: Consolidated financial report across all companies
use ballista::prelude::*;

async fn generate_consolidated_pl() -> Result<DataFrame> {
    let ctx = BallistaContext::standalone_from_config().await?;
    
    // Query SurrealDB via Ballista (distributed across mesh)
    let df = ctx.sql(r#"
        SELECT 
            account.name,
            SUM(CASE WHEN line.debit IS NOT NULL THEN line.debit ELSE -line.credit END) AS balance
        FROM journal_entry
        CROSS JOIN UNNEST(lines) AS line
        JOIN account ON account.code = line.account
        WHERE account.type IN ('revenue', 'expense')
          AND date BETWEEN '2026-01-01' AND '2026-12-31'
        GROUP BY account.name
        ORDER BY account.type, balance DESC
    "#).await?;
    
    Ok(df)
}
```

**Why Ballista**: Financial reports for 100+ companies with millions of journal entries require distributed compute. Ballista's zero-copy Arrow format makes this 10x faster than traditional SQL.

---

### 3.3. Phase 22: Nexus Voice (2027 Q3-Q4)

**Goal**: Unified communications (VoIP, video, messaging) with zero NAT traversal

**Inspiration**: RustPBX (SIP server) + Jami (P2P communications)

**Repositories**:
- RustPBX: https://github.com/mautic/rustpbx (Rust SIP server)
- Jami: https://git.jami.net/savoirfairelinux/jami-project (P2P VoIP)

#### Core Features

**RustPBX SIP Server**:
- SIP registration (clients register with Nexus Voice)
- Call routing (inbound/outbound calls)
- Voicemail (store recordings in Garage)
- IVR (interactive voice response menus)
- Conference bridges (multi-party calls)

**Jami P2P Integration**:
- Direct peer-to-peer calls (no central server)
- Video calls (WebRTC)
- Text messaging (XMPP-like protocol)
- File transfer (via IPFS or Garage)

**InferMesh Transcription**:
- Voicemail-to-text (Whisper model)
- Call sentiment analysis
- Real-time captioning

#### Architecture Diagram

```
┌─────────────────────────────────────────────────────────┐
│  User's Phone (SIP Client)                              │
│  Calls: +1-555-0100                                     │
└──────────────┬──────────────────────────────────────────┘
               │ SIP INVITE (inside WireGuard tunnel)
┌──────────────▼──────────────────────────────────────────┐
│  Nexus-IO Node (RustPBX Embedded)                       │
│  - SIP Registrar: Handles authentication                │
│  - Call Router: Routes to destination                   │
│  - Voicemail: Records to Garage if no answer            │
└──────────────┬──────────────────────────────────────────┘
               │ If voicemail left
┌──────────────▼──────────────────────────────────────────┐
│  InferMesh GPU Node (Whisper Transcription)             │
│  - Audio file retrieved from Garage                     │
│  - Transcribed to text                                  │
│  - Stored in SurrealDB (searchable)                     │
└─────────────────────────────────────────────────────────┘
```

#### Schema Design

```sql
-- SIP accounts
DEFINE TABLE sip_account SCHEMAFULL;
DEFINE FIELD username ON sip_account TYPE string;  -- '101', 'sales'
DEFINE FIELD password_hash ON sip_account TYPE string;
DEFINE FIELD display_name ON sip_account TYPE string;  -- 'John Doe'
DEFINE FIELD owner ON sip_account TYPE record<locker>;
DEFINE INDEX username_unique ON sip_account FIELDS username UNIQUE;

-- Call logs
DEFINE TABLE call SCHEMAFULL;
DEFINE FIELD from ON call TYPE string;  -- Caller ID
DEFINE FIELD to ON call TYPE string;  -- Callee
DEFINE FIELD start_time ON call TYPE datetime;
DEFINE FIELD end_time ON call TYPE option<datetime>;  -- NULL if ongoing
DEFINE FIELD duration_seconds ON call TYPE int;
DEFINE FIELD recording_url ON call TYPE option<string>;  -- Garage S3 URL
DEFINE FIELD owner ON call TYPE record<locker>;

-- Voicemails
DEFINE TABLE voicemail SCHEMAFULL;
DEFINE FIELD call ON voicemail TYPE record<call>;
DEFINE FIELD audio_file ON voicemail TYPE record<file>;  -- Stored in Garage
DEFINE FIELD transcript ON voicemail TYPE option<string>;  -- InferMesh Whisper output
DEFINE FIELD sentiment ON voicemail TYPE option<string>;  -- 'positive', 'neutral', 'negative'
DEFINE FIELD owner ON voicemail TYPE record<locker>;
```

#### RustPBX Integration

```rust
// Rust kernel: Embedded SIP server
use rustpbx::Server;

pub async fn start_sip_server() -> Result<()> {
    let server = Server::bind("10.200.0.1:5060").await?;  // WireGuard interface only
    
    server.on_register(|username, password| async move {
        // Validate against SurrealDB
        let account = db.query("SELECT * FROM sip_account WHERE username = $user")
            .bind("user", username)
            .await?;
        
        verify_password(account.password_hash, password)?;
        Ok(Session { account_id: account.id })
    });
    
    server.on_invite(|session, from, to| async move {
        // Route call
        let callee = db.query("SELECT * FROM sip_account WHERE username = $to")
            .bind("to", to)
            .await?;
        
        if callee.is_registered() {
            route_call(from, callee.ip_address).await
        } else {
            // Route to voicemail
            record_voicemail(from, to).await
        }
    });
    
    server.run().await
}

async fn record_voicemail(from: &str, to: &str) -> Result<()> {
    // Record audio to Garage
    let audio_file = record_to_garage(from, to).await?;
    
    // Create voicemail entry
    db.query("CREATE voicemail CONTENT { audio_file: $file, owner: $to }")
        .bind("file", audio_file.id)
        .bind("to", to)
        .await?;
    
    // Transcribe via InferMesh
    let transcript = infermesh_transcribe(&audio_file).await?;
    
    // Update voicemail with transcript
    db.query("UPDATE voicemail SET transcript = $text WHERE audio_file = $file")
        .bind("text", transcript)
        .bind("file", audio_file.id)
        .await?;
    
    Ok(())
}
```

**Why This Matters**:
- **Zero NAT Traversal**: All SIP/RTP traffic inside WireGuard tunnel (no STUN/TURN servers)
- **Local Transcription**: Replace Deepgram ($0.0125/min) with InferMesh Whisper (free after GPU purchase)
- **Distributed Storage**: Voicemails replicated across Garage mesh (high availability)

---

### 3.4. Phase 23: Nexus Commerce (2027 Q4)

**Goal**: Multi-tenant e-commerce platform with Nexus Wallet integration

**Core Features**:
- Product catalog (variants, SKUs, pricing)
- Shopping cart and checkout
- Payment gateway (`fn::pay::` + Nexus Wallet for ZA payments)
- Order management (fulfillment, tracking)
- Multi-store support (one Nexus instance, multiple stores)

#### Schema Design

```sql
-- Products
DEFINE TABLE product SCHEMAFULL;
DEFINE FIELD name ON product TYPE string;
DEFINE FIELD description ON product TYPE string;
DEFINE FIELD price_usd ON product TYPE decimal;
DEFINE FIELD price_za ON product TYPE decimal;  -- Accept ZA as payment
DEFINE FIELD variants ON product TYPE array<object>;  -- [{size: 'L', color: 'blue', sku: 'SHIRT-L-BLU'}]
DEFINE FIELD store ON product TYPE record<store>;
DEFINE FIELD images ON product TYPE array<record<file>>;

-- Shopping carts
DEFINE TABLE cart SCHEMAFULL;
DEFINE FIELD items ON cart TYPE array<object>;  -- [{product: product:shirt, qty: 2, variant: {...}}]
DEFINE FIELD total ON cart TYPE decimal;
DEFINE FIELD owner ON cart TYPE record<locker>;

-- Orders
DEFINE TABLE order SCHEMAFULL;
DEFINE FIELD cart ON order TYPE record<cart>;
DEFINE FIELD status ON order TYPE string DEFAULT 'pending';  -- pending/paid/shipped/delivered
DEFINE FIELD payment_method ON order TYPE string;  -- 'credit_card', 'za'
DEFINE FIELD shipping_address ON order TYPE object;
DEFINE FIELD tracking_number ON order TYPE option<string>;
DEFINE FIELD owner ON order TYPE record<locker>;
```

#### Checkout Flow

```javascript
// User checks out
async function checkout(cartId) {
  // 1. Create order
  const order = await sql(`
    CREATE order CONTENT {
      cart: cart:${cartId},
      status: 'pending',
      owner: locker:$auth.id
    }
  `);
  
  // 2. Process payment
  if (paymentMethod === 'credit_card') {
    // Traditional payment via fn::pay::
    await sql(`
      RETURN fn::pay::create_checkout({
        amount: ${order.cart.total},
        currency: 'usd',
        success_url: '/order/${order.id}/success'
      })
    `);
  } else if (paymentMethod === 'za') {
    // Pay with Zenith Asset tokens
    await sql(`
      CREATE za_transaction CONTENT {
        from: locker:$auth.id,
        to: ${order.cart.store.owner},
        amount: ${order.cart.total_za},
        description: 'Order #${order.id}'
      }
    `);
    
    // Mark order as paid
    await sql(`UPDATE order SET status = 'paid' WHERE id = order:${order.id}`);
  }
}
```

---

## Part 4: Implementation Roadmap

### Timeline Overview

```
2026 Q1-Q2: Foundation (Current)
  ✅ Core runtime (SurrealDB + Nushell + QuickJS)
  ⏳ Phases 13-15 (Garage + WireGuard + Zero-copy)

2026 Q3: Phase 16 - Nexus Locker
  - Identity gateway at nexus.locker
  - WireGuard VPN provisioning
  - Service enablement dashboard
  - Duration: 6-8 weeks

2026 Q4: Phase 17 - Nexus Suite (Part 1)
  - Nexus Mail (email core)
  - Nexus Calendar (events)
  - Nexus Drive (file storage)
  - Duration: 10-12 weeks

2027 Q1: Phase 17 (Part 2) + Phase 18
  - Nexus VPN, Pass, Wallet (complete the suite)
  - Nexus CMS (Webiny-inspired headless CMS)
  - Duration: 8-10 weeks

2027 Q2: Phase 19 + Phase 20
  - Nexus AI (Flowise-inspired LLM workflows)
  - Nexus Marketing (Mautic-inspired automation)
  - Duration: 10-12 weeks

2027 Q3: Phase 21 + Phase 22 (Part 1)
  - Nexus ERP (Odoo/ERPNext accounting + inventory modules)
  - RustPBX SIP server integration
  - Duration: 12-14 weeks

2027 Q4: Phase 22 (Part 2) + Phase 23
  - Jami P2P + InferMesh transcription
  - Nexus Commerce (e-commerce platform)
  - Duration: 8-10 weeks

Total: 18 months from foundation to full suite
```

---

### Development Strategy

**AI-Assisted Conversion**:
1. **Clone reference repo** (e.g., ProtonMail WebClients)
2. **Analyze architecture** (component structure, data models, API endpoints)
3. **AI prompts**: "Convert this React component to Nexus-UX directives"
4. **Schema mapping**: TypeScript interfaces → SurrealQL table definitions
5. **Integration testing**: Verify feature parity with reference implementation

**Quality Assurance**:
- **Unit tests**: Every SurrealDB function has test coverage
- **E2E tests**: Browser automation (Playwright) for critical user flows
- **Performance benchmarks**: Latency targets (<10ms for live queries)
- **Security audits**: Third-party pen testing before public launch

---

## Part 6: Nexus Automation Platform (Flowise + n8n Integration)

### 6.1. The Automation Vision: Total Workflow Unification

**Goal**: Replace Zapier, MuleSoft, and Informatica with a **visual automation platform** that combines:
- **Flowise**: AI workflow orchestration (LangChain nodes)
- **n8n**: 400+ pre-built integrations (Stripe, Twilio, SendGrid, Slack, AWS, etc.)
- **SurrealDB Triggers**: Event-driven automation within the database
- **Nushell Scripts**: Custom logic nodes

**Market Positioning**:

**For SMBs** ("Total Automation Simplicity"):
- Automate your entire business with drag-drop workflows
- No code required, no DevOps team needed  
- Replace Zapier at 1/10th the cost ($30-600/month → $0-50/month)

**For Enterprises** ("End of Legacy DevOps, Unsecure Infrastructure, Costly Licensing"):
- Your DevOps team spends 60% of their time on integrations → Nexus automates this
- MuleSoft charges $30K-200K per connector → Nexus: $0 connector fees
- Traditional platforms run in someone else's cloud → Nexus runs on YOUR infrastructure with kernel-level security

---

### 6.2. Architecture: Embedded Workflow Engine

**Stack Integration**:
```
Nexus-IO Kernel
  ├─ SurrealDB (workflow state + execution history)
  ├─ Flowise Engine (AI orchestration)
  ├─ n8n Engine (400+ connectors)
  ├─ Nushell Runtime (custom logic)
  └─ Nexus-UX (visual workflow builder)
```

**Workflow Schema**:
```sql
-- Workflow definitions
DEFINE TABLE workflow SCHEMAFULL;
DEFINE FIELD name ON workflow TYPE string;
DEFINE FIELD owner ON workflow TYPE record<locker>;
DEFINE FIELD trigger ON workflow TYPE object;  -- webhook, schedule, database event
DEFINE FIELD nodes ON workflow TYPE array<object>;  -- JSON workflow DAG
DEFINE FIELD active ON workflow TYPE bool DEFAULT true;
DEFINE INDEX workflow_owner ON workflow FIELDS owner;

-- Workflow execution history
DEFINE TABLE workflow_execution SCHEMAFULL;
DEFINE FIELD workflow ON workflow_execution TYPE record<workflow>;
DEFINE FIELD status ON workflow_execution TYPE string;  -- running, success, failed
DEFINE FIELD started_at ON workflow_execution TYPE datetime;
DEFINE FIELD finished_at ON workflow_execution TYPE option<datetime>;
DEFINE FIELD data ON workflow_execution TYPE object;  -- input/output data
DEFINE FIELD error ON workflow_execution TYPE option<string>;
```

**Example Workflow** (Customer Onboarding):
```json
{
  "name": "Customer Onboarding",
  "trigger": {
    "type": "webhook",
    "path": "/webhooks/stripe/payment"
  },
  "nodes": [
    {
      "id": "1",
      "type": "stripe.payment",
      "config": { "event": "checkout.session.completed" }
    },
    {
      "id": "2",
      "type": "surrealdb.create",
      "config": {
        "table": "user",
        "data": {
          "email": "{{$node.1.customer.email}}",
          "plan": "{{$node.1.metadata.plan}}"
        }
      }
    },
    {
      "id": "3",
      "type": "sendgrid.email",
      "config": {
        "to": "{{$node.2.email}}",
        "template": "welcome_email",
        "dynamic_data": { "username": "{{$node.2.email}}" }
      }
    },
    {
      "id": "4",
      "type": "locker.provision",
      "config": {
        "email": "{{$node.2.email}}",
        "services": ["mail", "drive", "ai"]
      }
    }
  ]
}
```

**Execution Flow**:
1. Stripe webhook hits `/webhooks/stripe/payment`
2. Node 1: Parse Stripe event
3. Node 2: Create SurrealDB user record
4. Node 3: Send welcome email via SendGrid
5. Node 4: Provision Nexus Locker account
6. Total execution time: <500ms (all in-memory, no network hops between nodes)

---

### 6.3. Pre-Built Connectors (n8n Integration)

**400+ Integrations** (categorized):

**Payment**: Stripe, PayPal, Square, Braintree, Adyen  
**Communication**: SendGrid, Twilio, Slack, Discord, Telegram, WhatsApp  
**CRM**: Salesforce, HubSpot, Pipedrive, Zoho CRM  
**Storage**: AWS S3, Google Drive, Dropbox, OneDrive  
**Database**: PostgreSQL, MySQL, MongoDB, Redis, Snowflake  
**AI/ML**: OpenAI, Anthropic, Cohere, Hugging Face, InferMesh  
**Analytics**: Google Analytics, Mixpanel, Amplitude, Segment  
**E-commerce**: Shopify, WooCommerce, Magento, BigCommerce  
**Productivity**: Google Sheets, Airtable, Notion, Asana, Trello  
**DevOps**: GitHub, GitLab, Jira, Jenkins, CircleCI  

**Custom Nushell Nodes**:
```nu
# Example: Custom pricing calculator node
def "node::calculate-pricing" [tier: string, seats: int] {
  let base_prices = {
    free: 0,
    utility: 50,
    fluid: 150
  }
  
  let base = $base_prices | get $tier
  let volume_discount = if $seats > 100 { 0.85 } else if $seats > 50 { 0.90 } else { 1.0 }
  
  ($base * $seats *$volume_discount) | into int
}

# Use in workflow:
UPDATE subscription SET 
  monthly_price = fn::node::calculate-pricing(tier, seat_count)
WHERE id = $subscription_id;
```

---

### 6.4. Visual Workflow Builder (Nexus-UX)

**UI Components**:
```html
<!-- Workflow canvas (drag-drop nodes) -->
<div id="workflow-canvas" data-signal="workflow" data-value="sql('LIVE SELECT * FROM workflow:$workflow_id')">
  <!-- Node palette (sidebar) -->
  <div class="node-palette">
    <h3>Available Nodes</h3>
    <div data-for="category in ['Payment', 'Email', 'Database', 'AI']">
      <h4>{category}</h4>
      <div data-for="node in $nodes | where category == category" draggable="true">
        <img src="{node.icon}">
        <span>{node.name}</span>
      </div>
    </div>
  </div>
  
  <!-- Canvas (drop zone) -->
  <div class="canvas" data-on:drop="addNode($event)">
    <div data-for="node in $workflow.nodes" class="workflow-node" style="left: {node.x}px; top: {node.y}px">
      <h4>{node.type}</h4>
      <div class="node-config">
        <!-- Dynamic form based on node type -->
        <div data-for="field in node.fields">
          <label>{field.label}</label>
          <input type="{field.type}" data-var:value="node.config[field.name]">
        </div>
      </div>
    </div>
  </div>
  
  <!-- Test/Deploy buttons -->
  <div class="actions">
    <button data-on:click="testWorkflow($workflow.id)">Test Run</button>
    <button data-on:click="deployWorkflow($workflow.id)">Deploy</button>
  </div>
</div>
```

**Real-Time Execution Monitoring**:
```html
<!-- Live execution feed (updates as workflows run) -->
<div data-signal="executions" data-value="sql('LIVE SELECT * FROM workflow_execution WHERE workflow = $workflow_id ORDER BY started_at DESC LIMIT 50')">
  <table>
    <thead>
      <tr><th>Status</th><th>Started</th><th>Duration</th><th>Error</th></tr>
    </thead>
    <tbody>
      <tr data-for="exec in $executions" class="{exec.status}">
        <td>{exec.status}</td>
        <td>{exec.started_at | date}</td>
        <td>{(exec.finished_at - exec.started_at) | duration}</td>
        <td>{exec.error ?? 'N/A'}</td>
      </tr>
    </tbody>
  </table>
</div>
```

---

### 6.5. Enterprise Automation Examples

**Example 1: Invoice Automation**:
```
Trigger: End of month (cron: 0 0 1 * *)
  → Query ERP for billable hours
  → Generate PDF invoice (fn::pdf::render)
  → Email to customer (SendGrid)
  → Record in accounting (SurrealDB)
  → If payment overdue > 30 days → Slack notification to CFO
```

**Example 2: Manufacturing Workflow**:
```
Trigger: IoT sensor detects low inventory
  → Create purchase order (SurrealDB)
  → Email supplier (SMTP)
  → Update forecast (Ballista aggregation)
  → If critical shortage → SMS alert to manager (Twilio)
```

**Example 3: Marketing Attribution**:
```
Trigger: Ad click (Facebook Pixel webhook)
  → Track in SurrealDB (utm_source, utm_campaign)
  → Lead scoring (InferMesh LLM analyzes profile)
  → If score > 80 → Assign to sales rep + trigger email sequence
  → If score < 40 → Add to nurture campaign
```

---

## Part 7: Sovereign App Store & Tauri Universal Platform

### 7.1. The Vision: Write Once, Run Everywhere

**The Problem with Current Cross-Platform**:
- **Electron**: 120MB apps, 500ms-2s startup
- **React Native**: Platform-specific bugs, limited to mobile
- **Flutter**: Better than above, but still 45MB apps
- **None of these** support TV/watch/VR/AR

**Nexus Solution**: **Tauri + Nexus-UX** = True universal platform

---

### 7.2. Tauri Integration Architecture

**What is Tauri?**  
Rust-based framework that bundles web UIs (HTML/CSS/JS) with native backends → **Tiny, fast, secure binaries** for every platform.

**Build Command**:
```bash
# Developer runs ONE command
nexus build --app my-todo-app --platforms all

# Output:
✅ Server binary (Linux x64): my-todo-app (5 MB)
✅ Desktop apps:
   - Windows: my-todo-app.exe (3.2 MB)
   - macOS: MyTodoApp.app (3.5 MB)
   - Linux: my-todo-app.deb (3 MB)
✅ Mobile apps:
   - iOS: MyTodoApp.ipa (5 MB)
   - Android: my-todo-app.apk (4.8 MB)
✅ Web: PWA (500 KB bundle)
✅ TV apps:
   - Apple TV: MyTodoApp.tvos (6 MB)
   - Android TV: my-todo-app-tv.apk (5 MB)
✅ Watch apps:
   - Apple Watch: MyTodoApp.watchos (2 MB)
   - WearOS: my-todo-app-wear.apk (3 MB)
✅ VR/AR:
   - Meta Quest: my-todo-app-quest.apk (WebXR) (6 MB)
   - Apple Vision Pro: MyTodoApp.visionos (WebXR) (7 MB)
```

**Total build time**: 2-5 minutes (parallelized across all platforms)

---

### 7.3. App Store Structure

**Sovereign App Store Schema**:
```sql
DEFINE TABLE app SCHEMAFULL;
DEFINE FIELD name ON app TYPE string;
DEFINE FIELD developer ON app TYPE record<locker>;
DEFINE FIELD description ON app TYPE string;
DEFINE FIELD category ON app TYPE string;  -- 'productivity', 'game', 'finance', etc.
DEFINE FIELD platforms ON app TYPE array<string>;  -- ['windows', 'ios', 'web', 'vr']
DEFINE FIELD price ON app TYPE decimal;  -- In ZA tokens
DEFINE FIELD revenue_share ON app TYPE decimal DEFAULT 0.70;  -- 70% to dev, 30% to Nexus
DEFINE FIELD binaries ON app TYPE object;  -- URLs to platform binaries (stored in Garage)
DEFINE INDEX app_category ON app FIELDS category;

DEFINE TABLE app_purchase SCHEMAFULL;
DEFINE FIELD app ON app_purchase TYPE record<app>;
DEFINE FIELD buyer ON app_purchase TYPE record<locker>;
DEFINE FIELD price_paid ON app_purchase TYPE decimal;  -- ZA amount
DEFINE FIELD purchased_at ON app_purchase TYPE datetime;
```

**Revenue Distribution** (kernel-enforced):
```rust
// Rust kernel: Process app purchase
pub async fn purchase_app(app_id: &str, buyer_id: &str) -> Result<()> {
    let app = db.query("SELECT * FROM app WHERE id = $id")
        .bind("id", app_id)
        .await?;
    
    let buyer_balance = get_za_balance(buyer_id).await?;
    
    if buyer_balance < app.price {
        return Err(Error::InsufficientFunds);
    }
    
    // Deduct from buyer
    db.query("UPDATE locker SET za_balance -= $price WHERE id = $buyer_id")
        .bind("price", app.price)
        .bind("buyer_id", buyer_id)
        .await?;
    
    // 70% to developer
    let dev_share = app.price * app.revenue_share;
    db.query("UPDATE locker SET za_balance += $amount WHERE id = $dev_id")
        .bind("amount", dev_share)
        .bind("dev_id", app.developer.id)
        .await?;
    
    // 30% to Aerea Co. (platform fee)
    let platform_share = app.price * (1.0 - app.revenue_share);
    db.query("UPDATE account:aerea_co SET revenue += $amount")
        .bind("amount", platform_share)
        .await?;
    
    // Record purchase
    db.query("CREATE app_purchase CONTENT {
        app: $app_id,
        buyer: $buyer_id,
        price_paid: $price,
        purchased_at: time::now()
    }")
    .bind("app_id", app_id)
    .bind("buyer_id", buyer_id)
    .bind("price", app.price)
    .await?;
    
    Ok(())
}
```

---

### 7.4. Gaming & Metaverse Applications

**App Categories**:
1. **Productivity**: Todo apps, note-taking, file managers
2. **Finance**: ZA wallets, accounting tools, invoice generators
3. **Games**: Indie games, MMORPGs, VR experiences
4. **Metaverse**: Virtual worlds, social spaces, AR overlays
5. **Enterprise**: Custom ERP modules, industry-specific tools
6. **Education**: Training simulators, VR classrooms, AR anatomy
7. **Healthcare**: Medical AR overlays, patient monitoring, telemedicine
8. **Military/Defense**: Tactical HUDs, simulation training, secure comms

**Gaming-Specific Features**:
- **Zero server costs**: Game logic distributed via Lunatic actors across mesh
- **Anti-cheat**: IAM kernel prevents memory manipulation
- **Cross-platform saves**: SurrealDB replicates game state across all devices
- **NFT integration**: In-game items stored in Garage (free, instant transfers vs Ethereum gas fees)
- **ZA token economy**: Players earn ZA by contributing GPU time, spend on in-game items
- **Distributed mesh rendering**: Heavy GPU/CPU processing offloaded to idle local nodes

---

#### Distributed Mesh Rendering: Hardware-Independent Performance

**The Problem with Traditional Gaming**:
- Game performance limited by device hardware (GPU/CPU/memory)
- Low-end devices = low FPS, poor graphics quality
- High-end gaming requires expensive hardware ($1,500+ GPUs)

**The Nexus Solution**: **Mesh-Powered Compute Offloading**

**How it works**:
1. **Offload heavy processing**: Physics calculations, AI pathfinding, complex rendering → distributed to idle mesh nodes in local cluster
2. **Stream pixels**: Rendered frames compressed via adaptive codec (H.265/AV1) → streamed to your device
3. **Your device**: Decodes video stream + handles local input (controller, VR headset, keyboard/mouse)
4. **Result**: Butter-smooth FPS regardless of your hardware specs

**Architecture**:
```
Your Device (low-end laptop, phone, tablet):
  ├─ Input handling (keyboard/mouse/controller/VR headset)
  ├─ Video decoder (H.265/AV1 hardware decode)
  └─ Network (WireGuard mesh, <10ms latency to local nodes)

Local Idle Mesh Nodes (neighbors' devices with spare GPU/CPU):
  ├─ Game logic execution (Lunatic actors)
  ├─ Physics simulation (CubeCL GPU compute)
  ├─ AI pathfinding (InferMesh)
  ├─ Rendering (Vulkan/OpenGL on their GPUs)
  └─ Frame encoding (adaptive codec based on network conditions)
```

**FPS Guarantees** (once critical mesh density reached):
- **60 FPS minimum**: Standard guarantee for all games
- **120 FPS recommended**: For competitive/esports titles
- **90 FPS VR**: Required for VR to prevent motion sickness
- **Adaptive quality**: Codec automatically adjusts resolution/bitrate based on network conditions

**Example** (AAA game on low-end device):
```
Without Nexus:
  Device: 2019 laptop with integrated Intel GPU
  Game: Cyberpunk 2077 (max settings)
  Result: 15 FPS (unplayable)

With Nexus Mesh Rendering:
  Device: Same 2019 laptop
  Mesh nodes: 3 neighbors with idle RTX 4080 GPUs (evenings/weekends)
  Process:
    1. Game logic runs on mesh (physics, AI, rendering)
    2. Frames rendered at 4K 120 FPS on neighbors' GPUs
    3. H.265 compressed stream (adaptive 1080p-4K based on network)
    4. Your laptop decodes stream (<5ms decode latency)
    5. Input sent back to mesh (<3ms round-trip on local WireGuard)
  Result: 120 FPS locked, max graphics quality, <10ms total latency
```

**Why this works** (local mesh advantage):
- **Low latency**: 3-10ms round-trip to local mesh nodes (vs 30-100ms to cloud data centers)
- **High bandwidth**: Local mesh nodes on same subnet (1-10 Gbps vs 100 Mbps internet)
- **Free compute**: Neighbors contribute idle GPU time during off-hours → earn ZA tokens
- **Mesh density**: More neighbors = more compute → better FPS guarantees

**Critical Mass Metric**:
```
Low density (rural): 1-2 mesh nodes → 30 FPS average
Medium density (suburban): 5-10 mesh nodes → 60 FPS guaranteed
High density (urban): 20+ mesh nodes → 120 FPS guaranteed + 4K streaming
```

**The Competitive Advantage**:
> "**Switching to Nexus = instant performance boost**, even with the same hardware. Your free reliable internet connection unlocks mesh compute → AAA games run smoothly on any device."

**Market Impact**:
- **Cloud gaming disruption**: Replace GeForce NOW, Xbox Cloud Gaming, Stadia (failed) with decentralized alternative
- **Hardware sales**: Low-end devices become viable for gaming (no need for $1,500 GPU)
- **Indie game developers**: Build once, runs smoothly everywhere (no optimization hell)

**Aerea's Mission**:
> "Building the cloud the way it should have been built—to **connect people**, not **bleed us dry**. Open innovation pushing limits of human creativity and ingenuity."

---

**Example: VR Training Simulator** (Welding):
```html
<!-- VR welding app (works on Meta Quest, Apple Vision Pro) -->
<div id="vr-welding">
  <a-scene>
    <a-entity camera look-controls wasd-controls></a-entity>
    
    <!-- Welding torch (hand tracking) -->
    <a-entity 
      hand-controls="hand: right" 
      data-on:triggerdown="startWelding()"
      data-on:triggerup="stopWelding()">
    </a-entity>
    
    <!-- Work piece (metal to be welded) -->
    <a-box position="0 1 -2" material="color: silver"></a-box>
    
    <!-- AI scoring (InferMesh analyzes technique in real-time) -->
    <div data-signal="score" data-value="sql('LIVE SELECT * FROM welding_score WHERE session = $session_id')">
      <p>Technique Score: {$score.overall}/100</p>
      <p>Arc Length: {$score.arc_length} (Target: 3-5mm)</p>
      <p>Travel Speed: {$score.travel_speed} (Target: 10-15 mm/s)</p>
    </div>
  </a-scene>
</div>
```

**AI Grading** (runs on local InferMesh):
```nu
# Nushell function: Analyze welding technique
def "analyze-welding-technique" [session_id: string] {
  # Get sensor data (hand position, torch angle, arc current)
  let data = sql $"SELECT * FROM welding_telemetry WHERE session = ($session_id)"
  
  # InferMesh inference (custom welding assessment model)
  let analysis = infermesh invoke --model "welding-scorer" --input $data | from json
  
  # Store score
  sql $"CREATE welding_score CONTENT {
    session: ($session_id),
    overall: ($analysis.score),
    arc_length: ($analysis.arc_length_avg),
    travel_speed: ($analysis.travel_speed_avg),
    feedback: ($analysis.recommendations)
  }"
}
```

---

### 7.5. Market Impact & Developer Economics

**For Developers**:
- **70% revenue share** (vs Apple/Steam 70/30 split)
- **Zero platform fees** to publish (vs Apple $99/year, Google $25 one-time)
- **Cross-platform by default** (1 codebase → 8+ platforms)
- **Direct SurrealDB integration** (no backend servers required)
- **Built-in payments** (ZA token, no Stripe integration needed)

**For Users**:
- **Device-agnostic purchases** (buy once, use on all devices)
- **Privacy-first** (apps run locally, no telemetry unless explicitly enabled)
- **True ownership** (apps stored in your Garage, can sideload)
- **Mesh-powered** (multiplayer/collaboration uses WireGuard mesh, no central servers)

**Revenue Projections** (App Store):
```
2027 Q1: 100 apps × 1,000 users × $5 avg = $500K (platform earns 30% = $150K)
2027 Q4: 500 apps × 10,000 users × $10 avg = $50M (platform earns $15M)
2028 Q2: 2,000 apps × 50,000 users × $15 avg = $1.5B GMV (platform earns $450M)
```

**Gaming/Metaverse Potential**:
- Indie game developers flock to Nexus (no Unity/Unreal licensing fees)
- First decentralized MMORPG launches on Nexus (2027 Q4)
- VR training simulators become standard for manufacturing/medical/military (2028)
- Total gaming/metaverse TAM: $60B+ by 2028

---

## Conclusion: Why This Strategy Works

**Standing on the shoulders of giants**:
- ProtonMail, Webiny, Flowise, Mautic represent **100+ engineer-years** of work
- We inherit their UX research, edge case handling, and production battle scars
- Our moat isn't the apps—it's the **kernel-level integration** (SurrealDB + Garage + WireGuard)

**The Nexus advantage**:
- **10x faster**: Shared memory (no API layer)
- **10x cheaper**: Self-hosted (no cloud markups)
- **10x simpler**: One binary, one process, one deployment

**What comes next**:
1. **Complete Phases 13-15** (distributed storage foundation)
2. **Launch Nexus Locker** (identity gateway, 2026 Q3)
3. **Private beta** (100 users, 2026 Q4)
4. **Public launch** (10,000 users, 2027 Q1)
5. **Enterprise adoption** (100 businesses, 2027 Q4)

The future of SaaS isn't cloud-based. It's **sovereign**.

---

**Document Version**: v2026.02.04  
**Maintained by**: Aerea Co.  
**See Also**: [nexus-io-spec.20260204.md](file:///home/aerea/development/nexus-io-spec.20260204.md), [nexus-forcast.20260204.md](file:///home/aerea/development/nexus-forcast.20260204.md)  
**Contact**: vylan@aerea.co
