import "./login.css";
import { useEffect, useState, type ReactNode } from "react";
import { LockKeyhole } from "lucide-react";
import { connected, invoke, setUnlockToken } from "./transport";
import { useQueryClient } from "@tanstack/react-query";
const access = (action: string, fields: object = {}) =>
  invoke<string>("access", { input: { action, ...fields } });
export function Gate({ children }: { children: ReactNode }) {
  const cache = useQueryClient();
  const [mode, setMode] = useState(connected ? "checking" : "demo");
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    access("status")
      .then((value) => {
        if (live) setMode(value);
      })
      .catch(() => {
        if (live) setMode("error");
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (mode !== "open") return;
    let live = true,
      last = Date.now(),
      sent = last;
    function lock() {
      if (!live) return;
      live = false;
      setMode("checking");
      cache.clear();
      void access("lock")
        .catch(() => {})
        .finally(() => {
          setUnlockToken("");
          location.reload();
        });
    }
    function activity() {
      if (!live) return;
      const now = Date.now();
      if (now - last >= 900000) {
        lock();
        return;
      }
      last = now;
      if (now - sent > 15000) {
        sent = now;
        void access("touch").catch(lock);
      }
    }
    const timer = setInterval(() => {
      if (Date.now() - last >= 900000) lock();
      else
        void access("status")
          .then((status) => {
            if (status !== "open") lock();
          })
          .catch(lock);
    }, 15000);
    window.addEventListener("workspace-lock", lock);
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    window.addEventListener("focus", activity);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("workspace-lock", lock);
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
      window.removeEventListener("focus", activity);
    };
  }, [mode, cache]);
  if (mode === "demo" || mode === "open") return children;
  const setup = mode === "setup";
  return (
    <main className="login-shell">
      <section className="login-card">
        <LockKeyhole size={30} />
        <p className="login-brand">ENAVUE INVOICING</p>
        {mode === "checking" ? (
          <p role="status">Checking workspace…</p>
        ) : mode === "error" ? (
          <>
            <h1>Workspace unavailable</h1>
            <p>Check your storage drive and reopen the launcher.</p>
            <button onClick={() => location.reload()}>Retry</button>
          </>
        ) : (
          <>
            <h1>
              {setup ? "Protect your workspace" : "Unlock your workspace"}
            </h1>
            <p>
              {setup
                ? "Close older versions first. Set one password for desktop and browser. Encryption starts when you confirm. Save your password securely. It cannot be reset."
                : "Use your local workspace password. This window locks after 15 minutes of inactivity."}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const values = new FormData(form);
                const phrase = values.get("phrase");
                const confirm = values.get("confirm");
                if (setup && phrase !== confirm) {
                  fail("Passwords do not match.");
                  return;
                }
                fail("");
                setBusy(true);
                form.reset();
                void access(setup ? "setup" : "login", { phrase, confirm })
                  .then((token) => {
                    setUnlockToken(token);
                    setMode("open");
                  })
                  .catch((e) =>
                    fail(typeof e === "string" ? e : "Cannot open workspace."),
                  )
                  .finally(() => setBusy(false));
              }}
            >
              <label>
                Workspace password
                <input
                  required
                  type="password"
                  name="phrase"
                  disabled={busy}
                  autoComplete={setup ? "new-password" : "current-password"}
                  minLength={12}
                  maxLength={128}
                  placeholder={setup ? "At least 12 characters" : "Password"}
                />
              </label>
              {setup && (
                <label>
                  Confirm password
                  <input
                    required
                    name="confirm"
                    disabled={busy}
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                  />
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <button className="primary" disabled={busy}>
                {busy ? "Please wait…" : setup ? "Encrypt and open" : "Unlock"}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
