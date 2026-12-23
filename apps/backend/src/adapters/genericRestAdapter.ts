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
 * Generic read-only REST API adapter for custom routers, gateways, or bridges
 * exposing documented JSON endpoints.
 */
export class GenericRestAdapter implements RouterAdapter {
  readonly type = 'generic-rest' as const;
  readonly displayName = 'Generic REST API';

  private config: AdapterConfig | null = null;
  private baseUrl = '';

  private headers(): Record<string, string> {
    const h: Record<string, string> = {};
    if (this.config?.apiToken) {
      h.Authorization = `Bearer ${this.config.apiToken}`;
    } else if (this.config?.username) {
      const creds = `${this.config.username}:${this.config.password ?? ''}`;
      h.Authorization = `Basic ${Buffer.from(creds).toString('base64')}`;
    }
    return h;
  }

  async detect(host: string, options?: Partial<AdapterConfig>): Promise<RouterDetectionResult> {
    const useHttps = options?.useHttps ?? false;
    const port = options?.port ?? (useHttps ? 443 : 80);
    const endpoint = options?.endpoints?.devices || '/api/devices';
    try {
      const res = await httpRequest({
        url: `${buildBaseUrl(host, port, useHttps, options?.basePath)}${endpoint}`,
        timeoutMs: options?.timeoutMs ?? 2500,
        tlsVerify: options?.tlsVerify,
      });
      if (res.status === 200 && res.data !== null) {
        return {
          detected: true,
          confidence: 0.5,
          adapterType: 'generic-rest',
          reason: `JSON endpoint ${endpoint} responded.`,
        };
      }
      return { detected: false, confidence: 0, adapterType: 'generic-rest', reason: `HTTP ${res.status}` };
    } catch (err) {
      return {
        detected: false,
        confidence: 0,
        adapterType: 'generic-rest',
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async connect(config: AdapterConfig): Promise<void> {
    this.config = config;
    const useHttps = config.useHttps ?? false;
    this.baseUrl = buildBaseUrl(config.host, config.port || (useHttps ? 443 : 80), useHttps, config.basePath);
  }

  async authenticate(config: AdapterConfig): Promise<{ authenticated: boolean; message?: string }> {
    await this.connect(config);
    const probePath = config.endpoints?.devices || '/api/devices';
    try {
      const res = await httpRequest({
        url: `${this.baseUrl}${probePath}`,
        headers: this.headers(),
        timeoutMs: config.timeoutMs ?? 5000,
        tlsVerify: config.tlsVerify,
      });
      if (res.status >= 200 && res.status < 300) {
        return { authenticated: true, message: `REST endpoint ${probePath} responded with HTTP ${res.status}.` };
      }
      return { authenticated: false, message: `REST endpoint returned HTTP ${res.status}.` };
    } catch (err) {
      return { authenticated: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  private extractArray(data: unknown): Array<Record<string, unknown>> {
    if (Array.isArray(data)) return data as Array<Record<string, unknown>>;
    if (data && typeof data === 'object') {
      const obj = data as Record<string, unknown>;
      for (const k of ['devices', 'clients', 'data', 'items', 'leases', 'interfaces']) {
        if (Array.isArray(obj[k])) return obj[k] as Array<Record<string, unknown>>;
      }
    }
    return [];
  }

  async getConnectedDevices(): Promise<RouterDiscoveredDevice[]> {
    const path = this.config?.endpoints?.devices || '/api/devices';
    const res = await httpRequest({
      url: `${this.baseUrl}${path}`,
      headers: this.headers(),
      timeoutMs: this.config?.timeoutMs ?? 5000,
      tlsVerify: this.config?.tlsVerify,
    });
    if (res.status < 200 || res.status >= 300) return [];
    return this.extractArray(res.data).map((d) => ({
      hostname: typeof d.hostname === 'string' ? d.hostname : typeof d.name === 'string' ? d.name : undefined,
      ipAddress: typeof d.ip === 'string' ? d.ip : typeof d.ipAddress === 'string' ? d.ipAddress : undefined,
      macAddress: normalizeMac(typeof d.mac === 'string' ? d.mac : typeof d.macAddress === 'string' ? d.macAddress : null) ?? undefined,
      vendor: typeof d.vendor === 'string' ? d.vendor : undefined,
      uploadBytes: typeof d.uploadBytes === 'number' ? d.uploadBytes : typeof d.txBytes === 'number' ? d.txBytes : undefined,
      downloadBytes: typeof d.downloadBytes === 'number' ? d.downloadBytes : typeof d.rxBytes === 'number' ? d.rxBytes : undefined,
      source: 'router:generic-rest' as const,
    }));
  }

  async getInterfaceStatistics(): Promise<RouterInterfaceStat[]> {
    const path = this.config?.endpoints?.interfaces;
    if (!path) return [];
    const res = await httpRequest({
      url: `${this.baseUrl}${path}`,
      headers: this.headers(),
      timeoutMs: this.config?.timeoutMs ?? 5000,
      tlsVerify: this.config?.tlsVerify,
    });
    if (res.status < 200 || res.status >= 300) return [];
    return this.extractArray(res.data).map((i) => ({
      name: String(i.name ?? 'if'),
      rxBytes: Number(i.rxBytes ?? i.downloadBytes ?? 0) || 0,
      txBytes: Number(i.txBytes ?? i.uploadBytes ?? 0) || 0,
      status: i.status === 'up' || i.up === true ? 'up' : i.status === 'down' || i.up === false ? 'down' : 'unknown',
      source: 'router:generic-rest' as const,
    }));
  }

  async getDHCPLeases(): Promise<RouterDhcpLease[]> {
    const path = this.config?.endpoints?.dhcp;
    if (!path) return [];
    const res = await httpRequest({
      url: `${this.baseUrl}${path}`,
      headers: this.headers(),
      timeoutMs: this.config?.timeoutMs ?? 5000,
      tlsVerify: this.config?.tlsVerify,
    });
    if (res.status < 200 || res.status >= 300) return [];
    return this.extractArray(res.data)
      .filter((l) => (l.ip || l.ipAddress) && (l.mac || l.macAddress))
      .map((l) => ({
        ipAddress: String(l.ip ?? l.ipAddress),
        macAddress: normalizeMac(String(l.mac ?? l.macAddress)) || String(l.mac ?? l.macAddress),
        hostname: typeof l.hostname === 'string' ? l.hostname : undefined,
        source: 'router:dhcp' as const,
      }));
  }

  async getDNSStatistics(): Promise<RouterDnsStatistics | null> {
    const path = this.config?.endpoints?.dns;
    if (!path) return null;
    const res = await httpRequest<Record<string, unknown>>({
      url: `${this.baseUrl}${path}`,
      headers: this.headers(),
      timeoutMs: this.config?.timeoutMs ?? 5000,
      tlsVerify: this.config?.tlsVerify,
    });
    if (res.status < 200 || res.status >= 300 || !res.data) return null;
    const entries = Array.isArray(res.data.entries) ? (res.data.entries as Array<Record<string, unknown>>) : [];
    const mapped = entries.map((e) => ({
      domain: String(e.domain ?? ''),
      deviceIp: String(e.deviceIp ?? e.clientIp ?? 'unknown'),
      recordType: String(e.recordType ?? 'A'),
      responseStatus: String(e.responseStatus ?? 'NOERROR'),
      queriedAt: typeof e.queriedAt === 'string' ? e.queriedAt : new Date().toISOString(),
      source: 'dns:router' as const,
    })).filter((e) => Boolean(e.domain));
    const counts = new Map<string, number>();
    for (const m of mapped) counts.set(m.domain, (counts.get(m.domain) ?? 0) + 1);
    return {
      totalQueries: Number(res.data.totalQueries ?? mapped.length),
      uniqueDomains: counts.size,
      topDomains: Array.from(counts.entries()).map(([domain, count]) => ({ domain, count })).sort((a, b) => b.count - a.count).slice(0, 20),
      entries: mapped,
      source: 'dns:router',
    };
  }

  getCapabilities(): RouterCapabilities {
    const eps = this.config?.endpoints ?? {};
    return {
      deviceInventory: Boolean(eps.devices || true),
      dhcpLeases: Boolean(eps.dhcp),
      interfaceStatistics: Boolean(eps.interfaces),
      perDeviceTraffic: Boolean(eps.devices),
      dnsLogs: Boolean(eps.dns),
      dnsStatistics: Boolean(eps.dns),
      signalStrength: false,
      notes: ['Configurable read-only JSON REST adapter. Configure endpoint paths matching your router API.'],
      unsupportedReasons: {
        dhcpLeases: eps.dhcp ? undefined : 'No DHCP endpoint path configured.',
        interfaceStatistics: eps.interfaces ? undefined : 'No interface statistics endpoint configured.',
        dnsLogs: eps.dns ? undefined : 'No DNS endpoint path configured.',
        dnsStatistics: eps.dns ? undefined : 'No DNS endpoint path configured.',
        signalStrength: 'Optional RSSI not standardized in generic REST mode.',
      },
    };
  }

  async disconnect(): Promise<void> {
    this.config = null;
  }
}
