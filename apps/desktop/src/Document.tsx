import { useState } from "react";
import { invoke, native } from "./transport";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { Payments } from "./Directory";
import {
  balance,
  date,
  decimal,
  defaults,
  docName,
  documentView,
  list,
  message,
  money,
  overdue,
  receiptView,
  settlement,
  status,
  type Actions,
  type Doc,
  type Payment,
  type View,
} from "./sales";

export function Collect({ a, view }: { a: Actions; view: View }) {
  const choices = a.data.documents.filter((d) => balance(d) > 0);
  const [key, set] = useState(view.id ?? choices[0]?.id);
  const d = choices.find((x) => x.id === key);
  const back = () => a.go(view.id ? documentView(view.id) : list);
  if (!d)
    return (
      <section className="empty">
        <h2>No unpaid invoices</h2>
        <button onClick={back}>Back</button>
      </section>
    );
  return (
    <section className="panel">
      <form
        onChange={a.dirty}
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          a.save(
            "Payment",
            { ...Object.fromEntries(form), id: d.id },
            receiptView,
          );
        }}
      >
        <div className="toolbar">
          <button type="button" onClick={back}>
            <ArrowLeft size={16} />
            Back
          </button>
          <h2>Record payment</h2>
        </div>
        <label>
          Invoice
          <select value={key} onChange={(e) => set(e.target.value)}>
            {choices.map((x) => (
              <option key={x.id} value={x.id}>
                {x.number} · {x.header.name} ·{" "}
                {money(balance(x), x.header.currency)}
              </option>
            ))}
          </select>
        </label>
        <div className="fields" key={key}>
          <label>
            Amount received
            <input required name="amount" defaultValue={decimal(balance(d))} />
          </label>
          <label>
            Payment date
            <input
              required
              type="date"
              name="paid"
              min={d.issued}
              max={a.data.today}
              defaultValue={a.data.today}
            />
          </label>
          <label>
            Method
            <select name="method">
              {[
                "Cash",
                "Bank transfer",
                "Cheque",
                "Card",
                "Mobile wallet",
                "Other",
              ].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label>
            Reference
            <input name="reference" />
          </label>
          <label>
            Notes
            <textarea name="notes" />
          </label>
        </div>
        <div className="toolbar">
          <p>This records a payment you already received.</p>
          <button className="primary" disabled={a.busy}>
            Save payment
          </button>
        </div>
      </form>
    </section>
  );
}

