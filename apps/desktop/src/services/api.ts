import { io, type Socket } from 'socket.io-client';
import type {
  AlertDTO,
  DashboardSummaryDTO,
  DeviceDTO,
  DnsActivityDTO,
  MonitoringConfigDTO,
  NetworkEventDTO,
  NetworkInterfaceDTO,
  NetworkProfileDTO,
  RouterAdapterType,
  RouterConnectionDTO,
  RouterDetectionResult,
  SystemStatusDTO,
  TrafficPointDTO,
} from '@netscope/shared';

interface ConnectionInfo {
  apiUrl: string;
  token: string;
  isDesktop: boolean;
}

let connCache: ConnectionInfo | null = null;
let socketInstance: Socket | null = null;

export function setBrowserSessionToken(token: string): void {
  sessionStorage.setItem('netscope_token', token.trim());
  connCache = null;
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}

export async function getConnectionInfo(): Promise<ConnectionInfo> {
  if (connCache) return connCache;
  if (window.netscope) {
    connCache = await window.netscope.getConnectionInfo();
    return connCache;
  }
  // Browser dev preview fallback
  const storedToken = sessionStorage.getItem('netscope_token') || '';
  connCache = {
    apiUrl: import.meta.env.VITE_API_URL || 'http://127.0.0.1:45721',
    token: import.meta.env.VITE_NETSCOPE_TOKEN || storedToken,
    isDesktop: false,
  };
  return connCache;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const conn = await getConnectionInfo();
  const res = await fetch(`${conn.apiUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(conn.token ? { Authorization: `Bearer ${conn.token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    let message = `HTTP ${res.status}`;
    try {
      const json = JSON.parse(text) as { error?: unknown };
      if (typeof json.error === 'string') message = json.error;
      else if (json.error) message = JSON.stringify(json.error);
    } catch {
      if (text) message = text;
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function connectSocket(): Promise<Socket> {
  if (socketInstance) return socketInstance;
  const conn = await getConnectionInfo();
  socketInstance = io(conn.apiUrl, {
    auth: { token: conn.token },
    transports: ['websocket', 'polling'],
    reconnectionDelay: 2000,
  });
  return socketInstance;
}

export interface AdapterCatalogItem {
  type: RouterAdapterType;
  displayName: string;
  defaultPort: number;
  defaultHttps: boolean;
  description: string;
  readOnlyHint: string;
}

export interface DeviceDetailsResponse {
  device: DeviceDTO;
  observations: Array<{
    id: string;
    source: string;
    ipAddress: string | null;
    macAddress: string | null;
    status: string;
    rttMs: number | null;
    observedAt: string;
  }>;
  trafficHourly: TrafficPointDTO[];
  trafficDaily: TrafficPointDTO[];
  dnsActivity: DnsActivityDTO[];
  events: NetworkEventDTO[];
  demoMode: boolean;
}

export interface TrafficResponse {
  range: string;
  series: TrafficPointDTO[];
  topDevices: Array<{
    deviceId: string;
    name: string;
    ipAddress: string | null;
    uploadBytes: number;
    downloadBytes: number;
    totalBytes: number;
    source: string;
  }>;
  capability: {
    perDeviceAvailable: boolean;
    gatewayAvailable: boolean;
    activeSources: string[];
    limitationMessage: string | null;
  };
  demoMode: boolean;
}

export interface DnsResponse {
  entries: DnsActivityDTO[];
  topDomains: Array<{ domain: string; count: number; uniqueDevices: number }>;
  totalCount: number;
  timeline: Array<{ hour: string; count: number }>;
  capability: {
    available: boolean;
    activeSources: string[];
    limitationMessage: string | null;
  };
  demoMode: boolean;
}

export const api = {
  getStatus: () => apiFetch<SystemStatusDTO>('/api/status'),
  getDashboard: () => apiFetch<DashboardSummaryDTO>('/api/dashboard'),
  startMonitoring: () => apiFetch<SystemStatusDTO>('/api/monitoring/start', { method: 'POST' }),
  stopMonitoring: () => apiFetch<SystemStatusDTO>('/api/monitoring/stop', { method: 'POST' }),
  triggerScan: () => apiFetch<{ started: boolean; discoveredCount?: number; durationMs?: number }>('/api/discovery/scan', { method: 'POST' }),
  cancelScan: () => apiFetch<{ cancelled: boolean }>('/api/discovery/cancel', { method: 'POST' }),
  getNetworks: () => apiFetch<NetworkProfileDTO[]>('/api/networks'),
  getInterfaces: () => apiFetch<NetworkInterfaceDTO[]>('/api/interfaces'),
  refreshInterfaces: () => apiFetch<{ interfaces: NetworkInterfaceDTO[]; activeProfile: NetworkProfileDTO | null }>('/api/interfaces/refresh', { method: 'POST' }),
  getDevices: () => apiFetch<DeviceDTO[]>('/api/devices'),
  getDevice: (id: string) => apiFetch<DeviceDetailsResponse>(`/api/devices/${id}`),
  updateDevice: (id: string, body: Partial<{ customLabel: string | null; notes: string | null; isKnown: boolean; deviceType: string }>) =>
    apiFetch<DeviceDTO>(`/api/devices/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  getTraffic: (range: string) => apiFetch<TrafficResponse>(`/api/traffic?range=${encodeURIComponent(range)}`),
  getDns: (params: { search?: string; deviceId?: string; hours?: number }) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.deviceId) qs.set('deviceId', params.deviceId);
    if (params.hours) qs.set('hours', String(params.hours));
    return apiFetch<DnsResponse>(`/api/dns?${qs.toString()}`);
  },
  addDnsConnector: (body: Record<string, unknown>) => apiFetch('/api/dns/connectors', { method: 'POST', body: JSON.stringify(body) }),
  deleteDnsConnector: (id: string) => apiFetch(`/api/dns/connectors/${id}`, { method: 'DELETE' }),
  getRouterCatalog: () => apiFetch<AdapterCatalogItem[]>('/api/routers/catalog'),
  detectRouters: (host?: string) => apiFetch<RouterDetectionResult[]>('/api/routers/detect', { method: 'POST', body: JSON.stringify({ host }) }),
  getRouters: () => apiFetch<RouterConnectionDTO[]>('/api/routers'),
  createRouter: (body: Record<string, unknown>) => apiFetch<RouterConnectionDTO>('/api/routers', { method: 'POST', body: JSON.stringify(body) }),
  syncRouter: (id: string) => apiFetch(`/api/routers/${id}/sync`, { method: 'POST' }),
  deleteRouter: (id: string) => apiFetch(`/api/routers/${id}`, { method: 'DELETE' }),
  getEvents: () => apiFetch<NetworkEventDTO[]>('/api/events'),
  getAlerts: () => apiFetch<AlertDTO[]>('/api/alerts'),
  ackAlert: (id: string) => apiFetch<AlertDTO>(`/api/alerts/${id}/ack`, { method: 'POST' }),
  ackAllAlerts: () => apiFetch('/api/alerts/ack-all', { method: 'POST' }),
  getConfig: () => apiFetch<MonitoringConfigDTO>('/api/config'),
  updateConfig: (body: Partial<MonitoringConfigDTO>) => apiFetch<MonitoringConfigDTO>('/api/config', { method: 'PATCH', body: JSON.stringify(body) }),
  runCleanup: () => apiFetch<{ deletedObservations: number; deletedTraffic: number; deletedDns: number; deletedEvents: number; deletedAlerts: number }>('/api/maintenance/cleanup', { method: 'POST' }),
};
