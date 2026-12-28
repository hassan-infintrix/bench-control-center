import { Activity, Ban, RefreshCw } from "lucide-react";
import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { LogViewer } from "@/components/LogViewer";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { Callout, EmptyState, ErrorState, LoadingRows, Mono, PageHeader, Panel, StatusBadge, Table, Td, Th } from "@/components/ui/misc";
import { post } from "@/lib/api";
import { errMsg, useOperation, useOperations } from "@/lib/queries";
import type { Operation } from "@/lib/types";
import { duration, timeAgo } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = { bench_init: "Bench init", site_create: "Site create", app_get: "App download", app_install: "App install", app_uninstall: "App uninstall", site_migrate: "Migration", site_backup: "Backup", site_restore: "Restore", site_delete: "Site delete", cache_clear: "Cache clear", asset_build: "Asset build", dev_server_start: "Dev server start", dev_server_stop: "Dev server stop", repo_fetch: "Git fetch" };

export function Elapsed({ op }: { op: Operation }) {
  const [, tick] = React.useState(0);
  React.useEffect(() => { if (op.status !== "running") return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [op.status]);
  return <span className="mono">{duration(op.started_at, op.ended_at)}</span>;
}

export function OperationsList() {
  const [status, setStatus] = React.useState("all");
  const { data, isLoading, error, refetch, isFetching } = useOperations(status === "all" ? undefined : { status });
  return (
    <div>
      <PageHeader title="Operations" subtitle="Every command this app runs, with its output and result."
        actions={<><div className="w-40"><Select value={status} onValueChange={setStatus} options={["all", "running", "queued", "completed", "failed", "cancelled"].map((v) => ({ value: v, label: v === "all" ? "All statuses" : v }))} /></div><Button loading={isFetching} onClick={() => refetch()}><RefreshCw className="h-3.5 w-3.5" />Refresh</Button></>} />
      <Panel>
        {isLoading ? <LoadingRows /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : !data?.length ? <EmptyState icon={<Activity className="h-6 w-6" />} title="No operations">Nothing has run{status !== "all" ? ` with status “${status}”` : " yet"}.</EmptyState> : (
          <Table><thead><tr><Th>Operation</Th><Th>Type</Th><Th>Target</Th><Th>Status</Th><Th>Started</Th><Th>Duration</Th></tr></thead><tbody>
            {data.map((o) => (
              <tr key={o.id} className="hover:bg-surface2">
                <Td><Link to={`/operations/${o.id}`} className="font-medium hover:text-accent">{o.title}</Link></Td>
                <Td className="text-muted">{TYPE_LABEL[o.type] ?? o.type}</Td>
                <Td className="text-muted">{[o.bench_name, o.site].filter(Boolean).join(" / ") || "—"}</Td>
                <Td><StatusBadge status={o.status} />{o.status === "running" && o.steps_total > 1 && <span className="ml-1.5 text-xs text-muted">step {Math.min(o.steps_done + 1, o.steps_total)}/{o.steps_total}</span>}</Td>
                <Td className="text-muted">{timeAgo(o.started_at ?? o.queued_at)}</Td><Td className="text-muted"><Elapsed op={o} /></Td>
              </tr>))}
          </tbody></Table>)}
      </Panel>
    </div>
  );
}

export function OperationDetail() {
  const { id = "" } = useParams();
  const nav = useNavigate(); const qc = useQueryClient();
  const { data: op, isLoading, error, refetch } = useOperation(id);
  const cancel = useMutation({ mutationFn: () => post(`/operations/${id}/cancel`), onSuccess: () => { toast.info("Cancelling…"); qc.invalidateQueries({ queryKey: ["operation", id] }); }, onError: (e) => toast.error("Could not cancel", { description: errMsg(e) }) });
  if (isLoading) return <LoadingRows n={4} />;
  if (error || !op) return <ErrorState error={error ?? "Operation not found"} onRetry={() => refetch()} />;
  const active = op.status === "running" || op.status === "queued";
  return (
    <div>
      <div className="mb-2 text-xs text-muted"><Link to="/operations" className="hover:text-fg">Operations</Link> / <span className="mono">{op.id}</span></div>
      <PageHeader title={<span className="flex items-center gap-2.5">{op.title}<StatusBadge status={op.status} /></span>}
        subtitle={[TYPE_LABEL[op.type] ?? op.type, op.bench_name, op.site].filter(Boolean).join(" · ")}
        actions={active ? <Button variant="outlineDanger" loading={cancel.isPending} onClick={() => cancel.mutate()}><Ban className="h-3.5 w-3.5" />{op.long_running ? "Stop" : "Cancel"}</Button> : op.bench_id ? <Button onClick={() => nav(`/benches/${op.bench_id}`)}>Open bench</Button> : null} />
      <div className="mb-4 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
        {[["Started", op.started_at ? new Date(op.started_at).toLocaleString() : "queued"], ["Elapsed", <Elapsed key="e" op={op} />], ["Exit code", op.exit_code ?? "—"], ["Steps", op.steps_total > 1 ? `${op.steps_done}/${op.steps_total} complete` : "single command"]].map(([k, v]) => (
          <div key={String(k)} className="rounded-md border border-line bg-surface px-3 py-2"><div className="text-[11px] uppercase tracking-wide text-muted">{k}</div><div className="mt-0.5 mono">{v}</div></div>))}
      </div>
      {op.status === "queued" && <div className="mb-4"><Callout tone="info">Waiting for another operation on this bench to finish (operations on one bench run one at a time).</Callout></div>}
      {op.status === "failed" && <div className="mb-4 space-y-2"><Callout tone="err" title="Operation failed">{op.error}</Callout>{op.hint && <Callout tone="warn" title="Suggested fix">{op.hint}</Callout>}</div>}
      {op.status === "cancelled" && <div className="mb-4"><Callout tone="warn">This operation was cancelled before it finished.</Callout></div>}
      <div className="mb-4"><div className="mb-1 text-xs font-medium text-muted">Command{op.steps_total > 1 ? "s" : ""} (secrets removed)</div><pre className="mono overflow-x-auto rounded-md border border-line bg-bg p-3">{op.description}</pre></div>
      <LogViewer opId={op.id} onStatus={() => qc.invalidateQueries({ queryKey: ["operation", id] })} height="h-[460px]" />
      <p className="mt-2 text-xs text-muted">Progress is shown as completed steps only; this app never invents percentages the underlying command does not report. <Mono>{op.pid ? `pid ${op.pid}` : ""}</Mono></p>
    </div>
  );
}
