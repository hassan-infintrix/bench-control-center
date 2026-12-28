import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import * as api from "@/lib/api";
import { Shell } from "@/components/layout/Shell";
import Benches from "@/pages/Benches";
import Overview from "@/pages/Overview";
import Sites from "@/pages/Sites";
import { CreateSiteWizard } from "@/features/CreateSiteWizard";
import { bench, renderWithProviders } from "./utils";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof api>()), get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(), openSocket: vi.fn().mockRejectedValue(new Error("no ws")), resolveConnection: vi.fn(), checkHealth: vi.fn().mockResolvedValue(true) }));
const get = api.get as unknown as ReturnType<typeof vi.fn>;
const post = api.post as unknown as ReturnType<typeof vi.fn>;

function mockApi(routes: Record<string, unknown>) {
  get.mockImplementation(async (p: string) => { const k = Object.keys(routes).filter((r) => p.startsWith(r)).sort((a, b) => b.length - a.length)[0]; if (k === undefined) throw new Error("unmocked " + p); const v = routes[k]; if (v instanceof Error) throw v; return v; });
}
const settings = { settings: { theme: "dark", onboarded: true, startup_behavior: "overview", preferred_dev_directory: "", discovery_directories: [], default_python: "", log_retention_days: 30, notifications: true, check_updates: false }, keyring_available: false };

beforeEach(() => { get.mockReset(); post.mockReset(); try { localStorage.clear(); } catch { /* */ } });

describe("Shell navigation", () => {
  it("shows all primary navigation entries and navigates", async () => {
    mockApi({ "/settings": settings, "/benches": [bench()], "/sites": [], "/operations": [], "/apps": [] });
    renderWithProviders(<Routes><Route element={<Shell />}><Route index element={<Overview />} /><Route path="benches" element={<Benches />} /></Route></Routes>);
    const nav = await screen.findByRole("navigation", { name: "Main" });
    for (const l of ["Overview", "Benches", "Sites", "Apps", "Repositories", "Operations"]) expect(within(nav).getByRole("link", { name: l })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "About" })).toBeInTheDocument();
    await userEvent.click(within(nav).getByRole("link", { name: "Benches" }));
    expect(await screen.findByRole("heading", { name: "Benches" })).toBeInTheDocument();
    expect(await screen.findByText("~/alpine-bench")).toBeInTheDocument();
  });

  it("shows onboarding when nothing is registered and onboarding is not done", async () => {
    mockApi({ "/settings": { ...settings, settings: { ...settings.settings, onboarded: false } }, "/benches": [], "/operations": [] });
    renderWithProviders(<Routes><Route element={<Shell />}><Route index element={<Overview />} /></Route></Routes>);
    expect(await screen.findByText("Welcome to Bench Control Center")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan" })).toBeDisabled();
  });

  it("collapses the sidebar", async () => {
    mockApi({ "/settings": settings, "/benches": [bench()], "/sites": [], "/operations": [], "/apps": [] });
    renderWithProviders(<Routes><Route element={<Shell />}><Route index element={<Overview />} /></Route></Routes>);
    await userEvent.click(await screen.findByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
  });
});

