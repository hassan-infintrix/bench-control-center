import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, get, post } from "./api";
import type { Bench, BenchApp, DevServer, Environment, Operation, Repo, Settings, Site } from "./types";

export const qk = {
  benches: ["benches"] as const, bench: (id: number) => ["bench", id] as const, sites: ["sites"] as const,
  apps: ["apps"] as const, repos: ["repos"] as const, ops: (f?: unknown) => ["operations", f ?? null] as const,
  op: (id: string) => ["operation", id] as const, env: ["environment"] as const, settings: ["settings"] as const,
};

export const useBenches = () => useQuery({ queryKey: qk.benches, queryFn: () => get<Bench[]>("/benches") });
export const useBench = (id: number) => useQuery({ queryKey: qk.bench(id), queryFn: () => get<Bench>(`/benches/${id}`) });
export const useAllSites = () => useQuery({ queryKey: qk.sites, queryFn: () => get<Site[]>("/sites") });
export const useAllApps = () => useQuery({ queryKey: qk.apps, queryFn: () => get<(BenchApp & { bench_id: number; bench_name: string })[]>("/apps") });
export const useRepos = () => useQuery({ queryKey: qk.repos, queryFn: () => get<Repo[]>("/repositories") });
export const useEnvironment = () => useQuery({ queryKey: qk.env, queryFn: () => get<Environment>("/environment"), staleTime: 60_000 });
export const useSettings = () => useQuery({ queryKey: qk.settings, queryFn: () => get<{ settings: Settings; keyring_available: boolean }>("/settings") });
export const useOperations = (filter?: { status?: string; bench_id?: number }) =>
  useQuery({
    queryKey: qk.ops(filter),
    queryFn: () => {
      const p = new URLSearchParams();
      if (filter?.status) p.set("status", filter.status);
      if (filter?.bench_id != null) p.set("bench_id", String(filter.bench_id));
      return get<Operation[]>(`/operations?${p}`);
    },
  });
export const useOperation = (id: string) =>
  useQuery({ queryKey: qk.op(id), queryFn: () => get<Operation>(`/operations/${id}`), refetchInterval: (q) => (q.state.data && ["queued", "running"].includes(q.state.data.status) ? 1500 : false) });
export const useDevServer = (id: number) =>
  useQuery({ queryKey: ["devserver", id], queryFn: () => get<DevServer>(`/benches/${id}/dev-server`), refetchInterval: 3000 });

export function errMsg(e: unknown): string {
  return e instanceof ApiError || e instanceof Error ? e.message : String(e);
}

/** Submit an operation, then point the user at its live log. */
export function useOperationMutation<V>(fn: (v: V) => Promise<Operation>, opts?: { onStarted?: (op: Operation) => void; label?: string }) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (op) => {
      qc.invalidateQueries({ queryKey: ["operations"] });
      toast.success(`${op.title} started`, { description: "Follow live output in Operations.", action: { label: "View", onClick: () => (window.location.hash = `#/operations/${op.id}`) } });
      opts?.onStarted?.(op);
    },
    onError: (e) => toast.error(opts?.label ?? "Action failed", { description: errMsg(e) }),
  });
}

export { post };
