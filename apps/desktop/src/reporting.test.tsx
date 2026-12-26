import { test, expect } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { period, sheet, summarize } from "./reporting";
import { csv, workbook } from "./export";
import type { Ledger, Doc, Payment } from "./sales";
const doc = {
  id: "i",
  number: "INV-00001",
  customer: "c",
  issued: "2026-01-01",
  due: "2026-01-15",
  status: "Voided",
  voided: "2026-03-20",
  kind: "Invoice",
  header: { name: "Studio", settings: { taxLabel: "Sales tax" } },
  totals: { total: 11000, lines: [{ total: 11000, tax: 1000 }] },
  lines: [{ name: "Design", tax: "10" }],
} as Doc;
const p = {
  document: "i",
  paid: "2026-01-05",
  amount: 4000,
  reversed: "2026-02-03",
  method: "Cash",
} as Payment;
const data = {
  documents: [
    doc,
    { ...doc, id: "d", status: "Draft" },
    { ...doc, id: "q", kind: "Quotation" },
  ],
  payments: [p],
} as Ledger;
test("dated snapshots keep the earlier balance before a reversal or void", () => {
  const month = summarize(data, { from: "2026-01-01", to: "2026-01-31" });
  expect([month.billed, month.received, month.outstanding, month.late]).toEqual(
    [11000n, 4000n, 7000n, 7000n],
  );
  expect(month.closingStatus(doc)).toBe("Partially paid");
  expect(month.due[0]?.days).toBe(16);
  expect(sheet("Tax summary", month).rows).toEqual([
    ["Sales tax 10%", 10000n, 1000n, 11000n],
  ]);
  expect(sheet("Customers", month).rows).toEqual([
    ["Studio", 11000n, 4000n, 7000n],
  ]);
  const feb = summarize(data, { from: "2026-02-01", to: "2026-02-28" });
  expect(feb.closingStatus(doc)).toBe("Unpaid");
  expect([feb.billed, feb.received, feb.outstanding]).toEqual([
    0n,
    -4000n,
    11000n,
  ]);
  expect(sheet("Collections", feb).rows[0]?.at(-1)).toBe(-4000n);
  const march = summarize(data, { from: "2026-03-01", to: "2026-03-31" });
  expect(march.closingStatus(doc)).toBe("Voided");
  expect([march.billed, march.outstanding]).toEqual([-11000n, 0n]);
  expect(sheet("Products & services", march).rows[0]?.at(-1)).toBe(-11000n);
});
test("inclusive rolling and fiscal periods", () => {
  expect(period("Last 30 days", "2024-03-01").from).toBe("2024-02-01");
  expect(period("Financial year", "2026-01-01", "7").from).toBe("2025-07-01");
  expect(period("Financial year", "2026-07-01", "7").from).toBe("2026-07-01");
});
test("export values cannot become spreadsheet formulas or lose minor digits", () => {
  const s = {
    columns: ["Customer", "Amount"],
    rows: [
      ["=1+2", -20n],
      ["A&B", 900719925474099111n],
    ],
  };
  expect(csv(s)).toContain('"\'=1+2",-0.20');
  const xml = strFromU8(unzipSync(workbook(s))["xl/worksheets/sheet1.xml"]!);
  expect(xml).toContain("A&amp;B");
  expect(xml).not.toContain("<f>");
  expect(xml).toContain("9007199254740991.11");
  expect(xml).toContain("<v>-0.20</v>");
});
