import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import dns from 'node:dns/promises';
import type { PrismaClient } from '@prisma/client';
import { isRandomizedMac, isValidIpv4, normalizeMac } from '@netscope/shared';
import type { DeviceDTO, NetworkProfileDTO, RouterDhcpLease, RouterDiscoveredDevice } from '@netscope/shared';
import { toDeviceDTO } from '../database/serializers';
import { parseArpTable, parsePingRttMs } from './parsers';
import { inferDeviceType, lookupVendor } from './oui';
import { isCleanHostname, runMdnsDiscovery } from './mdns';
import type { EventService } from '../events/eventBus';

const execFileAsync = promisify(execFile);

export interface DiscoveryScanOptions {
  enableIcmpScan: boolean;
  enableMdnsDiscovery: boolean;
  pingTimeoutMs: number;
  maxConcurrentPings: number;
  offlineGraceScans: number;
  signal?: AbortSignal;
  routerDevices?: RouterDiscoveredDevice[];
  dhcpLeases?: RouterDhcpLease[];
}

export interface DiscoveryResult {
  devices: DeviceDTO[];
  discoveredCount: number;
  onlineCount: number;
  newDevices: number;
  reconnectedDevices: number;
  offlineDevices: number;
  durationMs: number;
  sourcesUsed: string[];
}

async function pingHost(ip: string, timeoutMs: number, signal?: AbortSignal): Promise<{ alive: boolean; rttMs: number | null }> {
  if (signal?.aborted || !isValidIpv4(ip)) return { alive: false, rttMs: null };
  const isWin = process.platform === 'win32';
  const args = isWin
    ? ['-n', '1', '-w', String(Math.max(200, Math.min(3000, timeoutMs))), ip]
    : ['-c', '1', '-W', String(Math.max(1, Math.ceil(timeoutMs / 1000))), ip];

  try {
    const { stdout } = await execFileAsync('ping', args, {
      timeout: timeoutMs + 1000,
      windowsHide: true,
      signal,
    });
    return parsePingRttMs(stdout);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'stdout' in err && typeof (err as { stdout?: unknown }).stdout === 'string') {
      return parsePingRttMs((err as { stdout: string }).stdout);
    }
    return { alive: false, rttMs: null };
  }
}

async function reverseDns(ip: string, gatewayIp?: string | null): Promise<string | null> {
  // 1. Try querying the router/gateway directly (many home/4G CPE routers resolve DHCP client names)
  if (gatewayIp && isValidIpv4(gatewayIp)) {
    try {
      const resolver = new dns.Resolver();
      resolver.setServers([gatewayIp]);
      const names = await Promise.race([
        resolver.reverse(ip),
        new Promise<string[]>((_, rej) => setTimeout(() => rej(new Error('timeout')), 700)),
      ]);
      const clean = names[0]?.replace(/\.$/, '').trim();
      if (clean && clean !== ip) return clean;
    } catch {
      // fall through to system resolver
    }
  }

  // 2. System reverse DNS fallback
  try {
    const names = await Promise.race([
      dns.reverse(ip),
      new Promise<string[]>((_, rej) => setTimeout(() => rej(new Error('timeout')), 700)),
    ]);
    const clean = names[0]?.replace(/\.$/, '').trim();
    if (clean && clean !== ip) return clean;
  } catch {
    // ignore
  }
  return null;
}

export function parseNetbiosName(output: string): string | null {
  for (const line of output.split(/\r?\n/)) {
    // Example: "    SH4AN          <00>  UNIQUE      Registered"
    const m = line.match(/^\s*([A-Za-z0-9._-]{1,32})\s+<00>\s+UNIQUE/i);
    if (m && m[1] && !m[1].startsWith('WORKGROUP')) {
      return m[1].trim();
    }
  }
  return null;
}

