import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Database, ExternalLink, Eraser, FileJson, RefreshCw, RotateCcw, Trash2, Wrench } from "lucide-react";
import * as React from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { CheckRow, Field, Input } from "@/components/ui/form";
import { Badge, Callout, Mono, Spinner } from "@/components/ui/misc";
import { get, openExternal, post } from "@/lib/api";
import { errMsg, useOperationMutation } from "@/lib/queries";
import type { Backup, Operation, RestorePreview, Site } from "@/lib/types";
import { bytes, timeAgo } from "@/lib/utils";
import { useDialogs } from "./dialogs-context";

const base = (s: Site) => `/benches/${s.bench_id}/sites/${encodeURIComponent(s.name)}`;

export function SiteDrawer({ site, onClose }: { site: Site | null; onClose: () => void }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { show } = useDialogs();
  const [dlg, setDlg] = React.useState<null | "config" | "restore" | "delete" | "uninstall">(null);
  const [uninstallApp, setUninstallApp] = React.useState<string>("");
  const [restoreBackup, setRestoreBackup] = React.useState<Backup | null>(null);
  const go = (op: Operation) => nav(`/operations/${op.id}`);
  const s = site;
  const apps = useQuery({ queryKey: ["installed-apps", s?.bench_id, s?.name], enabled: !!s, queryFn: () => get<{ ok: boolean; apps: { name: string; version?: string | null; branch?: string | null }[]; error: string | null }>(`${base(s!)}/installed-apps`) });
  const backups = useQuery({ queryKey: ["site-backups", s?.bench_id, s?.name], enabled: !!s, queryFn: () => get<Backup[]>(`${base(s!)}/backups`) });
  const migrate = useOperationMutation<void>(() => post<Operation>(`${base(s!)}/migrate`, {}), { label: "Migrate failed to start", onStarted: go });
  const backup = useOperationMutation<boolean>((files) => post<Operation>(`${base(s!)}/backup`, { with_files: files }), { label: "Backup failed to start", onStarted: go });
  const clear = useOperationMutation<void>(() => post<Operation>(`${base(s!)}/clear-cache`, {}), { label: "Clear cache failed to start", onStarted: go });
  const refreshApps = useMutation({ mutationFn: () => get(`${base(s!)}/installed-apps?refresh=true`), onSuccess: () => { qc.invalidateQueries({ queryKey: ["installed-apps"] }); qc.invalidateQueries({ queryKey: ["sites"] }); toast.success("Installed apps verified with Frappe"); }, onError: (e) => toast.error("Verification failed", { description: errMsg(e) }) });
  const config = useQuery({ queryKey: ["site-config", s?.bench_id, s?.name], enabled: dlg === "config" && !!s, queryFn: () => get<{ path: string; config: Record<string, unknown> }>(`${base(s!)}/config`) });

  if (!s) return null;
  const installed: { name: string; version?: string | null; branch?: string | null }[] = apps.data?.ok ? apps.data.apps : (s.installed_apps ?? []).map((n) => ({ name: n }));
  return (
    <>
      <Dialog side open={!!site} onOpenChange={(o) => !o && onClose()} title={s.name} description={<>in <span className="text-fg">{s.bench_name}</span></>}>
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => openExternal(s.url.href)}><ExternalLink className="h-3.5 w-3.5" />Open in browser</Button>
            <Button loading={migrate.isPending} onClick={() => migrate.mutate()}><Wrench className="h-3.5 w-3.5" />Migrate</Button>
            <Button loading={backup.isPending} onClick={() => backup.mutate(false)}><Archive className="h-3.5 w-3.5" />Backup</Button>
            <Button loading={backup.isPending} onClick={() => backup.mutate(true)}>Backup + files</Button>
            <Button loading={clear.isPending} onClick={() => clear.mutate()}><Eraser className="h-3.5 w-3.5" />Clear cache</Button>
            <Button onClick={() => setDlg("config")}><FileJson className="h-3.5 w-3.5" />Config</Button>
          </div>
          {s.url.note && <Callout tone="info">{s.url.note}</Callout>}
          <dl className="grid grid-cols-[130px_1fr] gap-x-4 gap-y-2 text-[13px]">
            <dt className="text-muted">URL</dt><dd><Mono>{s.url.href}</Mono></dd>
            <dt className="text-muted">Directory</dt><dd><Mono>{s.path}</Mono></dd>
            <dt className="text-muted">Configuration</dt><dd>{s.config_status === "ok" ? <Badge tone="ok">site_config.json OK</Badge> : <Badge tone="err">unreadable</Badge>}</dd>
            <dt className="text-muted">Database</dt><dd className="flex flex-wrap items-center gap-2"><Mono>{s.db_type}{s.db_name ? ` · ${s.db_name}` : ""}</Mono>{s.database && <Badge tone={s.database.state === "reachable" ? "ok" : s.database.state === "unreachable" ? "err" : "neutral"}>server {s.database.state}</Badge>}</dd>
            <dt className="text-muted" />{s.database && <dd className="text-xs text-muted">{s.database.detail}. This only checks the server accepts connections, not that the site’s own database exists.</dd>}
            <dt className="text-muted">Flags</dt><dd className="flex gap-1.5">{s.is_default && <Badge tone="accent">default site</Badge>}{s.developer_mode && <Badge>developer mode</Badge>}{s.maintenance_mode && <Badge tone="warn">maintenance</Badge>}</dd>
          </dl>

          <section>
            <div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Installed apps</h3>
              <Button size="sm" variant="ghost" loading={refreshApps.isPending} onClick={() => refreshApps.mutate()}><RefreshCw className="h-3 w-3" />Verify with Frappe</Button></div>
            {apps.isLoading && <Spinner />}
            {apps.data && !apps.data.ok && <Callout tone="warn" title="Could not ask Frappe">{apps.data.error}<div className="mt-1 text-muted">Showing apps recorded in site_config.json.</div></Callout>}
            <ul className="divide-y divide-line rounded-md border border-line">
              {installed.map((a) => (
                <li key={a.name} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="font-medium">{a.name}</span>{a.version && <Mono className="text-muted">{a.version}</Mono>}
                  {a.branch && <Badge mono>{a.branch}</Badge>}
                  {a.name !== "frappe" && <Button size="sm" variant="ghost" className="ml-auto text-err" onClick={() => { setUninstallApp(a.name); setDlg("uninstall"); }}>Uninstall</Button>}
                </li>
              ))}
              {!installed.length && <li className="px-3 py-2 text-xs text-muted">No installed apps recorded.</li>}
            </ul>
            <Button size="sm" className="mt-2" onClick={() => show("installApp", { benchId: s.bench_id, site: s.name })}>Install an app…</Button>
          </section>

          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Backups</h3>
            {backups.isLoading && <Spinner />}
            {backups.data && !backups.data.length && <p className="text-xs text-muted">No backups yet. Use “Backup” above.</p>}
            <ul className="divide-y divide-line rounded-md border border-line">
              {backups.data?.map((b) => (
                <li key={b.id} className="flex items-center gap-2 px-3 py-1.5">
                  <Database className="h-3.5 w-3.5 text-muted" /><Mono>{b.id}</Mono><span className="text-xs text-muted">{bytes(b.size)}{b.public_files || b.private_files ? " · with files" : ""} · {timeAgo(new Date(b.modified * 1000).toISOString())}</span>
                  <Button size="sm" variant="ghost" className="ml-auto" onClick={() => { setRestoreBackup(b); setDlg("restore"); }}><RotateCcw className="h-3 w-3" />Restore…</Button>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-md border border-err/30 p-3">
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-err">Danger zone</h3>
            <p className="mb-2 text-xs text-muted">Deleting removes this site’s database and files. Only this site is affected — never the bench.</p>
            <Button variant="outlineDanger" onClick={() => setDlg("delete")}><Trash2 className="h-3.5 w-3.5" />Delete site…</Button>
          </section>
        </div>
      </Dialog>

      <Dialog open={dlg === "config"} onOpenChange={(o) => !o && setDlg(null)} title={`Configuration · ${s.name}`} description="site_config.json with secret-looking values masked.">
        {config.isLoading ? <Spinner /> : config.error ? <Callout tone="err">{errMsg(config.error)}</Callout> : <pre className="mono max-h-[60vh] overflow-auto rounded-md border border-line bg-bg p-3">{JSON.stringify(config.data?.config, null, 2)}</pre>}
      </Dialog>
      <RestoreDialog site={s} backup={restoreBackup} open={dlg === "restore"} onClose={() => setDlg(null)} onStarted={go} />
      <DeleteDialog site={s} open={dlg === "delete"} onClose={() => setDlg(null)} onStarted={(o) => { onClose(); go(o); }} />
      <UninstallDialog site={s} app={uninstallApp} open={dlg === "uninstall"} onClose={() => setDlg(null)} onStarted={go} />
    </>
  );
}

function RestoreDialog({ site, backup, open, onClose, onStarted }: { site: Site; backup: Backup | null; open: boolean; onClose: () => void; onStarted: (o: Operation) => void }) {
  const [typed, setTyped] = React.useState(""); const [ack, setAck] = React.useState(false); const [first, setFirst] = React.useState(true);
  const [withFiles, setWithFiles] = React.useState(false); const [force, setForce] = React.useState(false); const [pw, setPw] = React.useState("");
  React.useEffect(() => { if (open) { setTyped(""); setAck(false); setFirst(true); setWithFiles(false); setForce(false); setPw(""); } }, [open]);
  const prev = useQuery({ queryKey: ["restore-preview", site.bench_id, site.name, backup?.id], enabled: open && !!backup, queryFn: () => get<RestorePreview>(`${base(site)}/backups/${backup!.id}/preview`) });
  const run = useOperationMutation<void>(() => post<Operation>(`${base(site)}/restore`, { backup_id: backup!.id, confirm_site_name: typed, confirm_overwrite: ack, backup_first: first, with_files: withFiles, force, db_root_password: pw || null }),
    { label: "Restore failed to start", onStarted: (o) => { onClose(); onStarted(o); } });
  const problems = prev.data?.problems ?? [];
  const hasFiles = !!(backup?.public_files || backup?.private_files);
  const ok = typed === site.name && ack && (problems.length === 0 || force);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Restore backup" description={<>Restore <Mono>{backup?.id}</Mono> into <Mono>{site.name}</Mono></>}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" disabled={!ok} loading={run.isPending} onClick={() => run.mutate()}>Restore and overwrite</Button></>}>
      <div className="space-y-4">
        <Callout tone="err" title="Existing data will be overwritten">The current database of <b>{site.name}</b> will be replaced with the contents of this backup. This cannot be undone unless you keep the safety backup below.</Callout>
        {prev.isLoading && <Spinner />}
        {prev.data && <ul className="space-y-1 text-xs">
          <li className="text-muted">Database file: <Mono>{prev.data.database_file.split("/").pop()}</Mono> ({prev.data.dump_type} dump)</li>
          {problems.map((p) => <li key={p}><Callout tone="err">{p}</Callout></li>)}{prev.data.warnings.map((p) => <li key={p}><Callout tone="warn">{p}</Callout></li>)}
          {!problems.length && !prev.data.warnings.length && <li className="text-ok">Backup passed validation (readable, matching database type).</li>}
        </ul>}
        <CheckRow id="rs-first" checked={first} onChange={setFirst} label="Take a safety backup of the current site first" hint="Recommended. Runs as step 1 and the restore is skipped if it fails." />
        {hasFiles && <CheckRow id="rs-files" checked={withFiles} onChange={setWithFiles} label="Also restore public/private files" />}
        {problems.length > 0 && <CheckRow id="rs-force" checked={force} onChange={setForce} label="Ignore validation problems (not recommended)" />}
        <Field label="Database root password" hint="Only needed if your setup requires it; used for this command only."><Input id="rs-pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
        <CheckRow id="rs-ack" checked={ack} onChange={setAck} label="I understand that existing data in this site may be overwritten." />
        <Field label={`Type the site name (${site.name}) to confirm`}><Input id="rs-type" mono value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} /></Field>
      </div>
    </Dialog>
  );
}

