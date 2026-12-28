import { Activity, Globe, GitBranch, Info, LayoutDashboard, Package, PanelLeftClose, PanelLeftOpen, Server, Settings, Search } from "lucide-react";
import logo from "@/assets/logo-mark.png";
import { NavLink } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useOperations } from "@/lib/queries";
import { Tip } from "@/components/ui/misc";
import { useDialogs } from "@/features/dialogs-context";

const main = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/benches", label: "Benches", icon: Server },
  { to: "/sites", label: "Sites", icon: Globe },
  { to: "/apps", label: "Apps", icon: Package },
  { to: "/repositories", label: "Repositories", icon: GitBranch },
  { to: "/operations", label: "Operations", icon: Activity },
];
const secondary = [
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/about", label: "About", icon: Info },
];

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { data: running } = useOperations({ status: "running" });
  const { show } = useDialogs();
  const n = running?.length ?? 0;
  const item = (it: (typeof main)[number]) => {
    const link = (
      <NavLink key={it.to} to={it.to} end={it.end} aria-label={it.label}
        className={({ isActive }) => cn("group relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] text-muted hover:bg-surface2 hover:text-fg", isActive && "bg-surface2 text-fg")}>
        {({ isActive }) => (<>
          {isActive && <span className="absolute -left-2 top-1.5 h-5 w-0.5 rounded-full bg-accent" />}
          <it.icon className={cn("h-4 w-4 shrink-0", isActive && "text-accent")} />
          {!collapsed && <span className="flex-1">{it.label}</span>}
          {it.to === "/operations" && n > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-accent-fg" aria-label={`${n} running`}>{n}</span>}
        </>)}
      </NavLink>
    );
    return collapsed ? <Tip key={it.to} label={it.label}>{link}</Tip> : link;
  };
  return (
    <aside className={cn("flex h-full shrink-0 flex-col border-r border-line bg-sidebar transition-[width]", collapsed ? "w-[52px]" : "w-[216px]")}>
      <div className={cn("flex h-12 items-center gap-2 px-3.5", collapsed && "justify-center px-0")}>
        <img src={logo} alt="" className="h-6 w-auto" />
        {!collapsed && <span className="text-[13px] font-semibold tracking-tight">Bench Control</span>}
      </div>
      <div className="px-2">
        <button onClick={() => show("palette")} aria-label="Open command palette"
          className={cn("mb-2 flex h-8 w-full items-center gap-2 rounded-md border border-line bg-bg px-2.5 text-xs text-muted hover:text-fg", collapsed && "justify-center px-0")}>
          <Search className="h-3.5 w-3.5" />{!collapsed && <><span className="flex-1 text-left">Search…</span><kbd className="mono rounded border border-line px-1 text-[10px]">Ctrl K</kbd></>}
        </button>
      </div>
      <nav className="flex flex-1 flex-col gap-0.5 px-2" aria-label="Main">{main.map(item)}</nav>
      <nav className="flex flex-col gap-0.5 border-t border-line px-2 py-2" aria-label="Secondary">
        {secondary.map(item)}
        <button onClick={onToggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} className="mt-1 flex h-8 items-center gap-2.5 rounded-md px-2.5 text-xs text-muted hover:bg-surface2 hover:text-fg">
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <><PanelLeftClose className="h-4 w-4" /><span>Collapse</span></>}
        </button>
      </nav>
    </aside>
  );
}
