"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { JDAS } from "@/lib/jdas";
import { Icon, type IconName } from "./icons";

// The Control Tower's frame, as in the previous system (web/control-tower/components/ct-sidebar.js and
// ct-topbar.js): the dark sidebar on the left, collapsible to a rail of icons and a drawer on a phone;
// the top bar with the JDA tabs, the Tools menu and the account menu. Its look is the previous system's
// stylesheets, brought across scoped to `.ct-root` (src/app/ct-styles/).
type Link_ = { href: string; label: string; icon: IconName; match?: (path: string) => boolean };
const SECTIONS: { label?: string; links: Link_[] }[] = [
  {
    label: "Invoice Tracker",
    links: [
      { href: "/list", label: "Approvals", icon: "approvals" },
      { href: "/cji3", label: "CJI3 payments", icon: "cji3lines" },
      { href: "/invoices", label: "Invoice history", icon: "history" },
      { href: "/payments", label: "Payment tables", icon: "pay" },
      { href: "/sanctioned", label: "Sanctioned amounts", icon: "sanctioned" },
    ],
  },
  {
    label: "Records",
    links: [
      { href: "/projects", label: "Projects & settings", icon: "settings" },
      { href: "/audit", label: "Audit log", icon: "log" },
      { href: "/errors", label: "Error log", icon: "alert" },
    ],
  },
];
const isHere = (l: Link_, path: string) => (l.match ? l.match(path) : path === l.href || path.startsWith(`${l.href}/`));
const STORE = "ct.sidebar.collapsed";

// Whether the sidebar is collapsed, remembered in this browser. Storage that is blocked: it starts open.
const readCollapsed = () => {
  try {
    return localStorage.getItem(STORE) === "1";
  } catch {
    return false;
  }
};
const onStore = (change: () => void) => {
  window.addEventListener("storage", change);
  window.addEventListener(STORE, change);
  return () => {
    window.removeEventListener("storage", change);
    window.removeEventListener(STORE, change);
  };
};
const setStoredCollapsed = (on: boolean) => {
  try {
    localStorage.setItem(STORE, on ? "1" : "0");
  } catch {
    /* storage blocked: it is not remembered */
  }
  window.dispatchEvent(new Event(STORE));
};

// The frame itself does not read the page's address: the parts that do (which link is the current page,
// the JDA tabs, the Tools menu) wait for it behind their own boundaries, so the frame shows at once.
export function CtFrame({ children }: { children: ReactNode }) {
  const collapsed = useSyncExternalStore(onStore, readCollapsed, () => false);
  const [menuOpen, setMenuOpen] = useState(false); // the phone's drawer; choosing a page closes it
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [menuOpen]);
  const collapse = () => setStoredCollapsed(!collapsed);
  return (
    <div className={`ct-root has-side${collapsed ? " side-collapsed" : ""}${menuOpen ? " menu-open" : ""}`}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="aurora" aria-hidden="true">
        <span className="blob b1" />
        <span className="blob b2" />
        <span className="blob b3" />
      </div>
      <aside className="sidebar" id="sidebar" aria-label="Invoice Tracker">
        <div className="side-top">
          <Link className="brand" href="/">
            <span className="brand-mark" aria-hidden="true">
              T
            </span>
            <span className="brand-text">
              <span className="brand-name">TriCipta AI</span>
              <span className="brand-sub">JDA Control Tower</span>
            </span>
          </Link>
          <button
            type="button"
            className="side-collapse"
            aria-expanded={!collapsed}
            aria-controls="sidebar"
            aria-label={collapsed ? "Open the menu" : "Collapse the menu"}
            onClick={collapse}
          >
            <Icon name="collapse" />
          </button>
        </div>
        <nav
          className="side-nav"
          aria-label="Invoice Tracker"
          onClick={(e) => (e.target as HTMLElement).closest("a") && setMenuOpen(false)}
        >
          <Suspense fallback={<SideLinks path="" />}>
            <CurrentSideLinks />
          </Suspense>
        </nav>
      </aside>
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}
      <div className="app with-side">
        <div className="topbar">
          <div className="topbar-inner ct-topbar">
            <button
              type="button"
              className="menu-btn"
              aria-controls="sidebar"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <Icon name="menu" />
              <span className="visually-hidden">Menu</span>
            </button>
            <div className="ct-top-left" />
            <div className="ct-top-right">
              <Suspense fallback={<Tools path="" query={new URLSearchParams()} />}>
                <CurrentTools />
              </Suspense>
            </div>
          </div>
        </div>
        <main className="page-wrap" id="main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}

