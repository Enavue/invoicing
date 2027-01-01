import { createContext, useContext, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "./transport";
import { message } from "./sales";
export type Identity = {
  name: string;
  role: "Owner" | "Administrator" | "Staff" | "Accountant" | "Sales" | "Viewer";
};
export const LocalUser = createContext<Identity>({
  name: "owner",
  role: "Owner",
});
export const useLocal = () => useContext(LocalUser);
type Member = Identity & { paused: boolean; reset: boolean; version: string };
const manage = (action: string, fields: object = {}) =>
  invoke<Member[]>("access", { input: { action, ...fields } });
export function Password() {
  const [opened, set] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  return (
    <>
      <button onClick={() => set(true)}>My password</button>
      {opened && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => set(false)}
        >
          <form
            className="tools"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = Object.fromEntries(new FormData(form));
              if (data.phrase !== data.confirm) {
                fail("Passwords do not match.");
                return;
              }
              wait(true);
              try {
                await manage("password", data);
                form.reset();
                location.reload();
              } catch (e) {
                fail(message(e));
              } finally {
                wait(false);
              }
            }}
          >
            <h2>Change my password</h2>
            <p>Sign in again on each device after saving.</p>
            {[
              ["current", "Current password"],
              ["phrase", "New password"],
              ["confirm", "Repeat password"],
            ].map(([name, label]) => (
              <label key={name}>
                {label}
                <input
                  name={name}
                  type="password"
                  minLength={12}
                  required
                  maxLength={128}
                  autoComplete={
                    name === "current" ? "current-password" : "new-password"
                  }
                />
              </label>
            ))}
            {error && <p role="alert">{error}</p>}
            <div className="choices">
              <button disabled={busy}>Change password</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  set(false);
                  fail("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
type EventRow = {
  id: number;
  actor: string;
  action: string;
  subject: string;
  at: number;
};
export function Activity() {
  const [search, filter] = useState(""),
    [pages, page] = useState<number[]>([]);
  const before = pages.at(-1);
  const list = useQuery({
    queryKey: ["activity", search, before],
    queryFn: () =>
      invoke<EventRow[]>("access", {
        input: { action: "history", search, before },
      }),
    retry: false,
  });
  return (
    <section className="tools manage">
      <h2>Activity history</h2>
      <p>Local activity since version 0.12.0 · Times shown in your time zone</p>
      <form
        className="choices"
        onSubmit={(e) => {
          e.preventDefault();
          filter(String(new FormData(e.currentTarget).get("search")).trim());
          page([]);
        }}
      >
        <label>
          Search activity
          <input
            name="search"
            placeholder="User, action or record ID"
            maxLength={100}
          />
        </label>
        <button>Search</button>
        <button
          type="button"
          onClick={() => {
            page([]);
            void list.refetch();
          }}
        >
          Refresh
        </button>
      </form>
      {list.isError ? (
        <p role="alert">Cannot load activity. Try refreshing.</p>
      ) : list.isPending ? (
        <p>Loading…</p>
      ) : !list.data.length ? (
        <p>No matching activity.</p>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {["Date and time", "User", "Action", "Account or record"].map(
                  (x) => (
                    <th key={x}>{x}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {list.data.slice(0, 50).map((e) => (
                <tr key={e.id}>
                  <td>{new Date(e.at * 1000).toLocaleString()}</td>
                  <td>{e.actor}</td>
                  <td>{e.action}</td>
                  <td>{e.subject || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="choices">
        <button
          disabled={!pages.length}
          onClick={() => page(pages.slice(0, -1))}
        >
          Newer
        </button>
        <button
          disabled={(list.data?.length ?? 0) <= 50}
          onClick={() => {
            if (list.data?.[49]) page([...pages, list.data[49].id]);
          }}
        >
          Older
        </button>
      </div>
    </section>
  );
}
export function Accounts() {
  const list = useQuery({
    queryKey: ["local-users"],
    queryFn: () => manage("users"),
    retry: false,
  });
  const [editing, edit] = useState<Member>();
  const [busy, setBusy] = useState(false);
  const [notice, tell] = useState("");
  async function apply(action: string, fields: object) {
    setBusy(true);
    tell("");
    try {
      await manage(action, fields);
      edit(undefined);
      await list.refetch();
      tell(action === "remove" ? "Account removed." : "Account saved.");
    } catch (error) {
      tell(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="tools recovery">
      <h2>Local accounts</h2>
      <p>
        Owner manages settings, accounts, backups, cloud sync and licensing. All
        users can view and export records. Staff and Sales can maintain the
        directory and issue documents. Accountants can also import records, void
        invoices and manage payments. Administrators can also edit the business,
        use automation and review activity.
      </p>
      <fieldset disabled={busy}>
        <p>
          <strong>owner</strong> · Owner · Workspace password
        </p>
        {list.isError && (
          <button onClick={() => list.refetch()}>Retry loading accounts</button>
        )}
        {list.data?.map((u) => (
          <div className="choices" key={u.version}>
            <strong>
              {u.name} · {u.role}
              {u.paused && " · Suspended"}
              {u.reset && " · Password reset required"}
            </strong>
            <button
              onClick={() => {
                edit(u);
                tell("");
              }}
            >
              Edit access
            </button>
            <button
              onClick={() => {
                if (
                  confirm(
                    (u.paused ? "Resume" : "Suspend") +
                      " access for " +
                      u.name +
                      "?",
                  )
                )
                  void apply(u.paused ? "resume" : "suspend", {
                    username: u.name,
                    version: u.version,
                  });
              }}
            >
              {u.paused ? "Resume" : "Suspend"}
            </button>
            <button
              onClick={() => {
                if (confirm("Remove local access for " + u.name + "?"))
                  void apply("remove", {
                    username: u.name,
                    version: u.version,
                  });
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <hr />
        <h3>{editing ? "Update " + editing.name : "Add local user"}</h3>
        <p>
          Use a unique password for each person. Updating access requires a new
          password and ends existing sessions.
        </p>
        <form
          key={editing?.version ?? "create"}
          className="choices"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const values = Object.fromEntries(new FormData(form));
            if (values.phrase !== values.confirm) {
              tell("Passwords do not match.");
              return;
            }
            form.reset();
            void apply("account", { ...values, version: editing?.version });
          }}
        >
          <label>
            Local username
            <input
              name="username"
              defaultValue={editing?.name}
              readOnly={!!editing}
              autoComplete="off"
              minLength={3}
              maxLength={32}
              required
            />
          </label>
          <label>
            Local role
            <select name="role" defaultValue={editing?.role ?? "Viewer"}>
              <option>Viewer</option>
              <option>Staff</option>
              <option>Administrator</option>
              <option>Sales</option>
              <option>Accountant</option>
            </select>
          </label>
          <label>
            New user password
            <input
              type="password"
              name="phrase"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              placeholder="At least 12 characters"
            />
          </label>
          <label>
            Repeat user password
            <input
              type="password"
              name="confirm"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
            />
          </label>
          <label>
            Confirm owner password
            <input
              type="password"
              name="ownerPassword"
              required
              minLength={12}
              maxLength={128}
              autoComplete="current-password"
            />
          </label>
          <button className="primary">
            {editing ? "Update access" : "Create local account"}
          </button>
          {editing && (
            <button type="button" onClick={() => edit(undefined)}>
              Cancel
            </button>
          )}
        </form>
        {notice && <p role="status">{notice}</p>}
      </fieldset>
    </section>
  );
}
