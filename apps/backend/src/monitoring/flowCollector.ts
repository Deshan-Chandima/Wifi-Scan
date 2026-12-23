import dgram from 'node:dgram';
import { isValidIpv4 } from '@netscope/shared';

export interface DecodedFlowRecord {
  srcIp: string;
  dstIp: string;
  bytes: number;
  packets: number;
  source: 'flow:netflow' | 'flow:ipfix' | 'flow:sflow';
}

function uint32ToIpv4(val: number): string {
  return `${(val >>> 24) & 255}.${(val >>> 16) & 255}.${(val >>> 8) & 255}.${val & 255}`;
}

/**
 * Parses NetFlow v5 packets (RFC 3954 precursor, 24-byte header + 48-byte records).
 */
export function parseNetFlowV5Packet(buf: Buffer): DecodedFlowRecord[] {
  if (buf.length < 24) return [];
  const version = buf.readUInt16BE(0);
  if (version !== 5) return [];
  const count = Math.min(buf.readUInt16BE(2), 30);
  const records: DecodedFlowRecord[] = [];

  for (let i = 0; i < count; i++) {
    const offset = 24 + i * 48;
    if (offset + 48 > buf.length) break;
    const srcIp = uint32ToIpv4(buf.readUInt32BE(offset));
    const dstIp = uint32ToIpv4(buf.readUInt32BE(offset + 4));
    const packets = buf.readUInt32BE(offset + 16);
    const bytes = buf.readUInt32BE(offset + 20);
    if (isValidIpv4(srcIp) && isValidIpv4(dstIp) && bytes > 0) {
      records.push({ srcIp, dstIp, bytes, packets, source: 'flow:netflow' });
    }
  }
  return records;
}

/**
 * Lightweight NetFlow v9 / IPFIX (v10) header detector & basic template-aware parser.
 * Stores templates seen per source exporter.
 */
export class NetFlowV9IpfixParser {
  private templates = new Map<string, Array<{ type: number; length: number }>>();

  parse(buf: Buffer, exporterKey: string): DecodedFlowRecord[] {
    if (buf.length < 16) return [];
    const version = buf.readUInt16BE(0);
    if (version !== 9 && version !== 10) return [];
    const source: 'flow:netflow' | 'flow:ipfix' = version === 10 ? 'flow:ipfix' : 'flow:netflow';
    const headerLen = version === 10 ? 16 : 20;
    if (buf.length < headerLen) return [];

    const records: DecodedFlowRecord[] = [];
    let offset = headerLen;

    while (offset + 4 <= buf.length) {
      const flowSetId = buf.readUInt16BE(offset);
      const flowSetLen = buf.readUInt16BE(offset + 2);
      if (flowSetLen < 4 || offset + flowSetLen > buf.length) break;
      const setEnd = offset + flowSetLen;
      let pos = offset + 4;

      if (flowSetId === 0 || flowSetId === 2) {
        // Template FlowSet
        while (pos + 4 <= setEnd) {
          const tplId = buf.readUInt16BE(pos);
          const fieldCount = buf.readUInt16BE(pos + 2);
          pos += 4;
          const fields: Array<{ type: number; length: number }> = [];
          for (let f = 0; f < fieldCount && pos + 4 <= setEnd; f++) {
            fields.push({ type: buf.readUInt16BE(pos), length: buf.readUInt16BE(pos + 2) });
            pos += 4;
          }
          this.templates.set(`${exporterKey}:${tplId}`, fields);
        }
      } else if (flowSetId >= 256) {
        const fields = this.templates.get(`${exporterKey}:${flowSetId}`);
        if (fields && fields.length > 0) {
          const recLen = fields.reduce((acc, f) => acc + f.length, 0);
          if (recLen > 0) {
            while (pos + recLen <= setEnd) {
              let srcIp = '';
              let dstIp = '';
              let bytes = 0;
              let packets = 0;
              let fPos = pos;
              for (const field of fields) {
                if (field.type === 8 && field.length === 4) srcIp = uint32ToIpv4(buf.readUInt32BE(fPos));
                else if (field.type === 12 && field.length === 4) dstIp = uint32ToIpv4(buf.readUInt32BE(fPos));
                else if (field.type === 1) {
                  bytes = field.length === 8 ? Number(buf.readBigUInt64BE(fPos)) : field.length === 4 ? buf.readUInt32BE(fPos) : 0;
                } else if (field.type === 2) {
                  packets = field.length === 8 ? Number(buf.readBigUInt64BE(fPos)) : field.length === 4 ? buf.readUInt32BE(fPos) : 0;
                }
                fPos += field.length;
              }
              if (srcIp && dstIp && bytes > 0) {
                records.push({ srcIp, dstIp, bytes, packets, source });
              }
              pos += recLen;
            }
          }
        }
      }

      offset = setEnd;
    }

    return records;
  }
}

