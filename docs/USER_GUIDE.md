# Using Enavue Invoicing 0.13.0

## Owner password and recovery

1. Sign in as **owner** and open **Settings → Password & recovery** after business setup. Verify the current password and select **Generate recovery code**.
2. Store the code separately in a password manager or secure offline location. Re-enter it and select **Enable recovery**. Generating a replacement leaves the old code working until confirmation. You can disable recovery from the same screen.
3. If locked out, select **Forgot owner password?** on this computer. Enter the previously confirmed code and a new password. For a planned password change, use **Change password and rotate key** in Settings and verify your current password.
4. Save edits and close other windows before either operation. Both replace the live key, invalidate sessions and clear the recovery code. Sign in with the new password. Generate a fresh code and verify a new encrypted backup. Open **Local accounts → Edit access** for each staff member and assign a new password. Names, roles and suspensions remain in place.

The code is for the current local workspace and requires its original account metadata. It cannot open exported backups or replace disaster recovery. Keep older passwords for older backups, including the safety snapshot made before rotation. A separately protected backup uses its own passphrase. If both the password and confirmed recovery code are lost, recover from a backup you can still unlock.

See [plans, device activation and offline access](LICENSING.md) for feature availability. Starter is the default.

See [Cloud sync](CLOUD.md) for registration, membership, uploads and conflict review.

## Business management

Select your business name or **Settings** to see the saved business overview. The setup wizard runs only when creating a workspace. Owners and Administrators can open **Business details**, **Contact & branding** or **Invoice defaults** directly. Use **Save changes** to return to the overview. The owner also has **Backup & restore** and **Local accounts**.

Use **Activity history** to search for a username, action or record ID. This device records new local sign-ins, account changes, business profile saves, sales operations and manual backup actions from version 0.12.0 onward. Times use your local time zone. Historical changes have no retroactive attribution. Automated jobs and cloud operations are outside this local history.

## Local accounts

After business setup, sign in as **owner** and open **Settings → Local accounts**. Choose a username, a role and a unique password. Confirm the owner password when creating an account or changing its password or role. Give the user only their own credentials. Lock the workspace and enter the new username and password to switch users.

| Role | Allowed actions |
| --- | --- |
| Viewer | View all records, print and export |
| Staff or Sales | Viewer actions plus customers, items, estimates and invoice creation and issue |
| Accountant | Sales actions plus payments, reversals, voids and imports where licensed |
| Administrator | Accountant actions plus business settings, automation and activity history |
| Owner | All actions including settings, accounts, backups, automation, licensing and sync |

Use **Suspend** to temporarily prevent sign-in. **Resume** permits a fresh login. Non-owner users can select **My password** in the header and enter their current and new passwords. Changing the password requires signing in again. Five failed login or password-change attempts within one minute pause further attempts for that account until the count drops.

To change a role or reset a password, edit the account and set a new password. Remove an account to revoke access. Both launchers check for account changes on subsequent requests. Local accounts stay on this computer and are separate from cloud membership. Keep the owner password for recovery and recreate staff accounts on a fresh installation. Only grant access to people you trust with the entire workspace. Anyone with access to local files can copy them.

## Workspace login

1. Close older desktop versions and browser consoles. Keep a verified backup stored separately. Open **one** 0.12.0 launcher. The temporary demo uses disposable sample data and skips sign-in.
2. If already encrypted, sign in as **owner** with your current workspace password. For an unencrypted workspace, enter and confirm a unique workspace password of at least 12 characters. Save it in a password manager. Select **Encrypt and open**. A supported existing workspace gets an encrypted recovery copy in the local backups folder before replacement. Until setup finishes, your original database remains unencrypted.
3. Open the other launcher and use the same password. A local password is independent of cloud authentication. It cannot be reset by email. Anyone with the password and a copy of the database can access it.
4. Save changes and select **Lock** in each window before leaving. Each launcher locks independently after 15 minutes without interaction. Unsaved edits can be lost. Browser refresh requires unlocking again. Close the browser console to end its session.

