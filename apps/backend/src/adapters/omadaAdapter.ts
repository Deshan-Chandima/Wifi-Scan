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
 * TP-Link Omada SDN Controller official API adapter (read-only).
 */
export class OmadaAdapter implements RouterAdapter {
  readonly type = 'omada' as const;
  readonly displayName = 'TP-Link Omada Controller';

  private config: AdapterConfig | null = null;
  private baseUrl = '';
  private token = '';
  private omadacId = '';
  private site = 'Default';

  async detect(host: string, options?: Partial<AdapterConfig>): Promise<RouterDetectionResult> {
    const port = options?.port ?? 8043;
    const base = buildBaseUrl(host, port, options?.useHttps !== false);
    try {
      const res = await httpRequest<{ errorCode?: number; result?: { omadacId?: string; controllerVer?: string } }>({
        url: `${base}/api/info`,
        timeoutMs: options?.timeoutMs ?? 2500,
        tlsVerify: options?.tlsVerify,
      });
      if (res.status === 200 && res.data?.result?.omadacId) {
        return {
          detected: true,
          confidence: 0.96,
          adapterType: 'omada',
          model: 'Omada SDN Controller',
          firmwareVersion: res.data.result.controllerVer,
          reason: `Omada controller detected (${res.data.result.omadacId.slice(0, 8)}…).`,
        };
      }
      return { detected: false, confidence: 0, adapterType: 'omada', reason: `HTTP ${res.status}` };
    } catch (err) {
      return {
        detected: false,
        confidence: 0,
        adapterType: 'omada',
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async connect(config: AdapterConfig): Promise<void> {
    this.config = config;
    this.site = config.site || 'Default';
    this.baseUrl = buildBaseUrl(config.host, config.port || 8043, config.useHttps !== false);
    this.token = '';
    this.omadacId = '';
  }

  async authenticate(config: AdapterConfig): Promise<{ authenticated: boolean; message?: string }> {
    await this.connect(config);
    try {
      const info = await httpRequest<{ result?: { omadacId?: string } }>({
        url: `${this.baseUrl}/api/info`,
        timeoutMs: config.timeoutMs ?? 5000,
        tlsVerify: config.tlsVerify,
      });
      this.omadacId = info.data?.result?.omadacId ?? '';
      if (!this.omadacId) {
        return { authenticated: false, message: 'Could not retrieve Omada controller ID from /api/info.' };
      }

      const login = await httpRequest<{ errorCode?: number; msg?: string; result?: { token?: string } }>({
        url: `${this.baseUrl}/${this.omadacId}/api/v2/login`,
        method: 'POST',
        body: { username: config.username ?? '', password: config.password ?? '' },
        timeoutMs: config.timeoutMs ?? 6000,
        tlsVerify: config.tlsVerify,
      });

      if (login.data?.errorCode === 0 && login.data.result?.token) {
        this.token = login.data.result.token;
        return { authenticated: true, message: 'Authenticated to TP-Link Omada SDN Controller.' };
      }
      return {
        authenticated: false,
        message: login.data?.msg || `Omada login failed (HTTP ${login.status}).`,
      };
    } catch (err) {
      return { authenticated: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  async getConnectedDevices(): Promise<RouterDiscoveredDevice[]> {
    if (!this.omadacId || !this.token) throw new Error('Omada controller not authenticated.');
    const res = await httpRequest<{
      errorCode?: number;
      result?: { data?: Array<Record<string, unknown>> };
    }>({
      url: `${this.baseUrl}/${this.omadacId}/api/v2/sites/${encodeURIComponent(this.site)}/clients?currentPage=1&currentPageSize=200&filters.active=true`,
      headers: { 'Csrf-Token': this.token },
      timeoutMs: this.config?.timeoutMs ?? 6000,
      tlsVerify: this.config?.tlsVerify,
    });
    const rows = res.data?.result?.data ?? [];
    return rows.map((c) => ({
      hostname: typeof c.name === 'string' ? c.name : typeof c.hostName === 'string' ? c.hostName : undefined,
      ipAddress: typeof c.ip === 'string' ? c.ip : undefined,
      macAddress: normalizeMac(typeof c.mac === 'string' ? c.mac : null) ?? undefined,
      vendor: typeof c.vendor === 'string' ? c.vendor : undefined,
      signalDbm: typeof c.rssi === 'number' ? c.rssi : undefined,
      uploadBytes: typeof c.trafficUp === 'number' ? c.trafficUp : undefined,
      downloadBytes: typeof c.trafficDown === 'number' ? c.trafficDown : undefined,
      source: 'router:omada' as const,
    }));
  }

  async getInterfaceStatistics(): Promise<RouterInterfaceStat[]> {
    return [];
  }

  async getDHCPLeases(): Promise<RouterDhcpLease[]> {
    return [];
  }

  async getDNSStatistics(): Promise<RouterDnsStatistics | null> {
    return null;
  }

  getCapabilities(): RouterCapabilities {
    return {
      deviceInventory: true,
      dhcpLeases: false,
      interfaceStatistics: false,
      perDeviceTraffic: true,
      dnsLogs: false,
      dnsStatistics: false,
      signalStrength: true,
      notes: [
        'Connects to TP-Link Omada SDN Controller v5 API (read-only viewer account recommended).',
        'Set Site to the exact Omada site ID or name.',
      ],
      unsupportedReasons: {
        dhcpLeases: 'Omada client list does not include DHCP expiration leases.',
        interfaceStatistics: 'Use SNMP on Omada gateways/switches for per-port counters.',
        dnsLogs: 'Omada controller API does not expose per-client DNS logs.',
        dnsStatistics: 'Not exposed via controller v2 client endpoint.',
      },
    };
  }

  async disconnect(): Promise<void> {
    this.token = '';
    this.omadacId = '';
    this.config = null;
  }
}
