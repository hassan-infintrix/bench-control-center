import { Activity, FolderPlus, Globe, Package, Plus, Server, TriangleAlert, Terminal } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, ErrorState, HealthBadge, LoadingRows, PageHeader, Panel, StatusBadge } from "@/components/ui/misc";
import { useAllSites, useBenches, useOperations } from "@/lib/queries";
import { timeAgo, duration } from "@/lib/utils";
import { useDialogs } from "@/features/dialogs-context";

function Stat({ icon: Icon, label, value, to, tone }: { icon: any; label: string; value: React.ReactNode; to: string; tone?: string }) {
  return (
    <Link to={to} className="rounded-lg border border-line bg-surface p-4 transition-colors hover:bg-surface2">
      <div className="mb-2 flex items-center gap-2 text-xs text-muted"><Icon className="h-3.5 w-3.5" />{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${tone ?? ""}`}>{value}</div>
    </Link>
  );
}

export default function Overview() {
  const benches = useBenches(); const sites = useAllSites(); const ops = useOperations(); const running = useOperations({ status: "running" });
  const { show } = useDialogs();
  if (benches.isLoading) return <LoadingRows n={6} />;
  if (benches.error) return <ErrorState error={benches.error} onRetry={() => benches.refetch()} />;
  const b = benches.data ?? [];
  const appCount = b.reduce((n, x) => n + (x.app_count ?? 0), 0);
  const servers = (running.data ?? []).filter((o) => o.type === "dev_server_start");
  const failed = (ops.data ?? []).filter((o) => o.status === "failed");
  const recent = (ops.data ?? []).slice(0, 8);
  const unhealthy = b.filter((x) => x.health !== "ok");
  return (
    <div>
      <PageHeader title="Overview" subtitle="Live view of the benches registered on this machine."
        actions={<><Button onClick={() => show("addBench")}><FolderPlus className="h-3.5 w-3.5" />Add bench</Button><Button onClick={() => show("createBench")}><Plus className="h-3.5 w-3.5" />Create bench</Button><Button disabled={!b.length} onClick={() => show("createSite")}><Globe className="h-3.5 w-3.5" />Create site</Button><Button disabled={!b.length} onClick={() => show("getApp")}><Package className="h-3.5 w-3.5" />Get app</Button><Button asChild variant="ghost"><Link to="/operations"><Activity className="h-3.5 w-3.5" />Operations</Link></Button></>} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat icon={Server} label="Benches" value={b.length} to="/benches" />
        <Stat icon={Globe} label="Sites" value={sites.isLoading ? "…" : sites.data?.length ?? 0} to="/sites" />
        <Stat icon={Package} label="Downloaded apps" value={appCount} to="/apps" />
        <Stat icon={Terminal} label="Dev servers running" value={servers.length} to="/benches" tone={servers.length ? "text-accent" : ""} />
        <Stat icon={TriangleAlert} label="Failed operations" value={failed.length} to="/operations" tone={failed.length ? "text-err" : ""} />
      </div>
      {!b.length ? (
        <Panel><EmptyState icon={<Server className="h-6 w-6" />} title="No benches registered" action={<Button variant="primary" onClick={() => show("addBench")}>Add a bench</Button>}>Add an existing Frappe bench or create a new one to get started.</EmptyState></Panel>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel>
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5"><h2 className="text-sm font-medium">Bench health</h2><Link to="/benches" className="text-xs text-muted hover:text-fg">All benches</Link></div>
            <ul className="divide-y divide-line">
              {b.map((x) => (
                <li key={x.id}><Link to={`/benches/${x.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface2">
                  <div className="min-w-0 flex-1"><div className="font-medium">{x.name}</div><div className="mono truncate text-muted">{x.path}</div></div>
                  <span className="mono text-xs text-muted">v{x.frappe_version ?? "?"}</span><HealthBadge level={x.health} />
                </Link></li>
              ))}
            </ul>
            {unhealthy.length > 0 && <div className="border-t border-line px-4 py-2 text-xs text-muted">{unhealthy.length} bench(es) need attention — open one to see which checks fail.</div>}
          </Panel>
          <Panel>
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5"><h2 className="text-sm font-medium">Recent operations</h2><Link to="/operations" className="text-xs text-muted hover:text-fg">View all</Link></div>
            {ops.isLoading ? <LoadingRows n={3} /> : !recent.length ? <EmptyState title="No operations yet">Operations you run from this app will show up here with their logs.</EmptyState> : (
              <ul className="divide-y divide-line">
                {recent.map((o) => (
                  <li key={o.id}><Link to={`/operations/${o.id}`} className="flex items-center gap-3 px-4 py-2 hover:bg-surface2">
                    <StatusBadge status={o.status} /><span className="min-w-0 flex-1 truncate">{o.title}</span><span className="text-xs text-muted">{o.status === "running" ? duration(o.started_at) : timeAgo(o.ended_at ?? o.queued_at)}</span>
                  </Link></li>
                ))}
              </ul>
            )}
          </Panel>
          {failed.length > 0 && (
            <Panel className="lg:col-span-2">
              <div className="border-b border-line px-4 py-2.5"><h2 className="text-sm font-medium text-err">Failed operations</h2></div>
              <ul className="divide-y divide-line">{failed.slice(0, 5).map((o) => (
                <li key={o.id}><Link to={`/operations/${o.id}`} className="flex items-start gap-3 px-4 py-2 hover:bg-surface2"><Badge tone="err">exit {o.exit_code ?? "—"}</Badge><div className="min-w-0 flex-1"><div>{o.title}</div><div className="truncate text-xs text-muted">{o.hint ?? o.error}</div></div><span className="text-xs text-muted">{timeAgo(o.ended_at)}</span></Link></li>
              ))}</ul>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}
