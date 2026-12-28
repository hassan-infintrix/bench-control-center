import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, Play, RefreshCw, Square, Terminal, Trash2, Hammer } from "lucide-react";
import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Badge, Callout, EmptyState, ErrorState, HealthBadge, LoadingRows, Mono, PageHeader, Panel, StatusBadge, Table, Tabs, TabsContent, TabsList, TabsTrigger, Td, Th, levelTone } from "@/components/ui/misc";
import { del, get, post } from "@/lib/api";
import { errMsg, useBench, useDevServer, useOperationMutation, useOperations } from "@/lib/queries";
import type { Bench, BenchApp, Operation, Site } from "@/lib/types";
import { duration, timeAgo } from "@/lib/utils";
import { useDialogs } from "@/features/dialogs-context";
import { useQuery } from "@tanstack/react-query";

export default function BenchDetail() {
  const id = Number(useParams().id);
  const nav = useNavigate(); const qc = useQueryClient(); const { show } = useDialogs();
  const { data: b, isLoading, error, refetch } = useBench(id);
  const dev = useDevServer(id);
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const action = (label: string, fn: () => Promise<unknown>, ok?: (r: any) => string) => useMutation({ mutationFn: fn, onSuccess: (r) => { toast.success(ok ? ok(r) : label); qc.invalidateQueries(); }, onError: (e) => toast.error(`${label} failed`, { description: errMsg(e) }) });
  const openDir = action("Open directory", () => post(`/benches/${id}/open-directory`));
  const openTerm = action("Open terminal", () => post(`/benches/${id}/open-terminal`), (r) => `Opened ${r.terminal}`);
  const refresh = action("Refresh discovery", () => post(`/benches/${id}/refresh`), () => "Discovery refreshed and bench verified");
  const stop = action("Stop dev server", () => post(`/benches/${id}/dev-server/stop`), () => "Development server stopped");
  const start = useOperationMutation<void>(() => post<Operation>(`/benches/${id}/dev-server/start`), { label: "Could not start dev server" });
  const build = useOperationMutation<void>(() => post<Operation>(`/benches/${id}/build-assets`, {}), { label: "Could not start build", onStarted: (o) => nav(`/operations/${o.id}`) });
  const remove = useMutation({ mutationFn: () => del(`/benches/${id}`), onSuccess: () => { toast.success("Registration removed", { description: "No files were deleted." }); qc.invalidateQueries(); nav("/benches"); }, onError: (e) => toast.error("Could not remove", { description: errMsg(e) }) });

  if (isLoading) return <LoadingRows n={6} />;
  if (error || !b) return <ErrorState error={error ?? "Bench not found"} onRetry={() => refetch()} title="Could not load bench" />;
  const running = dev.data?.running;
  return (
    <div>
      <div className="mb-2 text-xs text-muted"><Link to="/benches" className="hover:text-fg">Benches</Link> / {b.name}</div>
      <PageHeader title={<span className="flex items-center gap-2.5">{b.name}<HealthBadge level={b.health} /></span>} subtitle={<Mono>{b.path}</Mono>}
        actions={<>
          <Button loading={openDir.isPending} onClick={() => openDir.mutate()}><FolderOpen className="h-3.5 w-3.5" />Open directory</Button>
          <Button loading={openTerm.isPending} onClick={() => openTerm.mutate()}><Terminal className="h-3.5 w-3.5" />Terminal</Button>
          {running ? <Button variant="danger" loading={stop.isPending} onClick={() => stop.mutate()}><Square className="h-3.5 w-3.5" />Stop server</Button>
            : <Button variant="primary" disabled={!b.valid} loading={start.isPending} onClick={() => start.mutate()}><Play className="h-3.5 w-3.5" />Start server</Button>}
          <Button loading={refresh.isPending} onClick={() => refresh.mutate()}><RefreshCw className="h-3.5 w-3.5" />Refresh</Button>
          <Button variant="outlineDanger" onClick={() => setConfirmRemove(true)}><Trash2 className="h-3.5 w-3.5" />Remove</Button>
        </>} />
      {!b.valid ? <Callout tone="err" title="This directory is no longer a valid bench">{b.checks[0]?.detail}. You can remove the registration (files are never deleted).</Callout> : (
        <Tabs defaultValue="overview">
          <TabsList><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="sites">Sites ({b.site_count})</TabsTrigger><TabsTrigger value="apps">Applications ({b.app_count})</TabsTrigger><TabsTrigger value="config">Configuration</TabsTrigger><TabsTrigger value="ops">Operations</TabsTrigger></TabsList>
          <TabsContent value="overview"><OverviewTab b={b} dev={dev.data} /></TabsContent>
          <TabsContent value="sites"><SitesTab b={b} /></TabsContent>
          <TabsContent value="apps"><AppsTab b={b} onGet={() => show("getApp", { benchId: b.id })} /></TabsContent>
          <TabsContent value="config"><ConfigTab id={id} onBuild={() => build.mutate()} building={build.isPending} /></TabsContent>
          <TabsContent value="ops"><OpsTab id={id} /></TabsContent>
        </Tabs>
      )}
      <ConfirmDialog open={confirmRemove} onOpenChange={setConfirmRemove} title="Remove bench registration" confirmLabel="Remove registration" loading={remove.isPending} onConfirm={() => remove.mutate()}
        description={<>“{b.name}” will disappear from this app. <b>Nothing on disk is deleted or changed</b> — you can register it again any time.</>} />
    </div>
  );
}

