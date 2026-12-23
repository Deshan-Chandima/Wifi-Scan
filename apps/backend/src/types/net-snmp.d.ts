declare module 'net-snmp' {
  export const Version1: number;
  export const Version2c: number;
  export const Version3: number;

  export const SecurityLevel: {
    noAuthNoPriv: number;
    authNoPriv: number;
    authPriv: number;
  };

  export const AuthProtocols: {
    md5: number;
    sha: number;
    sha224?: number;
    sha256?: number;
  };

  export const PrivProtocols: {
    des: number;
    aes: number;
    aes256b?: number;
    aes256r?: number;
  };

  export interface Varbind {
    oid: string;
    type: number;
    value: Buffer | string | number | null;
  }

  export interface SnmpUser {
    name: string;
    level: number;
    authProtocol?: number;
    authKey?: string;
    privProtocol?: number;
    privKey?: string;
  }

  export interface SessionOptions {
    port?: number;
    retries?: number;
    timeout?: number;
    version?: number;
    transport?: string;
  }

  export interface SnmpSession {
    get(oids: string[], cb: (error: Error | null, varbinds: Varbind[]) => void): void;
    subtree(
      oid: string,
      maxRepetitionsOrCb: number | ((varbinds: Varbind[]) => void),
      feedCb?: ((varbinds: Varbind[]) => void) | ((error: Error | null) => void),
      doneCb?: (error: Error | null) => void,
    ): void;
    close(): void;
  }

  export function createSession(target: string, community: string, options?: SessionOptions): SnmpSession;
  export function createV3Session(target: string, user: SnmpUser, options?: SessionOptions): SnmpSession;
  export function isVarbindError(varbind: Varbind): boolean;
  export function varbindError(varbind: Varbind): string;
}
