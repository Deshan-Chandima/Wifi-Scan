import { Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { MonitoringService } from '../services/monitoringService';
import {
  DEFAULT_ALERT_THRESHOLDS,
  ensureDefaultMonitoringConfig,
  mapConfigRow,
  runRetentionCleanup,
} from '../database/client';
import {
  toAlertDTO,
  toDeviceDTO,
  toNetworkEventDTO,
  toNetworkInterfaceDTO,
  toNetworkProfileDTO,
} from '../database/serializers';
import { ADAPTER_CATALOG } from '../adapters/routerManager';
import type { SecretVault } from '../security/secrets';
import {
  buildDemoAlerts,
  buildDemoDailyUsage,
  buildDemoDevices,
  buildDemoDns,
  buildDemoEvents,
  buildDemoTrafficSeries,
  DEMO_NETWORK,
} from '../services/demoData';

const DeviceUpdateSchema = z.object({
  customLabel: z.string().max(120).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  isKnown: z.boolean().optional(),
  deviceType: z
    .enum([
      'router',
      'computer',
      'phone',
      'tablet',
      'tv',
      'iot',
      'printer',
      'camera',
      'console',
      'server',
      'nas',
      'ap',
      'unknown',
    ])
    .optional(),
});

const RouterCreateSchema = z.object({
  name: z.string().min(1).max(100),
  adapterType: z.enum(['snmp', 'mikrotik', 'openwrt', 'unifi', 'tplink', 'omada', 'generic-rest']),
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535),
  username: z.string().max(120).optional(),
  tlsVerify: z.boolean().optional(),
  options: z.record(z.unknown()).optional(),
  secrets: z
    .object({
      password: z.string().optional(),
      apiToken: z.string().optional(),
      snmpCommunity: z.string().optional(),
      snmpAuthKey: z.string().optional(),
      snmpPrivKey: z.string().optional(),
    })
    .optional(),
});

const ConfigUpdateSchema = z.object({
  selectedInterfaceName: z.string().nullable().optional(),
  discoveryIntervalSec: z.number().int().min(15).max(3600).optional(),
  routerPollIntervalSec: z.number().int().min(5).max(600).optional(),
  pingTimeoutMs: z.number().int().min(200).max(5000).optional(),
  offlineGraceScans: z.number().int().min(2).max(20).optional(),
  maxConcurrentPings: z.number().int().min(4).max(64).optional(),
  enableIcmpScan: z.boolean().optional(),
  enableMdnsDiscovery: z.boolean().optional(),
  flowCollectorEnabled: z.boolean().optional(),
  netflowPort: z.number().int().min(1024).max(65535).optional(),
  sflowPort: z.number().int().min(1024).max(65535).optional(),
  dnsSyslogEnabled: z.boolean().optional(),
  dnsSyslogPort: z.number().int().min(1024).max(65535).optional(),
  retentionDays: z.number().int().min(1).max(365).optional(),
  alertThresholds: z
    .object({
      highBandwidthMbps: z.number().min(1).max(100000).optional(),
      alertOnNewDevice: z.boolean().optional(),
      alertOnUnknownDevice: z.boolean().optional(),
      alertOnDeviceDisconnect: z.boolean().optional(),
      alertOnNetworkChange: z.boolean().optional(),
      alertOnRouterFailure: z.boolean().optional(),
    })
    .optional(),
  autoStart: z.boolean().optional(),
  minimizeToTray: z.boolean().optional(),
  demoModeEnabled: z.boolean().optional(),
  authorizedAcknowledged: z.boolean().optional(),
});

const DnsConnectorSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(100),
  type: z.enum(['pihole', 'adguard', 'logfile', 'syslog']),
  enabled: z.boolean(),
  url: z.string().max(300).optional(),
  username: z.string().max(120).optional(),
  password: z.string().max(300).optional(),
  apiToken: z.string().max(300).optional(),
  logPath: z.string().max(500).optional(),
});

