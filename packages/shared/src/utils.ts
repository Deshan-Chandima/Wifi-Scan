export function normalizeMac(mac: string | null | undefined): string | null {
  if (!mac) return null;
  const cleaned = mac.trim().replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (cleaned.length !== 12) return null;
  if (cleaned === '000000000000' || cleaned === 'FFFFFFFFFFFF') return null;
  return cleaned.match(/.{2}/g)!.join(':');
}

export function isRandomizedMac(mac: string | null | undefined): boolean {
  const normalized = normalizeMac(mac);
  if (!normalized) return false;
  const firstOctet = parseInt(normalized.slice(0, 2), 16);
  // IEEE 802 locally administered address bit (bit 1 of first octet) and unicast (bit 0 = 0)
  return (firstOctet & 0x02) === 0x02 && (firstOctet & 0x01) === 0x00;
}

export function isValidIpv4(ip: string | null | undefined): boolean {
  if (!ip) return false;
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

export function formatBytes(bytes: number | null | undefined, decimals = 2): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'N/A';
  if (bytes === 0) return '0 B';
  const sign = bytes < 0 ? '-' : '';
  const abs = Math.abs(bytes);
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(abs) / Math.log(k)), sizes.length - 1);
  const value = abs / Math.pow(k, i);
  return `${sign}${value.toFixed(i === 0 ? 0 : decimals)} ${sizes[i]}`;
}

export function formatBitrate(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return 'N/A';
  if (bps <= 0) return '0 bps';
  const units = ['bps', 'Kbps', 'Mbps', 'Gbps'];
  let val = bps;
  let idx = 0;
  while (val >= 1000 && idx < units.length - 1) {
    val /= 1000;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : val >= 100 ? 0 : 1)} ${units[idx]}`;
}

export function formatByteRate(bytesPerSec: number | null | undefined): string {
  if (bytesPerSec === null || bytesPerSec === undefined || !Number.isFinite(bytesPerSec)) return 'N/A';
  return `${formatBytes(bytesPerSec, 1)}/s`;
}

export function normalizeDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.+$/, '');
}

export function subnetMaskToPrefix(mask: string): number {
  if (!isValidIpv4(mask)) return 24;
  const bits = mask
    .split('.')
    .map((n) => Number(n).toString(2).padStart(8, '0'))
    .join('');
  const firstZero = bits.indexOf('0');
  return firstZero === -1 ? 32 : firstZero;
}

export function computeSubnetCidr(ip: string, mask: string): string {
  if (!isValidIpv4(ip) || !isValidIpv4(mask)) return `${ip}/24`;
  const ipParts = ip.split('.').map(Number);
  const maskParts = mask.split('.').map(Number);
  const net = ipParts.map((part, i) => part & maskParts[i]).join('.');
  const prefix = subnetMaskToPrefix(mask);
  return `${net}/${prefix}`;
}

export function dataSourceLabel(source: string): string {
  const labels: Record<string, string> = {
    'discovery:arp': 'ARP Scan',
    'discovery:neighbor': 'Neighbor Table',
    'discovery:icmp': 'ICMP Ping',
    'discovery:mdns': 'mDNS',
    'router:dhcp': 'Router DHCP',
    'router:snmp': 'SNMP',
    'router:mikrotik': 'MikroTik API',
    'router:openwrt': 'OpenWrt',
    'router:unifi': 'UniFi API',
    'router:tplink': 'TP-Link API',
    'router:omada': 'Omada API',
    'router:generic-rest': 'REST API',
    'flow:netflow': 'NetFlow',
    'flow:ipfix': 'IPFIX',
    'flow:sflow': 'sFlow',
    'dns:router': 'Router DNS Logs',
    'dns:pihole': 'Pi-hole API',
    'dns:adguard': 'AdGuard Home',
    'dns:syslog': 'DNS Syslog',
    'dns:logfile': 'DNS Log File',
    demo: 'Demo Data',
    unavailable: 'Unavailable',
  };
  return labels[source] ?? source;
}
