# Threat model and controls

## 0.13.0 owner key management

The owner can enable local recovery after verifying the current password. A 32-byte random secret encoded as base64url encrypts the current workspace key using AES-256-GCM with a fresh nonce and workspace salt as associated data. The pending encrypted grant stays in the session until confirmation. Only the confirmed encrypted grant is written to accounts.sqlite3. Anyone holding the code with access to the workspace and its metadata can reset owner access. Keep these separate. Replacement and revocation cannot invalidate copies of previous key material.

Rotation verifies the current workspace with the password or recovery grant, generates a new random salt and derives a fresh key from the new password. A verified safety copy under the previous key is required. The database is verified in a temporary file before atomic replacement. Account metadata commits separately afterwards. A crash in between can leave stale staff and recovery entries visible, but the new database rejects the old key. Sign in with the new password, replace recovery and reset staff passwords. The account database and code are excluded from portable snapshots. Use only current launchers.

## 0.12.0 account controls and activity

Use current versions of both launchers. Earlier versions do not enforce suspension. The local accounts database holds suspension state and a session generation alongside plaintext event metadata (timestamps, usernames, operation labels and optional account or record identifiers). Protect this directory with Windows permissions. The log is local, editable by anyone with filesystem access, excluded from workspace backups and separate from the encrypted ledger. Login failures are counted across launchers. A Windows user with filesystem control could remove this protection.

Account edits and their events use a single SQLite transaction. Business event logging follows encrypted workspace publication. A crash or storage failure between writes can leave an event missing. Background jobs, exports and cloud activity are outside this history.

## 0.11.0 local roles

Each launcher supports one active identity. The reserved owner uses the workspace password. The local accounts.sqlite3 file stores usernames, roles and versions in clear text and an authenticated encrypted copy of the workspace key per account. The password-derived wrapping key uses an independent salt. The associated data binds the username, role and version. The hosts check membership and operation permissions on requests. Changes invalidate previous grants on the next check. Already displayed data and exported files may remain visible.

These controls assume trusted Windows users and binaries. Each staff credential plus access to its grant can unlock the shared data key. Revocation cannot invalidate copied files or rotate that key. Restrict filesystem access and keep backups private. Workspace backup files exclude account records. Local accounts do not convey cloud access.

## 0.10.0 offsite copies

The offsite worker copies only the encrypted workspace envelope. It compares bytes after writing. Authentication of the contents requires the workspace password during restore. Backup destinations are selected from linked Windows accounts and drive markers. A drive marker identifies a volume by convention and can be copied. Use only trusted devices. OneDrive folder verification does not confirm server receipt. The worker keeps destination preferences and filenames locally and does not back up exports, settings or license files.

## 0.9.0 local login and encrypted workspace

A launcher has one local operator and holds the derived key only for an unlocked session. The renderer asks the native host for setup or login. The browser also needs a random in-memory unlock token in addition to the launch credential. The native host checks session expiry and uses a short delay after incorrect passwords. The UI sends activity on interaction rather than background ledger polls. A lock applies to its own launcher. Temporary demos use isolated plaintext sample data.

The workspace uses the existing ring dependency with AES-256-GCM, a 16-byte random salt and PBKDF2-HMAC-SHA256 with 600,000 iterations. Each write uses a fresh 12-byte nonce. The authenticated format identifier is ENVLIVE1 for active storage and ENAVUE01 for backups. The filename stays workspace.sqlite3 for continuity. A per-directory file lock serializes new client operations. The host opens an authenticated snapshot in memory, runs SQLite transactions there and verifies staged encrypted writes before replacing the prior file. The added read and write cost scales with the entire database. The cap is 64 MiB.

A verified copy cannot detect rollback to an older authentic file. This design does not secure a compromised account, memory dumps, swap, browser extensions, deleted sectors, unencrypted historical snapshots, exports, licensing metadata, backup settings or cloud data. Never share launch URLs. Keep Windows drive protection enabled. This is an evaluation feature pending independent review. Earlier sections below describe previous builds.

## Phase 8 portable copies

