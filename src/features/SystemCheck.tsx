import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, Copy, Download, RefreshCw, Terminal, TriangleAlert } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { LogViewer } from "@/components/LogViewer";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Mono, Panel, Spinner, StatusBadge } from "@/components/ui/misc";
import { get, post } from "@/lib/api";
import { errMsg } from "@/lib/queries";
import type { Operation, SetupCheck, SetupItem } from "@/lib/types";

const icon = (s: SetupItem["status"]) =>
  s === "ok" ? <CheckCircle2 className="h-4 w-4 text-ok" /> : s === "warning" ? <TriangleAlert className="h-4 w-4 text-warn" /> : <CircleAlert className="h-4 w-4 text-err" />;

export function useSetupCheck() {
  return useQuery({ queryKey: ["setup-check"], queryFn: () => get<SetupCheck>("/setup/check"), refetchOnWindowFocus: true, staleTime: 0 });
}

/** Checks the tools Frappe development needs and installs what can be installed without admin rights. */
export function SystemCheck({ compact }: { compact?: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch, isFetching } = useSetupCheck();
  const [op, setOp] = React.useState<Operation | null>(null);
  const install = useMutation({
    mutationFn: (id: string) => post<Operation>(`/setup/install/${id}`),
    onSuccess: (o) => setOp(o), onError: (e) => toast.error("Could not start installation", { description: errMsg(e) }),
  });
  const term = useMutation({ mutationFn: () => post<{ terminal: string }>("/setup/open-terminal"), onSuccess: (r) => toast.success(`Opened ${r.terminal}`), onError: (e) => toast.error("Could not open a terminal", { description: errMsg(e) }) });
  const finished = op && ["completed", "failed", "cancelled"].includes(op.status);
  React.useEffect(() => { if (finished) qc.invalidateQueries({ queryKey: ["setup-check"] }); }, [finished, qc]);

  if (isLoading) return <div className="flex items-center gap-2 py-4 text-xs text-muted"><Spinner />Checking your system…</div>;
  if (error || !data) return <Callout tone="err" title="System check failed">{errMsg(error)}</Callout>;
  const copy = (c: string) => navigator.clipboard?.writeText(c).then(() => toast.success("Copied"), () => toast.error("Clipboard unavailable"));
  const missingRequired = data.items.filter((i) => i.required && i.status !== "ok");
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-[13px]">{data.ready ? <span className="flex items-center gap-1.5 text-ok"><CheckCircle2 className="h-4 w-4" />Everything required is installed.</span>
          : <span className="flex items-center gap-1.5 text-warn"><TriangleAlert className="h-4 w-4" />{missingRequired.length} required item{missingRequired.length > 1 ? "s" : ""} need attention.</span>}</div>
        <Button size="sm" variant="ghost" loading={isFetching} onClick={() => refetch()}><RefreshCw className="h-3 w-3" />Re-check</Button>
      </div>
      <Panel>
        <ul className="divide-y divide-line">
          {data.items.filter((i) => !compact || i.status !== "ok" || i.required).map((i) => (
            <li key={i.id} className="space-y-2 px-4 py-2.5">
              <div className="flex items-start gap-3">
                <span className="mt-0.5">{icon(i.status)}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-medium">{i.label}{!i.required && <Badge>recommended</Badge>}{i.version && i.status === "ok" && <Mono className="text-muted">{i.version.replace(/^[^\d]*/, "").slice(0, 24)}</Mono>}</div>
                  <div className="mono break-all text-muted">{i.detail}</div>
                </div>
                {i.fix?.kind === "auto" && <Button size="sm" variant="primary" loading={install.isPending && install.variables === i.id} disabled={!!op && !finished} onClick={() => install.mutate(i.id)}><Download className="h-3 w-3" />Install</Button>}
              </div>
              {i.fix?.kind === "auto" && <p className="pl-7 text-xs text-muted">{i.fix.label}. Installed for your user only — no administrator password needed.</p>}
              {i.fix?.kind === "manual" && (
                <div className="space-y-1.5 pl-7">
                  <p className="text-xs text-muted">This needs administrator rights, so run it yourself in a terminal:</p>
                  {i.fix.commands.map((c) => <div key={c} className="flex items-center gap-2 rounded-md border border-line bg-bg px-2.5 py-1.5"><code className="mono flex-1 whitespace-pre-wrap break-all">{c}</code><Button size="icon" variant="ghost" aria-label="Copy command" onClick={() => copy(c)}><Copy className="h-3.5 w-3.5" /></Button></div>)}
                  {i.fix.note && <p className="text-xs text-muted">{i.fix.note}</p>}
                  {data.terminal_available && i.fix.commands.length > 0 && <Button size="sm" loading={term.isPending} onClick={() => term.mutate()}><Terminal className="h-3 w-3" />Open a terminal</Button>}
                  <p className="text-xs text-muted">Then come back here — this list refreshes automatically.</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      {op && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[13px]"><StatusBadge status={op.status} /><span>{op.title}</span></div>
          <LogViewer opId={op.id} height="h-[220px]" onStatus={setOp} />
          {op.status === "failed" && <Callout tone="err" title="Installation failed">{op.error}{op.hint && <div className="mt-1">{op.hint}</div>}</Callout>}
          {op.status === "completed" && <Callout tone="ok">Installed. Re-checking…</Callout>}
        </div>
      )}
    </div>
  );
}
