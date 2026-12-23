import { isValidIpv4, normalizeMac } from '@netscope/shared';

export interface ParsedWlanInfo {
  interfaceName?: string;
  description?: string;
  state?: string;
  ssid?: string;
  bssid?: string;
  signalPercent?: number;
  radioType?: string;
}

export interface ParsedArpEntry {
  ipAddress: string;
  macAddress: string;
  type: 'dynamic' | 'static' | 'other';
  interfaceIp?: string;
}

export function parseNetshWlanInterfaces(output: string): ParsedWlanInfo[] {
  const results: ParsedWlanInfo[] = [];
  const lines = output.split(/\r?\n/);
  let current: ParsedWlanInfo | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const match = line.match(/^([^:]+?)\s*:\s*(.*)$/);
    if (!match) continue;
    const key = match[1].trim().toLowerCase();
    const val = match[2].trim();

    if (key === 'name') {
      if (current && current.interfaceName) results.push(current);
      current = { interfaceName: val };
      continue;
    }
    if (!current) continue;

    if (key === 'description') current.description = val;
    else if (key === 'state') current.state = val.toLowerCase();
    else if (key === 'ssid') current.ssid = val || undefined;
    else if (key === 'bssid' || key === 'ap bssid') current.bssid = normalizeMac(val) ?? undefined;
    else if (key === 'radio type') current.radioType = val;
    else if (key === 'signal') {
      const pct = parseInt(val.replace('%', ''), 10);
      if (Number.isFinite(pct)) current.signalPercent = pct;
    }
  }

  if (current && current.interfaceName) results.push(current);
  return results;
}

export function parseArpTable(output: string): ParsedArpEntry[] {
  const entries: ParsedArpEntry[] = [];
  const lines = output.split(/\r?\n/);
  let currentInterfaceIp: string | undefined;

  for (const line of lines) {
    const ifaceMatch = line.match(/Interface:\s+(\d+\.\d+\.\d+\.\d+)/i);
    if (ifaceMatch) {
      currentInterfaceIp = ifaceMatch[1];
      continue;
    }

    // Windows format: 192.168.1.1    aa-bb-cc-dd-ee-ff    dynamic
    const winMatch = line.match(/^\s*(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F]{2}(?:[:-][0-9a-fA-F]{2}){5})\s+(\w+)/);
    if (winMatch) {
      const ip = winMatch[1];
      const mac = normalizeMac(winMatch[2]);
      const kind = winMatch[3].toLowerCase();
      if (!isValidIpv4(ip) || !mac) continue;
      // Skip multicast / broadcast
      const firstOctet = Number(ip.split('.')[0]);
      if (firstOctet >= 224 || ip.endsWith('.255')) continue;
      entries.push({
        ipAddress: ip,
        macAddress: mac,
        type: kind === 'dynamic' ? 'dynamic' : kind === 'static' ? 'static' : 'other',
        interfaceIp: currentInterfaceIp,
      });
      continue;
    }

    // Linux/macOS fallback format: ? (192.168.1.1) at aa:bb:cc:dd:ee:ff ...
    const nixMatch = line.match(/\((\d+\.\d+\.\d+\.\d+)\)\s+at\s+([0-9a-fA-F]{1,2}(?::[0-9a-fA-F]{1,2}){5})/);
    if (nixMatch) {
      const ip = nixMatch[1];
      const padded = nixMatch[2]
        .split(':')
        .map((seg) => seg.padStart(2, '0'))
        .join(':');
      const mac = normalizeMac(padded);
      if (!isValidIpv4(ip) || !mac) continue;
      entries.push({
        ipAddress: ip,
        macAddress: mac,
        type: 'dynamic',
      });
    }
  }

  return entries;
}

export function parseRoutePrintGateway(output: string, preferredLocalIp?: string): string | null {
  const lines = output.split(/\r?\n/);
  const candidates: Array<{ gateway: string; ifaceIp: string; metric: number }> = [];

  for (const line of lines) {
    // 0.0.0.0   0.0.0.0   192.168.1.1   192.168.1.42   35
    const m = line.match(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)/);
    if (m && isValidIpv4(m[1])) {
      candidates.push({
        gateway: m[1],
        ifaceIp: m[2],
        metric: Number(m[3]),
      });
    }
  }

  if (candidates.length === 0) return null;
  if (preferredLocalIp) {
    const exact = candidates.find((c) => c.ifaceIp === preferredLocalIp);
    if (exact) return exact.gateway;
  }
  candidates.sort((a, b) => a.metric - b.metric);
  return candidates[0].gateway;
}

export function parseIpconfigDns(output: string): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  const lines = output.split(/\r?\n/);
  let currentAdapter: string | null = null;
  let readingDns = false;

  for (const raw of lines) {
    if (!raw.trim()) {
      readingDns = false;
      continue;
    }

    const headerMatch = raw.match(/^(?:Ethernet|Wireless LAN|Unknown|PPP|Tunnel)\s+adapter\s+(.+):$/i);
    if (headerMatch) {
      currentAdapter = headerMatch[1].trim();
      map[currentAdapter] = map[currentAdapter] || [];
      readingDns = false;
      continue;
    }

    if (!currentAdapter) continue;

    if (/DNS Servers/i.test(raw)) {
      readingDns = true;
      const ipMatch = raw.match(/:\s*(\d+\.\d+\.\d+\.\d+)/);
      if (ipMatch && isValidIpv4(ipMatch[1])) {
        map[currentAdapter].push(ipMatch[1]);
      }
      continue;
    }

    if (readingDns && /^\s+\d+\.\d+\.\d+\.\d+/.test(raw)) {
      const ip = raw.trim().split(/\s+/)[0];
      if (isValidIpv4(ip)) map[currentAdapter].push(ip);
    } else if (readingDns && !/^\s+[0-9a-fA-F:]+%?\d*$/.test(raw)) {
      readingDns = false;
    }
  }

  return map;
}

export function parsePingRttMs(output: string): { alive: boolean; rttMs: number | null } {
  const lower = output.toLowerCase();
  if (
    lower.includes('unreachable') ||
    lower.includes('request timed out') ||
    lower.includes('100% loss') ||
    lower.includes('100% packet loss')
  ) {
    return { alive: false, rttMs: null };
  }

  const winRtt = output.match(/time[=<]\s*(\d+(?:\.\d+)?)\s*ms/i);
  if (winRtt) {
    return { alive: true, rttMs: Number(winRtt[1]) };
  }
  if (lower.includes('ttl=')) {
    return { alive: true, rttMs: 1 };
  }
  return { alive: false, rttMs: null };
}
