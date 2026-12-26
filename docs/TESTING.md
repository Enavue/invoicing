# Verification plan

## Phase 3 checks

Run the [local checks](../README.md) first to build embedded assets. Frontend tests include historical balances, exports and spreadsheet safety. Rust tests include stale writes, browser access checks and reopening a verified snapshot. From apps/desktop/src-tauri run these Windows integrations using synthetic workspaces.

```powershell
cargo test --offline --locked --lib browser_workflow -- --ignored --nocapture
cargo test --offline --locked --features desktop-smoke --test desktop
```

If Vitest times out starting multiple workers on Windows, run npm.cmd test -w apps/desktop -- --pool=threads --maxWorkers=1 --no-isolate --testTimeout=30000 from the project root. This shares one worker across the files.

The first integration test requires Microsoft Edge. It creates an invoice and payment, waits for a native reversal, exports collections and checks all eight report views and four A4 layouts. It imports customers and catalog items from CSV, exports the catalog to CSV and Excel, restores a selected backup and enables a daily schedule in a temporary folder. Inspect target/browser-test for samples.

### Desktop workflow

The test launches two isolated WebViews with a temporary database. It creates a business, customer, service, quotation, invoice, partial payment and duplicate draft. It checks four PDFs, restarts, verifies a EUR 200 balance, reverses the EUR 75 payment and confirms EUR 275 outstanding. Native confirmations are accepted by the test script inside the isolated test window. Set ENAVUE_KEEP_SAMPLES=1 to keep synthetic exports under target/samples for inspection. Cargo offline mode prevents dependency downloads. It does not disconnect Windows.

Phase 2 inspection used Poppler for all six pages. The 33-line sample repeated table headings and preserved the total across three A4 pages. Physical printing and full visual accessibility testing remain open.

## Financial acceptance tests for Phase 2

Use synthetic fixtures, a fixed business date and isolated temporary databases. Initial [calculation vectors](../packages/contracts/totals.json) are examples for the upcoming domain layer. Run identical cases in Rust and later C#. Assert exact integers, including intermediate values.

| Case | Expected result |
| --- | --- |
| 1.125 units at 1,000 minor, 10% line discount, 18% tax | Gross 1,125, discount 113, net 1,012, tax 182, total 1,194 |
| Two 100-minor lines, fixed document discount 1, first line taxed 10% | Allocate 1 to first line, tax 10, total 209 |
| 0.005 units at 100 minor | Round 0.5 minor to 1 |
| Fixed line discount 10 on 100, document discount 10%, charge 5 | Net 81, total 86 |
| Negative quantity, over-discount, excess precision, overflow | Reject each without a write |
| Issue 2,000 and collect 750 | Balance 1,250. Due today is current, tomorrow is overdue. Reverse once to restore 2,000. Reject repeated reversal. |
| Two concurrent requests for last 500 | At most 500 collected. Retrying the successful operation creates no additional receipt. |
| Concurrent issue and conversion | Distinct numbers for distinct invoices. One issue per draft and one draft per accepted quote. Reject duplicate numbers. |

## Gates

- Phase 1 CI runs strict type checks, lint, frontend unit tests, Rust format, Clippy, unit and SQLite integration tests. Migrate empty and previous-version files. Inject failure, reopen and compare original rows. Verify webview launch and native read/write after restart without network.
- Phase 2 exercises F1–F7 via component tests and packaged Windows workflow tests. Follow the [walkthrough](USER_GUIDE.md), including archive, immutable snapshots, failed print retry, multi-page output, keyboard navigation, scaling and both themes.
- Phase 3 tests corrupt, oversized and foreign backups, cancellation, interrupted restore, malicious CSV, reconciliation and date boundaries.
- Phase 4 tests real PostgreSQL migrations and API authorization across roles and businesses. Interrupt push and pull, replay batches, race offline devices and verify visible conflict recovery.
- Phases 5–6 test offline grace and expiry, export access, tampered updates, clean install, upgrade, uninstall data retention, recovery and performance. Record build ID, OS, dataset, logs stripped of personal data and outstanding defects for each candidate.

## Phase 5 verification

Run the offline unit, browser and desktop commands above for Starter. Then follow the [cloud tests](CLOUD.md) using dedicated synthetic subscriptions on enavue_test. Paid integration tests require a signed Business code in ENAVUE_TEST_LICENSE. The browser exercises license activation, reload, history, release and export on Starter. The two WebViews exercise activation, premium layouts and publishing after restart. Use a fresh test code or release previous test seats between runs. Set up a dedicated Professional test code in .cloud-local/pro-test.txt and run apps/cloud-api/tests/Licensing.ps1 with PowerShell 7 for the seat transfer check. Invalid signatures, wrong installations, time boundaries and permission checks are exercised in Rust. See the [Phase 6 checklist](READINESS.md) for installer verification.
