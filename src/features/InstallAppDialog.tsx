import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/form";
import { Callout, Spinner } from "@/components/ui/misc";
import { get, post } from "@/lib/api";
import { useBenches, useOperationMutation } from "@/lib/queries";
import type { BenchApp, Operation, Site } from "@/lib/types";

export function InstallAppDialog({ open, onOpenChange, initialBenchId, initialApp, initialSite }: { open: boolean; onOpenChange: (o: boolean) => void; initialBenchId?: number; initialApp?: string; initialSite?: string }) {
  const nav = useNavigate();
  const { data: benches } = useBenches();
  const [benchId, setBenchId] = React.useState("");
  const [site, setSite] = React.useState("");
  const [app, setApp] = React.useState("");
  React.useEffect(() => {
    if (!open) return;
    setBenchId(initialBenchId ? String(initialBenchId) : ""); setApp(initialApp ?? ""); setSite(initialSite ?? "");
  }, [open, initialBenchId, initialApp, initialSite]);
  React.useEffect(() => { if (open && !benchId && benches?.length) setBenchId(String(benches[0].id)); }, [open, benches, benchId]);
  const apps = useQuery({ queryKey: ["bench-apps", benchId], queryFn: () => get<BenchApp[]>(`/benches/${benchId}/apps`), enabled: open && !!benchId });
  const sites = useQuery({ queryKey: ["bench-sites", benchId], queryFn: () => get<Site[]>(`/benches/${benchId}/sites`), enabled: open && !!benchId });
  const installed = useQuery({ queryKey: ["installed-apps", benchId, site], queryFn: () => get<{ ok: boolean; apps: { name: string }[]; error: string | null }>(`/benches/${benchId}/sites/${encodeURIComponent(site)}/installed-apps`), enabled: open && !!benchId && !!site });
  const run = useOperationMutation<void>(() => post<Operation>(`/benches/${benchId}/apps/install`, { site, app }), { label: "Could not install app", onStarted: (op) => { onOpenChange(false); nav(`/operations/${op.id}`); } });
  const selected = apps.data?.find((a) => a.name === app);
  const already = !!installed.data?.apps.some((a) => a.name === app);
  const errors = selected?.compatibility.filter((c) => c.level === "error") ?? [];
  const warnings = selected?.compatibility.filter((c) => c.level === "warning") ?? [];
  const ready = !!benchId && !!site && !!app && !already && errors.length === 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Install app on site" description="Runs `bench --site <site> install-app <app>`. The app must already be downloaded into the bench."
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button variant="primary" disabled={!ready} loading={run.isPending} onClick={() => run.mutate()}>Install</Button></>}>
      <div className="space-y-4">
        <Field label="Bench"><Select value={benchId} onValueChange={(v) => { setBenchId(v); setSite(""); setApp(""); }} options={(benches ?? []).filter((b) => b.valid).map((b) => ({ value: String(b.id), label: b.name }))} /></Field>
        <Field label="Site" hint={sites.data && !sites.data.length ? "This bench has no sites yet." : undefined}>
          <Select value={site} onValueChange={setSite} placeholder={sites.isLoading ? "Loading…" : "Select a site"} options={(sites.data ?? []).map((s) => ({ value: s.name, label: s.name }))} />
        </Field>
        <Field label="App" hint="Only apps downloaded in this bench are listed.">
          <Select value={app} onValueChange={setApp} placeholder={apps.isLoading ? "Loading…" : "Select an app"} options={(apps.data ?? []).filter((a) => a.name !== "frappe").map((a) => ({ value: a.name, label: `${a.name}${a.version ? ` (${a.version})` : ""}` }))} />
        </Field>
        {site && app && installed.isLoading && <div className="flex items-center gap-2 text-xs text-muted"><Spinner />Asking Frappe which apps are installed…</div>}
        {already && <Callout tone="warn">'{app}' is already installed on {site}.</Callout>}
        {installed.data && !installed.data.ok && <Callout tone="warn" title="Could not verify installed apps">{installed.data.error}</Callout>}
        {errors.map((c) => <Callout key={c.message} tone="err" title="Dependency problem">{c.message}</Callout>)}
        {warnings.map((c) => <Callout key={c.message} tone="warn">{c.message}</Callout>)}
      </div>
    </Dialog>
  );
}
