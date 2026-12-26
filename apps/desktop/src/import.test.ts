import { expect, test } from "vitest";
import { parseCsv, prepare, directorySheet } from "./import";
import { csv } from "./export";
import { blankCustomer, type Ledger } from "./sales";
const empty = { customers: [], items: [] } as unknown as Ledger;
test("directory CSV preserves phone numbers, commas, quotes and line breaks", () => {
  const data = {
    ...empty,
    customers: [
      {
        id: "123",
        archived: 1,
        name: 'A, "Co"',
        details: { ...blankCustomer, phone: "+123", notes: "first\nsecond" },
      },
    ],
  };
  const text = csv(directorySheet("Customer", data));
  expect(prepare("Customer", text, empty)[0]).toMatchObject({
    name: 'A, "Co"',
    archived: true,
    details: { phone: "+123", notes: "first\nsecond" },
  });
  expect(() => prepare("Customer", text, data)).toThrow(/Duplicate/);
});
test("rejects malformed rows, unsupported tax and excessive batches", () => {
  expect(() => parseCsv('"abc')).toThrow();
  expect(() => parseCsv("one\n".repeat(502))).toThrow();
  const sheet = directorySheet("Item", empty);
  const row = ["Design", "A", "Service", "", "", "hour", "12.50", "101", "0"];
  expect(() => prepare("Item", csv({ ...sheet, rows: [row] }), empty)).toThrow(
    /tax/,
  );
  row[7] = "5";
  expect(
    prepare("Item", csv({ ...sheet, rows: [row] }), empty)[0]?.details.price,
  ).toBe("12.50");
});
