import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MikrotikAdapter } from '../../apps/backend/src/adapters/mikrotikAdapter';
import { OpenWrtAdapter } from '../../apps/backend/src/adapters/openwrtAdapter';
import { UniFiAdapter } from '../../apps/backend/src/adapters/unifiAdapter';
import { OmadaAdapter } from '../../apps/backend/src/adapters/omadaAdapter';
import { GenericRestAdapter } from '../../apps/backend/src/adapters/genericRestAdapter';
import { TpLinkAdapter } from '../../apps/backend/src/adapters/tplinkAdapter';
import { SnmpAdapter } from '../../apps/backend/src/adapters/snmpAdapter';

function startMockServer(handler: http.RequestListener): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: (server.address() as AddressInfo).port });
    });
  });
}

describe('router adapter integration tests', () => {
  let mockServer: http.Server;
  let port = 0;

  beforeAll(async () => {
    const started = await startMockServer((req, res) => {
      const url = req.url || '/';
      res.setHeader('Content-Type', 'application/json');

      // MikroTik RouterOS REST
      if (url === '/rest/system/resource') {
        res.end(JSON.stringify({ 'board-name': 'hEX S', version: '7.15' }));
        return;
      }
      if (url === '/rest/ip/arp') {
        res.end(JSON.stringify([{ address: '192.168.88.10', 'mac-address': '00:11:32:9C:44:02', comment: 'NAS' }]));
        return;
      }
      if (url === '/rest/queue/simple') {
        res.end(JSON.stringify([{ target: '192.168.88.10/32', bytes: '1000/5000' }]));
        return;
      }
      if (url === '/rest/ip/dhcp-server/lease') {
        res.end(JSON.stringify([{ address: '192.168.88.10', 'mac-address': '00:11:32:9C:44:02', 'host-name': 'ds923' }]));
        return;
      }
      if (url === '/rest/interface') {
        res.end(JSON.stringify([{ name: 'ether1', 'rx-byte': '99999', 'tx-byte': '44444', running: 'true' }]));
        return;
      }
      if (url === '/rest/ip/dns/cache') {
        res.end(JSON.stringify([{ name: 'github.com', type: 'A' }]));
        return;
      }

      // OpenWrt ubus
      if (url === '/ubus' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const parsed = JSON.parse(body) as { id: number; params: [string, string, string, unknown] };
          const [, obj, method] = parsed.params;
          if (obj === 'session' && method === 'login') {
            res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: [0, { ubus_rpc_session: 'sess123' }] }));
          } else if (obj === 'system' && method === 'board') {
            res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: [0, { model: 'GL-MT6000' }] }));
          } else if (obj === 'luci-rpc' && method === 'getHostHints') {
            res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: [0, { '48:51:B7:AA:12:90': { ipaddrs: ['192.168.1.50'], name: 'workstation' } }] }));
          } else if (obj === 'nlbwmon' && method === 'get_data') {
            res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: [0, { data: [{ mac: '48:51:B7:AA:12:90', rx_bytes: 8000, tx_bytes: 2000 }] }] }));
          } else if (obj === 'luci-rpc' && method === 'getDHCPLeases') {
            res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: [0, { dhcp_leases: [{ ipaddr: '192.168.1.50', macaddr: '48:51:B7:AA:12:90', hostname: 'workstation' }] }] }));
          } else {
            res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: [0, {}] }));
          }
        });
        return;
      }

      // UniFi standalone mock
      if (url === '/api/login') {
        res.setHeader('Set-Cookie', ['unifises=abc123; Path=/']);
        res.end(JSON.stringify({ meta: { rc: 'ok' } }));
        return;
      }
      if (url === '/api/s/default/stat/sta') {
        res.end(JSON.stringify({ data: [{ hostname: 'laptop', ip: '192.168.1.77', mac: '48:51:b7:11:22:33', rx_bytes: 12000, tx_bytes: 3000, signal: -52 }] }));
        return;
      }

      // Omada mock
      if (url === '/api/info') {
        res.end(JSON.stringify({ errorCode: 0, result: { omadacId: 'omada123', controllerVer: '5.14' } }));
        return;
      }
      if (url === '/omada123/api/v2/login') {
        res.end(JSON.stringify({ errorCode: 0, result: { token: 'tok123' } }));
        return;
      }
      if (url.startsWith('/omada123/api/v2/sites/Default/clients')) {
        res.end(JSON.stringify({ errorCode: 0, result: { data: [{ name: 'tablet', ip: '192.168.0.21', mac: '00:1B:63:00:11:22', trafficDown: 5500, trafficUp: 1100, rssi: -60 }] } }));
        return;
      }

      // Generic REST + TP-Link mock
      if (url === '/api/devices' || url === '/api/v1/clients') {
        res.end(JSON.stringify({ clients: [{ hostname: 'tv', ip: '192.168.1.88', mac: '10:68:3F:31:77:81', rxBytes: 7000, txBytes: 900 }] }));
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'not found' }));
    });
    mockServer = started.server;
    port = started.port;
  });

  afterAll(async () => {
    await new Promise<void>((res) => mockServer.close(() => res()));
  });

  it('connects and pulls devices, queues, DHCP, interfaces & DNS cache from MikroTik', async () => {
    const adapter = new MikrotikAdapter();
    const cfg = { name: 'mt', adapterType: 'mikrotik' as const, host: '127.0.0.1', port, useHttps: false, username: 'ro', password: 'pw' };
    const det = await adapter.detect('127.0.0.1', { port, useHttps: false });
    expect(det.detected).toBe(true);
    const auth = await adapter.authenticate(cfg);
    expect(auth.authenticated).toBe(true);
    const devices = await adapter.getConnectedDevices();
    expect(devices[0]).toMatchObject({ ipAddress: '192.168.88.10', uploadBytes: 1000, downloadBytes: 5000 });
    expect((await adapter.getDHCPLeases())[0].hostname).toBe('ds923');
    expect((await adapter.getInterfaceStatistics())[0].name).toBe('ether1');
    expect((await adapter.getDNSStatistics())?.totalQueries).toBe(1);
    expect(adapter.getCapabilities().perDeviceTraffic).toBe(true);
  });

  it('authenticates and reads nlbwmon traffic from OpenWrt ubus', async () => {
    const adapter = new OpenWrtAdapter();
    const cfg = { name: 'ow', adapterType: 'openwrt' as const, host: '127.0.0.1', port, useHttps: false, username: 'ro', password: 'pw' };
    expect((await adapter.authenticate(cfg)).authenticated).toBe(true);
    const devices = await adapter.getConnectedDevices();
    expect(devices[0]).toMatchObject({ macAddress: '48:51:B7:AA:12:90', downloadBytes: 8000, uploadBytes: 2000 });
    expect(await adapter.getDHCPLeases()).toHaveLength(1);
    expect(adapter.getCapabilities().dnsLogs).toBe(false);
  });

  it('authenticates and reads clients from UniFi controller', async () => {
    const adapter = new UniFiAdapter();
    const cfg = { name: 'uf', adapterType: 'unifi' as const, host: '127.0.0.1', port, useHttps: false, username: 'ro', password: 'pw', site: 'default' };
    expect((await adapter.authenticate(cfg)).authenticated).toBe(true);
    const devices = await adapter.getConnectedDevices();
    expect(devices[0]).toMatchObject({ hostname: 'laptop', signalDbm: -52, downloadBytes: 12000 });
    expect(adapter.getCapabilities().signalStrength).toBe(true);
  });

  it('authenticates and reads clients from Omada controller', async () => {
    const adapter = new OmadaAdapter();
    const cfg = { name: 'om', adapterType: 'omada' as const, host: '127.0.0.1', port, useHttps: false, username: 'ro', password: 'pw', site: 'Default' };
    expect((await adapter.detect('127.0.0.1', { port, useHttps: false })).detected).toBe(true);
    expect((await adapter.authenticate(cfg)).authenticated).toBe(true);
    const devices = await adapter.getConnectedDevices();
    expect(devices[0]).toMatchObject({ hostname: 'tablet', downloadBytes: 5500, signalDbm: -60 });
  });

  it('supports Generic REST and TP-Link supported APIs honestly', async () => {
    const generic = new GenericRestAdapter();
    const gCfg = { name: 'gr', adapterType: 'generic-rest' as const, host: '127.0.0.1', port, useHttps: false };
    expect((await generic.authenticate(gCfg)).authenticated).toBe(true);
    expect(await generic.getConnectedDevices()).toHaveLength(1);

    const tp = new TpLinkAdapter();
    const tCfg = { name: 'tp', adapterType: 'tplink' as const, host: '127.0.0.1', port, useHttps: false };
    expect((await tp.authenticate(tCfg)).authenticated).toBe(true);
    expect(tp.getCapabilities().perDeviceTraffic).toBe(false);
    expect(tp.getCapabilities().dnsLogs).toBe(false);
  });

  it('exposes honest SNMP MIB-II capability limits', () => {
    const snmp = new SnmpAdapter();
    const caps = snmp.getCapabilities();
    expect(caps.deviceInventory).toBe(true);
    expect(caps.interfaceStatistics).toBe(true);
    expect(caps.perDeviceTraffic).toBe(false);
    expect(caps.dnsLogs).toBe(false);
  });
});
