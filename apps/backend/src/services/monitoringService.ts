import type { PrismaClient } from '@prisma/client';
import type { DashboardSummaryDTO, NetworkProfileDTO, SystemStatusDTO } from '@netscope/shared';
import { ensureDefaultMonitoringConfig, runRetentionCleanup } from '../database/client';
import { bigIntToNumber, toNetworkEventDTO } from '../database/serializers';
import { NetworkDetector } from '../discovery/networkDetector';
import { DiscoveryEngine } from '../discovery/discoveryEngine';
import { checkPythonAgent, detectElevation, detectNpcapLocal } from '../discovery/systemCheck';
import { RouterManager } from '../adapters/routerManager';
import { FlowCollector } from '../monitoring/flowCollector';
import { TrafficEngine } from '../analytics/trafficEngine';
import { DnsEngine } from '../analytics/dnsEngine';
import { DnsSyslogListener } from '../analytics/dnsSyslog';
import type { EventService } from '../events/eventBus';
import type { SecretVault } from '../security/secrets';
import type { BackendConfig } from '../config';
import { buildDemoDashboard } from './demoData';

export class MonitoringService {
  public readonly networkDetector: NetworkDetector;
  public readonly discoveryEngine: DiscoveryEngine;
  public readonly routerManager: RouterManager;
  public readonly trafficEngine: TrafficEngine;
  public readonly dnsEngine: DnsEngine;
  public readonly flowCollector: FlowCollector;
  public readonly dnsSyslogListener: DnsSyslogListener;

  private running = false;
  private scanning = false;
  private startedAt = Date.now();
  private activeProfile: NetworkProfileDTO | null = null;
  private discoveryTimer: NodeJS.Timeout | null = null;
  private routerTimer: NodeJS.Timeout | null = null;
  private retentionTimer: NodeJS.Timeout | null = null;
  private currentAbort: AbortController | null = null;
  private isElevated = false;
  private pythonStatusCache: SystemStatusDTO['pythonAgent'] = {
    available: false,
    version: null,
    scapyAvailable: false,
    message: 'Checking Python agent...',
  };

  constructor(
    private readonly prisma: PrismaClient,
    private readonly events: EventService,
    private readonly vault: SecretVault,
    private readonly config: BackendConfig,
  ) {
    this.networkDetector = new NetworkDetector(prisma, events);
    this.discoveryEngine = new DiscoveryEngine(prisma, events);
    this.routerManager = new RouterManager(prisma, vault, events);
    this.trafficEngine = new TrafficEngine(prisma, events);
    this.dnsEngine = new DnsEngine(prisma, vault);

    this.flowCollector = new FlowCollector((records) => {
      this.trafficEngine.bufferFlowRecords(records, this.activeProfile?.subnetCidr);
    });

    this.dnsSyslogListener = new DnsSyslogListener((entry) => {
      if (this.activeProfile) {
        this.dnsEngine.ingestEntries(this.activeProfile.id, [entry]).catch(() => undefined);
      }
    });
  }

  async initialize(): Promise<void> {
    await ensureDefaultMonitoringConfig(this.prisma);
    this.isElevated = await detectElevation();
    this.pythonStatusCache = await checkPythonAgent(this.config.networkAgentDir);

    const cfg = await ensureDefaultMonitoringConfig(this.prisma);
    const synced = await this.networkDetector.syncInterfacesAndActiveProfile(cfg.selectedInterfaceName);
    this.activeProfile = synced.activeProfile;

    await runRetentionCleanup(this.prisma, cfg.retentionDays).catch(() => undefined);
  }

  getActiveProfile(): NetworkProfileDTO | null {
    return this.activeProfile;
  }

