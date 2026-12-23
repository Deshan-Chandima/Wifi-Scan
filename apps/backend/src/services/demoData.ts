import type {
  AlertDTO,
  DashboardSummaryDTO,
  DeviceDTO,
  DnsActivityDTO,
  NetworkEventDTO,
  NetworkProfileDTO,
  TrafficPointDTO,
} from '@netscope/shared';

/**
 * Strictly opt-in Demo Mode dataset.
 * Never persisted into SQLite and ALWAYS labeled with source: "demo" and demoMode: true.
 */
export const DEMO_NETWORK: NetworkProfileDTO = {
  id: 'demo-network',
  fingerprint: 'demo-fingerprint',
  name: 'NetScope-Lab-WiFi (Demo)',
  ssid: 'NetScope-Lab-WiFi',
  bssid: 'DC:9F:DB:10:22:33',
  interfaceName: 'Wi-Fi',
  connectionType: 'wifi',
  localIp: '192.168.50.42',
  gatewayIp: '192.168.50.1',
  gatewayMac: 'DC:9F:DB:10:22:01',
  subnetMask: '255.255.255.0',
  subnetCidr: '192.168.50.0/24',
  dnsServers: ['192.168.50.1', '1.1.1.1'],
  isActive: true,
  firstSeenAt: new Date(Date.now() - 14 * 86400_000).toISOString(),
  lastSeenAt: new Date().toISOString(),
};

export function buildDemoDevices(): DeviceDTO[] {
  const now = Date.now();
  return [
    {
      id: 'demo-dev-gw',
      networkProfileId: DEMO_NETWORK.id,
      identityKey: 'demo:gw',
      hostname: 'gateway-ax.lan',
      customLabel: 'Core Router (Demo)',
      notes: 'Simulated MikroTik/OpenWrt gateway for UI preview',
      ipAddress: '192.168.50.1',
      macAddress: 'DC:9F:DB:10:22:01',
      isRandomizedMac: false,
      vendor: 'Ubiquiti',
      deviceType: 'router',
      status: 'online',
      isKnown: true,
      missedScans: 0,
      discoverySource: 'demo',
      firstSeenAt: new Date(now - 14 * 86400_000).toISOString(),
      lastSeenAt: new Date(now - 5_000).toISOString(),
      uploadBytes: 1_240_000_000,
      downloadBytes: 2_890_000_000,
      uploadRateBps: 420_000,
      downloadRateBps: 1_100_000,
      trafficSource: 'demo',
    },
    {
      id: 'demo-dev-ws',
      networkProfileId: DEMO_NETWORK.id,
      identityKey: 'demo:ws',
      hostname: 'workstation-win11',
      customLabel: 'Primary Workstation (Demo)',
      notes: null,
      ipAddress: '192.168.50.42',
      macAddress: '48:51:B7:AA:12:90',
      isRandomizedMac: false,
      vendor: 'Intel',
      deviceType: 'computer',
      status: 'online',
      isKnown: true,
      missedScans: 0,
      discoverySource: 'demo',
      firstSeenAt: new Date(now - 10 * 86400_000).toISOString(),
      lastSeenAt: new Date(now - 2_000).toISOString(),
      uploadBytes: 8_940_000_000,
      downloadBytes: 42_350_000_000,
      uploadRateBps: 4_800_000,
      downloadRateBps: 28_400_000,
      trafficSource: 'demo',
    },
    {
      id: 'demo-dev-nas',
      networkProfileId: DEMO_NETWORK.id,
      identityKey: 'demo:nas',
      hostname: 'ds923-nas.local',
      customLabel: 'Office NAS (Demo)',
      notes: null,
      ipAddress: '192.168.50.10',
      macAddress: '00:11:32:9C:44:02',
      isRandomizedMac: false,
      vendor: 'Synology',
      deviceType: 'nas',
      status: 'online',
      isKnown: true,
      missedScans: 0,
      discoverySource: 'demo',
      firstSeenAt: new Date(now - 14 * 86400_000).toISOString(),
      lastSeenAt: new Date(now - 8_000).toISOString(),
      uploadBytes: 19_200_000_000,
      downloadBytes: 14_700_000_000,
      uploadRateBps: 11_200_000,
      downloadRateBps: 6_300_000,
      trafficSource: 'demo',
    },
    {
      id: 'demo-dev-tv',
      networkProfileId: DEMO_NETWORK.id,
      identityKey: 'demo:tv',
      hostname: 'living-room-tv',
      customLabel: null,
      notes: null,
      ipAddress: '192.168.50.88',
      macAddress: '10:68:3F:31:77:81',
      isRandomizedMac: false,
      vendor: 'LG',
      deviceType: 'tv',
      status: 'online',
      isKnown: true,
      missedScans: 0,
      discoverySource: 'demo',
      firstSeenAt: new Date(now - 9 * 86400_000).toISOString(),
      lastSeenAt: new Date(now - 15_000).toISOString(),
      uploadBytes: 620_000_000,
      downloadBytes: 31_400_000_000,
      uploadRateBps: 210_000,
      downloadRateBps: 18_200_000,
      trafficSource: 'demo',
    },
    {
      id: 'demo-dev-phone',
      networkProfileId: DEMO_NETWORK.id,
      identityKey: 'demo:phone',
      hostname: 'iphone-guest',
      customLabel: null,
      notes: 'Uses randomized MAC address',
      ipAddress: '192.168.50.144',
      macAddress: 'DA:14:9B:62:3E:19',
      isRandomizedMac: true,
      vendor: 'Private / Randomized MAC',
      deviceType: 'phone',
      status: 'online',
      isKnown: false,
      missedScans: 0,
      discoverySource: 'demo',
      firstSeenAt: new Date(now - 3600_000).toISOString(),
      lastSeenAt: new Date(now - 12_000).toISOString(),
      uploadBytes: 340_000_000,
      downloadBytes: 1_980_000_000,
      uploadRateBps: 650_000,
      downloadRateBps: 4_100_000,
      trafficSource: 'demo',
    },
    {
      id: 'demo-dev-iot',
      networkProfileId: DEMO_NETWORK.id,
      identityKey: 'demo:iot',
      hostname: 'esp32-sensor-lab',
      customLabel: 'Lab Temp Sensor (Demo)',
      notes: null,
      ipAddress: '192.168.50.201',
      macAddress: '24:0A:C4:11:22:33',
      isRandomizedMac: false,
      vendor: 'Espressif (ESP32)',
      deviceType: 'iot',
      status: 'offline',
      isKnown: true,
      missedScans: 4,
      discoverySource: 'demo',
      firstSeenAt: new Date(now - 12 * 86400_000).toISOString(),
      lastSeenAt: new Date(now - 4200_000).toISOString(),
      uploadBytes: 42_000_000,
      downloadBytes: 18_000_000,
      uploadRateBps: 0,
      downloadRateBps: 0,
      trafficSource: 'demo',
    },
  ];
}

