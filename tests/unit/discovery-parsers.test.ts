import { describe, expect, it } from 'vitest';
import {
  parseArpTable,
  parseIpconfigDns,
  parseNetshWlanInterfaces,
  parsePingRttMs,
  parseRoutePrintGateway,
} from '../../apps/backend/src/discovery/parsers';
import { inferDeviceType, lookupVendor } from '../../apps/backend/src/discovery/oui';
import { buildNetworkFingerprint } from '../../apps/backend/src/discovery/networkDetector';
import { deriveIdentityKey } from '../../apps/backend/src/discovery/discoveryEngine';

describe('discovery parsers & identity', () => {
  it('parses Windows netsh wlan show interfaces output', () => {
    const sample = `
There is 1 interface on the system:

    Name                   : Wi-Fi
    Description            : Intel(R) Wi-Fi 6E AX211
    State                  : connected
    SSID                   : Office-Net
    AP BSSID               : dc:9f:db:10:22:01
    Radio type             : 802.11ax
    Signal                 : 88%
`;
    const parsed = parseNetshWlanInterfaces(sample);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].interfaceName).toBe('Wi-Fi');
    expect(parsed[0].ssid).toBe('Office-Net');
    expect(parsed[0].bssid).toBe('DC:9F:DB:10:22:01');
    expect(parsed[0].signalPercent).toBe(88);
  });

  it('parses Windows arp -a table and filters multicast/broadcast', () => {
    const sample = `
Interface: 192.168.1.42 --- 0x9
  Internet Address      Physical Address      Type
  192.168.1.1           dc-9f-db-10-22-01     dynamic
  192.168.1.10          00-11-32-9c-44-02     dynamic
  192.168.1.255         ff-ff-ff-ff-ff-ff     static
  224.0.0.22            01-00-5e-00-00-16     static
`;
    const entries = parseArpTable(sample);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ ipAddress: '192.168.1.1', macAddress: 'DC:9F:DB:10:22:01' });
    expect(entries[1]).toMatchObject({ ipAddress: '192.168.1.10', macAddress: '00:11:32:9C:44:02' });
  });

  it('parses default gateway and DNS servers', () => {
    const route = `
Network Destination        Netmask          Gateway       Interface  Metric
          0.0.0.0          0.0.0.0      192.168.1.1     192.168.1.42     35
`;
    expect(parseRoutePrintGateway(route, '192.168.1.42')).toBe('192.168.1.1');

    const ipcfg = `
Wireless LAN adapter Wi-Fi:

   DNS Servers . . . . . . . . . . . : 192.168.1.1
                                       1.1.1.1

Ethernet adapter Ethernet:
`;
    expect(parseIpconfigDns(ipcfg)['Wi-Fi']).toEqual(['192.168.1.1', '1.1.1.1']);
  });

  it('parses ping RTT and offline states', () => {
    expect(parsePingRttMs('Reply from 192.168.1.1: bytes=32 time=4ms TTL=64')).toEqual({ alive: true, rttMs: 4 });
    expect(parsePingRttMs('Request timed out.')).toEqual({ alive: false, rttMs: null });
  });

  it('resolves vendor OUIs, device types, and randomized MAC identity keys', () => {
    expect(lookupVendor('00:11:32:9C:44:02')).toBe('Synology');
    expect(lookupVendor('DA:14:9B:62:3E:19')).toBe('Private / Randomized MAC');
    expect(inferDeviceType({ vendor: 'Synology', hostname: 'ds923' })).toBe('nas');
    expect(inferDeviceType({ ipAddress: '192.168.1.1', gatewayIp: '192.168.1.1' })).toBe('router');

    expect(deriveIdentityKey('192.168.1.50', '00:11:32:9C:44:02')).toEqual({
      identityKey: 'mac:00:11:32:9C:44:02',
      isRandom: false,
    });
    expect(deriveIdentityKey('192.168.1.50', 'DA:14:9B:62:3E:19')).toEqual({
      identityKey: 'rmac:DA:14:9B:62:3E:19',
      isRandom: true,
    });
  });

  it('isolates network fingerprints even for identical SSIDs on different routers', () => {
    const a = buildNetworkFingerprint({
      ssid: 'HomeWiFi',
      gatewayMac: 'AA:BB:CC:11:22:33',
      subnetCidr: '192.168.1.0/24',
      interfaceName: 'Wi-Fi',
    });
    const b = buildNetworkFingerprint({
      ssid: 'HomeWiFi',
      gatewayMac: 'DD:EE:FF:44:55:66',
      subnetCidr: '192.168.1.0/24',
      interfaceName: 'Wi-Fi',
    });
    expect(a).not.toBe(b);
  });
});
