# Product requirements

A freelancer needs to quote a job and invoice it once approved. A shop needs to record cash against an invoice even during an outage. An accountant needs to explain the balance after a correction. Start with a single operator and a single business per local file. No stock ledger, payment processing or required account.

## Functional acceptance criteria

| ID | Offline MVP | Observable result |
| --- | --- | --- |
| F1 | Set up a business | Save name, logo, address, contacts, tax ID, currency, date format, series, default tax label and rate, financial year and payment instructions. Restart offline and reopen the same business. |
| F2 | Maintain customers | Search, page, create, edit and archive. Capture billing and shipping addresses, contacts, tax ID and notes. Warn about matching contact details. Show historical payments and balance after archive. |
| F3 | Maintain products and services | Search by name or SKU, filter category and activity, edit description, unit, price and default tax. Inactive choices disappear from new lines. |
| F4 | Quote | Draft, duplicate, send manually by marking sent, accept or reject. Derive expiry after validity ends. Convert an accepted quote into one linked invoice draft, retaining terms, lines and pricing. |
| F5 | Invoice | Draft, preview, duplicate and issue with a unique number. Support fractional quantities, fixed or percentage discounts per line and document, taxes, extra charges, notes and terms. Preserve issued snapshots. Require reason and confirmation to void. |
| F6 | Collect | Record full or partial payment with date, method, reference and notes. Show receipt, history and balance. Reverse with a reason while retaining the original. |
| F7 | Deliver | Preview, print and export a standard A4 quotation, invoice or receipt to PDF offline. Repeat table headers on page breaks. Verify totals and logo match preview. |

## Non-functional acceptance criteria

- **Reliability** — F1–F7 pass on a disconnected Windows machine after installation. Forced shutdown during a write leaves the previous state or the complete new state. Failed migrations leave a recoverable original.
- **Accuracy** — money uses integer minor units. Implement the [calculation rules](DECISIONS.md) once per runtime with common test vectors. No mixed-currency totals.
- **Usability** — keyboard access, visible focus, field errors and light/dark themes. Proposed test targets are 1280×720 at 100% and 1920×1080 at 150% scaling.
- **Performance** — proposed targets on a documented 8 GB SSD test PC are cold launch within 4 seconds and indexed page searches under 300 ms at p95 with 10,000 customers. Measure before making claims.
- **Privacy** — enforce business scope in native commands. Never include customer details in diagnostic logs. See [threats](SECURITY.md).
- **Localization** — English first. Support PKR, USD, EUR, GBP, AED and SAR. Keep labels and document terminology in resources, use logical layout properties for future RTL, and store local calendar dates independently of display formats.

## Beyond MVP

Phase 3 adds date-filtered dashboard and reporting, CSV exchange, Excel export, manual and scheduled backups, restore, preferences and Modern, Classic, Minimal and Corporate templates. Require tested recovery before commercial distribution. Phases 4–5 add accounts, roles, optional synchronization and commercial controls. No jurisdiction-specific tax or legal compliance is assumed.
