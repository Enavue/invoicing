import { expect, test } from "vitest";
import { reminders, calendar, draftPrice } from "./Automation";
test("an extracted total requires a matching currency before use", () => {
  expect(draftPrice("25.00", "EUR", "EUR")).toBe("25.00");
  expect(draftPrice("25.00", "", "EUR")).toBe("0");
  expect(draftPrice("25.00", "USD", "EUR")).toBe("0");
  expect(draftPrice("", "EUR", "EUR")).toBe("0");
});
import type { Doc } from "./sales";
const doc = {
  id: "a1",
  kind: "Invoice",
  due: "2026-01-05",
  status: "Issued",
  totals: { total: 100 },
  collected: 50,
  number: "INV-0001",
} as Doc;
test("reminders follow local date and outstanding balances", () => {
  expect(reminders([doc], "2026-01-04")).toHaveLength(0);
  expect(
    reminders(
      [
        doc,
        { ...doc, collected: 100 },
        { ...doc, status: "Draft" },
        { ...doc, status: "Voided" },
        { ...doc, kind: "Quotation" },
      ],
      "2026-01-05",
    ),
  ).toEqual([doc]);
  expect(reminders([doc], "2026-01-06")).toHaveLength(1);
});
test("calendar alarm contains only the review date and safe invoice identifiers", () => {
  const text = calendar({ ...doc, number: "X\r\nURL:secret" });
  expect(text).toContain("DTSTART;VALUE=DATE:20260105\r\n");
  expect(text).toContain("BEGIN:VALARM");
  expect(text).not.toContain("URL:");
});
