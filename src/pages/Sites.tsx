import { Globe, Plus, Search } from "lucide-react";
import * as React from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Badge, EmptyState, ErrorState, LoadingRows, Mono, PageHeader, Panel, Table, Td, Th } from "@/components/ui/misc";
import { useAllSites, useBenches } from "@/lib/queries";
import { timeAgo } from "@/lib/utils";
import { SiteDrawer } from "@/features/SiteDrawer";
import { useDialogs } from "@/features/dialogs-context";

export default function Sites() {
  const { data, isLoading, error, refetch } = useAllSites();
  const { data: benches } = useBenches();
  const { show } = useDialogs();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = React.useState(""); const [bench, setBench] = React.useState("all");
  const selected = data?.find((s) => s.name === params.get("site") && String(s.bench_id) === (params.get("bench") ?? String(s.bench_id))) ?? null;
  const rows = (data ?? []).filter((s) => (bench === "all" || String(s.bench_id) === bench) && s.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader title="Sites" subtitle="Every site found in the registered benches." actions={<Button variant="primary" disabled={!benches?.length} onClick={() => show("createSite")}><Plus className="h-3.5 w-3.5" />Create site</Button>} />
      <div className="mb-3 flex gap-2">
        <div className="relative max-w-xs flex-1"><Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted" /><Input aria-label="Search sites" className="pl-8" placeholder="Search sites…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="w-52"><Select value={bench} onValueChange={setBench} options={[{ value: "all", label: "All benches" }, ...(benches ?? []).map((b) => ({ value: String(b.id), label: b.name }))]} /></div>
      </div>
      <Panel>
        {isLoading ? <LoadingRows /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : !data?.length ? (
          <EmptyState icon={<Globe className="h-6 w-6" />} title="No sites found" action={benches?.length ? <Button variant="primary" onClick={() => show("createSite")}>Create a site</Button> : undefined}>{benches?.length ? "None of your benches contain a site yet." : "Register a bench first."}</EmptyState>
        ) : !rows.length ? <EmptyState title="No matching sites" /> : (
          <Table><thead><tr><Th>Site</Th><Th>Bench</Th><Th>Installed apps</Th><Th>Config</Th><Th>Database</Th><Th>Last backup</Th></tr></thead><tbody>
            {rows.map((s) => (
              <tr key={s.bench_id + s.name} className="cursor-pointer hover:bg-surface2" tabIndex={0} onClick={() => setParams({ site: s.name, bench: String(s.bench_id) })} onKeyDown={(e) => e.key === "Enter" && setParams({ site: s.name, bench: String(s.bench_id) })}>
                <Td><span className="font-medium">{s.name}</span>{s.is_default && <Badge tone="accent" className="ml-1.5">default</Badge>}</Td>
                <Td className="text-muted">{s.bench_name}</Td>
                <Td><div className="flex flex-wrap gap-1">{s.installed_apps?.map((a) => <Badge key={a} mono>{a}</Badge>) ?? <span className="text-muted">unknown</span>}</div></Td>
                <Td>{s.config_status === "ok" ? <Badge tone="ok">OK</Badge> : <Badge tone="err">unreadable</Badge>}</Td>
                <Td>{s.database ? <Badge tone={s.database.state === "reachable" ? "ok" : s.database.state === "unreachable" ? "err" : "neutral"}>{s.database.type} · {s.database.state}</Badge> : "—"}</Td>
                <Td className="text-muted">{s.latest_backup ? <><Mono>{s.latest_backup.id}</Mono></> : "none"}{s.latest_backup && <span className="ml-1.5 text-xs">{timeAgo(new Date(s.latest_backup.modified * 1000).toISOString())}</span>}</Td>
              </tr>))}
          </tbody></Table>)}
      </Panel>
      <SiteDrawer site={selected} onClose={() => setParams({})} />
    </div>
  );
}
