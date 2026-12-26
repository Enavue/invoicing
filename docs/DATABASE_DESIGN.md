# Local database design

Version 0.3.0 reuses the 0.2.0 schema. Both modes open the same local file. Manual backups use VACUUM INTO and validate integrity, foreign keys and business profile before publishing a separate snapshot.

0.3.1 adds optional template, accent, spacing and ink fields in business settings and draft snapshots. The separate recovery.sqlite3 plan holds the selected base and subfolder, schedule hours, last successful run, last error and preferences revision. Restore increments both profile and audit versions and preserves the highest next number per prefix.

## Current schema v2

[001_workspace.sql](../apps/desktop/src-tauri/migrations/001_workspace.sql) sets up the single owner. [002_sales.sql](../apps/desktop/src-tauri/migrations/002_sales.sql) adds settings, customers, catalog, sequence counters, documents, lines, payments, reversals, audit and a balances view. Each file is scoped to one business. Dependent rows inherit ownership from their parent. A transaction obtains the write lock before checking the global audit version or allocating a number.

```mermaid
erDiagram
  business ||--o{ customer : serves
  business ||--o{ item : offers
  business ||--o{ series : owns
  business ||--o{ audit : records
  customer ||--o{ document : receives
  document o|--o| document : converts
  document ||--|{ line : contains
  item o|--o{ line : supplies
  document ||--o{ payment : collects
  payment ||--o| reversal : reverses
```

The document header and line details store JSON snapshots taken at draft save. SQL columns carry identities, lifecycle, numbering, dates, balances and associations. Amounts are integer minor units. SQL triggers prevent changes to released content, excess payments and deletion of recorded financial events. The audit version covers sales and profile changes. Numbering counters never decrease.

Opening schema v1 creates a consistent VACUUM INTO copy with a unique name, verifies integrity and then migrates transactionally. Opening later unknown versions fails. The automatic copy is unencrypted. Restore tooling is planned for Phase 3.

## Target schema

Proposed logical ERD. Each owned record carries business_id, a stable UUID, UTC creation and update timestamps and a revision. Append-only records keep their original timestamps. Composite foreign keys include business_id on every reference between owned tables. Business ownership of child rows is implicit in the diagram.

```mermaid
erDiagram
  Business ||--|| Settings : configures
  Business ||--o{ Series : owns
  Business ||--o{ Customer : serves
  Business ||--o{ Category : groups
  Business ||--o{ Item : offers
  Business ||--o{ Tax : defines
  Category o|--o{ Item : classifies
  Tax o|--o{ Item : defaults
  Customer ||--o{ Quotation : receives
  Quotation ||--|{ QuoteLine : contains
  Item o|--o{ QuoteLine : supplies
  Quotation o|--o| Invoice : converts
  Customer ||--o{ Invoice : billed
  Series o|--o{ Invoice : numbers
  Invoice ||--|{ InvoiceLine : contains
  Item o|--o{ InvoiceLine : supplies
  Invoice ||--o{ Payment : collects
  Payment ||--o| PaymentReversal : reverses
  Business ||--o{ AuditLog : records
```

| Tables | Key fields and constraints |
| --- | --- |
| Business, Settings | Legal name, contacts and tax identity. One settings row per business for currency, logo, formatting, tax defaults, terms and payment instructions. |
| Series | Unique business and prefix, positive next integer. Retain retired prefixes. |
| Customer | Name, email, phone, billing, shipping, tax ID, notes, archived_at. Index business, normalized name and ID. Contact matches are warnings. |
| Category, Item, Tax | Unique category name and nonempty SKU within business. Item kind, unit, description, nonnegative price, active flag and optional defaults. Rates in basis points. |
| Quotation, Invoice | Customer, dates, lifecycle, currency, discount inputs, charges, totals, terms and immutable seller, customer and presentation snapshots on release. Unique business and source quote when present. Unique business and displayed invoice number when assigned. Index business, lifecycle and due date. |
| QuoteLine, InvoiceLine | Unique parent and position. Optional item link. Copy name, description, unit, scaled quantity, price, tax label, rate, discount and calculated amounts. |
| Payment, PaymentReversal | Positive amount, invoice, method, local date, reference and note. Index business, invoice and date. One full reversal per payment with reason and date. |
| AuditLog | Business, actor, operation ID, action, entity type and ID, timestamp, reason. Unique operation ID within business for single-event commands. Exclude full payloads. |

## Integrity checks

Enable and verify [SQLite foreign keys](https://www.sqlite.org/foreignkeys.html) on every connection. Use bound queries, strict column types, checked ranges and restrictive deletes. Start a write transaction before checking the current balance or advancing a counter. Require expected revision on updates. Reject stale edits. Enforce snapshot immutability with database guards as well as domain rules.

Validate migration order and schema version. Make a consistent pre-upgrade backup, run transactional migrations and check integrity and foreign keys before committing. Refuse newer schemas. For restore, validate a staged copy, display business and backup date, require confirmation and preserve a recovery copy before replacement.

Add backup history and templates in Phase 3. Add users, roles, business memberships, devices, sync outbox and conflicts with cloud support. Add licenses when activation is implemented.

## Phase 5 subscription state

PostgreSQL migration 2 adds Subscriptions and Seats. Only the code hash is retained. Each subscription and installation pair has a unique seat and grant UUID. Activation and release serialize on the subscription code in PostgreSQL. The local license.sqlite3 stores an installation UUID, signed receipt and recent clock reading outside the restorable workspace. Restoring a business does not clone a license. Centralized snapshots remain in the workspace Changes history.
