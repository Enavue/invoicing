import { useEffect, useState } from "react";
import { invoke } from "./transport";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import {
  defaults,
  documentView,
  later,
  list,
  message,
  money,
  type Actions,
  type Draft,
  type Line,
  type Pricing,
  type Totals,
  type View,
} from "./sales";

type DiscountInput = Pick<Pricing, "discount" | "percent">;
function Discount({
  value,
  change,
}: {
  value: DiscountInput;
  change: (v: Partial<DiscountInput>) => void;
}) {
  return (
    <span className="pair">
      <input
        aria-label="Discount value"
        value={value.discount}
        onChange={(e) => change({ discount: e.target.value })}
      />
      <select
        aria-label="Discount type"
        value={String(value.percent)}
        onChange={(e) => change({ percent: e.target.value === "true" })}
      >
        <option value="false">Fixed</option>
        <option value="true">%</option>
      </select>
    </span>
  );
}
export function Editor({ a, view }: { a: Actions; view: View }) {
  const { data, profile, go, save, busy } = a;
  const prefs = { ...defaults, ...profile.settings };
  const source = data.documents.find((d) => d.id === view.id);
  const customers = data.customers.filter((c) => !c.archived),
    items = data.items.filter((i) => !i.archived);
  const blank = (): Line => ({
    item: "",
    name: "",
    unit: "unit",
    qty: "1",
    price: "0",
    tax: prefs.tax,
    discount: "0",
    percent: false,
  });
  const [draft, set] = useState<Draft>(() => ({
    id: view.copy ? "" : (source?.id ?? ""),
    kind: source?.kind ?? view.kind ?? "Invoice",
    issued: !view.copy && source ? source.issued : data.today,
    due: !view.copy && source ? source.due : later(data.today),
    customer:
      customers.find((c) => c.id === (source?.customer ?? view.customer))?.id ??
      "",
    notes: source?.header.notes ?? "",
    terms: source?.header.terms ?? prefs.terms,
    pricing: {
      discount: source?.header.discount ?? "0",
      percent: source?.header.percent ?? false,
      charges: source?.header.charges ?? "0",
      lines: source
        ? source.lines.map((l) => ({
            ...l,
            item: items.some((i) => i.id === l.item) ? l.item : "",
          }))
        : [
            view.scan
              ? {
                  ...blank(),
                  price: view.scan.price,
                  tax: "0",
                  name: view.scan.reference
                    ? "Reference " + view.scan.reference
                    : "",
                }
              : blank(),
          ],
    },
  }));
  const p = draft.pricing;
  const [totals, show] = useState<Totals>(),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      invoke<Totals>("estimate", { pricing: p })
        .then((result) => {
          if (alive) show(result);
        })
        .catch((e) => {
          if (alive) setError(message(e));
        });
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [p]);
  function patch(v: Partial<Draft>) {
    a.dirty();
    set({ ...draft, ...v });
  }
  function price(v: Partial<Pricing>) {
    show(undefined);
    setError("");
    patch({ pricing: { ...p, ...v } });
  }
  function line(index: number, v: Partial<Line>) {
    price({ lines: p.lines.map((l, i) => (i === index ? { ...l, ...v } : l)) });
  }
  if (!customers.length)
    return (
      <section className="empty">
        <h2>Add an active customer first</h2>
        <button onClick={() => go({ type: "customer" })}>New customer</button>
        <button onClick={() => go(list)}>Back</button>
      </section>
    );
  return (
    <section className="panel">
      <form
        className="draft"
        onSubmit={(e) => {
          e.preventDefault();
          save("Draft", draft, documentView);
        }}
      >
        <div className="toolbar">
          <button
            type="button"
            onClick={() => go(source ? documentView(source.id) : list)}
          >
            <ArrowLeft size={16} />
            Cancel
          </button>
          <h2>{draft.kind} draft</h2>
          <button className="primary" disabled={busy || !totals}>
            Save draft & preview
          </button>
        </div>
        <div className="fields triple">
          <label>
            Customer
            <select
              required
              name="customer"
              value={draft.customer}
              onChange={(e) => patch({ customer: e.target.value })}
            >
              <option value="">Select customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {draft.kind} date
            <input
              type="date"
              required
              value={draft.issued}
              onChange={(e) => patch({ issued: e.target.value })}
            />
          </label>
          <label>
            {draft.kind === "Quotation" ? "Valid until" : "Due date"}
            <input
              required
              type="date"
              min={draft.issued}
              value={draft.due}
              onChange={(e) => patch({ due: e.target.value })}
            />
          </label>
        </div>
        {p.lines.map((l, i) => (
          <div className="line" key={i}>
            <div className="lineTitle">
              <b>Item {i + 1}</b>
              <select
                aria-label="Catalog item"
                value={l.item}
                onChange={(e) => {
                  const item = items.find((j) => j.id === e.target.value);
                  line(
                    i,
                    item
                      ? {
                          item: item.id,
                          name: [item.name, item.details.description]
                            .filter(Boolean)
                            .join(" — "),
                          unit: item.details.unit,
                          price: item.details.price,
                          tax: item.details.tax,
                        }
                      : { item: "" },
                  );
                }}
              >
                <option value="">Custom line</option>
                {items.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name}
                    {j.sku ? " · " + j.sku : ""}
                  </option>
                ))}
              </select>
              <strong>
                {totals && money(totals.lines[i]!.total, profile.currency)}
              </strong>
              <button
                type="button"
                disabled={p.lines.length === 1}
                aria-label="Remove item"
                onClick={() =>
                  price({ lines: p.lines.filter((_, j) => i !== j) })
                }
              >
                <Trash2 size={16} />
              </button>
            </div>
            <label>
              Description
              <input
                required
                name="description"
                value={l.name}
                onChange={(e) => line(i, { name: e.target.value })}
              />
            </label>
            <div className="numbers">
              {(["qty", "unit", "price", "tax"] as const).map((k) => (
                <label key={k}>
                  {
                    {
                      qty: "Quantity",
                      unit: "Unit",
                      price: "Unit price",
                      tax: prefs.taxLabel + " %",
                    }[k]
                  }
                  <input
                    required
                    name={k}
                    value={l[k]}
                    onChange={(e) => line(i, { [k]: e.target.value })}
                  />
                </label>
              ))}
              <label>
                Line discount
                <Discount value={l} change={(v) => line(i, v)} />
              </label>
            </div>
          </div>
        ))}
        <button
          type="button"
          className="add"
          disabled={p.lines.length >= 200}
          onClick={() => price({ lines: [...p.lines, blank()] })}
        >
          <Plus size={16} />
          Add line
        </button>
        <div className="fields">
          <label>
            Document discount
            <Discount value={p} change={price} />
          </label>
          <label>
            Additional charges
            <input
              value={p.charges}
              onChange={(e) => price({ charges: e.target.value })}
            />
          </label>
          <label>
            Notes
            <textarea
              value={draft.notes}
              onChange={(e) => patch({ notes: e.target.value })}
            />
          </label>
          <label>
            Terms
            <textarea
              value={draft.terms}
              onChange={(e) => patch({ terms: e.target.value })}
            />
          </label>
        </div>
        {error && <small role="alert">{error}</small>}
        {totals && (
          <div className="previewTotal">
            <p>
              Subtotal {money(totals.subtotal)} · Discounts{" "}
              {money(totals.discount)} · {prefs.taxLabel} {money(totals.tax)}
            </p>
            <strong>Total {money(totals.total, profile.currency)}</strong>
          </div>
        )}
      </form>
    </section>
  );
}
