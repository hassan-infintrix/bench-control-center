import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import * as api from "@/lib/api";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState } from "@/components/ui/misc";
import { LogViewer } from "@/components/LogViewer";
import { renderWithProviders } from "./utils";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof api>()), get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(), openSocket: vi.fn(), resolveConnection: vi.fn(), checkHealth: vi.fn().mockResolvedValue(true) }));

describe("ConfirmDialog", () => {
  it("keeps the destructive button disabled until the exact phrase is typed", async () => {
    const onConfirm = vi.fn();
    renderWithProviders(<ConfirmDialog open onOpenChange={() => {}} title="Delete site x" description="gone" confirmLabel="Delete" requirePhrase="x.localhost" onConfirm={onConfirm} />);
    const btn = screen.getByRole("button", { name: "Delete" });
    expect(btn).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Type/), "x.localhos");
    expect(btn).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Type/), "t");
    expect(btn).toBeEnabled();
    await userEvent.click(btn);
    expect(onConfirm).toHaveBeenCalledWith("x.localhost");
  });
});

describe("states", () => {
  it("renders empty and error states with retry", async () => {
    const retry = vi.fn();
    renderWithProviders(<><EmptyState title="No sites found">None yet</EmptyState><ErrorState error={new Error("boom")} onRetry={retry} /></>);
    expect(screen.getByText("No sites found")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("boom");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalled();
  });
});

describe("LogViewer", () => {
  it("streams lines from the websocket and reports final status", async () => {
    const sockets: any[] = [];
    (api.openSocket as any).mockImplementation(async () => { const s: any = { close: vi.fn() }; sockets.push(s); setTimeout(() => s.onopen?.(), 0); return s; });
    const onStatus = vi.fn();
    renderWithProviders(<LogViewer opId="abc" onStatus={onStatus} />);
    await waitFor(() => expect(sockets.length).toBe(1));
    await waitFor(() => expect(sockets[0].onmessage).toBeTruthy());
    sockets[0].onmessage({ data: JSON.stringify({ type: "log", seq: 1, ts: "t", stream: "stdout", line: "hello world" }) });
    sockets[0].onmessage({ data: JSON.stringify({ type: "log", seq: 2, ts: "t", stream: "stderr", line: "warn: something" }) });
    sockets[0].onmessage({ data: JSON.stringify({ type: "log", seq: 2, ts: "t", stream: "stderr", line: "warn: something" }) }); // duplicate ignored
    sockets[0].onmessage({ data: JSON.stringify({ type: "status", operation: { status: "completed" } }) });
    expect(await screen.findByText("hello world")).toBeInTheDocument();
    expect(screen.getAllByText("warn: something")).toHaveLength(1);
    expect(screen.getByText(/2 lines/)).toBeInTheDocument();
    expect(onStatus).toHaveBeenCalledWith({ status: "completed" });
  });
});
