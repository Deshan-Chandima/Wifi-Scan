import { isRandomizedMac, normalizeMac } from '@netscope/shared';
import type { DeviceType } from '@netscope/shared';

/**
 * Curated offline IEEE OUI prefix table (first 3 octets, uppercase colon-separated).
 * Used locally with zero external network lookups.
 */
const OUI_TABLE: Record<string, string> = {
  '00:0C:29': 'VMware',
  '00:50:56': 'VMware',
  '08:00:27': 'Oracle VirtualBox',
  '00:15:5D': 'Microsoft Hyper-V',
  'D8:3A:DD': 'Raspberry Pi',
  'B8:27:EB': 'Raspberry Pi',
  'DC:A6:32': 'Raspberry Pi',
  'E4:5F:01': 'Raspberry Pi',
  '28:CD:C1': 'Raspberry Pi',
  '24:0A:C4': 'Espressif (ESP32)',
  '30:AE:A4': 'Espressif (ESP32)',
  '7C:DF:A1': 'Espressif (ESP32)',
  '84:CC:A8': 'Espressif (ESP8266/32)',
  'A4:CF:12': 'Espressif',
  'EC:FA:BC': 'Espressif',
  '00:18:0A': 'Cisco Meraki',
  '00:1A:A1': 'Cisco',
  'F4:CF:E2': 'Cisco',
  '04:18:D6': 'Ubiquiti',
  '18:E8:29': 'Ubiquiti',
  '24:A4:3C': 'Ubiquiti',
  '44:D9:E7': 'Ubiquiti',
  '68:72:51': 'Ubiquiti',
  '74:83:C2': 'Ubiquiti',
  '78:8A:20': 'Ubiquiti',
  '80:2A:A8': 'Ubiquiti',
  'DC:9F:DB': 'Ubiquiti',
  'F0:9F:C2': 'Ubiquiti',
  'FC:EC:DA': 'Ubiquiti',
  '00:0C:42': 'MikroTik',
  '08:55:31': 'MikroTik',
  '18:FD:74': 'MikroTik',
  '2C:C8:1B': 'MikroTik',
  '48:8F:5A': 'MikroTik',
  '4C:5E:0C': 'MikroTik',
  '64:D1:54': 'MikroTik',
  '74:4D:28': 'MikroTik',
  'B8:69:F4': 'MikroTik',
  'C4:AD:34': 'MikroTik',
  'CC:2D:E0': 'MikroTik',
  'D4:CA:6D': 'MikroTik',
  'E4:8D:8C': 'MikroTik',
  '00:31:92': 'TP-Link',
  '14:CC:20': 'TP-Link',
  '18:A6:F7': 'TP-Link',
  '30:B5:C2': 'TP-Link',
  '50:C7:BF': 'TP-Link',
  '60:32:B1': 'TP-Link',
  '84:16:F9': 'TP-Link',
  '98:DA:C4': 'TP-Link',
  'A0:F3:C1': 'TP-Link',
  'B0:4E:26': 'TP-Link',
  'C0:06:C3': 'TP-Link',
  'D8:07:B6': 'TP-Link',
  'E8:DE:27': 'TP-Link',
  'F4:F2:6D': 'TP-Link',
  '04:A1:51': 'Netgear',
  '28:C6:8E': 'Netgear',
  '30:46:9A': 'Netgear',
  'A4:2B:8C': 'Netgear',
  'C4:04:15': 'Netgear',
  '04:D4:C4': 'ASUS',
  '10:C3:7B': 'ASUS',
  '1C:87:2C': 'ASUS',
  '2C:56:DC': 'ASUS',
  '38:D5:47': 'ASUS',
  '50:46:5D': 'ASUS',
  'AC:9E:17': 'ASUS',
  'F0:79:59': 'ASUS',
  '00:1B:63': 'Apple',
  '00:25:00': 'Apple',
  '04:0C:CE': 'Apple',
  '14:10:9F': 'Apple',
  '28:CF:E9': 'Apple',
  '3C:07:54': 'Apple',
  '40:A6:D9': 'Apple',
  '5C:F9:38': 'Apple',
  '60:F8:1D': 'Apple',
  '70:56:81': 'Apple',
  '7C:D1:C3': 'Apple',
  '88:66:5A': 'Apple',
  'A4:5E:60': 'Apple',
  'AC:BC:32': 'Apple',
  'BC:52:B7': 'Apple',
  'D0:81:7A': 'Apple',
  'DC:2B:2A': 'Apple',
  'F0:18:98': 'Apple',
  '00:12:47': 'Samsung',
  '00:16:32': 'Samsung',
  '18:3A:2D': 'Samsung',
  '24:4B:81': 'Samsung',
  '38:01:97': 'Samsung',
  '50:01:BB': 'Samsung',
  '5C:0A:5B': 'Samsung',
  '78:47:1D': 'Samsung',
  '8C:71:F8': 'Samsung',
  'A0:82:1F': 'Samsung',
  'BC:14:85': 'Samsung',
  'D0:22:BE': 'Samsung',
  'F4:7B:5E': 'Samsung',
  '00:1A:11': 'Google',
  '3C:5A:B4': 'Google',
  '54:60:09': 'Google',
  '7C:D9:5C': 'Google',
  '94:EB:2C': 'Google',
  'A4:77:33': 'Google',
  'D8:6C:63': 'Google',
  'F4:F5:D8': 'Google',
  '00:1B:21': 'Intel',
  '00:1E:64': 'Intel',
  '18:1D:EA': 'Intel',
  '34:13:E8': 'Intel',
  '48:51:B7': 'Intel',
  '5C:E0:C5': 'Intel',
  '68:05:CA': 'Intel',
  '78:0C:B8': 'Intel',
  '8C:EC:4B': 'Intel',
  'A0:36:9F': 'Intel',
  'B4:B6:86': 'Intel',
  'DC:71:96': 'Intel',
  'F8:94:C2': 'Intel',
  '00:E0:4C': 'Realtek',
  '52:54:00': 'QEMU/KVM',
  '00:1C:B3': 'Apple',
  '00:0D:3A': 'Microsoft',
  '28:18:78': 'Microsoft',
  '7C:1E:52': 'Microsoft',
  '00:14:EE': 'Western Digital',
  '00:11:32': 'Synology',
  '00:08:9B': 'QNAP',
  '00:17:88': 'Philips Hue',
  '00:FC:8B': 'Amazon',
  '34:D2:70': 'Amazon',
  '44:65:0D': 'Amazon',
  '68:37:E9': 'Amazon',
  '74:C2:46': 'Amazon',
  '84:D6:D0': 'Amazon',
  'A0:02:DC': 'Amazon',
  'F0:27:2D': 'Amazon',
  'FC:65:DE': 'Amazon',
  '00:1E:4F': 'Dell',
  '14:18:77': 'Dell',
  '18:03:73': 'Dell',
  '24:6E:96': 'Dell',
  'B8:CA:3A': 'Dell',
  'D4:BE:D9': 'Dell',
  '00:17:A4': 'HP',
  '10:60:4B': 'HP',
  '28:92:4A': 'HP',
  '3C:D9:2B': 'HP',
  '70:5A:0F': 'HP',
  '9C:8E:99': 'HP',
  '00:21:CC': 'Lenovo',
  '28:D2:44': 'Lenovo',
  '50:7B:9D': 'Lenovo',
  'C8:5B:76': 'Lenovo',
  '00:04:1F': 'Sony',
  '00:D9:D1': 'Sony',
  '28:0D:FC': 'Sony',
  'AC:89:95': 'Sony',
  'FC:0F:E6': 'Sony',
  '04:CF:8C': 'Xiaomi',
  '28:6C:07': 'Xiaomi',
  '34:CE:00': 'Xiaomi',
  '64:09:80': 'Xiaomi',
  '78:11:DC': 'Xiaomi',
  '9C:99:A0': 'Xiaomi',
  'B0:E2:35': 'Xiaomi',
  'F8:A4:5F': 'Xiaomi',
  '00:1E:75': 'LG',
  '10:68:3F': 'LG',
  '64:99:5D': 'LG',
  'A8:16:B2': 'LG',
  'C4:36:6C': 'LG',
  '00:13:E8': 'Intel',
  'C8:69:CD': 'Apple',
  '94:B8:6D': 'Intel',
  '40:B0:34': 'HP',
};

