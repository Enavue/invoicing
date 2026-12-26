import { useState, useEffect } from "react";
import { readLicense, usePlan } from "./License";
import { connected, invoke } from "./transport";
import type { Profile } from "./workspace";
type State = {
  device: string;
  version: number;
  ack: number;
  expected: number;
  operation: string;
  conflict: number;
  id: string | null;
};
type Space = { id: string; role: string; version: number; name: string };
type Packet = { version: number; data: Record<string, unknown[][]> };
const modes = {
  login: "Sign in",
  register: "Register",
  verify: "Verify email",
  forgot: "Forgot password",
  reset: "Reset password",
};
type Mode = keyof typeof modes;
const local = <T,>(action: string, fields: object = {}) =>
  invoke<T>("sync_workspace", { input: { action, ...fields } });
// Never persist a credential in browser storage or the SQLite workspace.
let session = "";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function api<T>(path: string, body?: unknown, retries = 0): Promise<T> {
  const grant = path.startsWith("spaces/")
    ? (await readLicense()).token
    : undefined;
  const request = {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(grant ? { "X-Enavue-License": grant } : {}),
      ...(session ? { Authorization: "Bearer " + session } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  };
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch("https://localhost:7443/api/v1/" + path, {
        ...request,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      if (attempt < retries) {
        await pause(400 * 2 ** attempt);
        continue;
      }
      throw Error(
        "Cloud unavailable. Check the local HTTPS service. Your saved records remain on this device.",
      );
    }
    if (response.status === 401) {
      session = "";
      throw Error("Session expired. Sign in again.");
    }
    if (response.status === 403)
      throw Error(
        "This account or device does not have permission for this workspace.",
      );
    if (response.status === 429)
      throw Error("Too many attempts. Wait one minute and retry.");
    const result = await response.json().catch(() => null);
    if (response.status === 409)
      throw Error(
        "Conflict. Refresh status to compare both versions before continuing.",
      );
    if (!response.ok)
      throw Error(result?.title || "Request rejected. Review your details.");
    return result;
  }
}
export function CloudPanel({ profile }: { profile: Profile | null }) {
  const { online } = usePlan();
  const [history, record] = useState<
    { version: number; created: string; deviceId: string }[]
  >([]);
  async function archive(id: string, version: number) {
    const data = await api("spaces/" + id + "/backup/" + version);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
    );
    a.download = "Enavue-" + id + "-v" + version + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const [mode, setMode] = useState<Mode>("login"),
    [email, setEmail] = useState(""),
    [busy, setBusy] = useState(false),
    [note, say] = useState(""),
    [error, fail] = useState("");
  const [spaces, setSpaces] = useState<Space[]>([]),
    [state, setState] = useState<State | null>(null),
    [review, show] = useState<{
      space: Space;
      packet: Packet;
      state: State;
    } | null>(null);
  const [member, invite] = useState(""),
    [role, setRole] = useState("Viewer");
  const mine = spaces.find((s) => s.id === profile?.id);
  async function task(work: () => Promise<void>) {
    setBusy(true);
    say("");
    fail("");
    try {
      await work();
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    const all = await api<Space[]>("spaces", undefined, 2);
    setSpaces(all);
    let current = await local<State | null>("status");
    const cloud = all.find((s) => s.id === current?.id);
    if (
      current &&
      cloud &&
      cloud.version > current.expected &&
      current.version > current.ack
    ) {
      current = await local<State>("conflict", {
        ...current,
        remote: cloud.version,
      });
    }
    setState(current);
    show(null);
  }
  useEffect(() => {
    if (session) void task(refresh);
    // Reload this tab's account on return to the cloud page.
  }, []);
  async function publish() {
    const data = await local<State & { data: unknown }>("export");
    if (!profile || profile.id !== data.id)
      throw Error("Review your business first.");
    const result = await api<{ version: number }>(
      "spaces/" + profile.id,
      {
        expected: data.expected,
        operation: data.operation,
        device: data.device,
        data: data.data,
      },
      2,
    );
    await local("ack", {
      expected: data.expected,
      version: data.version,
      device: data.device,
      remote: result.version,
    });
    await refresh();
    say("Upload confirmed · cloud version " + result.version);
  }
  async function preview(space: Space) {
    const device = await local<State>("link");
    const packet = await api<Packet | null>(
      "spaces/" + space.id + "?after=" + device.expected,
      undefined,
      2,
    );
    if (!packet) {
      say("No newer cloud version.");
      return;
    }
    show({ space, packet, state: device });
  }
  const conflict = !!state && state.conflict > state.expected;
  return (
    <div className="sales">
      <section className="tools recovery">
        <h2>Optional cloud workspace</h2>
        {!online && (
          <p>
            Activate Business under License to publish or manage team access.
            Sign in to retrieve existing records.
          </p>
        )}
        <p>
          HTTPS · localhost:7443 · Local records stay available offline. A
          downloaded copy remains on this Windows account after sign-out.
        </p>
        {!connected ? (
          <p>Open the connected browser or desktop app.</p>
        ) : !session ? (
          <form
            key={mode}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void task(async () => {
                const result = await api<{ token: string }>("account/" + mode, {
                  email,
                  password: form.get("password") || "",
                  code: form.get("code") || "",
                });
                if (mode === "login") {
                  session = result.token;
                  await refresh();
                  say("Signed in.");
                } else if (mode === "register" || mode === "forgot") {
                  setMode(mode === "register" ? "verify" : "reset");
                  say(
                    "Check your email for the code. Development mail is in .cloud-local/mail.",
                  );
                } else {
                  setMode("login");
                  say("Complete. Sign in to continue.");
                }
              });
            }}
          >
            <h3>{modes[mode]}</h3>
            <div className="choices">
              <label>
                Account email
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              {mode !== "forgot" && mode !== "verify" && (
                <label>
                  Password
                  <input
                    type="password"
                    name="password"
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    minLength={12}
                    required
                  />
                </label>
              )}
              {(mode === "verify" || mode === "reset") && (
                <label>
                  Email code
                  <input name="code" required autoComplete="one-time-code" />
                </label>
              )}
              <button disabled={busy} className="primary">
                {modes[mode]}
              </button>
            </div>
            <div className="choices">
              {(Object.keys(modes) as Mode[])
                .filter((m) => m !== mode)
                .map((m) => (
                  <button
                    disabled={busy}
                    key={m}
                    type="button"
                    onClick={() => {
                      setMode(m);
                      fail("");
                      say("");
                    }}
                  >
                    {modes[m]}
                  </button>
                ))}
            </div>
          </form>
        ) : (
          <fieldset disabled={busy}>
            <div className="choices">
              <button onClick={() => task(refresh)}>Refresh status</button>
              <button
                onClick={() =>
                  task(async () => {
                    try {
                      await api("logout", {});
                    } finally {
                      session = "";
                      setSpaces([]);
                      setState(null);
                      show(null);
                      say("Signed out locally.");
                    }
                  })
                }
              >
                Sign out
              </button>
            </div>
            <h3>{profile?.name ?? "Choose a workspace"}</h3>
            <p>
              Linking enables a device-specific series for new invoices and
              quotes. Uploads include the complete saved ledger. Use Refresh
              status after edits or reconnecting.
            </p>
            {!state && profile && (
              <button
                onClick={() =>
                  task(async () => {
                    await local("link");
                    await refresh();
                  })
                }
              >
                Link this device
              </button>
            )}
            {state && profile && (
              <>
                <p>
                  Device {state.device.slice(0, 8)} ·{" "}
                  {state.version - state.ack} pending changes · Last synced
                  version {state.expected} · Cloud version{" "}
                  {mine?.version ?? "—"}
                </p>
                {conflict && (
                  <p role="alert">
                    Conflict. Keep this copy offline or review the cloud
                    version. Downloading saves a local backup first. To combine
                    changes, re-enter the missing entries after reviewing both
                    copies.
                  </p>
                )}
                <div className="choices">
                  {(!mine ||
                    ["Owner", "Accountant", "Administrator"].includes(
                      mine.role,
                    )) && (
                    <button
                      className="primary"
                      disabled={!online || state.version === state.ack}
                      onClick={() => task(publish)}
                    >
                      {conflict ? "Retry pending upload" : "Upload changes"}
                    </button>
                  )}
                  {conflict && (
                    <button
                      onClick={() =>
                        task(async () =>
                          say(
                            "Kept local copy · " +
                              (await invoke<string>("backup")),
                          ),
                        )
                      }
                    >
                      Keep local backup
                    </button>
                  )}
                </div>
              </>
            )}
            <h3>Memberships</h3>
            {spaces.map((s) => (
              <div key={s.id} className="choices">
                <span>
                  {s.name} · {s.role} · v{s.version}
                </span>
                <button onClick={() => task(() => archive(s.id, s.version))}>
                  Export latest JSON
                </button>
                {(!profile || profile.id === s.id) && (
                  <button onClick={() => task(() => preview(s))}>
                    Review download
                  </button>
                )}
              </div>
            ))}
            {review && (
              <div className="restore">
                <p>
                  {review.space.name} · v{review.packet.version} ·{" "}
                  {review.packet.data.document?.length} documents ·{" "}
                  {review.packet.data.payment?.length} payments. This replaces
                  local records. Save edits and close other windows first.
                </p>
                <div className="choices">
                  <button
                    onClick={() =>
                      task(async () => {
                        if (
                          !confirm(
                            "Replace local records with this cloud version?",
                          )
                        )
                          return;
                        const result = await local<{ safety: string | null }>(
                          "pull",
                          {
                            state: review.state,
                            remote: review.packet.version,
                            id: review.space.id,
                            data: review.packet.data,
                            confirm: "REPLACE",
                          },
                        );
                        alert(
                          "Download applied." +
                            (result.safety
                              ? " Safety copy · " + result.safety
                              : ""),
                        );
                        location.reload();
                      })
                    }
                  >
                    Apply cloud version
                  </button>
                  <button onClick={() => show(null)}>Keep local version</button>
                </div>
              </div>
            )}
            {mine && online && (
              <>
                <button
                  onClick={() =>
                    task(async () =>
                      record(await api("spaces/" + mine.id + "/history")),
                    )
                  }
                >
                  Cloud history
                </button>
                {history.map((h) => (
                  <div className="choices" key={h.version}>
                    <span>
                      v{h.version} · {new Date(h.created).toLocaleString()} ·
                      Device {h.deviceId.slice(0, 8)}
                    </span>
                    <button
                      onClick={() => task(() => archive(mine.id, h.version))}
                    >
                      Export snapshot
                    </button>
                  </div>
                ))}
              </>
            )}
            {mine?.role === "Owner" && (
              <>
                <h3>Manage access</h3>
                <p>
                  Administrators and accountants may publish. Staff and viewers
                  can download. Only owners change membership.
                </p>
                <div className="choices">
                  <label>
                    Verified account
                    <input
                      type="email"
                      value={member}
                      onChange={(e) => invite(e.target.value)}
                    />
                  </label>
                  <label>
                    Role
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                    >
                      {[
                        "Viewer",
                        "Staff",
                        "Accountant",
                        "Administrator",
                        "Remove",
                      ].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    disabled={!member || (!online && role !== "Remove")}
                    onClick={() =>
                      task(async () => {
                        if (confirm(role + " access for " + member + "?")) {
                          await api("spaces/" + mine.id + "/members", {
                            email: member,
                            role,
                          });
                          say("Membership updated.");
                          invite("");
                        }
                      })
                    }
                  >
                    Update access
                  </button>
                </div>
              </>
            )}
          </fieldset>
        )}
        {busy && <p role="status">Connecting…</p>}
        {note && <p role="status">{note}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}
