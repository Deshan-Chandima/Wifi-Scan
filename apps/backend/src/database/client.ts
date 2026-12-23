import { PrismaClient } from '@prisma/client';
import type { AlertThresholds, DnsConnectorConfig, MonitoringConfigDTO } from '@netscope/shared';

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  highBandwidthMbps: 100,
  alertOnNewDevice: true,
  alertOnUnknownDevice: true,
  alertOnDeviceDisconnect: false,
  alertOnNetworkChange: true,
  alertOnRouterFailure: true,
};

let prismaInstance: PrismaClient | null = null;

export function getPrisma(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient({
      datasources: process.env.DATABASE_URL ? { db: { url: process.env.DATABASE_URL } } : undefined,
      log: ['error', 'warn'],
    });
  }
  return prismaInstance;
}

export async function disconnectPrisma(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }
}

export async function ensureDefaultMonitoringConfig(prisma: PrismaClient): Promise<MonitoringConfigDTO> {
  const row = await prisma.monitoringConfiguration.upsert({
    where: { id: 'default' },
    create: {
      id: 'default',
      alertThresholdsJson: JSON.stringify(DEFAULT_ALERT_THRESHOLDS),
      dnsConnectorsJson: '[]',
    },
    update: {},
  });

  return mapConfigRow(row);
}

export function mapConfigRow(row: {
  selectedInterfaceName: string | null;
  discoveryIntervalSec: number;
  routerPollIntervalSec: number;
  pingTimeoutMs: number;
  offlineGraceScans: number;
  maxConcurrentPings: number;
  enableIcmpScan: boolean;
  enableMdnsDiscovery: boolean;
  flowCollectorEnabled: boolean;
  netflowPort: number;
  sflowPort: number;
  dnsSyslogEnabled: boolean;
  dnsSyslogPort: number;
  dnsConnectorsJson: string;
  retentionDays: number;
  alertThresholdsJson: string;
  autoStart: boolean;
  minimizeToTray: boolean;
  demoModeEnabled: boolean;
  authorizedAcknowledged: boolean;
}): MonitoringConfigDTO {
  let alertThresholds: AlertThresholds = { ...DEFAULT_ALERT_THRESHOLDS };
  try {
    alertThresholds = {
      ...DEFAULT_ALERT_THRESHOLDS,
      ...(JSON.parse(row.alertThresholdsJson) as Partial<AlertThresholds>),
    };
  } catch {
    // keep defaults
  }

  let dnsConnectors: DnsConnectorConfig[] = [];
  try {
    dnsConnectors = JSON.parse(row.dnsConnectorsJson) as DnsConnectorConfig[];
  } catch {
    dnsConnectors = [];
  }

  return {
    selectedInterfaceName: row.selectedInterfaceName,
    discoveryIntervalSec: row.discoveryIntervalSec,
    routerPollIntervalSec: row.routerPollIntervalSec,
    pingTimeoutMs: row.pingTimeoutMs,
    offlineGraceScans: row.offlineGraceScans,
    maxConcurrentPings: row.maxConcurrentPings,
    enableIcmpScan: row.enableIcmpScan,
    enableMdnsDiscovery: row.enableMdnsDiscovery,
    flowCollectorEnabled: row.flowCollectorEnabled,
    netflowPort: row.netflowPort,
    sflowPort: row.sflowPort,
    dnsSyslogEnabled: row.dnsSyslogEnabled,
    dnsSyslogPort: row.dnsSyslogPort,
    dnsConnectors,
    retentionDays: row.retentionDays,
    alertThresholds,
    autoStart: row.autoStart,
    minimizeToTray: row.minimizeToTray,
    demoModeEnabled: row.demoModeEnabled,
    authorizedAcknowledged: row.authorizedAcknowledged,
  };
}

export async function runRetentionCleanup(prisma: PrismaClient, retentionDays: number): Promise<{
  deletedObservations: number;
  deletedTraffic: number;
  deletedDns: number;
  deletedEvents: number;
  deletedAlerts: number;
}> {
  const days = Math.max(1, Math.min(365, retentionDays));
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const [obs, traffic, dns, events, alerts] = await prisma.$transaction([
    prisma.deviceObservation.deleteMany({ where: { observedAt: { lt: cutoff } } }),
    prisma.trafficMeasurement.deleteMany({ where: { recordedAt: { lt: cutoff } } }),
    prisma.dNSActivity.deleteMany({ where: { queriedAt: { lt: cutoff } } }),
    prisma.networkEvent.deleteMany({ where: { occurredAt: { lt: cutoff } } }),
    prisma.alert.deleteMany({ where: { createdAt: { lt: cutoff }, acknowledged: true } }),
  ]);

  return {
    deletedObservations: obs.count,
    deletedTraffic: traffic.count,
    deletedDns: dns.count,
    deletedEvents: events.count,
    deletedAlerts: alerts.count,
  };
}