async function netbiosLookup(ip: string, signal?: AbortSignal): Promise<string | null> {
  if (process.platform !== 'win32' || signal?.aborted || !isValidIpv4(ip)) return null;
  try {
    const { stdout } = await execFileAsync('nbtstat', ['-A', ip], {
      timeout: 1800,
      windowsHide: true,
      signal,
    });
    return parseNetbiosName(stdout);
  } catch {
    return null;
  }
}

function getLocalInterfaceMac(localIp: string | null): string | null {
  if (!localIp) return null;
  const ifaces = os.networkInterfaces();
  for (const addrs of Object.values(ifaces)) {
    if (!addrs) continue;
    const match = addrs.find((a) => a.family === 'IPv4' && a.address === localIp);
    if (match?.mac) return normalizeMac(match.mac);
  }
  return null;
}

export interface CandidateDevice {
  ipAddress: string | null;
  macAddress: string | null;
  hostname: string | null;
  vendor: string | null;
  rawType: string | null;
  sources: Set<string>;
  rttMs: number | null;
  mdnsServices: string[];
}

export function mergeCandidate(
  candidates: Map<string, CandidateDevice>,
  info: {
    ipAddress?: string | null;
    macAddress?: string | null;
    hostname?: string | null;
    vendor?: string | null;
    rawType?: string | null;
    source: string;
    rttMs?: number | null;
    mdnsServices?: string[];
  },
): void {
  const mac = normalizeMac(info.macAddress);
  const ip = info.ipAddress && isValidIpv4(info.ipAddress) ? info.ipAddress : null;
  if (!mac && !ip) return;

  let targetKey: string | null = null;
  let entry: CandidateDevice | undefined;

  if (mac) {
    const macKey = `mac:${mac}`;
    if (candidates.has(macKey)) {
      targetKey = macKey;
      entry = candidates.get(macKey);
    } else if (ip && candidates.has(`ip:${ip}`)) {
      // Promote IP-only entry once its MAC is discovered
      entry = candidates.get(`ip:${ip}`);
      candidates.delete(`ip:${ip}`);
      targetKey = macKey;
      candidates.set(macKey, entry!);
    } else {
      for (const [k, existing] of candidates.entries()) {
        if (existing.macAddress === mac || (ip && existing.ipAddress === ip && !existing.macAddress)) {
          entry = existing;
          candidates.delete(k);
          targetKey = macKey;
          candidates.set(macKey, entry);
          break;
        }
      }
    }
    if (!entry) {
      targetKey = macKey;
    }
  } else if (ip) {
    // No MAC in this observation (e.g. ICMP / mDNS) — ALWAYS match an existing entry sharing this IP first!
    for (const [k, existing] of candidates.entries()) {
      if (existing.ipAddress === ip) {
        targetKey = k;
        entry = existing;
        break;
      }
    }
    if (!entry) {
      targetKey = `ip:${ip}`;
    }
  }

  if (!entry) {
    entry = {
      ipAddress: ip,
      macAddress: mac,
      hostname: null,
      vendor: null,
      rawType: null,
      sources: new Set(),
      rttMs: null,
      mdnsServices: [],
    };
    candidates.set(targetKey!, entry);
  }

  if (ip) entry.ipAddress = ip;
  if (mac) entry.macAddress = mac;
  if (info.hostname) {
    const isGeneric = info.hostname === 'Default Gateway';
    if (!entry.hostname || (!isGeneric && entry.hostname === 'Default Gateway')) {
      entry.hostname = info.hostname;
    }
  }
  if (info.vendor && !entry.vendor) entry.vendor = info.vendor;
  if (info.rawType && !entry.rawType) entry.rawType = info.rawType;
  if (info.rttMs !== null && info.rttMs !== undefined) entry.rttMs = info.rttMs;
  if (info.mdnsServices) {
    for (const s of info.mdnsServices) {
      if (!entry.mdnsServices.includes(s)) entry.mdnsServices.push(s);
    }
  }
  entry.sources.add(info.source);
}

