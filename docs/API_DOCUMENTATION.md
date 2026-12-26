# Interface plan

## Local interfaces

The desktop main window uses Tauri commands. Browser mode accepts POST /api with JSON { "command": "ledger", "args": {} } or other supported commands below. The launcher supplies the session credential. Requests require the matching Host, Origin, application/json and Authorization bearer header. The request body limit is 20 MB for sync, with separate operation limits.

| Command | Input | Result |
| --- | --- | --- |
| read_workspace | None | Profile or null |
| save_workspace | name, currency, revision, optional settings | Updated profile with incremented revision |
| ledger | None | Consistent local snapshot, profile revision, audit version and local calendar day |
| estimate | pricing with decimal strings | Native integer totals and allocations |
| post | operation UUID, version, action and data | Target UUID after commit |
| revision | None | Profile and ledger versions and local day |
| backup | None | Verified SQLite snapshot path |
| sync_workspace | link, status, export, ack, conflict or pull | Device cursor, ledger or safety path |
| recovery | input.action status, configure, inspect or restore | Machine plan and file list, checked preview or safety path |
| open_browser | Desktop only | Starts a local browser session |
| export_pdf | Desktop only | New PDF path after WebView2 completes |

See [native handlers](../apps/desktop/src-tauri/src/sales.rs) and [UI types](../apps/desktop/src/sales.ts). Post actions are Customer, Item, Draft, Send, Accept, Reject, Convert, Issue, Void, Payment and Reverse. The business comes from the single local file. Writes serialize under an immediate transaction. An exact operation replay returns the prior ID. Changed payloads with a reused UUID and stale versions fail. The profile uses separate optimistic revision checks. Direct PDF export currently targets Windows.

Import is a post action with data.kind Customer or Item and data.records containing up to 500 new rows. The existing operation ID and stale version checks apply to the whole transaction. Recovery accepts a base of Local or Documents and an optional subfolder. Inspect returns a preview tied to the file fingerprint, workspace revision and plan. Restore requires that preview and the explicit RESTORE confirmation.

## Future interfaces

| Proposed Tauri command | Required inputs | Result |
| --- | --- | --- |
| setup_business | profile, settings, operation ID | scoped business ID |
| save_customer / save_item | fields, optional ID and expected revision | saved record and revision |
| list_invoices | filters, bounded page size, cursor | rows and next cursor |
| save_draft | kind, dates, customer ID, lines, options, revision for edits | recalculated document |
| convert_quote | accepted quote ID and revision | linked draft ID |
| issue_invoice | draft ID and revision | issued snapshot and number |
| record_payment | invoice ID and revision, minor amount string, date, method | receipt and new balance |
| reverse_payment / void_invoice | target ID, revision, reason | audit reference and resulting state |
| export_pdf | document ID and approved destination | confirmed output or explicit cancellation |

Every mutation includes an operation ID. Bind it to business, command and request digest. A retry of the same operation returns its prior result. Reject different input for a reused ID. Resolve business from native session. Serialize IDs, minor units and dates as strings. Use tagged success data or a stable error code, safe field messages and correlation ID. Distinguish validation, conflict, forbidden, I/O and cancellation. Never return raw SQL or stack traces.

## Phase 4 HTTPS API

Development exposes /openapi/v1.json. The HTTPS API caps request bodies at 20,000,000 bytes and limits each source IP to 240 requests per minute, with a shared 30 per minute limit for account and license routes. On 429 wait for the next window. Review server state before retrying writes. Under /api/v1, POST account/{action} supports register, verify, login, forgot and reset with email, password and code as applicable. Send the returned session in the Authorization bearer header. POST logout invalidates the session. GET spaces returns memberships. POST spaces/{id}/members accepts email and role including Remove. GET spaces/{id}?after=N returns the latest newer version or 204. POST spaces/{id} takes device, operation, expected and data. The first accepted snapshot establishes ownership. Read the [wire format and conflict policy](CLOUD.md). Validate device registration, idempotency and expected versions. Use HTTP 409 for conflicting versions and structured problem details. No cloud dependency during startup.

## Phase 5 licenses and revision export

The local entitlement command accepts status, install with a signed token, or clear. It returns a device UUID, tier, status and any validity dates. The signed online grant is sensitive and must never be logged.

The HTTPS API exposes POST /api/v1/license/activate, devices and release under the same license prefix. Send code, installation UUID and a device label of up to 60 characters. The code is a bearer secret. Repeat activation renews the same installation. Exceeding capacity returns 409. The online service validates X-Enavue-License in addition to the account session for cloud publication, membership grants and GET /api/v1/spaces/{id}/history. Authorized members can export a stored revision from GET /api/v1/spaces/{id}/backup/{version} after expiry. Membership removal remains available to owners.
