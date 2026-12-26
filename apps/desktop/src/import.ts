import { blankCustomer, blankItem, type Ledger } from "./sales";
export type Kind = "Customer" | "Item";
export function directorySheet(kind: Kind, data: Ledger) {
  const customer = kind === "Customer";
  const fields = Object.keys(customer ? blankCustomer : blankItem);
  const columns = ["name", ...(customer ? [] : ["sku"]), ...fields, "archived"];
  const rows = (customer ? data.customers : data.items).map((r) => [
    r.name,
    ...("sku" in r ? [r.sku] : []),
    ...fields.map((k) => (r.details as Record<string, string>)[k] ?? ""),
    String(r.archived),
  ]);
  return { columns, rows };
}
export function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    value = "",
    quoted = false,
    closed = false;
  text = text.replace(/^\ufeff/, "");
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === undefined) throw Error("Unclosed quoted field.");
      if (c === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else value += c;
    } else if (c === "," || c === "\n" || c === "\r" || c === undefined) {
      row.push(value.replace(/^'(?=\s*[=+@-]|[\t\r\n])/, ""));
      if (row.length > 12) throw Error("Too many columns.");
      value = "";
      closed = false;
      if (c !== ",") {
        if (row.length > 1 || row[0]?.trim()) rows.push(row);
        if (rows.length > 501) throw Error("Use at most 500 data rows.");
        row = [];
        if (c === "\r" && text[i + 1] === "\n") i++;
      }
    } else if (!closed && !value && c === '"') quoted = true;
    else if (closed || c === '"')
      throw Error(
        "Invalid quoting. Use double quotes around fields containing commas.",
      );
    else value += c;
  }
  return rows;
}
export function prepare(kind: Kind, text: string, data: Ledger) {
  const [header, ...rows] = parseCsv(text);
  const { columns } = directorySheet(kind, data);
  if (
    !header ||
    !rows.length ||
    header.length !== columns.length ||
    !columns.every((k) => header.includes(k))
  )
    throw Error("Use the sample CSV headings and include at least one row.");
  const lower = (s: string) => s.trim().toLowerCase();
  const names = new Set(
    (kind === "Customer" ? data.customers : data.items).map((r) =>
      lower(r.name),
    ),
  );
  const ids = new Set(
    kind === "Customer"
      ? data.customers.map((r) => lower(r.details.email))
      : data.items.map((r) => lower(r.sku)),
  );
  const records = rows.map((row, i) => {
    const problem = (reason: string) => {
      throw Error("Row " + (i + 2) + " · " + reason);
    };
    if (row.length !== header.length) problem("Check the column count.");
    const details: Record<string, string> = Object.fromEntries(
      header.map((key, j) => [key, row[j] ?? ""]),
    );
    const name = details.name?.trim() ?? "",
      sku = details.sku?.trim() ?? "",
      archived = details.archived?.trim() ?? "";
    delete details.name;
    delete details.archived;
    delete details.sku;
    if (!name || !["", "0", "1"].includes(archived))
      problem("Enter a name and use 0 for active or 1 for archived.");
    const id = lower(kind === "Customer" ? (details.email ?? "") : sku);
    if (
      (id && ids.has(id)) ||
      ((kind === "Customer" || !id) && names.has(lower(name)))
    )
      problem("Duplicate name, SKU or email. Check archived entries too.");
    if (
      kind === "Item" &&
      (!["Product", "Service"].includes(details.kind ?? "") ||
        !details.unit?.trim() ||
        ![details.price, details.tax].every((n) =>
          /^\d+(\.\d{1,2})?$/.test(n ?? ""),
        ) ||
        Number(details.tax) > 100)
    )
      problem("Check Product or Service, unit, price and tax percentage.");
    if (details.email && !/^[^\s@]+@[^\s@]+$/.test(details.email))
      problem("Invalid email.");
    names.add(lower(name));
    ids.add(id);
    return { id: "", name, sku, archived: archived === "1", details };
  });
  if (new TextEncoder().encode(JSON.stringify(records)).length > 990000)
    throw Error("Split this file into smaller batches.");
  return records;
}
