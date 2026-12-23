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
 * TP-Link consumer/SMB router supported local REST API adapter.
 * Uses only documented/official read-only status endpoints; NEVER attempts to bypass
 * router authentication or proprietary encrypted login protocols.
 */
export class TpLinkAdapter implements RouterAdapter {
  readonly type = 'tplink' as const;
  readonly displayName = 'TP-Link Router (Supported API)';

  private config: AdapterConfig | null = null;
  private baseUrl = '';
  private token = '';

  async detect(host: string, options?: Partial<AdapterConfig>): Promise<RouterDetectionResult> {
    const useHttps = options?.useHttps ?? false;
    const port = options?.port ?? (useHttps ? 443 : 80);
    const base = buildBaseUrl(host, port, useHttps);
    try {
      const res = await httpRequest({ url: `${base}/`, timeoutMs: options?.timeoutMs ?? 2500, tlsVerify: options?.tlsVerify });
      const isTpLink = /tp-?link|archer|deco|tplinkwifi/i.test(res.rawBody);
      if (isTpLink) {
        return {
          detected: true,
          confidence: 0.65,
          adapterType: 'tplink',
          reason: 'TP-Link web interface detected. Verify whether your model exposes a supported read-only REST endpoint or use Omada/SNMP.',
        };
      }
      return { detected: false, confidence: 0, adapterType: 'tplink', reason: 'No TP-Link signature found.' };
    } catch (err) {
      return {
        detected: false,
        confidence: 0,
        adapterType: 'tplink',
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async connect(config: AdapterConfig): Promise<void> {
    this.config = config;
    const useHttps = config.useHttps ?? false;
    const port = config.port || (useHttps ? 443 : 80);
    this.baseUrl = buildBaseUrl(config.host, port, useHttps, config.basePath ?? '');
    this.token = config.apiToken ?? '';
  }

  async authenticate(config: AdapterConfig): Promise<{ authenticated: boolean; message?: string }> {
    await this.connect(config);
    const endpoint = config.endpoints?.devices || '/api/v1/clients';
    try {
      const res = await httpRequest({
        url: `${this.baseUrl}${endpoint}`,
        headers: this.token ? { Authorization: `Bearer ${this.token}` } : undefined,
        timeoutMs: config.timeoutMs ?? 5000,
        tlsVerify: config.tlsVerify,
      });
      if (res.status >= 200 && res.status < 300) {
        return { authenticated: true, message: 'TP-Link supported read-only API endpoint responded.' };
      }
      return {
        authenticated: false,
        message: `HTTP ${res.status}. Many consumer TP-Link Archer/Deco models do not offer an official read-only REST API; try Omada Controller (for EAP/ER models) or Generic SNMP.`,
      };
    } catch (err) {
      return {
        authenticated: false,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async getConnectedDevices(): Promise<RouterDiscoveredDevice[]> {
    const endpoint = this.config?.endpoints?.devices || '/api/v1/clients';
    const res = await httpRequest<{ clients?: Array<Record<string, unknown>>; data?: Array<Record<string, unknown>> }>({
      url: `${this.baseUrl}${endpoint}`,
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : undefined,
      timeoutMs: this.config?.timeoutMs ?? 5000,
      tlsVerify: this.config?.tlsVerify,
    });
    const list = res.data?.clients ?? res.data?.data ?? [];
    return list.map((c) => ({
      hostname: typeof c.hostname === 'string' ? c.hostname : typeof c.name === 'string' ? c.name : undefined,
      ipAddress: typeof c.ip === 'string' ? c.ip : typeof c.ipAddress === 'string' ? c.ipAddress : undefined,
      macAddress: normalizeMac(typeof c.mac === 'string' ? c.mac : null) ?? undefined,
      uploadBytes: typeof c.txBytes === 'number' ? c.txBytes : undefined,
      downloadBytes: typeof c.rxBytes === 'number' ? c.rxBytes : undefined,
      source: 'router:tplink' as const,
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
      perDeviceTraffic: false,
      dnsLogs: false,
      dnsStatistics: false,
      signalStrength: false,
      notes: [
        'Supports only TP-Link firmware exposing an official/documented read-only JSON endpoint.',
        'NetScope will NOT bypass encrypted consumer web logins (stok/AES web UI scraping).',
        'For TP-Link Omada gear, select the TP-Link Omada Controller adapter instead.',
      ],
      unsupportedReasons: {
        dhcpLeases: 'Not exposed across standard consumer TP-Link APIs.',
        interfaceStatistics: 'Use SNMP if supported by your TP-Link model.',
        perDeviceTraffic: 'Requires Omada Controller or NetFlow/sFlow export.',
        dnsLogs: 'Consumer TP-Link firmware does not expose DNS query logs.',
        dnsStatistics: 'Consumer TP-Link firmware does not expose DNS query statistics.',
        signalStrength: 'Requires Omada Controller or vendor-specific API.',
      },
    };
  }

  async disconnect(): Promise<void> {
    this.token = '';
    this.config = null;
  }
}
