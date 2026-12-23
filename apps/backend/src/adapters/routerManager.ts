import type { PrismaClient } from '@prisma/client';
import type {
  AdapterConfig,
  RouterAdapter,
  RouterAdapterType,
  RouterConnectionDTO,
  RouterDetectionResult,
  RouterDhcpLease,
  RouterDiscoveredDevice,
  RouterDnsStatistics,
  RouterInterfaceStat,
} from '@netscope/shared';
import { toRouterConnectionDTO } from '../database/serializers';
import type { SecretVault } from '../security/secrets';
import type { EventService } from '../events/eventBus';
import { SnmpAdapter } from './snmpAdapter';
import { MikrotikAdapter } from './mikrotikAdapter';
import { OpenWrtAdapter } from './openwrtAdapter';
import { UniFiAdapter } from './unifiAdapter';
import { TpLinkAdapter } from './tplinkAdapter';
import { OmadaAdapter } from './omadaAdapter';
import { GenericRestAdapter } from './genericRestAdapter';

export const ADAPTER_CATALOG: Array<{
  type: RouterAdapterType;
  displayName: string;
  defaultPort: number;
  defaultHttps: boolean;
  description: string;
  readOnlyHint: string;
}> = [
  {
    type: 'snmp',
    displayName: 'Generic SNMP (v3 / v2c)',
    defaultPort: 161,
    defaultHttps: false,
    description: 'Standard MIB-II read-only monitoring for enterprise, prosumer, and ISP routers.',
    readOnlyHint: 'Create a read-only SNMPv3 authPriv user (avoid public community strings).',
  },
  {
    type: 'mikrotik',
    displayName: 'MikroTik RouterOS',
    defaultPort: 443,
    defaultHttps: true,
    description: 'Official RouterOS v7+ REST API for ARP, DHCP leases, interfaces, queues, and DNS cache.',
    readOnlyHint: 'Create a dedicated read-only user group (read, rest-api, api).',
  },
  {
    type: 'openwrt',
    displayName: 'OpenWrt',
    defaultPort: 80,
    defaultHttps: false,
    description: 'Official OpenWrt ubus JSON-RPC API with optional nlbwmon per-device accounting.',
    readOnlyHint: 'Grant minimal read-only rpcd ACL permissions.',
  },
  {
    type: 'unifi',
    displayName: 'Ubiquiti UniFi',
    defaultPort: 443,
    defaultHttps: true,
    description: 'UniFi OS (443) or Network Controller (8443) client inventory, traffic, and RSSI.',
    readOnlyHint: 'Use a local View-Only administrator or API key.',
  },
  {
    type: 'tplink',
    displayName: 'TP-Link Router (Supported API)',
    defaultPort: 80,
    defaultHttps: false,
    description: 'Official/documented TP-Link read-only REST endpoints only (no login bypass).',
    readOnlyHint: 'Use Omada adapter for SDN gear or SNMP if unsupported.',
  },
  {
    type: 'omada',
    displayName: 'TP-Link Omada Controller',
    defaultPort: 8043,
    defaultHttps: true,
    description: 'Omada SDN Controller v5 API for active clients, per-device bytes, and RSSI.',
    readOnlyHint: 'Use a Viewer (read-only) Omada account.',
  },
  {
    type: 'generic-rest',
    displayName: 'Generic REST API',
    defaultPort: 80,
    defaultHttps: false,
    description: 'Configurable read-only JSON REST endpoints for custom routers or local bridges.',
    readOnlyHint: 'Provide read-only Bearer token or Basic auth credentials.',
  },
];

export function createAdapterInstance(type: RouterAdapterType): RouterAdapter {
  switch (type) {
    case 'snmp':
      return new SnmpAdapter();
    case 'mikrotik':
      return new MikrotikAdapter();
    case 'openwrt':
      return new OpenWrtAdapter();
    case 'unifi':
      return new UniFiAdapter();
    case 'tplink':
      return new TpLinkAdapter();
    case 'omada':
      return new OmadaAdapter();
    case 'generic-rest':
      return new GenericRestAdapter();
    default:
      throw new Error(`Unsupported router adapter type: ${type}`);
  }
}

export interface RouterSyncResult {
  connection: RouterConnectionDTO;
  devices: RouterDiscoveredDevice[];
  interfaces: RouterInterfaceStat[];
  dhcpLeases: RouterDhcpLease[];
  dnsStats: RouterDnsStatistics | null;
}

