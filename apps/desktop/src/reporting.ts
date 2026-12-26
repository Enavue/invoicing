import { type Doc, type Ledger, type Payment } from "./sales";
export type Span = { from: string; to: string };
export type Entry = {
  doc: Doc;
  day: string;
  amount: bigint;
  kind: string;
  payment?: Payment;
  sign: bigint;
};
export type Due = { doc: Doc; paid: bigint; open: bigint; days: number };
export const reports = [
  "Invoice summary",
  "Collections",
  "Receivables",
  "Overdue",
  "Customers",
  "Products & services",
  "Monthly trends",
  "Tax summary",
] as const;
export type Report = (typeof reports)[number];
export type Cell = string | bigint;
export type Sheet = { columns: string[]; rows: Cell[][] };
export function period(name: string, today: string, year = "1"): Span {
  const m = year.padStart(2, "0");
  let from = "";
  if (name === "This month") from = today.slice(0, 7) + "-01";
  if (name === "Financial year")
    from =
      String(Number(today.slice(0, 4)) - (today.slice(5, 7) < m ? 1 : 0)) +
      "-" +
      m +
      "-01";
  if (name === "Last 30 days") {
    const start = new Date(today + "T00:00:00Z");
    start.setUTCDate(start.getUTCDate() - 29);
    from = start.toISOString().slice(0, 10);
  }
  return { from, to: today };
}
export function summarize(data: Ledger, span: Span) {
  const { from, to } = span;
  const sales: Entry[] = [],
    cash: Entry[] = [],
    due: Due[] = [];
  const docs = new Map(data.documents.map((d) => [d.id, d]));
  const paid = new Map<string, bigint>();
  const months = new Map<string, { billed: bigint; received: bigint }>();
  function add(row: Entry, type: "billed" | "received") {
    if (row.day < from || row.day > to) return;
    const month = row.day.slice(0, 7);
    const value = months.get(month) ?? { billed: 0n, received: 0n };
    value[type] += row.amount;
    months.set(month, value);
    if (type === "billed") sales.push(row);
    else cash.push(row);
  }
  for (const p of data.payments) {
    const doc = docs.get(p.document);
    if (!doc || p.paid > to) continue;
    const value = BigInt(p.amount);
    add(
      {
        doc,
        day: p.paid,
        amount: value,
        kind: "Payment",
        sign: 1n,
        payment: p,
      },
      "received",
    );
    if (p.reversed && p.reversed <= to) {
      add(
        {
          doc,
          day: p.reversed,
          amount: -value,
          kind: "Reversal",
          sign: -1n,
          payment: p,
        },
        "received",
      );
    } else paid.set(doc.id, (paid.get(doc.id) ?? 0n) + value);
  }
  for (const doc of data.documents) {
    if (doc.kind !== "Invoice" || !["Issued", "Voided"].includes(doc.status))
      continue;
    const total = BigInt(doc.totals.total);
    // A future-dated invoice cancelled before its issue date has no financial effect.
    if (doc.voided && doc.voided < doc.issued) continue;
    add(
      { doc, day: doc.issued, amount: total, kind: "Invoice", sign: 1n },
      "billed",
    );
    if (doc.voided)
      add(
        { doc, day: doc.voided, amount: -total, kind: "Void", sign: -1n },
        "billed",
      );
    if (doc.issued > to || (doc.voided && doc.voided <= to)) continue;
    const collected = paid.get(doc.id) ?? 0n;
    if (total > collected)
      due.push({
        doc,
        paid: collected,
        open: total - collected,
        days: Math.max(0, (Date.parse(to) - Date.parse(doc.due)) / 86400000),
      });
  }
  due.sort((a, b) => b.days - a.days);
  const total = (rows: Entry[]) => rows.reduce((v, e) => v + e.amount, 0n);
  const outstanding = due.reduce((v, e) => v + e.open, 0n);
  const overdue = due.filter((e) => e.days > 0);
  const transactions = [...sales, ...cash].sort((a, b) =>
    b.day.localeCompare(a.day),
  );
  const trend = [...months].sort(([a], [b]) => a.localeCompare(b));
  return {
    sales,
    cash,
    due,
    overdue,
    transactions,
    closingStatus(doc: Doc) {
      if (doc.voided && doc.voided <= to) return "Voided";
      const amount = paid.get(doc.id) ?? 0n;
      if (amount === BigInt(doc.totals.total)) return "Paid";
      return amount ? "Partially paid" : "Unpaid";
    },
    trend,
    billed: total(sales),
    received: total(cash),
    outstanding,
    late: overdue.reduce((v, e) => v + e.open, 0n),
  };
}
export type Summary = ReturnType<typeof summarize>;
export function sheet(report: Report, s: Summary): Sheet {
  switch (report) {
    case "Invoice summary":
      return {
        columns: ["Date", "Number", "Customer", "Event", "Status", "Amount"],
        rows: s.sales.map((e) => [
          e.day,
          e.doc.number!,
          e.doc.header.name,
          e.kind,
          s.closingStatus(e.doc),
          e.amount,
        ]),
      };
    case "Collections":
      return {
        columns: ["Date", "Invoice", "Customer", "Method", "Event", "Amount"],
        rows: s.cash.map((e) => [
          e.day,
          e.doc.number!,
          e.doc.header.name,
          e.payment!.method,
          e.kind,
          e.amount,
        ]),
      };
    case "Receivables":
    case "Overdue":
      return {
        columns: [
          "Due",
          "Invoice",
          "Customer",
          "Status",
          "Days overdue",
          "Paid",
          "Balance",
        ],
        rows: (report === "Overdue" ? s.overdue : s.due).map((e) => [
          e.doc.due,
          e.doc.number!,
          e.doc.header.name,
          s.closingStatus(e.doc),
          String(e.days),
          e.paid,
          e.open,
        ]),
      };
    case "Monthly trends":
      return {
        columns: ["Month", "Net invoiced", "Net received"],
        rows: s.trend.map(([m, t]) => [m, t.billed, t.received]),
      };
    case "Customers": {
      const groups = new Map<
        string,
        { name: string; billed: bigint; cash: bigint; open: bigint }
      >();
      function get(d: Doc) {
        let g = groups.get(d.customer);
        if (!g) {
          g = { name: d.header.name, billed: 0n, cash: 0n, open: 0n };
          groups.set(d.customer, g);
        }
        return g;
      }
      for (const e of s.sales) get(e.doc).billed += e.amount;
      for (const e of s.cash) get(e.doc).cash += e.amount;
      for (const e of s.due) get(e.doc).open += e.open;
      return {
        columns: [
          "Customer",
          "Net invoiced",
          "Net received",
          "Closing balance",
        ],
        rows: [...groups.values()].map((g) => [
          g.name,
          g.billed,
          g.cash,
          g.open,
        ]),
      };
    }
    case "Products & services":
    case "Tax summary": {
      const tax = report === "Tax summary";
      const groups = new Map<string, { net: bigint; tax: bigint }>();
      for (const { doc, sign } of s.sales)
        doc.lines.forEach((l, i) => {
          const key = tax
            ? (doc.header.settings.taxLabel || "Tax") + " " + l.tax + "%"
            : l.name;
          const g = groups.get(key) ?? { net: 0n, tax: 0n };
          const line = doc.totals.lines[i]!;
          g.net += BigInt(line.total - line.tax) * sign;
          g.tax += BigInt(line.tax) * sign;
          groups.set(key, g);
        });
      return {
        columns: [
          tax ? "Rate" : "Description",
          "Net before tax",
          "Tax",
          "Line total",
        ],
        rows: [...groups].map(([k, g]) => [k, g.net, g.tax, g.net + g.tax]),
      };
    }
  }
}
