import { FolderOpen } from "lucide-react";
import { Button } from "./button";
import { Input } from "./form";
import { isTauri, pickDirectory } from "@/lib/api";

export function DirectoryField({ value, onChange, id, placeholder, title = "Select folder" }: { value: string; onChange: (v: string) => void; id?: string; placeholder?: string; title?: string }) {
  return (
    <div className="flex gap-2">
      <Input id={id} mono value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? "/home/you/projects"} spellCheck={false} autoComplete="off" />
      {isTauri() && <Button type="button" onClick={async () => { const p = await pickDirectory(title); if (p) onChange(p); }}><FolderOpen className="h-3.5 w-3.5" />Browse</Button>}
    </div>
  );
}
