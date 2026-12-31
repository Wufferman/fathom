import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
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
} from "@fathom/ui";
import type { NavItem } from "@fathom/module-sdk";
import { MODULE_UIS } from "./modules";
import { Palette, showPalette } from "./Palette";
import { DemoBanner } from "./pages/DemoBanner";

const CORE_NAV: (NavItem & { perm?: string })[] = [
  { to: "/", label: "nav.dashboard", icon: "⌂", group: "work" },
  { to: "/requirements", label: "nav.requirements", icon: "☷", group: "work" },
  { to: "/soa", label: "nav.soa", icon: "✓", group: "work" },
  { to: "/checklist", label: "nav.checklist", icon: "☑", group: "work", minExperience: "standard" },
  { to: "/documents", label: "nav.documents", icon: "❏", group: "work" },
  { to: "/tasks", label: "nav.tasks", icon: "◷", group: "work" },
  { to: "/frameworks", label: "nav.frameworks", icon: "⧉", group: "admin", minExperience: "standard" },
  { to: "/admin/modules", label: "nav.modules", icon: "⊞", group: "admin", perm: "admin.modules" },
  { to: "/admin/organisation", label: "nav.organisation", icon: "⌘", group: "admin", perm: "admin.org" },
  {
    to: "/admin/branding",
    label: "nav.branding",
    icon: "◐",
    group: "admin",
    perm: "admin.org",
    minExperience: "standard",
  },
  { to: "/admin/users", label: "nav.users", icon: "☺", group: "admin", perm: "admin.users" },
  {
    to: "/admin/audit",
    label: "nav.auditLog",
    icon: "⛓",
    group: "admin",
    perm: "admin.audit",
    minExperience: "standard",
  },
  {
    to: "/admin/data",
    label: "nav.data",
    icon: "⇩",
    group: "admin",
    perm: "admin.backup",
    minExperience: "standard",
  },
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
  const groups: { id: NavItem["group"]; label: string }[] = [
    { id: "work", label: t("nav.group.work") },
    { id: "assurance", label: t("nav.group.assurance") },
    { id: "admin", label: t("nav.group.admin") },
  ];
  const active = (to: string) => (to === "/" ? loc === "/" : loc === to || loc.startsWith(to + "/"));
  // most specific match wins (e.g. /risks/matrix over /risks)
  const best = items.filter((i) => active(i.to)).sort((a, b) => b.to.length - a.to.length)[0]?.to;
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
          <nav aria-label={t("nav.main")} className="space-y-4 p-3">
            {groups.map((g) => {
              const gi = items.filter((i) => (i.group ?? "work") === g.id);
              if (!gi.length) return null;
              return (
                <div key={g.id}>
                  <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                    {g.label}
                  </div>
                  <ul className="space-y-0.5">
                    {gi.map((i) => (
                      <li key={i.to}>
                        <Link
                          href={i.to}
                          onClick={() => setOpen(false)}
                          aria-current={best === i.to ? "page" : undefined}
                          className={cx(
                            "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                            best === i.to
                              ? "bg-accent-50 font-medium text-accent-800 dark:bg-accent-800/30 dark:text-accent-100"
                              : "text-ink-muted hover:bg-subtle hover:text-ink",
                          )}
                        >
                          <span aria-hidden className="w-4 text-center text-xs opacity-70">
                            {i.icon}
                          </span>
                          {t(i.label)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </nav>
        </aside>
        {open && <div className="fixed inset-0 z-20 bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar onMenu={() => setOpen(true)} />
          <main id="main" className="print-full mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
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
      <label className="flex items-center gap-1 text-xs text-ink-muted">
        <span className="hidden sm:inline">{t("experience.label")}</span>
        <select
          aria-label={t("experience.label")}
          value={me?.experienceMode ?? "standard"}
          onChange={(e) => update.mutate({ experienceMode: e.target.value })}
          className="rounded border border-line bg-surface px-1.5 py-1 text-xs"
        >
          {(["simple", "standard", "expert"] as const).map((m) => (
            <option key={m} value={m}>
              {t(`experience.${m}`)}
            </option>
          ))}
        </select>
      </label>
      <select
        aria-label={t("common.language")}
        value={i18n.language.slice(0, 2)}
        onChange={(e) => setLang(e.target.value)}
        className="rounded border border-line bg-surface px-1.5 py-1 text-xs"
      >
        <option value="en">EN</option>
        <option value="da">DA</option>
      </select>
      <button
        onClick={toggleTheme}
        className="rounded p-1.5 text-sm hover:bg-subtle"
        aria-label={t("common.toggleTheme")}
        title={t("common.toggleTheme")}
      >
        {dark ? "☀" : "☾"}
      </button>
      <Link href="/profile" className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-subtle">
        <span className="flex size-6 items-center justify-center rounded-full bg-accent-100 text-xs font-semibold text-accent-800">
          {me?.displayName?.[0] ?? "?"}
        </span>
        <span className="hidden sm:inline">{me?.displayName}</span>
      </Link>
      {api.runtime === "server" && (
        <button
          onClick={() => logout.mutate({})}
          className="rounded px-2 py-1 text-xs text-ink-muted hover:bg-subtle"
        >
          {t("auth.logout")}
        </button>
      )}
    </header>
  );
}
