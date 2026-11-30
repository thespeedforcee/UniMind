from __future__ import annotations

import socket
import threading
import time
from pathlib import Path

import httpx
import uvicorn
import webview

from backend.api import app

BASE_DIR = Path(__file__).resolve().parent


def _find_free_port(preferred: int = 8000) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_for_server(url: str, timeout: float = 12.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            r = httpx.get(f"{url}/health", timeout=1.0)
            if r.status_code == 200:
                return
        except Exception:
            pass
        time.sleep(0.15)


def main() -> None:
    port = _find_free_port(8000)
    base_url = f"http://127.0.0.1:{port}"

    server_thread = threading.Thread(
        target=uvicorn.run,
        args=(app,),
        kwargs={"host": "127.0.0.1", "port": port, "log_level": "warning"},
        daemon=True,
    )
    server_thread.start()
    _wait_for_server(base_url)

    webview.create_window(
        title="Unimind",
        url=f"{base_url}/",
        width=1360,
        height=860,
        min_size=(860, 580),
        resizable=True,
    )
    webview.start()


if __name__ == "__main__":
    main()
