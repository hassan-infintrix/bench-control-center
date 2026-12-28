import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import * as React from "react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/misc";
import { DialogsProvider } from "@/features/dialogs-context";

export function renderWithProviders(ui: React.ReactElement, route = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}><TooltipProvider><MemoryRouter initialEntries={[route]}><DialogsProvider>{ui}</DialogsProvider></MemoryRouter></TooltipProvider></QueryClientProvider>,
  );
}

export const bench = (over: Record<string, unknown> = {}) => ({
  id: 1, name: "alpine-bench", path: "/home/u/alpine-bench", exists: true, valid: true, missing: [], registered_at: "2026-01-01T00:00:00Z",
  health: "ok", checks: [{ id: "bench", label: "Bench detected", level: "ok", detail: "/home/u/alpine-bench" }], frappe_version: "16.1.0",
  python_version: "3.14.0", support: { level: "ok", message: "" }, apps: [], app_count: 2, sites: [], site_count: 1, webserver_port: 8000, ...over,
});