function Paper({
  d,
  p,
  today,
  layout,
}: {
  d: Doc;
  p?: Payment;
  today: string;
  layout: typeof defaults;
}) {
  const h = d.header,
    b = h.buyer,
    s = { ...defaults, ...h.settings },
    t = d.totals;
  const fmt = (v: string) => date(v, s.format);
  return (
    <article
      className={["paper", layout.template, layout.spacing, layout.ink].join(
        " ",
      )}
      style={{ "--brand": layout.accent } as React.CSSProperties}
    >
      <div className="parties">
        <div>
          {s.logo && <img className="logo" src={s.logo} alt="Logo" />}
          <h2>{h.seller}</h2>
          <p>
            {[s.address, s.email, s.phone, s.taxId && "Tax ID " + s.taxId]
              .filter(Boolean)
              .join("\n")}
          </p>
        </div>
        <div>
          <h2>{p ? "Receipt" : d.kind}</h2>
          <b>{p ? "RCPT-" + p.id.slice(0, 12).toUpperCase() : docName(d)}</b>
          <p>
            {p
              ? p.reversed
                ? "Reversed"
                : "Payment recorded"
              : [
                  status(d, today),
                  settlement(d),
                  overdue(d, today) && "Overdue",
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </p>
        </div>
      </div>
      <div className="parties">
        <div>
          <h3>{p ? "Received from" : "Bill to"}</h3>
          <b>{h.name}</b>
          <p>
            {[b.billing, b.email, b.phone, b.taxId && "Tax ID " + b.taxId]
              .filter(Boolean)
              .join("\n")}
          </p>
          {b.shipping && <p>Ship to · {b.shipping}</p>}
        </div>
        <div>
          {p ? (
            <>
              <p>Invoice · {d.number}</p>
              <p>Payment date · {fmt(p.paid)}</p>
              <p>
                {p.method} {p.reference}
              </p>
            </>
          ) : (
            <>
              <p>Date · {fmt(d.issued)}</p>
              <p>
                {d.kind === "Quotation" ? "Valid until" : "Due"} · {fmt(d.due)}
              </p>
            </>
          )}
        </div>
      </div>
      {p ? (
        <>
          <h2>Amount received · {money(p.amount, h.currency)}</h2>
          <p>{p.notes}</p>
          {p.reversed && (
            <p>
              Reversed {fmt(p.reversed)} · {p.reason}
            </p>
          )}
        </>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>Description</th>
                <th>Qty</th>
                <th>Rate</th>
                <th>Discount</th>
                <th>{s.taxLabel}</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l, i) => {
                const x = t.lines[i]!;
                return (
                  <tr key={i}>
                    <td>{l.name}</td>
                    <td>
                      {l.qty} {l.unit}
                    </td>
                    <td>
                      {money(
                        BigInt(l.price.split(".")[0]!) * 100n +
                          BigInt((l.price.split(".")[1] ?? "").padEnd(2, "0")),
                      )}
                    </td>
                    <td>{money(x.discount + x.share)}</td>
                    <td>
                      {l.tax}%<br />
                      {money(x.tax)}
                    </td>
                    <td>{money(x.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="totals">
            <p>
              Subtotal <span>{money(t.subtotal)}</span>
            </p>
            <p>
              Discounts{" "}
              <span>
                {t.discount > 0 ? "−" : ""}
                {money(t.discount)}
              </span>
            </p>
            <p>
              {s.taxLabel}
              <span>{money(t.tax)}</span>
            </p>
            {!!t.charges && (
              <p>
                Charges<span>{money(t.charges)}</span>
              </p>
            )}
            <strong>
              Total <span>{money(t.total, h.currency)}</span>
            </strong>
            {d.status === "Issued" && (
              <>
                <p>
                  Received <span>{money(d.collected)}</span>
                </p>
                <p>
                  Balance due <b>{money(balance(d), h.currency)}</b>
                </p>
              </>
            )}
          </div>
          {d.reason && <p>Voided · {d.reason}</p>}
          {[
            [h.notes, "Notes"],
            [h.terms, "Terms"],
            [s.instructions, "Payment instructions"],
          ].map(([text, title]) =>
            text ? (
              <div key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ) : null,
          )}
        </>
      )}
    </article>
  );
}

import { usePlan } from "./License";
import { useLocal } from "./Accounts";
export function Preview({ a, view }: { a: Actions; view: View }) {
  const { role } = useLocal();
  const finance =
    role === "Owner" || role === "Accountant" || role === "Administrator";
  const { data, go, save, busy } = a;
  const p =
    view.type === "receipt"
      ? data.payments.find((x) => x.id === view.id)
      : undefined;
  const d = data.documents.find((x) => x.id === (p?.document ?? view.id))!;
  const k = d.id,
    stage = status(d, data.today),
    invoice = d.kind === "Invoice";
  const { paid, business } = usePlan();
  const [layout, change] = useState({ ...defaults, ...d.header.settings });
  const [pdf, setPdf] = useState(""),
    [working, setWorking] = useState(false),
    [reason, setReason] = useState(""),
    [correct, setCorrect] = useState(false);
  const related = data.documents.find(
    (x) => x.id === d.source || x.source === k,
  );
  async function download() {
    setWorking(true);
    setPdf("");
    try {
      await document.fonts.ready;
      await Promise.all(
        Array.from(
          document.querySelectorAll<HTMLImageElement>(".paper img"),
        ).map((i) => i.decode()),
      );
      const path = await invoke<string>("export_pdf");
      setPdf("PDF saved · " + path);
    } catch (e) {
      setPdf(message(e));
    } finally {
      setWorking(false);
    }
  }
  function action(name: string, label: string, confirmText: string) {
    return (
      <button
        className="primary"
        disabled={busy || working}
        onClick={() => {
          if (confirm(confirmText)) save(name, { id: k }, documentView);
        }}
      >
        {label}
      </button>
    );
  }
  return (
    <div className="preview" aria-busy={busy}>
      <div className="toolbar">
        <button onClick={() => go(p ? documentView(k) : list)}>
          <ArrowLeft size={16} />
          {p ? "Invoice" : "Back"}
        </button>
        {!p && role !== "Viewer" && (
          <>
            {stage === "Draft" && (
              <>
                <button onClick={() => go({ type: "draft", id: k })}>
                  Edit draft
                </button>
                {invoice
                  ? action(
                      "Issue",
                      "Issue invoice",
                      "Issue this invoice? Its number and contents will be locked.",
                    )
                  : action(
                      "Send",
                      "Mark sent",
                      "Mark this quotation as sent and lock its details? No email will be sent.",
                    )}
              </>
            )}
            {stage === "Sent" && (
              <>
                {action("Accept", "Accept", "Record acceptance?")}
                {action("Reject", "Reject", "Record rejection?")}
              </>
            )}
            {stage === "Accepted" &&
              action(
                "Convert",
                "Convert to invoice",
                "Create a linked invoice draft?",
              )}
            {finance && balance(d) > 0 && (
              <button
                className="primary"
                onClick={() => go({ type: "pay", id: k })}
              >
                Record payment
              </button>
            )}
            {related && (
              <button onClick={() => go(documentView(related.id))}>
                View {related.kind.toLowerCase()}
              </button>
            )}
            <button onClick={() => go({ type: "draft", id: k, copy: true })}>
              Duplicate
            </button>
          </>
        )}
        <button disabled={busy || working} onClick={() => window.print()}>
          <Printer size={16} />
          {native ? "Print" : "Print / Save as PDF"}
        </button>
        {native && (
          <button disabled={working || busy} onClick={download}>
            <Download size={16} />
            {working ? "Saving…" : "Export PDF"}
          </button>
        )}
      </div>
      {pdf && (
        <p className="notice" role="status">
          {pdf}
        </p>
      )}
      <details className="tools">
        <summary>Print preview · {layout.template} · A4</summary>
        <div className="choices">
          <label>
            Template
            <select
              value={layout.template}
              onChange={(e) => change({ ...layout, template: e.target.value })}
            >
              {(paid
                ? ["Modern", "Classic", "Minimal", "Corporate"]
                : [
                    ...new Set([
                      "Modern",
                      d.header.settings.template ?? "Modern",
                    ]),
                  ]
              ).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Accent
            <input
              type="color"
              value={layout.accent}
              onChange={(e) => change({ ...layout, accent: e.target.value })}
            />
          </label>
          <label>
            Spacing
            <select
              value={layout.spacing}
              onChange={(e) => change({ ...layout, spacing: e.target.value })}
            >
              <option>Standard</option>
              <option>Compact</option>
            </select>
          </label>
          <label>
            Ink
            <select
              value={layout.ink}
              onChange={(e) => change({ ...layout, ink: e.target.value })}
            >
              <option>Color</option>
              <option>Monochrome</option>
            </select>
          </label>
          <button onClick={() => change({ ...defaults, ...d.header.settings })}>
            Reset preview
          </button>
        </div>
        <p>Changes apply to this preview, PDF and printout only.</p>
      </details>
      <Paper d={d} p={p} today={data.today} layout={layout} />
      {!p && invoice && (
        <Payments a={a} rows={data.payments.filter((x) => x.document === k)} />
      )}
      {finance && (p ? !p.reversed : stage === "Issued" && !d.collected) && (
        <div className="toolbar">
          {!correct ? (
            <button className="danger" onClick={() => setCorrect(true)}>
              {p ? "Reverse payment" : "Void invoice"}
            </button>
          ) : (
            <>
              <input
                placeholder="Reason for correction"
                value={reason}
                onChange={(e) => {
                  a.dirty();
                  setReason(e.target.value);
                }}
              />
              <button
                className="danger"
                disabled={busy || !reason.trim()}
                onClick={() => {
                  if (
                    confirm(
                      p
                        ? "Reverse this entire payment?"
                        : "Void this invoice permanently?",
                    )
                  )
                    save(
                      p ? "Reverse" : "Void",
                      { id: p?.id ?? k, reason },
                      p ? receiptView : documentView,
                    );
                }}
              >
                Confirm {p ? "reversal" : "void"}
              </button>
            </>
          )}
        </div>
      )}
      {business && (
        <details>
          <summary>Audit history</summary>
          {data.audit
            .filter((r) =>
              [
                p?.id ?? k,
                ...data.payments
                  .filter((x) => x.document === k)
                  .map((x) => x.id),
              ].includes(r.target),
            )
            .map((r, i) => (
              <p key={i}>
                {r.at} UTC · {r.action}
              </p>
            ))}
        </details>
      )}
    </div>
  );
}
