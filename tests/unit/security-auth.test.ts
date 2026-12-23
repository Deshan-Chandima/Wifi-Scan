import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { constantTimeEqual, isLoopbackAddress } from '../../apps/backend/src/security/auth';
import { SecretVault } from '../../apps/backend/src/security/secrets';

describe('security primitives', () => {
  it('verifies loopback-only addresses', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.1.42')).toBe(false);
    expect(isLoopbackAddress('8.8.8.8')).toBe(false);
  });

  it('compares tokens in constant time', () => {
    expect(constantTimeEqual('abc123', 'abc123')).toBe(true);
    expect(constantTimeEqual('abc123', 'abc124')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
  });

  it('encrypts secrets at rest without plaintext leakage', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'netscope-vault-'));
    try {
      const vault = new SecretVault(tmpDir);
      const ref = vault.put({ password: 'SuperSecretRouterPassword!' });
      const rawFile = fs.readFileSync(path.join(tmpDir, 'vault.enc.json'), 'utf8');
      expect(rawFile).not.toContain('SuperSecretRouterPassword!');
      expect(vault.get<{ password: string }>(ref)?.password).toBe('SuperSecretRouterPassword!');
      vault.delete(ref);
      expect(vault.has(ref)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
