import dgram from 'node:dgram';

export interface MdnsDiscoveryRecord {
  ipAddress: string;
  hostname?: string;
  services: string[];
}

function encodeDnsName(name: string): Buffer {
  const parts = name.split('.').filter(Boolean);
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const buf = Buffer.from(part, 'utf8');
    chunks.push(Buffer.from([buf.length]), buf);
  }
  chunks.push(Buffer.from([0]));
  return Buffer.concat(chunks);
}

function buildPtrQuery(serviceName: string): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0); // transaction ID
  header.writeUInt16BE(0, 2); // standard query
  header.writeUInt16BE(1, 4); // QDCOUNT = 1
  const qname = encodeDnsName(serviceName);
  const trailer = Buffer.alloc(4);
  trailer.writeUInt16BE(12, 0); // PTR
  trailer.writeUInt16BE(1, 2); // IN
  return Buffer.concat([header, qname, trailer]);
}

function readDnsName(buf: Buffer, offset: number): { name: string; nextOffset: number } {
  const labels: string[] = [];
  let pos = offset;
  let jumped = false;
  let endOffset = offset;
  let safety = 0;

  while (pos < buf.length && safety < 64) {
    safety += 1;
    const len = buf[pos];
    if (len === 0) {
      if (!jumped) endOffset = pos + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) break;
      const ptr = ((len & 0x3f) << 8) | buf[pos + 1];
      if (!jumped) endOffset = pos + 2;
      pos = ptr;
      jumped = true;
      continue;
    }
    pos += 1;
    if (pos + len > buf.length) break;
    labels.push(buf.subarray(pos, pos + len).toString('utf8'));
    pos += len;
    if (!jumped) endOffset = pos;
  }

  return { name: labels.join('.'), nextOffset: endOffset };
}

export function isCleanHostname(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const s = raw.trim();
  if (!s || s.length < 2 || s.length > 63) return false;
  if (s.startsWith('_')) return false;
  // Filter out Apple RAOP / companion-link / AirPlay service-IDs like "a0:fb:c5:...@fe80::...-supportsRP-24"
  if (/@|fe80::|supportsrp|_[a-z0-9-]+\._/i.test(s)) return false;
  if (/^[0-9a-f]{2}([:-][0-9a-f]{2}){4,}/i.test(s)) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return false;
  if (/^[0-9a-f]{12,}$/i.test(s)) return false;
  return true;
}

export function parseMdnsPacket(buf: Buffer): { hostnames: string[]; services: string[]; ips: string[] } {
  const cleanHostnames: string[] = [];
  const services: string[] = [];
  const ips: string[] = [];
  if (buf.length < 12) return { hostnames: cleanHostnames, services, ips };

  const qdCount = buf.readUInt16BE(4);
  const anCount = buf.readUInt16BE(6);
  const nsCount = buf.readUInt16BE(8);
  const arCount = buf.readUInt16BE(10);
  let offset = 12;

  for (let i = 0; i < qdCount; i++) {
    const q = readDnsName(buf, offset);
    offset = q.nextOffset + 4;
    if (offset > buf.length) return { hostnames: cleanHostnames, services, ips };
  }

  const totalRr = anCount + nsCount + arCount;
  for (let i = 0; i < totalRr; i++) {
    if (offset >= buf.length) break;
    const nameRes = readDnsName(buf, offset);
    offset = nameRes.nextOffset;
    if (offset + 10 > buf.length) break;
    const type = buf.readUInt16BE(offset);
    const rdLength = buf.readUInt16BE(offset + 8);
    offset += 10;
    if (offset + rdLength > buf.length) break;

    if (type === 1 && rdLength === 4) {
      // A record — highest quality ".local" device hostname
      ips.push(`${buf[offset]}.${buf[offset + 1]}.${buf[offset + 2]}.${buf[offset + 3]}`);
      if (nameRes.name.endsWith('.local')) {
        const clean = nameRes.name.replace(/\.local$/i, '').trim();
        if (isCleanHostname(clean)) cleanHostnames.unshift(clean);
      }
    } else if (type === 12) {
      // PTR record (either service instance or reverse in-addr.arpa -> hostname.local)
      const ptr = readDnsName(buf, offset);
      if (ptr.name) {
        services.push(ptr.name);
        if (nameRes.name.toLowerCase().endsWith('.in-addr.arpa')) {
          const cleanHost = ptr.name.replace(/\.local\.?$/i, '').replace(/\.$/, '').trim();
          if (isCleanHostname(cleanHost)) cleanHostnames.unshift(cleanHost);
          const rev = nameRes.name.replace(/\.in-addr\.arpa\.?$/i, '').split('.').reverse().join('.');
          if (/^\d+\.\d+\.\d+\.\d+$/.test(rev)) ips.push(rev);
        } else if (ptr.name.includes('._')) {
          const instance = ptr.name.split('._')[0]?.trim();
          if (isCleanHostname(instance)) {
            cleanHostnames.push(instance!);
          }
        }
      }
    } else if (type === 33 && rdLength > 6) {
      // SRV record — target hostname.local
      const target = readDnsName(buf, offset + 6);
      if (target.name) {
        const clean = target.name.replace(/\.local$/i, '').trim();
        if (isCleanHostname(clean)) cleanHostnames.unshift(clean);
      }
    }

    offset += rdLength;
  }

  return { hostnames: cleanHostnames, services, ips };
}