function DeleteDialog({ site, open, onClose, onStarted }: { site: Site; open: boolean; onClose: () => void; onStarted: (o: Operation) => void }) {
  const [pw, setPw] = React.useState(""); const [noBackup, setNoBackup] = React.useState(false); const [user, setUser] = React.useState("");
  React.useEffect(() => { if (open) { setPw(""); setNoBackup(false); setUser(""); } }, [open]);
  const run = useOperationMutation<string>((typed) => post<Operation>(`${base(site)}/delete`, { confirm_site_name: typed, db_root_password: pw || null, db_root_username: user || null, no_backup: noBackup }),
    { label: "Delete failed to start", onStarted: (o) => { onClose(); onStarted(o); } });
  return (
    <ConfirmDialog open={open} onOpenChange={(o) => !o && onClose()} title={`Delete site ${site.name}`} confirmLabel="Delete site permanently" requirePhrase={site.name} loading={run.isPending} onConfirm={(t) => run.mutate(t)}
      description={<>This runs <Mono>bench drop-site</Mono>: the site’s <b>database and files are removed</b>. By default Bench archives the site and takes a backup first. The bench and its other sites are not touched.</>}>
      {site.db_type !== "sqlite" && <>
        <Field label="Database root username" hint="Default: root"><Input mono value={user} onChange={(e) => setUser(e.target.value)} placeholder="root" /></Field>
        <Field label="Database root password" hint="Needed to drop the site database. Leave empty to use a password saved in the OS keychain."><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field></>}
      <CheckRow id="del-nb" checked={noBackup} onChange={setNoBackup} label="Skip the pre-delete backup" hint="Data will be unrecoverable." />
    </ConfirmDialog>
  );
}

