// Injected by the test harness only. The real React form talks to a temporary SQLite file.
window.addEventListener("DOMContentLoaded", async () => {
  const find = (s) => document.querySelector(s);
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function until(check, label, attempts = 160) {
    for (let i = 0; i < attempts; i++) {
      const value = check();
      if (value) return value;
      const error = find("[role=alert]");
      if (error) throw Error(label + " " + error.textContent);
      await delay(100);
    }
    throw Error(label + " " + (find("main")?.innerText ?? "").slice(0, 400));
  }
  async function click(label) {
    const button = await until(
      () =>
        [...document.querySelectorAll("main button")].find(
          (b) =>
            (b.textContent.trim() === label ||
              b.getAttribute("aria-label") === label) &&
            b.matches(":enabled"),
        ),
      label,
    );
    button.click();
    await delay(120);
  }
  async function fill(selector, value) {
    const el = await until(() => find(selector), selector);
    if (el.tagName === "SELECT") {
      el.value = value === true ? el.options[1].value : value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await delay(70);
  }
  try {
    const next = "synthetic-next-workspace";
    if (sessionStorage.getItem("rotation-check")) {
      sessionStorage.removeItem("rotation-check");
      await fill('[name="phrase"]', next);
      await click("Unlock");
      await until(
        () =>
          find("button.account")?.textContent.includes("Synthetic Test Studio"),
        "Rekeyed studio",
        800,
      );
      if (!find(".biz-links")) find("button.account").click();
      await click("Local accounts");
      await until(
        () => document.body.innerText.includes("Password reset required"),
        "Staff reset",
      );
      document.title = "smoke-ok";
      return;
    }
    await fill('[name="phrase"]', "synthetic-test-workspace");
    if (window.createProfile)
      await fill('[name="confirm"]', "synthetic-test-workspace");
    await click(window.createProfile ? "Encrypt and open" : "Unlock");
    await until(
      () => find('button[aria-label="Lock workspace"]'),
      "workspace login",
      500,
    );
    if (window.createProfile) {
      if (window.paidCode) {
        (
          await until(() => find('nav a[href*="license"]'), "License link")
        ).click();
        await fill("input[name=activation]", window.paidCode);
        await click("Activate or refresh");
        await until(
          () => find("main")?.textContent.includes("Activation verified."),
          "Activate",
        );
        find('nav a[href*="dashboard"]').click();
      }
      await fill("input[name=name]", "Synthetic Test Studio");
      await fill("form select", "EUR");
      await click("Continue");
      await fill("input[name=email]", "studio@example.test");
      if (window.paidCode) await fill("select[name=template]", "Corporate");
      await fill("select[name=spacing]", "Compact");
      await click("Continue");
      await fill("input[name=tax]", "10");
      await click("Create workspace");
    }
    await until(
      () =>
        find(".summary h2")?.textContent === "Synthetic Test Studio" &&
        find(".metrics")?.textContent.includes("EUR"),
      "workspace",
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true }),
    );
    await until(() => find("dialog")?.open, "search");
    find("dialog").close();
    if (window.createProfile) {
      window.confirm = () => true;
      await click("Create first customer");
      await fill("input[name=name]", "Sample Client");
      await click("Save customer");
      await until(
        () => find(".first-invoice")?.textContent.includes("STEP 2 OF 3"),
        "customer committed",
      );
      find('nav a[href*="products"]').click();
      await click("New item");
      await fill("input[name=name]", "Consulting");
      await fill("input[name=price]", "125");
      await click("Save item");
      await until(
        () => find("tbody")?.textContent.includes("Consulting"),
        "catalog",
      );
      find('nav a[href*="quotations"]').click();
      await click("New quotation");
      await fill("select[name=customer]", true);
      await fill(".lineTitle select", true);
      await fill("[name=qty]", "2");
      await until(
        () => find(".previewTotal")?.textContent.includes("275.00"),
        "calculation",
      );
      await click("Save draft & preview");
      await until(
        () =>
          find(
            window.paidCode
              ? ".paper.Corporate.Compact"
              : ".paper.Modern.Compact",
          ),
        "template and spacing",
      );
      await click("Mark sent");
      await until(
        () => find(".paper")?.textContent.includes("QUO-00001"),
        "quotation number",
      );
      await click("Export PDF");
      await until(
        () => find(".preview .notice")?.textContent.includes("PDF saved"),
        "quotation PDF",
      );
      await click("Accept");
      await click("Convert to invoice");
      await click("Issue invoice");
      await until(
        () => find(".paper")?.textContent.includes("INV-00001"),
        "issue",
      );
      await click("Export PDF");
      await until(
        () => find(".preview .notice")?.textContent.includes("PDF saved"),
        "pdf",
      );
      await click("Record payment");
      await fill("input[name=amount]", "75");
      await click("Save payment");
      await until(
        () => find(".paper")?.textContent.includes("Receipt"),
        "receipt",
      );
      await click("Export PDF");
      await until(
        () => find(".preview .notice")?.textContent.includes("PDF saved"),
        "receipt PDF",
      );
      await click("Invoice");
      await click("Duplicate");
      await until(() => find(".line"), "duplicate");
      for (let i = 1; i <= 32; i++) {
        await click("Add line");
        await fill(
          "form > .line:nth-child(" + (i + 3) + ") input[name=description]",
          "Extra row " + i,
        );
      }
      await click("Save draft & preview");
      await until(
        () => find(".paper")?.textContent.includes("Extra row 32"),
        "long draft",
      );
      await click("Export PDF");
      await until(
        () => find(".preview .notice")?.textContent.includes("PDF saved"),
        "multi-page PDF",
      );
    } else {
      await until(
        () =>
          find(".metrics")?.textContent.includes("200.00") &&
          find("tbody")?.textContent.includes("Partially paid"),
        "partial balance after restart",
      );
      window.confirm = () => true;
      find('nav a[href*="automation"]').click();
      const upcoming = await until(
        () => find(".autoCheck input"),
        "Upcoming payments",
      );
      upcoming.click();
      (
        await until(() => find(".automation summary"), "Upcoming invoice")
      ).click();
      await until(
        () => find(".automation textarea")?.value.includes("EUR 200.00"),
        "Reminder amount",
      );
      if (window.assistantTest) {
        await click("Analyze invoices");
        await until(
          () => find(".automation")?.innerText.includes("Available · 1"),
          "Invoice analysis",
        );
        const canvas = document.createElement("canvas");
        canvas.width = 900;
        canvas.height = 260;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, 900, 260);
        ctx.fillStyle = "black";
        ctx.font = "54px Arial";
        ctx.fillText("Total EUR 125.00", 40, 120);
        const files = new DataTransfer();
        files.items.add(
          new File([await new Promise((r) => canvas.toBlob(r))], "test.png", {
            type: "image/png",
          }),
        );
        const upload = find(".automation input[type=file]");
        upload.files = files.files;
        upload.dispatchEvent(new Event("change", { bubbles: true }));
        await until(
          () => find(".automation")?.innerText.includes("EUR 125.00"),
          "OCR result",
          700,
        );
        await click("Review as new draft");
        await until(
          () => find("input[name=price]")?.value === "125.00",
          "OCR draft",
        );
        await click("Cancel");
      }
      find('nav a[href*="payments"]').click();
      await until(
        () => find(".panel h2")?.textContent === "Payment history",
        "payment list",
      );
      await click("INV-00001");
      await click("Reverse payment");
      await fill(
        '[placeholder="Reason for correction"]',
        "Synthetic correction",
      );
      await click("Confirm reversal");
      await until(
        () => find(".paper")?.textContent.includes("Reversed"),
        "reverse",
      );
      await click("Invoice");
      await until(
        () => find(".totals b")?.textContent === "EUR 275.00",
        "restored balance",
      );
    }
    if (!window.createProfile && window.cloudAccount) {
      const account = JSON.parse(window.cloudAccount);
      find('nav a[href*="cloud"]').click();
      await fill("input[type=email]", account.email);
      await fill("input[type=password]", account.password);
      await click("Sign in");
      await click("Link this device");
      await click("Upload changes");
      await until(
        () => find("[role=status]")?.textContent.includes("Upload confirmed"),
        "Desktop sync",
      );
      await click("Sign out");
    }
    if (window.createProfile) {
      find("button.account").click();
      await click("Edit details");
      if (
        find('[name="name"]')?.value !== "Synthetic Test Studio" ||
        find(".setup .eyebrow")
      )
        throw Error("Existing profile opened setup");
      await click("← Business overview");
      await click("Activity history");
      await until(
        () => find(".manage tbody")?.innerText.includes("owner"),
        "Owner activity",
      );
      await click("← Business overview");
      await click("Backup & restore");
      await fill('[name="destination"]', "Test drive");
      await fill('[name="interval"]', "1");
      await click("Save offsite schedule");
      await until(
        () => document.body.innerText.includes("Destination copy verified."),
        "offsite",
      );
      const secret = "test-only-" + crypto.randomUUID();
      await fill('[name="secret"]', secret);
      await fill('[name="repeat"]', secret);
      await click("Create encrypted backup");
      await until(
        () => document.body.innerText.includes("Encrypted backup verified"),
        "protected copy",
        500,
      );
    }
    if (!window.createProfile) {
      find('nav a[href*="settings"]').click();
      await click("Local accounts");
      await fill('[name="username"]', "desktopuser");
      await fill('[name="role"]', "Accountant");
      const pw = "desktop-" + crypto.randomUUID();
      await fill('[name="phrase"]', pw);
      await fill('[name="confirm"]', pw);
      await fill('[name="ownerPassword"]', "synthetic-test-workspace");
      await click("Create local account");
      await until(
        () => document.body.innerText.includes("desktopuser · Accountant"),
        "local account",
        500,
      );
      await click("← Business overview");
      await click("Password & recovery");
      await fill(
        '.key-panel section:first-child [name="current"]',
        "synthetic-test-workspace",
      );
      await click("Generate recovery code");
      const code = await until(
        () => find('[name="generated"]')?.value,
        "Recovery enrollment",
        800,
      );
      await fill('[name="code"]', code);
      await click("Enable recovery");
      await until(
        () => document.body.innerText.includes("Recovery enabled."),
        "Activation",
        500,
      );
      await fill(
        '.key-panel section:nth-child(2) [name="current"]',
        "synthetic-test-workspace",
      );
      await fill('[name="phrase"]', next);
      await fill('[name="confirm"]', next);
      find('[name="ack"]').click();
      sessionStorage.setItem("rotation-check", "1");
      await click("Change password and rotate key");
      await until(() => false, "Rotation reload", 1100);
    }
    document.title = "smoke-ok";
  } catch (error) {
    document.title = "smoke-error " + error.message;
  }
});
