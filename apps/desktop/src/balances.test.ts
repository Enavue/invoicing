import { expect, test } from "vitest";
import { customerBalances, type Doc } from "./sales";
test("customer totals account for partial payments and exclude drafts and voids in one pass", () => {
  let reads = 0;
  const docs = Array.from(
    { length: 50000 },
    (_, i) =>
      ({
        customer: String(i % 1000),
        get status() {
          reads++;
          return i < 1000 ? "Draft" : i < 2000 ? "Voided" : "Issued";
        },
        collected: 25,
        totals: { total: 125 },
      }) as Doc,
  );
  const start = performance.now();
  const totals = customerBalances(docs);
  console.info(
    "50,000 documents / 1,000 customers (ms)",
    performance.now() - start,
  );
  expect(reads).toBe(docs.length);
  expect(totals.size).toBe(1000);
  expect([...totals.values()].every((v) => v === 4800n)).toBe(true);
});