  isRunning(): boolean {
    return this.running;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const cfg = await ensureDefaultMonitoringConfig(this.prisma);

    if (cfg.flowCollectorEnabled) {
      await this.flowCollector.start(cfg.netflowPort, cfg.sflowPort);
    }
    if (cfg.dnsSyslogEnabled) {
      await this.dnsSyslogListener.start(cfg.dnsSyslogPort);
    }

    await this.events.record({
      networkProfileId: this.activeProfile?.id ?? null,
      type: 'monitoring_started',
      severity: 'info',
      title: 'Monitoring Started',
      message: `NetScope monitoring active on ${this.activeProfile?.name ?? 'current host'}.`,
    });

    // Run initial discovery asynchronously without blocking caller
    this.triggerScan().catch(() => undefined);

    this.discoveryTimer = setInterval(() => {
      if (this.running && !this.scanning) {
        this.triggerScan().catch(() => undefined);
      }
    }, Math.max(15, cfg.discoveryIntervalSec) * 1000);

    this.routerTimer = setInterval(() => {
      if (this.running) {
        this.pollRoutersAndCollectors().catch(() => undefined);
      }
    }, Math.max(10, cfg.routerPollIntervalSec) * 1000);

    this.retentionTimer = setInterval(() => {
      ensureDefaultMonitoringConfig(this.prisma)
        .then((c) => runRetentionCleanup(this.prisma, c.retentionDays))
        .catch(() => undefined);
    }, 6 * 60 * 60 * 1000);

    this.emitStatus();
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    this.currentAbort?.abort();
    this.currentAbort = null;

    if (this.discoveryTimer) clearInterval(this.discoveryTimer);
    if (this.routerTimer) clearInterval(this.routerTimer);
    if (this.retentionTimer) clearInterval(this.retentionTimer);
    this.discoveryTimer = null;
    this.routerTimer = null;
    this.retentionTimer = null;

    await this.flowCollector.stop();
    await this.dnsSyslogListener.stop();

    await this.events.record({
      networkProfileId: this.activeProfile?.id ?? null,
      type: 'monitoring_stopped',
      severity: 'info',
      title: 'Monitoring Stopped',
      message: 'Background discovery and polling have been paused by administrator.',
    });

    this.emitStatus();
  }

  async applyConfiguration(): Promise<void> {
    const cfg = await ensureDefaultMonitoringConfig(this.prisma);
    const synced = await this.networkDetector.syncInterfacesAndActiveProfile(cfg.selectedInterfaceName);
    this.activeProfile = synced.activeProfile;

    if (this.running) {
      if (cfg.flowCollectorEnabled) {
        await this.flowCollector.start(cfg.netflowPort, cfg.sflowPort);
      } else {
        await this.flowCollector.stop();
      }
      if (cfg.dnsSyslogEnabled) {
        await this.dnsSyslogListener.start(cfg.dnsSyslogPort);
      } else {
        await this.dnsSyslogListener.stop();
      }
      if (this.discoveryTimer) clearInterval(this.discoveryTimer);
      this.discoveryTimer = setInterval(() => {
        if (this.running && !this.scanning) {
          this.triggerScan().catch(() => undefined);
        }
      }, Math.max(15, cfg.discoveryIntervalSec) * 1000);
    }

    this.emitStatus();
  }

  async triggerScan(): Promise<{ started: boolean; discoveredCount?: number; durationMs?: number }> {
    if (this.scanning) return { started: false };
    this.scanning = true;
    this.currentAbort = new AbortController();
    this.emitStatus();

    try {
      const cfg = await ensureDefaultMonitoringConfig(this.prisma);
      const synced = await this.networkDetector.syncInterfacesAndActiveProfile(cfg.selectedInterfaceName);
      this.activeProfile = synced.activeProfile;

      if (!this.activeProfile) {
        return { started: true, discoveredCount: 0, durationMs: 0 };
      }

      // Optional quick router enrichment before inventory merge
      const connections = await this.routerManager.listConnections(this.activeProfile.id);
      const routerDevices = [];
      const dhcpLeases = [];
      for (const conn of connections) {
        if (this.currentAbort.signal.aborted) break;
        const sync = await this.routerManager.syncConnection(conn.id).catch(() => null);
        if (sync) {
          routerDevices.push(...sync.devices);
          dhcpLeases.push(...sync.dhcpLeases);
          await this.trafficEngine.recordRouterStats(this.activeProfile, sync.devices, sync.interfaces);
          if (sync.dnsStats?.entries.length) {
            await this.dnsEngine.ingestEntries(this.activeProfile.id, sync.dnsStats.entries);
          }
        }
      }

      const result = await this.discoveryEngine.runScan(this.activeProfile, {
        enableIcmpScan: cfg.enableIcmpScan,
        enableMdnsDiscovery: cfg.enableMdnsDiscovery,
        pingTimeoutMs: cfg.pingTimeoutMs,
        maxConcurrentPings: cfg.maxConcurrentPings,
        offlineGraceScans: cfg.offlineGraceScans,
        signal: this.currentAbort.signal,
        routerDevices,
        dhcpLeases,
      });

      this.events.emit('discovery:updated', {
        profileId: this.activeProfile.id,
        onlineCount: result.onlineCount,
        totalCount: result.devices.length,
        durationMs: result.durationMs,
        sourcesUsed: result.sourcesUsed,
      });

      return { started: true, discoveredCount: result.discoveredCount, durationMs: result.durationMs };
    } finally {
      this.scanning = false;
      this.currentAbort = null;
      this.emitStatus();
    }
  }

