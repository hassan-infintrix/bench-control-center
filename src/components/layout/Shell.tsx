import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { checkHealth, openSocket } from "@/lib/api";
import { useBenches, useSettings } from "@/lib/queries";
import { AddBenchDialog } from "@/features/AddBenchDialog";
import { CreateBenchDialog } from "@/features/CreateBenchDialog";
import { CreateSiteWizard } from "@/features/CreateSiteWizard";
import { GetAppDialog } from "@/features/GetAppDialog";
import { InstallAppDialog } from "@/features/InstallAppDialog";
import { useDialogs } from "@/features/dialogs-context";
import { Onboarding } from "@/features/Onboarding";
import { Callout, Spinner } from "@/components/ui/misc";
import { CommandPalette } from "./CommandPalette";
import { Sidebar } from "./Sidebar";

function useEventSocket() {
  const qc = useQueryClient();
  React.useEffect(() => {
    let ws: WebSocket | null = null; let stop = false; let timer: number | undefined;
    const connect = async () => {
      try {
        ws = await openSocket("/ws/events");
        ws.onmessage = (m) => {
          const ev = JSON.parse(m.data);
          if (ev.event !== "operation") return;
          qc.invalidateQueries({ queryKey: ["operations"] });
          qc.invalidateQueries({ queryKey: ["operation", ev.id] });
          if (["completed", "failed", "cancelled"].includes(ev.status)) {
            for (const k of ["benches", "bench", "sites", "apps", "repos", "devserver", "site-backups", "installed-apps", "setup-check"]) qc.invalidateQueries({ queryKey: [k] });
          } else qc.invalidateQueries({ queryKey: ["devserver"] });
        };
        ws.onclose = () => { if (!stop) timer = window.setTimeout(connect, 2000); };
      } catch { if (!stop) timer = window.setTimeout(connect, 2000); }
    };
    connect();
    return () => { stop = true; window.clearTimeout(timer); ws?.close(); };
  }, [qc]);
}

function useBackendMonitor() {
  const [down, setDown] = React.useState(false);
  React.useEffect(() => {
    const t = window.setInterval(async () => setDown(!(await checkHealth())), 5000);
    return () => window.clearInterval(t);
  }, []);
  return down;
}

export function Shell() {
  const [collapsed, setCollapsed] = React.useState(() => { try { return localStorage.getItem("bcc-sidebar") === "1"; } catch { return false; } });
  const { open, show, params, close } = useDialogs();
  const nav = useNavigate();
  const loc = useLocation();
  const { data: benches, isLoading } = useBenches();
  const { data: settings } = useSettings();
  const down = useBackendMonitor();
  useEventSocket();
  const startupApplied = React.useRef(false);

  React.useEffect(() => { try { localStorage.setItem("bcc-sidebar", collapsed ? "1" : "0"); } catch { /* ignore */ } }, [collapsed]);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); show("palette"); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [show]);
  React.useEffect(() => {
    const dark = settings?.settings.theme ?? "dark";
    const apply = () => document.documentElement.classList.toggle("dark", dark === "dark" || (dark === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches));
    apply();
  }, [settings?.settings.theme]);
  React.useEffect(() => { // startup behaviour: overview vs restore last page
    if (!settings || startupApplied.current) return;
    startupApplied.current = true;
    try {
      if (settings.settings.startup_behavior === "restore") { const last = localStorage.getItem("bcc-last-route"); if (last && loc.pathname === "/") nav(last, { replace: true }); }
    } catch { /* ignore */ }
  }, [settings, nav, loc.pathname]);
  React.useEffect(() => { try { if (loc.pathname !== "/") localStorage.setItem("bcc-last-route", loc.pathname); } catch { /* ignore */ } }, [loc.pathname]);

  const needsOnboarding = settings && !settings.settings.onboarded && benches && benches.length === 0;
  if (isLoading || !settings) return <div className="flex h-full items-center justify-center"><Spinner className="h-5 w-5" /></div>;
  const dialogs = (
    <>
      <CommandPalette />
      <AddBenchDialog open={open === "addBench"} onOpenChange={(o) => !o && close()} />
      <CreateBenchDialog open={open === "createBench"} onOpenChange={(o) => !o && close()} />
      <CreateSiteWizard open={open === "createSite"} onOpenChange={(o) => !o && close()} initialBenchId={params.benchId as number | undefined} />
      <GetAppDialog open={open === "getApp"} onOpenChange={(o) => !o && close()} initialBenchId={params.benchId as number | undefined} />
      <InstallAppDialog open={open === "installApp"} onOpenChange={(o) => !o && close()} initialBenchId={params.benchId as number | undefined} initialApp={params.app as string | undefined} initialSite={params.site as string | undefined} />
    </>
  );
  if (needsOnboarding) return <>{<Onboarding />}{dialogs}</>;
  return (
    <div className="flex h-full">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <main className="min-w-0 flex-1 overflow-y-auto">
        {down && <div className="sticky top-0 z-40 p-3"><Callout tone="err" title="Backend connection lost">The local backend is not responding. Running operations may have been interrupted. Restart the application to recover.</Callout></div>}
        <div className="mx-auto max-w-[1280px] px-7 py-6"><Outlet /></div>
      </main>
      {dialogs}
    </div>
  );
}
export { toast };
