import * as DropdownPrimitive from "@radix-ui/react-dropdown-menu";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { AlertTriangle, CheckCircle2, CircleAlert, Loader2, XCircle } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export const TooltipProvider = TooltipPrimitive.Provider;
export function Tip({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <TooltipPrimitive.Root delayDuration={250}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content sideOffset={6} className="z-[80] max-w-xs rounded-md border border-line bg-surface2 px-2 py-1 text-xs text-fg shadow-lg">{label}</TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

type Tone = "ok" | "warn" | "err" | "neutral" | "accent" | "info";
const tones: Record<Tone, string> = {
  ok: "bg-ok/12 text-ok", warn: "bg-warn/12 text-warn", err: "bg-err/12 text-err",
  neutral: "bg-surface2 text-muted", accent: "bg-accent/15 text-accent", info: "bg-surface2 text-fg",
};
export function Badge({ tone = "neutral", children, className, mono }: { tone?: Tone; children: React.ReactNode; className?: string; mono?: boolean }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] font-medium leading-none", mono && "mono !text-[11px]", tones[tone], className)}>{children}</span>;
}
export const levelTone = (l?: string): Tone => (l === "ok" ? "ok" : l === "warning" ? "warn" : l === "error" ? "err" : "neutral");
export function HealthBadge({ level }: { level?: string }) {
  const Icon = level === "ok" ? CheckCircle2 : level === "warning" ? AlertTriangle : CircleAlert;
  return <Badge tone={levelTone(level)}><Icon className="h-3 w-3" />{level === "ok" ? "Healthy" : level === "warning" ? "Warnings" : level === "error" ? "Errors" : "Unknown"}</Badge>;
}
const statusTone: Record<string, Tone> = { queued: "neutral", running: "accent", completed: "ok", failed: "err", cancelled: "warn" };
export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone[status] ?? "neutral"}>{status === "running" && <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-accent" />}{status}</Badge>;
}

export const Spinner = ({ className }: { className?: string }) => <Loader2 className={cn("h-4 w-4 animate-spin text-muted", className)} />;
export const Skeleton = ({ className }: { className?: string }) => <div className={cn("animate-pulse rounded-md bg-surface2", className)} />;
export function LoadingRows({ n = 4 }: { n?: number }) {
  return <div className="space-y-2 p-3" aria-busy="true" aria-label="Loading">{Array.from({ length: n }, (_, i) => <Skeleton key={i} className="h-9" />)}</div>;
}

export function EmptyState({ icon, title, children, action }: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      {icon && <div className="text-muted">{icon}</div>}
      <h3 className="text-sm font-medium">{title}</h3>
      {children && <p className="max-w-md text-xs text-muted">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
export function ErrorState({ error, onRetry, title = "Something went wrong" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <XCircle className="h-6 w-6 text-err" />
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="max-w-lg whitespace-pre-wrap text-xs text-muted">{msg}</p>
      {onRetry && <Button size="sm" onClick={onRetry}>Retry</Button>}
    </div>
  );
}
export function Callout({ tone = "warn", children, title }: { tone?: "warn" | "err" | "ok" | "info"; children: React.ReactNode; title?: string }) {
  const c = { warn: "border-warn/40 bg-warn/8 text-warn", err: "border-err/40 bg-err/8 text-err", ok: "border-ok/40 bg-ok/8 text-ok", info: "border-line bg-surface2 text-fg" }[tone];
  return (
    <div role={tone === "err" ? "alert" : "note"} className={cn("rounded-md border px-3 py-2 text-xs", c)}>
      {title && <div className="mb-0.5 font-semibold">{title}</div>}
      <div className={tone === "info" ? "text-muted" : "text-fg/90"}>{children}</div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h1 className="text-lg font-semibold tracking-tight">{title}</h1>{subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
export const Panel = ({ className, children }: { className?: string; children: React.ReactNode }) => <div className={cn("rounded-lg border border-line bg-surface", className)}>{children}</div>;
export const Mono = ({ children, className }: { children: React.ReactNode; className?: string }) => <span className={cn("mono break-all", className)}>{children}</span>;

export const Table = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={cn("overflow-x-auto", className)}><table className="w-full border-collapse text-left text-[13px]">{children}</table></div>;
export const Th = ({ children, className, onClick, sorted }: { children?: React.ReactNode; className?: string; onClick?: () => void; sorted?: "asc" | "desc" | null }) => (
  <th scope="col" aria-sort={sorted ? (sorted === "asc" ? "ascending" : "descending") : undefined} className={cn("border-b border-line px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-muted", onClick && "cursor-pointer select-none hover:text-fg", className)} onClick={onClick}>
    {children}{sorted && <span className="ml-1">{sorted === "asc" ? "↑" : "↓"}</span>}
  </th>
);
export const Td = ({ children, className, colSpan }: { children?: React.ReactNode; className?: string; colSpan?: number }) => <td colSpan={colSpan} className={cn("border-b border-line/60 px-3 py-2.5 align-middle", className)}>{children}</td>;

export const Tabs = TabsPrimitive.Root;
export const TabsList = ({ className, ...p }: React.ComponentProps<typeof TabsPrimitive.List>) => <TabsPrimitive.List className={cn("mb-4 flex gap-1 border-b border-line", className)} {...p} />;
export const TabsTrigger = ({ className, ...p }: React.ComponentProps<typeof TabsPrimitive.Trigger>) => (
  <TabsPrimitive.Trigger className={cn("-mb-px border-b-2 border-transparent px-3 py-2 text-[13px] text-muted hover:text-fg data-[state=active]:border-accent data-[state=active]:text-fg", className)} {...p} />
);
export const TabsContent = TabsPrimitive.Content;

export const Menu = DropdownPrimitive.Root;
export const MenuTrigger = DropdownPrimitive.Trigger;
export const MenuContent = ({ className, ...p }: React.ComponentProps<typeof DropdownPrimitive.Content>) => (
  <DropdownPrimitive.Portal><DropdownPrimitive.Content align="end" sideOffset={4} className={cn("z-[70] min-w-48 rounded-md border border-line bg-surface p-1 shadow-xl", className)} {...p} /></DropdownPrimitive.Portal>
);
export const MenuItem = ({ className, danger, icon, children, ...p }: React.ComponentProps<typeof DropdownPrimitive.Item> & { danger?: boolean; icon?: React.ReactNode }) => (
  <DropdownPrimitive.Item className={cn("flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-[13px] outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-surface2", danger && "text-err", className)} {...p}>
    {icon}{children}
  </DropdownPrimitive.Item>
);
export const MenuSep = () => <DropdownPrimitive.Separator className="my-1 h-px bg-line" />;
