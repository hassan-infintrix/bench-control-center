import { ArrowDownToLine, Copy } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { openSocket, get } from "@/lib/api";
import type { LogLine, Operation } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

/** Live log stream over WebSocket (with backlog replay). Calls onStatus on each status update. */
export function LogViewer({ opId, onStatus, className, height = "h-[420px]" }: { opId: string; onStatus?: (op: Operation) => void; className?: string; height?: string }) {
  const [lines, setLines] = React.useState<LogLine[]>([]);
  const [follow, setFollow] = React.useState(true);
  const [state, setState] = React.useState<"connecting" | "live" | "closed">("connecting");
  const box = React.useRef<HTMLDivElement>(null);
  const last = React.useRef(0);
  const cb = React.useRef(onStatus);
  cb.current = onStatus;

  React.useEffect(() => {
    let ws: WebSocket | null = null; let stop = false; let retry: number | undefined; let finished = false;
    setLines([]); last.current = 0; setState("connecting");
    const connect = async () => {
      try {
        ws = await openSocket(`/ws/operations/${opId}?after=${last.current}`);
        ws.onopen = () => setState("live");
        ws.onmessage = (m) => {
          const msg = JSON.parse(m.data);
          if (msg.type === "log") {
            if (msg.seq <= last.current) return;
            last.current = msg.seq;
            setLines((l) => (l.length > 20000 ? [...l.slice(-15000), msg] : [...l, msg]));
          } else if (msg.type === "status") {
            cb.current?.(msg.operation);
            if (["completed", "failed", "cancelled"].includes(msg.operation.status)) finished = true;
          }
        };
        ws.onclose = () => { setState("closed"); if (!stop && !finished) retry = window.setTimeout(connect, 1500); };
      } catch {
        // WebSocket unavailable: fall back to a one-shot fetch
        const rows = await get<LogLine[]>(`/operations/${opId}/logs?after=${last.current}`).catch(() => []);
        if (rows.length) { last.current = rows[rows.length - 1].seq; setLines((l) => [...l, ...rows]); }
        setState("closed");
      }
    };
    connect();
    return () => { stop = true; window.clearTimeout(retry); ws?.close(); };
  }, [opId]);

  React.useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines, follow]);

  return (
    <div className={cn("overflow-hidden rounded-md border border-line bg-bg", className)}>
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className={cn("h-1.5 w-1.5 rounded-full", state === "live" ? "pulse-dot bg-accent" : "bg-muted")} />{state === "live" ? "Streaming" : state === "connecting" ? "Connecting…" : "Stream closed"} · {lines.length} lines</span>
        <span className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => { navigator.clipboard?.writeText(lines.map((l) => l.line).join("\n")).then(() => toast.success("Log copied"), () => toast.error("Clipboard unavailable")); }}><Copy className="h-3 w-3" />Copy</Button>
          <Button size="sm" variant="ghost" aria-pressed={follow} onClick={() => setFollow(!follow)}><ArrowDownToLine className="h-3 w-3" />{follow ? "Following" : "Follow"}</Button>
        </span>
      </div>
      <div ref={box} role="log" aria-live="off" aria-label="Operation output" className={cn("mono overflow-auto whitespace-pre-wrap break-all p-3 leading-[1.55]", height)}
        onScroll={(e) => { const t = e.currentTarget; const atEnd = t.scrollHeight - t.scrollTop - t.clientHeight < 24; if (!atEnd && follow) setFollow(false); }}>
        {lines.length === 0 && <span className="text-muted">Waiting for output…</span>}
        {lines.map((l) => (
          <div key={l.seq} className={cn(l.stream === "stderr" && "text-warn", l.stream === "system" && "text-accent/90")}>{l.line}</div>
        ))}
      </div>
    </div>
  );
}
