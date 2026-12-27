import { isTauri, invoke as tauri } from "@tauri-apps/api/core";
export const native = isTauri();
const session = "enavue-access";
function connect() {
  if (native || location.hostname !== "127.0.0.1") return null;
  const key = location.hash.match(/^#connect=([0-9a-f]{64})$/)?.[1];
  if (key) {
    history.replaceState(null, "", location.pathname);
    sessionStorage.setItem(session, key);
  }
  return sessionStorage.getItem(session);
}
const access = connect();
let unlockToken = "";
export function setUnlockToken(value: string) {
  unlockToken = value;
}

export const connected = native || !!access;

export async function invoke<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  if (native) return tauri<T>(command, args);
  if (!access) throw "Start Enavue Browser on this computer.";
  let response: Response;
  try {
    response = await fetch("/api", {
      method: "POST",
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(
        command === "access" ||
          command === "automation" ||
          command === "recovery" ||
          command === "backup"
          ? 180000
          : 20000,
      ),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + access,
      },
      body: JSON.stringify({
        command,
        args: { ...args, session: unlockToken },
      }),
    });
  } catch {
    throw "Browser connection lost. Reopen Enavue Browser and check existing records before trying again.";
  }
  if (response.status === 403)
    throw "Your local session ended. Reopen Enavue Browser.";
  if (!response.ok) {
    const issue = await response.json().catch(() => null);
    throw issue?.error || "The local server could not complete the operation.";
  }
  return response.json();
}
