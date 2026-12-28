import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./components.js";

export const PAGE_SIZE = 200;

/**
 * Client-side paging for long tables (10k requirements, 5k risks): only one page is in the DOM.
 * `resetKey` (e.g. the active filters) returns to the first page when it changes. `showAll` renders every row,
 * for printing.
 */
export function usePaged<T>(
  rows: T[],
  resetKey = "",
  pageSize = PAGE_SIZE,
): { pageRows: T[]; pager: ReactNode; setShowAll: (v: boolean) => void } {
  const [state, setState] = useState({ page: 0, key: resetKey });
  const [showAll, setShowAll] = useState(false);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(state.key === resetKey ? state.page : 0, pages - 1);
  const go = (p: number) => setState({ page: p, key: resetKey });
  const pageRows =
    showAll || rows.length <= pageSize ? rows : rows.slice(page * pageSize, (page + 1) * pageSize);
  const pager =
    rows.length > pageSize && !showAll ? (
      <Pager
        page={page}
        pages={pages}
        from={page * pageSize + 1}
        to={Math.min(rows.length, (page + 1) * pageSize)}
        total={rows.length}
        onPage={go}
      />
    ) : null;
  return { pageRows, pager, setShowAll };
}

export function Pager({
  page,
  pages,
  from,
  to,
  total,
  onPage,
}: {
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const n = (x: number) => x.toLocaleString(i18n.language);
  return (
    <nav
      aria-label={t("pager.label")}
      className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-sm print:hidden"
    >
      <span className="text-ink-muted" aria-live="polite">
        {t("pager.range", { from: n(from), to: n(to), total: n(total) })}
      </span>
      <span className="flex items-center gap-1">
        <Button
          size="sm"
          variant="ghost"
          disabled={page === 0}
          onClick={() => onPage(0)}
          aria-label={t("pager.first")}
        >
          «
        </Button>
        <Button size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
          {t("pager.prev")}
        </Button>
        <span className="px-2 tabular-nums text-ink-muted">
          {t("pager.page", { page: n(page + 1), pages: n(pages) })}
        </span>
        <Button size="sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
          {t("pager.next")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={page >= pages - 1}
          onClick={() => onPage(pages - 1)}
          aria-label={t("pager.last")}
        >
          »
        </Button>
      </span>
    </nav>
  );
}