function buildSubnetHosts(localIp: string, subnetMask: string, maxHosts = 254): string[] {
  if (!isValidIpv4(localIp)) return [];
  const mask = isValidIpv4(subnetMask) ? subnetMask : '255.255.255.0';
  const ipParts = localIp.split('.').map(Number);
  const maskParts = mask.split('.').map(Number);

  const ipInt = ((ipParts[0] << 24) | (ipParts[1] << 16) | (ipParts[2] << 8) | ipParts[3]) >>> 0;
  const maskInt = ((maskParts[0] << 24) | (maskParts[1] << 16) | (maskParts[2] << 8) | maskParts[3]) >>> 0;
  const network = (ipInt & maskInt) >>> 0;
  const broadcast = (network | (~maskInt >>> 0)) >>> 0;

  const hosts: string[] = [];
  const start = network + 1;
  const end = Math.min(broadcast - 1, network + maxHosts);
  for (let addr = start; addr <= end; addr++) {
    const ip = `${(addr >>> 24) & 255}.${(addr >>> 16) & 255}.${(addr >>> 8) & 255}.${addr & 255}`;
    hosts.push(ip);
  }
  return hosts;
}

export function deriveIdentityKey(ipAddress: string | null, macAddress: string | null): {
  identityKey: string;
  isRandom: boolean;
} {
  const normMac = normalizeMac(macAddress);
  if (normMac) {
    const random = isRandomizedMac(normMac);
    return {
      identityKey: random ? `rmac:${normMac}` : `mac:${normMac}`,
      isRandom: random,
    };
  }
  return {
    identityKey: `ip:${ipAddress ?? 'unknown'}`,
    isRandom: false,
  };
}

