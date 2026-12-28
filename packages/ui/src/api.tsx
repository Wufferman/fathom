import { createContext, useContext, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import type { ApiClient } from "@fathom/core";

const ApiCtx = createContext<ApiClient | null>(null);

export function ApiProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <ApiCtx.Provider value={client}>{children}</ApiCtx.Provider>;
}

export function useApi(): ApiClient {
  const c = useContext(ApiCtx);
  if (!c) throw new Error("ApiProvider missing");
  return c;
}

/** Query an operation. Key = [op, input]. */
export function useOp<T = any>(
  op: string,
  input: Record<string, unknown> = {},
  opts: Omit<UseQueryOptions<T>, "queryKey" | "queryFn"> = {},
) {
  const api = useApi();
  return useQuery<T>({ queryKey: [op, input], queryFn: () => api.call<T>(op, input), ...opts });
}

/** Mutate through an operation; invalidates all queries on success (simple and always consistent). */
export function useMutateOp<T = any>(
  op: string,
  opts: { onSuccess?: (r: T) => void; invalidate?: boolean } = {},
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<T, Error & { code?: string; details?: unknown }, Record<string, unknown>>({
    mutationFn: (input) => api.call<T>(op, input),
    onSuccess: async (r) => {
      if (opts.invalidate !== false) await qc.invalidateQueries();
      opts.onSuccess?.(r);
    },
  });
}

export interface Me {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  experienceMode: "simple" | "standard" | "expert";
  locale: string | null;
  permissions: string[];
  runtime: "server" | "local";
  mfaEnabled?: boolean;
  sso?: boolean;
}

export function useMe() {
  return useOp<Me>("auth.me", {}, { staleTime: 60_000 });
}

export function useCan() {
  const me = useMe().data;
  return (perm: string) => !!me?.permissions.includes(perm) || !!me?.roles.includes("admin");
}

export interface ModuleInfo {
  id: string;
  displayName: string;
  description: string;
  category: string;
  core: boolean;
  enabled: boolean;
  dependsOn: { id: string; optional?: boolean }[];
  settings: Record<string, unknown>;
  settingsSchema: any;
}

export function useModules() {
  return useOp<ModuleInfo[]>("modules.list", {}, { staleTime: 30_000 });
}

export function useEnabled() {
  const mods = useModules().data;
  return (id: string) => !!mods?.find((m) => m.id === id)?.enabled;
}

export function useUsers() {
  return useOp<{ id: string; displayName: string; email: string; roles: string[]; active: boolean }[]>(
    "users.list",
    {},
    { staleTime: 60_000 },
  );
}

const EXP = { simple: 0, standard: 1, expert: 2 } as const;
export function atLeast(mode: string | undefined, min: string | undefined) {
  return EXP[(mode ?? "standard") as keyof typeof EXP] >= EXP[(min ?? "simple") as keyof typeof EXP];
}
