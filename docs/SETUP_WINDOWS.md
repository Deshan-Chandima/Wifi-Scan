# Windows 10 / 11 Setup Guide

## Requirements
- Windows 10 (64-bit) or Windows 11 (64-bit).
- Standard user account (administrator privileges are **not** required for ARP/neighbor/ICMP/mDNS, router APIs, SNMP, NetFlow/IPFIX/sFlow, or DNS API polling).
- Optional: **Python 3.12+** for the helper agent (`apps/network-agent`).
- Optional: **Npcap** (https://npcap.com/#download) — only required if you later enable optional local packet capture.

## Installing Npcap (Optional)
NetScope detects whether Npcap is installed (`C:\Windows\System32\Npcap`, `C:\Program Files\Npcap`) and displays its status in the sidebar footer and **Settings**. NetScope **never** silently installs drivers.

1. Download the official installer from <https://npcap.com/#download>.
2. During installation, check *"Install Npcap in WinPcap API-compatible Mode"* only if needed by third-party tools.
3. Restart NetScope and check **Settings → Optional Packet Capture (Npcap)**.

## Windows Firewall Note for Collectors
If you enable **NetFlow/IPFIX (UDP 2055)**, **sFlow (UDP 6343)**, or **DNS Syslog (UDP 5514)** so your router can push telemetry to this PC, allow inbound UDP traffic on those specific ports from your local subnet only inside Windows Defender Firewall.

## Data Storage & Credentials
- Production SQLite DB & encrypted vault live under `%APPDATA%\NetScope\data\`.
- Router credentials are stored exclusively inside an AES-256-GCM encrypted vault (`vault.enc.json`), whose master key is protected by **Windows DPAPI** via Electron `safeStorage`. SQLite stores only opaque `credentialRef` identifiers.
- Use **Settings → Data Retention** to adjust cleanup age (1–365 days) or run manual cleanup immediately.

## Code Signing Notice
When packaging locally with `npm run package:win` without an EV/OV Windows code-signing certificate, the generated NSIS installer is unsigned and Windows SmartScreen may prompt for confirmation on first run.
