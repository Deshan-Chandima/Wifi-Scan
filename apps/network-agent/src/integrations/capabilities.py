"""Placeholder integration helpers for optional external tooling."""
from __future__ import annotations

from typing import Any


def get_supported_capabilities() -> dict[str, Any]:
    return {
        "npcapDetection": True,
        "scapyPacketMetadata": "optional_requires_npcap_and_scapy",
        "note": "Primary ARP/neighbor/ICMP/mDNS/NetFlow/sFlow/IPFIX engines run natively in the Node.js backend.",
    }