export function buildDemoTrafficSeries(points = 30): TrafficPointDTO[] {
  const now = Date.now();
  return Array.from({ length: points }, (_, i) => {
    const t = now - (points - 1 - i) * 60_000;
    const wave = Math.sin(i / 3) * 0.35 + 0.65;
    const downRate = Math.round((25_000_000 + wave * 40_000_000) * (0.85 + (i % 4) * 0.08));
    const upRate = Math.round((6_000_000 + wave * 12_000_000) * (0.9 + (i % 3) * 0.06));
    return {
      timestamp: new Date(t).toISOString(),
      downloadRateBps: downRate,
      uploadRateBps: upRate,
      downloadBytes: Math.round((downRate / 8) * 60),
      uploadBytes: Math.round((upRate / 8) * 60),
      source: 'demo',
    };
  });
}

export function buildDemoDailyUsage(): TrafficPointDTO[] {
  const now = Date.now();
  return Array.from({ length: 7 }, (_, i) => {
    const d = now - (6 - i) * 86400_000;
    const downBytes = (8 + (i % 3) * 5 + i * 1.4) * 1_073_741_824;
    const upBytes = (2 + (i % 2) * 1.8 + i * 0.5) * 1_073_741_824;
    return {
      timestamp: new Date(d).toISOString(),
      downloadBytes: Math.round(downBytes),
      uploadBytes: Math.round(upBytes),
      downloadRateBps: 0,
      uploadRateBps: 0,
      source: 'demo',
    };
  });
}

