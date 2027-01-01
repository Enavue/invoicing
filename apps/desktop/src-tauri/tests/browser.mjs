import { chromium } from "playwright-core";
import { writeFile, mkdir, copyFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
const url = process.env.ENAVUE_BROWSER_TEST;
assert.ok(url?.startsWith("http://127.0.0.1:"));
const managed = process.env.ENAVUE_MANAGED_TEST === "1";
const root = process.env.ENAVUE_TEST_DIR;
if (managed) {
  await mkdir(join(root, "exports"));
  await mkdir(join(root, "backups"));
  await writeFile(join(root, ".enavue-data"), "1", { flag: "wx" });
}
const out = "target/browser-test";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({
  viewport: { width: 1320, height: 900 },
  acceptDownloads: true,
});
page.setDefaultTimeout(45000);
page.on("pageerror", (e) => console.error(e.message));
const click = async (name) =>
  page.getByRole("button", { name, exact: true }).click();
const field = (key) => page.locator('[name="' + key + '"]');
page.on("dialog", (d) => d.accept());
async function exported(button, ext, output) {
  const event = page.waitForEvent(managed ? "dialog" : "download");
  await click(button);
  const result = await event;
  if (managed) {
    const path = result.message().replace(/^Saved to /, "");
    assert.ok(path.startsWith(join(root, "exports", "Enavue-")), path);
    assert.ok(path.endsWith("." + ext));
    if (output) await copyFile(path, output);
  } else if (output) await result.saveAs(output);
  else assert.ok(result.suggestedFilename().endsWith("." + ext));
}
try {
  const password = "test-" + crypto.randomUUID();
  async function unlock() {
    await field("phrase").fill(password);
    await click("Unlock");
    await page
      .getByRole("button", { name: "Lock workspace" })
      .waitFor({ timeout: 60000 });
  }
  await page.goto(url);
  await field("phrase").fill(password);
  await field("confirm").fill(password);
  await click("Encrypt and open");
  await page
    .getByRole("button", { name: "Lock workspace" })
    .waitFor({ timeout: 60000 });
  await click("Lock workspace");
  await unlock();
  const code = process.env.ENAVUE_TEST_LICENSE;
  await page.getByRole("link", { name: "License", exact: true }).click();
  await page.getByText("Subscription · Starter").waitFor();
  if (code) {
    await field("activation").fill(code);
    await click("Activate or refresh");
    await page.getByText("Activation verified.").waitFor();
    await page.reload();
    await unlock();
    await page.getByText("Subscription · Business").waitFor();
  }
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await field("name").fill("Northwind Studio");
  assert.equal(page.url().includes("connect="), false);
  await click("Continue");
  await field("email").fill("billing@example.test");
  await click("Continue");
  await click("Create workspace");
  await page.getByText(/STEP 1 OF 3/).waitFor();
  await click("Create first customer");
  await field("name").fill("Test Customer");
  await click("Save customer");
  await page.getByText(/STEP 2 OF 3/).waitFor();
  await click("Start a draft");
  await field("customer").selectOption({ index: 1 });
  await field("description").fill("Studio consultation");
  await field("price").fill("200");
  const dates = page.locator(".draft input[type=date]");
  await dates.last().fill(await dates.first().inputValue());
  await click("Save draft & preview");
  await page
    .getByRole("button", { name: "Issue invoice", exact: true })
    .waitFor();
  await page.reload();
  await unlock();
  await page.getByText(/STEP 3 OF 3/).waitFor();
  await click("Review draft");
  await click("Issue invoice");
  await page
    .locator('.preview[aria-busy="false"] .paper')
    .getByText("INV-00001", { exact: true })
    .first()
    .waitFor();
  await page
    .locator(".preview summary")
    .filter({ hasText: "Print preview" })
    .click();
  for (const template of code
    ? ["Classic", "Minimal", "Corporate", "Modern"]
    : ["Modern"]) {
    await page
      .getByRole("combobox", { name: "Template" })
      .selectOption(template);
    await page.locator(".paper." + template).waitFor();
    assert.match(await page.locator(".paper").innerText(), /INV-00001/);
    await page.pdf({
      path: join(out, template + ".pdf"),
      preferCSSPageSize: true,
      printBackground: true,
    });
  }
  await page.getByLabel("Spacing").selectOption("Compact");
  await page.getByRole("combobox", { name: "Ink" }).selectOption("Monochrome");
  await page.locator(".paper.Compact.Monochrome").waitFor();
  await click("Reset preview");
  await click("Record payment");
  await field("amount").fill("75");
  await click("Save payment");
  await page
    .locator(".paper")
    .getByText(/Payment recorded/)
    .waitFor();
  await page.pdf({ path: join(out, "receipt.pdf"), preferCSSPageSize: true });
  await page.reload();
  await unlock();
  await page
    .locator(".metrics")
    .getByText(/125.00/)
    .waitFor();
  assert.equal(await page.locator(".first-invoice").count(), 0);
  await page.screenshot({ path: join(out, "dashboard.png") });
  await writeFile(join(process.env.ENAVUE_TEST_DIR, "saved"), "ok");
  await page.locator(".metrics").getByText(/0.00/).first().waitFor();
  await page
    .locator("tbody")
    .getByText("Unpaid", { exact: false })
    .first()
    .waitFor();
  assert.ok((await page.locator(".metrics").innerText()).includes("PKR 0.00"));
  console.log(
    "Edge created profile, customer, invoice and partial payment. Native reversal appeared in Edge.",
  );
  await page.getByText(/1 payment reminder ready/).click();
  await page.locator(".automation summary").first().click();
  assert.match(
    await page.getByLabel("Reminder draft").inputValue(),
    /PKR 200.00/,
  );
  await exported("Calendar file", "ics");
  if (process.env.ENAVUE_ASSISTANT_TEST) {
    await click("Analyze invoices");
    await page.getByText(/Available · 1/).waitFor({ timeout: 60000 });
    await click("Send to local n8n");
    await page.getByText("Accepted by n8n").waitFor();
    await page
      .getByLabel("Read invoice file")
      .setInputFiles(join(out, "Modern.pdf"));
    await page.getByText(/PDF text/).waitFor({ timeout: 60000 });
    assert.match(
      await page.getByLabel("Extracted text").inputValue(),
      /INV-00001/,
    );
    await click("Review as new draft");
    assert.equal(await field("price").inputValue(), "200.00");
    await click("Cancel");
    console.log(
      "Local extraction, review, reminders, calendar, analysis and n8n passed.",
    );
  }
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await page.getByLabel("Report type").selectOption({ label: "Collections" });
  await page
    .locator(".report")
    .getByText("Reversal", { exact: true })
    .waitFor();
  for (const [button, ext] of [
    ["CSV", "csv"],
    ["Excel", "xlsx"],
  ]) {
    await exported(button, ext, join(out, "collections." + ext));
  }
  await page.pdf({
    path: join(out, "collections.pdf"),
    preferCSSPageSize: true,
  });
  await page.screenshot({ path: join(out, "reports.png") });
  console.log("Report exports downloaded.");
  const reports = page.getByLabel("Report type");
  assert.equal(await reports.locator("option").count(), code ? 8 : 3);
  for (const option of await reports.locator("option").allTextContents()) {
    await reports.selectOption({ label: option });
    await page
      .locator(".report-title")
      .getByText(option, { exact: false })
      .first()
      .waitFor();
  }
  await reports.selectOption({ label: "Invoice summary" });
  await page.getByLabel("Closing status").selectOption("Unpaid");
  await page.locator(".report tbody").getByText("INV-00001").waitFor();
  await page.locator("button.account").click();
  await page.getByText("BUSINESS OVERVIEW", { exact: true }).waitFor();
  assert.equal(await page.getByText(/Step 1 of 3/i).count(), 0);
  await click("Edit details");
  assert.equal(await field("name").inputValue(), "Northwind Studio");
  assert.equal(
    await page.getByRole("button", { name: "Next", exact: true }).count(),
    0,
  );
  await click("← Business overview");
  await click("Contact & branding");
  assert.equal(await field("email").inputValue(), "billing@example.test");
  await click("← Business overview");
  await click("Invoice defaults");
  await field("prefix").waitFor();
  await click("← Business overview");
  await click("Activity history");
  await page
    .getByRole("cell", { name: "Payment", exact: true })
    .first()
    .waitFor();
  await click("← Business overview");
  await click("Backup & restore");
  await mkdir(join(root, "test-drive"));
  await field("destination").selectOption("Test drive");
  await field("interval").selectOption("24");
  await click("Save offsite schedule");
  await page.getByText("Destination copy verified.").waitFor();
  await click("Run saved plan now");
  await page.getByText("Destination copy verified.").waitFor();
  assert.equal(
    (await readdir(join(root, "test-drive", "Enavue Backups"))).length,
    1,
  );
  console.log("Offsite destination verified.");
  await click("Create backup");
  await page.getByText(/Backup verified/).waitFor();
  if (managed)
    assert.ok(
      (await readdir(join(root, "backups"))).some((name) =>
        name.endsWith(".enavue"),
      ),
    );
  console.log("Manual backup verified.");
  if (!code) {
    const sample = "test-only-" + crypto.randomUUID();
    await field("secret").fill(sample);
    await field("repeat").fill(sample);
    await click("Create encrypted backup");
    await page
      .getByText(/Encrypted backup verified/)
      .waitFor({ timeout: 60000 });
    const encrypted = page
      .getByLabel("Saved backups")
      .locator("option")
      .filter({ hasText: /^Enavue-[0-9a-f].*\.enavue$/ });
    await page
      .getByLabel("Saved backups")
      .selectOption({ label: await encrypted.innerText() });
    await page.getByLabel("Unlock backup").fill(sample);
    await click("Validate backup");
    await page.getByText(/Verified · Northwind/).waitFor({ timeout: 60000 });
    console.log("Encrypted backup reopened.");
  }
  if (!code) {
    await click("← Business overview");
    await click("Local accounts");
    const guest = "Viewer-" + crypto.randomUUID();
    await field("username").fill("reviewer");
    await field("ownerPassword").fill(password);
    const accounts = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Local accounts" }) })
      .last();
    await accounts.locator('[name="phrase"]').fill(guest);
    await accounts.locator('[name="confirm"]').fill(guest);
    await click("Create local account");
    await page.getByText("Account saved.").waitFor({ timeout: 60000 });
    await click("Suspend");
    await click("Resume");
    await click("Lock workspace");
    await page.getByRole("button", { name: "Unlock", exact: true }).waitFor();
    await field("username").fill("reviewer");
    await field("phrase").fill(guest);
    await click("Unlock");
    await page.getByText("reviewer · Viewer").waitFor({ timeout: 60000 });
    assert.equal(await page.getByRole("link", { name: "Settings" }).count(), 0);
    assert.equal(
      await page.getByRole("button", { name: "New invoice" }).count(),
      0,
    );
    console.log("Starter workflow and viewer login passed");
    await click("Lock workspace");
    await unlock();
    if (!(await page.locator(".biz-links").count()))
      await page.locator("button.account").click();
    await click("Password & recovery");
    const security = page.locator(".key-panel section").first();
    await security.locator('[name="current"]').fill(password);
    await click("Generate recovery code");
    const recovery = await field("generated").inputValue({ timeout: 90000 });
    assert.equal(recovery.length, 43);
    await field("code").fill(recovery);
    await click("Enable recovery");
    await page.getByText(/Recovery enabled\./).waitFor();
    await click("Lock workspace");
    await click("Forgot owner password?");
    const replacement = "new-" + crypto.randomUUID();
    await field("code").fill(recovery);
    await field("phrase").fill(replacement);
    await field("confirm").fill(replacement);
    await field("ack").check();
    await click("Reset owner password");
    await page
      .getByText("Password reset", { exact: true })
      .waitFor({ timeout: 120000 });
    await click("Back to sign in");
    await field("phrase").fill(replacement);
    await click("Unlock");
    await page
      .locator("button.account")
      .filter({ hasText: "Northwind Studio" })
      .waitFor({ timeout: 90000 });
    if (!(await page.locator(".biz-links").count()))
      await page.locator("button.account").click();
    await click("Local accounts");
    await page
      .getByText(/reviewer · Viewer · Password reset required/)
      .waitFor();
    console.log("Owner recovery, key change and retained business verified.");
    process.exitCode = 0;
  } else {
    await page.getByRole("link", { name: "Customers", exact: true }).click();
    await page
      .locator(".tools summary")
      .filter({ hasText: "Import & export" })
      .click();
    await page.locator("input[type=file]").setInputFiles({
      name: "clients.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "name,phone,email,billing,shipping,taxId,notes,archived\\nAtlas,+123,atlas@example.test,,,,,0\\nWest,,,,,,,0".replaceAll(
          "\\n",
          "\n",
        ),
      ),
    });
    await click("Import 2 records");
    await page.getByText("Imported 2 records.").waitFor();
    await page.getByRole("link", { name: "Products & Services" }).click();
    await page
      .locator(".tools summary")
      .filter({ hasText: "Import & export" })
      .click();
    await page.locator("input[type=file]").setInputFiles({
      name: "items.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "name,sku,kind,category,description,unit,price,tax,archived\nStudio,A1,Service,Design,,hour,42.25,5,0\nPaper,B2,Product,Materials,,pack,2,0,0",
      ),
    });
    await click("Import 2 records");
    await page.getByText("Imported 2 records.").waitFor();
    for (const [button, ext] of [
      ["Export CSV", "csv"],
      ["Export Excel", "xlsx"],
    ]) {
      await exported(button, ext, join(out, "items." + ext));
    }
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await click("Backup & restore");
    await page.getByLabel("Saved backups").selectOption({ index: 1 });
    await page.getByLabel("Unlock backup").fill(password);
    await click("Validate backup");
    await page.getByText(/Verified · Northwind/).waitFor();
    await page.getByLabel("Type RESTORE to confirm").fill("RESTORE");
    // Force a revision poll before acknowledging the restore.
    const refreshed = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api") &&
        r.request().postDataJSON()?.command === "read_workspace",
    );
    await click("Restore workspace");
    await page.getByText(/Workspace restored/).waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await refreshed;
    await click("Open restored workspace");
    await page.getByRole("link", { name: "Customers", exact: true }).click();
    await page.getByText("Test Customer", { exact: true }).first().waitFor();
    assert.equal(await page.getByText("Atlas", { exact: true }).count(), 0);
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await click("Backup & restore");
    await field("folder").fill("Daily");
    await field("hours").selectOption("24");
    await click("Save backup preferences");
    await page.getByText(/Backup preferences saved/).waitFor();
    assert.equal(
      await page.getByLabel("Saved backups").locator("option").count(),
      2,
    );
    console.log(
      "Templates, customer CSV import, validated restore and scheduled snapshot passed.",
    );
    if (process.env.ENAVUE_TEST_CLOUD === "1") {
      const { cloudWorkflow } =
        await import("../../../cloud-api/tests/cloud.mjs");
      await cloudWorkflow(page);
    }
    await page.getByRole("link", { name: "License", exact: true }).click();
    await field("activation").fill(code);
    await click("Manage devices");
    await page
      .locator(".choices")
      .filter({ hasText: "This device" })
      .getByRole("button", { name: "Release seat" })
      .click();
    await page.getByText("Device released.").waitFor();
    await page.getByText("Subscription · Starter").waitFor();
    await page.getByRole("link", { name: "Reports", exact: true }).click();
    await page.getByLabel("Report type").waitFor();
    assert.equal(
      await page.getByLabel("Report type").locator("option").count(),
      3,
    );
    await exported("CSV", "csv");
    console.log("License release and Starter export passed.");
  }
} catch (error) {
  if (await field("generated").count())
    await field("generated").evaluate((el) => {
      el.value = "";
    });
  console.error((await page.locator("body").innerText()).slice(0, 900));
  await page.screenshot({ path: join(out, "failure.png") });
  throw error;
} finally {
  await browser.close();
}
