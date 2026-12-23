"""Non-intrusive helper probes used only when explicitly invoked by NetScope."""
from __future__ import annotations

import platform
import socket
from typing import Any


def get_host_summary() -> dict[str, Any]:
    hostname = socket.gethostname()
    return {
        "hostname": hostname,
        "platform": platform.platform(),
        "pythonVersion": platform.python_version(),
    }
