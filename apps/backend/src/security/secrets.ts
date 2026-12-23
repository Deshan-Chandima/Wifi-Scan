import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Encrypted credential vault.
 * - Stores NO plaintext secrets in SQLite; SQLite holds only opaque `credentialRef` UUIDs.
 * - Uses AES-256-GCM encryption at rest with a dedicated local key file (mode 0600) or
 *   an ephemeral key supplied by Electron safeStorage (DPAPI on Windows).
 */
export class SecretVault {
  private readonly storePath: string;
  private readonly key: Buffer;
  private cache: Record<string, string> = {};

  constructor(dataDir: string, externalKeyHex?: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.storePath = path.join(dataDir, 'vault.enc.json');
    const keyPath = path.join(dataDir, '.vault.key');

    if (externalKeyHex && externalKeyHex.length === 64) {
      this.key = Buffer.from(externalKeyHex, 'hex');
    } else if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf8').trim();
      this.key = Buffer.from(hex, 'hex');
    } else {
      this.key = crypto.randomBytes(32);
      fs.writeFileSync(keyPath, this.key.toString('hex'), { mode: 0o600 });
    }

    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.storePath)) {
        this.cache = {};
        return;
      }
      const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as {
        iv: string;
        tag: string;
        data: string;
      };
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        this.key,
        Buffer.from(raw.iv, 'base64'),
      );
      decipher.setAuthTag(Buffer.from(raw.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(raw.data, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      this.cache = JSON.parse(decrypted) as Record<string, string>;
    } catch {
      this.cache = {};
    }
  }

  private persist(): void {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const plaintext = Buffer.from(JSON.stringify(this.cache), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    const payload = {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64'),
    };
    fs.writeFileSync(this.storePath, JSON.stringify(payload), { mode: 0o600 });
  }

  put(secretObject: Record<string, unknown>, existingRef?: string | null): string {
    const ref = existingRef || `cred_${crypto.randomUUID()}`;
    this.cache[ref] = JSON.stringify(secretObject);
    this.persist();
    return ref;
  }

  get<T = Record<string, string>>(ref: string | null | undefined): T | null {
    if (!ref) return null;
    const raw = this.cache[ref];
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  delete(ref: string | null | undefined): void {
    if (!ref) return;
    if (ref in this.cache) {
      delete this.cache[ref];
      this.persist();
    }
  }

  has(ref: string | null | undefined): boolean {
    if (!ref) return false;
    return ref in this.cache;
  }
}
