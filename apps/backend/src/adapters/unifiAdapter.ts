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
 * Ubiquiti UniFi Network Controller / UniFi OS read-only API adapter.
 */
export class UniFiAdapter implements RouterAdapter {
  readonly type = 'unifi' as const;
  readonly displayName = 'Ubiquiti UniFi Controller';

  private config: AdapterConfig | null = null;
  private baseUrl = '';
  private cookieHeader = '';
  private isUnifiOs = false;
  private site = 'default';

  private apiPrefix(): string {
    return this.isUnifiOs ? `/proxy/network/api/s/${this.site}` : `/api/s/${this.site}`;
  }

  async detect(host: string, options?: Partial<AdapterConfig>): Promise<RouterDetectionResult> {
    const port = options?.port ?? 443;
    const base = buildBaseUrl(host, port, true);
    try {
      const osRes = await httpRequest({ url: `${base}/api/system`, timeoutMs: 2000, tlsVerify: options?.tlsVerify });
      if (osRes.status === 200 || osRes.status === 401) {
        return {
          detected: true,
          confidence: 0.85,
          adapterType: 'unifi',
          reason: 'UniFi OS controller endpoint detected.',
        };
      }
      const legacy = await httpRequest({
        url: `${buildBaseUrl(host, 8443, true)}/api/self/sites`,
        timeoutMs: 2000,
        tlsVerify: options?.tlsVerify,
      });
      if (legacy.status === 401) {
        return {
          detected: true,
          confidence: 0.8,
          adapterType: 'unifi',
          reason: 'UniFi Network controller detected on port 8443 (authentication required).',
        };
      }
      return { detected: false, confidence: 0, adapterType: 'unifi', reason: `HTTP ${osRes.status}` };
    } catch (err) {
      return {
        detected: false,
        confidence: 0,
        adapterType: 'unifi',
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async connect(config: AdapterConfig): Promise<void> {
    this.config = config;
    this.site = config.site || 'default';
    const port = config.port || 443;
    this.isUnifiOs = port === 443;
    this.baseUrl = buildBaseUrl(config.host, port, config.useHttps !== false);
    this.cookieHeader = '';
  }

  async authenticate(config: AdapterConfig): Promise<{ authenticated: boolean; message?: string }> {
    await this.connect(config);
    if (config.apiToken) {
      this.cookieHeader = '';
      return { authenticated: true, message: 'Using UniFi API key.' };
    }

    const loginPath = this.isUnifiOs ? '/api/auth/login' : '/api/login';
    try {
      const res = await httpRequest({
        url: `${this.baseUrl}${loginPath}`,
        method: 'POST',
        body: { username: config.username ?? '', password: config.password ?? '' },
        timeoutMs: config.timeoutMs ?? 6000,
        tlsVerify: config.tlsVerify,
      });
      if (res.status >= 200 && res.status < 300 && res.cookies.length > 0) {
        this.cookieHeader = res.cookies.join('; ');
        return { authenticated: true, message: `Authenticated to UniFi site "${this.site}".` };
      }
      return { authenticated: false, message: `UniFi login failed (HTTP ${res.status}). Use a local read-only account.` };
    } catch (err) {
      return { authenticated: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = {};
    if (this.cookieHeader) h.Cookie = this.cookieHeader;
    if (this.config?.apiToken) h['X-API-KEY'] = this.config.apiToken;
    return h;
  }

  async getConnectedDevices(): Promise<RouterDiscoveredDevice[]> {
    const res = await httpRequest<{ data?: Array<Record<string, unknown>> }>({
      url: `${this.baseUrl}${this.apiPrefix()}/stat/sta`,
      headers: this.headers(),
      timeoutMs: this.config?.timeoutMs ?? 6000,
      tlsVerify: this.config?.tlsVerify,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`UniFi client list failed (HTTP ${res.status}).`);
    }
    const items = res.data?.data ?? [];
    return items.map((c) => ({
      hostname: typeof c.hostname === 'string' ? c.hostname : typeof c.name === 'string' ? c.name : undefined,
      ipAddress: typeof c.ip === 'string' ? c.ip : undefined,
      macAddress: normalizeMac(typeof c.mac === 'string' ? c.mac : null) ?? undefined,
      vendor: typeof c.oui === 'string' ? c.oui : undefined,
      signalDbm: typeof c.signal === 'number' ? c.signal : undefined,
      uploadBytes: typeof c.tx_bytes === 'number' ? c.tx_bytes : undefined,
      downloadBytes: typeof c.rx_bytes === 'number' ? c.rx_bytes : undefined,
      uploadRateBps: typeof c['tx_bytes-r'] === 'number' ? c['tx_bytes-r'] * 8 : undefined,
      downloadRateBps: typeof c['rx_bytes-r'] === 'number' ? c['rx_bytes-r'] * 8 : undefined,
      source: 'router:unifi' as const,
    }));
  }

  async getInterfaceStatistics(): Promise<RouterInterfaceStat[]> {
    const res = await httpRequest<{ data?: Array<Record<string, unknown>> }>({
      url: `${this.baseUrl}${this.apiPrefix()}/stat/device`,
      headers: this.headers(),
      timeoutMs: this.config?.timeoutMs ?? 6000,
      tlsVerify: this.config?.tlsVerify,
    });
    if (res.status < 200 || res.status >= 300) return [];
    const items = res.data?.data ?? [];
    return items.map((d) => ({
      name: typeof d.name === 'string' ? d.name : typeof d.model === 'string' ? d.model : 'UniFi Device',
      rxBytes: typeof d.rx_bytes === 'number' ? d.rx_bytes : 0,
      txBytes: typeof d.tx_bytes === 'number' ? d.tx_bytes : 0,
      status: d.state === 1 ? 'up' : 'down',
      source: 'router:unifi' as const,
    }));
  }

  async getDHCPLeases(): Promise<RouterDhcpLease[]> {
    const res = await httpRequest<{ data?: Array<Record<string, unknown>> }>({
      url: `${this.baseUrl}${this.apiPrefix()}/stat/sta`,
      headers: this.headers(),
      timeoutMs: this.config?.timeoutMs ?? 6000,
      tlsVerify: this.config?.tlsVerify,
    });
    const items = res.data?.data ?? [];
    return items
      .filter((c) => typeof c.ip === 'string' && typeof c.mac === 'string')
      .map((c) => ({
        ipAddress: String(c.ip),
        macAddress: normalizeMac(String(c.mac)) || String(c.mac),
        hostname: typeof c.hostname === 'string' ? c.hostname : undefined,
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
      signalStrength: true,
      notes: [
        'Supports UniFi OS (port 443) and standalone Network Controller (port 8443).',
        'Use a dedicated local Read-Only UniFi administrator account or API key.',
      ],
      unsupportedReasons: {
        dnsLogs: 'Standard UniFi Network API does not expose raw per-client DNS logs. Pair with Pi-hole/AdGuard Home or syslog.',
        dnsStatistics: 'Not exposed by the standard UniFi stat endpoints.',
      },
    };
  }

  async disconnect(): Promise<void> {
    this.cookieHeader = '';
    this.config = null;
  }
}
