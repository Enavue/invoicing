import { useState, type ReactNode } from "react";
import { Automation, ReminderNotice } from "./Automation";
import { Insights } from "./Insights";
import { ArrowLeft, ChevronRight, Plus, Search } from "lucide-react";
import {
  balance,
  customerBalances,
  blankCustomer,
  blankItem,
  date,
  defaults,
  docName,
  documentView,
  list,
  money,
  overdue,
  receiptView,
  settlement,
  status,
  sum,
  type Actions,
  type Doc,
  type Payment,
  type View,
} from "./sales";

type Row = {
  key: string;
  text: string;
  filter: string[];
  cells: () => ReactNode[];
  open: () => void;
};
import { useLocal } from "./Accounts";
function Grid({
  title,
  button,
  create,
  headers,
  rows,
  filters = [],
}: {
  title: string;
  button?: string;
  create?: () => void;
  headers: string[];
  rows: Row[];
  filters?: string[];
}) {
  const { role } = useLocal();
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState(""),
    [page, setPage] = useState(0);
  const term = search.trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (!filter || r.filter.includes(filter)) &&
      (!term || r.text.toLowerCase().includes(term)),
  );
  const size = 10;
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / size) - 1),
  );
  return (
    <section className="panel">
      <div className="toolbar">
        <h2>{title}</h2>
        <label className="finder">
          <Search size={15} />
          <input
            aria-label={"Search " + title}
            placeholder="Search…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
        </label>
        {filters.length > 0 && (
          <select
            aria-label={"Filter " + title}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          >
            <option value="">All</option>
            {filters.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        )}
        {create &&
          role !== "Viewer" &&
          !(
            (role === "Sales" || role === "Staff") &&
            button === "Record payment"
          ) && (
            <button className="primary" onClick={create}>
              <Plus size={16} />
              {button}
            </button>
          )}
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.slice(current * size, (current + 1) * size).map((r) => (
              <tr key={r.key} onClick={r.open}>
                {r.cells().map((cell, i) => (
                  <td key={i}>
                    {!i ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          r.open();
                        }}
                      >
                        {cell}
                      </button>
                    ) : (
                      cell
                    )}
                  </td>
                ))}
                <td>
                  <ChevronRight size={15} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && (
        <p className="zero">
          {rows.length ? "No matching records." : "No records yet."}
        </p>
      )}
      {filtered.length > size && (
        <div className="toolbar">
          <button disabled={!current} onClick={() => setPage(current - 1)}>
            Previous
          </button>
          <p>
            Page {current + 1} of {Math.ceil(filtered.length / size)}
          </p>
          <button
            disabled={(current + 1) * size >= filtered.length}
            onClick={() => setPage(current + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
export function Payments({
  a,
  rows,
  create = false,
}: {
  a: Actions;
  rows: Payment[];
  create?: boolean;
}) {
  const { data, profile, go } = a;
  const invoices = new Map(data.documents.map((d) => [d.id, d]));
  return (
    <Grid
      title="Payment history"
      button="Record payment"
      create={create ? () => go({ type: "pay" }) : undefined}
      headers={["Invoice", "Customer", "Date", "Method", "Amount", "Status"]}
      filters={["Recorded", "Reversed"]}
      rows={rows.map((p) => {
        const d = invoices.get(p.document)!;
        const label = p.reversed ? "Reversed" : "Recorded";
        return {
          key: p.id,
          text: [d.number, d.header.name, p.reference, p.method, p.id].join(
            " ",
          ),
          filter: [label],
          cells: () => [
            d.number,
            d.header.name,
            date(p.paid, profile.settings?.format),
            p.method,
            money(p.amount, profile.currency),
            label,
          ],
          open: () => go(receiptView(p.id)),
        };
      })}
    />
  );
}
export function Documents({
  a,
  rows,
  kind,
}: {
  a: Actions;
  rows: Doc[];
  kind?: Doc["kind"];
}) {
  const { profile, data, go } = a;
  return (
    <Grid
      title={kind ? kind + "s" : "Documents"}
      button={"New " + kind?.toLowerCase()}
      create={kind ? () => go({ type: "draft", kind }) : undefined}
      filters={
        kind === "Quotation"
          ? ["Draft", "Sent", "Accepted", "Rejected", "Expired", "Converted"]
          : [
              "Draft",
              "Issued",
              "Unpaid",
              "Partially paid",
              "Paid",
              "Overdue",
              "Voided",
            ]
      }
      headers={[
        "Document",
        "Customer",
        kind === "Quotation" ? "Valid until" : "Due date",
        "Status",
        "Total",
        ...(kind === "Quotation" ? [] : ["Balance"]),
      ]}
      rows={rows.map((d) => {
        const labels = [
          status(d, data.today),
          settlement(d),
          overdue(d, data.today) ? "Overdue" : "",
        ].filter(Boolean);
        return {
          key: d.id,
          text: docName(d) + " " + d.header.name,
          filter: labels,
          cells: () => [
            docName(d),
            d.header.name,
            date(d.due, profile.settings?.format),
            <span className={overdue(d, data.today) ? "late" : ""}>
              {labels.join(" · ")}
            </span>,
            money(d.totals.total, profile.currency),
            ...(kind === "Quotation"
              ? []
              : [d.status === "Issued" ? money(balance(d)) : "—"]),
          ],
          open: () => go(documentView(d.id)),
        };
      })}
    />
  );
}
function FirstInvoice({ a: { data, go } }: { a: Actions }) {
  if (data.documents.some((d) => d.kind === "Invoice" && d.number)) return null;
  const draft = data.documents.find(
    (d) => d.kind === "Invoice" && d.status === "Draft",
  );
  const ready = data.customers.some((c) => !c.archived);
  const step = draft ? 3 : ready ? 2 : 1;
  return (
    <section className="panel first-invoice" aria-label="Your first invoice">
      <div>
        <small>YOUR FIRST INVOICE · STEP {step} OF 3</small>
        <h2>
          {draft
            ? "Review your draft"
            : ready
              ? "Describe the work"
              : "Who are you billing?"}
        </h2>
        <p>
          {draft
            ? "Check the totals, tax and due date. Issuing assigns a permanent number."
            : ready
              ? "Enter a line directly or choose a saved item. Save a draft to preview the invoice."
              : "Save a customer’s name and billing details. You can reuse them on future invoices."}
        </p>
        <p>Keep a separate copy of your records using backups in Settings.</p>
      </div>
      <button
        onClick={() =>
          go(
            draft
              ? documentView(draft.id)
              : ready
                ? { type: "draft", kind: "Invoice" }
                : { type: "customer" },
          )
        }
      >
        {draft
          ? "Review draft"
          : ready
            ? "Start a draft"
            : "Create first customer"}{" "}
        <ChevronRight size={16} />
      </button>
    </section>
  );
}

export function Directory({ path, a }: { path: string; a: Actions }) {
  const { role } = useLocal();
  const { data, profile, go } = a;
  if (path === "customers") {
    const balances = customerBalances(data.documents);
    return (
      <Grid
        title="Directory"
        button="New customer"
        create={() => go({ type: "customer" })}
        filters={["Active", "Archived"]}
        headers={["Name", "Email", "Phone", "Outstanding", "Status"]}
        rows={data.customers.map((c) => {
          const label = c.archived ? "Archived" : "Active";
          return {
            key: c.id,
            text: [
              c.name,
              c.details.email,
              c.details.phone,
              c.details.taxId,
            ].join(" "),
            filter: [label],
            cells: () => [
              c.name,
              c.details.email,
              c.details.phone,
              money(balances.get(c.id) ?? 0n, profile.currency),
              label,
            ],
            open: () => go({ type: "customer", id: c.id }),
          };
        })}
      />
    );
  }
  if (path === "products")
    return (
      <Grid
        title="Catalog"
        button="New item"
        create={() => go({ type: "item" })}
        filters={[
          "Active",
          "Inactive",
          "Product",
          "Service",
          ...new Set(
            data.items
              .map((i) => "Category · " + i.details.category)
              .filter((x) => x.trim() !== "Category ·"),
          ),
        ]}
        headers={["Item", "SKU", "Category", "Unit price", "Tax", "Status"]}
        rows={data.items.map((i) => {
          const label = i.archived ? "Inactive" : "Active",
            d = i.details;
          return {
            key: i.id,
            text: [i.name, i.sku, d.category].join(" "),
            filter: [label, d.kind, "Category · " + d.category],
            cells: () => [
              i.name,
              i.sku,
              d.category,
              profile.currency + " " + d.price + " / " + d.unit,
              d.tax + "%",
              label,
            ],
            open: () => go({ type: "item", id: i.id }),
          };
        })}
      />
    );
  if (path === "payments")
    return <Payments a={a} rows={data.payments} create />;
  if (path === "reports") return <Insights reporting a={a} />;
  if (path === "automation")
    return <Automation key={data.version + data.today} a={a} />;
  if (path === "dashboard") {
    return (
      <>
        <div className="summary home">
          <h2>{profile.name}</h2>
          {role !== "Viewer" && (
            <>
              <button onClick={() => go({ type: "customer" })}>
                Add customer
              </button>
              <button onClick={() => go({ type: "draft", kind: "Quotation" })}>
                New quotation
              </button>
              <button
                className="primary"
                onClick={() => go({ type: "draft", kind: "Invoice" })}
              >
                <Plus size={16} />
                New invoice
              </button>
            </>
          )}
        </div>
        {role !== "Viewer" && <FirstInvoice a={a} />}
        {role === "Owner" && <ReminderNotice a={a} />}
        <Insights a={a} />
        <Documents a={a} rows={data.documents} />
      </>
    );
  }
  const kind = path === "invoices" ? "Invoice" : "Quotation";
  return (
    <Documents
      a={a}
      kind={kind}
      rows={data.documents.filter((d) => d.kind === kind)}
    />
  );
}

export function RecordEditor({ a, view }: { a: Actions; view: View }) {
  const { role } = useLocal();
  const { data, profile, go, save, busy } = a;
  const isItem = view.type === "item",
    customer = data.customers.find((c) => c.id === view.id),
    item = data.items.find((c) => c.id === view.id);
  const record = customer || item;
  const d: Record<string, string> = isItem
    ? (item?.details ?? {
        ...blankItem,
        tax: profile.settings?.tax ?? defaults.tax,
      })
    : (customer?.details ?? blankCustomer);
  const [error, setError] = useState("");
  const docs = data.documents.filter((x) => x.customer === view.id);
  return (
    <>
      <section className="panel">
        {role === "Viewer" && <button onClick={() => go(list)}>Back</button>}
        <fieldset
          disabled={role === "Viewer"}
          style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
        >
          <form
            onChange={a.dirty}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const get = (k: string) => String(form.get(k) ?? "").trim();
              const details = Object.fromEntries(
                Object.keys(d).map((k) => [k, get(k)]),
              );
              const duplicate =
                !isItem &&
                data.customers.some(
                  (c) =>
                    c.id !== view.id &&
                    (c.name.toLowerCase() === get("name").toLowerCase() ||
                      (!!details.email &&
                        c.details.email.toLowerCase() ===
                          details.email.toLowerCase()) ||
                      (!!details.phone && c.details.phone === details.phone)),
                );
              if (
                duplicate &&
                !confirm(
                  "A customer has the same name or contact details. Save anyway?",
                )
              ) {
                setError("Review the matching customer before saving.");
                return;
              }
              save(
                isItem ? "Item" : "Customer",
                {
                  id: view.id ?? "",
                  name: get("name"),
                  sku: get("sku"),
                  details,
                  archived: form.has("archived"),
                },
                () => list,
              );
            }}
          >
            <div className="toolbar">
              <button type="button" onClick={() => go(list)}>
                <ArrowLeft size={16} />
                Back
              </button>
              <h2>
                {record ? "Edit" : "New"} {isItem ? "item" : "customer"}
              </h2>
              <button className="primary" disabled={busy}>
                Save {isItem ? "item" : "customer"}
              </button>
            </div>
            <div className="fields">
              <label>
                Name
                <input
                  name="name"
                  required
                  maxLength={150}
                  defaultValue={record?.name}
                />
              </label>
              {isItem && (
                <label>
                  SKU / reference
                  <input name="sku" defaultValue={item?.sku} />
                </label>
              )}
              {Object.entries(d).map(([k, v]) => (
                <label key={k}>
                  {(
                    {
                      taxId: "Tax registration number",
                      billing: "Billing address",
                      shipping: "Shipping address",
                      tax: "Default tax %",
                      price: "Unit price",
                      kind: "Type",
                    } as Record<string, string>
                  )[k] ?? k[0]!.toUpperCase() + k.slice(1)}
                  {k === "kind" ? (
                    <select name={k} defaultValue={v}>
                      <option>Service</option>
                      <option>Product</option>
                    </select>
                  ) : ["billing", "shipping", "notes", "description"].includes(
                      k,
                    ) ? (
                    <textarea name={k} defaultValue={v} />
                  ) : (
                    <input
                      name={k}
                      required={["unit", "price", "tax"].includes(k)}
                      type={k === "email" ? "email" : "text"}
                      defaultValue={v}
                    />
                  )}
                </label>
              ))}
              <label className="tick">
                <input
                  type="checkbox"
                  name="archived"
                  defaultChecked={!!record?.archived}
                />
                {isItem ? "Inactive" : "Archived"}
              </label>
            </div>
            {error && <small role="alert">{error}</small>}
          </form>
        </fieldset>
      </section>
      {customer && (
        <>
          <div className="toolbar">
            <strong>
              Outstanding · {money(sum(docs, balance), profile.currency)}
            </strong>
            {role !== "Viewer" && !customer.archived && (
              <button
                className="primary"
                onClick={() =>
                  go({ type: "draft", customer: customer.id, kind: "Invoice" })
                }
              >
                New invoice
              </button>
            )}
          </div>
          <Documents a={a} rows={docs} />
          <Payments
            a={a}
            rows={data.payments.filter((p) =>
              docs.some((d) => d.id === p.document),
            )}
          />
        </>
      )}
    </>
  );
}
