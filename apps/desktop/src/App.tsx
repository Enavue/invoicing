import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Workflow,
  LayoutDashboard,
  Users,
  Package,
  Files,
  ReceiptText,
  Wallet,
  ChartColumn,
  KeyRound,
  Settings,
  Search,
  Sun,
  Moon,
  HardDrive,
  Building2,
  CalendarDays,
  PanelLeft,
  ArrowLeft,
  Globe,
} from "lucide-react";
import { read, key } from "./workspace";
import { native, connected, invoke } from "./transport";
import { loadPlan, planKey } from "./Recovery";
import { LicensePanel } from "./License";

import { Business } from "./Business";
const Sales = lazy(async () => ({
  default: (await import("./SalesWorkspace")).Sales,
}));
const CloudPanel = lazy(async () => ({
  default: (await import("./Cloud")).CloudPanel,
}));

import { Password, useLocal } from "./Accounts";
const allPages = [
  ["dashboard", "Dashboard", LayoutDashboard, ""],
  [
    "customers",
    "Customers",
    Users,
    "Customer profiles, addresses and balances",
  ],
  [
    "products",
    "Products & Services",
    Package,
    "Your catalog, prices and default tax rates",
  ],
  [
    "quotations",
    "Quotations",
    Files,
    "Quotes, validity dates and invoice conversion",
  ],
  [
    "invoices",
    "Invoices",
    ReceiptText,
    "Drafts, issued invoices and PDF exports",
  ],
  [
    "payments",
    "Payments",
    Wallet,
    "Collections, receipts and payment reversals",
  ],
  ["reports", "Reports", ChartColumn, "Invoice and collection summaries"],
  [
    "automation",
    "Automation",
    Workflow,
    "Payment reminders, document extraction and invoice patterns",
  ],
  ["cloud", "Cloud sync", Globe, ""],
  ["license", "License", KeyRound, ""],
  ["settings", "Settings", Settings, ""],
] as const;

