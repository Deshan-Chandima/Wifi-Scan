# Testing Guide

## Unit & Adapter Integration Tests (Vitest)
```powershell
npm test
```
Covers:
- `tests/unit/shared-utils.test.ts` — MAC normalization, randomized MAC detection, IPv4/CIDR math, byte/bitrate formatting, domain normalization.
- `tests/unit/discovery-parsers.test.ts` — Windows `netsh wlan`, `arp -a`, `route print`, `ipconfig /all`, `ping` RTT, offline OUI lookup, device type inference, identity keys, network fingerprint isolation.
- `tests/unit/flow-dns-parsers.test.ts` — NetFlow v5, NetFlow v9 template + data FlowSet decoding, dnsmasq / BIND / Unbound / structured DNS log parsing.
- `tests/unit/security-auth.test.ts` — loopback guard, constant-time token comparison, AES-256-GCM secret vault encryption at rest.
- `tests/integration/router-adapters.test.ts` — mock HTTP servers exercising MikroTik REST, OpenWrt `ubus` JSON-RPC + `nlbwmon`, UniFi, Omada, TP-Link supported API, Generic REST, and SNMP capability reporting.

## End-to-End UI Tests (Playwright)
Start the dev app in one terminal (`npm run dev`), then run:
```powershell
npx playwright install chromium
npm run test:e2e
```

## Live LAN Verification (Run on Your Windows Host)
Inside sandboxed environments, live LAN/Wi-Fi commands (`netsh`, `arp`, multicast mDNS) may be restricted. To verify live on your machine:
1. Run `npm run build` then start the backend (`npm start --workspace=@netscope/backend`).
2. Confirm `GET http://127.0.0.1:45721/api/health` returns `{ ok: true }`.
3. Confirm unauthenticated `GET http://127.0.0.1:45721/api/devices` returns HTTP `401`.
4. Launch the Electron desktop app (`npx electron apps/desktop/dist-electron/main.js` or packaged installer) and verify SSID detection, interface list, and **Scan Now** populate real LAN devices.
