import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import * as api from "@/lib/api";
import { SystemCheck } from "@/features/SystemCheck";
import { renderWithProviders } from "./utils";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof api>()), get: vi.fn(), post: vi.fn(), openSocket: vi.fn().mockRejectedValue(new Error("no ws")) }));
const get = api.get as unknown as ReturnType<typeof vi.fn>;
const post = api.post as unknown as ReturnType<typeof vi.fn>;

const check = {
  ready: false, package_manager: "apt", home: "/home/u", os: "linux", terminal_available: true,
  items: [
    { id: "git", label: "Git", status: "missing", required: true, detail: "Needed", version: null, fix: { kind: "manual", commands: ["sudo apt install -y git"] } },
    { id: "bench", label: "Bench CLI (frappe-bench)", status: "missing", required: true, detail: "Needed", version: null, fix: { kind: "auto", label: "Install frappe-bench", commands: [] } },
    { id: "node", label: "Node.js (18+)", status: "ok", required: true, detail: "/usr/bin/node", version: "v24.1.0", fix: null },
  ],
};

describe("SystemCheck", () => {
  beforeEach(() => { get.mockReset(); post.mockReset(); get.mockResolvedValue(check); });
  it("explains what is missing: auto-install button vs. manual admin command", async () => {
    renderWithProviders(<SystemCheck />);
    expect(await screen.findByText("2 required items need attention.")).toBeInTheDocument();
    expect(screen.getByText("sudo apt install -y git")).toBeInTheDocument();
    expect(screen.getByText(/needs administrator rights/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Install/ })).toHaveLength(1); // only the no-root item is auto-installable
  });
  it("starts the whitelisted installer and shows its progress", async () => {
    post.mockResolvedValue({ id: "op9", title: "Install Bench CLI", status: "running" });
    renderWithProviders(<SystemCheck />);
    await userEvent.click(await screen.findByRole("button", { name: /Install/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/setup/install/bench"));
    expect(await screen.findByText("Install Bench CLI")).toBeInTheDocument();
  });
  it("shows a success line when all required tools exist", async () => {
    get.mockResolvedValue({ ...check, ready: true, items: [check.items[2]] });
    renderWithProviders(<SystemCheck />);
    expect(await screen.findByText("Everything required is installed.")).toBeInTheDocument();
  });
});
