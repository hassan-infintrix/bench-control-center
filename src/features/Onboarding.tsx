import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Server } from "lucide-react";
import * as React from "react";
import logo from "@/assets/logo-mark.png";
import { Button } from "@/components/ui/button";
import { DirectoryField } from "@/components/ui/DirectoryField";
import { Field } from "@/components/ui/form";
import { Callout } from "@/components/ui/misc";
import { post, put } from "@/lib/api";
import { errMsg } from "@/lib/queries";
import { absPathSchema } from "@/lib/schemas";
import type { DiscoveredBench } from "@/lib/types";
import { ScanResults, useRegisterBench } from "./AddBenchDialog";
import { SystemCheck, useSetupCheck } from "./SystemCheck";
import { useDialogs } from "./dialogs-context";

export function Onboarding() {
  const qc = useQueryClient();
  const { show } = useDialogs();
  const setup = useSetupCheck();
  const [dir, setDir] = React.useState("");
  React.useEffect(() => { if (setup.data?.home && !dir) setDir(setup.data.home); }, [setup.data?.home]); // eslint-disable-line react-hooks/exhaustive-deps
  const [found, setFound] = React.useState<DiscoveredBench[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const finish = useMutation({ mutationFn: () => put("/settings", { onboarded: true }), onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }) });
  const reg = useRegisterBench(async () => { setFound((f) => f?.map((x) => ({ ...x })) ?? null); });
  const scan = useMutation({
    mutationFn: async () => { const d = dir.trim(); await put("/settings", { preferred_dev_directory: d }); return post<DiscoveredBench[]>("/benches/discover", { directories: [d] }); },
    onSuccess: (r) => { setFound(r); setErr(null); }, onError: (e) => setErr(errMsg(e)),
  });
  const valid = absPathSchema.safeParse(dir).success;
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-xl space-y-6">
        <div>
          <img src={logo} alt="" className="mb-4 h-12 w-auto" />
          <h1 className="text-xl font-semibold tracking-tight">Welcome to Bench Control Center</h1>
          <p className="mt-1.5 text-[13px] text-muted">Manage your local Frappe benches, sites, apps and repositories visually. Everything runs on this machine; nothing is uploaded.</p>
        </div>
        <div className="space-y-3 rounded-lg border border-line bg-surface p-4">
          <h2 className="text-sm font-medium">1 · Check your system</h2>
          <p className="text-xs text-muted">Bench Control Center looks for the tools Frappe needs and installs what it can for you.</p>
          <SystemCheck compact />
        </div>
        <div className="space-y-3 rounded-lg border border-line bg-surface p-4">
          <h2 className="flex items-center gap-2 text-sm font-medium"><Search className="h-4 w-4 text-accent" />2 · Find your benches</h2>
          <Field label="Development directory" error={dir && !valid ? "Enter an absolute path" : null} hint="Only this folder (two levels deep) is scanned, and only when you press Scan.">
            <DirectoryField value={dir} onChange={setDir} title="Where do you keep your benches?" />
          </Field>
          <Button variant="primary" disabled={!valid} loading={scan.isPending} onClick={() => scan.mutate()}>Scan</Button>
          {err && <Callout tone="err">{err}</Callout>}
          {found && <ScanResults found={found} busy={reg.isPending} onRegister={(p) => reg.mutate(p, { onSuccess: () => setFound((f) => f && f.map((x) => (x.path === p ? { ...x, registered: true } : x))) })} />}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Button className="h-auto flex-col items-start gap-1 py-3" onClick={() => show("addBench")}><Server className="h-4 w-4" /><span>Add a bench manually</span><span className="text-xs font-normal text-muted">Pick a directory</span></Button>
          <Button className="h-auto flex-col items-start gap-1 py-3" onClick={() => show("createBench")}><Plus className="h-4 w-4" /><span>Create a new bench</span><span className="text-xs font-normal text-muted">Runs bench init</span></Button>
        </div>
        <div className="text-right"><Button variant="ghost" onClick={() => finish.mutate()} loading={finish.isPending}>Skip for now</Button></div>
      </div>
    </div>
  );
}
