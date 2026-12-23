import { describe, expect, it } from 'vitest';
import {
  NetFlowV9IpfixParser,
  parseNetFlowV5Packet,
} from '../../apps/backend/src/monitoring/flowCollector';
import { parseDnsLogLine } from '../../apps/backend/src/analytics/dnsSyslog';

describe('flow & DNS parsers', () => {
  it('decodes NetFlow v5 packets into byte counters', () => {
    const pkt = Buffer.alloc(24 + 48);
    pkt.writeUInt16BE(5, 0); // version 5
    pkt.writeUInt16BE(1, 2); // 1 record
    // srcIp 192.168.1.42
    pkt[24] = 192; pkt[25] = 168; pkt[26] = 1; pkt[27] = 42;
    // dstIp 8.8.8.8
    pkt[28] = 8; pkt[29] = 8; pkt[30] = 8; pkt[31] = 8;
    // packets = 12, bytes = 15360
    pkt.writeUInt32BE(12, 24 + 16);
    pkt.writeUInt32BE(15360, 24 + 20);

    const recs = parseNetFlowV5Packet(pkt);
    expect(recs).toHaveLength(1);
    expect(recs[0]).toEqual({
      srcIp: '192.168.1.42',
      dstIp: '8.8.8.8',
      packets: 12,
      bytes: 15360,
      source: 'flow:netflow',
    });
  });

  it('decodes NetFlow v9 template + data FlowSet', () => {
    const parser = new NetFlowV9IpfixParser();
    // Template: id=256, fields: srcIp(8,4), dstIp(12,4), bytes(1,4), packets(2,4)
    const tpl = Buffer.alloc(20 + 4 + 4 + 16);
    tpl.writeUInt16BE(9, 0);
    tpl.writeUInt16BE(1, 2);
    tpl.writeUInt16BE(0, 20); // template flowset ID
    tpl.writeUInt16BE(24, 22); // length
    tpl.writeUInt16BE(256, 24); // template ID
    tpl.writeUInt16BE(4, 26); // 4 fields
    tpl.writeUInt16BE(8, 28); tpl.writeUInt16BE(4, 30);
    tpl.writeUInt16BE(12, 32); tpl.writeUInt16BE(4, 34);
    tpl.writeUInt16BE(1, 36); tpl.writeUInt16BE(4, 38);
    tpl.writeUInt16BE(2, 40); tpl.writeUInt16BE(4, 42);
    expect(parser.parse(tpl, 'exp1')).toEqual([]);

    // Data FlowSet using template 256
    const data = Buffer.alloc(20 + 4 + 16);
    data.writeUInt16BE(9, 0);
    data.writeUInt16BE(1, 2);
    data.writeUInt16BE(256, 20);
    data.writeUInt16BE(20, 22);
    data[24] = 10; data[25] = 0; data[26] = 0; data[27] = 5;
    data[28] = 1; data[29] = 1; data[30] = 1; data[31] = 1;
    data.writeUInt32BE(4096, 32);
    data.writeUInt32BE(8, 36);

    const out = parser.parse(data, 'exp1');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ srcIp: '10.0.0.5', dstIp: '1.1.1.1', bytes: 4096, packets: 8 });
  });

  it('parses dnsmasq, BIND, Unbound, and structured DNS logs', () => {
    expect(parseDnsLogLine('Dec 23 12:00:00 dnsmasq[10]: query[A] github.com from 192.168.1.42')).toMatchObject({
      domain: 'github.com',
      recordType: 'A',
      deviceIp: '192.168.1.42',
    });
    expect(parseDnsLogLine('client @0x1 192.168.1.15#51234 (example.org): query: example.org IN AAAA +')).toMatchObject({
      domain: 'example.org',
      recordType: 'AAAA',
      deviceIp: '192.168.1.15',
    });
    expect(parseDnsLogLine('info: 192.168.1.20 cloudflare.com. A IN')).toMatchObject({
      domain: 'cloudflare.com',
      recordType: 'A',
      deviceIp: '192.168.1.20',
    });
    expect(parseDnsLogLine('2026-12-23T10:00:00Z 192.168.1.33 A api.example.com NXDOMAIN')).toMatchObject({
      domain: 'api.example.com',
      responseStatus: 'NXDOMAIN',
      deviceIp: '192.168.1.33',
    });
  });
});
