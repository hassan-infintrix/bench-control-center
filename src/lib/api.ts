export interface Conn { baseUrl: string; token: string }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

let conn: Conn | null = null;
export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Find the backend: Tauri injects port+token; in a plain browser (dev) they come from the URL or env. */
export async function resolveConnection(): Promise<Conn> {
  if (conn) return conn;
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const info = await invoke<{ port: number; token: string }>("backend_info");
    conn = { baseUrl: `http://127.0.0.1:${info.port}`, token: info.token };
    return conn;
  }
  const q = new URLSearchParams(window.location.search);
  let port = q.get("port") ?? (import.meta.env.VITE_BCC_PORT as string | undefined);
  let token = q.get("token") ?? (import.meta.env.VITE_BCC_TOKEN as string | undefined);
  try {
    if (port && token) sessionStorage.setItem("bcc-conn", JSON.stringify({ port, token }));
    else {
      const s = JSON.parse(sessionStorage.getItem("bcc-conn") ?? "null");
      if (s) ({ port, token } = s);
    }
  } catch { /* storage unavailable */ }
  if (!port || !token) throw new Error("No backend connection. Open the app through Tauri, or add ?port=…&token=… in development.");
  conn = { baseUrl: `http://127.0.0.1:${port}`, token };
  return conn;
}

export function setConnectionForTests(c: Conn | null) { conn = c; }

function formatDetail(d: unknown): string {
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((e: any) => `${(e.loc ?? []).slice(1).join(".") || "input"}: ${e.msg}`).join("; ");
  return "Request failed";
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const c = await resolveConnection();
  const headers: Record<string, string> = { Authorization: `Bearer ${c.token}` };
  let body = init.body;
  if (init.json !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(init.json); }
  let res: Response;
  try {
    res = await fetch(`${c.baseUrl}/api${path}`, { ...init, headers: { ...headers, ...(init.headers as object) }, body });
  } catch {
    throw new ApiError(0, "Cannot reach the local backend. It may have stopped — try restarting the app.");
  }
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = formatDetail((await res.json()).detail); } catch { /* not json */ }
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as T;
}

export const get = <T,>(p: string) => api<T>(p);
export const post = <T,>(p: string, json?: unknown) => api<T>(p, { method: "POST", json: json ?? {} });
export const put = <T,>(p: string, json: unknown) => api<T>(p, { method: "PUT", json });
export const del = <T,>(p: string) => api<T>(p, { method: "DELETE" });

export async function openSocket(path: string): Promise<WebSocket> {
  const c = await resolveConnection();
  const url = c.baseUrl.replace(/^http/, "ws") + path + (path.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(c.token);
  return new WebSocket(url);
}

export async function openExternal(url: string) {
  if (isTauri()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else window.open(url, "_blank", "noopener");
}

export async function pickDirectory(title: string): Promise<string | null> {
  if (!isTauri()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return await invoke<string | null>("pick_directory", { title });
}

export async function checkHealth(): Promise<boolean> {
  try {
    const c = await resolveConnection();
    const r = await fetch(`${c.baseUrl}/health`);
    return r.ok;
  } catch { return false; }
}
