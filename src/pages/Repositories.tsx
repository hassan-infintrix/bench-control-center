import { useMutation, useQuery } from "@tanstack/react-query";
import { CloudDownload, FolderOpen, GitBranch, GitCommit, Search } from "lucide-react";
import * as React from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/form";
import { Badge, Callout, EmptyState, ErrorState, LoadingRows, Mono, PageHeader, Panel, Spinner, Table, Td, Th } from "@/components/ui/misc";
import { get, post } from "@/lib/api";
import { errMsg, useOperationMutation, useRepos } from "@/lib/queries";
import type { Operation, Repo } from "@/lib/types";

export default function Repositories() {
  const { data, isLoading, error, refetch } = useRepos();
  const nav = useNavigate();
  const [q, setQ] = React.useState(""); const [sel, setSel] = React.useState<{ repo: Repo; view: "branches" | "commits" } | null>(null);
  const fetchOp = useOperationMutation<Repo>((r) => post<Operation>(`/benches/${r.bench_id}/repositories/${r.name}/fetch`), { label: "Fetch failed to start", onStarted: (o) => nav(`/operations/${o.id}`) });
  const openDir = useMutation({ mutationFn: (r: Repo) => post(`/benches/${r.bench_id}/repositories/${r.name}/open-directory`), onError: (e) => toast.error("Could not open folder", { description: errMsg(e) }) });
  const rows = (data ?? []).filter((r) => `${r.name} ${r.remote_url} ${r.bench_name}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader title="Repositories" subtitle="Git repositories of the apps in your benches. Read-only except for fetch, which never touches your working tree." />
      <div className="relative mb-3 max-w-xs"><Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted" /><Input aria-label="Search repositories" className="pl-8" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Panel>
        {isLoading ? <LoadingRows /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : !data?.length ? <EmptyState icon={<GitBranch className="h-6 w-6" />} title="No Git repositories found">Apps that are Git checkouts inside your registered benches appear here.</EmptyState> : (
          <Table><thead><tr><Th>Repository</Th><Th>Bench</Th><Th>Branch</Th><Th>Commit</Th><Th>Status</Th><Th>Version</Th><Th>Remote</Th><Th /></tr></thead><tbody>
            {rows.map((r) => (
              <tr key={r.bench_id + r.name} className="hover:bg-surface2">
                <Td className="font-medium">{r.name}</Td><Td className="text-muted">{r.bench_name}</Td>
                <Td><Badge mono>{r.branch ?? "detached"}</Badge></Td><Td><Mono className="text-muted">{r.commit_short}</Mono></Td>
                <Td><div className="flex flex-wrap gap-1">{r.dirty ? <Badge tone="warn">{r.changed_files} changed</Badge> : <Badge tone="ok">clean</Badge>}{!!r.behind && <Badge tone="accent">↓{r.behind}</Badge>}{!!r.ahead && <Badge>↑{r.ahead}</Badge>}</div></Td>
                <Td><Mono>{r.app_version ?? "—"}</Mono></Td><Td><Mono className="max-w-[240px] truncate text-muted">{r.remote_url ?? "no remote"}</Mono></Td>
                <Td><div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setSel({ repo: r, view: "branches" })}><GitBranch className="h-3 w-3" />Branches</Button>
                  <Button size="sm" variant="ghost" onClick={() => setSel({ repo: r, view: "commits" })}><GitCommit className="h-3 w-3" />Commits</Button>
                  <Button size="sm" variant="ghost" disabled={!r.remote_url} loading={fetchOp.isPending && fetchOp.variables?.name === r.name} onClick={() => fetchOp.mutate(r)}><CloudDownload className="h-3 w-3" />Fetch</Button>
                  <Button size="sm" variant="ghost" aria-label={`Open ${r.name} folder`} onClick={() => openDir.mutate(r)}><FolderOpen className="h-3 w-3" /></Button>
                </div></Td>
              </tr>))}
          </tbody></Table>)}
      </Panel>
      {sel && <RepoDialog repo={sel.repo} view={sel.view} onClose={() => setSel(null)} />}
    </div>
  );
}

function RepoDialog({ repo, view, onClose }: { repo: Repo; view: "branches" | "commits"; onClose: () => void }) {
  const path = `/benches/${repo.bench_id}/repositories/${repo.name}/${view}`;
  const { data, isLoading, error } = useQuery({ queryKey: ["repo", repo.bench_id, repo.name, view], queryFn: () => get<any>(path) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={`${repo.name} · ${view}`} description={<Mono>{repo.path}</Mono>}>
      {isLoading ? <Spinner /> : error ? <Callout tone="err">{errMsg(error)}</Callout> : data?.error ? <Callout tone="err">{data.error}</Callout> : view === "branches" ? (
        <ul className="divide-y divide-line rounded-md border border-line">{data.branches.map((b: any) => <li key={b.name} className="flex items-center gap-2 px-3 py-1.5"><Mono className={b.current ? "text-accent" : ""}>{b.name}</Mono>{b.current && <Badge tone="accent">current</Badge>}{b.remote && <Badge>remote</Badge>}<Mono className="ml-auto text-muted">{b.commit}</Mono><span className="w-44 text-right text-xs text-muted">{b.date}</span></li>)}</ul>
      ) : (
        <ul className="divide-y divide-line rounded-md border border-line">{data.commits.map((c: any) => <li key={c.hash} className="flex items-baseline gap-3 px-3 py-1.5"><Mono className="text-accent">{c.short}</Mono><span className="min-w-0 flex-1 truncate">{c.subject}</span><span className="text-xs text-muted">{c.author}</span><span className="w-40 text-right text-xs text-muted">{c.date.slice(0, 16)}</span></li>)}</ul>
      )}
    </Dialog>
  );
}
