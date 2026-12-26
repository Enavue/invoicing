# Phase 4 · Local cloud development

This is a local integration build. Nothing is hosted publicly. Both apps use the same SQLite file on this Windows account. Neither needs the API for ordinary offline work.

## Start on the development PC

1. Start Docker Desktop. Run [Start Enavue Cloud.cmd](../Start%20Enavue%20Cloud.cmd) from the checkout. Keep its console open. The script starts PostgreSQL 17 on loopback port 55438 and runs the .NET 10 Release API on [localhost](https://localhost:7443/health). Close any other API using that port first. The two client executables can run independently.
2. Select Cloud sync, Register, then Verify email. Use a test email and a unique password with at least 12 characters, mixed case, a digit and a symbol. Development delivery writes code files to the hidden-from-Git .cloud-local/mail directory in the checkout. Open the newest JSON for your address and paste the code. Treat it like a password. Password resets use the same directory. Production requires SMTP configuration and a separate security review.
3. [Activate Business](LICENSING.md) to publish. Sign in, link the device and choose Upload changes to create the workspace as Owner. Refresh status after reconnecting or making edits. Local changes accumulate until you upload. The full ledger including business details and history is sent to the configured service. Only use synthetic data in this build.
4. Owners grant or remove access by verified email. Administrator and Accountant can publish, though Accountant cannot change the business profile. Staff and Viewer have read-only cloud access. Membership controls the server. Local offline data remains readable and editable by the Windows account after logout or removal. Use separate Windows accounts for mutually untrusted operators.
5. On a fresh installation sign in from Cloud sync before creating a business. Choose Review download and confirm Apply cloud version. An existing local file accepts only the same business ID. One business is active per local file. A second device needs a build configured for the same trusted HTTPS endpoint. The supplied clients target this PC only. Tests use two isolated databases.
6. If another device publishes first, refresh. Keep local version leaves the conflict unresolved. Save a backup and compare records before applying the newer cloud version. Applying creates a safety copy and replaces the local ledger in a transaction. Re-enter any missing local records after reviewing the backup. No automatic financial merge. Retrying an upload after a lost response reuses its operation ID.

## Reproduce

Use .NET 10 SDK, Docker Desktop, PostgreSQL 17 through Compose and the desktop prerequisites in the README. Trust a local development certificate with dotnet dev-certs https --trust. Run infrastructure/start-local.ps1. First run generates random local passwords in infrastructure/.env. The schema bootstrap uses an advisory lock and enavue_migrations. Rebuild after source changes with dotnet build apps/cloud-api/src/Enavue.Api -c Release. Never commit keys, passwords, mail or data.

The API can also run in Compose. Export a localhost development PFX to .cloud-local/keys/cloud.pfx using the local PFX_PASSWORD, create .cloud-local/mail and run docker compose -f infrastructure/compose.yaml up --build. Choose a single API host. Local validation used the native API with containerized PostgreSQL. Review the [deployment plan](DEPLOYMENT.md) before moving beyond development.

## Synchronization contract

The audit operation UUID and monotonic version form the transactional outbox. sync_state tracks the device, last acknowledged local version, cloud version and conflict. The API stores versioned JSONB snapshots, using arrays following the SQLite v2 column order. Snapshots include business, customer, item, document, line, payment, reversal, series and audit. They exclude device state, credentials and the local backup plan. All monetary amounts are integer minor units. The API recalculates discounts, allocation, tax and gross totals and checks active collections. The client reconstructs an isolated database, validates it and rechecks the local revision under a write lock before applying. New invoice and quotation numbers append a 12-hex device segment to the prefix after linking. Create independent installations through download, never clone a linked database.

PostgreSQL normalizes accounts, sessions, workspaces, membership and devices. Each change retains a whole workspace revision up to 18 MB. There is no retention job, scheduled background upload or field-level merge. Use smaller datasets during evaluation. Sign-in sessions last 45 minutes and live only in page memory. Server-side token hashes are revoked on logout. A password reset invalidates prior sessions.

## Test procedure

Start infrastructure/start-local.ps1 -TestDatabase in a separate terminal. For paid integration tests, issue a test Business code in enavue_test and set ENAVUE_TEST_LICENSE privately in the test process. Use the dedicated enavue_test database and local development mailbox. Build frontend assets first. From apps/desktop/src-tauri run the following in PowerShell.

```powershell
cargo test --locked
$env:ENAVUE_TEST_CLOUD='1'
cargo test --locked --lib browser_workflow -- --ignored --nocapture
& ../../cloud-api/tests/Desktop.ps1
```

The Edge suite tests both clients' shared backend, registration and reset, workspace access, interrupted upload, replay, stale writes, tampered totals and downloading. The WebView test uses a new verified test account. Tests leave synthetic rows and private mail in the test environment. Do not run against a real tenant.
