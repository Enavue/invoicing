import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "./transport";
import { ShieldCheck, KeyRound } from "lucide-react";

const command = <T,>(action: string, fields: object = {}) =>
  invoke<T>("access", { input: { action, ...fields } });
const issue = (e: unknown) =>
  typeof e === "string"
    ? e
    : "Key operation interrupted. Check the workspace before retrying.";
function Current() {
  return (
    <label>
      Current owner password
      <input
        type="password"
        required
        name="current"
        autoComplete="current-password"
        minLength={12}
        maxLength={128}
      />
    </label>
  );
}
function Replacement() {
  return (
    <>
      <label>
        New owner password
        <input
          type="password"
          required
          name="phrase"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          placeholder="At least 12 characters"
        />
      </label>
      <label>
        Repeat new password
        <input
          type="password"
          required
          name="confirm"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
        />
      </label>
      <p>
        Keep older passwords for existing backups. A safety copy will use the
        previous password. After signing in again, create a new recovery code
        and a new backup.
      </p>
      <label className="key-consent">
        <input type="checkbox" required name="ack" />I understand this signs
        everyone out, disables the old code and requires a password reset for
        each staff account.
      </label>
    </>
  );
}
function fields(form: HTMLFormElement) {
  const data = Object.fromEntries(new FormData(form));
  if (data.phrase !== data.confirm) throw "Passwords do not match.";
  return { ...data, ack: data.ack === "on" };
}
export function Forgot({ back }: { back: () => void }) {
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [done, finish] = useState(false);
  if (done)
    return (
      <>
        <h1>Password reset</h1>
        <p>
          Sign in as owner with your new password. Set up recovery again and
          reset staff passwords in Local accounts.
        </p>
        <button className="primary" onClick={back}>
          Back to sign in
        </button>
      </>
    );
  return (
    <>
      <h1>Recover owner access</h1>
      <p>
        Use the code previously enabled on this computer. Without the code or
        owner password, this workspace cannot be unlocked through recovery.
        Staff should ask the owner for a password reset.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          fail("");
          wait(true);
          try {
            await command("recoverOwner", fields(form));
            form.reset();
            finish(true);
          } catch (e) {
            fail(issue(e));
          } finally {
            wait(false);
          }
        }}
      >
        <label>
          Recovery code
          <input
            name="code"
            type="password"
            autoComplete="off"
            required
            maxLength={80}
          />
        </label>
        <Replacement />
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Recovering…" : "Reset owner password"}
        </button>
        <button disabled={busy} type="button" onClick={back}>
          Back to sign in
        </button>
      </form>
    </>
  );
}
export function Keys() {
  const status = useQuery({
    queryKey: ["owner-keys"],
    queryFn: () => command<{ enabled: boolean }>("keyStatus"),
    retry: false,
  });
  const [busy, wait] = useState(false),
    [code, show] = useState(""),
    [notice, tell] = useState(""),
    [error, fail] = useState("");
  const submit = (action: string) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    wait(true);
    fail("");
    tell("");
    try {
      const values = fields(form);
      if (
        action === "disableCode" &&
        !confirm("Disable owner recovery on this computer?")
      )
        return;
      const response = await command<string | boolean>(action, values);
      form.reset();
      if (action === "rotateOwner") {
        location.reload();
        return;
      }
      if (action === "generateCode" && typeof response === "string") {
        show(response);
        return;
      }
      show("");
      tell(
        action === "disableCode"
          ? "Recovery disabled."
          : "Recovery enabled. Keep your code private.",
      );
      await status.refetch();
    } catch (e) {
      fail(issue(e));
    } finally {
      wait(false);
    }
  };
  return (
    <div className="manage key-panel">
      <section className="tools">
        <h2>
          <ShieldCheck size={21} />
          Owner recovery
        </h2>
        {status.isError ? (
          <button onClick={() => status.refetch()}>
            Retry loading key status
          </button>
        ) : status.isPending ? (
          <p>Checking recovery…</p>
        ) : (
          <>
            <p>
              Recovery is{" "}
              <strong>{status.data.enabled ? "enabled" : "off"}</strong> on this
              computer. Anyone with a valid code and access to this workspace
              can reset the owner password. This code cannot unlock separate
              backup files.
            </p>
            {code ? (
              <form onSubmit={submit("activateCode")}>
                <p>
                  Save this code separately in a password manager or a secure
                  offline location. It is shown once. Your previous settings
                  remain active until you confirm.
                </p>
                <label>
                  New recovery code
                  <input
                    readOnly
                    value={code}
                    name="generated"
                    autoComplete="off"
                    onFocus={(e) => e.target.select()}
                  />
                </label>
                <label>
                  Re-enter saved code
                  <input
                    type="password"
                    required
                    name="code"
                    autoComplete="off"
                    maxLength={80}
                  />
                </label>
                <div className="choices">
                  <button disabled={busy} className="primary">
                    Enable recovery
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      show("");
                      fail("");
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <form onSubmit={submit("generateCode")}>
                  <Current />
                  <button disabled={busy} className="primary">
                    {status.data.enabled
                      ? "Generate replacement code"
                      : "Generate recovery code"}
                  </button>
                </form>
                {status.data.enabled && (
                  <details>
                    <summary>Disable recovery</summary>
                    <form onSubmit={submit("disableCode")}>
                      <Current />
                      <button disabled={busy}>Disable recovery code</button>
                    </form>
                  </details>
                )}
              </>
            )}
          </>
        )}
        {notice && <p role="status">{notice}</p>}
      </section>
      {!code && (
        <section className="tools">
          <h2>
            <KeyRound size={21} />
            Change owner password
          </h2>
          <p>
            Save all work and close other windows first. This replaces the
            encryption key for the live workspace. Staff names and roles are
            retained.
          </p>
          <form onSubmit={submit("rotateOwner")}>
            <Current />
            <Replacement />
            <button className="primary" disabled={busy}>
              {busy ? "Working…" : "Change password and rotate key"}
            </button>
          </form>
        </section>
      )}
      {error && (
        <p role="alert" ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
          {error}
        </p>
      )}
    </div>
  );
}
