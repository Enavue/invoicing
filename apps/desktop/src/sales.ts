import { invoke } from "./transport";
import type { Profile } from "./workspace";
export const defaults = {
  template: "Modern",
  accent: "#2851c7",
  spacing: "Standard",
  ink: "Color",
  address: "",
  phone: "",
  email: "",
  taxId: "",
  logo: "",
  taxLabel: "Tax",
  tax: "0",
  prefix: "INV",
  start: "1",
  year: "1",
  format: "DD/MM/YYYY",
  instructions: "",
  terms: "",
};
export type Preferences = typeof defaults;
export const blankCustomer = {
  phone: "",
  email: "",
  billing: "",
  shipping: "",
  taxId: "",
  notes: "",
};
export const blankItem = {
  kind: "Service",
  category: "",
  description: "",
  unit: "hour",
  price: "0",
  tax: "0",
};
export type Customer = {
  id: string;
  name: string;
  archived: number;
  details: typeof blankCustomer;
};
export type Item = {
  id: string;
  name: string;
  sku: string;
  archived: number;
  details: typeof blankItem;
};
export type Line = {
  item: string;
  name: string;
  unit: string;
  qty: string;
  price: string;
  discount: string;
  percent: boolean;
  tax: string;
};
export type Pricing = {
  lines: Line[];
  discount: string;
  percent: boolean;
  charges: string;
};
export type Totals = {
  subtotal: number;
  discount: number;
  tax: number;
  charges: number;
  total: number;
  lines: {
    gross: number;
    discount: number;
    share: number;
    tax: number;
    total: number;
  }[];
};
export type Draft = {
  id: string;
  customer: string;
  kind: "Quotation" | "Invoice";
  issued: string;
  due: string;
  notes: string;
  terms: string;
  pricing: Pricing;
};
export type Doc = Pick<Draft, "id" | "customer" | "kind" | "issued" | "due"> & {
  number: string | null;
  status: string;
  reason: string | null;
  source: string | null;
  voided?: string | null;
  created?: string;
  header: Omit<Pricing, "lines"> & {
    seller: string;
    currency: string;
    settings: Partial<Preferences>;
    buyer: Customer["details"];
    name: string;
    notes: string;
    terms: string;
  };
  lines: Line[];
  totals: Totals;
  collected: number;
};
export type Payment = {
  id: string;
  document: string;
  paid: string;
  method: string;
  reference: string;
  notes: string;
  amount: number;
  reason: string | null;
  reversed: string | null;
};
export type Ledger = {
  profile: number;
  version: number;
  today: string;
  customers: Customer[];
  items: Item[];
  documents: Doc[];
  payments: Payment[];
  audit: { action: string; target: string; at: string }[];
};
export type View = {
  type: "list" | "customer" | "item" | "draft" | "document" | "pay" | "receipt";
  id?: string;
  kind?: Draft["kind"];
  copy?: boolean;
  scan?: { price: string; reference: string };
  customer?: string;
};
export type Actions = {
  data: Ledger;
  profile: Profile;
  go: (view: View) => void;
  save: (action: string, data: unknown, then: (id: string) => View) => void;
  busy: boolean;
  dirty: () => void;
};
export const readLedger = () => invoke<Ledger>("ledger");
export function decimal(n: number) {
  const t = BigInt(n);
  return String(t / 100n) + "." + String(t % 100n).padStart(2, "0");
}
export function money(n: number | bigint, currency = ""): string {
  const t = BigInt(n);
  if (t < 0n) return "-" + money(-t, currency);
  return (
    (currency ? currency + " " : "") +
    (t / 100n).toLocaleString("en-US") +
    "." +
    String(t % 100n).padStart(2, "0")
  );
}
export function date(s: string, format?: string) {
  const [y, m, d] = s.split("-");
  return format === "YYYY-MM-DD"
    ? s
    : format === "MM/DD/YYYY"
      ? [m, d, y].join("/")
      : [d, m, y].join("/");
}
export function later(day: string) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 30);
  return d.toISOString().slice(0, 10);
}
export function balance(d: Doc) {
  return d.status === "Issued" ? d.totals.total - d.collected : 0;
}
export function customerBalances(documents: Doc[]) {
  const totals = new Map<string, bigint>();
  for (const doc of documents) {
    totals.set(
      doc.customer,
      (totals.get(doc.customer) ?? 0n) + BigInt(balance(doc)),
    );
  }
  return totals;
}
export function status(d: Doc, today: string) {
  return d.status === "Sent" && d.due < today ? "Expired" : d.status;
}
export function settlement(d: Doc) {
  return d.status !== "Issued"
    ? ""
    : balance(d) === 0
      ? "Paid"
      : d.collected
        ? "Partially paid"
        : "Unpaid";
}
export function overdue(d: Doc, today: string) {
  return balance(d) > 0 && d.due < today;
}
export function docName(d: Doc) {
  return d.number || "Draft · " + d.id.slice(0, 6).toUpperCase();
}
export const list: View = { type: "list" };
export const documentView = (id: string): View => ({ type: "document", id });
export const receiptView = (id: string): View => ({ type: "receipt", id });
export function sum<T>(rows: T[], amount: (r: T) => number) {
  return rows.reduce((total, r) => total + BigInt(amount(r)), 0n);
}
export function message(e: unknown) {
  return typeof e === "string" && e.length < 220
    ? e
    : "Unable to complete this operation. Check the inputs and try again.";
}
