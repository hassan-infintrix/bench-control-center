export type Level = "ok" | "warning" | "error";
export interface Check { id: string; label: string; level: Level; detail: string }
export interface GitInfo {
  is_git_repo: boolean; branch: string | null; commit: string | null; commit_short: string | null; remote_url: string | null;
  dirty: boolean | null; changed_files: number; ahead: number | null; behind: number | null; upstream: string | null;
  error: string | null; detached: boolean;
}
export interface Compat { level: "warning" | "error"; message: string }
export interface BenchApp {
  name: string; path: string; version: string | null; git: GitInfo; frappe_dependency: string | null;
  required_apps: string[]; compatibility: Compat[];
}
export interface Bench {
  id: number; name: string; path: string; exists: boolean; valid: boolean; missing: string[]; registered_at: string;
  health: Level; checks: Check[]; frappe_version?: string | null; frappe_branch?: string | null; python_version?: string | null;
  python_executable?: string | null; bench_executable?: string | null; support?: { level: Level; message: string };
  apps?: BenchApp[]; app_count?: number; sites?: { name: string }[]; site_count?: number; webserver_port?: number;
  default_site?: string | null; directories?: Record<string, string>;
}
export interface Backup { id: string; database: string; config: string | null; public_files: string | null; private_files: string | null; size: number; modified: number }
export interface Site {
  name: string; path: string; config_status: string; installed_apps: string[] | null; installed_apps_source: string | null;
  installed_apps_detail?: { name: string; version?: string | null; branch?: string | null }[];
  db_type: string; db_name: string | null; maintenance_mode: boolean; is_default: boolean; developer_mode: boolean;
  backup_count: number; latest_backup: Backup | null; url: { href: string; note: string | null };
  database?: { type: string; state: "reachable" | "unreachable" | "unknown"; detail: string };
  bench_id: number; bench_name: string; bench_path: string; frappe_version?: string | null; config?: Record<string, unknown>;
}
export type OpStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export interface Operation {
  id: string; type: string; title: string; status: OpStatus; bench_id: number | null; bench_path: string | null;
  bench_name: string | null; site: string | null; queued_at: string; started_at: string | null; ended_at: string | null;
  exit_code: number | null; description: string; error: string | null; hint: string | null; steps_total: number;
  steps_done: number; long_running: boolean; pid: number | null;
}
export interface LogLine { seq: number; ts: string; stream: "stdout" | "stderr" | "system"; line: string }
export interface Repo {
  name: string; path: string; bench_id: number; bench_name: string; remote_url: string | null; branch: string | null;
  detached: boolean; commit: string | null; commit_short: string | null; dirty: boolean | null; changed_files: number;
  ahead: number | null; behind: number | null; app_version: string | null; error: string | null;
}
export interface Tool { path: string | null; version: string | null }
export interface Environment {
  app_version: string; os: string; os_release: string; arch: string; frozen: boolean; backend_python: string;
  pythons: { path: string; version: string }[]; tools: Record<string, Tool>; database_servers: Record<string, boolean>;
  terminal_launcher: string | null; limitations: string[];
}
export interface Settings {
  theme: "dark" | "light" | "system"; preferred_dev_directory: string; default_python: string; discovery_directories: string[];
  log_retention_days: number; startup_behavior: "restore" | "overview"; notifications: boolean; check_updates: boolean; onboarded: boolean;
}
export interface DiscoveredBench {
  path: string; name: string; frappe_version: string | null; python_version: string | null; site_count: number | null;
  app_count: number | null; health: Level; registered: boolean;
}
export interface SourceCheck {
  ok: boolean; url: string; branches: string[]; tags: string[]; branch_exists: boolean | null; error: string | null; hint: string | null;
}
export interface RestorePreview { group: Backup; database_file: string; problems: string[]; warnings: string[]; dump_type: string }
export interface DevServer { running: boolean; operation_id: string | null; pid: number | null; port: number; started_at?: string }
export interface SetupFix { kind: "auto" | "manual"; label?: string; commands: string[]; note?: string | null }
export interface SetupItem { id: string; label: string; status: "ok" | "warning" | "missing" | "error"; required: boolean; detail: string; version: string | null; fix: SetupFix | null }
export interface SetupCheck { items: SetupItem[]; ready: boolean; package_manager: string | null; home: string; os: string; terminal_available: boolean }