describe("Overview", () => {
  it("shows real counts derived from API data, not fabricated numbers", async () => {
    mockApi({ "/benches": [bench(), bench({ id: 2, name: "b2", app_count: 5 })], "/sites": [{ name: "a" }, { name: "b" }, { name: "c" }], "/operations": [{ id: "1", title: "Migrate · x", status: "failed", type: "site_migrate", exit_code: 3, hint: "DB creds", error: "e", queued_at: "2026-01-01T00:00:00Z", ended_at: "2026-01-01T00:00:00Z" }] });
    renderWithProviders(<Overview />);
    const tile = (label: string) => screen.getAllByText(label)[0].closest("a")!;
    await waitFor(() => expect(within(tile("Benches")).getByText("2")).toBeInTheDocument());
    await waitFor(() => expect(within(tile("Sites")).getByText("3")).toBeInTheDocument());
    expect(within(tile("Downloaded apps")).getByText("7")).toBeInTheDocument();
    expect(within(tile("Failed operations")).getByText("1")).toBeInTheDocument();
    expect(screen.getByText("DB creds")).toBeInTheDocument();
  });
  it("shows an error state with retry when the backend fails", async () => {
    mockApi({ "/benches": new Error("Cannot reach the local backend"), "/operations": [], "/sites": [] });
    renderWithProviders(<Overview />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot reach the local backend");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});

describe("Benches page", () => {
  it("shows the empty state, and filters/sorts the list", async () => {
    mockApi({ "/benches": [] });
    const { unmount } = renderWithProviders(<Benches />);
    expect(await screen.findByText("No benches registered")).toBeInTheDocument();
    unmount();
    mockApi({ "/benches": [bench({ name: "zeta", id: 1 }), bench({ name: "alpha", id: 2, health: "warning" })] });
    renderWithProviders(<Benches />);
    const rows = async () => (await screen.findAllByRole("row")).slice(1).map((r) => r.textContent);
    expect((await rows())[0]).toContain("alpha");
    await userEvent.type(screen.getByLabelText("Search benches"), "zet");
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect((await rows())[0]).toContain("zeta");
  });
});

describe("Sites page", () => {
  it("lists sites and shows the empty state", async () => {
    mockApi({ "/benches": [bench()], "/sites": [] });
    const { unmount } = renderWithProviders(<Sites />);
    expect(await screen.findByText("No sites found")).toBeInTheDocument();
    unmount();
    mockApi({ "/benches": [bench()], "/sites": [{ name: "a.localhost", bench_id: 1, bench_name: "alpine-bench", installed_apps: ["frappe", "erpnext"], config_status: "ok", is_default: true, database: { type: "mariadb", state: "reachable", detail: "" }, latest_backup: null }] });
    renderWithProviders(<Sites />);
    expect(await screen.findByText("a.localhost")).toBeInTheDocument();
    expect(screen.getByText("erpnext")).toBeInTheDocument();
    expect(screen.getByText("default")).toBeInTheDocument();
  });
});

describe("CreateSiteWizard", () => {
  const routes = { "/benches": [bench()], "/benches/1/site-capabilities": { ok: true, error: null, flags: [], db_types: ["mariadb", "postgres", "sqlite"], keyring_available: false, stored_db_root_password: false }, "/benches/1/apps": [{ name: "frappe", version: "16", compatibility: [] }, { name: "erpnext", version: "16", compatibility: [] }], "/benches/1/sites": [{ name: "taken.localhost" }], "/settings": settings, "/operations": [] };
  it("validates each step and only creates after review", async () => {
    mockApi(routes);
    post.mockResolvedValue({ id: "op1", title: "Create site new.localhost", status: "queued" });
    renderWithProviders(<CreateSiteWizard open onOpenChange={() => {}} />);
    const cont = () => screen.getByRole("button", { name: "Continue" });
    await waitFor(() => expect(cont()).toBeEnabled());
    await userEvent.click(cont()); // bench -> name
    const name = await screen.findByLabelText("Site name");
    expect(cont()).toBeDisabled();
    await userEvent.type(name, "bad name");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(cont()).toBeDisabled();
    await userEvent.clear(name); await userEvent.type(name, "taken.localhost");
    expect(await screen.findByText(/already exists/)).toBeInTheDocument();
    await userEvent.clear(name); await userEvent.type(name, "new.localhost");
    await waitFor(() => expect(cont()).toBeEnabled());
    await userEvent.click(cont()); // -> database
    expect(await screen.findByText("Database type")).toBeInTheDocument();
    expect(cont()).toBeDisabled(); // root password required for mariadb
    await userEvent.type(screen.getByLabelText("DB root password"), "rootpw");
    await userEvent.click(cont()); // -> admin
    await userEvent.type(await screen.findByLabelText("Administrator password"), "pw1");
    await userEvent.type(screen.getByLabelText("Confirm password"), "pw2");
    expect(await screen.findByText("Passwords do not match")).toBeInTheDocument();
    expect(cont()).toBeDisabled();
    await userEvent.clear(screen.getByLabelText("Confirm password")); await userEvent.type(screen.getByLabelText("Confirm password"), "pw1");
    await userEvent.click(cont()); // -> apps
    await userEvent.click(await screen.findByLabelText(/erpnext/));
    await userEvent.click(cont()); // -> review
    expect(await screen.findAllByText("•••••• (entered)")).toHaveLength(2);
    expect(screen.queryByText("rootpw")).toBeNull();
    expect(post).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Create site" }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [path, body] = post.mock.calls[0];
    expect(path).toBe("/benches/1/sites");
    expect(body).toMatchObject({ site_name: "new.localhost", db_type: "mariadb", install_apps: ["erpnext"], admin_password: "pw1", db_root_password: "rootpw" });
  });
});