export function buildDemoDns(): DnsActivityDTO[] {
  const domains = [
    ['github.com', '192.168.50.42', 'demo-dev-ws', 'Primary Workstation (Demo)'],
    ['api.github.com', '192.168.50.42', 'demo-dev-ws', 'Primary Workstation (Demo)'],
    ['cloudflare-dns.com', '192.168.50.1', 'demo-dev-gw', 'Core Router (Demo)'],
    ['netflix.com', '192.168.50.88', 'demo-dev-tv', 'living-room-tv'],
    ['registry.npmjs.org', '192.168.50.42', 'demo-dev-ws', 'Primary Workstation (Demo)'],
    ['synology.com', '192.168.50.10', 'demo-dev-nas', 'Office NAS (Demo)'],
    ['icloud.com', '192.168.50.144', 'demo-dev-phone', 'iphone-guest'],
  ];
  const now = Date.now();
  return domains.map(([domain, deviceIp, deviceId, deviceName], idx) => ({
    id: `demo-dns-${idx}`,
    networkProfileId: DEMO_NETWORK.id,
    deviceId,
    deviceName,
    deviceIp,
    domain,
    recordType: idx % 3 === 0 ? 'AAAA' : 'A',
    responseStatus: idx === 6 ? 'NOERROR' : 'NOERROR',
    source: 'demo',
    queriedAt: new Date(now - idx * 140_000).toISOString(),
  }));
}

export function buildDemoEvents(): NetworkEventDTO[] {
  const now = Date.now();
  return [
    {
      id: 'demo-evt-1',
      networkProfileId: DEMO_NETWORK.id,
      deviceId: 'demo-dev-phone',
      type: 'unknown_device_discovered',
      severity: 'warning',
      title: 'Unknown Device Discovered (Demo)',
      message: 'iphone-guest (192.168.50.144) joined using a randomized MAC address.',
      metadata: { demo: true },
      occurredAt: new Date(now - 900_000).toISOString(),
    },
    {
      id: 'demo-evt-2',
      networkProfileId: DEMO_NETWORK.id,
      deviceId: 'demo-dev-iot',
      type: 'device_disconnected',
      severity: 'info',
      title: 'Device Disconnected (Demo)',
      message: 'Lab Temp Sensor was not seen for 4 consecutive scans.',
      metadata: { demo: true },
      occurredAt: new Date(now - 4200_000).toISOString(),
    },
    {
      id: 'demo-evt-3',
      networkProfileId: DEMO_NETWORK.id,
      deviceId: null,
      type: 'monitoring_started',
      severity: 'info',
      title: 'Demo Mode Active',
      message: 'Viewing clearly labeled sample telemetry. Disable Demo Mode in Settings for live data.',
      metadata: { demo: true },
      occurredAt: new Date(now - 7200_000).toISOString(),
    },
  ];
}

export function buildDemoAlerts(): AlertDTO[] {
  return [
    {
      id: 'demo-alert-1',
      networkProfileId: DEMO_NETWORK.id,
      eventId: 'demo-evt-1',
      ruleType: 'unknown_device_discovered',
      severity: 'warning',
      title: 'Unknown Device Discovered (Demo)',
      message: 'iphone-guest (192.168.50.144) joined NetScope-Lab-WiFi with a randomized MAC.',
      acknowledged: false,
      acknowledgedAt: null,
      createdAt: new Date(Date.now() - 900_000).toISOString(),
    },
  ];
}

export function buildDemoDashboard(): DashboardSummaryDTO {
  const devices = buildDemoDevices();
  const liveSeries = buildDemoTrafficSeries(30);
  const dailyUsage = buildDemoDailyUsage();
  const last = liveSeries[liveSeries.length - 1];
  const topDevices = devices
    .map((d) => ({
      deviceId: d.id,
      name: d.customLabel || d.hostname || d.ipAddress || 'Unknown',
      ipAddress: d.ipAddress,
      uploadBytes: d.uploadBytes ?? 0,
      downloadBytes: d.downloadBytes ?? 0,
      totalBytes: (d.uploadBytes ?? 0) + (d.downloadBytes ?? 0),
      source: 'demo',
    }))
    .sort((a, b) => b.totalBytes - a.totalBytes)
    .slice(0, 6);

  return {
    activeNetwork: DEMO_NETWORK,
    totalDevices: devices.length,
    activeDevices: devices.filter((d) => d.status === 'online').length,
    unknownDevices: devices.filter((d) => !d.isKnown).length,
    totalDownloadBytes: devices.reduce((s, d) => s + (d.downloadBytes ?? 0), 0),
    totalUploadBytes: devices.reduce((s, d) => s + (d.uploadBytes ?? 0), 0),
    currentDownloadRateBps: last.downloadRateBps,
    currentUploadRateBps: last.uploadRateBps,
    trafficSource: 'demo',
    perDeviceTrafficAvailable: true,
    dnsQueriesLast24h: 1248,
    dnsAvailable: true,
    unreadAlerts: 1,
    liveSeries,
    dailyUsage,
    topDevices,
    latestEvents: buildDemoEvents(),
    demoMode: true,
  };
}
