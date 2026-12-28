import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input } from "./form";

export const DialogRoot = DialogPrimitive.Root;

export function Dialog({ open, onOpenChange, title, description, children, footer, wide, side }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: React.ReactNode;
  children?: React.ReactNode; footer?: React.ReactNode; wide?: boolean; side?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <DialogPrimitive.Content
          aria-describedby={description ? undefined : undefined}
          className={cn(
            "fixed z-50 flex max-h-[88vh] flex-col border border-line bg-surface shadow-2xl",
            side ? "right-0 top-0 h-full max-h-none w-[min(560px,100vw)] rounded-none border-y-0 border-r-0"
              : cn("left-1/2 top-1/2 w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-lg", wide ? "max-w-3xl" : "max-w-lg"),
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-sm font-semibold">{title}</DialogPrimitive.Title>
              {description && <DialogPrimitive.Description className="mt-0.5 text-xs text-muted">{description}</DialogPrimitive.Description>}
            </div>
            <DialogPrimitive.Close className="rounded p-1 text-muted hover:bg-surface2 hover:text-fg" aria-label="Close"><X className="h-4 w-4" /></DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Destructive confirmation; optionally requires typing an exact phrase. */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, requirePhrase, onConfirm, loading, children, tone = "danger" }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description: React.ReactNode; confirmLabel: string;
  requirePhrase?: string; onConfirm: (typed: string) => void; loading?: boolean; children?: React.ReactNode; tone?: "danger" | "primary";
}) {
  const [typed, setTyped] = React.useState("");
  React.useEffect(() => { if (!open) setTyped(""); }, [open]);
  const ok = !requirePhrase || typed === requirePhrase;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title}
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant={tone === "danger" ? "danger" : "primary"} disabled={!ok} loading={loading} onClick={() => onConfirm(typed)}>{confirmLabel}</Button>
      </>}>
      <div className="space-y-3 text-[13px]">
        <div className="text-muted">{description}</div>
        {children}
        {requirePhrase && (
          <div className="space-y-1.5">
            <label className="text-xs text-muted" htmlFor="confirm-phrase">Type <span className="mono text-fg">{requirePhrase}</span> to confirm</label>
            <Input id="confirm-phrase" mono value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
        )}
      </div>
    </Dialog>
  );
}
