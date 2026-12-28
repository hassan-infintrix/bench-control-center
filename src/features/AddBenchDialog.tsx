import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge, Callout, HealthBadge, Mono } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DirectoryField } from "@/components/ui/DirectoryField";
import { Field } from "@/components/ui/form";
import { post } from "@/lib/api";
import { errMsg } from "@/lib/queries";
import { absPathSchema } from "@/lib/schemas";
import type { Bench, DiscoveredBench } from "@/lib/types";

export function useRegisterBench(onDone?: (b: Bench) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (path: string) => post<Bench>("/benches/register", { path }),
    onSuccess: (b) => { qc.invalidateQueries(); toast.success(`Registered ${b.name}`, { description: `${b.site_count} sites · ${b.app_count} apps · frappe ${b.frappe_version}` }); onDone?.(b); },
    onError: (e) => toast.error("Could not register bench", { description: errMsg(e) }),
  });
}

export function ScanResults({ found, onRegister, busy }: { found: DiscoveredBench[]; onRegister: (p: string) => void; busy: boolean }) {
  if (!found.length) return <Callout tone="info">No benches found in that directory (searched up to two levels deep).</Callout>;
  return (
    <ul className="divide-y divide-line rounded-md border border-line" aria-label="Discovered benches">
      {found.map((b) => (
        <li key={b.path} className="flex items-center gap-3 px-3 py-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 font-medium">{b.name}<HealthBadge level={b.health} /></div>
            <Mono className="text-muted">{b.path}</Mono>
            <div className="mt-0.5 text-xs text-muted">frappe {b.frappe_version ?? "?"} · Python {b.python_version ?? "?"} · {b.site_count} sites · {b.app_count} apps</div>
          </div>
          {b.registered ? <Badge tone="ok">Registered</Badge> : <Button size="sm" variant="primary" disabled={busy} onClick={() => onRegister(b.path)}>Register</Button>}
        </li>
      ))}
    </ul>
  );
}

export function AddBenchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [path, setPath] = React.useState("");
  const [found, setFound] = React.useState<DiscoveredBench[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const reg = useRegisterBench(() => { setFound(null); onOpenChange(false); });
  const scan = useMutation({ mutationFn: () => post<DiscoveredBench[]>("/benches/discover", { directories: [path.trim()] }), onSuccess: setFound, onError: (e) => setErr(errMsg(e)) });
  React.useEffect(() => { if (!open) { setPath(""); setFound(null); setErr(null); } }, [open]);
  const check = absPathSchema.safeParse(path);
  const pathErr = path && !check.success ? check.error.issues[0].message : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add existing bench" wide
      description="Pick a bench directory to register it, or a parent folder to scan. Nothing on disk is changed.">
      <div className="space-y-4">
        <Field label="Directory" error={pathErr} hint="A bench root (contains apps/ and sites/) or a folder that contains benches.">
          <DirectoryField id="add-bench-path" value={path} onChange={(v) => { setPath(v); setErr(null); }} title="Select bench or parent folder" />
        </Field>
        {err && <Callout tone="err">{err}</Callout>}
        <div className="flex gap-2">
          <Button variant="primary" disabled={!check.success} loading={reg.isPending} onClick={() => { setErr(null); reg.mutate(path.trim(), { onError: (e) => setErr(errMsg(e)) }); }}>Register this directory</Button>
          <Button disabled={!check.success} loading={scan.isPending} onClick={() => { setErr(null); scan.mutate(); }}><Search className="h-3.5 w-3.5" />Scan for benches</Button>
        </div>
        {found && <ScanResults found={found} busy={reg.isPending} onRegister={(p) => reg.mutate(p)} />}
      </div>
    </Dialog>
  );
}
