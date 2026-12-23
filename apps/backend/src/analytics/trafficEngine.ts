import type { PrismaClient } from '@prisma/client';
import { isValidIpv4, normalizeMac } from '@netscope/shared';
import type {
  NetworkProfileDTO,
  RouterDiscoveredDevice,
  RouterInterfaceStat,
  TrafficPointDTO,
} from '@netscope/shared';
import { bigIntToNumber } from '../database/serializers';
import type { EventService } from '../events/eventBus';
import { ensureDefaultMonitoringConfig } from '../database/client';
import type { DecodedFlowRecord } from '../monitoring/flowCollector';

interface CounterSnapshot {
  rxBytes: number;
  txBytes: number;
  timestampMs: number;
}

function isLocalPrivateIp(ip: string, subnetCidr?: string | null): boolean {
  if (!isValidIpv4(ip)) return false;
  if (subnetCidr) {
    const prefix = subnetCidr.split('/')[0].split('.').slice(0, 3).join('.');
    if (ip.startsWith(prefix)) return true;
  }
  return (
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)
  );
}

/**
 * Traffic Analytics Engine.
 *
 * CRITICAL GUARANTEE:
 * - Never fabricates per-device traffic from the Windows computer's own NIC counters.
 * - Only ingests real measurements from router per-client statistics, NetFlow, IPFIX, sFlow,
 *   or OpenWrt nlbwmon accounting.
 * - Uses bytes internally (BigInt in SQLite).
 */