export class DiscoveryEngine {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly events: EventService,
  ) {}

  async runScan(profile: NetworkProfileDTO, opts: DiscoveryScanOptions): Promise<DiscoveryResult> {
    const startMs = Date.now();
    const sourcesUsed = new Set<string>();
    const candidates = new Map<string, CandidateDevice>();

    const upsertCandidate = (info: {
      ipAddress?: string | null;
      macAddress?: string | null;
      hostname?: string | null;
      vendor?: string | null;
      rawType?: string | null;
      source: string;
      rttMs?: number | null;
      mdnsServices?: string[];
    }) => {
      mergeCandidate(candidates, info);
      sourcesUsed.add(info.source);
    };

    // 1. Always inspect existing ARP / neighbor table first (passive, fast)
    const initialArp = await this.readArpTable(profile.localIp);
    for (const e of initialArp) {
      upsertCandidate({
        ipAddress: e.ipAddress,
        macAddress: e.macAddress,
        source: 'discovery:arp',
      });
    }

    // 2. Include router-reported devices and DHCP leases when available
    if (opts.routerDevices) {
      for (const rd of opts.routerDevices) {
        upsertCandidate({
          ipAddress: rd.ipAddress,
          macAddress: rd.macAddress,
          hostname: rd.hostname,
          vendor: rd.vendor,
          rawType: rd.rawType,
          source: rd.source,
        });
      }
    }
    if (opts.dhcpLeases) {
      for (const lease of opts.dhcpLeases) {
        upsertCandidate({
          ipAddress: lease.ipAddress,
          macAddress: lease.macAddress,
          hostname: lease.hostname,
          source: lease.source,
        });
      }
    }

    // 3. Ensure gateway & local host (this PC) are always seeded with real MAC & hostname
    if (profile.gatewayIp) {
      upsertCandidate({
        ipAddress: profile.gatewayIp,
        macAddress: profile.gatewayMac,
        hostname: 'Default Gateway',
        rawType: 'router',
        source: 'discovery:neighbor',
      });
    }
    if (profile.localIp) {
      upsertCandidate({
        ipAddress: profile.localIp,
        macAddress: getLocalInterfaceMac(profile.localIp),
        hostname: os.hostname(),
        rawType: 'computer',
        source: 'discovery:neighbor',
      });
    }

    // 4. Non-aggressive, rate-limited ICMP sweep (populates OS ARP cache on /24 LAN)
    if (opts.enableIcmpScan && profile.localIp && !opts.signal?.aborted) {
      const hosts = buildSubnetHosts(profile.localIp, profile.subnetMask || '255.255.255.0', 254);
      const concurrency = Math.max(4, Math.min(32, opts.maxConcurrentPings || 16));
      let idx = 0;

      const worker = async () => {
        while (idx < hosts.length && !opts.signal?.aborted) {
          const targetIp = hosts[idx++];
          const res = await pingHost(targetIp, opts.pingTimeoutMs || 600, opts.signal);
          if (res.alive) {
            upsertCandidate({
              ipAddress: targetIp,
              source: 'discovery:icmp',
              rttMs: res.rttMs,
            });
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      // Re-read ARP table after gentle ICMP sweep to pick up newly resolved MACs
      const postArp = await this.readArpTable(profile.localIp);
      for (const e of postArp) {
        upsertCandidate({
          ipAddress: e.ipAddress,
          macAddress: e.macAddress,
          source: 'discovery:arp',
        });
      }
    }

    // 5. Optional mDNS discovery (hostnames, Apple/iPhone services & reverse PTR)
    if (opts.enableMdnsDiscovery && !opts.signal?.aborted) {
      const targetIps = Array.from(candidates.values())
        .map((c) => c.ipAddress)
        .filter((ip): ip is string => Boolean(ip));
      const mdnsRecords = await runMdnsDiscovery(2400, opts.signal, targetIps);
      for (const rec of mdnsRecords.values()) {
        upsertCandidate({
          ipAddress: rec.ipAddress,
          hostname: rec.hostname,
          mdnsServices: rec.services,
          source: 'discovery:mdns',
        });
      }
    }

    // 6. Clean up any legacy duplicate ip:<ip> rows when we now know the MAC for that IP
    const existingDevices = await this.prisma.device.findMany({
      where: { networkProfileId: profile.id },
    });
    const staleIdsToDelete: string[] = [];
    for (const cand of candidates.values()) {
      if (!cand.macAddress || !cand.ipAddress) continue;
      const stale = existingDevices.find((d) => d.identityKey === `ip:${cand.ipAddress}`);
      if (stale) staleIdsToDelete.push(stale.id);
    }
    if (staleIdsToDelete.length > 0) {
      await this.prisma.device.deleteMany({
        where: { id: { in: staleIdsToDelete } },
      });
    }

    const activeExisting = existingDevices.filter((d) => !staleIdsToDelete.includes(d.id));

    // 7. Persist discovered devices strictly scoped to profile.id
    const now = new Date();
    const byIdentity = new Map(activeExisting.map((d) => [d.identityKey, d]));
    const seenIds = new Set<string>();

    let newDevices = 0;
    let reconnectedDevices = 0;

    for (const cand of candidates.values()) {
      if (opts.signal?.aborted) break;
      const { identityKey, isRandom } = deriveIdentityKey(cand.ipAddress, cand.macAddress);
      const existing = byIdentity.get(identityKey);

      const primarySource = Array.from(cand.sources)[0] || 'discovery:arp';

      // Prefer real clean hostname over stale/garbled mDNS service-IDs (e.g. "*@fe80::...-supportsRP-24")
      const cleanCandHost =
        cand.hostname && cand.hostname !== 'Default Gateway' && isCleanHostname(cand.hostname)
          ? cand.hostname
          : null;
      const cleanExistingHost =
        existing?.hostname && existing.hostname !== 'Default Gateway' && isCleanHostname(existing.hostname)
          ? existing.hostname
          : null;

      let hostname = cleanCandHost || cleanExistingHost || (cand.hostname === 'Default Gateway' ? 'Default Gateway' : null);

      if ((!hostname || hostname === 'Default Gateway') && cand.ipAddress && cand.ipAddress !== profile.localIp) {
        const ptrName = await reverseDns(cand.ipAddress, profile.gatewayIp);
        if (isCleanHostname(ptrName)) hostname = ptrName;
      }
      if ((!hostname || hostname === 'Default Gateway') && cand.ipAddress && cand.ipAddress !== profile.localIp && cand.ipAddress !== profile.gatewayIp) {
        const nbName = await netbiosLookup(cand.ipAddress, opts.signal);
        if (isCleanHostname(nbName)) hostname = nbName;
      }

      // Detect secondary gateway / mesh / modem interface sharing the gateway's exact OUI prefix (e.g. Dialog 4G CPE .1 + .2)
      const gwPrefix = profile.gatewayMac ? profile.gatewayMac.slice(0, 8) : null;
      const isSecondaryGatewayNode = Boolean(
        gwPrefix &&
          cand.macAddress &&
          cand.macAddress.startsWith(gwPrefix) &&
          cand.ipAddress &&
          cand.ipAddress !== profile.gatewayIp &&
          cand.ipAddress !== profile.localIp &&
          /\.(2|254)$/.test(cand.ipAddress),
      );

      if (!hostname && isSecondaryGatewayNode) {
        hostname = 'Router / AP Node';
        cand.rawType = 'ap';
      }

      const vendor = cand.vendor || lookupVendor(cand.macAddress) || existing?.vendor || null;
      const deviceType = inferDeviceType({
        ipAddress: cand.ipAddress,
        gatewayIp: profile.gatewayIp,
        hostname,
        vendor,
        rawType: isSecondaryGatewayNode ? 'ap' : cand.rawType,
        mdnsServices: cand.mdnsServices,
      });

      // Clearer honest fallback label for Apple devices identified via mDNS service records
      // (including legacy raw Apple service-IDs like "*@fe80::...-supportsRP-24" saved in earlier scans)
      const isAppleMdnsSignature =
        cand.mdnsServices.some((s) => /apple|companion-link|raop|airplay|hap/i.test(s)) ||
        /supportsrp|@fe80::/i.test(cand.hostname ?? '') ||
        /supportsrp|@fe80::/i.test(existing?.hostname ?? '');

      if (!hostname && (deviceType === 'phone' || isAppleMdnsSignature) && isAppleMdnsSignature) {
        hostname = 'iPhone / Apple Device';
      }

      const finalDeviceType =
        deviceType !== 'unknown'
          ? deviceType
          : isAppleMdnsSignature
            ? 'phone'
            : existing?.deviceType ?? 'unknown';

      if (existing) {
        const wasOffline = existing.status === 'offline';
        const updated = await this.prisma.device.update({
          where: { id: existing.id },
          data: {
            ipAddress: cand.ipAddress ?? existing.ipAddress,
            macAddress: cand.macAddress ?? existing.macAddress,
            isRandomizedMac: isRandom,
            hostname,
            vendor,
            deviceType: finalDeviceType,
            isKnown: existing.isKnown || isSecondaryGatewayNode || cand.ipAddress === profile.localIp || cand.ipAddress === profile.gatewayIp,
            status: 'online',
            missedScans: 0,
            discoverySource: primarySource,
            lastSeenAt: now,
          },
        });
        seenIds.add(updated.id);

        await this.prisma.deviceObservation.create({
          data: {
            deviceId: updated.id,
            networkProfileId: profile.id,
            source: primarySource,
            ipAddress: updated.ipAddress,
            macAddress: updated.macAddress,
            status: 'online',
            rttMs: cand.rttMs,
            observedAt: now,
          },
        });

        if (wasOffline) {
          reconnectedDevices += 1;
          await this.events.record({
            networkProfileId: profile.id,
            deviceId: updated.id,
            type: 'device_reconnected',
            severity: 'info',
            title: 'Device Reconnected',
            message: `${updated.customLabel || updated.hostname || updated.ipAddress || updated.macAddress} is back online.`,
          });
        }
      } else {
        const created = await this.prisma.device.create({
          data: {
            networkProfileId: profile.id,
            identityKey,
            hostname,
            ipAddress: cand.ipAddress,
            macAddress: cand.macAddress,
            isRandomizedMac: isRandom,
            vendor,
            deviceType: finalDeviceType,
            status: 'online',
            isKnown: cand.ipAddress === profile.gatewayIp || cand.ipAddress === profile.localIp || isSecondaryGatewayNode,
            missedScans: 0,
            discoverySource: primarySource,
            firstSeenAt: now,
            lastSeenAt: now,
          },
        });
        seenIds.add(created.id);
        newDevices += 1;

        await this.prisma.deviceObservation.create({
          data: {
            deviceId: created.id,
            networkProfileId: profile.id,
            source: primarySource,
            ipAddress: created.ipAddress,
            macAddress: created.macAddress,
            status: 'online',
            rttMs: cand.rttMs,
            observedAt: now,
          },
        });

        await this.events.record({
          networkProfileId: profile.id,
          deviceId: created.id,
          type: created.isKnown ? 'device_discovered' : 'unknown_device_discovered',
          severity: created.isKnown ? 'info' : 'warning',
          title: created.isKnown ? 'New Device Discovered' : 'Unknown Device Discovered',
          message: `${created.hostname || created.ipAddress || created.macAddress} joined ${profile.name} (via ${primarySource}).${isRandom ? ' Uses a randomized MAC address.' : ''}`,
          metadata: {
            ipAddress: created.ipAddress,
            macAddress: created.macAddress,
            isRandomizedMac: isRandom,
            vendor: created.vendor,
          },
        });
      }
    }

    // 7. Grace-period offline tracking (do NOT mark offline on a single missed ping/scan!)
    let offlineDevices = 0;
    const graceLimit = Math.max(2, opts.offlineGraceScans || 3);

    for (const dev of activeExisting) {
      if (seenIds.has(dev.id)) continue;
      const nextMissed = dev.missedScans + 1;
      const nextStatus = nextMissed >= graceLimit ? 'offline' : dev.status === 'offline' ? 'offline' : 'idle';

      await this.prisma.device.update({
        where: { id: dev.id },
        data: {
          missedScans: nextMissed,
          status: nextStatus,
        },
      });

      if (nextStatus === 'offline' && dev.status !== 'offline') {
        offlineDevices += 1;
        await this.events.record({
          networkProfileId: profile.id,
          deviceId: dev.id,
          type: 'device_disconnected',
          severity: 'info',
          title: 'Device Disconnected',
          message: `${dev.customLabel || dev.hostname || dev.ipAddress || dev.macAddress} was not seen for ${nextMissed} consecutive scans.`,
        });
      }
    }

    const finalRows = await this.prisma.device.findMany({
      where: { networkProfileId: profile.id },
      orderBy: [{ status: 'asc' }, { lastSeenAt: 'desc' }],
    });

    const onlineCount = finalRows.filter((r) => r.status === 'online').length;
    return {
      devices: finalRows.map((r) => toDeviceDTO(r)),
      discoveredCount: candidates.size,
      onlineCount,
      newDevices,
      reconnectedDevices,
      offlineDevices,
      durationMs: Date.now() - startMs,
      sourcesUsed: Array.from(sourcesUsed),
    };
  }

  private async readArpTable(localIp: string | null) {
    try {
      const { stdout } = await execFileAsync('arp', ['-a'], {
        timeout: 4000,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      });
      const parsed = parseArpTable(stdout);
      if (!localIp) return parsed;
      const localPrefix = localIp.split('.').slice(0, 3).join('.');
      return parsed.filter((e) => !e.interfaceIp || e.interfaceIp === localIp || e.ipAddress.startsWith(localPrefix));
    } catch {
      return [];
    }
  }
}