function SideLinks({ path }: { path: string }) {
  return SECTIONS.map((s, i) => (
    <div key={i}>
      {s.label && <p className="side-label">{s.label}</p>}
      {s.links.map((l) => (
        <Link key={l.href} href={l.href} aria-current={path && isHere(l, path) ? "page" : undefined} data-tip={l.label}>
          <Icon name={l.icon} />
          <span>{l.label}</span>
        </Link>
      ))}
    </div>
  ));
}
const CurrentSideLinks = () => <SideLinks path={usePathname()} />;
const CurrentTools = () => <Tools path={usePathname()} query={useSearchParams()} />;

// Tools: things to do on the page you are on (owner, 2026-12-09: "build it with those six", without Add an invoice).
// Pages are in the sidebar, so they are not repeated here; the public site's links are only in the sidebar too.
// What a page offers depends on the page: a table to download only where there is one.
function Tools({ path, query }: { path: string; query: { get: (name: string) => string | null } }) {
  const [copied, setCopied] = useState(false);
  const keep = (names: string[], extra: Record<string, string> = {}) =>
    new URLSearchParams({
      ...Object.fromEntries(names.map((n) => [n, query.get(n) ?? ""]).filter(([, v]) => v)),
      ...extra,
    }).toString();
  // the table on this page, as Excel, with the page's filters
  const table =
    path === "/payments"
      ? `/payments/export?${keep(["year"], { jda: query.get("jda") || JDAS[0].id, format: "xlsx" })}`
      : path === "/invoices"
        ? `/invoices/export?${keep(["jda", "partner", "status"])}`
        : null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link:", window.location.href);
    }
  };
  return (
    <Drop
      label="Tools"
      id="ctToolsMenu"
      cls="ct-tools"
      button={
        <>
          <Icon name="tools" />
          <span>Tools</span>
          <Icon name="chevron" />
        </>
      }
      menu
    >
      <Link className="ct-menu-item" role="menuitem" href="/cji3#upload">
        <Icon name="upload" />
        <span>Upload a CJI3 file</span>
      </Link>
      {table && (
        <a className="ct-menu-item" role="menuitem" href={table} download>
          <Icon name="download" />
          <span>Download this table (Excel)</span>
        </a>
      )}
      <button type="button" className="ct-menu-item" role="menuitem" onClick={() => window.print()}>
        <Icon name="print" />
        <span>Print this page</span>
      </button>
      <button type="button" className="ct-menu-item" role="menuitem" onClick={copy} aria-live="polite">
        <Icon name="link" />
        <span>{copied ? "Link copied" : "Copy link to this page"}</span>
      </button>
    </Drop>
  );
}

// A button that opens a small panel under it; Escape, a click outside or tabbing away closes it.
function Drop({
  label,
  id,
  cls,
  button,
  menu,
  children,
}: {
  label: string;
  id: string;
  cls: string;
  button: ReactNode;
  menu?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("click", away);
    return () => document.removeEventListener("click", away);
  }, [open]);
  return (
    <div
      ref={box}
      className={`ct-drop ${cls}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          box.current?.querySelector("button")?.focus();
        }
      }}
      onBlur={(e) => !box.current?.contains(e.relatedTarget as Node) && setOpen(false)}
      onClick={(e) => (e.target as HTMLElement).closest(".ct-menu-item") && setOpen(false)}
    >
      <button
        type="button"
        className={`${cls}-btn ct-drop-btn`}
        aria-expanded={open}
        aria-controls={id}
        aria-haspopup="true"
        title={label}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
      >
        {button}
      </button>
      <div className={`ct-drop-panel ${cls}-menu`} id={id} hidden={!open} role={menu ? "menu" : undefined}>
        {children}
      </div>
    </div>
  );
}
