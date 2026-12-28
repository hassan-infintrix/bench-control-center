import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import * as LabelPrimitive from "@radix-ui/react-label";
import * as SelectPrimitive from "@radix-ui/react-select";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { Check, ChevronDown } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

const field = "w-full rounded-md border border-line bg-bg px-2.5 text-[13px] text-fg placeholder:text-muted/70 focus-visible:border-accent/60 disabled:opacity-50";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { mono?: boolean }>(
  ({ className, mono, ...p }, ref) => <input ref={ref} className={cn(field, "h-8", mono && "mono", className)} {...p} />,
);
Input.displayName = "Input";
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...p }, ref) => <textarea ref={ref} className={cn(field, "py-1.5 mono", className)} {...p} />,
);
Textarea.displayName = "Textarea";

export const Label = (p: React.ComponentProps<typeof LabelPrimitive.Root>) => (
  <LabelPrimitive.Root {...p} className={cn("text-xs font-medium text-muted", p.className)} />
);

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: React.ReactNode; error?: string | null; children: React.ReactNode; htmlFor?: string }) {
  const gen = React.useId();
  // Associate the label with its control: explicit htmlFor, else the child's own id, else a generated id.
  const only = React.isValidElement(children) ? (children as React.ReactElement<{ id?: string }>) : null;
  const id = htmlFor ?? only?.props.id ?? gen;
  const control = only && !only.props.id && !htmlFor ? React.cloneElement(only, { id }) : children;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {control}
      {error ? <p role="alert" className="text-xs text-err">{error}</p> : hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export const Checkbox = React.forwardRef<HTMLButtonElement, React.ComponentProps<typeof CheckboxPrimitive.Root>>(({ className, ...p }, ref) => (
  <CheckboxPrimitive.Root ref={ref} className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-line bg-bg data-[state=checked]:border-accent data-[state=checked]:bg-accent", className)} {...p}>
    <CheckboxPrimitive.Indicator><Check className="h-3 w-3 text-accent-fg" strokeWidth={3} /></CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = "Checkbox";

export function CheckRow({ id, checked, onChange, label, hint, disabled }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: React.ReactNode; hint?: React.ReactNode; disabled?: boolean }) {
  return (
    <div className="flex items-start gap-2.5">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
      <label htmlFor={id} className="cursor-pointer text-[13px] leading-tight">{label}{hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}</label>
    </div>
  );
}

export const Switch = React.forwardRef<HTMLButtonElement, React.ComponentProps<typeof SwitchPrimitive.Root>>(({ className, ...p }, ref) => (
  <SwitchPrimitive.Root ref={ref} className={cn("h-5 w-9 rounded-full border border-line bg-surface2 transition-colors data-[state=checked]:bg-accent", className)} {...p}>
    <SwitchPrimitive.Thumb className="block h-3.5 w-3.5 translate-x-[3px] rounded-full bg-fg transition-transform data-[state=checked]:translate-x-[19px] data-[state=checked]:bg-accent-fg" />
  </SwitchPrimitive.Root>
));
Switch.displayName = "Switch";

export interface Opt { value: string; label: string }
export function Select({ value, onValueChange, options, placeholder, id, disabled }: { value: string; onValueChange: (v: string) => void; options: Opt[]; placeholder?: string; id?: string; disabled?: boolean }) {
  return (
    <SelectPrimitive.Root value={value || undefined} onValueChange={onValueChange} disabled={disabled}>
      <SelectPrimitive.Trigger id={id} className={cn(field, "flex h-8 items-center justify-between gap-2 text-left")}>
        <SelectPrimitive.Value placeholder={placeholder ?? "Select…"} />
        <ChevronDown className="h-3.5 w-3.5 text-muted" />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={4} className="z-[70] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-line bg-surface shadow-lg">
          <SelectPrimitive.Viewport className="p-1">
            {options.map((o) => (
              <SelectPrimitive.Item key={o.value} value={o.value} className="flex cursor-pointer items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-[13px] outline-none data-[highlighted]:bg-surface2">
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator><Check className="h-3 w-3 text-accent" /></SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
