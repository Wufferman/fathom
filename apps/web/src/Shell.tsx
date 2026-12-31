import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  BrandMark,
  atLeast,
  cx,
  useApi,
  useBranding,
  useCan,
  useEnabled,
  useMe,
  useMutateOp,
  useOp,
  Link,
  useLocation,
} from "@fathom/ui";
import type { NavArea, NavItem } from "@fathom/module-sdk";
import { MODULE_UIS } from "./modules";
import { Palette, showPalette } from "./Palette";
import { DemoBanner } from "./pages/DemoBanner";

const CORE_NAV: (NavItem & { perm?: string })[] = [
  { to: "/", label: "nav.dashboard", icon: "⌂", area: "home" },
  { to: "/requirements", label: "nav.requirements", icon: "☷", area: "requirements" },
  { to: "/soa", label: "nav.soa", icon: "✓", area: "requirements" },
  { to: "/checklist", label: "nav.checklist", icon: "☑", area: "requirements", minExperience: "standard" },
  { to: "/documents", label: "nav.documents", icon: "❏", area: "documents" },
  { to: "/tasks", label: "nav.tasks", icon: "◷", area: "tasks" },
  { to: "/frameworks", label: "nav.frameworks", icon: "⧉", area: "requirements", minExperience: "standard" },
  { to: "/admin/modules", label: "nav.modules", icon: "⊞", area: "admin", perm: "admin.modules" },
  { to: "/admin/organisation", label: "nav.organisation", icon: "⌘", area: "admin", perm: "admin.org" },
  {
    to: "/admin/branding",
    label: "nav.branding",
    icon: "◐",
    area: "admin",
    perm: "admin.org",
    minExperience: "standard",
  },
  { to: "/admin/users", label: "nav.users", icon: "☺", area: "admin", perm: "admin.users" },
  {
    to: "/admin/audit",
    label: "nav.auditLog",
    icon: "⛓",
    area: "admin",
    perm: "admin.audit",
    minExperience: "standard",
  },
  {
    to: "/admin/data",
    label: "nav.data",
    icon: "⇩",
    area: "admin",
    perm: "admin.backup",
    minExperience: "standard",
  },
];

