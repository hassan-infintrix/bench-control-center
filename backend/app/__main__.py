"""Entry point: `python -m app` or the frozen sidecar.

Binds 127.0.0.1 on an OS-assigned port, prints one machine-readable line
`BCC_READY {"port": N, "pid": P}` on stdout, and exits when stdin closes (parent death) if --watch-stdin.
"""
import argparse
import json
import os
import secrets
import socket
import sys
import threading

import warnings

import uvicorn

warnings.filterwarnings("ignore", message=".*websockets.*implementation is deprecated.*")

from .core.config import RuntimeConfig
from .main import create_app


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--token", default=os.environ.get("BCC_TOKEN"))
    ap.add_argument("--watch-stdin", action="store_true", help="exit when stdin closes (set by the Tauri shell)")
    args = ap.parse_args()
    token = args.token or secrets.token_urlsafe(32)
    cfg = RuntimeConfig(token=token, port=args.port)
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", args.port))  # port 0 → OS picks a free port: no conflicts
    sock.listen(128)
    port = sock.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(create_app(cfg), log_level="warning", ws="websockets"))

    if args.watch_stdin:
        def watch():
            try:
                sys.stdin.buffer.read()
            finally:
                server.should_exit = True
        threading.Thread(target=watch, daemon=True).start()

    ready = {"port": port, "pid": os.getpid()}
    if not os.environ.get("BCC_TOKEN") and not args.token:
        ready["token"] = token  # only when we generated it (dev usage); Tauri passes its own token
    print("BCC_READY " + json.dumps(ready), flush=True)
    server.run(sockets=[sock])


if __name__ == "__main__":
    main()