export function lookupVendor(mac: string | null | undefined): string | null {
  const norm = normalizeMac(mac);
  if (!norm) return null;
  if (isRandomizedMac(norm)) return 'Private / Randomized MAC';
  const prefix = norm.slice(0, 8);
  return OUI_TABLE[prefix] ?? null;
}

export function inferDeviceType(params: {
  ipAddress?: string | null;
  gatewayIp?: string | null;
  hostname?: string | null;
  vendor?: string | null;
  rawType?: string | null;
  mdnsServices?: string[];
}): DeviceType {
  const { ipAddress, gatewayIp, hostname, vendor, rawType, mdnsServices = [] } = params;
  if (ipAddress && gatewayIp && ipAddress === gatewayIp) return 'router';

  const hay = `${hostname ?? ''} ${vendor ?? ''} ${rawType ?? ''} ${mdnsServices.join(' ')}`.toLowerCase();

  if (/\b(router|gateway|mikrotik|openwrt|routeros|edgeos|udm|fritz)\b/.test(hay)) return 'router';
  if (/\b(unifi|uap|access[- ]?point|omada|eap|ap-)\b/.test(hay)) return 'ap';
  if (/\b(synology|qnap|nas|truenas|diskstation)\b/.test(hay)) return 'nas';
  if (/\b(printer|ipp|laserjet|officejet|epson|brother|canon|hp-print|_ipp\._tcp)\b/.test(hay)) return 'printer';
  if (/\b(camera|cam|reolink|hikvision|dahua|wyze|ring|nest-cam)\b/.test(hay)) return 'camera';
  if (/\b(xbox|playstation|ps4|ps5|nintendo|switch)\b/.test(hay)) return 'console';
  if (/\b(appletv|apple-tv|chromecast|roku|firetv|shield|smart-?tv|bravia|webos|tizen|_airplay|_googlecast)\b/.test(hay)) return 'tv';
  if (/\b(ipad|tablet|tab-)\b/.test(hay)) return 'tablet';
  if (/\b(iphone|android|pixel|galaxy|oneplus|xiaomi|phone|redmi|poco|a05|a14|a15|a54|a55|samsung-sm)\b/.test(hay)) return 'phone';
  if (/\b(esp32|esp8266|espressif|hue|echo|alexa|shelly|tuya|sonoff|smartplug|iot|nest|homepod)\b/.test(hay)) return 'iot';
  if (/\b(server|proxmox|esxi|vmware|hyper-v|ubuntu|debian|raspberrypi|raspberry|docker|k8s)\b/.test(hay)) return 'server';
  if (/\b(computer|macbook|imac|desktop|laptop|thinkpad|dell|lenovo|hp|surface|windows|pc|workstation|intel)\b/.test(hay)) return 'computer';

  return 'unknown';
}
