import { describe, expect, it } from 'vitest';
import {
  computeSubnetCidr,
  formatBitrate,
  formatBytes,
  isRandomizedMac,
  isValidIpv4,
  normalizeDomain,
  normalizeMac,
} from '@netscope/shared';

describe('shared network utilities', () => {
  it('normalizes MAC addresses and rejects invalid/broadcast values', () => {
    expect(normalizeMac('aa-bb-cc-dd-ee-ff')).toBe('AA:BB:CC:DD:EE:FF');
    expect(normalizeMac('aabb.ccdd.eeff')).toBe('AA:BB:CC:DD:EE:FF');
    expect(normalizeMac('ff:ff:ff:ff:ff:ff')).toBeNull();
    expect(normalizeMac('00:00:00:00:00:00')).toBeNull();
    expect(normalizeMac('invalid')).toBeNull();
  });

  it('detects locally administered randomized MAC addresses', () => {
    expect(isRandomizedMac('DA:14:9B:62:3E:19')).toBe(true); // 0xDA & 0x02 === 0x02
    expect(isRandomizedMac('02:00:00:11:22:33')).toBe(true);
    expect(isRandomizedMac('00:11:32:9C:44:02')).toBe(false); // Synology OUI
    expect(isRandomizedMac('48:51:B7:AA:12:90')).toBe(false); // Intel OUI
  });

  it('validates IPv4 and computes subnet CIDR accurately', () => {
    expect(isValidIpv4('192.168.1.42')).toBe(true);
    expect(isValidIpv4('256.1.1.1')).toBe(false);
    expect(isValidIpv4('10.0.0')).toBe(false);
    expect(computeSubnetCidr('192.168.1.42', '255.255.255.0')).toBe('192.168.1.0/24');
    expect(computeSubnetCidr('10.12.34.56', '255.255.0.0')).toBe('10.12.0.0/16');
  });

  it('formats bytes and bitrates cleanly', () => {
    expect(formatBytes(null)).toBe('N/A');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.00 KB');
    expect(formatBytes(1024 ** 3)).toBe('1.00 GB');
    expect(formatBitrate(25_500_000)).toBe('25.5 Mbps');
    expect(formatBitrate(null)).toBe('N/A');
  });

  it('normalizes domain names', () => {
    expect(normalizeDomain('  API.GitHub.COM.  ')).toBe('api.github.com');
  });
});
