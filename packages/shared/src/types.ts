export type ConnectionType = 'wifi' | 'ethernet' | 'virtual' | 'loopback' | 'unknown';
export type DeviceStatus = 'online' | 'idle' | 'offline' | 'unknown';
export type DeviceType =
  | 'router'
  | 'computer'
  | 'phone'
  | 'tablet'
  | 'tv'
  | 'iot'
  | 'printer'
  | 'camera'
  | 'console'
  | 'server'
  | 'nas'
  | 'ap'
  | 'unknown';

export type RouterAdapterType =
  | 'snmp'
  | 'mikrotik'
  | 'openwrt'
  | 'unifi'
  | 'tplink'
  | 'omada'
  | 'generic-rest';

export type RouterConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type RouterAuthStatus = 'unauthenticated' | 'authenticated' | 'failed' | 'not_required';

export type EventSeverity = 'info' | 'warning' | 'critical';
export type NetworkEventType =
  | 'device_discovered'
  | 'unknown_device_discovered'
  | 'device_disconnected'
  | 'device_reconnected'
  | 'network_changed'
  | 'high_bandwidth'
  | 'router_connection_failed'
  | 'router_connected'
  | 'monitoring_started'
  | 'monitoring_stopped'
  | 'dns_connector_error';

export type DataSource =
  | 'discovery:arp'
  | 'discovery:neighbor'
  | 'discovery:icmp'
  | 'discovery:mdns'
  | 'router:dhcp'
  | 'router:snmp'
  | 'router:mikrotik'
  | 'router:openwrt'
  | 'router:unifi'
  | 'router:tplink'
  | 'router:omada'
  | 'router:generic-rest'
  | 'flow:netflow'
  | 'flow:ipfix'
  | 'flow:sflow'
  | 'dns:router'
  | 'dns:pihole'
  | 'dns:adguard'
  | 'dns:syslog'
  | 'dns:logfile'
  | 'demo'
  | 'unavailable';

export interface RouterCapabilities {
  deviceInventory: boolean;
  dhcpLeases: boolean;
  interfaceStatistics: boolean;
  perDeviceTraffic: boolean;
  dnsLogs: boolean;
  dnsStatistics: boolean;
  signalStrength: boolean;
  notes: string[];
  unsupportedReasons: Partial<Record<
    | 'deviceInventory'
    | 'dhcpLeases'
    | 'interfaceStatistics'
    | 'perDeviceTraffic'
    | 'dnsLogs'
    | 'dnsStatistics'
    | 'signalStrength',
    string
  >>;
}

export interface AdapterConfig {
  id?: string;
  name: string;
  adapterType: RouterAdapterType;
  host: string;
  port: number;
  username?: string;
  password?: string;
  apiToken?: string;
  snmpVersion?: 'v2c' | 'v3';
  snmpCommunity?: string;
  snmpAuthProtocol?: 'SHA' | 'MD5';
  snmpPrivProtocol?: 'AES' | 'DES';
  snmpAuthKey?: string;
  snmpPrivKey?: string;
  tlsVerify?: boolean;
  useHttps?: boolean;
  site?: string;
  basePath?: string;
  sshMode?: boolean;
  endpoints?: {
    devices?: string;
    interfaces?: string;
    dhcp?: string;
    dns?: string;
    stats?: string;
  };
  timeoutMs?: number;
}

export interface RouterDiscoveredDevice {
  hostname?: string;
  ipAddress?: string;
  macAddress?: string;
  vendor?: string;
  signalDbm?: number;
  uploadBytes?: number;
  downloadBytes?: number;
  uploadRateBps?: number;
  downloadRateBps?: number;
  source: DataSource;
  rawType?: string;
}

export interface RouterInterfaceStat {
  name: string;
  rxBytes: number;
  txBytes: number;
  rxRateBps?: number;
  txRateBps?: number;
  status: 'up' | 'down' | 'unknown';
  speedMbps?: number;
  source: DataSource;
}

export interface RouterDhcpLease {
  ipAddress: string;
  macAddress: string;
  hostname?: string;
  expiresAt?: string;
  source: DataSource;
}

export interface RouterDnsEntry {
  domain: string;
  deviceIp: string;
  recordType: string;
  responseStatus: string;
  queriedAt: string;
  source: DataSource;
}

export interface RouterDnsStatistics {
  totalQueries: number;
  blockedQueries?: number;
  uniqueDomains?: number;
  topDomains: Array<{ domain: string; count: number }>;
  entries: RouterDnsEntry[];
  source: DataSource;
}

export interface RouterDetectionResult {
  detected: boolean;
  confidence: number;
  adapterType: RouterAdapterType;
  model?: string;
  firmwareVersion?: string;
  reason: string;
}

export interface RouterAdapter {
  readonly type: RouterAdapterType;
  readonly displayName: string;
  detect(host: string, options?: Partial<AdapterConfig>): Promise<RouterDetectionResult>;
  connect(config: AdapterConfig): Promise<void>;
  authenticate(config: AdapterConfig): Promise<{ authenticated: boolean; message?: string }>;
  getConnectedDevices(): Promise<RouterDiscoveredDevice[]>;
  getInterfaceStatistics(): Promise<RouterInterfaceStat[]>;
  getDHCPLeases(): Promise<RouterDhcpLease[]>;
  getDNSStatistics(): Promise<RouterDnsStatistics | null>;
  getCapabilities(): RouterCapabilities;
  disconnect(): Promise<void>;
}

