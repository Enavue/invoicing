import { usePlan } from "./License";
import { useState } from "react";
import { directorySheet, prepare, type Kind } from "./import";
import { download } from "./export";
import { list, type Actions } from "./sales";
export function Transfer({ kind, a }: { kind: Kind; a: Actions }) {
  const { paid } = usePlan();
  const [records, set] = useState<ReturnType<typeof prepare>>([]);
  const [notice, say] = useState(""),
    [error, fail] = useState("");
  const sheet = directorySheet(kind, a.data),
    name = kind === "Customer" ? "customers" : "catalog";
  return (
    <details className="tools">
      <summary>Import & export · {name}</summary>
      <p>
        Import new records from UTF-8 CSV. Use the sample headings and set
        archived to 0 for active or 1 for archived. Maximum 500 rows and 1 MB
        per file. Exports include archived entries.
      </p>
      <div className="choices">
        <button
          onClick={() =>
            download({ ...sheet, rows: [] }, name + "-sample", false)
          }
        >
          Sample CSV
        </button>
        <button onClick={() => download(sheet, name, false)}>Export CSV</button>
        <button onClick={() => download(sheet, name, true)}>
          Export Excel
        </button>
        <label>
          {paid ? "Import CSV" : "Import CSV · Professional"}
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={a.busy || !paid}
            onChange={async (e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              fail("");
              say("");
              set([]);
              if (!f) return;
              try {
                if (f.size > 1000000 || !f.name.toLowerCase().endsWith(".csv"))
                  throw Error("Choose a CSV up to 1 MB.");
                set(
                  prepare(
                    kind,
                    new TextDecoder("utf-8", { fatal: true }).decode(
                      await f.arrayBuffer(),
                    ),
                    a.data,
                  ),
                );
              } catch (e) {
                fail(e instanceof Error ? e.message : "Unable to read CSV.");
              }
            }}
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {records.length > 0 && (
        <>
          <p>
            First entries ·{" "}
            {records
              .slice(0, 4)
              .map((r) => r.name)
              .join(", ")}
          </p>
          <div className="choices">
            <button
              className="primary"
              disabled={a.busy || !paid}
              onClick={() =>
                a.save("Import", { kind, records }, () => {
                  say("Imported " + records.length + " records.");
                  set([]);
                  return list;
                })
              }
            >
              Import {records.length} records
            </button>
            <button disabled={a.busy || !paid} onClick={() => set([])}>
              Cancel
            </button>
          </div>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </details>
  );
}