The encrypted workspace is limited to 64 MiB. Do not open it in an older app, edit it using SQLite utilities, or move storage while running. If setup stops, close any older app and resolve outstanding SQLite recovery before retrying. Never delete journal files manually. If you lose the login password without an enabled recovery code, recovery requires a backup whose passphrase you know. Preserve the original folder and use a fresh installation for recovery.

## Shared local storage on Windows

For a fresh profile in a private checkout on a fixed NTFS drive, close both clients and run `./infrastructure/configure-storage.ps1` from PowerShell. The script stops if existing storage is found. Preserve existing records separately before any manual migration. It restricts access to the Windows user, administrators and SYSTEM, writes a per-user path in `%LOCALAPPDATA%\com.enavue.invoicing.storage` and links the old local app folder to the new directory for compatibility.

Both launchers use the checkout's `data` folder for the database and settings, `data/backups` for snapshots and downloaded cloud archives, and `data/exports` for spreadsheets, calendars and desktop PDF exports. The Documents backup option uses `data/backups/Documents`. Browser Print uses the system dialog. Select the export folder yourself when printing to PDF. Browser session data and optional cloud services stay separate.

Keep this folder private. Git ignores it, so deleting the checkout or cleaning ignored files can destroy your records. Keep verified copies on a separate drive. If storage is unavailable, reconnect the drive before restarting. Use both launchers from the same Windows account.

## Automatic offsite copies

Open **Settings → Backup & restore → Offsite encrypted backups** in either launcher. Both use the same schedule. This copies the encrypted workspace without saving your password. The local snapshot schedule is separate.

1. For OneDrive, sign in to the Windows sync app and confirm the correct account and folder. For an external disk, run `./infrastructure/pair-backup-drive.ps1` in PowerShell from the extracted portable package. Enter the external drive letter. The script refuses another partition on the workspace disk.
2. Choose **Refresh destinations**, check the folder, select the destination and choose Hourly, Daily or Weekly. Select **Save offsite schedule**. This starts the first copy. The launchers check every minute while running, even when locked. Missed runs catch up after launch. No background service runs after both launchers close.
3. Check **Last destination copy**. **Local checkpoint only** leaves a rolling file in `backups/Enavue-pending.enavue` on the workspace disk. A disconnected target retries with the latest workspace. Intermediate changes can be superseded. The previous external copies are kept. Monitor free space and maintain your own retention policy.
4. **Run saved plan now** verifies the saved destination. Identical files are skipped. Changed workspaces create new files under **Enavue Backups**. Check OneDrive itself for successful remote upload.
5. To restore, copy the chosen Enavue-offsite file into the local backup folder displayed in Settings. Refresh the list and validate it with the workspace password in use at backup time. Review the business and document counts before confirming restore. Test disaster recovery on an isolated installation.

## Encrypted backups

1. Save your edits. Open Settings and find **Encrypted backup** under Backup & restore. Enter a unique passphrase of at least 12 characters twice and select **Create encrypted backup**.
2. Wait for verification. Copy the resulting `.enavue` file to separate storage. Keep the passphrase separately in a password manager. There is no password reset for these files.
3. To recover, put the file in the backup folder shown, refresh the list, choose it under **Saved backups**, enter the passphrase and select **Validate backup**. Confirm the business and document count. Close other windows before typing RESTORE. Restoring replaces current records. Existing businesses get a standard local safety copy.

**Create backup**, scheduled backups and restore safety copies use the workspace password. Their filenames start with Enavue-workspace-. **Create encrypted backup** lets you choose an independent passphrase. Keep one of these copies off the PC. Legacy SQLite copies, exported documents, downloaded cloud archives, device licensing and backup preferences are outside workspace encryption.

## Try a temporary business

Open Start Temporary Demo.cmd or run the executable with `--demo --browser`. Keep the desktop open. The demo starts with PKR 92,000 outstanding. Record a payment on INV-00010 and check the balance in the other window. Review the overdue INV-00009 under Automation. Select Analyze invoices to compare the sample records.

Each launch creates a different temporary folder. The app discards the folder after normal desktop exit. Close the browser tab as well. Downloads, calendar imports, externally shared records and files left after a crash can persist. Use only sample data. Cloud sync, licensing and backup settings are unavailable in this mode.

## Send your first invoice