export interface NetworkProfileDTO {
  id: string;
  fingerprint: string;
  name: string;
  ssid: string | null;
  bssid: string | null;
  interfaceName: string;
  connectionType: string;
  localIp: string | null;
  gatewayIp: string | null;
  gatewayMac: string | null;
  subnetMask: string | null;
  subnetCidr: string | null;
  dnsServers: string[];
  isActive: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface NetworkInterfaceDTO {
  id: string;
  name: string;
  description: string | null;
  connectionType: string;
  ipv4Address: string | null;
  subnetMask: string | null;
  macAddress: string | null;
  gatewayIp: string | null;
  dnsServers: string[];
  ssid: string | null;
  status: string;
  isWifi: boolean;
  isSelected: boolean;
  updatedAt: string;
}

export interface DeviceDTO {
  id: string;
  networkProfileId: string;
  identityKey: string;
  hostname: string | null;
  customLabel: string | null;
  notes: string | null;
  ipAddress: string | null;
  macAddress: string | null;
  isRandomizedMac: boolean;
  vendor: string | null;
  deviceType: string;
  status: string;
  isKnown: boolean;
  missedScans: number;
  discoverySource: string;
  firstSeenAt: string;
  lastSeenAt: string;
  uploadBytes: number | null;
  downloadBytes: number | null;
  uploadRateBps: number | null;
  downloadRateBps: number | null;
  trafficSource: string;
}

export interface RouterConnectionDTO {
  id: string;
  networkProfileId: string;
  name: string;
  adapterType: RouterAdapterType;
  host: string;
  port: number;
  username: string | null;
  hasCredential: boolean;
  tlsVerify: boolean;
  options: Record<string, unknown>;
  status: RouterConnectionStatus;
  authStatus: RouterAuthStatus;
  capabilities: RouterCapabilities;
  firmwareVersion: string | null;
  model: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrafficPointDTO {
  timestamp: string;
  uploadBytes: number;
  downloadBytes: number;
  uploadRateBps: number;
  downloadRateBps: number;
  source: string;
}

export interface DnsActivityDTO {
  id: string;
  networkProfileId: string;
  deviceId: string | null;
  deviceName?: string | null;
  deviceIp: string;
  domain: string;
  recordType: string;
  responseStatus: string;
  source: string;
  queriedAt: string;
}

export interface NetworkEventDTO {
  id: string;
  networkProfileId: string | null;
  deviceId: string | null;
  type: string;
  severity: EventSeverity;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  occurredAt: string;
}

export interface AlertDTO {
  id: string;
  networkProfileId: string | null;
  eventId: string | null;
  ruleType: string;
  severity: EventSeverity;
  title: string;
  message: string;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface AlertThresholds {
  highBandwidthMbps: number;
  alertOnNewDevice: boolean;
  alertOnUnknownDevice: boolean;
  alertOnDeviceDisconnect: boolean;
  alertOnNetworkChange: boolean;
  alertOnRouterFailure: boolean;
}

export interface DnsConnectorConfig {
  id: string;
  name: string;
  type: 'pihole' | 'adguard' | 'logfile' | 'syslog';
  enabled: boolean;
  url?: string;
  username?: string;
  credentialRef?: string;
  logPath?: string;
  pollIntervalSec?: number;
  lastSyncAt?: string | null;
  lastError?: string | null;
  status?: 'connected' | 'error' | 'idle';
}

export interface MonitoringConfigDTO {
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
  dnsConnectors: DnsConnectorConfig[];
  retentionDays: number;
  alertThresholds: AlertThresholds;
  autoStart: boolean;
  minimizeToTray: boolean;
  demoModeEnabled: boolean;
  authorizedAcknowledged: boolean;
}

export interface SystemStatusDTO {
  monitoringRunning: boolean;
  scanningInProgress: boolean;
  activeNetwork: NetworkProfileDTO | null;
  demoMode: boolean;
  npcap: {
    installed: boolean;
    installPathsChecked: string[];
    guidanceUrl: string;
    message: string;
  };
  pythonAgent: {
    available: boolean;
    version: string | null;
    scapyAvailable: boolean;
    message: string;
  };
  collectors: {
    netflowActive: boolean;
    netflowPort: number;
    sflowActive: boolean;
    sflowPort: number;
    dnsSyslogActive: boolean;
    dnsSyslogPort: number;
  };
  trafficCapability: {
    perDeviceAvailable: boolean;
    gatewayAvailable: boolean;
    activeSources: string[];
    limitationMessage: string | null;
  };
  dnsCapability: {
    available: boolean;
    activeSources: string[];
    limitationMessage: string | null;
  };
  backendVersion: string;
  uptimeSec: number;
  isElevated: boolean;
}

export interface DashboardSummaryDTO {
  activeNetwork: NetworkProfileDTO | null;
  totalDevices: number;
  activeDevices: number;
  unknownDevices: number;
  totalDownloadBytes: number | null;
  totalUploadBytes: number | null;
  currentDownloadRateBps: number | null;
  currentUploadRateBps: number | null;
  trafficSource: string;
  perDeviceTrafficAvailable: boolean;
  dnsQueriesLast24h: number;
  dnsAvailable: boolean;
  unreadAlerts: number;
  liveSeries: TrafficPointDTO[];
  dailyUsage: TrafficPointDTO[];
  topDevices: Array<{
    deviceId: string;
    name: string;
    ipAddress: string | null;
    uploadBytes: number;
    downloadBytes: number;
    totalBytes: number;
    source: string;
  }>;
  latestEvents: NetworkEventDTO[];
  demoMode: boolean;
}

export * from './utils';