  cancelScan(): void {
    this.currentAbort?.abort();
  }

  private async pollRoutersAndCollectors(): Promise<void> {
    if (!this.activeProfile) return;
    const cfg = await ensureDefaultMonitoringConfig(this.prisma);

    // Flush buffered NetFlow/IPFIX/sFlow counters
    await this.trafficEngine.flushFlows(this.activeProfile, cfg.routerPollIntervalSec);

    // Poll configured DNS connectors
    for (const connector of cfg.dnsConnectors) {
      if (!connector.enabled) continue;
      const res = await this.dnsEngine.pollConnector(this.activeProfile, connector);
      if (res.error) {
        await this.events.record({
          networkProfileId: this.activeProfile.id,
          type: 'dns_connector_error',
          severity: 'warning',
          title: `DNS Connector Error: ${connector.name}`,
          message: res.error,
        });
      }
    }

    // Poll router adapters for live traffic
    const connections = await this.routerManager.listConnections(this.activeProfile.id);
    for (const conn of connections) {
      const sync = await this.routerManager.syncConnection(conn.id).catch(() => null);
      if (sync && sync.connection.status === 'connected') {
        await this.trafficEngine.recordRouterStats(this.activeProfile, sync.devices, sync.interfaces);
        if (sync.dnsStats?.entries.length) {
          await this.dnsEngine.ingestEntries(this.activeProfile.id, sync.dnsStats.entries);
        }
      }
    }

    this.events.emit('metrics:tick', {
      profileId: this.activeProfile.id,
      timestamp: new Date().toISOString(),
    });
  }

  async getSystemStatus(): Promise<SystemStatusDTO> {
    const cfg = await ensureDefaultMonitoringConfig(this.prisma);
    const npcap = detectNpcapLocal();
    const trafficCap = this.activeProfile
      ? await this.trafficEngine.getCapabilitySummary(this.activeProfile.id)
      : {
          perDeviceAvailable: false,
          gatewayAvailable: false,
          activeSources: [],
          limitationMessage: 'No active network profile detected yet.',
        };
    const dnsCap = this.activeProfile
      ? await this.dnsEngine.getCapabilitySummary(this.activeProfile.id)
      : {
          available: false,
          activeSources: [],
          limitationMessage: 'No active network profile detected yet.',
        };

    return {
      monitoringRunning: this.running,
      scanningInProgress: this.scanning,
      activeNetwork: this.activeProfile,
      demoMode: cfg.demoModeEnabled,
      npcap,
      pythonAgent: this.pythonStatusCache,
      collectors: {
        netflowActive: this.flowCollector.netflowActive,
        netflowPort: this.flowCollector.netflowPort,
        sflowActive: this.flowCollector.sflowActive,
        sflowPort: this.flowCollector.sflowPort,
        dnsSyslogActive: this.dnsSyslogListener.active,
        dnsSyslogPort: this.dnsSyslogListener.port,
      },
      trafficCapability: trafficCap,
      dnsCapability: dnsCap,
      backendVersion: this.config.version,
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
      isElevated: this.isElevated,
    };
  }

