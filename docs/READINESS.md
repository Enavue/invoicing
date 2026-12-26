# Windows 0.6.0 release review

This unsigned candidate is for synthetic evaluation on Windows x64 with WebView2. Keep previous executables and a verified pre-upgrade snapshot. Follow the [first invoice guide](USER_GUIDE.md).

## Local verification on Windows 10 x64

The 0.6.0 run passed 16 frontend tests, 18 native tests, the separate Edge workflow and two-launch WebView2 checks on Starter and Business. Professional seat transfer passed separately. The .NET Release build, TypeScript, lint, formatting and Clippy checks passed. The JavaScript audit reported zero known vulnerabilities.

PDF inspection caught an export initiated while the preview still contained a draft. Print controls now wait for the saved record. A refresh during restoration also removed the confirmation. The app now retains it across profile updates. Both workflows passed on repeat, including all four browser templates and multi-page desktop output. The portable ZIP and NSIS payload matched the local build, and a damaged installer copy failed validation. Check hosted results separately.

## Scope and evidence

- Run the [test suite](TESTING.md) on Starter and with dedicated test subscriptions. Edge and WebView2 use isolated SQLite files. Edge also checks that a native reversal appears in the browser. Verify the invoice number in the printed output after issuing. A preview can still show the prior draft while the write finishes.
- Directory balances group 50,000 synthetic records across 1,000 customers in one pass. The regression test checks every total and the number of reads. Payment history indexes documents once. Grid formatting is limited to the current page. Full-ledger loading remains a memory constraint. Measure whole-window latency on minimum hardware before promising a capacity.
- An existing schema v2 with sync state opens without an immediate migration transaction. Tests hold a reserved write lock while a reader checks committed data, then exercise the older v2 upgrade path. No new schema is required.
- The [security review](SECURITY.md) covers local and cloud boundaries. npm audit covers the JavaScript dependency tree only.

## Installer acceptance

From the repository root after building both files, run this check on trusted, locally generated artifacts.

```powershell
python infrastructure/check-payload.py "dist/Enavue Invoicing 0.6.0 Setup.exe" "dist/Enavue Invoicing 0.6.0.exe"
```

The Python check compares the CRC and decompressed NSIS payload byte for byte, allowing the Tauri bundle marker. The portable archive must contain both identical launchers. Check the SHA-256 manifest from a trusted source. Local checksums alone cannot authenticate a publisher.

The Windows checks workflow runs infrastructure/test-installer.ps1 on an isolated hosted runner. It installs a previous-version fixture, checks the registered version and executable, upgrades to the candidate and silently uninstalls. A synthetic marker in the data folder must survive both operations. The fixture uses the current binary with older installer metadata. The manual candidate workflow repeats the test for the optimized build before artifact upload. Review the result for the exact commit.

## Remaining release gates

- On clean, disconnected supported Windows images, check WebView2 provisioning, actual previous-release upgrade, shortcuts, rollback and data retention with a populated synthetic database. Test display scaling, keyboard and screen reader navigation, low disk space, physical A4 output and interrupted recovery.
- Review the [deployment checklist](DEPLOYMENT.md). Complete publisher signing, trusted update verification and rejection of altered downloads. Test staged HTTPS, SMTP delivery, multi-instance rate controls, database restore and independent security review. Local records and snapshots remain unencrypted.
- For support, request the app version, Windows version, client, last successful operation and a redacted error. Never request the workspace, codes or browser session URL. For suspected duplicate writes, check receipts and audit history before retrying. For unexpected data loss, stop writes on both clients, preserve the current file and validate a separate backup before confirming restore.
- Obtain release approval before publishing. Defer Phase 7 until these gates are resolved.