const DEFAULT_SERVICES = [
  '_services._dns-sd._udp.local',
  '_http._tcp.local',
  '_workstation._tcp.local',
  '_device-info._tcp.local',
  '_companion-link._tcp.local',
  '_apple-mobdev2._tcp.local',
  '_airplay._tcp.local',
  '_raop._tcp.local',
  '_googlecast._tcp.local',
  '_hap._tcp.local',
  '_ipp._tcp.local',
  '_smb._tcp.local',
];

function ipv4ToReversePtr(ip: string): string | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  return `${parts[3]}.${parts[2]}.${parts[1]}.${parts[0]}.in-addr.arpa`;
}

export async function runMdnsDiscovery(
  timeoutMs = 2500,
  signal?: AbortSignal,
  targetIps: string[] = [],
): Promise<Map<string, MdnsDiscoveryRecord>> {
  const results = new Map<string, MdnsDiscoveryRecord>();
  if (signal?.aborted) return results;

  return new Promise((resolve) => {
    let socket: dgram.Socket | null = null;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (socket) {
        try {
          socket.close();
        } catch {
          // ignore
        }
        socket = null;
      }
      resolve(results);
    };

    try {
      socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    } catch {
      resolve(results);
      return;
    }

    const timer = setTimeout(finish, timeoutMs);
    const onAbort = () => {
      clearTimeout(timer);
      finish();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    socket.on('error', () => {
      clearTimeout(timer);
      finish();
    });

    socket.on('message', (msg, rinfo) => {
      const parsed = parseMdnsPacket(msg);
      const ip = parsed.ips[0] || rinfo.address;
      const existing = results.get(ip) ?? { ipAddress: ip, services: [] };
      if (!existing.hostname && parsed.hostnames.length > 0) {
        existing.hostname = parsed.hostnames[0];
      }
      for (const s of parsed.services) {
        if (!existing.services.includes(s)) existing.services.push(s);
      }
      results.set(ip, existing);
    });

    socket.bind(0, () => {
      if (!socket || settled) return;
      for (const svc of DEFAULT_SERVICES) {
        const packet = buildPtrQuery(svc);
        try {
          socket.send(packet, 5353, '224.0.0.251');
        } catch {
          // ignore multicast send failures on restricted networks
        }
      }
      // Also send reverse PTR queries for discovered LAN IPs (resolves iPhone/Mac/Linux .local names)
      for (const ip of targetIps.slice(0, 40)) {
        const ptrName = ipv4ToReversePtr(ip);
        if (!ptrName) continue;
        const packet = buildPtrQuery(ptrName);
        try {
          socket.send(packet, 5353, '224.0.0.251');
        } catch {
          // ignore
        }
      }
    });
  });
}
