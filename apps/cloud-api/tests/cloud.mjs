import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

async function mail(email, kind) {
  const dir = new URL("../../../.cloud-local/mail/", import.meta.url);
  for (const file of await readdir(dir)) {
    if (!file.endsWith(".json")) continue;
    const message = JSON.parse(await readFile(new URL(file, dir), "utf8"));
    if (message.email === email && message.kind === kind) return message.code;
  }
  throw Error("Test mail not delivered");
}
export async function cloudWorkflow(page) {
  let grant = "";
  const call = async (path, body, token = "", expected = 200) => {
    const response = await page.evaluate(
      async ({ path, body, token, grant }) => {
        const r = await fetch("https://localhost:7443/api/v1/" + path, {
          method: body ? "POST" : "GET",
          headers: {
            "Content-Type": "application/json",
            ...(grant ? { "X-Enavue-License": grant } : {}),
            ...(token ? { Authorization: "Bearer " + token } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        return { status: r.status, data: await r.json().catch(() => null) };
      },
      { path, body, token, grant },
    );
    assert.equal(
      response.status,
      expected,
      path + " status " + response.status,
    );
    return response.data;
  };
  const user = async () => {
    const email = randomUUID() + "@example.test",
      password = "Aa!9" + randomUUID();
    const input = { email, password };
    await call("account/register", input);
    await call("account/login", input, "", 400);
    await call("account/verify", { email, code: await mail(email, "verify") });
    return { ...input, ...(await call("account/login", input)) };
  };
  const a = await user(),
    b = await user();
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("link", { name: "Cloud sync" }).click();
  await page.getByLabel("Account email").fill(a.email);
  await page.getByLabel("Password", { exact: true }).fill(a.password);
  await click("Sign in");
  await click("Link this device");
  let attempts = 0;
  await page.route("https://localhost:7443/api/v1/spaces/*", async (route) => {
    if (route.request().method() === "POST")
      grant = route.request().headers()["x-enavue-license"] || grant;
    if (route.request().method() === "POST" && ++attempts === 1)
      return route.abort("internetdisconnected");
    await route.continue();
  });
  await click("Upload changes");
  await page.getByText(/Upload confirmed/).waitFor();
  assert.equal(attempts, 2);
  const [space] = await call("spaces", null, a.token);
  const path = "spaces/" + space.id;
  await call(path + "?after=0", null, "", 401);
  await call(path + "?after=0", null, b.token, 403);
  const { data } = await call(path + "?after=0", null, a.token);
  assert.equal(data.document.length, 1);
  const push = {
    data,
    operation: randomUUID(),
    expected: 1,
    device: randomUUID(),
  };
  const active = grant;
  grant = "";
  await call(path, push, a.token, 402);
  grant = active;
  const versions = await call(path + "/history", null, a.token);
  assert.equal(versions.length, 1);
  assert.equal(
    (await call(path + "/backup/1", null, a.token)).document.length,
    1,
  );
  await call(path + "/members", { email: b.email, role: "Viewer" }, a.token);
  await call(path + "?after=0", null, b.token);
  await call(path, push, b.token, 403);
  await call(
    path + "/members",
    { email: a.email, role: "Administrator" },
    b.token,
    403,
  );
  const invalid = structuredClone(push);
  invalid.data.document[0][11] = 1;
  await call(path, invalid, a.token, 422);
  await call(path, push, a.token);
  assert.equal((await call(path, push, a.token)).version, 2);
  await call(path, { ...push, operation: randomUUID() }, a.token, 409);
  await call(path + "?after=2", null, a.token, 204);
  await click("Refresh status");
  await click("Review download");
  await click("Apply cloud version");
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  await call(path + "/members", { email: b.email, role: "Remove" }, a.token);
  await call(path + "?after=0", null, b.token, 403);
  await call("account/forgot", { email: b.email });
  await call("account/reset", {
    email: b.email,
    password: "Zz!9" + randomUUID(),
    code: await mail(b.email, "reset"),
  });
  await call("spaces", null, b.token, 401);
  await call("logout", {}, a.token);
  await call("spaces", null, a.token, 401);
  console.log(
    "HTTPS registration, verification, login, upload, isolation, roles, validation, replay, conflicts, download, revocation, password reset and logout passed",
  );
}