/** The menu, in order. Each opens its first page; the others are tabs above it. */
const AREAS: NavArea[] = [
  "home",
  "tasks",
  "requirements",
  "documents",
  "risks",
  "controls",
  "incidents",
  "audits",
  "admin",
];

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [loc] = useLocation();
  const me = useMe().data;
  const enabled = useEnabled();
  const can = useCan();
  const api = useApi();
  const org = useOp<{ name: string }>("org.get");
  const [open, setOpen] = useState(false);
  const brand = useBranding();
  const items = [
    ...CORE_NAV.filter((n) => !n.perm || can(n.perm)),
    ...MODULE_UIS.filter((u) => enabled(u.moduleId)).flatMap((u) => u.nav ?? []),
  ].filter((n) => atLeast(me?.experienceMode, n.minExperience));
  const active = (to: string) => (to === "/" ? loc === "/" : loc === to || loc.startsWith(to + "/"));
  // most specific match wins (e.g. /risks/matrix over /risks)
  const best = items.filter((i) => active(i.to)).sort((a, b) => b.to.length - a.to.length)[0];
  const pagesOf = (area: NavArea) => items.filter((i) => i.area === area);
  const tabs = best ? pagesOf(best.area) : [];
  return (
    <div className="flex min-h-full flex-col">
      <Palette places={items.map((i) => ({ to: i.to, label: t(i.label), icon: i.icon }))} />
      {api.runtime === "local" && <DemoBanner />}
      <div className="flex flex-1">
        <aside
          className={cx(
            "no-print fixed inset-y-0 left-0 z-30 w-60 shrink-0 overflow-y-auto border-r border-line bg-surface transition-transform lg:static lg:translate-x-0",
            open ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <div className="flex h-14 items-center gap-2 border-b border-line px-4">
            <BrandMark size={28} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold leading-tight">{brand.name}</div>
              <div className="truncate text-xs text-ink-faint">{org.data?.name}</div>
            </div>
          </div>
          <nav aria-label={t("nav.main")} className="p-3">
            <ul className="space-y-0.5">
              {AREAS.map((area) => {
                const first = pagesOf(area)[0];
                if (!first) return null;
                const here = best?.area === area;
                return (
                  <li key={area} className={area === "admin" ? "mt-3 border-t border-line pt-3" : undefined}>
                    <Link
                      href={first.to}
                      onClick={() => setOpen(false)}
                      aria-current={here ? "page" : undefined}
                      className={cx(
                        "flex items-center gap-2 rounded-md px-2 py-2 text-sm",
                        here
                          ? "bg-accent-50 font-medium text-accent-800 dark:bg-accent-800/30 dark:text-accent-100"
                          : "text-ink-muted hover:bg-subtle hover:text-ink",
                      )}
                    >
                      <span aria-hidden className="w-4 text-center text-xs opacity-70">
                        {area === "admin" ? "⚙" : first.icon}
                      </span>
                      {t(`nav.area.${area}`)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </aside>
        {open && <div className="fixed inset-0 z-20 bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar onMenu={() => setOpen(true)} />
          <main id="main" className="print-full mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
            {tabs.length > 1 && (
              <nav
                aria-label={t("nav.area." + best!.area)}
                className="no-print -mt-2 mb-5 flex gap-1 overflow-x-auto border-b border-line"
              >
                {tabs.map((i) => (
                  <Link
                    key={i.to}
                    href={i.to}
                    aria-current={i === best ? "page" : undefined}
                    className={cx(
                      "whitespace-nowrap border-b-2 px-3 py-2 text-sm",
                      i === best
                        ? "border-accent-600 font-medium text-ink"
                        : "border-transparent text-ink-muted hover:text-ink",
                    )}
                  >
                    {t(i.label)}
                  </Link>
                ))}
              </nav>
            )}
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { t } = useTranslation();
  return (
    <header className="no-print sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-4 backdrop-blur">
      <a href="#main" className="sr-only focus:not-sr-only">
        {t("nav.skip")}
      </a>
      <button className="rounded p-1.5 hover:bg-subtle lg:hidden" aria-label={t("nav.menu")} onClick={onMenu}>
        ☰
      </button>
      <button
        onClick={showPalette}
        title={`${t("palette.title")} (Ctrl+K)`}
        aria-label={t("palette.title")}
        className="flex items-center gap-2 rounded border border-line px-2 py-1 text-xs text-ink-muted hover:bg-subtle"
      >
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <circle cx="7" cy="7" r="4.5" />
          <path d="m10.5 10.5 3.5 3.5" strokeLinecap="round" />
        </svg>
        <span className="hidden sm:inline">{t("palette.search")}</span>
        <kbd className="hidden text-[10px] text-ink-faint sm:inline">Ctrl K</kbd>
      </button>
      <div className="flex-1" />
      <AccountMenu />
    </header>
  );
}

/** Who is signed in, and what they set once and then forget: view, language, theme. */
function AccountMenu() {
  const { t, i18n } = useTranslation();
  const me = useMe().data;
  const api = useApi();
  const update = useMutateOp("users.updateMe");
  const logout = useMutateOp("auth.logout", { onSuccess: () => location.reload() });
  const dark = document.documentElement.classList.contains("dark");
  const [, force] = useState(0);
  const toggleTheme = () => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("fathom-theme", next ? "dark" : "light");
    force((x) => x + 1);
  };
  const setLang = (lng: string) => {
    void i18n.changeLanguage(lng);
    localStorage.setItem("fathom-lang", lng);
    update.mutate({ locale: lng });
  };
  const menu = useRef<HTMLDetailsElement>(null);
  const [loc] = useLocation();
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node))
        menu.current?.removeAttribute("open");
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  useEffect(() => menu.current?.removeAttribute("open"), [loc]);
  const row = "flex items-center justify-between gap-4 px-3 py-1.5 text-sm";
  const select = "rounded border border-line bg-surface px-1.5 py-1 text-xs";
  return (
    <details ref={menu} className="relative">
      <summary
        aria-label={t("nav.account")}
        className="flex cursor-pointer list-none items-center gap-2 rounded px-2 py-1 text-sm hover:bg-subtle"
      >
        <span className="flex size-6 items-center justify-center rounded-full bg-accent-100 text-xs font-semibold text-accent-800">
          {me?.displayName?.[0] ?? "?"}
        </span>
        <span className="hidden sm:inline">{me?.displayName}</span>
        <span aria-hidden className="text-xs text-ink-faint">
          ▾
        </span>
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-72 rounded-lg border border-line bg-surface py-2 shadow-lg">
        <label className={row}>
          {t("experience.label")}
          <select
            value={me?.experienceMode ?? "standard"}
            onChange={(e) => update.mutate({ experienceMode: e.target.value })}
            className={select}
          >
            {(["simple", "standard", "expert"] as const).map((m) => (
              <option key={m} value={m}>
                {t(`experience.${m}`)}
              </option>
            ))}
          </select>
        </label>
        <p className="px-3 pb-1.5 text-xs text-ink-faint">
          {t(`experience.help.${me?.experienceMode ?? "standard"}`)}
        </p>
        <label className={row}>
          {t("common.language")}
          <select
            value={i18n.language.slice(0, 2)}
            onChange={(e) => setLang(e.target.value)}
            className={select}
          >
            <option value="en">English</option>
            <option value="da">Dansk</option>
          </select>
        </label>
        <label className={row}>
          {t("nav.dark")}
          <input type="checkbox" className="size-4 accent-accent-600" checked={dark} onChange={toggleTheme} />
        </label>
        <div className="mt-1 border-t border-line pt-1">
          <Link href="/profile" className={cx(row, "hover:bg-subtle")}>
            {t("nav.profile")}
          </Link>
          {api.runtime === "server" && (
            <button onClick={() => logout.mutate({})} className={cx(row, "w-full text-left hover:bg-subtle")}>
              {t("auth.logout")}
            </button>
          )}
        </div>
      </div>
    </details>
  );
}
