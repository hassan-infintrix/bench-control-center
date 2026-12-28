import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpDown, Plus, RefreshCw, Search, Server } from "lucide-react";
import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Badge, EmptyState, ErrorState, HealthBadge, LoadingRows, Mono, PageHeader, Panel, Table, Td, Th } from "@/components/ui/misc";
import { get } from "@/lib/api";
import { useBenches } from "@/lib/queries";
import { shortPath } from "@/lib/utils";
import { useDialogs } from "@/features/dialogs-context";
import type { Bench } from "@/lib/types";

type SortKey = "name" | "frappe_version" | "site_count" | "app_count" | "health";
const rank = { ok: 0, warning: 1, error: 2 } as const;

export default function Benches() {
  const { data, isLoading, error, refetch, isFetching } = useBenches();
  const qc = useQueryClient(); const nav = useNavigate(); const { show } = useDialogs();
  const [q, setQ] = React.useState(""); const [health, setHealth] = React.useState("all");
  const [sort, setSort] = React.useState<{ k: SortKey; dir: "asc" | "desc" }>({ k: "name", dir: "asc" });
  const rows = React.useMemo(() => {
    const f = (data ?? []).filter((b) => (health === "all" || b.health === health) && (`${b.name} ${b.path}`.toLowerCase().includes(q.toLowerCase())));
    const v = (b: Bench) => (sort.k === "health" ? rank[b.health] : sort.k === "name" ? b.name.toLowerCase() : (b[sort.k] as any) ?? "");
    return [...f].sort((a, b) => (v(a) > v(b) ? 1 : v(a) < v(b) ? -1 : 0) * (sort.dir === "asc" ? 1 : -1));
  }, [data, q, health, sort]);
  const th = (k: SortKey, label: string) => <Th onClick={() => setSort((s) => ({ k, dir: s.k === k && s.dir === "asc" ? "desc" : "asc" }))} sorted={sort.k === k ? sort.dir : null}>{label}</Th>;
  return (
    <div>
      <PageHeader title="Benches" subtitle="Frappe benches registered with this app."
        actions={<><Button loading={isFetching} onClick={() => { get<Bench[]>("/benches?refresh=true").then((d) => qc.setQueryData(["benches"], d)); }}><RefreshCw className="h-3.5 w-3.5" />Refresh</Button><Button onClick={() => show("addBench")}>Add existing</Button><Button variant="primary" onClick={() => show("createBench")}><Plus className="h-3.5 w-3.5" />Create bench</Button></>} />
      <div className="mb-3 flex gap-2">
        <div className="relative max-w-xs flex-1"><Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted" /><Input aria-label="Search benches" className="pl-8" placeholder="Search name or path…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="w-40"><Select value={health} onValueChange={setHealth} options={[{ value: "all", label: "All health" }, { value: "ok", label: "Healthy" }, { value: "warning", label: "Warnings" }, { value: "error", label: "Errors" }]} /></div>
      </div>
      <Panel>
        {isLoading ? <LoadingRows /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : !data?.length ? (
          <EmptyState icon={<Server className="h-6 w-6" />} title="No benches registered" action={<Button variant="primary" onClick={() => show("addBench")}>Add a bench</Button>}>Register an existing bench or create a new one.</EmptyState>
        ) : !rows.length ? <EmptyState title="No matching benches">Try a different search or filter.</EmptyState> : (
          <Table>
            <thead><tr>{th("name", "Name")}<Th>Directory</Th>{th("frappe_version", "Frappe")}<Th>Python</Th>{th("app_count", "Apps")}{th("site_count", "Sites")}{th("health", "Health")}<Th><ArrowUpDown className="hidden" /></Th></tr></thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className="cursor-pointer hover:bg-surface2" onClick={() => nav(`/benches/${b.id}`)}>
                  <Td><Link to={`/benches/${b.id}`} className="font-medium hover:text-accent" onClick={(e) => e.stopPropagation()}>{b.name}</Link></Td>
                  <Td><Mono className="text-muted">{shortPath(b.path)}</Mono></Td>
                  <Td><Mono>{b.frappe_version ?? "—"}</Mono>{b.support && b.support.level !== "ok" && <Badge tone="warn" className="ml-1.5">unsupported</Badge>}</Td>
                  <Td><Mono>{b.python_version ?? "—"}</Mono></Td>
                  <Td className="tabular-nums">{b.app_count ?? "—"}</Td><Td className="tabular-nums">{b.site_count ?? "—"}</Td>
                  <Td><HealthBadge level={b.health} /></Td><Td />
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