function OverviewTab({ b, dev }: { b: Bench; dev?: { running: boolean; pid: number | null; port: number; started_at?: string; operation_id: string | null } }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel className="p-4">
        <h3 className="mb-3 text-sm font-medium">Environment</h3>
        <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-2 text-[13px]">
          <dt className="text-muted">Frappe</dt><dd className="mono">{b.frappe_version} {b.frappe_branch && <Badge mono>{b.frappe_branch}</Badge>}</dd>
          <dt className="text-muted">Python</dt><dd><Mono>{b.python_version ?? "—"}</Mono></dd>
          <dt className="text-muted">Python executable</dt><dd><Mono>{b.python_executable ?? "not found"}</Mono></dd>
          <dt className="text-muted">Bench CLI</dt><dd><Mono>{b.bench_executable ?? "not found"}</Mono></dd>
          <dt className="text-muted">Web port</dt><dd><Mono>{b.webserver_port}</Mono></dd>
          {Object.entries(b.directories ?? {}).map(([k, v]) => <React.Fragment key={k}><dt className="text-muted">{k}/</dt><dd><Mono className="text-muted">{v}</Mono></dd></React.Fragment>)}
        </dl>
        {b.support && b.support.level !== "ok" && <div className="mt-3"><Callout tone="warn" title="Version support">{b.support.message}</Callout></div>}
      </Panel>
      <div className="space-y-5">
        <Panel className="p-4">
          <h3 className="mb-2 text-sm font-medium">Development server</h3>
          {dev?.running ? <div className="space-y-1 text-[13px]"><div className="flex items-center gap-2"><Badge tone="accent"><span className="pulse-dot h-1.5 w-1.5 rounded-full bg-accent" />running</Badge><span className="mono text-muted">pid {dev.pid} · up {duration(dev.started_at)}</span></div>
            <div className="text-muted">Managed by this app on port {dev.port}. <Link className="text-accent hover:underline" to={`/operations/${dev.operation_id}`}>View output</Link></div></div>
            : <p className="text-[13px] text-muted">Not running. Starting runs <Mono>bench start</Mono> on port {dev?.port ?? b.webserver_port} as a managed process; only processes started here can be stopped here.</p>}
        </Panel>
        <Panel>
          <h3 className="border-b border-line px-4 py-2.5 text-sm font-medium">Health checks</h3>
          <ul className="divide-y divide-line">{b.checks.map((c) => <li key={c.id} className="flex items-start gap-3 px-4 py-2"><Badge tone={levelTone(c.level)} className="mt-0.5 w-16 justify-center">{c.level}</Badge><div className="min-w-0"><div>{c.label}</div><div className="mono break-all text-muted">{c.detail}</div></div></li>)}</ul>
        </Panel>
      </div>
    </div>
  );
}

function SitesTab({ b }: { b: Bench }) {
  const { show } = useDialogs();
  const { data, isLoading } = useQuery({ queryKey: ["bench-sites", b.id], queryFn: () => get<Site[]>(`/benches/${b.id}/sites`) });
  if (isLoading) return <LoadingRows n={3} />;
  return (
    <Panel>
      {!data?.length ? <EmptyState title="No sites in this bench" action={<Button variant="primary" onClick={() => show("createSite", { benchId: b.id })}>Create site</Button>}>Create the first site with the guided workflow.</EmptyState> : (
        <Table><thead><tr><Th>Site</Th><Th>Apps</Th><Th>Database</Th><Th>Backups</Th></tr></thead><tbody>
          {data.map((s) => <tr key={s.name} className="hover:bg-surface2"><Td><Link className="font-medium hover:text-accent" to={`/sites?site=${encodeURIComponent(s.name)}&bench=${b.id}`}>{s.name}</Link></Td><Td><Mono>{s.installed_apps?.join(", ") ?? "—"}</Mono></Td><Td><Badge tone={s.database?.state === "reachable" ? "ok" : "neutral"}>{s.db_type}</Badge></Td><Td>{s.backup_count}</Td></tr>)}
        </tbody></Table>)}
    </Panel>
  );
}

