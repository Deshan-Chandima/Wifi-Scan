import snmp from 'net-snmp';
import { normalizeMac } from '@netscope/shared';
import type {
  AdapterConfig,
  RouterAdapter,
  RouterCapabilities,
  RouterDetectionResult,
  RouterDhcpLease,
  RouterDiscoveredDevice,
  RouterDnsStatistics,
  RouterInterfaceStat,
} from '@netscope/shared';

const OID_SYS_DESCR = '1.3.6.1.2.1.1.1.0';
const OID_SYS_NAME = '1.3.6.1.2.1.1.5.0';
const OID_IF_DESCR = '1.3.6.1.2.1.2.2.1.2';
const OID_IF_SPEED = '1.3.6.1.2.1.2.2.1.5';
const OID_IF_OPER_STATUS = '1.3.6.1.2.1.2.2.1.8';
const OID_IF_IN_OCTETS = '1.3.6.1.2.1.2.2.1.10';
const OID_IF_OUT_OCTETS = '1.3.6.1.2.1.2.2.1.16';
const OID_ARP_PHYS = '1.3.6.1.2.1.4.22.1.2'; // ipNetToMediaPhysAddress

export class SnmpAdapter implements RouterAdapter {
  readonly type = 'snmp' as const;
  readonly displayName = 'Generic SNMP (v3 / v2c)';

  private session: snmp.SnmpSession | null = null;
  private config: AdapterConfig | null = null;
  private sysDescr = '';

  private buildSession(cfg: AdapterConfig): snmp.SnmpSession {
    const version = cfg.snmpVersion === 'v2c' ? snmp.Version2c : snmp.Version3;
    const timeout = cfg.timeoutMs ?? 4000;
    const port = cfg.port || 161;

    if (version === snmp.Version2c) {
      return snmp.createSession(cfg.host, cfg.snmpCommunity || 'public', {
        port,
        retries: 1,
        timeout,
        version: snmp.Version2c,
      });
    }

    const hasAuth = Boolean(cfg.snmpAuthKey);
    const hasPriv = Boolean(cfg.snmpPrivKey);
    const level =
      hasAuth && hasPriv
        ? snmp.SecurityLevel.authPriv
        : hasAuth
          ? snmp.SecurityLevel.authNoPriv
          : snmp.SecurityLevel.noAuthNoPriv;

    const user: snmp.SnmpUser = {
      name: cfg.username || 'netscope',
      level,
      ...(hasAuth
        ? {
            authProtocol: cfg.snmpAuthProtocol === 'MD5' ? snmp.AuthProtocols.md5 : snmp.AuthProtocols.sha,
            authKey: cfg.snmpAuthKey,
          }
        : {}),
      ...(hasPriv
        ? {
            privProtocol: cfg.snmpPrivProtocol === 'DES' ? snmp.PrivProtocols.des : snmp.PrivProtocols.aes,
            privKey: cfg.snmpPrivKey,
          }
        : {}),
    };

    return snmp.createV3Session(cfg.host, user, {
      port,
      retries: 1,
      timeout,
      version: snmp.Version3,
    });
  }

  private snmpGet(oids: string[]): Promise<snmp.Varbind[]> {
    return new Promise((resolve, reject) => {
      if (!this.session) {
        reject(new Error('SNMP session not connected.'));
        return;
      }
      this.session.get(oids, (err, varbinds) => {
        if (err) reject(err);
        else resolve(varbinds || []);
      });
    });
  }

  private snmpSubtree(baseOid: string): Promise<snmp.Varbind[]> {
    return new Promise((resolve, reject) => {
      if (!this.session) {
        reject(new Error('SNMP session not connected.'));
        return;
      }
      const rows: snmp.Varbind[] = [];
      this.session.subtree(
        baseOid,
        20,
        (varbinds: snmp.Varbind[]) => {
          for (const vb of varbinds) {
            if (!snmp.isVarbindError(vb)) rows.push(vb);
          }
        },
        (err: Error | null) => {
          if (err) reject(err);
          else resolve(rows);
        },
      );
    });
  }

  async detect(host: string, options?: Partial<AdapterConfig>): Promise<RouterDetectionResult> {
    const tempSession = this.buildSession({
      name: 'probe',
      adapterType: 'snmp',
      host,
      port: options?.port ?? 161,
      username: options?.username,
      snmpVersion: options?.snmpVersion ?? 'v3',
      snmpCommunity: options?.snmpCommunity,
      snmpAuthKey: options?.snmpAuthKey,
      snmpPrivKey: options?.snmpPrivKey,
      timeoutMs: options?.timeoutMs ?? 2000,
    });

    try {
      const result = await new Promise<snmp.Varbind[]>((resolve, reject) => {
        tempSession.get([OID_SYS_DESCR, OID_SYS_NAME], (err, vbs) => {
          if (err) reject(err);
          else resolve(vbs || []);
        });
      });
      const descr = String(result[0]?.value ?? '');
      const name = String(result[1]?.value ?? '');
      return {
        detected: Boolean(descr || name),
        confidence: descr ? 0.85 : 0.4,
        adapterType: 'snmp',
        model: name || undefined,
        firmwareVersion: descr ? descr.slice(0, 120) : undefined,
        reason: descr ? `SNMP responded: ${descr.slice(0, 80)}` : 'SNMP reachable',
      };
    } catch (err) {
      return {
        detected: false,
        confidence: 0,
        adapterType: 'snmp',
        reason: `SNMP unreachable or credentials required: ${err instanceof Error ? err.message : String(err)}`,
      };
    } finally {
      tempSession.close();
    }
  }

