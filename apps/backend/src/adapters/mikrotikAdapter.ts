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

/**
 * MikroTik RouterOS v7+ official REST API adapter (read-only GET requests only).
 */
export class MikrotikAdapter implements RouterAdapter {
  readonly type = 'mikrotik' as const;
  readonly displayName = 'MikroTik RouterOS (REST API)';

  private config: AdapterConfig | null = null;
  private baseUrl = '';
  private authHeader = '';

  async detect(host: string, options?: Partial<AdapterConfig>): Promise<RouterDetectionResult> {
    const port = options?.port ?? 443;
    const useHttps = options?.useHttps !== false;
    const url = `${buildBaseUrl(host, port, useHttps)}/rest/system/resource`;
    try {
      const res = await httpRequest({ url, timeoutMs: options?.timeoutMs ?? 2500, tlsVerify: options?.tlsVerify });
      if (res.status === 401 || (res.status === 200 && res.rawBody.includes('board-name'))) {
        const data = (res.data ?? {}) as Record<string, unknown>;
        return {
          detected: true,
          confidence: res.status === 200 ? 0.98 : 0.75,
          adapterType: 'mikrotik',
          model: typeof data['board-name'] === 'string' ? data['board-name'] : undefined,
          firmwareVersion: typeof data.version === 'string' ? data.version : undefined,
          reason:
            res.status === 401
              ? 'RouterOS REST API endpoint detected (authentication required).'
              : 'RouterOS REST API responded.',
        };
      }
      return { detected: false, confidence: 0, adapterType: 'mikrotik', reason: `HTTP ${res.status}` };
    } catch (err) {
      return {
        detected: false,
        confidence: 0,
        adapterType: 'mikrotik',
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async connect(config: AdapterConfig): Promise<void> {
    this.config = config;
    const useHttps = config.useHttps !== false;
    this.baseUrl = buildBaseUrl(config.host, config.port || (useHttps ? 443 : 80), useHttps);
    const creds = `${config.username ?? ''}:${config.password ?? ''}`;
    this.authHeader = `Basic ${Buffer.from(creds).toString('base64')}`;
  }

  private async getJson<T>(path: string): Promise<T> {
    const res = await httpRequest<T>({
      url: `${this.baseUrl}${path}`,
      headers: { Authorization: this.authHeader },
      timeoutMs: this.config?.timeoutMs ?? 6000,
      tlsVerify: this.config?.tlsVerify,
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`MikroTik authentication failed (HTTP ${res.status}). Use a read-only API user.`);
    }
    if (res.status < 200 || res.status >= 300 || res.data === null) {
      throw new Error(`MikroTik API request ${path} failed with HTTP ${res.status}.`);
    }
    return res.data;
  }

  async authenticate(config: AdapterConfig): Promise<{ authenticated: boolean; message?: string }> {
    await this.connect(config);
    try {
      const resource = await this.getJson<Record<string, unknown>>('/rest/system/resource');
      return {
        authenticated: true,
        message: `Connected to MikroTik ${resource['board-name'] ?? 'RouterOS'} (${resource.version ?? 'unknown'})`,
      };
    } catch (err) {
      return { authenticated: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  async getConnectedDevices(): Promise<RouterDiscoveredDevice[]> {
    const [arpRows, queueRows] = await Promise.all([
      this.getJson<Array<Record<string, string>>>('/rest/ip/arp').catch(() => []),
      this.getJson<Array<Record<string, string>>>('/rest/queue/simple').catch(() => []),
    ]);

    const trafficByIp = new Map<string, { uploadBytes: number; downloadBytes: number }>();
    for (const q of queueRows) {
      const target = (q.target || '').split('/')[0];
      const bytes = (q.bytes || '').split('/');
      if (target && bytes.length === 2) {
        trafficByIp.set(target, {
          uploadBytes: Number(bytes[0]) || 0,
          downloadBytes: Number(bytes[1]) || 0,
        });
      }
    }

    return arpRows
      .filter((r) => r.address || r['mac-address'])
      .map((r) => {
        const ip = r.address;
        const traffic = ip ? trafficByIp.get(ip) : undefined;
        return {
          ipAddress: ip,
          macAddress: normalizeMac(r['mac-address']) ?? undefined,
          hostname: r.comment || undefined,
          uploadBytes: traffic?.uploadBytes,
          downloadBytes: traffic?.downloadBytes,
          source: 'router:mikrotik' as const,
        };
      });
  }

  async getInterfaceStatistics(): Promise<RouterInterfaceStat[]> {
    const rows = await this.getJson<Array<Record<string, string>>>('/rest/interface');
    return rows.map((r) => ({
      name: r.name || 'unknown',
      rxBytes: Number(r['rx-byte']) || 0,
      txBytes: Number(r['tx-byte']) || 0,
      status: r.running === 'true' ? 'up' : 'down',
      source: 'router:mikrotik' as const,
    }));
  }

  async getDHCPLeases(): Promise<RouterDhcpLease[]> {
    const rows = await this.getJson<Array<Record<string, string>>>('/rest/ip/dhcp-server/lease');
    return rows
      .filter((r) => r.address && r['mac-address'])
      .map((r) => ({
        ipAddress: r.address,
        macAddress: normalizeMac(r['mac-address']) || r['mac-address'],
        hostname: r['host-name'] || r.comment || undefined,
        expiresAt: r['expires-after'] || undefined,
        source: 'router:dhcp' as const,
      }));
  }

  async getDNSStatistics(): Promise<RouterDnsStatistics | null> {
    try {
      const cache = await this.getJson<Array<Record<string, string>>>('/rest/ip/dns/cache');
      const entries = cache.slice(0, 200).map((row) => ({
        domain: row.name || '',
        deviceIp: 'router-cache',
        recordType: row.type || 'A',
        responseStatus: 'NOERROR',
        queriedAt: new Date().toISOString(),
        source: 'dns:router' as const,
      })).filter((e) => Boolean(e.domain));

      const counts = new Map<string, number>();
      for (const e of entries) counts.set(e.domain, (counts.get(e.domain) ?? 0) + 1);
      const topDomains = Array.from(counts.entries())
        .map(([domain, count]) => ({ domain, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 20);

      return {
        totalQueries: entries.length,
        uniqueDomains: counts.size,
        topDomains,
        entries,
        source: 'dns:router',
      };
    } catch {
      return null;
    }
  }

  getCapabilities(): RouterCapabilities {
    return {
      deviceInventory: true,
      dhcpLeases: true,
      interfaceStatistics: true,
      perDeviceTraffic: true,
      dnsLogs: false,
      dnsStatistics: true,
      signalStrength: false,
      notes: [
        'Uses official RouterOS v7+ REST API with read-only credentials.',
        'Per-device byte counters are read from /rest/queue/simple when simple queues exist, or configure NetFlow/IPFIX export (Traffic Flow) to NetScope.',
        'DNS cache reflects cached domains only, not per-client historical DNS query logs.',
      ],
      unsupportedReasons: {
        dnsLogs: 'RouterOS REST API exposes DNS cache entries, not full per-client query history. Enable remote DNS syslog or use Pi-hole/AdGuard Home.',
        signalStrength: 'Requires wireless/wifiwave2 registration-table endpoint depending on RouterOS package.',
      },
    };
  }

  async disconnect(): Promise<void> {
    this.config = null;
    this.authHeader = '';
  }
}
