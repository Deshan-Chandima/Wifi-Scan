import fs from 'node:fs';
import type { PrismaClient } from '@prisma/client';
import { normalizeDomain } from '@netscope/shared';
import type {
  DnsActivityDTO,
  DnsConnectorConfig,
  NetworkProfileDTO,
  RouterDnsEntry,
} from '@netscope/shared';
import { toDnsActivityDTO } from '../database/serializers';
import { httpRequest } from '../adapters/httpClient';
import type { SecretVault } from '../security/secrets';
import { parseDnsLogLine, type ParsedDnsLogEntry } from './dnsSyslog';

/**
 * Authorized DNS Analytics Engine.
 * Supports:
 * - Pi-hole v5/v6 API (read-only)
 * - AdGuard Home querylog API (read-only)
 * - Generic local DNS log file tailing (dnsmasq / BIND / Unbound / structured)
 * - Router-provided DNS statistics entries
 * - UDP DNS Syslog listener (dnsmasq/router forwarding)
 *
 * Respects encryption boundaries: records DNS queries only — NEVER decrypts HTTPS
 * or labels DNS queries as confirmed website visits.
 */
export class DnsEngine {
  private logOffsets = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly vault: SecretVault,
  ) {}

  async ingestEntries(
    profileId: string,
    entries: Array<ParsedDnsLogEntry | RouterDnsEntry>,
  ): Promise<number> {
    if (entries.length === 0) return 0;

    const devices = await this.prisma.device.findMany({
      where: { networkProfileId: profileId },
      select: { id: true, ipAddress: true },
    });
    const byIp = new Map(devices.filter((d) => d.ipAddress).map((d) => [d.ipAddress!, d.id]));

    let inserted = 0;
    for (const e of entries) {
      const domain = normalizeDomain(e.domain);
      if (!domain) continue;
      const queriedAt = e.queriedAt instanceof Date ? e.queriedAt : new Date(e.queriedAt);
      const validTime = Number.isNaN(queriedAt.getTime()) ? new Date() : queriedAt;

      await this.prisma.dNSActivity.create({
        data: {
          networkProfileId: profileId,
          deviceId: byIp.get(e.deviceIp) ?? null,
          deviceIp: e.deviceIp,
          domain,
          recordType: e.recordType || 'A',
          responseStatus: e.responseStatus || 'NOERROR',
          source: e.source,
          queriedAt: validTime,
        },
      });
      inserted += 1;
    }

    return inserted;
  }

  async pollConnector(
    profile: NetworkProfileDTO,
    connector: DnsConnectorConfig,
  ): Promise<{ inserted: number; error: string | null }> {
    if (!connector.enabled) return { inserted: 0, error: null };

    try {
      if (connector.type === 'pihole') {
        return await this.pollPihole(profile.id, connector);
      }
      if (connector.type === 'adguard') {
        return await this.pollAdGuard(profile.id, connector);
      }
      if (connector.type === 'logfile') {
        return await this.pollLogFile(profile.id, connector);
      }
      return { inserted: 0, error: null };
    } catch (err) {
      return { inserted: 0, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private async pollPihole(
    profileId: string,
    connector: DnsConnectorConfig,
  ): Promise<{ inserted: number; error: string | null }> {
    if (!connector.url) return { inserted: 0, error: 'Pi-hole URL is required.' };
    const secrets = this.vault.get<{ apiToken?: string; password?: string }>(connector.credentialRef);
    const token = secrets?.apiToken || secrets?.password || '';
    const base = connector.url.replace(/\/+$/, '');

    // Try Pi-hole v5 API first, then v6 fallback
    const url = token
      ? `${base}/admin/api.php?getAllQueries=200&auth=${encodeURIComponent(token)}`
      : `${base}/admin/api.php?getAllQueries=200`;

    const res = await httpRequest<{ data?: Array<Array<string | number>> }>({
      url,
      timeoutMs: 6000,
      tlsVerify: false,
    });

    if (res.status === 200 && Array.isArray(res.data?.data)) {
      const entries: ParsedDnsLogEntry[] = [];
      for (const row of res.data.data.slice(0, 200)) {
        // [timestamp, type, domain, client, status, ...]
        if (row.length < 4) continue;
        const ts = Number(row[0]);
        entries.push({
          queriedAt: Number.isFinite(ts) ? new Date(ts * 1000) : new Date(),
          recordType: String(row[1] ?? 'A'),
          domain: String(row[2] ?? ''),
          deviceIp: String(row[3] ?? 'unknown'),
          responseStatus: String(row[4] ?? 'NOERROR'),
          source: 'dns:logfile',
        });
      }
      const inserted = await this.ingestEntries(
        profileId,
        entries.map((e) => ({
          ...e,
          queriedAt: e.queriedAt.toISOString(),
          source: 'dns:pihole' as const,
        })),
      );
      return { inserted, error: null };
    }

    // Pi-hole v6 REST API (/api/queries)
    const v6Res = await httpRequest<{ queries?: Array<Record<string, unknown>> }>({
      url: `${base}/api/queries?length=200`,
      headers: token ? { 'X-FTL-SID': token } : undefined,
      timeoutMs: 6000,
      tlsVerify: false,
    });
    if (v6Res.status === 200 && Array.isArray(v6Res.data?.queries)) {
      const mapped: RouterDnsEntry[] = v6Res.data.queries.map((q) => ({
        domain: String(q.domain ?? ''),
        deviceIp: String((q.client as { ip?: string } | undefined)?.ip ?? 'unknown'),
        recordType: String(q.type ?? 'A'),
        responseStatus: String(q.status ?? 'NOERROR'),
        queriedAt:
          typeof q.time === 'number' ? new Date(q.time * 1000).toISOString() : new Date().toISOString(),
        source: 'dns:pihole',
      }));
      const inserted = await this.ingestEntries(profileId, mapped);
      return { inserted, error: null };
    }

    return { inserted: 0, error: `Pi-hole API returned HTTP ${res.status}` };
  }

  private async pollAdGuard(
    profileId: string,
    connector: DnsConnectorConfig,
  ): Promise<{ inserted: number; error: string | null }> {
    if (!connector.url) return { inserted: 0, error: 'AdGuard Home URL is required.' };
    const secrets = this.vault.get<{ password?: string }>(connector.credentialRef);
    const base = connector.url.replace(/\/+$/, '');
    const headers: Record<string, string> = {};
    if (connector.username) {
      headers.Authorization = `Basic ${Buffer.from(`${connector.username}:${secrets?.password ?? ''}`).toString('base64')}`;
    }

    const res = await httpRequest<{ data?: Array<Record<string, unknown>> }>({
      url: `${base}/control/querylog?limit=200`,
      headers,
      timeoutMs: 6000,
      tlsVerify: false,
    });

    if (res.status < 200 || res.status >= 300 || !Array.isArray(res.data?.data)) {
      return { inserted: 0, error: `AdGuard Home querylog returned HTTP ${res.status}` };
    }

    const mapped: RouterDnsEntry[] = res.data.data.map((q) => {
      const question = (q.question ?? {}) as Record<string, unknown>;
      return {
        domain: String(question.name ?? ''),
        deviceIp: String(q.client ?? 'unknown'),
        recordType: String(question.type ?? 'A'),
        responseStatus: q.status ? String(q.status) : 'NOERROR',
        queriedAt: typeof q.time === 'string' ? q.time : new Date().toISOString(),
        source: 'dns:adguard',
      };
    });

    const inserted = await this.ingestEntries(profileId, mapped);
    return { inserted, error: null };
  }

  private async pollLogFile(
    profileId: string,
    connector: DnsConnectorConfig,
  ): Promise<{ inserted: number; error: string | null }> {
    const filePath = connector.logPath;
    if (!filePath) return { inserted: 0, error: 'Log file path is required.' };
    if (!fs.existsSync(filePath)) return { inserted: 0, error: `Log file not found: ${filePath}` };

    const stat = fs.statSync(filePath);
    const prevOffset = this.logOffsets.get(filePath) ?? Math.max(0, stat.size - 64 * 1024);
    const startOffset = stat.size < prevOffset ? 0 : prevOffset;
    if (stat.size === startOffset) return { inserted: 0, error: null };

    const readLen = Math.min(stat.size - startOffset, 256 * 1024);
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(readLen);
    try {
      fs.readSync(fd, buf, 0, readLen, startOffset);
    } finally {
      fs.closeSync(fd);
    }
    this.logOffsets.set(filePath, startOffset + readLen);

    const parsed: ParsedDnsLogEntry[] = [];
    for (const line of buf.toString('utf8').split(/\r?\n/)) {
      const entry = parseDnsLogLine(line, 'dns:logfile');
      if (entry) parsed.push(entry);
    }

    const inserted = await this.ingestEntries(profileId, parsed);
    return { inserted, error: null };
  }

  async getCapabilitySummary(networkProfileId: string): Promise<{
    available: boolean;
    activeSources: string[];
    limitationMessage: string | null;
  }> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await this.prisma.dNSActivity.findMany({
      where: { networkProfileId, queriedAt: { gte: since } },
      select: { source: true },
      distinct: ['source'],
      take: 50,
    });
    const activeSources = rows.map((r) => r.source);
    const available = activeSources.length > 0;
    return {
      available,
      activeSources,
      limitationMessage: available
        ? null
        : 'No authorized DNS log source is currently providing queries. Configure Pi-hole, AdGuard Home, a local DNS log file, DNS Syslog forwarding, or a supported router adapter. Note: encrypted DNS (DoH/DoT) bypasses plain LAN DNS visibility.',
    };
  }

  async query(
    networkProfileId: string,
    params: {
      search?: string;
      deviceId?: string;
      limit?: number;
      hours?: number;
    },
  ): Promise<{
    entries: DnsActivityDTO[];
    topDomains: Array<{ domain: string; count: number; uniqueDevices: number }>;
    totalCount: number;
    timeline: Array<{ hour: string; count: number }>;
  }> {
    const hours = Math.max(1, Math.min(24 * 90, params.hours ?? 24));
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);
    const where = {
      networkProfileId,
      queriedAt: { gte: since },
      ...(params.deviceId ? { deviceId: params.deviceId } : {}),
      ...(params.search ? { domain: { contains: params.search.trim().toLowerCase() } } : {}),
    };

    const [totalCount, rows, devices] = await Promise.all([
      this.prisma.dNSActivity.count({ where }),
      this.prisma.dNSActivity.findMany({
        where,
        orderBy: { queriedAt: 'desc' },
        take: Math.min(500, params.limit ?? 150),
      }),
      this.prisma.device.findMany({
        where: { networkProfileId },
        select: { id: true, customLabel: true, hostname: true },
      }),
    ]);

    const nameMap = new Map(devices.map((d) => [d.id, d.customLabel || d.hostname || null]));
    const domainStats = new Map<string, { count: number; ips: Set<string> }>();
    const hourlyMap = new Map<string, number>();

    for (const r of rows) {
      const ds = domainStats.get(r.domain) ?? { count: 0, ips: new Set<string>() };
      ds.count += 1;
      ds.ips.add(r.deviceIp);
      domainStats.set(r.domain, ds);

      const hk = `${r.queriedAt.toISOString().slice(0, 13)}:00:00Z`;
      hourlyMap.set(hk, (hourlyMap.get(hk) ?? 0) + 1);
    }

    const topDomains = Array.from(domainStats.entries())
      .map(([domain, v]) => ({ domain, count: v.count, uniqueDevices: v.ips.size }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 25);

    const timeline = Array.from(hourlyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([hour, count]) => ({ hour, count }));

    return {
      entries: rows.map((r) => toDnsActivityDTO(r, r.deviceId ? nameMap.get(r.deviceId) : null)),
      topDomains,
      totalCount,
      timeline,
    };
  }
}
