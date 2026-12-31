/**
 * Page navigation: a link, a hook for where we are, and one place that picks the page. The server build uses real
 * paths; the demo, which is only files, keeps the path in the hash (#/risks).
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";

interface RouterMode {
  /** The path the app lives under, without the last slash; "" for none. */
  base: string;
  hash: boolean;
}

const RouterContext = createContext<RouterMode>({ base: "", hash: false });

const EVENTS = ["popstate", "hashchange"];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  if (!listeners.size) EVENTS.forEach((e) => window.addEventListener(e, changed));
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) EVENTS.forEach((e) => window.removeEventListener(e, changed));
  };
}

const decoded = (path: string) => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

/** The path in the app of a location, starting with "/". */
export function appPath(at: { pathname: string; hash: string }, { base, hash }: RouterMode): string {
  if (hash) return decoded(`/${at.hash.replace(/^#?\/?/, "").split("?")[0]}`);
  const path = decoded(at.pathname);
  return path === base || path.startsWith(`${base}/`) ? path.slice(base.length) || "/" : path;
}

/** The address of a path in the app, as a link needs it. */
export function hrefOf(to: string, { base, hash }: RouterMode): string {
  if (!hash) return base + to;
  const [path, search] = to.split("?");
  return `${search === undefined ? "" : `?${search}`}#${path}`;
}

export function Router({ base = "", hash = false, children }: Partial<RouterMode> & { children: ReactNode }) {
  const mode = useMemo(() => ({ base, hash }), [base, hash]);
  return <RouterContext value={mode}>{children}</RouterContext>;
}

/** Goes to a path in the app ("/risks?q=a"). */
export type Navigate = (to: string) => void;

function useNavigate(): Navigate {
  const mode = useContext(RouterContext);
  return useCallback(
    (to) => {
      history.pushState(null, "", hrefOf(to, mode));
      changed();
    },
    [mode],
  );
}

/** Where we are, and a function to go elsewhere. */
export function useLocation(): [string, Navigate] {
  const mode = useContext(RouterContext);
  return [useSyncExternalStore(subscribe, () => appPath(window.location, mode)), useNavigate()];
}

/** What comes after the "?", without it. */
export const useSearch = () => useSyncExternalStore(subscribe, () => window.location.search.slice(1));

export function Link({
  href,
  onClick,
  ...props
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string }) {
  const mode = useContext(RouterContext);
  const navigate = useNavigate();
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    // A new tab or window, or a download, is the browser's to do.
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.button !== 0) return;
    onClick?.(e);
    if (e.defaultPrevented) return;
    e.preventDefault();
    navigate(href);
  };
  return <a {...props} href={hrefOf(href, mode)} onClick={click} />;
}

/** The values of a pattern such as "/risks/:id" in a path, or null when it is another page. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split("/").filter(Boolean);
  const have = path.split("/").filter(Boolean);
  if (want.length !== have.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    if (part.startsWith(":")) params[part.slice(1)] = have[i]!;
    else if (part.toLowerCase() !== have[i]!.toLowerCase()) return null;
  }
  return params;
}

/** Shows the first route whose pattern is this page, or else `fallback`. */
export function Routes<R extends { path: string }>({
  routes,
  render,
  fallback,
}: {
  routes: R[];
  render: (route: R, params: Record<string, string>) => ReactNode;
  fallback: ReactNode;
}) {
  const [path] = useLocation();
  for (const route of routes) {
    const params = matchPath(route.path, path);
    if (params) return render(route, params);
  }
  return fallback;
}