1. Set up the business name and currency. Check the currency before adding items or documents, which lock that choice.
2. From Dashboard, select **Create first customer**. Save the billing name and contact details. You can skip the catalog and type the work directly on the invoice.
3. Select **Start a draft**. Choose the customer, enter the price and quantity and check tax, discounts and due date. Save the draft. If you close the app, choose **Review draft** on Dashboard or find the document in Invoices.
4. Check the preview and issue once. Wait for the invoice number before printing or saving a PDF. Share the file yourself. The guide closes automatically after the first numbered invoice.
5. Record the amount actually received. Check the remaining balance in Payments and the invoice preview. Reverse an incorrect receipt with a reason before recording its replacement.
6. Make a backup and store a copy separately. Test recovery using synthetic records before relying on it.

## Open the same business in both windows

Double-click Enavue Browser 0.12.0.exe or choose Open browser in the desktop app. Keep the console open while working. The launcher picks a fresh local address each time. Reopen the launcher if the session ends. Avoid bookmarking or sharing session links. Port 1420 is a development preview.

With default storage both windows use %LOCALAPPDATA%\com.enavue.invoicing\workspace.sqlite3 on this PC. Visible windows check for changes every four seconds and on focus. While editing, finish or cancel your changes to refresh. If another window saved first, review its changes before reapplying your edit. After a lost connection, check existing records before repeating a payment.

## Review activity and back up

Choose a period on Dashboard or Reports. Invoiced and collected amounts reflect activity within the period, including negative entries for voids and reversals. Outstanding balances reflect the end date. Choose a report and export CSV or Excel. In the browser, use the print dialog to save a PDF.

Use Closing status in Invoice summary, Receivables or Overdue for payment status at the end of the selected period. The Event filter separates issues from voids and payments from reversals. Exports use the filtered rows.

## Schedule and restore backups

1. In Settings, select Local or Documents, optionally enter a subfolder and choose Off, Hourly, Daily or Weekly. Save backup preferences. Enabling a schedule takes a copy immediately. The timer checks every minute while a client is unlocked. Missed runs catch up on the next timer check after login.
2. Create backup takes a manual snapshot of saved records. Check the verified path. Copies are retained until you remove them yourself. Protect the readable database, exports and backups. On default storage, Documents may be synced by Windows. Keep a separate protected copy off this PC.
3. Save edits and close other windows. To use an external snapshot, copy the original Enavue-*.enavue or legacy Enavue-*.sqlite3 file into the folder shown and refresh the list. Use only trusted Enavue backups. Choose a backup and select Validate backup. Review the business, document count and payment count.
4. Restoring replaces the current records. Type RESTORE and select Restore workspace only if you intend to replace those records. Existing workspaces require the same business ID. Enavue takes a safety copy in the default Local folder before replacement. Keep the window open until the result appears, then reopen the workspace. If validation expires because records changed, review the latest records and validate again.
5. To undo a restore, choose Local with no subfolder, save the location and validate the safety copy. Numbering remains above previously issued numbers on this PC. On a fresh installation use Recover a previous workspace before creating a new business. Only schema v2 snapshots are supported here. The backup plan stays on this device.

## Choose a document design

Open Settings > Templates & printing. Choose Modern, Classic, Minimal or Corporate, a brand color, Standard or Compact spacing and Color or Monochrome. Save changes. New and resaved drafts capture these choices. On a quote, invoice or receipt, open Print preview to try other settings for this print or PDF. Reset preview returns to the saved design. Use A4 paper.

## Import customers and catalog items

Open Import & export on Customers or Products & Services. Download Sample CSV and preserve every heading. Save UTF-8 comma-separated text. Quote fields with commas or newlines and double any embedded quotes. Use archived 0 for active or 1 for inactive. Products require Product or Service, unit, decimal price and tax percentage from 0 to 100. Use a period for decimals.

Select a CSV, review the count and first names, then confirm import. Each batch adds up to 500 new records within the 1 MB request limit. Split larger sets. Fix duplicate customer names or emails, repeated SKUs and duplicate item names without a SKU. Archived records count. One invalid row cancels the batch. CSV and Excel exports include the entire directory. Excel workbooks are export-only.

