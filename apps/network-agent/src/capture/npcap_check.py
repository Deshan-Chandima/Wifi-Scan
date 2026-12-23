"""Npcap presence detector and installation guidance helper."""
from __future__ import annotations

import os
from typing import Any

NPCAP_CHECK_PATHS = [
    r"C:\Windows\System32\Npcap",
    r"C:\Windows\System32\Npcap\wpcap.dll",
    r"C:\Program Files\Npcap",
]


def detect_npcap() -> dict[str, Any]:
    checked = list(NPCAP_CHECK_PATHS)
    installed = any(os.path.exists(p) for p in NPCAP_CHECK_PATHS)
    return {
        "installed": installed,
        "installPathsChecked": checked,
        "guidanceUrl": "https://npcap.com/#download",
        "message": (
            "Npcap is installed. Optional authorized packet-metadata capture is available when launched with required privileges."
            if installed
            else "Npcap is not installed. Core NetScope features (ARP/neighbor/ICMP/mDNS discovery, router adapters, NetFlow/IPFIX/sFlow, and DNS API logs) work without Npcap. Install Npcap manually only if you need authorized local packet capture."
        ),
    }


def check_scapy() -> dict[str, Any]:
    try:
        import scapy  # type: ignore

        return {
            "available": True,
            "version": getattr(scapy, "__version__", "unknown"),
        }
    except Exception:
        return {
            "available": False,
            "version": None,
        }
