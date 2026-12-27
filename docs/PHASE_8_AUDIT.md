# Production readiness audit — 0.8.0

**Decision — evaluation only.** The original delivery plan ends at Phase 7. This review compares those milestones with the implementation at 7174591 and identifies the changes in the 0.8.0 candidate. It covers the repository and local automated checks. It does not certify a hosted environment, legal compliance or independent security review.

| Phase | Evidence in the repository | Remaining work |
| --- | --- | --- |
| 0 · Planning | Product requirements, architecture, decision records and database design in docs | Reconcile commercial commitments with verified features before sale. |
| 1 · Foundation | React, Tailwind and Tauri in apps/desktop. Rust store, IPC allowlist and loopback browser host share SQLite. | One Windows account controls each offline workspace. No per-operator offline permissions. |
| 2 · Invoicing | sales.rs and money.rs implement directory changes, drafts, conversion, issue, collection, reversal and transactional audit writes. Device series are supported. PDF and print flows have UI tests. | Exercise concurrent offline devices through reconciliation. Check physical print layouts and local tax requirements before deployment. |
| 3 · Business tools | Reports, dashboard, CSV imports, spreadsheet exports, four templates, preferences and recovery are present. | Test larger datasets on target hardware. Full-ledger reads remain. Scheduled copies can share the same disk as the original. |
| 4 · Cloud | Enavue.Api and tests cover accounts, membership and versioned uploads. sync.rs tracks acknowledgements and conflicts. | Manual upload and whole-workspace conflict review. Verify outage recovery, email delivery, service backups and tenant isolation in staging. Revocation cannot erase offline copies. |
| 5 · Commercial | Licensing.cs, license.rs, plan checks, device activation and NSIS packaging. | Confirm issuer custody and paid activation on clean devices. Require a timestamped publisher signature before customer distribution. |
| 6 · Readiness | CI exercises desktop, browser, API, Python and installer lifecycle. verify-release.ps1 checks signed releases. | No independent sign-off. Test accessibility, minimum hardware, rollback with real application versions and off-device disaster recovery. No signed updater. |
| 7 · Automation | Local worker, OCR and invoice analysis, review workflow, reminder drafts and calendar export. | Reminders require human action. No unattended delivery guarantee. Verify optional worker and n8n installation separately. |

## Phase 8 changes

1. Previously, the browser retained its startup directory and desktop resolved it per request. Changing storage while running could split writes across directories. Both clients now check against their launch path before workspace operations. Scheduled backup checks also verify the configured path. Close both clients before changing storage. These checks do not detect replacing a file at the same path.
2. Standard backups are readable SQLite files. The new encrypted option protects a portable copy without changing the live schema. See [recovery instructions](USER_GUIDE.md#encrypted-backups) and [security boundaries](SECURITY.md). Verify one recovery on a separate test installation before relying on it.
3. The test suite now checks a protected invoice round trip, rejection of damaged data and wrong credentials, and the backup controls in Edge and WebView2. For managed Edge tests set ENAVUE_MANAGED_TEST to 1 before running the browser workflow in [testing](TESTING.md).

## Remaining release gates in priority order

- **Data survival.** Select an independent destination and retention policy, automate encrypted copies with recoverable key custody, then restore without the original PC. A local backup and an ignored Git directory cannot protect against drive loss.
- **Access.** Decide who may recover keys. Implement and rehearse a reversible live database migration before enabling encryption of existing records. Define offline operator identity and audit attribution. Keep untrusted users on separate Windows accounts.
- **Deployment.** Test staging email, retry and conflict scenarios, provider recovery, subscription expiry and device transfer. Validate signed installation, update and rollback with publisher credentials held outside this repository.
- **Acceptance.** Record hardware, accessibility, load and print results and obtain independent review before using customer data.
