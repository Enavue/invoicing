import { useState } from "react";
import { Link } from "react-router";
import { Bell, ScanText, ChartNoAxesCombined } from "lucide-react";
import { invoke } from "./transport";
import {
  balance,
  money,
  message,
  documentView,
  type Actions,
  type Doc,
} from "./sales";
import "./automation.css";

export function reminders(docs: Doc[], today: string) {
  return docs
    .filter((d) => d.kind === "Invoice" && balance(d) > 0 && d.due <= today)
    .sort((a, b) => a.due.localeCompare(b.due));
}
export function ReminderNotice({ a }: { a: Actions }) {
  const due = reminders(a.data.documents, a.data.today);
  if (!due.length) return null;
  return (
    <Link className="follow" to="/automation">
      <Bell size={17} />
      {due.length} payment {due.length === 1 ? "reminder" : "reminders"} ready ·
      Review balances
    </Link>
  );
}
export function calendar(d: Doc) {
  const stamp =
    new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Enavue//Follow up//EN",
    "BEGIN:VEVENT",
    "UID:" + d.id.replace(/[^a-z0-9-]/gi, "") + "@enavue.local",
    "DTSTAMP:" + stamp,
    "DTSTART;VALUE=DATE:" + d.due.replaceAll("-", ""),
    "SUMMARY:Review " + d.number?.replace(/[^a-z0-9_-]/gi, ""),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:Check outstanding balance",
    "TRIGGER:PT0S",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
function schedule(d: Doc) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([calendar(d)], { type: "text/calendar" }),
  );
  link.download = "payment-review.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
