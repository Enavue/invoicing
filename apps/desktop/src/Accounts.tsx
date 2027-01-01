import { createContext, useContext, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "./transport";
import { message } from "./sales";
export type Identity = {
  name: string;
  role: "Owner" | "Accountant" | "Sales" | "Viewer";
};
export const LocalUser = createContext<Identity>({
  name: "owner",
  role: "Owner",
});
export const useLocal = () => useContext(LocalUser);
type Member = Identity & { version: string };
const manage = (action: string, fields: object = {}) =>
  invoke<Member[]>("access", { input: { action, ...fields } });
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
        users can view and export records. Sales can maintain the directory and
        issue documents. Accountants can also import records, void invoices and
        manage payments.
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
