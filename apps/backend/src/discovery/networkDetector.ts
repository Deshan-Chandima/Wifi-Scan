import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { computeSubnetCidr, normalizeMac } from '@netscope/shared';
import type { ConnectionType, NetworkInterfaceDTO, NetworkProfileDTO } from '@netscope/shared';
import { toNetworkInterfaceDTO, toNetworkProfileDTO } from '../database/serializers';
import {
  parseArpTable,
  parseIpconfigDns,
  parseNetshWlanInterfaces,
  parseRoutePrintGateway,
} from './parsers';
import type { EventService } from '../events/eventBus';

const execFileAsync = promisify(execFile);

export interface DetectedInterface {
  name: string;
  description: string | null;
  connectionType: ConnectionType;
  ipv4Address: string | null;
  subnetMask: string | null;
  macAddress: string | null;
  gatewayIp: string | null;
  gatewayMac: string | null;
  dnsServers: string[];
  ssid: string | null;
  bssid: string | null;
  status: 'up' | 'down';
  isWifi: boolean;
}

async function runCmd(bin: string, args: string[], timeout = 4000): Promise<string> {
  try {
    const { stdout } = await execFileAsync(bin, args, {
      timeout,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024,
    });
    return stdout || '';
  } catch {
    return '';
  }
}

export function buildNetworkFingerprint(info: {
  ssid?: string | null;
  bssid?: string | null;
  gatewayIp?: string | null;
  gatewayMac?: string | null;
  subnetCidr?: string | null;
  interfaceName: string;
}): string {
  const parts = [
    info.ssid ? `ssid:${info.ssid.trim().toLowerCase()}` : 'ssid:none',
    info.gatewayMac ? `gwmac:${normalizeMac(info.gatewayMac)}` : `gwip:${info.gatewayIp ?? 'none'}`,
    `cidr:${info.subnetCidr ?? 'none'}`,
    info.ssid || info.gatewayMac ? '' : `iface:${info.interfaceName.toLowerCase()}`,
  ].filter(Boolean);

  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 24);
}

function classifyInterface(name: string, wlanNames: Set<string>): ConnectionType {
  const lower = name.toLowerCase();
  if (wlanNames.has(lower) || /wi-?fi|wlan|wireless|802\.11/.test(lower)) return 'wifi';
  if (/loopback|lo\b/.test(lower)) return 'loopback';
  if (/veth|vmware|virtualbox|vbox|hyper-v|wsl|docker|tap|tun|npcap|bluetooth/.test(lower)) return 'virtual';
  if (/ethernet|eth\d|lan|realtek/.test(lower)) return 'ethernet';
  return 'unknown';
}