export function draftPrice(
  amount: string,
  detected: string,
  workspace: string,
) {
  return detected && detected === workspace && amount ? amount : "0";
}
type Scan = {
  amount: string;
  currency: string;
  text: string;
  reference: string;
  mode: string;
};
type Analysis = { review: string[]; count: number };
async function run<T>(input: object) {
  const result = await invoke<T & { error?: string }>("automation", { input });
  if (result.error) throw result.error;
  return result;
}
function encoded(file: File) {
  if (!file.size || file.size > 4000000) throw "Select a file up to 4 MB.";
  return new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => fail("Unable to open file.");
    r.readAsDataURL(file);
  });
}
export function Automation({ a }: { a: Actions }) {
  const { data, profile, go } = a;
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [scan, setScan] = useState<Scan>(),
    [analysis, setAnalysis] = useState<Analysis>(),
    [sent, setSent] = useState<string[]>([]),
    [show, setShow] = useState(false);
  const due = reminders(data.documents, data.today);
  const open = data.documents
    .filter((d) => balance(d) > 0)
    .sort((a, b) => a.due.localeCompare(b.due));
  const total = due.reduce((s, d) => s + BigInt(balance(d)), 0n);
  const currency = profile.currency;
  const mismatch = scan?.currency && scan.currency !== currency;
  async function task(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="automation">
      <section className="panel">
        <div className="autoRow">
          <h2>
            <Bell size={18} /> Payment reminders
          </h2>
          <strong>{money(total, currency)} due</strong>
        </div>
        <p>
          Drafts update automatically from outstanding invoices. Review before
          sharing. No email is sent.
        </p>
        <label className="autoCheck">
          <input
            type="checkbox"
            checked={show}
            onChange={(e) => setShow(e.target.checked)}
          />{" "}
          Include upcoming payments
        </label>
        {!(show ? open : due).length && <p>No payments need attention.</p>}
        {(show ? open : due).map((d) => {
          const amount = balance(d),
            key = d.id + amount + data.today;
          const text =
            "Hello " +
            d.header.name +
            ",\n\nA reminder that " +
            money(amount, currency) +
            " remains on invoice " +
            d.number +
            ", due " +
            d.due +
            ". If you have already paid, please disregard this message.\n\nThank you,\n" +
            profile.name;
          return (
            <details key={key}>
              <summary>
                {d.number} · {d.header.name} · {money(amount, currency)} ·{" "}
                {d.due < data.today
                  ? "Overdue"
                  : d.due === data.today
                    ? "Due today"
                    : "Upcoming"}{" "}
                · {d.due}
              </summary>
              <textarea
                readOnly
                aria-label="Reminder draft"
                value={text}
                onFocus={(e) => e.target.select()}
              />
              <div className="autoRow">
                <button onClick={() => go(documentView(d.id))}>
                  Open invoice
                </button>
                <button onClick={() => schedule(d)}>Calendar file</button>
                {d.due <= data.today && (
                  <button
                    disabled={!!busy || sent.includes(key)}
                    onClick={() => {
                      if (
                        confirm(
                          "Send invoice number, ID, due date, currency and balance to local n8n for review?",
                        )
                      )
                        void task("Sending", async () => {
                          const result = await run<{ accepted: boolean }>({
                            action: "handoff",
                            id: d.id,
                            balance: amount,
                          });
                          if (!result.accepted)
                            throw "Review was not confirmed.";
                          setSent((s) => [...s, key]);
                        });
                    }}
                  >
                    {sent.includes(key)
                      ? "Accepted by n8n"
                      : "Send to local n8n"}
                  </button>
                )}
              </div>
            </details>
          );
        })}
      </section>
      {busy && <p role="status">{busy}…</p>}
      {error && <p role="alert">{error}</p>}
      <div className="autoGrid">
        <section className="panel">
          <h2>
            <ScanText size={18} /> Read a document
          </h2>
          <p>
            One PDF page, PNG or JPEG up to 4 MB. Text and image recognition run
            on this PC.
          </p>
          <input
            type="file"
            aria-label="Read invoice file"
            accept=".pdf,.jpg,.jpeg,.png"
            disabled={!!busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setScan(undefined);
              void task("Reading document", async () =>
                setScan(
                  await run<Scan>({
                    action: "extract",
                    file: await encoded(file),
                  }),
                ),
              );
            }}
          />
          {scan && (
            <>
              <strong>
                {scan.mode} · {scan.reference || "No reference detected"}
              </strong>
              <textarea
                aria-label="Extracted text"
                readOnly
                value={scan.text}
              />
              <p>
                {scan.amount
                  ? "Suggested total · " +
                    (scan.currency || "Currency unknown") +
                    " " +
                    scan.amount
                  : "No unique total. Enter the amount manually."}
              </p>
              {mismatch ? (
                <p role="alert">
                  Currency differs from your workspace. No conversion was
                  applied.
                </p>
              ) : (
                <>
                  <p>
                    {scan.currency && scan.amount
                      ? "Check the amount and tax. The line uses the total with zero added tax."
                      : "Enter the amount manually. The document needs a single total with a matching currency."}{" "}
                    Nothing is saved until you review the draft.
                  </p>
                  <button
                    disabled={!!busy}
                    className="primary"
                    onClick={() =>
                      go({
                        type: "draft",
                        kind: "Invoice",
                        scan: {
                          price: draftPrice(
                            scan.amount,
                            scan.currency,
                            currency,
                          ),
                          reference: scan.reference,
                        },
                      })
                    }
                  >
                    Review as new draft
                  </button>
                </>
              )}
            </>
          )}
        </section>
        <section className="panel">
          <h2>
            <ChartNoAxesCombined size={18} /> Invoice patterns
          </h2>
          <p>
            Compare totals, unpaid shares and overdue days across up to 5,000
            recent issued invoices. Unusual values are prompts for review.
          </p>
          <button
            disabled={!!busy}
            onClick={() =>
              void task("Checking invoices", async () =>
                setAnalysis(await run<Analysis>({ action: "insights" })),
              )
            }
          >
            Analyze invoices
          </button>
          {analysis && (
            <>
              <p role="status">
                {analysis.count < 8
                  ? "At least 8 issued invoices needed. Available · " +
                    analysis.count
                  : analysis.review.length
                    ? "Unusual invoices to check"
                    : "No unusual invoices detected."}
              </p>
              {analysis.review.map((id) => {
                const d = data.documents.find((d) => d.id === id);
                return (
                  d && (
                    <button key={id} onClick={() => go(documentView(id))}>
                      {d.number} · {money(d.totals.total, currency)} ·{" "}
                      {money(balance(d), currency)} open · Due {d.due}
                    </button>
                  )
                );
              })}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
