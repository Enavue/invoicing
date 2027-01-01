# Enavue Invoicing

Offline-first invoicing for Windows. Create a quote, turn it into an invoice, record payments and export a PDF from the same local workspace.

**0.13.0 evaluation build** · Windows x64 · React, TypeScript, Tauri, Rust and SQLite

[First invoice](docs/USER_GUIDE.md) · [Architecture](docs/ARCHITECTURE.md) · [Testing](docs/TESTING.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

> Use synthetic data for evaluation. On first use, [set the workspace password](docs/USER_GUIDE.md#workspace-login) to encrypt your local database and new backups. Legacy copies and exported files are still readable. See [encrypted copies](docs/USER_GUIDE.md#encrypted-backups) and the [release audit](docs/PHASE_8_AUDIT.md). The [previous release review](docs/READINESS.md) covers 0.6.0. This source snapshot has no signed installer.

See [shared local storage](docs/USER_GUIDE.md#shared-local-storage-on-windows) to configure private data, backups and exports on a fixed drive for a fresh Windows profile.

The existing workspace password signs in as `owner`. Manage [local accounts and roles](docs/USER_GUIDE.md#local-accounts) in Settings from either launcher.

See [automatic offsite copies](docs/USER_GUIDE.md#automatic-offsite-copies) for OneDrive and external drive pairing.

## Temporary demo

Extract the portable archive and run **Start Temporary Demo.cmd**. The desktop and browser open the same disposable workspace. Use **Automation** to review two outstanding invoices, run analysis or try a sample invoice. Closing the desktop ends browser access. See the [verification and release gates](docs/READINESS.md).

## Choose a workflow

| Goal | Start here |
| --- | --- |
| Run locally | Use the desktop or local browser instructions below. Both access the same SQLite workspace. |
| Track sales | [Create invoices, apply payments and verify balances](docs/USER_GUIDE.md) |
| Evaluate automation | [Review reminders, OCR and optional n8n workflows](docs/AUTOMATION.md) |
| Explore team sync | [Configure the optional .NET API and PostgreSQL](docs/CLOUD.md) |

## Run from source

Install [Tauri's Windows prerequisites](https://v2.tauri.app/start/prerequisites/), including WebView2, MSVC build tools, a Windows SDK and stable Rust. Use Node 22.18 or later in the 22.x line, or Node 24, with npm 11. From PowerShell in the repository root run

```powershell
npm.cmd ci
npm.cmd run dev
```

Close the desktop development server before switching modes. Run `npm.cmd run web` for the local browser companion or `npm.cmd run preview` for a UI-only preview on port 1420. Cloud services and Python are optional for ordinary invoicing.

Workspace data lives under `%LOCALAPPDATA%\com.enavue.invoicing`. Back up the workspace before upgrading. Keep workspaces, backups, keys and customer data out of Git.

## Repository guide

| Path | Responsibility |
| --- | --- |
| [apps/desktop](apps/desktop) | React interface, reports, imports and exports |
| [apps/desktop/src-tauri](apps/desktop/src-tauri) | Native commands, local storage, PDF generation and browser companion |
| [apps/assistant](apps/assistant) | Optional Python worker and tests |
| [apps/cloud-api](apps/cloud-api) | Optional account and sync services |
| [packages/contracts](packages/contracts) | Shared validation fixtures |
| [infrastructure](infrastructure) | Development services and installer checks |

## Engineering notes



```powershell
npm.cmd run check
Push-Location apps/desktop/src-tauri
cargo fmt --check
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
Pop-Location
```

Run `npm.cmd run desktop:build` for an unsigned, unbundled release-mode executable. Installer packaging is a separate manual GitHub Actions workflow.

Start with the [product scope](docs/PRODUCT_REQUIREMENTS.md), [screen flows](docs/USER_GUIDE.md) and [progress tracker](docs/PROGRESS_TRACKER.md).

| Review area | Plan |
| --- | --- |
| Engineering | [Architecture and repository](docs/ARCHITECTURE.md) · [Decisions](docs/DECISIONS.md) |
| Data | [Schema and ERD](docs/DATABASE_DESIGN.md) · [Commands and API](docs/API_DOCUMENTATION.md) |
| Assurance | [Threat model](docs/SECURITY.md) · [Test plan](docs/TESTING.md) |
| Delivery | [Roadmap](docs/ROADMAP.md) · [Deployment](docs/DEPLOYMENT.md) · [Changelog](CHANGELOG.md) |

Proprietary Enavue project. No open-source license granted.
