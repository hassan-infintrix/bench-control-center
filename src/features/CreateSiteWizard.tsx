import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import * as React from "react";
import { useNavigate } from "react-router-dom";
import { LogViewer } from "@/components/LogViewer";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckRow, Field, Input, Select } from "@/components/ui/form";
import { Callout, Mono, Spinner, StatusBadge } from "@/components/ui/misc";
import { get, post } from "@/lib/api";
import { useBenches, useOperationMutation } from "@/lib/queries";
import { createSiteSchema, firstError } from "@/lib/schemas";
import type { BenchApp, Operation } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Caps { ok: boolean; error: string | null; flags: string[]; db_types: string[]; keyring_available: boolean; stored_db_root_password: boolean }
const STEPS = ["Bench", "Site name", "Database", "Administrator", "Apps", "Review", "Create"];

export function CreateSiteWizard({ open, onOpenChange, initialBenchId }: { open: boolean; onOpenChange: (o: boolean) => void; initialBenchId?: number }) {
  const nav = useNavigate();
  const { data: benches } = useBenches();
  const [step, setStep] = React.useState(0);
  const [benchId, setBenchId] = React.useState("");
  const [f, setF] = React.useState({ site_name: "", db_type: "mariadb", db_name: "", db_host: "", db_port: "", db_root_username: "", db_root_password: "", admin_password: "", admin_password_confirm: "" });
  const [remember, setRemember] = React.useState(false);
  const [selApps, setSelApps] = React.useState<string[]>([]);
  const [setDefault, setSetDefault] = React.useState(false);
  const [op, setOp] = React.useState<Operation | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  React.useEffect(() => {
    if (!open) return;
    setStep(0); setOp(null); setSelApps([]); setRemember(false); setSetDefault(false);
    setF({ site_name: "", db_type: "mariadb", db_name: "", db_host: "", db_port: "", db_root_username: "", db_root_password: "", admin_password: "", admin_password_confirm: "" });
    setBenchId(initialBenchId ? String(initialBenchId) : "");
  }, [open, initialBenchId]);
  React.useEffect(() => { if (open && !benchId && benches?.length) setBenchId(String(benches[0].id)); }, [open, benches, benchId]);

  const validBenches = (benches ?? []).filter((b) => b.valid);
  const bench = validBenches.find((b) => String(b.id) === benchId);
  const caps = useQuery({ queryKey: ["site-caps", benchId], queryFn: () => get<Caps>(`/benches/${benchId}/site-capabilities`), enabled: open && !!benchId });
  const apps = useQuery({ queryKey: ["bench-apps", benchId], queryFn: () => get<BenchApp[]>(`/benches/${benchId}/apps`), enabled: open && !!benchId });
  const existing = useQuery({ queryKey: ["bench-sites", benchId], queryFn: () => get<{ name: string }[]>(`/benches/${benchId}/sites`), enabled: open && !!benchId });

  const parsed = createSiteSchema.safeParse(f);
  const dupe = existing.data?.some((s) => s.name === f.site_name.trim());
  const siteErr = firstError(parsed, "site_name") ?? (dupe ? "A site with this name already exists in this bench" : null);
  const dbTypes = caps.data?.db_types?.length ? caps.data.db_types : ["mariadb"];
  const needsRoot = f.db_type !== "sqlite";
  const rootOk = !needsRoot || !!f.db_root_password || !!caps.data?.stored_db_root_password;
  const stepValid = [
    !!bench,
    !siteErr && f.site_name.trim() !== "",
    !firstError(parsed, "db_name") && !firstError(parsed, "db_host") && !firstError(parsed, "db_port") && rootOk,
    !firstError(parsed, "admin_password") && !firstError(parsed, "admin_password_confirm") && f.admin_password !== "",
    true, parsed.success && !siteErr && rootOk, true,
  ];

  const create = useOperationMutation<void>(() => post<Operation>(`/benches/${benchId}/sites`, {
    site_name: f.site_name.trim(), db_type: f.db_type, db_name: f.db_name || null, db_host: f.db_host || null,
    db_port: f.db_port ? Number(f.db_port) : null, db_root_username: f.db_root_username || null, db_root_password: f.db_root_password || null,
    remember_db_root_password: remember, admin_password: f.admin_password, install_apps: selApps, set_default: setDefault,
  }), { label: "Could not create site", onStarted: (o) => { setOp(o); setStep(6); } });

  const next = () => { if (step === 5) { create.mutate(); } else if (stepValid[step]) setStep(step + 1); };
  const finished = op && ["completed", "failed", "cancelled"].includes(op.status);

  return (
    <Dialog open={open} onOpenChange={onOpenChange} wide title="Create site" description="Guided `bench new-site`. Passwords are sent only to the local backend and are never logged."
      footer={step === 6 ? (
        <>{op && <Button variant="ghost" onClick={() => { onOpenChange(false); nav(`/operations/${op.id}`); }}>Open in Operations</Button>}<Button variant={finished ? "primary" : "secondary"} onClick={() => onOpenChange(false)}>{finished ? "Done" : "Close"}</Button></>
      ) : (
        <><Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</Button><Button variant="primary" disabled={!stepValid[step] || (step === 0 && !validBenches.length)} loading={create.isPending} onClick={next}>{step === 5 ? "Create site" : "Continue"}</Button></>
      )}>
      <ol className="mb-5 flex items-center gap-1.5 overflow-x-auto" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={cn("flex items-center gap-1.5 whitespace-nowrap text-xs", i === step ? "text-fg" : "text-muted")}>
            <span className={cn("flex h-4.5 w-4.5 items-center justify-center rounded-full border text-[10px]", i < step ? "border-accent bg-accent text-accent-fg" : i === step ? "border-accent text-accent" : "border-line")}>{i < step ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : i + 1}</span>{s}{i < STEPS.length - 1 && <span className="mx-1 h-px w-3 bg-line" />}
          </li>
        ))}
      </ol>

      {step === 0 && (validBenches.length ? (
        <Field label="Bench" htmlFor="cs-bench" hint={bench?.support && bench.support.level !== "ok" ? undefined : "The site is created inside this bench."}>
          <Select id="cs-bench" value={benchId} onValueChange={setBenchId} options={validBenches.map((b) => ({ value: String(b.id), label: `${b.name} — frappe ${b.frappe_version}` }))} />
          {bench?.support && bench.support.level !== "ok" && <div className="mt-2"><Callout tone="warn">{bench.support.message}</Callout></div>}
        </Field>
      ) : <Callout tone="warn">Register or create a bench first.</Callout>)}

      {step === 1 && (
        <Field label="Site name" error={f.site_name ? siteErr : null} hint="Names ending in .localhost resolve automatically in browsers (e.g. dev.localhost).">
          <Input id="cs-name" autoFocus mono value={f.site_name} onChange={(e) => set("site_name", e.target.value)} placeholder="mysite.localhost" />
        </Field>
      )}

      {step === 2 && (caps.isLoading ? <Spinner /> : (
        <div className="space-y-4">
          {caps.data && !caps.data.ok && <Callout tone="err" title="Could not read `bench new-site --help`">{caps.data.error}</Callout>}
          <Field label="Database type" hint={`Supported by your Bench CLI: ${dbTypes.join(", ")}`}>
            <Select id="cs-dbtype" value={f.db_type} onValueChange={(v) => set("db_type", v)} options={dbTypes.map((d) => ({ value: d, label: d }))} />
          </Field>
          {needsRoot && (<>
            <div className="grid grid-cols-2 gap-4">
              <Field label="DB root username" hint="Default: root"><Input id="cs-rootuser" mono value={f.db_root_username} onChange={(e) => set("db_root_username", e.target.value)} placeholder="root" autoComplete="off" /></Field>
              <Field label="DB root password" error={!rootOk ? "Required to create the site database" : null} hint={caps.data?.stored_db_root_password ? "A saved password in your OS keychain will be used if empty." : undefined}>
                <Input id="cs-rootpw" type="password" value={f.db_root_password} onChange={(e) => set("db_root_password", e.target.value)} autoComplete="new-password" />
              </Field>
            </div>
            {caps.data?.keyring_available
              ? <CheckRow id="cs-remember" checked={remember} onChange={setRemember} label="Remember the root password in the OS keychain" hint="Stored in your system credential store, never in the app's database." />
              : <p className="text-xs text-muted">No OS keychain available, so the password cannot be remembered.</p>}
            <div className="grid grid-cols-3 gap-4">
              <Field label="DB name (optional)" error={firstError(parsed, "db_name")}><Input mono value={f.db_name} onChange={(e) => set("db_name", e.target.value)} placeholder="auto" /></Field>
              <Field label="DB host (optional)" error={firstError(parsed, "db_host")}><Input mono value={f.db_host} onChange={(e) => set("db_host", e.target.value)} placeholder="localhost" /></Field>
              <Field label="DB port (optional)" error={firstError(parsed, "db_port")}><Input mono value={f.db_port} onChange={(e) => set("db_port", e.target.value)} placeholder="3306" inputMode="numeric" /></Field>
            </div>
          </>)}
        </div>
      ))}

      {step === 3 && (
        <div className="space-y-4">
          <Field label="Administrator password" error={f.admin_password ? firstError(parsed, "admin_password") : null} hint="For the 'Administrator' user. Used once for new-site and never stored by this app.">
            <Input id="cs-adminpw" type="password" autoFocus value={f.admin_password} onChange={(e) => set("admin_password", e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label="Confirm password" error={f.admin_password_confirm ? firstError(parsed, "admin_password_confirm") : null}>
            <Input id="cs-adminpw2" type="password" value={f.admin_password_confirm} onChange={(e) => set("admin_password_confirm", e.target.value)} autoComplete="new-password" />
          </Field>
          <Callout tone="info">Note: Bench takes passwords as command-line arguments, so they are briefly visible to other local users in the process list while the command runs. They are removed from every log and record the app keeps.</Callout>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-3">
          <p className="text-xs text-muted">Apps already downloaded in this bench. Frappe is always installed.</p>
          {apps.isLoading ? <Spinner /> : (apps.data ?? []).filter((a) => a.name !== "frappe").map((a) => {
            const bad = a.compatibility.find((c) => c.level === "error");
            return <CheckRow key={a.name} id={`cs-app-${a.name}`} disabled={!!bad} checked={selApps.includes(a.name)} onChange={(v) => setSelApps(v ? [...selApps, a.name] : selApps.filter((x) => x !== a.name))}
              label={<>{a.name} <span className="mono text-muted">{a.version}</span></>} hint={bad?.message} />;
          })}
          {apps.data && apps.data.length <= 1 && <p className="text-xs text-muted">No additional apps are downloaded. Use “Get app” first, then install on the site later.</p>}
          <CheckRow id="cs-default" checked={setDefault} onChange={setSetDefault} label="Set as the bench's default site" />
        </div>
      )}

      {step === 5 && (
        <dl className="grid grid-cols-[150px_1fr] gap-x-4 gap-y-2 text-[13px]">
          {([["Bench", bench?.name], ["Site", f.site_name], ["Database", f.db_type], ["DB root user", needsRoot ? (f.db_root_username || "root") : "—"], ["DB root password", needsRoot ? (f.db_root_password ? "•••••• (entered)" : "from OS keychain") : "—"],
            ["Custom DB name/host/port", [f.db_name, f.db_host, f.db_port].filter(Boolean).join(" / ") || "default"], ["Administrator password", "•••••• (entered)"], ["Apps", ["frappe", ...selApps].join(", ")], ["Default site", setDefault ? "yes" : "no"]] as const).map(([k, v]) => (
            <React.Fragment key={k}><dt className="text-muted">{k}</dt><dd className="mono">{v}</dd></React.Fragment>
          ))}
        </dl>
      )}

      {step === 6 && op && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-[13px]"><StatusBadge status={op.status} /><Mono>{f.site_name}</Mono></div>
          <LogViewer opId={op.id} height="h-[300px]" onStatus={setOp} />
          {op.status === "failed" && <Callout tone="err" title="Site creation failed">{op.error}{op.hint && <div className="mt-1">{op.hint}</div>}</Callout>}
          {op.status === "completed" && <Callout tone="ok">Site created. It now appears under Sites.</Callout>}
        </div>
      )}
    </Dialog>
  );
}