export function createApiRouter(
  prisma: PrismaClient,
  monitoring: MonitoringService,
  vault: SecretVault,
): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'netscope-backend', timestamp: new Date().toISOString() });
  });

  router.get('/status', async (_req, res, next) => {
    try {
      res.json(await monitoring.getSystemStatus());
    } catch (err) {
      next(err);
    }
  });

  router.get('/dashboard', async (_req, res, next) => {
    try {
      res.json(await monitoring.getDashboardSummary());
    } catch (err) {
      next(err);
    }
  });

  // Monitoring controls
  router.post('/monitoring/start', async (_req, res, next) => {
    try {
      await monitoring.start();
      res.json(await monitoring.getSystemStatus());
    } catch (err) {
      next(err);
    }
  });

  router.post('/monitoring/stop', async (_req, res, next) => {
    try {
      await monitoring.stop();
      res.json(await monitoring.getSystemStatus());
    } catch (err) {
      next(err);
    }
  });

  router.post('/discovery/scan', async (_req, res, next) => {
    try {
      const result = await monitoring.triggerScan();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/discovery/cancel', (_req, res) => {
    monitoring.cancelScan();
    res.json({ cancelled: true });
  });

  // Networks & interfaces
  router.get('/networks', async (_req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      if (cfg.demoModeEnabled) {
        res.json([DEMO_NETWORK]);
        return;
      }
      const rows = await prisma.networkProfile.findMany({ orderBy: { lastSeenAt: 'desc' } });
      res.json(rows.map(toNetworkProfileDTO));
    } catch (err) {
      next(err);
    }
  });

  router.get('/interfaces', async (_req, res, next) => {
    try {
      const rows = await prisma.networkInterface.findMany({ orderBy: [{ isWifi: 'desc' }, { name: 'asc' }] });
      res.json(rows.map(toNetworkInterfaceDTO));
    } catch (err) {
      next(err);
    }
  });

  router.post('/interfaces/refresh', async (_req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      const synced = await monitoring.networkDetector.syncInterfacesAndActiveProfile(cfg.selectedInterfaceName);
      res.json(synced);
    } catch (err) {
      next(err);
    }
  });

  // Devices
  router.get('/devices', async (req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      if (cfg.demoModeEnabled) {
        res.json(buildDemoDevices());
        return;
      }

      const profileId =
        (typeof req.query.networkProfileId === 'string' && req.query.networkProfileId) ||
        monitoring.getActiveProfile()?.id;
      if (!profileId) {
        res.json([]);
        return;
      }

      const [rows, totals] = await Promise.all([
        prisma.device.findMany({
          where: { networkProfileId: profileId },
          orderBy: [{ status: 'asc' }, { lastSeenAt: 'desc' }],
        }),
        monitoring.trafficEngine.getDeviceTotalsMap(profileId),
      ]);

      res.json(
        rows.map((r) => {
          const t = totals.get(r.id);
          return toDeviceDTO(
            r,
            t
              ? {
                  uploadBytes: t.uploadBytes,
                  downloadBytes: t.downloadBytes,
                  uploadRateBps: t.uploadRateBps,
                  downloadRateBps: t.downloadRateBps,
                  trafficSource: t.source,
                }
              : undefined,
          );
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.get('/devices/:id', async (req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      if (cfg.demoModeEnabled) {
        const dev = buildDemoDevices().find((d) => d.id === req.params.id);
        if (!dev) {
          res.status(404).json({ error: 'Device not found' });
          return;
        }
        res.json({
          device: dev,
          observations: [
            {
              id: 'demo-obs-1',
              source: 'demo',
              ipAddress: dev.ipAddress,
              macAddress: dev.macAddress,
              status: dev.status,
              rttMs: 4.2,
              observedAt: new Date().toISOString(),
            },
          ],
          trafficHourly: buildDemoTrafficSeries(24),
          trafficDaily: buildDemoDailyUsage(),
          dnsActivity: buildDemoDns().filter((d) => d.deviceId === dev.id),
          events: buildDemoEvents().filter((e) => e.deviceId === dev.id),
          demoMode: true,
        });
        return;
      }

      const row = await prisma.device.findUnique({ where: { id: req.params.id } });
      if (!row) {
        res.status(404).json({ error: 'Device not found' });
        return;
      }

      const [totals, observations, trafficHourly, trafficDaily, dnsData, events] = await Promise.all([
        monitoring.trafficEngine.getDeviceTotalsMap(row.networkProfileId),
        prisma.deviceObservation.findMany({
          where: { deviceId: row.id },
          orderBy: { observedAt: 'desc' },
          take: 50,
        }),
        monitoring.trafficEngine.getSeries(row.networkProfileId, { deviceId: row.id, range: 'hourly' }),
        monitoring.trafficEngine.getSeries(row.networkProfileId, { deviceId: row.id, range: 'daily' }),
        monitoring.dnsEngine.query(row.networkProfileId, { deviceId: row.id, limit: 100, hours: 24 * 7 }),
        prisma.networkEvent.findMany({
          where: { deviceId: row.id },
          orderBy: { occurredAt: 'desc' },
          take: 40,
        }),
      ]);

      const t = totals.get(row.id);
      res.json({
        device: toDeviceDTO(
          row,
          t
            ? {
                uploadBytes: t.uploadBytes,
                downloadBytes: t.downloadBytes,
                uploadRateBps: t.uploadRateBps,
                downloadRateBps: t.downloadRateBps,
                trafficSource: t.source,
              }
            : undefined,
        ),
        observations: observations.map((o) => ({
          id: o.id,
          source: o.source,
          ipAddress: o.ipAddress,
          macAddress: o.macAddress,
          status: o.status,
          rttMs: o.rttMs,
          observedAt: o.observedAt.toISOString(),
        })),
        trafficHourly,
        trafficDaily,
        dnsActivity: dnsData.entries,
        events: events.map(toNetworkEventDTO),
        demoMode: false,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/devices/:id', async (req, res, next) => {
    try {
      const parsed = DeviceUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }
      const updated = await prisma.device.update({
        where: { id: req.params.id },
        data: parsed.data,
      });
      res.json(toDeviceDTO(updated));
    } catch (err) {
      next(err);
    }
  });

  // Bandwidth & Traffic
  router.get('/traffic', async (req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      const rangeParam = String(req.query.range || 'live');
      const range = (['live', 'hourly', 'daily', 'weekly', 'monthly'].includes(rangeParam)
        ? rangeParam
        : 'live') as 'live' | 'hourly' | 'daily' | 'weekly' | 'monthly';

      if (cfg.demoModeEnabled) {
        const devices = buildDemoDevices();
        res.json({
          range,
          series: range === 'daily' || range === 'weekly' || range === 'monthly'
            ? buildDemoDailyUsage()
            : buildDemoTrafficSeries(30),
          topDevices: devices
            .map((d) => ({
              deviceId: d.id,
              name: d.customLabel || d.hostname || d.ipAddress || 'Unknown',
              ipAddress: d.ipAddress,
              uploadBytes: d.uploadBytes ?? 0,
              downloadBytes: d.downloadBytes ?? 0,
              totalBytes: (d.uploadBytes ?? 0) + (d.downloadBytes ?? 0),
              source: 'demo',
            }))
            .sort((a, b) => b.totalBytes - a.totalBytes),
          capability: {
            perDeviceAvailable: true,
            gatewayAvailable: true,
            activeSources: ['demo'],
            limitationMessage: null,
          },
          demoMode: true,
        });
        return;
      }

      const profileId = monitoring.getActiveProfile()?.id;
      if (!profileId) {
        res.json({
          range,
          series: [],
          topDevices: [],
          capability: {
            perDeviceAvailable: false,
            gatewayAvailable: false,
            activeSources: [],
            limitationMessage: 'No active network profile detected.',
          },
          demoMode: false,
        });
        return;
      }

      const [series, capability, totals, devices] = await Promise.all([
        monitoring.trafficEngine.getSeries(profileId, { range }),
        monitoring.trafficEngine.getCapabilitySummary(profileId),
        monitoring.trafficEngine.getDeviceTotalsMap(profileId),
        prisma.device.findMany({ where: { networkProfileId: profileId } }),
      ]);

      const topDevices = capability.perDeviceAvailable
        ? devices
            .map((d) => {
              const t = totals.get(d.id);
              if (!t) return null;
              return {
                deviceId: d.id,
                name: d.customLabel || d.hostname || d.ipAddress || d.macAddress || 'Unknown',
                ipAddress: d.ipAddress,
                uploadBytes: t.uploadBytes,
                downloadBytes: t.downloadBytes,
                totalBytes: t.uploadBytes + t.downloadBytes,
                source: t.source,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
            .sort((a, b) => b.totalBytes - a.totalBytes)
        : [];

      res.json({ range, series, topDevices, capability, demoMode: false });
    } catch (err) {
      next(err);
    }
  });

  // DNS Activity
  router.get('/dns', async (req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined;
      const hours = Number(req.query.hours || 24);

      if (cfg.demoModeEnabled) {
        const entries = buildDemoDns().filter((e) =>
          (!search || e.domain.includes(search.toLowerCase())) &&
          (!deviceId || e.deviceId === deviceId),
        );
        const counts = new Map<string, number>();
        for (const e of entries) counts.set(e.domain, (counts.get(e.domain) ?? 0) + 1);
        res.json({
          entries,
          topDomains: Array.from(counts.entries()).map(([domain, count]) => ({
            domain,
            count: count * 24,
            uniqueDevices: 1,
          })),
          totalCount: entries.length,
          timeline: Array.from({ length: 12 }, (_, i) => ({
            hour: new Date(Date.now() - (11 - i) * 3600_000).toISOString(),
            count: 45 + (i % 4) * 18,
          })),
          capability: {
            available: true,
            activeSources: ['demo'],
            limitationMessage: null,
          },
          demoMode: true,
        });
        return;
      }

      const profileId = monitoring.getActiveProfile()?.id;
      if (!profileId) {
        res.json({
          entries: [],
          topDomains: [],
          totalCount: 0,
          timeline: [],
          capability: {
            available: false,
            activeSources: [],
            limitationMessage: 'No active network profile detected.',
          },
          demoMode: false,
        });
        return;
      }

      const [data, capability] = await Promise.all([
        monitoring.dnsEngine.query(profileId, { search, deviceId, hours }),
        monitoring.dnsEngine.getCapabilitySummary(profileId),
      ]);

      res.json({ ...data, capability, demoMode: false });
    } catch (err) {
      next(err);
    }
  });

  // DNS Connectors
  router.post('/dns/connectors', async (req, res, next) => {
    try {
      const parsed = DnsConnectorSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      const id = parsed.data.id || `dns_${Date.now()}`;
      const hasSecret = Boolean(parsed.data.password || parsed.data.apiToken);
      const credentialRef = hasSecret
        ? vault.put({ password: parsed.data.password, apiToken: parsed.data.apiToken })
        : undefined;

      const updatedList = [
        ...cfg.dnsConnectors.filter((c) => c.id !== id),
        {
          id,
          name: parsed.data.name,
          type: parsed.data.type,
          enabled: parsed.data.enabled,
          url: parsed.data.url,
          username: parsed.data.username,
          credentialRef,
          logPath: parsed.data.logPath,
          status: 'idle' as const,
        },
      ];

      await prisma.monitoringConfiguration.update({
        where: { id: 'default' },
        data: { dnsConnectorsJson: JSON.stringify(updatedList) },
      });

      res.json(updatedList);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/dns/connectors/:id', async (req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      const target = cfg.dnsConnectors.find((c) => c.id === req.params.id);
      if (target?.credentialRef) vault.delete(target.credentialRef);
      const nextList = cfg.dnsConnectors.filter((c) => c.id !== req.params.id);
      await prisma.monitoringConfiguration.update({
        where: { id: 'default' },
        data: { dnsConnectorsJson: JSON.stringify(nextList) },
      });
      res.json(nextList);
    } catch (err) {
      next(err);
    }
  });

  // Router adapters & connections
  router.get('/routers/catalog', (_req, res) => {
    res.json(ADAPTER_CATALOG);
  });

  router.post('/routers/detect', async (req, res, next) => {
    try {
      const host =
        typeof req.body?.host === 'string' && req.body.host.trim()
          ? req.body.host.trim()
          : monitoring.getActiveProfile()?.gatewayIp;
      if (!host) {
        res.status(400).json({ error: 'Gateway/host IP is required for router detection.' });
        return;
      }
      res.json(await monitoring.routerManager.autoDetect(host));
    } catch (err) {
      next(err);
    }
  });

  router.get('/routers', async (_req, res, next) => {
    try {
      const profileId = monitoring.getActiveProfile()?.id;
      if (!profileId) {
        res.json([]);
        return;
      }
      res.json(await monitoring.routerManager.listConnections(profileId));
    } catch (err) {
      next(err);
    }
  });

  router.post('/routers', async (req, res, next) => {
    try {
      const parsed = RouterCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }
      let profileId = monitoring.getActiveProfile()?.id;
      if (!profileId) {
        const synced = await monitoring.networkDetector.syncInterfacesAndActiveProfile();
        profileId = synced.activeProfile?.id;
      }
      if (!profileId) {
        res.status(400).json({ error: 'No active network profile available.' });
        return;
      }
      const created = await monitoring.routerManager.createConnection(profileId, parsed.data);
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.post('/routers/:id/sync', async (req, res, next) => {
    try {
      const sync = await monitoring.routerManager.syncConnection(req.params.id);
      const profile = monitoring.getActiveProfile();
      if (profile && sync.connection.status === 'connected') {
        await monitoring.trafficEngine.recordRouterStats(profile, sync.devices, sync.interfaces);
        if (sync.dnsStats?.entries.length) {
          await monitoring.dnsEngine.ingestEntries(profile.id, sync.dnsStats.entries);
        }
      }
      res.json(sync);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/routers/:id', async (req, res, next) => {
    try {
      const deleted = await monitoring.routerManager.deleteConnection(req.params.id);
      res.json({ deleted });
    } catch (err) {
      next(err);
    }
  });

  // Events & Alerts
  router.get('/events', async (req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      if (cfg.demoModeEnabled) {
        res.json(buildDemoEvents());
        return;
      }
      const limit = Math.min(300, Number(req.query.limit || 100));
      const rows = await prisma.networkEvent.findMany({
        orderBy: { occurredAt: 'desc' },
        take: limit,
      });
      res.json(rows.map(toNetworkEventDTO));
    } catch (err) {
      next(err);
    }
  });

  router.get('/alerts', async (_req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      if (cfg.demoModeEnabled) {
        res.json(buildDemoAlerts());
        return;
      }
      const rows = await prisma.alert.findMany({
        orderBy: [{ acknowledged: 'asc' }, { createdAt: 'desc' }],
        take: 150,
      });
      res.json(rows.map(toAlertDTO));
    } catch (err) {
      next(err);
    }
  });

  router.post('/alerts/:id/ack', async (req, res, next) => {
    try {
      const updated = await prisma.alert.update({
        where: { id: req.params.id },
        data: { acknowledged: true, acknowledgedAt: new Date() },
      });
      res.json(toAlertDTO(updated));
    } catch (err) {
      next(err);
    }
  });

  router.post('/alerts/ack-all', async (_req, res, next) => {
    try {
      await prisma.alert.updateMany({
        where: { acknowledged: false },
        data: { acknowledged: true, acknowledgedAt: new Date() },
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Settings & retention
  router.get('/config', async (_req, res, next) => {
    try {
      res.json(await ensureDefaultMonitoringConfig(prisma));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/config', async (req, res, next) => {
    try {
      const parsed = ConfigUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }
      const current = await ensureDefaultMonitoringConfig(prisma);
      const { alertThresholds, ...rest } = parsed.data;
      const mergedThresholds = alertThresholds
        ? { ...DEFAULT_ALERT_THRESHOLDS, ...current.alertThresholds, ...alertThresholds }
        : current.alertThresholds;

      const updatedRow = await prisma.monitoringConfiguration.update({
        where: { id: 'default' },
        data: {
          ...rest,
          alertThresholdsJson: JSON.stringify(mergedThresholds),
        },
      });
      await monitoring.applyConfiguration();
      res.json(mapConfigRow(updatedRow));
    } catch (err) {
      next(err);
    }
  });

  router.post('/maintenance/cleanup', async (_req, res, next) => {
    try {
      const cfg = await ensureDefaultMonitoringConfig(prisma);
      res.json(await runRetentionCleanup(prisma, cfg.retentionDays));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