  async getDashboardSummary(): Promise<DashboardSummaryDTO> {
    const cfg = await ensureDefaultMonitoringConfig(this.prisma);
    if (cfg.demoModeEnabled) {
      return buildDemoDashboard();
    }

    const profile = this.activeProfile;
    if (!profile) {
      return {
        activeNetwork: null,
        totalDevices: 0,
        activeDevices: 0,
        unknownDevices: 0,
        totalDownloadBytes: null,
        totalUploadBytes: null,
        currentDownloadRateBps: null,
        currentUploadRateBps: null,
        trafficSource: 'unavailable',
        perDeviceTrafficAvailable: false,
        dnsQueriesLast24h: 0,
        dnsAvailable: false,
        unreadAlerts: await this.prisma.alert.count({ where: { acknowledged: false } }),
        liveSeries: [],
        dailyUsage: [],
        topDevices: [],
        latestEvents: (
          await this.prisma.networkEvent.findMany({ orderBy: { occurredAt: 'desc' }, take: 8 })
        ).map(toNetworkEventDTO),
        demoMode: false,
      };
    }

    const [devices, trafficCap, liveSeries, dailyUsage, deviceTotals, dnsCount, unreadAlerts, events] =
      await Promise.all([
        this.prisma.device.findMany({ where: { networkProfileId: profile.id } }),
        this.trafficEngine.getCapabilitySummary(profile.id),
        this.trafficEngine.getSeries(profile.id, { range: 'live' }),
        this.trafficEngine.getSeries(profile.id, { range: 'daily' }),
        this.trafficEngine.getDeviceTotalsMap(profile.id),
        this.prisma.dNSActivity.count({
          where: {
            networkProfileId: profile.id,
            queriedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
          },
        }),
        this.prisma.alert.count({
          where: { acknowledged: false, OR: [{ networkProfileId: profile.id }, { networkProfileId: null }] },
        }),
        this.prisma.networkEvent.findMany({
          where: { OR: [{ networkProfileId: profile.id }, { networkProfileId: null }] },
          orderBy: { occurredAt: 'desc' },
          take: 8,
        }),
      ]);

    const hasTraffic = trafficCap.perDeviceAvailable || trafficCap.gatewayAvailable;
    const latestPoint = liveSeries.length > 0 ? liveSeries[liveSeries.length - 1] : null;
    const totalDown = hasTraffic
      ? liveSeries.reduce((s, p) => s + p.downloadBytes, 0)
      : null;
    const totalUp = hasTraffic
      ? liveSeries.reduce((s, p) => s + p.uploadBytes, 0)
      : null;

    const topDevices = trafficCap.perDeviceAvailable
      ? devices
          .map((d) => {
            const t = deviceTotals.get(d.id);
            if (!t) return null;
            return {
              deviceId: d.id,
              name: d.customLabel || d.hostname || d.ipAddress || d.macAddress || 'Unknown',
              ipAddress: d.ipAddress,
              uploadBytes: bigIntToNumber(t.uploadBytes),
              downloadBytes: bigIntToNumber(t.downloadBytes),
              totalBytes: bigIntToNumber(t.uploadBytes) + bigIntToNumber(t.downloadBytes),
              source: t.source,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
          .sort((a, b) => b.totalBytes - a.totalBytes)
          .slice(0, 6)
      : [];

    return {
      activeNetwork: profile,
      totalDevices: devices.length,
      activeDevices: devices.filter((d) => d.status === 'online').length,
      unknownDevices: devices.filter((d) => !d.isKnown).length,
      totalDownloadBytes: totalDown,
      totalUploadBytes: totalUp,
      currentDownloadRateBps: latestPoint ? latestPoint.downloadRateBps : null,
      currentUploadRateBps: latestPoint ? latestPoint.uploadRateBps : null,
      trafficSource: trafficCap.activeSources[0] ?? 'unavailable',
      perDeviceTrafficAvailable: trafficCap.perDeviceAvailable,
      dnsQueriesLast24h: dnsCount,
      dnsAvailable: dnsCount > 0,
      unreadAlerts,
      liveSeries,
      dailyUsage,
      topDevices,
      latestEvents: events.map(toNetworkEventDTO),
      demoMode: false,
    };
  }

  private emitStatus(): void {
    this.getSystemStatus()
      .then((status) => this.events.emit('system:status', status))
      .catch(() => undefined);
  }
}