export class TrafficEngine {
  private deviceSnapshots = new Map<string, CounterSnapshot>();
  private ifaceSnapshots = new Map<string, CounterSnapshot>();
  private flowBuffer = new Map<string, { up: number; down: number; source: string }>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly events: EventService,
  ) {}

  bufferFlowRecords(records: DecodedFlowRecord[], subnetCidr?: string | null): void {
    for (const r of records) {
      const srcLocal = isLocalPrivateIp(r.srcIp, subnetCidr);
      const dstLocal = isLocalPrivateIp(r.dstIp, subnetCidr);
      if (srcLocal && !dstLocal) {
        const cur = this.flowBuffer.get(r.srcIp) ?? { up: 0, down: 0, source: r.source };
        cur.up += r.bytes;
        cur.source = r.source;
        this.flowBuffer.set(r.srcIp, cur);
      } else if (dstLocal && !srcLocal) {
        const cur = this.flowBuffer.get(r.dstIp) ?? { up: 0, down: 0, source: r.source };
        cur.down += r.bytes;
        cur.source = r.source;
        this.flowBuffer.set(r.dstIp, cur);
      }
    }
  }

  async flushFlows(profile: NetworkProfileDTO, intervalSec = 10): Promise<number> {
    if (this.flowBuffer.size === 0) return 0;
    const batch = Array.from(this.flowBuffer.entries());
    this.flowBuffer.clear();

    const now = new Date();
    const start = new Date(now.getTime() - intervalSec * 1000);
    const devices = await this.prisma.device.findMany({ where: { networkProfileId: profile.id } });
    const byIp = new Map(devices.filter((d) => d.ipAddress).map((d) => [d.ipAddress!, d]));

    let written = 0;
    let totalUp = 0;
    let totalDown = 0;

    for (const [ip, data] of batch) {
      const dev = byIp.get(ip);
      const upBps = Math.round((data.up * 8) / Math.max(1, intervalSec));
      const downBps = Math.round((data.down * 8) / Math.max(1, intervalSec));
      totalUp += data.up;
      totalDown += data.down;

      await this.prisma.trafficMeasurement.create({
        data: {
          networkProfileId: profile.id,
          deviceId: dev?.id ?? null,
          source: data.source,
          granularity: 'live',
          uploadBytes: BigInt(Math.max(0, Math.round(data.up))),
          downloadBytes: BigInt(Math.max(0, Math.round(data.down))),
          uploadRateBps: BigInt(Math.max(0, upBps)),
          downloadRateBps: BigInt(Math.max(0, downBps)),
          periodStart: start,
          periodEnd: now,
          recordedAt: now,
        },
      });
      written += 1;
    }

    await this.checkHighBandwidth(
      profile.id,
      Math.round(((totalUp + totalDown) * 8) / Math.max(1, intervalSec)),
    );

    return written;
  }

  async recordRouterStats(
    profile: NetworkProfileDTO,
    devices: RouterDiscoveredDevice[],
    interfaces: RouterInterfaceStat[],
  ): Promise<void> {
    const now = new Date();
    const nowMs = now.getTime();

    // 1. Per-device router statistics (only if router actually returned byte counters!)
    const dbDevices = await this.prisma.device.findMany({
      where: { networkProfileId: profile.id },
    });
    const byMac = new Map(dbDevices.filter((d) => d.macAddress).map((d) => [d.macAddress!, d]));
    const byIp = new Map(dbDevices.filter((d) => d.ipAddress).map((d) => [d.ipAddress!, d]));

    for (const rd of devices) {
      const hasCounters =
        typeof rd.uploadBytes === 'number' || typeof rd.downloadBytes === 'number';
      const hasRates =
        typeof rd.uploadRateBps === 'number' || typeof rd.downloadRateBps === 'number';
      if (!hasCounters && !hasRates) continue;

      const mac = normalizeMac(rd.macAddress);
      const dev = (mac ? byMac.get(mac) : null) || (rd.ipAddress ? byIp.get(rd.ipAddress) : null);
      if (!dev) continue;

      const rx = rd.downloadBytes ?? 0;
      const tx = rd.uploadBytes ?? 0;
      const prevKey = `${profile.id}:${dev.id}`;
      const prev = this.deviceSnapshots.get(prevKey);

      let deltaRx = 0;
      let deltaTx = 0;
      let downRate = rd.downloadRateBps ?? 0;
      let upRate = rd.uploadRateBps ?? 0;
      let periodStart = new Date(nowMs - 15_000);

      if (prev && hasCounters) {
        const dtSec = Math.max(1, (nowMs - prev.timestampMs) / 1000);
        // Handle counter wrap/reset cleanly
        deltaRx = rx >= prev.rxBytes ? rx - prev.rxBytes : rx;
        deltaTx = tx >= prev.txBytes ? tx - prev.txBytes : tx;
        if (!hasRates) {
          downRate = Math.round((deltaRx * 8) / dtSec);
          upRate = Math.round((deltaTx * 8) / dtSec);
        }
        periodStart = new Date(prev.timestampMs);
      }

      if (hasCounters) {
        this.deviceSnapshots.set(prevKey, { rxBytes: rx, txBytes: tx, timestampMs: nowMs });
      }

      if (prev || hasRates) {
        await this.prisma.trafficMeasurement.create({
          data: {
            networkProfileId: profile.id,
            deviceId: dev.id,
            source: rd.source,
            granularity: 'live',
            uploadBytes: BigInt(Math.max(0, Math.round(deltaTx))),
            downloadBytes: BigInt(Math.max(0, Math.round(deltaRx))),
            uploadRateBps: BigInt(Math.max(0, Math.round(upRate))),
            downloadRateBps: BigInt(Math.max(0, Math.round(downRate))),
            periodStart,
            periodEnd: now,
            recordedAt: now,
          },
        });
      }
    }

    // 2. Gateway/interface aggregate counters (stored with deviceId = null, NEVER attributed to devices)
    if (interfaces.length > 0) {
      const primary =
        interfaces.find((i) => /wan|ether1|eth0|pppoe/i.test(i.name) && i.status === 'up') ||
        interfaces.find((i) => i.status === 'up') ||
        interfaces[0];
      if (primary) {
        const key = `${profile.id}:if:${primary.name}`;
        const prev = this.ifaceSnapshots.get(key);
        if (prev) {
          const dtSec = Math.max(1, (nowMs - prev.timestampMs) / 1000);
          const deltaRx = primary.rxBytes >= prev.rxBytes ? primary.rxBytes - prev.rxBytes : primary.rxBytes;
          const deltaTx = primary.txBytes >= prev.txBytes ? primary.txBytes - prev.txBytes : primary.txBytes;
          const downRate = Math.round((deltaRx * 8) / dtSec);
          const upRate = Math.round((deltaTx * 8) / dtSec);

          await this.prisma.trafficMeasurement.create({
            data: {
              networkProfileId: profile.id,
              deviceId: null,
              source: primary.source,
              granularity: 'live',
              uploadBytes: BigInt(Math.max(0, Math.round(deltaTx))),
              downloadBytes: BigInt(Math.max(0, Math.round(deltaRx))),
              uploadRateBps: BigInt(Math.max(0, upRate)),
              downloadRateBps: BigInt(Math.max(0, downRate)),
              periodStart: new Date(prev.timestampMs),
              periodEnd: now,
              recordedAt: now,
            },
          });

          await this.checkHighBandwidth(profile.id, downRate + upRate);
        }
        this.ifaceSnapshots.set(key, {
          rxBytes: primary.rxBytes,
          txBytes: primary.txBytes,
          timestampMs: nowMs,
        });
      }
    }
  }

  private async checkHighBandwidth(networkProfileId: string, combinedBps: number): Promise<void> {
    const cfg = await ensureDefaultMonitoringConfig(this.prisma);
    const thresholdBps = cfg.alertThresholds.highBandwidthMbps * 1_000_000;
    if (thresholdBps > 0 && combinedBps >= thresholdBps) {
      await this.events.record({
        networkProfileId,
        type: 'high_bandwidth',
        severity: 'warning',
        title: 'High Bandwidth Usage Detected',
        message: `Combined traffic reached ${(combinedBps / 1_000_000).toFixed(1)} Mbps (threshold: ${cfg.alertThresholds.highBandwidthMbps} Mbps).`,
        metadata: { combinedBps, thresholdBps },
      });
    }
  }

  async getCapabilitySummary(networkProfileId: string): Promise<{
    perDeviceAvailable: boolean;
    gatewayAvailable: boolean;
    activeSources: string[];
    limitationMessage: string | null;
  }> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await this.prisma.trafficMeasurement.findMany({
      where: { networkProfileId, recordedAt: { gte: since } },
      select: { deviceId: true, source: true },
      distinct: ['source', 'deviceId'],
      take: 200,
    });

    const activeSources = Array.from(new Set(rows.map((r) => r.source)));
    const perDeviceAvailable = rows.some((r) => r.deviceId !== null);
    const gatewayAvailable = rows.some((r) => r.deviceId === null);

    let limitationMessage: string | null = null;
    if (!perDeviceAvailable && !gatewayAvailable) {
      limitationMessage =
        'No traffic telemetry source is active for this network. NetScope does not fabricate per-device usage from the Windows PC interface counters. Connect a compatible router adapter (MikroTik, OpenWrt+nlbwmon, UniFi, Omada, SNMP) or enable the NetFlow/IPFIX/sFlow collector.';
    } else if (!perDeviceAvailable && gatewayAvailable) {
      limitationMessage =
        'Gateway interface totals are available, but per-device bandwidth is not exposed by the active source. Enable NetFlow/IPFIX/sFlow or per-client router stats for individual device consumption.';
    }

    return { perDeviceAvailable, gatewayAvailable, activeSources, limitationMessage };
  }

  async getSeries(
    networkProfileId: string,
    opts: { deviceId?: string; range: 'live' | 'hourly' | 'daily' | 'weekly' | 'monthly' },
  ): Promise<TrafficPointDTO[]> {
    const now = Date.now();
    const msByRange: Record<typeof opts.range, number> = {
      live: 60 * 60 * 1000,
      hourly: 24 * 60 * 60 * 1000,
      daily: 7 * 24 * 60 * 60 * 1000,
      weekly: 30 * 24 * 60 * 60 * 1000,
      monthly: 90 * 24 * 60 * 60 * 1000,
    };
    const bucketMsByRange: Record<typeof opts.range, number> = {
      live: 0,
      hourly: 60 * 60 * 1000,
      daily: 24 * 60 * 60 * 1000,
      weekly: 24 * 60 * 60 * 1000,
      monthly: 7 * 24 * 60 * 60 * 1000,
    };

    const since = new Date(now - msByRange[opts.range]);
    const rows = await this.prisma.trafficMeasurement.findMany({
      where: {
        networkProfileId,
        deviceId: opts.deviceId ?? undefined,
        recordedAt: { gte: since },
      },
      orderBy: { recordedAt: 'asc' },
      take: 5000,
    });

    const bucketMs = bucketMsByRange[opts.range];
    if (bucketMs === 0) {
      return rows.map((r) => ({
        timestamp: r.recordedAt.toISOString(),
        uploadBytes: bigIntToNumber(r.uploadBytes),
        downloadBytes: bigIntToNumber(r.downloadBytes),
        uploadRateBps: bigIntToNumber(r.uploadRateBps),
        downloadRateBps: bigIntToNumber(r.downloadRateBps),
        source: r.source,
      }));
    }

    const buckets = new Map<
      number,
      { up: number; down: number; upRateMax: number; downRateMax: number; source: string }
    >();
    for (const r of rows) {
      const k = Math.floor(r.recordedAt.getTime() / bucketMs) * bucketMs;
      const cur = buckets.get(k) ?? { up: 0, down: 0, upRateMax: 0, downRateMax: 0, source: r.source };
      cur.up += bigIntToNumber(r.uploadBytes);
      cur.down += bigIntToNumber(r.downloadBytes);
      cur.upRateMax = Math.max(cur.upRateMax, bigIntToNumber(r.uploadRateBps));
      cur.downRateMax = Math.max(cur.downRateMax, bigIntToNumber(r.downloadRateBps));
      buckets.set(k, cur);
    }

    return Array.from(buckets.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([ts, v]) => ({
        timestamp: new Date(ts).toISOString(),
        uploadBytes: v.up,
        downloadBytes: v.down,
        uploadRateBps: v.upRateMax,
        downloadRateBps: v.downRateMax,
        source: v.source,
      }));
  }

  async getDeviceTotalsMap(
    networkProfileId: string,
  ): Promise<
    Map<
      string,
      {
        uploadBytes: number;
        downloadBytes: number;
        uploadRateBps: number;
        downloadRateBps: number;
        source: string;
      }
    >
  > {
    const rows = await this.prisma.trafficMeasurement.findMany({
      where: { networkProfileId, deviceId: { not: null } },
      orderBy: { recordedAt: 'desc' },
      take: 10000,
    });

    const map = new Map<
      string,
      {
        uploadBytes: number;
        downloadBytes: number;
        uploadRateBps: number;
        downloadRateBps: number;
        source: string;
        hasLatestRate: boolean;
      }
    >();

    for (const r of rows) {
      if (!r.deviceId) continue;
      const cur = map.get(r.deviceId) ?? {
        uploadBytes: 0,
        downloadBytes: 0,
        uploadRateBps: 0,
        downloadRateBps: 0,
        source: r.source,
        hasLatestRate: false,
      };
      cur.uploadBytes += bigIntToNumber(r.uploadBytes);
      cur.downloadBytes += bigIntToNumber(r.downloadBytes);
      if (!cur.hasLatestRate) {
        cur.uploadRateBps = bigIntToNumber(r.uploadRateBps);
        cur.downloadRateBps = bigIntToNumber(r.downloadRateBps);
        cur.source = r.source;
        cur.hasLatestRate = true;
      }
      map.set(r.deviceId, cur);
    }

    return map;
  }
}
