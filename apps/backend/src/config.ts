import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

export interface BackendConfig {
  host: string;
  port: number;
  dataDir: string;
  databaseUrl: string;
  sessionToken: string;
  authDisabledForDev: boolean;
  networkAgentDir: string;
  version: string;
}

export function loadConfig(): BackendConfig {
  const rootDir = path.resolve(__dirname, '..', '..', '..');
  const dataDir = process.env.NETSCOPE_DATA_DIR
    ? path.resolve(process.env.NETSCOPE_DATA_DIR)
    : path.join(rootDir, 'data');

  fs.mkdirSync(dataDir, { recursive: true });

  const defaultDbPath = path.join(dataDir, 'netscope.db').replace(/\\/g, '/');
  const databaseUrl = process.env.DATABASE_URL || `file:${defaultDbPath}`;
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = databaseUrl;
  }

  let sessionToken = (process.env.NETSCOPE_TOKEN || '').trim();
  const tokenFile = path.join(dataDir, '.session-token');
  if (!sessionToken) {
    if (process.env.NETSCOPE_EPHEMERAL_TOKEN === '1') {
      sessionToken = crypto.randomBytes(32).toString('hex');
    } else if (fs.existsSync(tokenFile)) {
      sessionToken = fs.readFileSync(tokenFile, 'utf8').trim();
    } else {
      sessionToken = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(tokenFile, sessionToken, { mode: 0o600 });
    }
  }

  const port = Number(process.env.NETSCOPE_PORT || 45721);
  const host = process.env.NETSCOPE_HOST || '127.0.0.1';
  const safeHost = host === '127.0.0.1' || host === 'localhost' || host === '::1' ? host : '127.0.0.1';

  const networkAgentDir = process.env.NETSCOPE_AGENT_DIR
    ? path.resolve(process.env.NETSCOPE_AGENT_DIR)
    : path.join(rootDir, 'apps', 'network-agent');

  return {
    host: safeHost,
    port: Number.isFinite(port) && port > 0 && port < 65536 ? port : 45721,
    dataDir,
    databaseUrl,
    sessionToken,
    authDisabledForDev: process.env.NETSCOPE_DEV_NO_AUTH === '1',
    networkAgentDir,
    version: '0.1.0',
  };
}
