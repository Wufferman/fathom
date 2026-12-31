/** Ctrl+K, ⌘K or "/" from anywhere: jump to a page or a record by typing a few letters of it. */
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { cx, useOp } from "@fathom/ui";
import type { RecordHit } from "@fathom/core";

export interface Place {
  to: string;
  label: string;
  icon?: string;
}
interface Entry extends Place {
  group: string;
  hint?: string;
}

const OPEN = "fathom:palette";
export const showPalette = () => window.dispatchEvent(new Event(OPEN));

/** The value once it has stood still for a moment, so not every letter asks the server. */
function useSettled(value: string, ms = 150): string {
  const [settled, set] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => set(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

export function Palette({ places }: { places: Place[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]");
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
      if (!((e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && plain && !typing)))
        return;
      e.preventDefault();
      // Another dialog is open: its own fields come first.
      if (document.querySelector("dialog[open]:not([data-palette])")) return;
      setOpen((o) => !o);
    };
    window.addEventListener(OPEN, show);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener(OPEN, show);
      window.removeEventListener("keydown", key);
    };
  }, []);
  return open ? <PaletteDialog places={places} onClose={() => setOpen(false)} /> : null;
}

function PaletteDialog({ places, onClose }: { places: Place[]; onClose: () => void }) {
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const text = q.trim();
  const settled = useSettled(text);
  const found = useOp<{ results: RecordHit[] }>(
    "records.search",
    { q: settled, limit: 30 },
    { enabled: settled.length > 1, placeholderData: (old) => old, staleTime: 10_000 },
  );
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    document.getElementById(`palette-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const entries: Entry[] = [
    ...places
      .filter((p) => words.every((w) => p.label.toLowerCase().includes(w)))
      .map((p) => ({ ...p, group: t("palette.pages") })),
    ...(text.length > 1 ? (found.data?.results ?? []) : []).map((r) => ({
      to: r.href,
      label: r.title,
      hint: r.snippet,
      group: t("palette.records"),
    })),
  ];
  const chosen = Math.min(at, entries.length - 1);
  const go = (e: Entry | undefined) => {
    if (!e) return;
    onClose();
    navigate(e.to);
  };
  const searching = text.length > 1 && (settled !== text || found.isFetching);
  return (
    <dialog
      ref={dialog}
      data-palette
      aria-label={t("palette.title")}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      className="mx-auto mb-auto mt-[10vh] w-[calc(100%-2rem)] max-w-xl rounded-lg border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/40"
    >
      <input
        autoFocus
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setAt(0);
        }}
        role="combobox"
        aria-expanded
        aria-label={t("palette.title")}
        aria-controls="palette-list"
        aria-activedescendant={entries.length ? `palette-${chosen}` : undefined}
        placeholder={t("palette.placeholder")}
        className="w-full border-b border-line bg-transparent px-4 py-3 text-sm"
        style={{ outline: "none" }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setAt(Math.min(entries.length - 1, chosen + 1));
          else if (e.key === "ArrowUp") setAt(Math.max(0, chosen - 1));
          else if (e.key === "Enter") go(entries[chosen]);
          else return;
          e.preventDefault();
        }}
      />
      <ul id="palette-list" role="listbox" className="max-h-[60vh] overflow-y-auto p-2">
        {entries.map((e, i) => (
          <li key={`${e.group}${e.to}`} role="presentation">
            {entries[i - 1]?.group !== e.group && (
              <div className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                {e.group}
              </div>
            )}
            <div
              id={`palette-${i}`}
              role="option"
              aria-selected={i === chosen}
              onMouseMove={() => i !== chosen && setAt(i)}
              onClick={() => go(e)}
              className={cx(
                "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                i === chosen && "bg-accent-50 text-accent-800 dark:bg-accent-800/30 dark:text-accent-100",
              )}
            >
              {e.icon && (
                <span aria-hidden className="w-4 shrink-0 text-center text-xs opacity-70">
                  {e.icon}
                </span>
              )}
              <span className="min-w-0 truncate">{e.label}</span>
              {e.hint && (
                <span className="ml-auto max-w-[45%] shrink-0 truncate text-xs text-ink-faint">{e.hint}</span>
              )}
            </div>
          </li>
        ))}
        {!entries.length && (
          <li className="px-2 py-6 text-center text-sm text-ink-muted" role="presentation">
            {searching ? t("common.loading") : t("palette.nothing")}
          </li>
        )}
      </ul>
    </dialog>
  );
}
