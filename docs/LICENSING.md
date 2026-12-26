# Plans, activation and recovery

The development build starts on Starter. Open **License** from the sidebar. This page is available before business setup. The browser launcher and the desktop application share a seat under the same Windows account. A separate Windows profile counts as another installation.

| Plan | Included features | Development seats |
| --- | --- | --- |
| Starter | Offline setup, contacts, catalog, quotations, invoices, payments, Modern PDFs, invoice summary, collections, receivables, manual backups, restore and data exports | No activation |
| Professional | Starter plus Classic, Minimal and Corporate layouts, all eight reports, bulk CSV imports and hourly, daily or weekly backup | 2 |
| Business | Professional plus cloud publication, workspace membership management, audit views and cloud revision history | 5 |

The seat counts and intervals are development defaults. There is no billing or payment gateway. All plans retain export of existing records. Cloud membership is still required to retrieve a workspace, including after license expiry.

## Activate, refresh or transfer

1. Start Docker Desktop and [the local service](CLOUD.md). Use the connected app instead of the port 1420 UI preview.
2. Open License. Enter the private activation code and a recognizable device name. Select Activate or refresh. Keep the code somewhere protected. The app stores the signed receipt and installation ID separately from the business database.
3. To transfer a seat, re-enter the code, choose Manage devices, verify the label and short ID, then Release seat. Activate the other installation with the same code. Refreshing an existing installation does not consume an extra seat. When switching subscriptions, release the previous seat first.
4. The online service checks expiration, cancellation and the current seat on each protected cloud operation. The local receipt is valid for up to 30 days or until subscription expiry, whichever comes first. Refresh manually before that date. Seven additional days of grace cover local premium tools. Revoking a remote device cannot invalidate a disconnected copy immediately.
5. When the grace period ends, Starter stays available. The automatic backup timer pauses. Create manual backups in Settings. Existing document layouts remain printable, local directories can be exported and authorized members can download existing cloud records. Reactivating re-enables eligible features. Subscription state does not replace Windows account security.

## Issuer operations

Only a trusted operator with database access should run the issuer. Developer activation is local to this checkout. Source control includes the P-256 public key only. A clone without the local private key can build and use Starter. For an independent development issuer, use a fresh key pair and rebuild both clients with the corresponding public key. Never replace an existing issuer during an upgrade.

From the checkout root configure ConnectionStrings__Cloud for the chosen PostgreSQL database. Build the Release API first. LicenseKeyPath defaults to .cloud-local/keys/issuer.pem relative to the working directory. The following commands are operator examples. Use separate file names for different licenses and do not put activation codes in Git or chat.

```powershell
$dll = 'apps/cloud-api/src/Enavue.Api/bin/Release/net10.0/Enavue.Api.dll'
# For a new issuer only, with a new private-key path
dotnet $dll issuer init apps/desktop/src-tauri/issuer.pub
dotnet $dll issuer issue Professional 30 .cloud-local/professional.txt
dotnet $dll issuer issue Business 30 .cloud-local/business.txt
# Use the subscription UUID printed by issue
dotnet $dll issuer renew <subscription-id> 30
dotnet $dll issuer cancel <subscription-id>
```

The manual provider stores a hash of each random activation code. Treat the code as an administrator credential for its device list. PostgreSQL serializes allocations for a given code. Receipts bind installation and grant UUIDs, plan and timestamps. Private issuer material, Windows signing keys and HTTPS keys must remain separate. Use a managed signer and a real subscription provider before selling subscriptions. The development issuer on this PC is not suitable for distribution to customers.

## Technical limits

Entitlements are per installation. Shared Windows accounts share rights. Membership authorization applies independently on the server. The UI controls templates, reporting and audit presentation. Native checks additionally protect bulk import, scheduled backups and publication. These controls do not prevent a local administrator from modifying a development build or its stored state. A new activation needs the configured HTTPS service. An offline transfer from another device takes effect locally at the next validity deadline.

## Candidate packaging

The manual Windows candidate workflow builds an unsigned NSIS installer plus portable desktop and browser files. The browser executable must retain the Enavue Browser prefix. The desktop shortcut also offers Open browser. WebView2 is a prerequisite. Verify the SHA-256 manifest before distributing artifacts internally. The checksum confirms file integrity, not publisher identity. Installer execution, upgrade and rollback need an isolated Windows environment in Phase 6. Do not publish unsigned builds as commercial releases.
