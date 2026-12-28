import { Badge, ErrorState, LoadingRows, Mono, PageHeader, Panel } from "@/components/ui/misc";
import { useEnvironment } from "@/lib/queries";
import { SystemCheck } from "@/features/SystemCheck";

export default function About() {
  const { data: e, isLoading, error, refetch } = useEnvironment();
  if (isLoading) return <LoadingRows />;
  if (error || !e) return <ErrorState error={error} onRetry={() => refetch()} />;
  return (
    <div className="max-w-3xl">
      <PageHeader title="About" subtitle={`Bench Control Center ${e.app_version}`} />
      <div className="space-y-5">
        {e.limitations.map((l) => <div key={l} className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-xs">{l}</div>)}
        <Panel className="p-4"><h2 className="mb-3 text-sm font-medium">System check</h2><SystemCheck /></Panel>
        <Panel className="p-4"><h2 className="mb-3 text-sm font-medium">System</h2>
          <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1.5 text-[13px]"><dt className="text-muted">Operating system</dt><dd className="mono">{e.os} {e.os_release} ({e.arch})</dd><dt className="text-muted">Backend</dt><dd className="mono">Python {e.backend_python}{e.frozen ? " (bundled)" : " (development)"}</dd><dt className="text-muted">Terminal launcher</dt><dd className="mono">{e.terminal_launcher ?? "none found"}</dd>
            <dt className="text-muted">Database servers</dt><dd className="flex gap-1.5"><Badge tone={e.database_servers.mariadb_3306 ? "ok" : "neutral"}>MariaDB :3306 {e.database_servers.mariadb_3306 ? "up" : "not detected"}</Badge><Badge tone={e.database_servers.postgres_5432 ? "ok" : "neutral"}>PostgreSQL :5432 {e.database_servers.postgres_5432 ? "up" : "not detected"}</Badge></dd></dl></Panel>
        <Panel className="p-4"><h2 className="mb-3 text-sm font-medium">Detected tools</h2>
          <ul className="divide-y divide-line">{Object.entries(e.tools).map(([k, t]) => <li key={k} className="flex items-center gap-3 py-1.5"><span className="w-20 font-medium">{k}</span>{t.path ? <><Badge tone="ok">found</Badge><Mono className="flex-1 text-muted">{t.path}</Mono><Mono>{t.version?.replace(/^.*?(\d)/, "$1").slice(0, 28)}</Mono></> : <Badge>not found</Badge>}</li>)}</ul></Panel>
        <Panel className="p-4"><h2 className="mb-3 text-sm font-medium">Python interpreters</h2><ul className="space-y-1">{e.pythons.map((p) => <li key={p.path} className="mono">{p.version} <span className="text-muted">{p.path}</span></li>)}</ul></Panel>
      </div>
    </div>
  );
}