function UninstallDialog({ site, app, open, onClose, onStarted }: { site: Site; app: string; open: boolean; onClose: () => void; onStarted: (o: Operation) => void }) {
  const [noBackup, setNoBackup] = React.useState(false);
  React.useEffect(() => { if (open) setNoBackup(false); }, [open]);
  const run = useOperationMutation<{ typed: string; dry: boolean }>(({ typed, dry }) => post<Operation>(`/benches/${site.bench_id}/apps/uninstall`, { site: site.name, app, confirm_app_name: typed, dry_run: dry, no_backup: noBackup }),
    { label: "Uninstall failed to start", onStarted: (o) => { onClose(); onStarted(o); } });
  return (
    <ConfirmDialog open={open} onOpenChange={(o) => !o && onClose()} title={`Uninstall ${app}`} confirmLabel="Uninstall from site" requirePhrase={app} loading={run.isPending} onConfirm={(t) => run.mutate({ typed: t, dry: false })}
      description={<>Removes <b>{app}</b> and its doctypes/data from <b>{site.name}</b> only. The app’s source code stays in the bench’s <Mono>apps/</Mono> folder and other sites are unaffected. Bench takes a backup first unless you opt out.</>}>
      <Button size="sm" onClick={() => run.mutate({ typed: "", dry: true })}>Preview what would be removed (dry run)</Button>
      <CheckRow id="un-nb" checked={noBackup} onChange={setNoBackup} label="Skip the pre-uninstall backup" />
    </ConfirmDialog>
  );
}