function AppsTab({ b, onGet }: { b: Bench; onGet: () => void }) { return <AppsTable apps={b.apps ?? []} header={<Button variant="primary" onClick={onGet}>Get app</Button>} />; }

export function AppsTable({ apps, header, showBench }: { apps: (BenchApp & { bench_name?: string })[]; header?: React.ReactNode; showBench?: boolean }) {
  return (
    <Panel>
      {header && <div className="flex justify-end border-b border-line p-2">{header}</div>}
      {!apps.length ? <EmptyState title="No apps found" /> : (
        <Table><thead><tr>{showBench && <Th>Bench</Th>}<Th>App</Th><Th>Version</Th><Th>Branch</Th><Th>Commit</Th><Th>Remote</Th><Th>Compatibility</Th></tr></thead><tbody>
          {apps.map((a) => (
            <tr key={(a.bench_name ?? "") + a.name} className="hover:bg-surface2">
              {showBench && <Td>{a.bench_name}</Td>}
              <Td><span className="font-medium">{a.name}</span>{a.git.dirty && <Badge tone="warn" className="ml-1.5">modified</Badge>}</Td>
              <Td><Mono>{a.version ?? "—"}</Mono></Td><Td>{a.git.is_git_repo ? <Badge mono>{a.git.branch ?? "detached"}</Badge> : <span className="text-muted">not a git repo</span>}</Td>
              <Td><Mono className="text-muted">{a.git.commit_short ?? "—"}</Mono></Td><Td><Mono className="text-muted">{a.git.remote_url ?? "—"}</Mono></Td>
              <Td>{a.compatibility.length ? a.compatibility.map((c) => <div key={c.message}><Badge tone={c.level === "error" ? "err" : "warn"}>{c.level}</Badge> <span className="text-xs text-muted">{c.message}</span></div>) : <Badge tone="ok">OK</Badge>}{a.frappe_dependency && <div className="mono mt-0.5 text-[11px] text-muted">frappe {a.frappe_dependency}</div>}</Td>
            </tr>))}
        </tbody></Table>)}
    </Panel>
  );
}

function ConfigTab({ id, onBuild, building }: { id: number; onBuild: () => void; building: boolean }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["bench-config", id], queryFn: () => get<{ common_site_config: Record<string, unknown> | null; procfile: string | null; apps_txt: string[] }>(`/benches/${id}/config`) });
  if (isLoading) return <LoadingRows n={3} />;
  if (error) return <ErrorState error={error} />;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel className="p-4"><h3 className="mb-2 text-sm font-medium">sites/common_site_config.json</h3><p className="mb-2 text-xs text-muted">Secret-looking values are masked. Read-only here.</p><pre className="mono max-h-96 overflow-auto rounded-md border border-line bg-bg p-3">{JSON.stringify(data?.common_site_config, null, 2)}</pre></Panel>
      <div className="space-y-5">
        <Panel className="p-4"><h3 className="mb-2 text-sm font-medium">Procfile</h3><pre className="mono max-h-48 overflow-auto rounded-md border border-line bg-bg p-3">{data?.procfile ?? "No Procfile"}</pre></Panel>
        <Panel className="p-4"><h3 className="mb-2 text-sm font-medium">Assets</h3><p className="mb-2 text-xs text-muted">Compile JS/CSS for all apps with <Mono>bench build</Mono>.</p><Button loading={building} onClick={onBuild}><Hammer className="h-3.5 w-3.5" />Build assets</Button></Panel>
      </div>
    </div>
  );
}

function OpsTab({ id }: { id: number }) {
  const { data, isLoading } = useOperations({ bench_id: id });
  if (isLoading) return <LoadingRows n={3} />;
  return <Panel>{!data?.length ? <EmptyState title="No operations for this bench yet" /> : <Table><thead><tr><Th>Operation</Th><Th>Status</Th><Th>When</Th><Th>Duration</Th></tr></thead><tbody>{data.map((o) => <tr key={o.id} className="hover:bg-surface2"><Td><Link className="hover:text-accent" to={`/operations/${o.id}`}>{o.title}</Link></Td><Td><StatusBadge status={o.status} /></Td><Td className="text-muted">{timeAgo(o.queued_at)}</Td><Td className="mono text-muted">{duration(o.started_at, o.ended_at)}</Td></tr>)}</tbody></Table>}</Panel>;
}
