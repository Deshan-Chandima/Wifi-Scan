"""NetScope Python Network Agent entrypoint (JSON-Lines stdio helper)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from capture.npcap_check import check_scapy, detect_npcap  # noqa: E402
from discovery.host_info import get_host_summary  # noqa: E402
from integrations.capabilities import get_supported_capabilities  # noqa: E402


def build_status() -> dict:
    scapy_info = check_scapy()
    npcap_info = detect_npcap()
    return {
        "ok": True,
        "agent": "netscope-network-agent",
        "host": get_host_summary(),
        "npcap": npcap_info,
        "scapyAvailable": scapy_info["available"],
        "scapyVersion": scapy_info["version"],
        "capabilities": get_supported_capabilities(),
    }


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == "--status":
        print(json.dumps(build_status()))
        return 0

    for line in sys.stdin:
        raw = line.strip()
        if not raw:
            continue
        try:
            req = json.loads(raw)
        except json.JSONDecodeError:
            print(json.dumps({"ok": False, "error": "Invalid JSON command"}), flush=True)
            continue

        cmd = req.get("cmd")
        req_id = req.get("id")
        if cmd == "ping":
            resp = {"id": req_id, "ok": True, "result": "pong"}
        elif cmd == "status":
            resp = {"id": req_id, "ok": True, "result": build_status()}
        elif cmd == "npcap":
            resp = {"id": req_id, "ok": True, "result": detect_npcap()}
        else:
            resp = {"id": req_id, "ok": False, "error": f"Unknown command: {cmd}"}
        print(json.dumps(resp), flush=True)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
