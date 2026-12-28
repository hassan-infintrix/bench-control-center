import { Command } from "cmdk";
import { Activity, GitBranch, Globe, Info, LayoutDashboard, Package, Plus, Server, Settings } from "lucide-react";
import { useNavigate } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { useAllSites, useBenches } from "@/lib/queries";
import { useDialogs } from "@/features/dialogs-context";

export function CommandPalette() {
  const { open, close, show } = useDialogs();
  const nav = useNavigate();
  const { data: benches } = useBenches();
  const { data: sites } = useAllSites();
  const go = (to: string) => { close(); nav(to); };
  const item = "flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-[13px] text-fg data-[selected=true]:bg-surface2";
  return (
    <Dialog.Root open={open === "palette"} onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-[18vh] z-50 w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-surface shadow-2xl">
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Dialog.Description className="sr-only">Search pages, benches, sites and actions</Dialog.Description>
          <Command label="Command palette">
            <Command.Input autoFocus placeholder="Search pages, benches, sites, actions…" className="h-11 w-full border-b border-line bg-transparent px-4 text-[13px] outline-none placeholder:text-muted" />
            <Command.List className="max-h-80 overflow-y-auto p-1.5">
              <Command.Empty className="px-3 py-6 text-center text-xs text-muted">No results.</Command.Empty>
              <Command.Group heading="Actions" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:text-muted">
                <Command.Item className={item} onSelect={() => show("addBench")}><Plus className="h-3.5 w-3.5" />Add existing bench</Command.Item>
                <Command.Item className={item} onSelect={() => show("createBench")}><Plus className="h-3.5 w-3.5" />Create bench</Command.Item>
                <Command.Item className={item} onSelect={() => show("createSite")}><Plus className="h-3.5 w-3.5" />Create site</Command.Item>
                <Command.Item className={item} onSelect={() => show("getApp")}><Plus className="h-3.5 w-3.5" />Get app</Command.Item>
              </Command.Group>
              <Command.Group heading="Go to" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:text-muted">
                {([["/", "Overview", LayoutDashboard], ["/benches", "Benches", Server], ["/sites", "Sites", Globe], ["/apps", "Apps", Package], ["/repositories", "Repositories", GitBranch], ["/operations", "Operations", Activity], ["/settings", "Settings", Settings], ["/about", "About", Info]] as const).map(([to, l, I]) => (
                  <Command.Item key={to} className={item} onSelect={() => go(to)}><I className="h-3.5 w-3.5" />{l}</Command.Item>
                ))}
              </Command.Group>
              {!!benches?.length && (
                <Command.Group heading="Benches" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:text-muted">
                  {benches.map((b) => <Command.Item key={b.id} value={`bench ${b.name} ${b.path}`} className={item} onSelect={() => go(`/benches/${b.id}`)}><Server className="h-3.5 w-3.5" />{b.name}<span className="mono ml-auto text-[11px] text-muted">{b.frappe_version}</span></Command.Item>)}
                </Command.Group>
              )}
              {!!sites?.length && (
                <Command.Group heading="Sites" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:text-muted">
                  {sites.map((s) => <Command.Item key={s.bench_id + s.name} value={`site ${s.name} ${s.bench_name}`} className={item} onSelect={() => go(`/sites?site=${encodeURIComponent(s.name)}&bench=${s.bench_id}`)}><Globe className="h-3.5 w-3.5" />{s.name}<span className="ml-auto text-[11px] text-muted">{s.bench_name}</span></Command.Item>)}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
