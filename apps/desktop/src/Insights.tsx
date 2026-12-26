import { usePlan } from "./License";
import { useState } from "react";
import { Link } from "react-router";
import { ArrowUpRight, Download, Printer } from "lucide-react";
import {
  money,
  date,
  documentView,
  receiptView,
  message,
  type Actions,
} from "./sales";
import {
  reports,
  sheet,
  summarize,
  period,
  type Report,
  type Span,
  type Summary,
} from "./reporting";
import { download } from "./export";
import { invoke, native } from "./transport";
import "./insights.css";

function Trend({
  s,
  to,
  currency,
}: {
  s: Summary;
  to: string;
  currency: string;
}) {
  const months = new Map(s.trend);
  const points = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(to.slice(0, 7) + "-01T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - 5 + i);
    const month = d.toISOString().slice(0, 7);
    return {
      month,
      label: d.toLocaleDateString("en", { month: "short", timeZone: "UTC" }),
      ...(months.get(month) ?? { billed: 0n, received: 0n }),
    };
  });
  const scale = points
    .flatMap((x) => [x.billed, x.received])
    .reduce((n, v) => (v > n ? v : -v > n ? -v : n), 1n);
  const negative = points.some((p) => p.billed < 0n || p.received < 0n);
  return (
    <section className="insight">
      <div className="insight-title">
        <h2>Monthly activity</h2>
        <div className="legend">
          <span>Invoiced</span>
          <span>Received</span>
        </div>
      </div>
      <div className={"bars " + (negative ? "signed" : "")}>
        {points.map((p) => (
          <div
            key={p.month}
            className="group"
            tabIndex={0}
            aria-label={
              p.month +
              " invoiced " +
              money(p.billed, currency) +
              " received " +
              money(p.received, currency)
            }
          >
            <div className="plot">
              {[p.billed, p.received].map((value, i) => {
                const pct = Number(
                  ((value < 0n ? -value : value) * (negative ? 43n : 90n)) /
                    scale,
                );
                return (
                  <div
                    key={i}
                    className={i ? "cashBar" : "invoiceBar"}
                    style={{
                      height: pct + "%",
                      bottom:
                        (negative ? 50 : 0) - (value < 0n ? pct : 0) + "%",
                    }}
                  />
                );
              })}
            </div>
            <div className="tip">
              {p.month}
              <br />
              Invoiced {money(p.billed)}
              <br />
              Received {money(p.received)}
            </div>
            <span>{p.label}</span>
          </div>
        ))}
      </div>
      <p>Up to six months in the selected period · {currency}</p>
    </section>
  );
}
function Breakdown({ s, a }: { s: Summary; a: Actions }) {
  const labels = ["Not yet overdue", "1–30 days", "31–60 days", "61+ days"];
  const amounts = [0n, 0n, 0n, 0n];
  for (const { days, open } of s.due) {
    const index = days === 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : 3;
    amounts[index] = amounts[index]! + open;
  }
  return (
    <section className="insight">
      <div className="insight-title">
        <h2>Receivables</h2>
        <Link to="/reports" aria-label="Open reports">
          <ArrowUpRight size={17} />
        </Link>
      </div>
      <div className="aging">
        {amounts.map((v, i) => (
          <div
            key={i}
            style={{
              width: Number((v * 10000n) / (s.outstanding || 1n)) / 100 + "%",
            }}
          />
        ))}
      </div>
      {labels.map((label, i) => (
        <div key={i} className="bucket">
          <i />
          <p>{label}</p>
          <b>{money(amounts[i]!, a.profile.currency)}</b>
        </div>
      ))}
    </section>
  );
}
function Reports({
  a,
  s,
  span,
  report,
}: {
  a: Actions;
  s: Summary;
  span: Span;
  report: Report;
}) {
  const [term, setTerm] = useState(""),
    [settlement, setSettlement] = useState(""),
    [filter, setFilter] = useState(""),
    [note, setNote] = useState("");
  const all = sheet(report, s);
  const statusIndex = all.columns.indexOf("Status");
  const index = all.columns.indexOf("Event");
  const rows = all.rows.filter(
    (row) =>
      (!settlement || row[statusIndex] === settlement) &&
      (!filter || row[index] === filter) &&
      row.some((c) =>
        String(typeof c === "bigint" ? money(c) : c)
          .toLowerCase()
          .includes(term.trim().toLowerCase()),
      ),
  );
  const { currency, name } = a.profile;
  const point = ["Receivables", "Overdue"].includes(report);
  const label = point
    ? "As of " + span.to
    : (span.from || "Beginning") + " – " + span.to;
  const title = report + " · " + currency + " · " + label;
  const file = "Enavue " + report + " " + currency + " " + span.to;
  const totals = all.columns.map((_, i) =>
    rows.reduce(
      (total, row) => total + (typeof row[i] === "bigint" ? row[i] : 0n),
      0n,
    ),
  );
  const exportRows = {
    columns: all.columns.map((c, i) =>
      typeof rows[0]?.[i] === "bigint" ? c + " (" + currency + ")" : c,
    ),
    rows,
  };
  async function print() {
    if (!native) {
      window.print();
      return;
    }
    try {
      setNote("PDF saved · " + (await invoke<string>("export_pdf")));
    } catch (e) {
      setNote(message(e));
    }
  }
  return (
    <>
      <div className="toolbar report-tools">
        <input
          type="search"
          aria-label="Search report"
          placeholder="Search report…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        {statusIndex >= 0 && (
          <select
            aria-label="Closing status"
            value={settlement}
            onChange={(e) => setSettlement(e.target.value)}
          >
            <option value="">All statuses</option>
            {(report === "Invoice summary"
              ? ["Paid", "Partially paid", "Unpaid", "Voided"]
              : ["Partially paid", "Unpaid"]
            ).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        )}
        {index >= 0 && (
          <select
            aria-label="Event"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All events</option>
            {[...new Set(all.rows.map((r) => String(r[index])))].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        )}
        <button
          disabled={!rows.length}
          onClick={() => download(exportRows, file, false)}
        >
          <Download size={16} />
          CSV
        </button>
        <button
          disabled={!rows.length}
          onClick={() => download(exportRows, file, true)}
        >
          <Download size={16} />
          Excel
        </button>
        {native && <button onClick={() => window.print()}>Print</button>}
        <button className="primary" onClick={print}>
          <Printer size={16} />
          {native ? "Export PDF" : "Print / Save as PDF"}
        </button>
      </div>
      {note && (
        <p role="status" className="notice">
          {note}
        </p>
      )}
      <section className="report">
        <div className="report-title">
          <h2>{name}</h2>
          <p>{title}</p>
          {(term || filter || settlement) && (
            <p>
              Filtered by{" "}
              {[term, filter, settlement].filter(Boolean).join(" · ")}
            </p>
          )}
          {["Tax summary", "Products & services"].includes(report) && (
            <p>Line amounts after discounts, excluding additional charges</p>
          )}
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {all.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>
                      {typeof cell === "bigint" ? money(cell) : cell}
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length > 0 && (
                <tr className="grand">
                  {all.columns.map((c, i) => (
                    <td key={c}>
                      {!i
                        ? "Total"
                        : typeof rows[0]?.[i] === "bigint"
                          ? money(totals[i]!)
                          : ""}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <p className="zero">No matching activity in this period.</p>
        )}
      </section>
    </>
  );
}
export function Insights({
  a,
  reporting = false,
}: {
  a: Actions;
  reporting?: boolean;
}) {
  const { paid } = usePlan();
  const [mode, setMode] = useState("All time"),
    [custom, choose] = useState<Span>({ from: "", to: a.data.today });
  const [report, setReport] = useState<Report>("Invoice summary");
  const span =
    mode === "Custom"
      ? custom
      : period(mode, a.data.today, a.profile.settings?.year);
  const s = summarize(a.data, span);
  const { profile, data } = a;
  const point = reporting && ["Receivables", "Overdue"].includes(report);
  const invalid =
    !span.to || (!point && span.from > span.to) || span.to > data.today;
  return (
    <>
      <div className="period">
        {reporting ? (
          <select
            aria-label="Report type"
            value={report}
            onChange={(e) => setReport(e.target.value as Report)}
          >
            {(paid ? reports : reports.slice(0, 3)).map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        ) : (
          <p>
            Active customers ·{" "}
            {data.customers.filter((c) => !c.archived).length}·{" "}
            {
              data.documents.filter(
                (d) =>
                  d.kind === "Quotation" &&
                  d.issued >= span.from &&
                  d.issued <= span.to,
              ).length
            }{" "}
            quotations
          </p>
        )}
        {!point && (
          <select
            aria-label="Date range"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              if (e.target.value === "Custom") choose({ ...span });
            }}
          >
            {[
              "All time",
              "This month",
              "Last 30 days",
              "Financial year",
              "Custom",
            ].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        )}
        {mode === "Custom" && !point && (
          <input
            type="date"
            aria-label="From"
            value={span.from}
            max={span.to}
            onChange={(e) => choose({ ...span, from: e.target.value })}
          />
        )}
        {(point || mode === "Custom") && (
          <label>
            Through{" "}
            <input
              type="date"
              aria-label="Through"
              value={span.to}
              max={data.today}
              onChange={(e) => {
                setMode("Custom");
                choose({ ...span, to: e.target.value });
              }}
            />
          </label>
        )}
      </div>
      {invalid ? (
        <p role="alert">Choose a valid period ending today or earlier.</p>
      ) : reporting ? (
        <>
          {!paid && (
            <p>
              Professional adds five more reports. All original records remain
              available for export.
            </p>
          )}
          <Reports
            key={report}
            a={a}
            s={s}
            span={span}
            report={
              paid || reports.slice(0, 3).includes(report)
                ? report
                : "Invoice summary"
            }
          />
        </>
      ) : (
        <>
          <div className="metrics">
            {(
              [
                ["Invoiced", s.billed],
                ["Received", s.received],
                ["Outstanding", s.outstanding],
                ["Overdue", s.late],
              ] as const
            ).map(([k, v], i) => (
              <section key={k}>
                <p>{k}</p>
                <strong>{money(v, profile.currency)}</strong>
                <small>
                  {i === 0
                    ? "Net of voids"
                    : i === 1
                      ? "Net of reversals"
                      : i === 2
                        ? "As of " + date(span.to, profile.settings?.format)
                        : s.overdue.length +
                          (s.overdue.length === 1 ? " invoice" : " invoices")}
                </small>
              </section>
            ))}
          </div>
          <div className="analytics">
            <Trend s={s} to={span.to} currency={profile.currency} />
            <Breakdown s={s} a={a} />
          </div>
          <details className="recent">
            <summary>Recent transactions · {s.transactions.length}</summary>
            {s.transactions.slice(0, 8).map((e, i) => (
              <button
                key={i}
                onClick={() =>
                  a.go(
                    e.payment
                      ? receiptView(e.payment.id)
                      : documentView(e.doc.id),
                  )
                }
              >
                <span>
                  {e.day} · {e.kind} · {e.doc.number} · {e.doc.header.name}
                </span>
                <b>{money(e.amount, profile.currency)}</b>
              </button>
            ))}
            {!s.transactions.length && (
              <p>No posted activity in this period.</p>
            )}
          </details>
        </>
      )}
    </>
  );
}
