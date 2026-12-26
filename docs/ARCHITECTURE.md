# Architecture and repository

## Phase 3 implementation

transport.ts selects Tauri IPC or an authenticated same-origin request to the embedded Axum server in browser.rs. Both processes open the same SQLite workspace. Visible windows check the revision on focus and every four seconds. SalesWorkspace defers replacement during edits. Insights.tsx and reporting.ts derive reports from ledger snapshots. export.ts writes CSV and XLSX locally.

recovery.rs manages the local backup plan and timer. A separate SQLite write lock coordinates background copies across processes. Restore rechecks an inspected snapshot in a read transaction and copies bound row values into the existing database under an immediate transaction. Trigger definitions come from compiled migrations. A failed operation rolls back data and schema together. Keeping the database file in place preserves open handles in both processes.

The React frontend in apps/desktop/src uses App for routing, Business for setup, SalesWorkspace for query state and writes, Directory for searchable lists, Draft for line editing and Document for delivery and payment collection. An estimate command calls the same native calculator used for the final save. Stored minor-unit numbers stay below the safe integer limit. JavaScript uses BigInt to aggregate amounts and format fractional digits.

The native application in apps/desktop/src-tauri/src has one command boundary in lib.rs. store.rs owns connections, migrations and profile updates. money.rs implements calculations without database access. sales.rs performs business checks and SQLite transactions. pdf.rs calls WebView2 on its UI thread and waits for completion on a worker. Embedded assets support standalone use. The shell has no cloud or licensing dependency.

The current implementation reads the full ledger after mutations. Move search, pagination and summary projections into indexed SQL before testing large business datasets. The diagram includes later cloud plans.

A modular monolith per runtime. Organize features by business capability. Inject clock, ID generator, transaction store and document renderer through application interfaces. Keep calculation and lifecycle rules independent of UI, databases and network.

```mermaid
flowchart LR
  UI[React views] --> IPC[Typed Tauri commands]
  IPC --> App[Rust application services]
  App --> D[Domain rules]
  App --> DB[(SQLite)]
  App --> Print[Local A4 renderer]
  DB -. later outbox .-> Sync[Sync worker]
  Sync <-->|HTTPS| API[ASP.NET Core API]
  API --> Service[C# application and domain]
  Service --> EF[EF Core]
  EF --> PG[(PostgreSQL)]
```

## Proposed tree

Create paths only as functionality lands.

```text
apps/
  desktop/
    src/                  React routes, features, shared controls, command client
    src-tauri/
      src/                commands, application, domain, infrastructure
      migrations/         ordered SQLite migrations
  cloud-api/              phase 4
    src/Enavue.Api/       REST, OpenAPI, identity boundary
    src/Enavue.Application/
    src/Enavue.Domain/
    src/Enavue.Infrastructure/
    tests/
packages/contracts/       versioned schemas and cross-runtime fixtures
docs/                     decisions, acceptance and operations
scripts/                  repeatable checks when needed
.github/workflows/        checks and gated builds
infrastructure/           Docker Compose and Azure assets in cloud phase
```

Use strict TypeScript, Vite, Tailwind, Lucide React and React Router. React Hook Form and Zod handle input feedback. TanStack Query keys include business ID and filters. Invalidate affected queries only after commit. Rust is authoritative locally. Share versioned JSON contracts and examples with C#, never database files. Extract a UI package only after a second consumer appears.

## Write and recovery path

Issue request → validate context and revision → recompute lines → reserve number and freeze snapshots → append audit event → commit → refresh list. Render from persisted snapshots. A failed print can be retried without issuing again. Reports use read-only queries. Licensing checks guard new premium actions separately from read and export.

Later, append outbox events within the same transaction as business changes. Retry with bounded backoff and durable operation IDs. The server validates membership and version before applying each operation once. Persist conflicts for human review. Never auto-merge financial edits. Use distinct registered device series before enabling offline issue on multiple devices.
