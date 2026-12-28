import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import * as React from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner, TooltipProvider } from "@/components/ui/misc";
import { Shell } from "@/components/layout/Shell";
import { DialogsProvider } from "@/features/dialogs-context";
import { get, resolveConnection } from "@/lib/api";
import About from "@/pages/About";
import Apps from "@/pages/Apps";
import BenchDetail from "@/pages/BenchDetail";
import Benches from "@/pages/Benches";
import { OperationDetail, OperationsList } from "@/pages/Operations";
import Overview from "@/pages/Overview";
import Repositories from "@/pages/Repositories";
import SettingsPage from "@/pages/Settings";
import Sites from "@/pages/Sites";

export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 5_000 } } });

/** Wait for the sidecar to be ready; explain clearly when it is not. */
function BackendGate({ children }: { children: React.ReactNode }) {
  const q = useQuery({
    queryKey: ["backend-gate"], retry: 20, retryDelay: 500, refetchOnWindowFocus: false, staleTime: Infinity,
    queryFn: async () => { await resolveConnection(); return get("/environment"); },
  });
  if (q.isPending) return <div className="flex h-full flex-col items-center justify-center gap-3 text-muted"><Spinner className="h-5 w-5" /><span className="text-xs">Starting local backend…</span></div>;
  if (q.isError) return (
    <div role="alert" className="mx-auto flex h-full max-w-lg flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-base font-semibold">The local backend did not start</h1>
      <p className="text-xs text-muted">{q.error instanceof Error ? q.error.message : String(q.error)}</p>
      <p className="text-xs text-muted">Bench Control Center needs its Python backend to discover benches and run commands. Quit and reopen the app; if the problem persists, see the Troubleshooting guide (docs/TROUBLESHOOTING.md).</p>
      <Button variant="primary" onClick={() => q.refetch()}>Try again</Button>
    </div>
  );
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <BackendGate>
          <HashRouter>
            <DialogsProvider>
              <Routes>
                <Route element={<Shell />}>
                  <Route index element={<Overview />} />
                  <Route path="benches" element={<Benches />} />
                  <Route path="benches/:id" element={<BenchDetail />} />
                  <Route path="sites" element={<Sites />} />
                  <Route path="apps" element={<Apps />} />
                  <Route path="repositories" element={<Repositories />} />
                  <Route path="operations" element={<OperationsList />} />
                  <Route path="operations/:id" element={<OperationDetail />} />
                  <Route path="settings" element={<SettingsPage />} />
                  <Route path="about" element={<About />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </DialogsProvider>
          </HashRouter>
        </BackendGate>
        <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: "var(--surface)", border: "1px solid var(--line)", color: "var(--fg)" } }} />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
