# Development status

## 0.13.0 evaluation

Stage 2 adds local owner recovery and workspace key rotation. See the [recovery procedure](USER_GUIDE.md#owner-password-and-recovery) and [security boundaries](SECURITY.md). Stage 3 covers multiple businesses and workspace isolation.

## 0.12.0 evaluation

Business management and Stage 1 add local account controls and activity history. See the [user guide](USER_GUIDE.md) and [security boundaries](SECURITY.md). Version 0.10.0 added offsite scheduling and 0.11.0 introduced local users. Next planned work covers owner recovery and key rotation. Older entries describe historical releases.

## 0.9.0 evaluation

Both local launchers support [workspace login](USER_GUIDE.md#workspace-login) and encrypted storage. Each workspace has one shared password. Separate local operator roles and password rotation remain outstanding.

## 0.8.0 evaluation

See the [phase audit](PHASE_8_AUDIT.md) for verified scope, outstanding release gates and portable encrypted copies.

## Historical 0.7.0 development

The desktop client includes payment reminders and an optional [automation worker](AUTOMATION.md). Before release, verify native integration, packaged installation, optional dependencies and offline behavior on a clean Windows account. Record new results separately from the earlier baseline.

## Phase 6 · Readiness candidate 0.6.0

| Area | Status |
| --- | --- |
| Completed | Phase 2 invoicing, local browser access to the desktop workspace, date-filtered dashboard, eight reports, CSV and Excel export, historical payment status filters, four A4 templates, printing preferences, directory CSV imports, manual and scheduled snapshots, validation and restore. |
| Cloud | [ASP.NET Core, PostgreSQL, accounts, membership, manual versioned sync and conflict review](CLOUD.md). |
| Commercial | [Three plans, signed licenses, transfer, grace, historical exports and Windows packaging](LICENSING.md). |
| Pending | See [release gates](READINESS.md) for remaining environment, signing and independent review work. |
| Limitations | One business and operator per local file. Unencrypted storage. No payment processing. Use synthetic data. |
| Engineering | Move full-ledger reads to indexed queries for larger datasets. Test time zone changes, accessibility and interrupted writes. |
| Verification | See [test procedure](TESTING.md). Track installer lifecycle results in the Windows workflow for each commit. |

See [upgrade instructions](../README.md).
