import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { connected, invoke } from "./transport";
type License = {
  device: string;
  plan: string;
  status: string;
  token?: string;
  expires?: number;
  refresh?: number;
  grace?: number;
  subscription?: string;
};
type Device = { installation: string; label: string; activated: number };
const queryKey = ["entitlement"];
export const readLicense = () =>
  invoke<License>("entitlement", { input: { action: "status" } });
export function usePlan() {
  const q = useQuery({
    queryKey,
    queryFn: readLicense,
    enabled: connected,
    refetchInterval: 15000,
    staleTime: 3000,
    retry: false,
  });
  const plan = q.data?.plan ?? "Starter";
  return {
    license: q.data,
    plan,
    paid: plan !== "Starter",
    business: plan === "Business",
    online: !!q.data?.token,
    failed: q.isError,
  };
}
const date = (n: number) => new Date(n * 1000).toLocaleString();
const plans = [
  [
    "Starter",
    "Local invoices, contacts, catalog, Modern PDF and basic reports.",
  ],
  [
    "Professional",
    "All four templates, eight reports, bulk imports and automatic backups.",
  ],
  [
    "Business",
    "Professional plus team access, sync, cloud snapshots and audit history.",
  ],
];
export function LicensePanel() {
  const { license, plan, failed } = usePlan();
  const cache = useQueryClient();
  const [label, name] = useState("Windows PC"),
    [code, enter] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [note, say] = useState(""),
    [devices, list] = useState<Device[]>([]);
  async function manage(action: string, installation = license?.device) {
    if (!license || !installation) return;
    wait(true);
    fail("");
    say("");
    try {
      const res = await fetch(
        "https://localhost:7443/api/v1/license/" + action,
        {
          method: "POST",
          credentials: "omit",
          redirect: "error",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: code.trim(),
            installation,
            label: label.trim(),
          }),
          signal: AbortSignal.timeout(15000),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok)
        throw data?.title ?? "Check your activation code and try again.";
      if (action === "devices") {
        list(data);
        if (!data.length) say("No active devices.");
        return;
      }
      if (action === "activate" || installation === license.device) {
        const updated = await invoke<License>("entitlement", {
          input:
            action === "activate"
              ? { action: "install", token: data.token }
              : { action: "clear" },
        });
        cache.setQueryData(queryKey, updated);
      }
      list([]);
      enter("");
      say(action === "activate" ? "Activation verified." : "Device released.");
    } catch (e) {
      fail(
        typeof e === "string"
          ? e
          : "Cannot reach the licensing service. Your existing records remain available.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="sales">
      <section className="tools recovery">
        <h2>Subscription · {plan}</h2>
        {failed && (
          <p role="alert">
            Cannot verify the local license. Starter access remains available.
          </p>
        )}
        {license && (
          <>
            <p>
              License status · {license.status} · Device{" "}
              {license.device.slice(0, 8)}
            </p>
            {license.expires && (
              <p>
                Subscription ends {date(license.expires)} · Refresh by{" "}
                {date(license.refresh!)} · Offline access through{" "}
                {date(license.grace!)}
              </p>
            )}
            {license.status === "Grace" && (
              <p role="alert">
                Renew or refresh your activation to keep premium features.
                Online publishing requires an active subscription.
              </p>
            )}
          </>
        )}
        <p>
          Invoices, past documents, manual backups and data exports remain
          accessible on every plan.
        </p>
        <div className="plans">
          {plans.map(([title, details]) => (
            <article key={title} className={title === plan ? "selected" : ""}>
              <strong>{title}</strong>
              <p>{details}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="tools recovery">
        <h2>Activation & devices</h2>
        <p>
          Enter your issuer-provided code to activate, renew or review devices.
          Both apps share one seat on this Windows account. Codes are not
          stored.
        </p>
        {!connected && (
          <p>Start the desktop or browser launcher to manage devices.</p>
        )}
        <fieldset disabled={busy || !license}>
          <div className="choices">
            <label>
              Activation code
              <input
                name="activation"
                type="password"
                autoComplete="off"
                value={code}
                onChange={(e) => {
                  enter(e.target.value);
                  list([]);
                }}
              />
            </label>
            <label>
              Device name
              <input
                maxLength={60}
                value={label}
                onChange={(e) => name(e.target.value)}
              />
            </label>
            <button
              className="primary"
              disabled={!code.trim() || !label.trim()}
              onClick={() => manage("activate")}
            >
              Activate or refresh
            </button>
            <button
              disabled={!code.trim() || !label.trim()}
              onClick={() => manage("devices")}
            >
              Manage devices
            </button>
          </div>
          {devices.map((d) => (
            <div className="choices" key={d.installation}>
              <strong>{d.label}</strong>
              <span>
                {d.installation.slice(0, 8)} · {date(d.activated)}{" "}
                {d.installation === license?.device ? "· This device" : ""}
              </span>
              <button
                onClick={() => {
                  if (
                    confirm(
                      "Release this seat? Cloud writes stop immediately. Other offline devices retain access until their lease expires.",
                    )
                  )
                    void manage("release", d.installation);
                }}
              >
                Release seat
              </button>
            </div>
          ))}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {(busy || note) && (
          <p role="status">{busy ? "Checking subscription…" : note}</p>
        )}
      </section>
    </div>
  );
}
