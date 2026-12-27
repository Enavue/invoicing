import { usePlan } from "./License";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "./transport";
import { message } from "./sales";
type Plan = {
  base: string;
  folder: string;
  hours: number;
  revision: number;
  last: string | null;
  error: string;
  path: string;
  files: string[];
};
type Preview = {
  file: string;
  source: {
    name: string;
    documents: number;
    payments: number;
    version: number;
  };
};
const run = <T,>(action: string, args: object = {}) =>
  invoke<T>("recovery", { input: { action, ...args } });
export const planKey = ["backup-plan"];
export const loadPlan = () => run<Plan>("status");
export function Recovery({
  onRestored,
  active,
  dirty,
}: {
  onRestored: (notice: string) => void;
  active: boolean;
  dirty: boolean;
}) {
  const { paid } = usePlan();
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: planKey,
    queryFn: loadPlan,
    retry: false,
    refetchInterval: 60000,
  });
  const [busy, working] = useState(false),
    [notice, say] = useState(""),
    [error, fail] = useState("");
  const [phrase, setPhrase] = useState("");
  const [file, choose] = useState(""),
    [preview, review] = useState<Preview>(),
    [confirmation, type] = useState("");
  const plan = query.data;
  async function task(work: () => Promise<void>) {
    working(true);
    say("");
    fail("");
    try {
      await work();
    } catch (e) {
      fail(message(e));
    } finally {
      working(false);
    }
  }
  if (!plan)
    return (
      <section className="tools">
        {query.isError ? (
          <button onClick={() => query.refetch()}>
            Backup settings unavailable · Retry
          </button>
        ) : (
          "Checking backup settings…"
        )}
      </section>
    );
  return (
    <section className="tools recovery">
      <h2>Backup & restore</h2>
      <p>
        Workspace backups use your login password. Older SQLite copies may be
        unencrypted. Keep a protected copy on separate storage. On managed
        storage, Documents is a subfolder of backups. Otherwise Windows may sync
        Documents.
      </p>
      <fieldset disabled={busy}>
        <form
          className="choices"
          key={plan.revision}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void task(async () => {
              const result = await run<Plan>("configure", {
                base: form.get("base"),
                folder: form.get("folder"),
                hours: Number(form.get("hours")),
                revision: plan.revision,
              });
              cache.setQueryData(planKey, result);
              review(undefined);
              choose("");
              setPhrase("");
              type("");
              say("Backup preferences saved.");
            });
          }}
        >
          <label>
            Backup location
            <select name="base" defaultValue={plan.base}>
              <option>Local</option>
              <option>Documents</option>
            </select>
          </label>
          <label>
            Subfolder (optional)
            <input
              name="folder"
              defaultValue={plan.folder}
              maxLength={48}
              placeholder="e.g. Finance"
            />
          </label>
          <label>
            Automatic backup
            <select
              name="hours"
              defaultValue={paid ? plan.hours : 0}
              disabled={!active || !paid}
            >
              <option value="0">Off</option>
              <option value="1">Hourly</option>
              <option value="24">Daily</option>
              <option value="168">Weekly</option>
            </select>
          </label>
          {!paid && <p>Automatic backups are paused on Starter.</p>}
          <button>Save backup preferences</button>
        </form>
        <p>{plan.path}</p>
        {active && (
          <>
            <p>
              Saving a schedule creates a copy immediately. It runs while either
              app is unlocked and catches up after login. Last scheduled copy ·{" "}
              {plan.last ?? "None"}
            </p>
            <button
              className="primary"
              onClick={() =>
                task(async () => {
                  const path = await invoke<string>("backup");
                  await query.refetch();
                  say("Backup verified · " + path);
                })
              }
            >
              Create backup
            </button>
          </>
        )}
        <hr />
        {active && (
          <>
            <h3>Encrypted backup</h3>
            <p>
              Protect a separate copy of saved records with a unique passphrase.
              Store it safely. Lost passphrases cannot be recovered. This
              password applies only to the separate copy.
            </p>
            <form
              className="choices"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const values = new FormData(form);
                void task(async () => {
                  const secret = String(values.get("secret"));
                  if (secret !== values.get("repeat"))
                    throw "The passphrases do not match.";
                  form.reset();
                  const path = await run<string>("protect", { phrase: secret });
                  await query.refetch();
                  say("Encrypted backup verified · " + path);
                });
              }}
            >
              <label>
                New backup passphrase
                <input
                  type="password"
                  name="secret"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  placeholder="At least 12 characters"
                  required
                />
              </label>
              <label>
                Repeat passphrase
                <input
                  type="password"
                  name="repeat"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                />
              </label>
              <button disabled={dirty}>Create encrypted backup</button>
            </form>
            {dirty && <p>Save business changes first.</p>}
            <hr />
          </>
        )}
        <h3>Restore saved records</h3>
        <p>
          Choose a verified copy from this folder. To bring back an external
          copy, place it here with its original Enavue filename, then refresh.
        </p>
        <div className="choices">
          <label>
            Saved backups
            <select
              value={file}
              onChange={(e) => {
                choose(e.target.value);
                setPhrase("");
                review(undefined);
                type("");
                fail("");
                say("");
              }}
            >
              <option value="">Select a backup ({plan.files.length})</option>
              {plan.files.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          {file.endsWith(".enavue") && (
            <label>
              Unlock backup
              <input
                type="password"
                autoComplete="off"
                maxLength={128}
                value={phrase}
                onChange={(e) => {
                  setPhrase(e.target.value);
                  review(undefined);
                  type("");
                }}
              />
            </label>
          )}
          <button onClick={() => query.refetch()}>Refresh list</button>
          <button
            disabled={!file}
            onClick={() =>
              task(async () => {
                review(undefined);
                type("");
                review(await run<Preview>("inspect", { file, phrase }));
              })
            }
          >
            Validate backup
          </button>
        </div>
        {preview && (
          <div className="restore">
            <strong>
              Verified · {preview.source.name} · {preview.source.documents}{" "}
              documents · {preview.source.payments} payments
            </strong>
            <p>
              {active
                ? "This replaces current records, including changes made after this backup. Enavue saves a safety copy under Local before restoring."
                : "This recovers the business from your selected backup."}{" "}
              Close other windows first.
            </p>
            {dirty && (
              <p role="alert">Save or discard your business edits first.</p>
            )}
            <div className="choices">
              <label>
                Type RESTORE to confirm
                <input
                  autoComplete="off"
                  value={confirmation}
                  onChange={(e) => type(e.target.value)}
                />
              </label>
              <button
                disabled={dirty || confirmation !== "RESTORE"}
                onClick={() =>
                  task(async () => {
                    const result = await run<{ safety: string | null }>(
                      "restore",
                      { file, confirmation, preview, phrase },
                    );
                    setPhrase("");
                    onRestored(
                      "Workspace restored." +
                        (result.safety
                          ? " Safety copy · " + result.safety
                          : ""),
                    );
                  })
                }
              >
                Restore workspace
              </button>
              <button
                onClick={() => {
                  review(undefined);
                  setPhrase("");
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </fieldset>
      {busy && <p role="status">Working… Keep this window open.</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {plan.error && <p role="alert">Automatic backup failed · {plan.error}</p>}
    </section>
  );
}
