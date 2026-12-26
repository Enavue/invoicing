# Automation in desktop and browser

Open **Automation** in the same Windows account as your business. You can use reminders and calendar files without Python, an internet connection or Docker.

## Follow up on payments

The dashboard shows a reminder when at least one issued invoice has a positive balance on or after its due date. The list refreshes on local record changes, focus and the next date check while the app is open. A partial payment reduces the draft amount. Paid, voided and draft invoices leave the list. Reversing a payment can bring an invoice back.

Expand a row to select the text for copying. Check the balance again before sending it yourself. Choose **Include upcoming payments** and **Calendar file** to import an all-day review alarm in your calendar before the due date. Calendar imports are snapshots. Delete the event if the invoice is paid early. Enavue does not run a mail sender or schedule background work when closed.

## Read an invoice

Use **Read a document** with a single-page PDF or a PNG or JPEG up to 4 MB. Images must be at most 12 megapixels. Use only trusted files. Processing takes place on this PC. PDF text is read directly where available. Scanned pages and photos use RapidOCR. The preview shows detected text, an invoice or quotation reference and a possible total.

**Review as new draft** opens an editable invoice for an active customer. It suggests a single line with zero additional tax only when the total has the workspace currency. Unknown amounts or missing currency require manual entry. A conflicting currency blocks the transfer. Check for duplicates, decimal separators, tax, dates and customer details before saving. No customer or document is created automatically.

## Compare invoices

Choose **Analyze invoices** after issuing at least eight invoices. An Isolation Forest compares totals, unpaid shares and days overdue across the latest 5,000 issued invoices. Open any of up to five flagged records to check it. A flag is a statistical difference, and cannot establish fraud, predict payment or change an invoice.

## Local dependencies

Install Python 3.11 for the current Windows user in its default location. From the source folder run

```powershell
$python = "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"
& $python -m pip install -r apps/assistant/requirements.txt
& $python -B -m unittest discover -s apps/assistant -v
```

The Rust app launches a short-lived Python process with its embedded script. It passes one request on standard input, limits output and stops it after 70 seconds. No Python HTTP server is needed. The Windows installer and portable binaries require separate installation of Python packages for these features.

## Local n8n review

For a disposable synthetic demo, start Docker Desktop and run **Start Enavue Review.cmd** from the source folder. Wait for the workflow to activate before selecting **Send to local n8n**. Check the [workflow](../infrastructure/enavue-review.json) first. It runs on loopback port 15678 and returns a review task. No customer email, name or document image is included. Only the event identifier, invoice number, due date, currency and outstanding minor units are passed. The event ID combines the invoice ID, local day and balance.

Only use a trusted single-user computer. This local demo has no webhook authentication. Keep it off shared networks. Confirm the intended listener is running. If confirmation fails, check execution history before retrying. Acknowledgements last for the current view. Deduplicate by event ID before attaching other actions. No external action is configured. Stop the demo with Ctrl+C. Its history disappears when the container exits.

For an existing local instance, import the inactive workflow and publish it at `http://127.0.0.1:15678/webhook/enavue-review`. The application sends no requests until you confirm. Run worker tests with `ENAVUE_N8N_TEST=1` for a synthetic handoff. Set `ENAVUE_ASSISTANT_TEST=1` for the Edge and WebView2 integration tests when the dependencies and review workflow are available.
