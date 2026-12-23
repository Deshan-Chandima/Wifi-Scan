# Router Compatibility & Capability Matrix

Consumer and enterprise routers vary widely in what telemetry they expose through official APIs. NetScope never scrapes encrypted logins, bypasses authentication, or fabricates unsupported metrics.

| Adapter | Protocol / API | Devices | DHCP Leases | Interface Stats | Per-Device Traffic | DNS Logs | DNS Stats | RSSI |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| **Generic SNMP (v3 / v2c)** | MIB-II read-only (`net-snmp`) | Yes | No | Yes | No* | No | No | No |
| **MikroTik RouterOS** | RouterOS v7+ REST API (`/rest/...`) | Yes | Yes | Yes | Yes (queues / Traffic Flow) | No* | Cache only | No |
| **OpenWrt** | `ubus` JSON-RPC HTTP/HTTPS | Yes | Yes | Yes | Yes (with `nlbwmon`) | No* | No | No |
| **Ubiquiti UniFi** | UniFi OS (443) / Network (8443) API | Yes | Yes | Yes | Yes | No* | No | Yes |
| **TP-Link Router** | Documented read-only JSON endpoints | Yes | No | No | No | No | No | No |
| **TP-Link Omada** | Omada SDN Controller v5 API | Yes | No | No | Yes | No | No | Yes |
| **Generic REST API** | Custom read-only JSON endpoints | Yes | Opt | Opt | Opt | Opt | Opt | No |

\* **Tips for full visibility:**
- **Per-device traffic**: Enable NetFlow v5/v9, IPFIX, or sFlow export on your router pointing to NetScope's UDP collector (default `2055` for NetFlow/IPFIX, `6343` for sFlow) — or install `nlbwmon` on OpenWrt.
- **DNS activity**: Pair NetScope with **Pi-hole**, **AdGuard Home**, a local DNS log file (`dnsmasq`, `BIND`, `Unbound`), or enable **DNS Syslog Receiver** (default UDP `5514`) and forward your router's DNS logs.
- **Security best practice**: Always create a dedicated **read-only** router user/API key or SNMPv3 `authPriv` account.

## Why Stock ISP Routers Show Limited Metrics

Most ISP-supplied routers do not offer SNMP, NetFlow, REST APIs, or DNS query logs. On those networks, NetScope automatically provides:
- Active network/SSID/gateway/subnet/DNS auto-detection.
- Device discovery via ARP table, neighbor cache, rate-limited ICMP, and mDNS.
- Offline IEEE OUI vendor lookup & randomized MAC detection.
- Separate historical profiles per Wi-Fi network.
- Clear capability notices explaining which features require router support.
