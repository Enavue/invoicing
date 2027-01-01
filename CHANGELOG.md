# Changelog

## 0.13.0 · Evaluation build

- Enable, replace or revoke an owner recovery code on this computer.
- Change or recover the owner password with a verified safety copy and new workspace key.
- Expire sessions across both launchers and flag staff credentials for reset while retaining roles.

## 0.12.0 · Evaluation build

- Open existing businesses on a management overview and reserve the wizard for new businesses.
- Add Staff and Administrator roles, suspension, self-service staff password changes and shared login throttling.
- Search local user activity across both launchers.

## 0.11.0 · Evaluation build

- Sign in as owner with the existing workspace password in both Windows launchers.
- Create local Viewer, Sales and Accountant accounts in Settings. Role changes, password resets and removal invalidate prior sessions.
- Enforce permissions in the native host and browser API and hide unavailable actions.

## 0.10.0 · Evaluation build

- Schedule encrypted workspace copies to paired drives or a linked OneDrive folder from either client.
- Keep a rolling local checkpoint, retry disconnected destinations and verify copies before reporting success.
- Support restoration from offsite copies using the password that protected the workspace.

## 0.9.0 · Evaluation build

- Set a local password on first launch to encrypt the live workspace and new automatic, manual and restore safety snapshots.
- Unlock each launcher independently, lock manually or leave idle for 15 minutes.
- Check migration safety, tamper detection, wrong passwords, reopen, backup recovery and shared changes in tests.

## 0.8.0 · Evaluation build

- Create and restore passphrase-protected portable backups from desktop and browser.
- Check the active storage path before workspace operations and scheduled backups.
- Record the phase audit and outstanding deployment decisions.

## 0.7.2 · Evaluation build

- Share a configurable Windows storage folder between desktop and local browser clients.
- Keep managed backups, calendar files, reports and desktop PDFs with the workspace. Stop startup if configured storage is unavailable.
- Test managed exports, private path resolution and shared records.

## 0.7.1 · Evaluation build

- Add an isolated, temporary business shared by the desktop and browser.
- Exercise installer retention with populated SQLite records and add release verification for timestamped Windows signatures.
- Build the prior release separately in the manual candidate workflow to test version changes and rollback.

## 0.7.0 · Unreleased

- Add due-invoice reminders and calendar export.
- Introduce optional local document extraction, payment anomaly review and a local n8n handoff.
- Document component boundaries and require a compatible Node runtime directly.

## 0.6.0 · Phase 6 readiness candidate

- Resume a first invoice from the dashboard. Wait for completed writes before printing from the preview.
- Group balances and payment lookups in one pass, format only visible grid cells and load sales and cloud screens on demand.
- Open current SQLite workspaces without reserving a writer. Retain migrations for older files.
- Limit API traffic and request sizes, restrict API discovery to development and strengthen browser response headers.
- Add installer integrity checks and isolated Windows lifecycle automation. See [release gates](docs/READINESS.md).

## 0.5.0 · Phase 5 development candidate

- Added Starter, Professional and Business, signed device receipts, seat transfer, offline grace, entitlement guards and subscription management through a manual issuer.
- Added cloud revision history and JSON snapshot export. Existing exports, manual backup and recovery remain accessible after expiry.
- Added an unsigned per-user Windows installer and a manual private candidate workflow. No live payments, paid infrastructure or production release.

## 0.4.0 · Phase 4 local cloud development build

- Added optional Identity accounts, role-based memberships, PostgreSQL sync history, OpenAPI, Docker configuration and a Windows local service launcher.
- Added Cloud sync in both clients with manual upload, retry, download review, conflict detection, backup and device-specific numbering.
- Extended the real Edge, Rust and WebView tests with synthetic accounts and two isolated local databases.

## 0.3.1 · Phase 3 business tools

- Added Modern, Classic, Minimal and Corporate document designs, custom brand colors, print density, monochrome and preview overrides.
- Added validated CSV batch creation and CSV/XLSX exports for customers and catalog items. Reports can filter by historical payment status.
- Added scheduled snapshots, configurable local folders, failure notices, restore preview and transaction-based recovery with safety snapshots and numbering protection.

## 0.3.0 · Phase 3 development build

- Added a local browser launcher and desktop shortcut to the same schema v2 workspace, with background refresh and stale edit protection.
- Added dashboard periods, aging, monthly charts, eight reports, CSV, Excel and printable reports.
- Added verified SQLite snapshots from Settings and a real Edge integration test.

## 0.2.0 · Offline MVP development build

- Added business setup, customer and catalog records, quotations, conversion, invoices, payments, reversals, audit, A4 previews and PDF export.
- Introduced schema v2 with an automatic pre-upgrade copy. Version 0.1.0 cannot open upgraded files.
- Extended native and frontend tests and the Windows restart workflow.

## 0.1.0 · Foundation

- Added the 0.1.0 Windows desktop foundation, light and dark themes, page search and SQLite business profile with revision checks.
- Added contract fixtures, desktop tests and a Windows CI workflow.

## Planning

- Drafted Phase 0 product scope, engineering design, Windows preflight, verification strategy and release criteria. No executable release.