export class RouterManager {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly vault: SecretVault,
    private readonly events: EventService,
  ) {}

  async autoDetect(host: string): Promise<RouterDetectionResult[]> {
    const probes: Array<{ type: RouterAdapterType; opts?: Partial<AdapterConfig> }> = [
      { type: 'openwrt', opts: { port: 80, useHttps: false, timeoutMs: 1800 } },
      { type: 'mikrotik', opts: { port: 443, useHttps: true, timeoutMs: 1800, tlsVerify: false } },
      { type: 'unifi', opts: { port: 443, useHttps: true, timeoutMs: 1800, tlsVerify: false } },
      { type: 'omada', opts: { port: 8043, useHttps: true, timeoutMs: 1800, tlsVerify: false } },
      { type: 'tplink', opts: { port: 80, useHttps: false, timeoutMs: 1800 } },
      { type: 'snmp', opts: { port: 161, snmpVersion: 'v2c', snmpCommunity: 'public', timeoutMs: 1500 } },
    ];

    const results = await Promise.all(
      probes.map(async (p) => {
        try {
          const adapter = createAdapterInstance(p.type);
          return await adapter.detect(host, p.opts);
        } catch (err) {
          return {
            detected: false,
            confidence: 0,
            adapterType: p.type,
            reason: err instanceof Error ? err.message : String(err),
          };
        }
      }),
    );

    return results.sort((a, b) => Number(b.detected) - Number(a.detected) || b.confidence - a.confidence);
  }

  private buildAdapterConfig(row: {
    id: string;
    name: string;
    adapterType: string;
    host: string;
    port: number;
    username: string | null;
    credentialRef: string | null;
    tlsVerify: boolean;
    optionsJson: string;
  }): AdapterConfig {
    let options: Partial<AdapterConfig> = {};
    try {
      options = JSON.parse(row.optionsJson) as Partial<AdapterConfig>;
    } catch {
      options = {};
    }
    const secrets = this.vault.get<Record<string, string>>(row.credentialRef) ?? {};
    return {
      ...options,
      id: row.id,
      name: row.name,
      adapterType: row.adapterType as RouterAdapterType,
      host: row.host,
      port: row.port,
      username: row.username ?? undefined,
      tlsVerify: row.tlsVerify,
      password: secrets.password,
      apiToken: secrets.apiToken,
      snmpCommunity: secrets.snmpCommunity,
      snmpAuthKey: secrets.snmpAuthKey,
      snmpPrivKey: secrets.snmpPrivKey,
    };
  }

  async createConnection(
    networkProfileId: string,
    input: {
      name: string;
      adapterType: RouterAdapterType;
      host: string;
      port: number;
      username?: string;
      tlsVerify?: boolean;
      options?: Record<string, unknown>;
      secrets?: {
        password?: string;
        apiToken?: string;
        snmpCommunity?: string;
        snmpAuthKey?: string;
        snmpPrivKey?: string;
      };
    },
  ): Promise<RouterConnectionDTO> {
    const hasSecrets = Boolean(
      input.secrets &&
        Object.values(input.secrets).some((v) => typeof v === 'string' && v.length > 0),
    );
    const credentialRef = hasSecrets ? this.vault.put(input.secrets as Record<string, unknown>) : null;
    const adapter = createAdapterInstance(input.adapterType);
    const caps = adapter.getCapabilities();

    const row = await this.prisma.routerConnection.create({
      data: {
        networkProfileId,
        name: input.name,
        adapterType: input.adapterType,
        host: input.host,
        port: input.port,
        username: input.username ?? null,
        credentialRef,
        tlsVerify: input.tlsVerify ?? true,
        optionsJson: JSON.stringify(input.options ?? {}),
        capabilitiesJson: JSON.stringify(caps),
        status: 'disconnected',
        authStatus: 'unauthenticated',
      },
    });
    return toRouterConnectionDTO(row);
  }

  async deleteConnection(id: string): Promise<boolean> {
    const existing = await this.prisma.routerConnection.findUnique({ where: { id } });
    if (!existing) return false;
    this.vault.delete(existing.credentialRef);
    await this.prisma.routerConnection.delete({ where: { id } });
    return true;
  }

  async listConnections(networkProfileId: string): Promise<RouterConnectionDTO[]> {
    const rows = await this.prisma.routerConnection.findMany({
      where: { networkProfileId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toRouterConnectionDTO);
  }

  async syncConnection(id: string): Promise<RouterSyncResult> {
    const row = await this.prisma.routerConnection.findUnique({ where: { id } });
    if (!row) throw new Error('Router connection not found.');

    const cfg = this.buildAdapterConfig(row);
    const adapter = createAdapterInstance(cfg.adapterType);

    try {
      await adapter.connect(cfg);
      const auth = await adapter.authenticate(cfg);
      const caps = adapter.getCapabilities();

      if (!auth.authenticated) {
        const updated = await this.prisma.routerConnection.update({
          where: { id },
          data: {
            status: 'error',
            authStatus: 'failed',
            capabilitiesJson: JSON.stringify(caps),
            lastError: auth.message ?? 'Authentication failed.',
          },
        });
        await this.events.record({
          networkProfileId: row.networkProfileId,
          type: 'router_connection_failed',
          severity: 'warning',
          title: `Router Auth Failed: ${row.name}`,
          message: auth.message ?? 'Authentication failed.',
        });
        return {
          connection: toRouterConnectionDTO(updated),
          devices: [],
          interfaces: [],
          dhcpLeases: [],
          dnsStats: null,
        };
      }

      const [devices, interfaces, dhcpLeases, dnsStats] = await Promise.all([
        adapter.getConnectedDevices().catch(() => []),
        adapter.getInterfaceStatistics().catch(() => []),
        adapter.getDHCPLeases().catch(() => []),
        adapter.getDNSStatistics().catch(() => null),
      ]);

      const updated = await this.prisma.routerConnection.update({
        where: { id },
        data: {
          status: 'connected',
          authStatus: 'authenticated',
          capabilitiesJson: JSON.stringify(caps),
          lastSyncAt: new Date(),
          lastError: null,
        },
      });

      return {
        connection: toRouterConnectionDTO(updated),
        devices,
        interfaces,
        dhcpLeases,
        dnsStats,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const updated = await this.prisma.routerConnection.update({
        where: { id },
        data: {
          status: 'error',
          lastError: msg,
        },
      });
      await this.events.record({
        networkProfileId: row.networkProfileId,
        type: 'router_connection_failed',
        severity: 'warning',
        title: `Router Connection Failed: ${row.name}`,
        message: msg,
      });
      return {
        connection: toRouterConnectionDTO(updated),
        devices: [],
        interfaces: [],
        dhcpLeases: [],
        dnsStats: null,
      };
    } finally {
      await adapter.disconnect().catch(() => undefined);
    }
  }
}