export function App() {
  const identity = useLocal();
  const owner = identity.role === "Owner";
  const manager = owner || identity.role === "Administrator";
  const pages = allPages.filter(
    ([slug]) =>
      owner ||
      (manager && ["settings", "automation"].includes(slug)) ||
      !["cloud", "license", "settings", "automation"].includes(slug),
  );
  const { pathname, key: locationKey } = useLocation();
  const [path, title, Icon, description] =
    pages.find(([slug]) => "/" + slug === pathname) ?? allPages[0];
  const navigate = useNavigate();
  const [dark, setDark] = useState(
    () => localStorage.getItem("theme") === "dark",
  );
  const [compact, setCompact] = useState(false);
  const [restored, setRestored] = useState("");
  const [dirty, setDirty] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [term, setTerm] = useState("");
  const matches = pages.filter(([, label]) =>
    label.toLowerCase().includes(term.trim().toLowerCase()),
  );
  const query = useQuery({ queryKey: key, queryFn: read });
  const stamp = useQuery({
    queryKey: ["revision"],
    queryFn: () =>
      invoke<{ profile: number; version: number; today: string }>("revision"),
    enabled: false,
    retry: false,
  });
  const health = useQuery({
    queryKey: planKey,
    queryFn: loadPlan,
    enabled: owner && !!stamp.data && !!query.data && path !== "settings",
    refetchInterval: 60000,
    retry: false,
  });
  const refreshStamp = stamp.refetch;
  useEffect(() => {
    if (!connected) return;
    const check = () => {
      if (!document.hidden) void refreshStamp();
    };
    const timer = setInterval(check, 4000);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [refreshStamp]);
  const refetch = query.refetch;
  useEffect(() => {
    if (
      !dirty &&
      stamp.data &&
      stamp.data.profile > (query.data?.revision ?? 0)
    )
      void refetch();
  }, [dirty, stamp.data, query.data?.revision, refetch]);
  function openSearch() {
    setTerm("");
    dialog.current?.showModal();
  }
  function canLeave() {
    return !dirty || window.confirm("Discard your unsaved changes?");
  }
  function go(target: string) {
    if (canLeave()) {
      dialog.current?.close();
      navigate("/" + target);
    }
  }
  useEffect(() => {
    function hotkey(e: KeyboardEvent) {
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
      }
    }
    function unload(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("keydown", hotkey);
    window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener("keydown", hotkey);
      window.removeEventListener("beforeunload", unload);
    };
  }, [dirty]);
  return (
    <div
      className={"shell " + (dark ? "dark " : "") + (compact ? "compact" : "")}
    >
      <aside>
        <div className="brand">
          <img width="35" src="/mark.svg" alt="" />
          <span>
            Enavue<em>Invoicing</em>
          </span>
        </div>
        <nav>
          {pages.map(([slug, label, Symbol], i) => (
            <div key={slug}>
              {(i === 0 || i === 3 || i === 6) && (
                <h3>
                  {i === 0 ? "Workspace" : i === 3 ? "Sales" : "Management"}
                </h3>
              )}
              <NavLink
                to={"/" + slug}
                aria-label={label}
                title={label}
                className={slug === path ? "chosen" : ""}
                onClick={(e) => {
                  if (slug !== path && !canLeave()) e.preventDefault();
                }}
              >
                <Symbol size={18} />
                <span>{label}</span>
              </NavLink>
            </div>
          ))}
        </nav>
        <button
          className="account"
          onClick={() => go(manager ? "settings" : "dashboard")}
          title={manager ? "Business settings" : "Dashboard"}
        >
          <Building2 size={19} />
          <span>
            {query.data?.name || "Local workspace"}
            <em>
              {identity.name} · {identity.role}
            </em>
          </span>
        </button>
      </aside>
      <div className="content">
        <header>
          <button
            aria-label="Toggle sidebar"
            onClick={() => setCompact(!compact)}
          >
            <PanelLeft size={19} />
          </button>
          <button className="search" onClick={openSearch}>
            <Search size={17} />
            Search pages…<kbd>Ctrl K</kbd>
          </button>
          {!owner && <Password />}
          <div className="storage">
            {native && (
              <button
                title="Open the same workspace in a browser"
                onClick={() =>
                  void invoke("open_browser").catch(() =>
                    alert(
                      "Unable to launch browser mode. Open Enavue Browser.exe.",
                    ),
                  )
                }
              >
                <Globe size={16} />
                Open browser
              </button>
            )}
            <HardDrive size={16} />
            {!connected
              ? "Preview"
              : query.isError || stamp.isError
                ? "Storage error"
                : query.isPending
                  ? "Connecting…"
                  : native
                    ? "Local storage"
                    : "Shared local storage"}
          </div>
          {connected && !query.data?.demo && (
            <button
              aria-label="Lock workspace"
              title="Lock workspace"
              onClick={() => {
                if (canLeave())
                  window.dispatchEvent(new Event("workspace-lock"));
              }}
            >
              <KeyRound size={18} /> Lock
            </button>
          )}
          <button
            aria-label={dark ? "Light theme" : "Dark theme"}
            onClick={() => {
              localStorage.setItem("theme", dark ? "light" : "dark");
              setDark(!dark);
            }}
          >
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </header>
        <main>
          <div className="heading">
            <h1>
              {path === "settings" && query.data
                ? "Business management"
                : title}
            </h1>
            <time>
              <CalendarDays size={16} />
              {new Intl.DateTimeFormat("en-GB", {
                weekday: "short",
                day: "numeric",
                month: "short",
                year: "numeric",
              }).format(new Date())}
            </time>
          </div>
          {path !== "settings" &&
            query.data &&
            (health.data?.error || health.isError) && (
              <div role="alert" className="tools">
                Check backup settings ·{" "}
                {health.data?.error || "Backup location unavailable."}
                <button onClick={() => go("settings")}>Review backups</button>
              </div>
            )}
          {query.data?.demo && (
            <p role="note" className="tools">
              Temporary demo · Use sample data only. Closing the desktop window
              discards this session.
            </p>
          )}

          <Suspense fallback={<p role="status">Loading page…</p>}>
            {restored ? (
              <section className="tools">
                <p role="status">{restored}</p>
                <button onClick={() => location.reload()}>
                  Open restored workspace
                </button>
              </section>
            ) : query.isPending ? (
              <p role="status">Opening workspace…</p>
            ) : query.isError ? (
              <section className="empty">
                <h2>Unable to open your workspace</h2>
                <button className="primary" onClick={() => query.refetch()}>
                  Retry
                </button>
              </section>
            ) : !owner && !query.data ? (
              <p>Ask the owner to finish business setup.</p>
            ) : query.data?.demo &&
              ["cloud", "license", "settings"].includes(path) ? (
              <section className="empty">
                <h2>Temporary workspace</h2>
                <p>
                  Use the regular app for cloud accounts, licenses and backup
                  settings.
                </p>
                <button onClick={() => go("dashboard")}>
                  Back to dashboard
                </button>
              </section>
            ) : path === "license" ? (
              <LicensePanel />
            ) : path === "cloud" ? (
              <CloudPanel profile={query.data} />
            ) : query.data && path !== "settings" ? (
              <Sales
                key={path + query.data.revision}
                path={path}
                stamp={stamp.data}
                profile={query.data}
                onDirty={setDirty}
              />
            ) : description ? (
              <section className="empty">
                <Icon size={34} />
                <h2>{title}</h2>
                <p>Create your business workspace to access this page.</p>
                <button onClick={() => go("dashboard")}>
                  <ArrowLeft size={16} />
                  Back to dashboard
                </button>
              </section>
            ) : (
              <Business
                onRestored={setRestored}
                key={path + (query.data?.revision ?? 0) + locationKey}
                profile={query.data}
                onDirty={setDirty}
              />
            )}
          </Suspense>
        </main>
      </div>
      <dialog ref={dialog} aria-label="Find a page">
        <input
          aria-label="Search pages"
          placeholder="Search pages…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches[0]) go(matches[0][0]);
          }}
        />
        {matches.map(([slug, label, Symbol]) => (
          <button key={slug} onClick={() => go(slug)}>
            <Symbol size={16} />
            {label}
          </button>
        ))}
        {!matches.length && <p>No matching pages</p>}
        <button onClick={() => dialog.current?.close()}>Close</button>
      </dialog>
    </div>
  );
}