## Set up your business

1. [Launch the Windows build](../README.md). Enter a business name and choose the currency. Continue to contact details, optional PNG or JPEG logo, invoice prefix, starting number, tax defaults, financial year, date format, instructions and terms.
2. Create the workspace. To revise defaults later, open Settings and select Next to reach each group. Save changes there. Currency locks after the first catalog item or draft. A starting number can advance an existing prefix, never rewind it.
3. Press Ctrl+K to search pages. Use the header icons for theme and sidebar width.

## Quote, bill and collect

- Open Customers → New customer. Save billing and shipping details. Search by name or contact. Open a row to review balances or archive the customer. Products & Services supports products and services, SKU, category and active status. Leave SKU empty if unused.
- Open Quotations → New quotation. Select a customer, enter dates and add catalog or custom lines. Use up to three decimals for quantity and two for prices and rates. Tax applies after discounts. Additional charges are untaxed. Save draft & preview.
- Export or print to deliver outside the app. Mark sent records the event locally. Record the customer's decision. Accept → Convert to invoice creates a single linked draft due in 30 days. Edit the draft to change dates. You can also start directly in Invoices.
- Review before selecting Issue invoice. The number is allocated then. Issued contents cannot be edited. To correct a mistake reverse active payments with reasons, void with a reason, duplicate, edit and issue a replacement.
- Record payment on an issued invoice. Enter the actual amount received, date, method and reference. This records money received outside the application. Open Payments to review receipts. Reverse payment retains the original and restores the outstanding amount.
- Without managed storage, desktop Export PDF saves to the Windows Documents folder under Enavue with a unique filename. The exact path appears after success. Print opens the system dialog. Protect these files like the database, particularly when Windows redirects Documents to a cloud folder.

If another window saves first, reopen the page and review the latest records before re-entering edits. A second window cannot silently overwrite an older revision.

## Proposed screens and workflows

The complete onboarding wizard and business workflows below are planned.

First launch opens Business details → Currency and tax → Numbering and payment instructions → Review. Validate each step, show a sample formatted number and total, then save atomically. Cancel leaves setup available on restart.

Use a navy sidebar, neutral workspace and Lucide icons with text. Keep a global search field (Ctrl+K), business name and primary action in the header. Ctrl+S saves drafts, never issues documents. Escape closes a dialog and restores focus. Confirm before abandoning changes. Show loading, empty, retryable error and populated states separately. Hide unavailable modules in shipped builds.

| Sidebar destination | Main area and primary action |
| --- | --- |
| Dashboard | Date range, invoiced, collected, outstanding, overdue, customer and quote counts, monthly trends, recent activity and aging. Drill through to filtered records. Start a new invoice. |
| Customers | Searchable table with active/archive filter, contact, balance and last payment. Open profile for edit, history or new invoice. |
| Products & Services | Filter catalog by category and activity. Add item, edit unit pricing and tax, or deactivate. |
| Quotations | Filter status and expiry. Editor shows customer, validity, lines, discounts, charges, tax and terms. Review before conversion. |
| Invoices | MVP home. Filter lifecycle, payment and overdue independently. Show customer, number, due date, total and balance. Draft editor becomes read-only after issue. |
| Payments | Select an issued invoice, show remaining amount, choose Cash, Bank transfer, Cheque, Card, Mobile wallet or Other. Review receipt or reverse from history. |
| Reports | Filter dates and status for invoices, collections, receivables, customers, items, trends, overdue and tax. Export the filtered result. |
| Settings | Profile and defaults first. Add appearance, print templates, recovery, licensing and sync when supported. |

## Walkthrough for acceptance

1. Use a synthetic PKR business. Add a customer and quote two hours at 1,000 each with no tax. Mark sent, accept and convert.
2. Preview the 2,000 draft, issue it and export the PDF. Editing the customer's address must leave this PDF's billing address unchanged.
3. Record 750 cash. Show 2,000 invoiced, 750 collected and 1,250 outstanding. After the due date show overdue alongside partially paid.
4. Reverse the entry with a reason. History retains both events and the remaining balance returns to 2,000. A second reversal must fail.
