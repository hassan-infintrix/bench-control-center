import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DirectoryField } from "@/components/ui/DirectoryField";
import { Field, Input, Select, Switch } from "@/components/ui/form";
import { Badge, Callout, ErrorState, LoadingRows, PageHeader, Panel } from "@/components/ui/misc";
import { post, put } from "@/lib/api";
import { errMsg, useEnvironment, useSettings } from "@/lib/queries";
import type { Settings as S } from "@/lib/types";

export default function SettingsPage() {
  const { data, isLoading, error, refetch } = useSettings();
  const env = useEnvironment();
  const qc = useQueryClient();
  const [draft, setDraft] = React.useState<S | null>(null);
  const [newDir, setNewDir] = React.useState("");
  React.useEffect(() => { if (data) setDraft(data.settings); }, [data]);
  const save = useMutation({ mutationFn: (patch: Partial<S>) => put<{ settings: S }>("/settings", patch), onSuccess: () => { qc.invalidateQueries({ queryKey: ["settings"] }); toast.success("Settings saved"); }, onError: (e) => toast.error("Could not save", { description: errMsg(e) }) });
  const prune = useMutation({ mutationFn: () => post<{ removed: number }>("/settings/prune-history"), onSuccess: (r) => { toast.success(`Removed ${r.removed} old operation(s)`); qc.invalidateQueries({ queryKey: ["operations"] }); } });
  if (isLoading || !draft) return <LoadingRows n={6} />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const set = <K extends keyof S>(k: K, v: S[K]) => setDraft({ ...draft, [k]: v });
  const dirty = JSON.stringify(draft) !== JSON.stringify(data!.settings);
  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" subtitle="Preferences are stored locally in SQLite. Secrets are never stored there." actions={<Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(draft)}>Save changes</Button>} />
      <div className="space-y-5">
        <Panel className="space-y-4 p-4">
          <h2 className="text-sm font-medium">Appearance & startup</h2>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Theme"><Select id="set-theme" value={draft.theme} onValueChange={(v) => set("theme", v as S["theme"])} options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "system", label: "Match system" }]} /></Field>
            <Field label="On startup"><Select id="set-startup" value={draft.startup_behavior} onValueChange={(v) => set("startup_behavior", v as S["startup_behavior"])} options={[{ value: "restore", label: "Reopen last page" }, { value: "overview", label: "Show overview" }]} /></Field>
          </div>
        </Panel>
        <Panel className="space-y-4 p-4">
          <h2 className="text-sm font-medium">Development environment</h2>
          <Field label="Preferred development directory" hint="Used as the default parent folder when creating benches and for onboarding scans."><DirectoryField value={draft.preferred_dev_directory} onChange={(v) => set("preferred_dev_directory", v)} /></Field>
          <Field label="Default Python executable" hint="Passed to `bench init --python`. Empty = Bench decides.">
            <Select value={draft.default_python || "__none"} onValueChange={(v) => set("default_python", v === "__none" ? "" : v)} options={[{ value: "__none", label: "Bench default" }, ...(env.data?.pythons ?? []).map((p) => ({ value: p.path, label: `Python ${p.version} — ${p.path}` }))]} />
          </Field>
          <div className="space-y-2">
            <span className="text-xs font-medium text-muted">Bench discovery directories</span>
            <ul className="space-y-1">{draft.discovery_directories.map((d) => <li key={d} className="flex items-center gap-2 rounded-md border border-line px-2.5 py-1"><span className="mono flex-1 truncate">{d}</span><Button size="icon" variant="ghost" aria-label={`Remove ${d}`} onClick={() => set("discovery_directories", draft.discovery_directories.filter((x) => x !== d))}><X className="h-3.5 w-3.5" /></Button></li>)}</ul>
            <div className="flex gap-2"><div className="flex-1"><DirectoryField value={newDir} onChange={setNewDir} placeholder="Add a directory to scan…" /></div><Button disabled={!newDir.trim()} onClick={() => { set("discovery_directories", [...draft.discovery_directories, newDir.trim()]); setNewDir(""); }}><Plus className="h-3.5 w-3.5" />Add</Button></div>
            <p className="text-xs text-muted">Only these folders (two levels deep) are ever scanned.</p>
          </div>
        </Panel>
        <Panel className="space-y-4 p-4">
          <h2 className="text-sm font-medium">History & notifications</h2>
          <Field label="Operation log retention (days)"><div className="flex gap-2"><Input type="number" min={1} max={3650} className="w-28" value={draft.log_retention_days} onChange={(e) => set("log_retention_days", Number(e.target.value))} /><Button loading={prune.isPending} onClick={() => prune.mutate()}>Prune now</Button></div></Field>
          <div className="flex items-center justify-between"><label htmlFor="set-notif" className="text-[13px]">Notifications<span className="block text-xs text-muted">Notify when long operations finish (in-app).</span></label><Switch id="set-notif" checked={draft.notifications} onCheckedChange={(v) => set("notifications", v)} /></div>
          <div className="flex items-center justify-between"><label htmlFor="set-upd" className="text-[13px]">Check for application updates<span className="block text-xs text-muted">The updater is not configured in this build; this preference is saved for when it is.</span></label><Switch id="set-upd" checked={draft.check_updates} onCheckedChange={(v) => set("check_updates", v)} /></div>
        </Panel>
        <Panel className="space-y-2 p-4">
          <h2 className="text-sm font-medium">Credential storage</h2>
          {data!.keyring_available ? <Badge tone="ok">OS keychain available</Badge> : <Callout tone="warn" title="No OS keychain detected">Database root passwords cannot be remembered; you will be asked each time. Nothing is ever written to the app database as a fallback.</Callout>}
        </Panel>
      </div>
    </div>
  );
}