/**
 * Basic sFlow v5 datagram parser for sampled IPv4 headers.
 */
export function parseSFlowV5Packet(buf: Buffer): DecodedFlowRecord[] {
  if (buf.length < 28) return [];
  const version = buf.readUInt32BE(0);
  if (version !== 5) return [];

  const addrType = buf.readUInt32BE(4);
  let offset = addrType === 2 ? 24 : 12;
  if (offset + 16 > buf.length) return [];

  const numSamples = Math.min(buf.readUInt32BE(offset + 12), 100);
  offset += 16;

  const records: DecodedFlowRecord[] = [];
  for (let s = 0; s < numSamples && offset + 8 <= buf.length; s++) {
    const sampleFormat = buf.readUInt32BE(offset);
    const sampleLen = buf.readUInt32BE(offset + 4);
    const sampleEnd = offset + 8 + sampleLen;
    if (sampleEnd > buf.length) break;

    if (sampleFormat === 1 && sampleLen >= 32) {
      // Flow sample
      const samplingRate = buf.readUInt32BE(offset + 16) || 1;
      const numFlowRecords = Math.min(buf.readUInt32BE(offset + 36), 20);
      let rPos = offset + 40;
      for (let r = 0; r < numFlowRecords && rPos + 8 <= sampleEnd; r++) {
        const recFormat = buf.readUInt32BE(rPos);
        const recLen = buf.readUInt32BE(rPos + 4);
        const recStart = rPos + 8;
        if (recFormat === 1 && recLen >= 16 && recStart + 16 <= sampleEnd) {
          // Raw packet header
          const headerProto = buf.readUInt32BE(recStart);
          const frameLen = buf.readUInt32BE(recStart + 4);
          const headerLen = buf.readUInt32BE(recStart + 12);
          const pktStart = recStart + 16;
          if (headerProto === 1 && headerLen >= 34 && pktStart + 34 <= sampleEnd) {
            const ethType = buf.readUInt16BE(pktStart + 12);
            if (ethType === 0x0800) {
              const ipStart = pktStart + 14;
              const srcIp = `${buf[ipStart + 12]}.${buf[ipStart + 13]}.${buf[ipStart + 14]}.${buf[ipStart + 15]}`;
              const dstIp = `${buf[ipStart + 16]}.${buf[ipStart + 17]}.${buf[ipStart + 18]}.${buf[ipStart + 19]}`;
              records.push({
                srcIp,
                dstIp,
                bytes: frameLen * samplingRate,
                packets: samplingRate,
                source: 'flow:sflow',
              });
            }
          }
        }
        rPos = recStart + recLen;
      }
    }

    offset = sampleEnd;
  }

  return records;
}

export class FlowCollector {
  private netflowSock: dgram.Socket | null = null;
  private sflowSock: dgram.Socket | null = null;
  private v9Parser = new NetFlowV9IpfixParser();
  public netflowActive = false;
  public sflowActive = false;
  public netflowPort = 2055;
  public sflowPort = 6343;

  constructor(private readonly onFlows: (records: DecodedFlowRecord[]) => void) {}

  async start(netflowPort: number, sflowPort: number): Promise<void> {
    await this.stop();
    this.netflowPort = netflowPort;
    this.sflowPort = sflowPort;

    this.netflowActive = await this.bindSocket(
      'netflow',
      netflowPort,
      (msg, rinfo) => {
        const version = msg.length >= 2 ? msg.readUInt16BE(0) : 0;
        const recs =
          version === 5
            ? parseNetFlowV5Packet(msg)
            : this.v9Parser.parse(msg, `${rinfo.address}:${rinfo.port}`);
        if (recs.length > 0) this.onFlows(recs);
      },
    );

    this.sflowActive = await this.bindSocket('sflow', sflowPort, (msg) => {
      const recs = parseSFlowV5Packet(msg);
      if (recs.length > 0) this.onFlows(recs);
    });
  }

  private bindSocket(
    kind: 'netflow' | 'sflow',
    port: number,
    onMsg: (msg: Buffer, rinfo: dgram.RemoteInfo) => void,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        const sock = dgram.createSocket('udp4');
        sock.on('message', onMsg);
        sock.on('error', () => {
          try {
            sock.close();
          } catch {
            // ignore
          }
          resolve(false);
        });
        sock.bind(port, '0.0.0.0', () => {
          if (kind === 'netflow') this.netflowSock = sock;
          else this.sflowSock = sock;
          resolve(true);
        });
      } catch {
        resolve(false);
      }
    });
  }

  async stop(): Promise<void> {
    if (this.netflowSock) {
      await new Promise<void>((res) => this.netflowSock?.close(() => res()));
      this.netflowSock = null;
    }
    if (this.sflowSock) {
      await new Promise<void>((res) => this.sflowSock?.close(() => res()));
      this.sflowSock = null;
    }
    this.netflowActive = false;
    this.sflowActive = false;
  }
}
