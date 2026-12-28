# Architecture
Tauri shell (Rust) → spawns the Python backend (PyInstaller sidecar, or `backend/.venv` in dev) with a per-launch token in
`BCC_TOKEN`; the backend binds 127.0.0.1:0 and prints `BCC_READY {"port":N}`; the shell exposes `backend_info` over IPC.
The React frontend talks HTTP/WebSocket to that port with `Authorization: Bearer <token>`.
On exit the shell closes the backend's stdin; the backend then stops every child it owns (graceful), with a 15 s kill fallback.

Backend layers: `api/routes` (thin) → `services` (rules, argv building) → `discovery` (read-only inspection) and
`execution_service` (the only place processes are spawned for operations) → `database` (SQLite: benches, operations, logs, settings).
Frontend: pages + `features` (workflows/dialogs) + `components/ui` (shadcn-style primitives) + TanStack Query hooks; a WebSocket
`/ws/events` invalidates queries when operations change.
