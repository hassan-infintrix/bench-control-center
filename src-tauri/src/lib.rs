//! Bench Control Center shell.
//!
//! Responsibilities: start and supervise the Python backend sidecar, hand its (port, token) to the
//! frontend over IPC, expose a native folder picker, and shut the backend down gracefully so that it can
//! stop the child processes it manages (dev servers, running operations) instead of orphaning them.

use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Clone, Serialize)]
struct BackendInfo {
    port: u16,
    token: String,
}

#[derive(Default)]
struct Startup {
    info: Option<BackendInfo>,
    error: Option<String>,
}

struct Backend {
    startup: Arc<(Mutex<Startup>, Condvar)>,
    child: Mutex<Option<Child>>,
    // Keeping the write end alive keeps the backend running; dropping it makes the backend exit gracefully.
    stdin: Mutex<Option<ChildStdin>>,
}

fn sidecar_name() -> &'static str {
    if cfg!(windows) { "bcc-backend.exe" } else { "bcc-backend" }
}

/// Production: the PyInstaller binary sits next to the app executable.
/// Development: fall back to `python -m app` from the repository's backend/ virtualenv.
fn backend_command(resource_dir: Option<PathBuf>) -> Result<Command, String> {
    let exe_dir = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .parent()
        .map(PathBuf::from)
        .ok_or("cannot determine executable directory")?;
    let candidates = [
        resource_dir.map(|r| r.join("backend").join(sidecar_name())),
        Some(exe_dir.join("backend").join(sidecar_name())),
        Some(exe_dir.join(sidecar_name())),
    ];
    if let Some(bundled) = candidates.into_iter().flatten().find(|p| p.is_file()) {
        let mut c = Command::new(bundled);
        c.arg("--watch-stdin");
        return Ok(c);
    }
    let backend_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../backend");
    let py = if cfg!(windows) { backend_dir.join(".venv/Scripts/python.exe") } else { backend_dir.join(".venv/bin/python") };
    if py.is_file() {
        let mut c = Command::new(py);
        c.args(["-W", "ignore", "-m", "app", "--watch-stdin"]).current_dir(backend_dir);
        return Ok(c);
    }
    Err(format!(
        "Backend not found: neither the bundled sidecar ({}) nor a development virtualenv at backend/.venv exist.",
        sidecar_name()
    ))
}

fn spawn_backend(state: &Backend, resource_dir: Option<PathBuf>) {
    let startup = state.startup.clone();
    let fail = |msg: String| {
        let (m, cv) = &*startup;
        m.lock().unwrap().error = Some(msg);
        cv.notify_all();
    };
    let mut cmd = match backend_command(resource_dir) {
        Ok(c) => c,
        Err(e) => return fail(e),
    };
    // Per-launch secret, passed via the environment (not argv, so it is not visible in `ps`).
    let token = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    cmd.env("BCC_TOKEN", &token).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::inherit());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => return fail(format!("Failed to start the backend: {e}")),
    };
    let stdout = child.stdout.take().unwrap();
    *state.stdin.lock().unwrap() = child.stdin.take();
    *state.child.lock().unwrap() = Some(child);
    std::thread::spawn(move || {
        let mut ready = false;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if !ready {
                if let Some(json) = line.strip_prefix("BCC_READY ") {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(json) {
                        if let Some(port) = v.get("port").and_then(|p| p.as_u64()) {
                            let (m, cv) = &*startup;
                            m.lock().unwrap().info = Some(BackendInfo { port: port as u16, token: token.clone() });
                            cv.notify_all();
                            ready = true;
                        }
                    }
                }
            }
        }
        // stdout closed: the backend exited. If it never became ready, surface that.
        if !ready {
            let (m, cv) = &*startup;
            m.lock().unwrap().error = Some("The backend exited before it became ready.".into());
            cv.notify_all();
        }
    });
}

#[tauri::command]
fn backend_info(state: State<'_, Backend>) -> Result<BackendInfo, String> {
    let (m, cv) = &*state.startup;
    let deadline = Instant::now() + Duration::from_secs(45);
    let mut g = m.lock().unwrap();
    loop {
        if let Some(i) = &g.info {
            return Ok(i.clone());
        }
        if let Some(e) = &g.error {
            return Err(e.clone());
        }
        let now = Instant::now();
        if now >= deadline {
            return Err("Timed out waiting for the backend to start.".into());
        }
        g = cv.wait_timeout(g, deadline - now).unwrap().0;
    }
}

#[tauri::command]
async fn pick_directory(app: tauri::AppHandle, title: String) -> Option<String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog().file().set_title(title).pick_folder(move |p| {
        let _ = tx.send(p.map(|f| f.to_string()));
    });
    rx.recv().ok().flatten()
}

/// Ask the backend to exit (by closing its stdin), wait for its graceful shutdown, then force-kill as a last resort.
fn shutdown_backend(state: &Backend) {
    drop(state.stdin.lock().unwrap().take());
    if let Some(mut child) = state.child.lock().unwrap().take() {
        let deadline = Instant::now() + Duration::from_secs(15);
        while Instant::now() < deadline {
            if matches!(child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

pub fn run() {
    let backend = Backend {
        startup: Arc::new((Mutex::new(Startup::default()), Condvar::new())),
        child: Mutex::new(None),
        stdin: Mutex::new(None),
    };
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(backend)
        .setup(|app| {
            spawn_backend(&app.state::<Backend>(), app.path().resource_dir().ok());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![backend_info, pick_directory])
        .build(tauri::generate_context!())
        .expect("error while building Bench Control Center");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            shutdown_backend(&handle.state::<Backend>());
        }
    });
    // keep `Write` imported for platforms where stdin writes may be added later
    let _ = std::io::stdout().flush();
}
