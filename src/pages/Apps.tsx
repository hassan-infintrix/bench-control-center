import { Download, Package, Search } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { ErrorState, LoadingRows, PageHeader } from "@/components/ui/misc";
import { useAllApps, useBenches } from "@/lib/queries";
import { useDialogs } from "@/features/dialogs-context";
import { AppsTable } from "./BenchDetail";

export default function Apps() {
  const { data, isLoading, error, refetch } = useAllApps();
  const { data: benches } = useBenches();
  const { show } = useDialogs();
  const [q, setQ] = React.useState(""); const [bench, setBench] = React.useState("all");
  const rows = (data ?? []).filter((a) => (bench === "all" || String(a.bench_id) === bench) && a.name.includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader title="Apps" subtitle="Apps downloaded into each bench's apps/ folder. Installing an app on a site is a separate step."
        actions={<><Button disabled={!benches?.length} onClick={() => show("installApp")}><Package className="h-3.5 w-3.5" />Install on site</Button><Button variant="primary" disabled={!benches?.length} onClick={() => show("getApp")}><Download className="h-3.5 w-3.5" />Get app</Button></>} />
      <div className="mb-3 flex gap-2">
        <div className="relative max-w-xs flex-1"><Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted" /><Input aria-label="Search apps" className="pl-8" placeholder="Search apps…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="w-52"><Select value={bench} onValueChange={setBench} options={[{ value: "all", label: "All benches" }, ...(benches ?? []).map((b) => ({ value: String(b.id), label: b.name }))]} /></div>
      </div>
      {isLoading ? <LoadingRows /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : <AppsTable apps={rows} showBench />}
    </div>
  );
}
