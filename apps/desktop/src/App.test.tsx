import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { App } from "./App";
import { request } from "./workspace";
import {
  defaults,
  overdue,
  settlement,
  status,
  money,
  type Doc,
} from "./sales";
import examples from "../../../packages/contracts/workspace.json";
vi.mock("./License", () => ({
  usePlan: () => ({ paid: false, business: false }),
}));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  localStorage.clear();
});
function launch() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
test.each(examples)("validates shared request $input", ({ input, valid }) => {
  expect(request.safeParse(input).success).toBe(valid);
});
test("validates and saves a new business with the selected currency", async () => {
  const business = {
    name: "Test Studio",
    currency: "USD",
    revision: 1,
    id: "7df34fce-3fe0-4a1c-a34f-8e916111fb5a",
  };
  const ledger = {
    profile: 1,
    today: "2026-04-01",
    version: 1,
    customers: [],
    items: [],
    documents: [],
    payments: [],
    audit: [],
  };
  // A focus event or a four-second revision poll can occur between any two clicks.
  let saved = false;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    switch (command) {
      case "read_workspace":
        return saved ? business : null;
      case "save_workspace":
        saved = true;
        return business;
      case "ledger":
        return ledger;
      case "revision":
        return {
          profile: saved ? 1 : 0,
          version: saved ? 1 : 0,
          today: ledger.today,
        };
      case "recovery":
        if (
          (args as { input?: { action?: string } })?.input?.action === "offsite"
        )
          return {
            target: "",
            hours: 0,
            rev: 1,
            choices: [],
            error: "",
            checked: null,
            saved: null,
            file: "",
          };
        return {
          files: [],
          error: "",
          base: "Local",
          folder: "",
          hours: 0,
          revision: 1,
        };
      default:
        throw new Error("Unexpected command " + command);
    }
  });
  const user = launch();
  const submit = await screen.findByText("Continue");
  await user.click(submit);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "business name",
  );
  expect(
    vi
      .mocked(invoke)
      .mock.calls.some(([command]) => command === "save_workspace"),
  ).toBe(false);
  await user.type(screen.getByLabelText("Business name"), "Test Studio");
  await user.selectOptions(screen.getByLabelText("Default currency"), "USD");
  await user.click(submit);
  await user.click(await screen.findByText("Continue"));
  await user.click(await screen.findByText("Create workspace"));
  // The first dashboard navigation loads the sales chunk on demand.
  await screen.findByText(
    "Invoiced",
    { selector: ".metrics p" },
    { timeout: 15000 },
  );
  expect(invoke).toHaveBeenCalledWith("save_workspace", {
    input: {
      name: "Test Studio",
      currency: "USD",
      revision: 0,
      settings: defaults,
    },
  });
  await user.click(screen.getByRole("link", { name: "Settings" }));
  expect(screen.queryByText(/Step 1 of 3/i)).toBeNull();
  await user.click(await screen.findByText("Edit details"));
  expect(
    (await screen.findByLabelText<HTMLInputElement>("Business name")).value,
  ).toBe("Test Studio");
});
test("offers retry after storage failure and navigates to an honest empty state", async () => {
  vi.mocked(invoke)
    .mockRejectedValueOnce("STORAGE")
    .mockResolvedValueOnce(null);
  const user = launch();
  await user.click(await screen.findByText("Retry"));
  await screen.findByText("Continue");
  await user.click(screen.getByRole("link", { name: "Invoices" }));
  await screen.findByText(/Create your business workspace/);
  await user.click(screen.getByLabelText("Dark theme"));
  expect(localStorage.getItem("theme")).toBe("dark");
});

test("keeps edits when leaving is cancelled and reports a stale revision", async () => {
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "save_workspace") throw "CONFLICT";
    if (command === "revision")
      return { profile: 0, version: 0, today: "2026-04-01" };
    return null;
  });
  const user = launch();
  const name = await screen.findByLabelText<HTMLInputElement>("Business name");
  await user.type(name, "Synthetic Studio");
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  await user.click(screen.getByRole("link", { name: "Reports" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(name.value).toBe("Synthetic Studio");
  confirm.mockRestore();
  await user.click(screen.getByText("Continue"));
  await user.click(await screen.findByText("Continue"));
  await user.click(screen.getByText("Create workspace"));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Another window",
  );
  expect(screen.queryByText("Workspace ready")).toBeNull();
});

test("opens quick search by keyboard and jumps to the matching route", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(null);
  const user = launch();
  await screen.findByText("Continue");
  // jsdom lacks native dialog methods. Limit the shim to this rendered element.
  const dialog = document.querySelector("dialog")!;
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    dialog.open = false;
  };
  await user.keyboard("{Control>}k{/Control}");
  expect(screen.getByRole("dialog")).toBe(dialog);
  const field = screen.getByLabelText("Search pages");
  await user.type(field, "quot{Enter}");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Quotations",
  );
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("derives overdue from outstanding issued balance, separately from settlement", () => {
  const d = {
    status: "Issued",
    due: "2026-03-01",
    totals: { total: 200000 },
    collected: 75000,
  } as Doc;
  expect(settlement(d)).toBe("Partially paid");
  expect(overdue(d, "2026-03-01")).toBe(false);
  expect(overdue(d, "2026-03-02")).toBe(true);
  expect(overdue({ ...d, status: "Voided" }, "2026-03-02")).toBe(false);
  expect(overdue({ ...d, collected: 200000 }, "2026-03-02")).toBe(false);
  expect(status({ ...d, status: "Sent" }, "2026-03-02")).toBe("Expired");
  expect(money(900719925474099101n)).toBe("9,007,199,254,740,991.01");
});
