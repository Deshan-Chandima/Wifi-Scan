# NetScope — Universal Wi-Fi Network Monitoring & Analytics Platform

**NetScope** is a Windows 10/11 desktop application for **authorized** Wi-Fi and LAN monitoring. It provides automatic network detection, per-network isolated device discovery, a plugin-based universal router adapter framework, real bandwidth analytics (where supported by authorized telemetry sources), DNS query log visibility, historical SQLite storage, and real-time alerting.

> **Authorization & Privacy Principle**
> NetScope is strictly for networks you own or administer with explicit permission. It binds locally to `127.0.0.1`, stores all telemetry in a local SQLite database with zero external transmission by default, encrypts router credentials at rest (Windows DPAPI via Electron `safeStorage` + AES-256-GCM vault), never decrypts HTTPS, never fabricates per-device bandwidth from host PC counters, and never automatically blocks devices or alters firewall rules.

---

## Architecture

- **`packages/shared`** — Shared TypeScript DTOs, router adapter interface, capability types, MAC/CIDR/domain/byte utilities.
- **`apps/backend`** — Express + Socket.IO local server (`127.0.0.1`), bearer session token auth, Prisma + SQLite repositories, discovery engine (ARP, neighbor table, rate-limited ICMP, mDNS), 7 router adapters, NetFlow v5/v9 + IPFIX + sFlow collectors, DNS log/syslog/Pi-hole/AdGuard analytics engine, and event/alert service.
- **`apps/desktop`** — Electron desktop shell (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, system tray, minimize-to-tray, auto-start, DPAPI vault key) + React 19 + Vite + Tailwind CSS v4 + Recharts + Lucide dark NOC dashboard.
- **`apps/network-agent`** — Optional Python 3.12 JSON-lines helper for Npcap detection and optional Scapy readiness checks.
- **`prisma/schema.prisma`** — SQLite schema with all 10 models (`NetworkProfile`, `NetworkInterface`, `RouterConnection`, `Device`, `DeviceObservation`, `TrafficMeasurement`, `DNSActivity`, `NetworkEvent`, `Alert`, `MonitoringConfiguration`).

---

## Quick Start (Development)

Prerequisites: Node.js 20+, npm, Python 3.12 (optional helper).

```powershell
# 1. Install workspace dependencies
npm install

# 2. Generate Prisma client & initialize local SQLite database
npm run build:shared
npm run prisma:generate
npm run prisma:push

# 3. Build backend & desktop renderer + Electron main
npm run build

# 4. Run unit & adapter integration tests
npm test

# 5. Start backend + Vite dev server
npm run dev
```

To package the Windows installer (NSIS `.exe`):

```powershell
npm run package:win
```

Output is written to `release/`.

---

## Key Documentation

- [Windows Setup & Npcap Guidance](docs/SETUP_WINDOWS.md)
- [Router Compatibility & Capability Matrix](docs/ROUTER_COMPATIBILITY.md)
- [Testing Guide](docs/TESTING.md)

---

## Demo Mode

NetScope starts in **real monitoring mode** with honest capability banners. If you want to preview charts and tables before connecting a router or DNS resolver, open **Settings → Demo Mode** to explicitly enable clearly labeled sample data. Demo data is never saved to your SQLite database.