  async connect(config: AdapterConfig): Promise<void> {
    await this.disconnect();
    this.config = config;
    this.session = this.buildSession(config);
  }

  async authenticate(_config: AdapterConfig): Promise<{ authenticated: boolean; message?: string }> {
    try {
      const vbs = await this.snmpGet([OID_SYS_DESCR, OID_SYS_NAME]);
      const descrVb = vbs[0];
      if (!descrVb || snmp.isVarbindError(descrVb)) {
        return { authenticated: false, message: descrVb ? snmp.varbindError(descrVb) : 'No SNMP sysDescr returned.' };
      }
      this.sysDescr = String(descrVb.value ?? '');
      return { authenticated: true, message: this.sysDescr || 'SNMP read-only access verified.' };
    } catch (err) {
      return {
        authenticated: false,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async getConnectedDevices(): Promise<RouterDiscoveredDevice[]> {
    const vbs = await this.snmpSubtree(OID_ARP_PHYS);
    const devices: RouterDiscoveredDevice[] = [];
    for (const vb of vbs) {
      const suffix = vb.oid.slice(OID_ARP_PHYS.length + 1);
      const parts = suffix.split('.');
      if (parts.length < 5) continue;
      const ipAddress = parts.slice(-4).join('.');
      const rawMac = Buffer.isBuffer(vb.value)
        ? vb.value.toString('hex')
        : String(vb.value ?? '');
      const macAddress = normalizeMac(rawMac);
      if (!macAddress) continue;
      devices.push({
        ipAddress,
        macAddress,
        source: 'router:snmp',
      });
    }
    return devices;
  }

  async getInterfaceStatistics(): Promise<RouterInterfaceStat[]> {
    const [descrs, statuses, speeds, inOctets, outOctets] = await Promise.all([
      this.snmpSubtree(OID_IF_DESCR),
      this.snmpSubtree(OID_IF_OPER_STATUS),
      this.snmpSubtree(OID_IF_SPEED),
      this.snmpSubtree(OID_IF_IN_OCTETS),
      this.snmpSubtree(OID_IF_OUT_OCTETS),
    ]);

    const idxFromOid = (oid: string, base: string) => oid.slice(base.length + 1);
    const byIdx = new Map<string, RouterInterfaceStat>();

    for (const vb of descrs) {
      const idx = idxFromOid(vb.oid, OID_IF_DESCR);
      byIdx.set(idx, {
        name: String(vb.value ?? `if-${idx}`),
        rxBytes: 0,
        txBytes: 0,
        status: 'unknown',
        source: 'router:snmp',
      });
    }
    for (const vb of statuses) {
      const entry = byIdx.get(idxFromOid(vb.oid, OID_IF_OPER_STATUS));
      if (entry) entry.status = Number(vb.value) === 1 ? 'up' : Number(vb.value) === 2 ? 'down' : 'unknown';
    }
    for (const vb of speeds) {
      const entry = byIdx.get(idxFromOid(vb.oid, OID_IF_SPEED));
      if (entry && Number(vb.value) > 0) entry.speedMbps = Math.round(Number(vb.value) / 1_000_000);
    }
    for (const vb of inOctets) {
      const entry = byIdx.get(idxFromOid(vb.oid, OID_IF_IN_OCTETS));
      if (entry) entry.rxBytes = Number(vb.value) || 0;
    }
    for (const vb of outOctets) {
      const entry = byIdx.get(idxFromOid(vb.oid, OID_IF_OUT_OCTETS));
      if (entry) entry.txBytes = Number(vb.value) || 0;
    }

    return Array.from(byIdx.values());
  }

  async getDHCPLeases(): Promise<RouterDhcpLease[]> {
    return [];
  }

  async getDNSStatistics(): Promise<RouterDnsStatistics | null> {
    return null;
  }

  getCapabilities(): RouterCapabilities {
    return {
      deviceInventory: true,
      dhcpLeases: false,
      interfaceStatistics: true,
      perDeviceTraffic: false,
      dnsLogs: false,
      dnsStatistics: false,
      signalStrength: false,
      notes: [
        'Uses standard read-only SNMP MIB-II (sysDescr, ifTable, ipNetToMediaPhysAddress).',
        'Prefer SNMPv3 authPriv with a read-only user whenever supported by your router.',
      ],
      unsupportedReasons: {
        dhcpLeases: 'Standard MIB-II does not expose DHCP lease tables.',
        perDeviceTraffic: 'Standard MIB-II provides interface-level counters only; enable NetFlow/IPFIX/sFlow on the router for per-device traffic.',
        dnsLogs: 'SNMP MIB-II does not expose DNS query logs.',
        dnsStatistics: 'SNMP MIB-II does not expose DNS query statistics.',
        signalStrength: 'Wireless client RSSI requires vendor-specific MIBs or controller APIs.',
      },
    };
  }

  async disconnect(): Promise<void> {
    if (this.session) {
      try {
        this.session.close();
      } catch {
        // ignore
      }
      this.session = null;
    }
    this.config = null;
  }
}