The optional .enavue file contains ENAVUE01, a random 16-byte salt, a random 12-byte nonce and AES-256-GCM ciphertext with its authentication tag. The version is authenticated as associated data. The native host uses ring for randomness, PBKDF2-HMAC-SHA256 with 600,000 iterations and authenticated encryption. It reopens and validates the staged encrypted file before publishing it. Decryption uses an in-memory SQLite connection and the usual restore checks. The app does not intentionally persist passphrases. Plaintext and keys exist in process memory. This feature does not defend against a compromised account, browser extension, paging, a weak passphrase or loss of the only disk.

## Phase 6 review

The review covered browser session boundaries, cloud authentication, workspace access, response caching, backup validation and installer handling. The loopback guard checks the authority, origin and bearer before dispatch. The companion disables camera, microphone, location and payments. Integration tests exercise denied access, stale writes and cross-workspace isolation.

The cloud API now limits request bodies and traffic, omits the server banner, disables caching and MIME sniffing and exposes OpenAPI only in development. See [API limits](API_DOCUMENTATION.md). Rate counters are local to one process. Validate trusted proxy addresses and shared limits in staging. Avoid logging request bodies, activation codes, session URLs or mail. Rotate a compromised credential, revoke affected sessions and check the audit history. Isolate suspect devices before restoring verified copies.

The [release review](READINESS.md) lists residual risks. The local checks do not establish publisher identity or replace an independent assessment.

## Phase 4 development boundary

See the [local cloud guide](CLOUD.md). Authentication tokens stay in memory. Do not use real accounts in development. Local pickup mail, unencrypted offline workspaces and snapshots require a trusted OS account. Cloud revocation blocks subsequent API access and cannot erase downloaded copies. The following controls describe the offline client.

## Phase 3 status

The [command allowlist](API_DOCUMENTATION.md) excludes arbitrary SQL, shell commands and paths. Rust validates business transitions and controls snapshot paths. Windows account access protects the unencrypted database and backups. Protect exports, including any synchronized by Windows.

Browser mode binds to a random loopback port. Each launch generates a bearer credential delivered via the URL fragment. The frontend clears the fragment and uses session storage. Keep launch URLs private. Browser extensions and local processes with access to the session can be a risk. Close the console to revoke access. No LAN access, user accounts, encryption or cloud sync. Keep development port 1420 local and never load remote content in the privileged shell.

Restore only trusted snapshots. The validator checks the schema, integrity, foreign keys, profile, balances and recalculated document totals. A fingerprint identifies file changes between review and confirmation. It does not authenticate the creator. Safety copies stay in the default local backups directory even if the schedule uses Documents.

Assets include identity data, invoices, receipts, numbering, backups and signing credentials. Treat the webview, imported files and remote messages as untrusted. A local OS administrator can modify local files. An audit table alone cannot prove tamper resistance.

| Threat | Planned control and test |
| --- | --- |
| Script injection or excessive IPC access | Bundle local assets, escape document fields, block remote navigation and inline scripts. Restrict [Tauri capabilities](https://v2.tauri.app/security/capabilities/) to named windows and commands. Test hostile text and unauthorized calls. |
| Wrong business or forged totals | Resolve native scope, validate IDs, sizes and revisions, recompute totals, bind SQL parameters and enforce composite keys. Try cross-business IDs directly. |
| Lost device or leaked diagnostics | Store files under per-user application data with restricted permissions. Log operation metadata only. Evaluate database and backup encryption, key recovery and OS credential storage before commercial use. |
| Malicious imports or restore | Bound size and dimensions, decode allowlisted images, reject unexpected schema and invalid references, neutralize spreadsheet formulas on export. Restore only after staged checks and confirmation. |
| Compromised cloud account | Require HTTPS, verified email, rate limits, short-lived credentials, secure reset and server-side membership checks. Test Owner, Administrator, Accountant, Staff and Viewer for every route. Deny by default. |
| Malicious updates | Isolate signing credentials, sign artifacts, verify updates before installation and reject altered packages. |

Do not commit secrets, production databases or customer fixtures. Use synthetic examples. Before external testing designate a private vulnerability contact and define incident response, key rotation and recovery procedures.