export class NetworkDetector {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly events: EventService,
  ) {}

  async detectInterfaces(): Promise<DetectedInterface[]> {
    const osIfaces = os.networkInterfaces();
    const isWin = process.platform === 'win32';

    const [wlanRaw, routeRaw, ipconfigRaw, arpRaw] = await Promise.all([
      isWin ? runCmd('netsh', ['wlan', 'show', 'interfaces']) : Promise.resolve(''),
      isWin ? runCmd('route', ['print', '0.0.0.0']) : Promise.resolve(''),
      isWin ? runCmd('ipconfig', ['/all']) : Promise.resolve(''),
      runCmd('arp', ['-a']),
    ]);

    const wlanInfos = parseNetshWlanInterfaces(wlanRaw);
    const wlanByName = new Map(
      wlanInfos.map((w) => [(w.interfaceName || '').toLowerCase(), w]),
    );
    const wlanNames = new Set(wlanByName.keys());
    const dnsByAdapter = parseIpconfigDns(ipconfigRaw);
    const arpEntries = parseArpTable(arpRaw);
    const macByIp = new Map(arpEntries.map((e) => [e.ipAddress, e.macAddress]));

    const detected: DetectedInterface[] = [];

    for (const [name, addrs] of Object.entries(osIfaces)) {
      if (!addrs || addrs.length === 0) continue;
      const ipv4 = addrs.find((a) => a.family === 'IPv4' && !a.internal);
      const isInternal = addrs.every((a) => a.internal);
      if (isInternal) continue;

      const connType = classifyInterface(name, wlanNames);
      const wlan = wlanByName.get(name.toLowerCase());
      const localIp = ipv4?.address ?? null;
      const gatewayIp = isWin && localIp ? parseRoutePrintGateway(routeRaw, localIp) : null;
      const gatewayMac = gatewayIp ? macByIp.get(gatewayIp) ?? null : null;
      const dnsServers = dnsByAdapter[name] ?? [];

      detected.push({
        name,
        description: wlan?.description ?? null,
        connectionType: connType,
        ipv4Address: localIp,
        subnetMask: ipv4?.netmask ?? null,
        macAddress: normalizeMac(ipv4?.mac),
        gatewayIp,
        gatewayMac,
        dnsServers,
        ssid: wlan?.ssid ?? null,
        bssid: wlan?.bssid ?? null,
        status: localIp ? 'up' : 'down',
        isWifi: connType === 'wifi',
      });
    }

    return detected.sort((a, b) => {
      if (a.isWifi !== b.isWifi) return a.isWifi ? -1 : 1;
      if ((a.status === 'up') !== (b.status === 'up')) return a.status === 'up' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async syncInterfacesAndActiveProfile(selectedInterfaceName?: string | null): Promise<{
    interfaces: NetworkInterfaceDTO[];
    activeProfile: NetworkProfileDTO | null;
    networkChanged: boolean;
    previousProfileId: string | null;
  }> {
    const detected = await this.detectInterfaces();

    const chosen =
      (selectedInterfaceName
        ? detected.find((d) => d.name === selectedInterfaceName && d.ipv4Address)
        : null) ||
      detected.find((d) => d.isWifi && d.status === 'up' && d.gatewayIp) ||
      detected.find((d) => d.isWifi && d.status === 'up') ||
      detected.find((d) => d.connectionType === 'ethernet' && d.status === 'up' && d.gatewayIp) ||
      detected.find((d) => d.status === 'up' && d.connectionType !== 'virtual') ||
      detected[0] ||
      null;

    const prevActive = await this.prisma.networkProfile.findFirst({
      where: { isActive: true },
    });

    let activeProfileRow = prevActive;
    let networkChanged = false;

    if (chosen && chosen.ipv4Address) {
      const subnetCidr = computeSubnetCidr(chosen.ipv4Address, chosen.subnetMask || '255.255.255.0');
      const fingerprint = buildNetworkFingerprint({
        ssid: chosen.ssid,
        bssid: chosen.bssid,
        gatewayIp: chosen.gatewayIp,
        gatewayMac: chosen.gatewayMac,
        subnetCidr,
        interfaceName: chosen.name,
      });

      const displayName =
        chosen.ssid ||
        (chosen.gatewayIp ? `${chosen.isWifi ? 'Wi-Fi' : 'LAN'} (${subnetCidr})` : chosen.name);

      if (prevActive && prevActive.fingerprint !== fingerprint) {
        networkChanged = true;
        await this.prisma.networkProfile.updateMany({
          where: { isActive: true },
          data: { isActive: false },
        });
      }

      activeProfileRow = await this.prisma.networkProfile.upsert({
        where: { fingerprint },
        create: {
          fingerprint,
          name: displayName,
          ssid: chosen.ssid,
          bssid: chosen.bssid,
          interfaceName: chosen.name,
          connectionType: chosen.connectionType,
          localIp: chosen.ipv4Address,
          gatewayIp: chosen.gatewayIp,
          gatewayMac: chosen.gatewayMac,
          subnetMask: chosen.subnetMask,
          subnetCidr,
          dnsServersJson: JSON.stringify(chosen.dnsServers),
          isActive: true,
        },
        update: {
          name: displayName,
          ssid: chosen.ssid,
          bssid: chosen.bssid,
          interfaceName: chosen.name,
          connectionType: chosen.connectionType,
          localIp: chosen.ipv4Address,
          gatewayIp: chosen.gatewayIp,
          gatewayMac: chosen.gatewayMac,
          subnetMask: chosen.subnetMask,
          subnetCidr,
          dnsServersJson: JSON.stringify(chosen.dnsServers),
          isActive: true,
          lastSeenAt: new Date(),
        },
      });

      if (networkChanged) {
        await this.events.record({
          networkProfileId: activeProfileRow.id,
          type: 'network_changed',
          severity: 'warning',
          title: 'Active Network Changed',
          message: `Switched from "${prevActive?.name ?? 'Unknown'}" to "${activeProfileRow.name}". Historical data remains isolated per network.`,
          metadata: {
            previousProfileId: prevActive?.id ?? null,
            newProfileId: activeProfileRow.id,
            ssid: activeProfileRow.ssid,
            gatewayIp: activeProfileRow.gatewayIp,
          },
        });
      }
    }

    const savedInterfaces: NetworkInterfaceDTO[] = [];
    for (const iface of detected) {
      const isSelected = Boolean(chosen && iface.name === chosen.name);
      const row = await this.prisma.networkInterface.upsert({
        where: { name: iface.name },
        create: {
          name: iface.name,
          description: iface.description,
          connectionType: iface.connectionType,
          ipv4Address: iface.ipv4Address,
          subnetMask: iface.subnetMask,
          macAddress: iface.macAddress,
          gatewayIp: iface.gatewayIp,
          dnsServersJson: JSON.stringify(iface.dnsServers),
          ssid: iface.ssid,
          status: iface.status,
          isWifi: iface.isWifi,
          isSelected,
          networkProfileId: isSelected ? activeProfileRow?.id ?? null : null,
        },
        update: {
          description: iface.description,
          connectionType: iface.connectionType,
          ipv4Address: iface.ipv4Address,
          subnetMask: iface.subnetMask,
          macAddress: iface.macAddress,
          gatewayIp: iface.gatewayIp,
          dnsServersJson: JSON.stringify(iface.dnsServers),
          ssid: iface.ssid,
          status: iface.status,
          isWifi: iface.isWifi,
          isSelected,
          networkProfileId: isSelected ? activeProfileRow?.id ?? null : null,
        },
      });
      savedInterfaces.push(toNetworkInterfaceDTO(row));
    }

    return {
      interfaces: savedInterfaces,
      activeProfile: activeProfileRow ? toNetworkProfileDTO(activeProfileRow) : null,
      networkChanged,
      previousProfileId: prevActive?.id ?? null,
    };
  }
}
