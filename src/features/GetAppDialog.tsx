import { useMutation } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import * as React from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckRow, Field, Input, Select } from "@/components/ui/form";
import { Callout } from "@/components/ui/misc";
import { post } from "@/lib/api";
import { errMsg, useBenches, useOperationMutation } from "@/lib/queries";
import { branchSchema, gitSourceSchema } from "@/lib/schemas";
import type { Operation, SourceCheck } from "@/lib/types";

const SUGGESTIONS = ["erpnext", "hrms", "crm", "helpdesk", "insights", "lms", "payments", "builder", "wiki", "drive"];

export function GetAppDialog({ open, onOpenChange, initialBenchId }: { open: boolean; onOpenChange: (o: boolean) => void; initialBenchId?: number }) {
  const nav = useNavigate();
  const { data: benches } = useBenches();
  const [benchId, setBenchId] = React.useState("");
  const [source, setSource] = React.useState("");
  const [branch, setBranch] = React.useState("");
  const [overwrite, setOverwrite] = React.useState(false);
  const [skipAssets, setSkipAssets] = React.useState(false);
  const [check, setCheck] = React.useState<SourceCheck | null>(null);
  const [touched, setTouched] = React.useState(false);
  React.useEffect(() => { if (open) { setBenchId(initialBenchId ? String(initialBenchId) : (b) => b); } else { setSource(""); setBranch(""); setCheck(null); setTouched(false); setOverwrite(false); } }, [open, initialBenchId]);
  React.useEffect(() => { if (open && !benchId && benches?.length) setBenchId(String(benches[0].id)); }, [open, benches, benchId]);
  const verify = useMutation({ mutationFn: () => post<SourceCheck>("/apps/verify-source", { source: source.trim(), branch: branch.trim() || null }), onSuccess: setCheck });
  const run = useOperationMutation<void>(() => post<Operation>(`/benches/${benchId}/apps/get`, { source: source.trim(), branch: branch.trim() || null, overwrite, skip_assets: skipAssets }),
    { label: "Could not start Get App", onStarted: (op) => { onOpenChange(false); nav(`/operations/${op.id}`); } });
  const src = gitSourceSchema.safeParse(source);
  const br = branch.trim() ? branchSchema.safeParse(branch) : { success: true as const };
  const valid = src.success && br.success && !!benchId;
  React.useEffect(() => setCheck(null), [source, branch]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} wide title="Get app" description="Downloads an app into the bench's apps/ folder with `bench get-app`. It is not installed on any site yet."
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button variant="primary" loading={run.isPending} onClick={() => { setTouched(true); if (valid) run.mutate(); }}>Get app</Button></>}>
      <div className="space-y-4">
        <Field label="Target bench"><Select id="ga-bench" value={benchId} onValueChange={setBenchId} options={(benches ?? []).filter((b) => b.valid).map((b) => ({ value: String(b.id), label: `${b.name} — frappe ${b.frappe_version}` }))} /></Field>
        <Field label="Repository URL or Frappe app name" htmlFor="ga-source" error={touched && !src.success ? src.error.issues[0].message : null}
          hint="Public repos work directly. For private repos, configure an SSH key or Git credential helper — this app never asks for or stores Git passwords.">
          <Input id="ga-source" list="ga-suggest" mono value={source} onChange={(e) => setSource(e.target.value)} placeholder="https://github.com/frappe/hrms" />
          <datalist id="ga-suggest">{SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Branch or tag" htmlFor="ga-branch" error={touched && !br.success ? "Invalid branch or tag name" : null}>
          <div className="flex gap-2">
            <Input id="ga-branch" list="ga-branches" mono value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="version-16 (leave empty for repository default)" />
            <datalist id="ga-branches">{[...(check?.branches ?? []), ...(check?.tags ?? [])].map((b) => <option key={b} value={b} />)}</datalist>
            <Button disabled={!src.success || !br.success} loading={verify.isPending} onClick={() => verify.mutate()}>Verify</Button>
          </div>
        </Field>
        {verify.isError && <Callout tone="err">{errMsg(verify.error)}</Callout>}
        {check && (check.ok && check.branch_exists !== false
          ? <Callout tone="ok"><span className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5" />Repository reachable — {check.branches.length} branches, {check.tags.length} recent tags{check.branch_exists ? `; '${branch}' exists` : ""}.</span></Callout>
          : <Callout tone="err" title="Verification failed">{check.error}{check.hint && <div className="mt-1 text-muted">{check.hint}</div>}</Callout>)}
        <div className="space-y-2">
          <CheckRow id="ga-skip" checked={skipAssets} onChange={setSkipAssets} label="Skip asset build" />
          <CheckRow id="ga-over" checked={overwrite} onChange={setOverwrite} label="Overwrite if the app folder already exists" hint="Replaces apps/<name>. Uncommitted changes there would be lost." />
        </div>
      </div>
    </Dialog>
  );
}
