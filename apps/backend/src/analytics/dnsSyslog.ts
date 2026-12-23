import dgram from 'node:dgram';
import { isValidIpv4, normalizeDomain } from '@netscope/shared';

export interface ParsedDnsLogEntry {
  deviceIp: string;
  domain: string;
  recordType: string;
  responseStatus: string;
  queriedAt: Date;
  source: 'dns:syslog' | 'dns:logfile';
}

/**
 * Parses common authorized DNS log formats:
 * - dnsmasq:  query[A] example.com from 192.168.1.42
 * - bind:     client ... 192.168.1.42#54321 ... query: example.com IN A
 * - unbound:  info: 192.168.1.42 example.com. A IN
 * - generic:  2026-12-23T10:00:00Z 192.168.1.42 A example.com NOERROR
 */
export function parseDnsLogLine(
  line: string,
  source: 'dns:syslog' | 'dns:logfile' = 'dns:logfile',
): ParsedDnsLogEntry | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // dnsmasq query line
  const dnsmasq = trimmed.match(/query\[([A-Z0-9]+)\]\s+(\S+)\s+from\s+(\d+\.\d+\.\d+\.\d+)/i);
  if (dnsmasq && isValidIpv4(dnsmasq[3])) {
    return {
      recordType: dnsmasq[1].toUpperCase(),
      domain: normalizeDomain(dnsmasq[2]),
      deviceIp: dnsmasq[3],
      responseStatus: 'NOERROR',
      queriedAt: new Date(),
      source,
    };
  }

  // BIND query log
  const bind = trimmed.match(/client\s+.*?(\d+\.\d+\.\d+\.\d+)#\d+.*query:\s+(\S+)\s+IN\s+([A-Z0-9]+)/i);
  if (bind && isValidIpv4(bind[1])) {
    return {
      deviceIp: bind[1],
      domain: normalizeDomain(bind[2]),
      recordType: bind[3].toUpperCase(),
      responseStatus: 'NOERROR',
      queriedAt: new Date(),
      source,
    };
  }

  // Unbound log
  const unbound = trimmed.match(/info:\s+(\d+\.\d+\.\d+\.\d+)\s+(\S+?)\.?\s+([A-Z0-9]+)\s+IN/i);
  if (unbound && isValidIpv4(unbound[1])) {
    return {
      deviceIp: unbound[1],
      domain: normalizeDomain(unbound[2]),
      recordType: unbound[3].toUpperCase(),
      responseStatus: 'NOERROR',
      queriedAt: new Date(),
      source,
    };
  }

  // Generic whitespace/CSV structured line
  const generic = trimmed.match(
    /(\d{4}-\d{2}-\d{2}T[\d:.]+Z)?\s*(\d+\.\d+\.\d+\.\d+)\s+(A|AAAA|CNAME|MX|TXT|HTTPS|SVCB|PTR|SRV)\s+([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:\s+(NOERROR|NXDOMAIN|SERVFAIL|REFUSED|BLOCKED))?/i,
  );
  if (generic && isValidIpv4(generic[2])) {
    const dt = generic[1] ? new Date(generic[1]) : new Date();
    return {
      queriedAt: Number.isNaN(dt.getTime()) ? new Date() : dt,
      deviceIp: generic[2],
      recordType: generic[3].toUpperCase(),
      domain: normalizeDomain(generic[4]),
      responseStatus: (generic[5] || 'NOERROR').toUpperCase(),
      source,
    };
  }

  return null;
}

export class DnsSyslogListener {
  private sock: dgram.Socket | null = null;
  public active = false;
  public port = 5514;

  constructor(private readonly onEntry: (entry: ParsedDnsLogEntry) => void) {}

  async start(port: number): Promise<boolean> {
    await this.stop();
    this.port = port;
    return new Promise((resolve) => {
      try {
        const sock = dgram.createSocket('udp4');
        sock.on('message', (msg) => {
          const text = msg.toString('utf8');
          for (const line of text.split(/\r?\n/)) {
            const parsed = parseDnsLogLine(line, 'dns:syslog');
            if (parsed) this.onEntry(parsed);
          }
        });
        sock.on('error', () => {
          try {
            sock.close();
          } catch {
            // ignore
          }
          this.active = false;
          resolve(false);
        });
        sock.bind(port, '0.0.0.0', () => {
          this.sock = sock;
          this.active = true;
          resolve(true);
        });
      } catch {
        this.active = false;
        resolve(false);
      }
    });
  }

  async stop(): Promise<void> {
    if (this.sock) {
      await new Promise<void>((res) => this.sock?.close(() => res()));
      this.sock = null;
    }
    this.active = false;
  }
}
