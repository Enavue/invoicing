import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "./transport";
import { useLocal } from "./Accounts";
import { Transfer } from "./Transfer";
import { Directory, RecordEditor } from "./Directory";
import { Editor } from "./Draft";
import { Collect, Preview } from "./Document";
import { list, message, readLedger, type View, type Actions } from "./sales";
import type { Profile } from "./workspace";
import "./sales.css";
import "./phase3.css";

export function Sales({
  path,
  profile,
  onDirty,
  stamp,
}: {
  path: string;
  profile: Profile;
  onDirty: (b: boolean) => void;
  stamp?: { version: number; today: string };
}) {
  const { role } = useLocal();
  const cache = useQueryClient();
  const key = ["ledger", profile.id, profile.revision];
  const query = useQuery({
    queryKey: key,
    queryFn: readLedger,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const [view, set] = useState<View>(list);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [edited, edit] = useState(false);
  const refresh = query.refetch;
  const stale =
    !!stamp &&
    !!query.data &&
    (stamp.version > query.data.version || stamp.today !== query.data.today);
  const freeze =
    edited || busy || ["draft", "customer", "item", "pay"].includes(view.type);
  useEffect(() => {
    if (stale && !freeze) void refresh();
  }, [stale, freeze, refresh, stamp]);
  useEffect(() => {
    onDirty(edited);
    return () => onDirty(false);
  }, [edited, onDirty]);
  if (query.isPending) return <p role="status">Opening records…</p>;
  if (query.isError)
    return (
      <button onClick={() => query.refetch()}>
        Unable to open records. Retry
      </button>
    );
  const data = query.data;
  if (data.profile !== profile.revision)
    return (
      <button onClick={() => location.reload()}>
        Business settings changed. Reload workspace
      </button>
    );
  function move(v: View) {
    set(v);
    edit(false);
    setError("");
    window.scrollTo(0, 0);
  }
  const a: Actions = {
    profile,
    data,
    busy,
    dirty: () => edit(true),
    go: (v) => {
      if (
        (role === "Viewer" && v.type === "draft") ||
        ((role === "Viewer" || role === "Sales" || role === "Staff") &&
          v.type === "pay")
      ) {
        setError("Your local role does not allow this action.");
        return;
      }
      if (!busy && (!edited || confirm("Discard unsaved changes?"))) move(v);
    },
    save: async (action, values, then) => {
      if (busy) return;
      setBusy(true);
      setError("");
      try {
        const target = await invoke<string>("post", {
          request: {
            version: data.version,
            operation: crypto.randomUUID(),
            action,
            data: values,
          },
        });
        try {
          cache.setQueryData(key, await readLedger());
          move(then(target));
        } catch {
          setError("Saved. Reopen the app to refresh the records.");
        }
      } catch (e) {
        setError(message(e));
        window.scrollTo(0, 0);
      } finally {
        setBusy(false);
      }
    },
  };
  return (
    <div className="sales" key={JSON.stringify(view)}>
      {error && <div role="alert">{error}</div>}
      {stale && freeze && !busy && (
        <div role="alert">
          Newer records are available. Review your edits before leaving this
          form to refresh.
        </div>
      )}
      {view.type === "list" ? (
        <>
          {(role === "Owner" ||
            role === "Accountant" ||
            role === "Administrator") &&
            (path === "customers" || path === "products") && (
              <Transfer
                kind={path === "customers" ? "Customer" : "Item"}
                a={a}
              />
            )}
          <Directory path={path} a={a} />
        </>
      ) : view.type === "item" || view.type === "customer" ? (
        <RecordEditor view={view} a={a} />
      ) : view.type === "draft" ? (
        <Editor a={a} view={view} />
      ) : view.type === "pay" ? (
        <Collect a={a} view={view} />
      ) : (
        <Preview a={a} view={view} />
      )}
    </div>
  );
}
