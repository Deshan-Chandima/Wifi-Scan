import type {
  Alert,
  Device,
  DNSActivity,
  NetworkEvent,
  NetworkInterface,
  NetworkProfile,
  RouterConnection,
} from '@prisma/client';
import type {
  AlertDTO,
  DeviceDTO,
  DnsActivityDTO,
  EventSeverity,
  NetworkEventDTO,
  NetworkInterfaceDTO,
  NetworkProfileDTO,
  RouterAdapterType,
  RouterAuthStatus,
  RouterCapabilities,
  RouterConnectionDTO,
  RouterConnectionStatus,
} from '@netscope/shared';

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function bigIntToNumber(val: bigint | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'bigint') return Number(val);
  return val;
}

export const EMPTY_CAPABILITIES: RouterCapabilities = {
  deviceInventory: false,
  dhcpLeases: false,
  interfaceStatistics: false,
  perDeviceTraffic: false,
  dnsLogs: false,
  dnsStatistics: false,
  signalStrength: false,
  notes: [],
  unsupportedReasons: {},
};

export function toNetworkProfileDTO(row: NetworkProfile): NetworkProfileDTO {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    name: row.name,
    ssid: row.ssid,
    bssid: row.bssid,
    interfaceName: row.interfaceName,
    connectionType: row.connectionType,
    localIp: row.localIp,
    gatewayIp: row.gatewayIp,
    gatewayMac: row.gatewayMac,
    subnetMask: row.subnetMask,
    subnetCidr: row.subnetCidr,
    dnsServers: safeJsonParse<string[]>(row.dnsServersJson, []),
    isActive: row.isActive,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
  };
}

export function toNetworkInterfaceDTO(row: NetworkInterface): NetworkInterfaceDTO {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    connectionType: row.connectionType,
    ipv4Address: row.ipv4Address,
    subnetMask: row.subnetMask,
    macAddress: row.macAddress,
    gatewayIp: row.gatewayIp,
    dnsServers: safeJsonParse<string[]>(row.dnsServersJson, []),
    ssid: row.ssid,
    status: row.status,
    isWifi: row.isWifi,
    isSelected: row.isSelected,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toRouterConnectionDTO(row: RouterConnection): RouterConnectionDTO {
  return {
    id: row.id,
    networkProfileId: row.networkProfileId,
    name: row.name,
    adapterType: row.adapterType as RouterAdapterType,
    host: row.host,
    port: row.port,
    username: row.username,
    hasCredential: Boolean(row.credentialRef),
    tlsVerify: row.tlsVerify,
    options: safeJsonParse<Record<string, unknown>>(row.optionsJson, {}),
    status: row.status as RouterConnectionStatus,
    authStatus: row.authStatus as RouterAuthStatus,
    capabilities: {
      ...EMPTY_CAPABILITIES,
      ...safeJsonParse<Partial<RouterCapabilities>>(row.capabilitiesJson, {}),
    },
    firmwareVersion: row.firmwareVersion,
    model: row.model,
    lastSyncAt: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface DeviceTrafficOverlay {
  uploadBytes: number | null;
  downloadBytes: number | null;
  uploadRateBps: number | null;
  downloadRateBps: number | null;
  trafficSource: string;
}

export function toDeviceDTO(row: Device, traffic?: DeviceTrafficOverlay): DeviceDTO {
  return {
    id: row.id,
    networkProfileId: row.networkProfileId,
    identityKey: row.identityKey,
    hostname: row.hostname,
    customLabel: row.customLabel,
    notes: row.notes,
    ipAddress: row.ipAddress,
    macAddress: row.macAddress,
    isRandomizedMac: row.isRandomizedMac,
    vendor: row.vendor,
    deviceType: row.deviceType,
    status: row.status,
    isKnown: row.isKnown,
    missedScans: row.missedScans,
    discoverySource: row.discoverySource,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    uploadBytes: traffic?.uploadBytes ?? null,
    downloadBytes: traffic?.downloadBytes ?? null,
    uploadRateBps: traffic?.uploadRateBps ?? null,
    downloadRateBps: traffic?.downloadRateBps ?? null,
    trafficSource: traffic?.trafficSource ?? 'unavailable',
  };
}

export function toDnsActivityDTO(row: DNSActivity, deviceName?: string | null): DnsActivityDTO {
  return {
    id: row.id,
    networkProfileId: row.networkProfileId,
    deviceId: row.deviceId,
    deviceName: deviceName ?? null,
    deviceIp: row.deviceIp,
    domain: row.domain,
    recordType: row.recordType,
    responseStatus: row.responseStatus,
    source: row.source,
    queriedAt: row.queriedAt.toISOString(),
  };
}

export function toNetworkEventDTO(row: NetworkEvent): NetworkEventDTO {
  return {
    id: row.id,
    networkProfileId: row.networkProfileId,
    deviceId: row.deviceId,
    type: row.type,
    severity: row.severity as EventSeverity,
    title: row.title,
    message: row.message,
    metadata: safeJsonParse<Record<string, unknown>>(row.metadataJson, {}),
    occurredAt: row.occurredAt.toISOString(),
  };
}

export function toAlertDTO(row: Alert): AlertDTO {
  return {
    id: row.id,
    networkProfileId: row.networkProfileId,
    eventId: row.eventId,
    ruleType: row.ruleType,
    severity: row.severity as EventSeverity,
    title: row.title,
    message: row.message,
    acknowledged: row.acknowledged,
    acknowledgedAt: row.acknowledgedAt ? row.acknowledgedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}
