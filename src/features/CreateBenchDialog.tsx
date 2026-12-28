import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import * as React from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DirectoryField } from "@/components/ui/DirectoryField";
import { CheckRow, Field, Input, Select } from "@/components/ui/form";
import { Callout, Spinner } from "@/components/ui/misc";
import { get, post } from "@/lib/api";
import { useOperationMutation, useSettings } from "@/lib/queries";
import { absPathSchema, benchNameSchema, branchSchema, gitSourceSchema } from "@/lib/schemas";
import type { Operation } from "@/lib/types";

interface Caps { available: boolean; reason: string | null; flags: string[]; pythons: { path: string; version: string }[]; default_python?: string }
const BRANCHES = ["version-16", "develop", "version-15", "version-14"];

export function CreateBenchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const nav = useNavigate();
  const { data: s } = useSettings();
  const caps = useQuery({ queryKey: ["bench-create-caps"], queryFn: () => get<Caps>("/benches/create-capabilities"), enabled: open });
  const [name, setName] = React.useState("");
  const [parent, setParent] = React.useState("");
  const [branch, setBranch] = React.useState("version-16");
  const [python, setPython] = React.useState("");
  const [skipAssets, setSkipAssets] = React.useState(false);
  const [devMode, setDevMode] = React.useState(false);
  const [apps, setApps] = React.useState<{ url: string; branch: string }[]>([]);
  const [touched, setTouched] = React.useState(false);
  React.useEffect(() => { if (open && s && !parent) setParent(s.settings.preferred_dev_directory); }, [open, s, parent]);
  React.useEffect(() => { if (open && caps.data?.default_python && !python) setPython(caps.data.default_python); }, [open, caps.data, python]);
  const run = useOperationMutation<void>(() => post<Operation>("/benches/create", {
    name: name.trim(), parent_dir: parent.trim(), frappe_branch: branch.trim(), python: python || null,
    skip_assets: skipAssets, dev_mode: devMode, apps: apps.filter((a) => a.url.trim()).map((a) => ({ url: a.url.trim(), branch: a.branch.trim() || null })),
  }), { label: "Could not create bench", onStarted: (op) => { onOpenChange(false); nav(`/operations/${op.id}`); } });
  const errs = {
    name: benchNameSchema.safeParse(name), parent: absPathSchema.safeParse(parent), branch: branchSchema.safeParse(branch),
  };
  const appErrs = apps.map((a) => (a.url.trim() ? gitSourceSchema.safeParse(a.url) : null));
  const valid = errs.name.success && errs.parent.success && errs.branch.success && appErrs.every((r) => !r || r.success);
  const msg = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (touched && !r.success ? r.error!.issues[0].message : null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} wide title="Create bench" description="Runs `bench init` in the chosen directory and registers the new bench when it finishes."
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button variant="primary" loading={run.isPending} disabled={caps.data?.available === false} onClick={() => { setTouched(true); if (valid) run.mutate(); }}>Create bench</Button></>}>
      {caps.isLoading ? <div className="flex items-center gap-2 text-xs text-muted"><Spinner />Checking the Bench CLI…</div> : (
        <div className="space-y-4">
          {caps.data?.available === false && <Callout tone="err" title="Bench CLI unavailable">{caps.data.reason ?? "Install it with `pipx install frappe-bench`."}</Callout>}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Bench name" htmlFor="cb-name" error={msg(errs.name)}><Input id="cb-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="frappe-bench" mono /></Field>
            <Field label="Frappe branch / version" htmlFor="cb-branch" error={msg(errs.branch)}>
              <Input id="cb-branch" list="cb-branches" value={branch} onChange={(e) => setBranch(e.target.value)} mono />
              <datalist id="cb-branches">{BRANCHES.map((b) => <option key={b} value={b} />)}</datalist>
            </Field>
          </div>
          <Field label="Parent directory" htmlFor="cb-parent" error={msg(errs.parent)} hint={parent && name ? <>Will create <span className="mono">{parent.replace(/\/$/, "")}/{name}</span></> : undefined}>
            <DirectoryField id="cb-parent" value={parent} onChange={setParent} title="Where should the bench be created?" />
          </Field>
          <Field label="Python interpreter" hint="Frappe v16 benches in this environment use Python 3.14; `bench init` fails clearly if the interpreter is unsupported. Leave on default to let Bench choose.">
            <Select value={python || "__default"} onValueChange={(v) => setPython(v === "__default" ? "" : v)}
              options={[{ value: "__default", label: "Bench default" }, ...(caps.data?.pythons ?? []).map((p) => ({ value: p.path, label: `Python ${p.version} — ${p.path}` }))]} />
          </Field>
          <div className="space-y-2">
            {caps.data?.flags.includes("--skip-assets") && <CheckRow id="cb-skip" checked={skipAssets} onChange={setSkipAssets} label="Skip asset build" hint="Faster init; run a build later." />}
            {caps.data?.flags.includes("--dev") && <CheckRow id="cb-dev" checked={devMode} onChange={setDevMode} label="Enable developer mode" />}
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between"><span className="text-xs font-medium text-muted">Initial apps (optional)</span><Button size="sm" variant="ghost" onClick={() => setApps([...apps, { url: "", branch: "" }])}><Plus className="h-3 w-3" />Add app</Button></div>
            {apps.map((a, i) => (
              <div key={i} className="flex items-start gap-2">
                <div className="flex-1"><Input aria-label={`App ${i + 1} repository`} mono placeholder="erpnext or https://github.com/org/app" value={a.url} onChange={(e) => setApps(apps.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                  {touched && appErrs[i] && !appErrs[i]!.success && <p role="alert" className="mt-1 text-xs text-err">{appErrs[i]!.error!.issues[0].message}</p>}</div>
                <Input aria-label={`App ${i + 1} branch`} className="w-36" mono placeholder="branch" value={a.branch} onChange={(e) => setApps(apps.map((x, j) => (j === i ? { ...x, branch: e.target.value } : x)))} />
                <Button size="icon" variant="ghost" aria-label="Remove app" onClick={() => setApps(apps.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}
