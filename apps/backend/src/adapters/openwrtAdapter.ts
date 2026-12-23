import { normalizeMac } from '@netscope/shared';
import type {
  AdapterConfig,
  RouterAdapter,
  RouterCapabilities,
  RouterDetectionResult,
  RouterDhcpLease,
  RouterDiscoveredDevice,
  RouterDnsStatistics,
  RouterInterfaceStat,
} from '@netscope/shared';
import { buildBaseUrl, httpRequest } from './httpClient';

interface UbusRpcResponse {
  jsonrpc: string;
  id: number;
  result?: [number, Record<string, unknown>?];
  error?: { code: number; message: string };
}

/**
 * OpenWrt official ubus JSON-RPC HTTP/HTTPS adapter (read-only).
 * Supports router inventory, DHCP leases, interface stats, and LuCI/nlbwmon read calls when installed.
 */
export class OpenWrtAdapter implements RouterAdapter {
  readonly type = 'openwrt' as const;
  readonly displayName = 'OpenWrt (ubus JSON-RPC)';

  private config: AdapterConfig | null = null;
  private endpoint = '';
  private sessionId = '00000000000000000000000000000000';
  private reqId = 1;

  private async ubusCall(object: string, method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> {
    const res = await httpRequest<UbusRpcResponse>({
      url: this.endpoint,
      method: 'POST',
      body: {
        jsonrpc: '2.0',
        id: this.reqId++,
        method: 'call',
        params: [this.sessionId, object, method, params],
      },
      timeoutMs: this.config?.timeoutMs ?? 5000,
      tlsVerify: this.config?.tlsVerify,
    });
    if (res.status < 200 || res.status >= 300 || !res.data) {
      throw new Error(`OpenWrt ubus HTTP ${res.status}`);
    }
    if (res.data.error) {
      throw new Error(`ubus error: ${res.data.error.message}`);
    }
    if (!res.data.result || res.data.result[0] !== 0) {
      return null;
    }
    return res.data.result[1] ?? null;
  }

  async detect(host: string, options?: Partial<AdapterConfig>): Promise<RouterDetectionResult> {
    const useHttps = options?.useHttps ?? false;
    const port = options?.port ?? (useHttps ? 443 : 80);
    const url = `${buildBaseUrl(host, port, useHttps)}/ubus`;
    try {
      const res = await httpRequest<UbusRpcResponse>({
        url,
        method: 'POST',
        body: {
          jsonrpc: '2.0',
          id: 1,
          method: 'call',
          params: ['00000000000000000000000000000000', 'session', 'login', { username: '', password: '' }],
        },
        timeoutMs: options?.timeoutMs ?? 2500,
        tlsVerify: options?.tlsVerify,
      });
      if (res.status === 200 && res.data?.jsonrpc === '2.0') {
        return {
          detected: true,
          confidence: 0.95,
          adapterType: 'openwrt',
          reason: 'OpenWrt ubus JSON-RPC endpoint responded.',
        };
      }
      return { detected: false, confidence: 0, adapterType: 'openwrt', reason: `HTTP ${res.status}` };
    } catch (err) {
      return {
        detected: false,
        confidence: 0,
        adapterType: 'openwrt',
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async connect(config: AdapterConfig): Promise<void> {
    this.config = config;
    const useHttps = config.useHttps ?? false;
    const port = config.port || (useHttps ? 443 : 80);
    this.endpoint = `${buildBaseUrl(config.host, port, useHttps)}/ubus`;
    this.sessionId = '00000000000000000000000000000000';
  }

  async authenticate(config: AdapterConfig): Promise<{ authenticated: boolean; message?: string }> {
    await this.connect(config);
    try {
      const loginData = await this.ubusCall('session', 'login', {
        username: config.username || 'root',
        password: config.password || '',
      });
      const sid = typeof loginData?.ubus_rpc_session === 'string' ? loginData.ubus_rpc_session : null;
      if (!sid) {
        return { authenticated: false, message: 'OpenWrt ubus rejected credentials.' };
      }
      this.sessionId = sid;
      const board = await this.ubusCall('system', 'board').catch(() => null);
      const model = typeof board?.model === 'string' ? board.model : 'OpenWrt';
      return { authenticated: true, message: `Authenticated to ${model} via ubus.` };
    } catch (err) {
      return { authenticated: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  async getConnectedDevices(): Promise<RouterDiscoveredDevice[]> {
    const devices: RouterDiscoveredDevice[] = [];
    const hostHints = await this.ubusCall('luci-rpc', 'getHostHints').catch(() => null);
    if (hostHints) {
      for (const [mac, info] of Object.entries(hostHints)) {
        const obj = info as Record<string, unknown>;
        const ips = Array.isArray(obj.ipaddrs) ? obj.ipaddrs : [];
        devices.push({
          macAddress: normalizeMac(mac) ?? undefined,
          ipAddress: typeof ips[0] === 'string' ? ips[0] : undefined,
          hostname: typeof obj.name === 'string' ? obj.name : undefined,
          source: 'router:openwrt',
        });
      }
    }

    // Enrich with nlbwmon per-device traffic accounting if installed on OpenWrt
    const nlbw = await this.ubusCall('nlbwmon', 'get_data').catch(() => null);
    if (nlbw && Array.isArray(nlbw.data)) {
      const byMac = new Map(devices.filter((d) => d.macAddress).map((d) => [d.macAddress!, d]));
      for (const entry of nlbw.data as Array<Record<string, unknown>>) {
        const mac = normalizeMac(String(entry.mac ?? ''));
        if (!mac) continue;
        const rx = Number(entry.rx_bytes) || 0;
        const tx = Number(entry.tx_bytes) || 0;
        const existing = byMac.get(mac);
        if (existing) {
          existing.downloadBytes = rx;
          existing.uploadBytes = tx;
        } else {
          devices.push({
            macAddress: mac,
            ipAddress: typeof entry.ip === 'string' ? entry.ip : undefined,
            downloadBytes: rx,
            uploadBytes: tx,
            source: 'router:openwrt',
          });
        }
      }
    }

    return devices;
  }

  async getInterfaceStatistics(): Promise<RouterInterfaceStat[]> {
    const netDevs = await this.ubusCall('network.device', 'status').catch(() => null);
    if (!netDevs) return [];
    const stats: RouterInterfaceStat[] = [];
    for (const [name, raw] of Object.entries(netDevs)) {
      const obj = raw as Record<string, unknown>;
      const s = (obj.statistics ?? {}) as Record<string, unknown>;
      stats.push({
        name,
        rxBytes: Number(s.rx_bytes) || 0,
        txBytes: Number(s.tx_bytes) || 0,
        status: obj.up === true ? 'up' : 'down',
        source: 'router:openwrt',
      });
    }
    return stats;
  }

  async getDHCPLeases(): Promise<RouterDhcpLease[]> {
    const data = await this.ubusCall('luci-rpc', 'getDHCPLeases').catch(() => null);
    const leases = Array.isArray(data?.dhcp_leases) ? (data!.dhcp_leases as Array<Record<string, unknown>>) : [];
    return leases
      .filter((l) => typeof l.ipaddr === 'string' && typeof l.macaddr === 'string')
      .map((l) => ({
        ipAddress: String(l.ipaddr),
        macAddress: normalizeMac(String(l.macaddr)) || String(l.macaddr),
        hostname: typeof l.hostname === 'string' ? l.hostname : undefined,
        expiresAt: typeof l.expires === 'number' ? new Date(Date.now() + l.expires * 1000).toISOString() : undefined,
        source: 'router:dhcp' as const,
      }));
  }

  async getDNSStatistics(): Promise<RouterDnsStatistics | null> {
    return null;
  }

  getCapabilities(): RouterCapabilities {
    return {
      deviceInventory: true,
      dhcpLeases: true,
      interfaceStatistics: true,
      perDeviceTraffic: true,
      dnsLogs: false,
      dnsStatistics: false,
      signalStrength: false,
      notes: [
        'Uses official OpenWrt ubus JSON-RPC API (read-only rpcd ACL recommended).',
        'Per-device traffic accounting requires the optional OpenWrt nlbwmon package (or NetFlow/softflowd).',
      ],
      unsupportedReasons: {
        dnsLogs: 'Forward OpenWrt dnsmasq logs via syslog to NetScope DNS Syslog listener, or pair with AdGuard Home / Pi-hole.',
        dnsStatistics: 'Not exposed by default ubus RPC.',
        signalStrength: 'Requires iwinfo ubus permission grant for the wireless interface.',
      },
    };
  }

  async disconnect(): Promise<void> {
    this.sessionId = '00000000000000000000000000000000';
    this.config = null;
  }
}
