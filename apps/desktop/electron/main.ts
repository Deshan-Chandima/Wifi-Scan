import { app, BrowserWindow, ipcMain, Menu, nativeImage, safeStorage, shell, Tray } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fork, type ChildProcess } from 'node:child_process';

const isDev = !app.isPackaged;
const BACKEND_PORT = Number(process.env.NETSCOPE_PORT || 45721);
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const ALLOWED_EXTERNAL_HOSTS = new Set(['npcap.com', 'nmap.org', 'github.com']);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let backendProcess: ChildProcess | null = null;
let isQuitting = false;
let minimizeToTray = true;
let sessionToken = '';

function getDataDir(): string {
  const dir = isDev
    ? path.resolve(__dirname, '..', '..', '..', 'data')
    : path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Retrieves or generates the vault master key encrypted by Windows DPAPI via Electron safeStorage.
 */
function getOrCreateVaultKey(dataDir: string): string | undefined {
  const keyFile = path.join(dataDir, 'vault-key.safe');
  try {
    if (safeStorage.isEncryptionAvailable()) {
      if (fs.existsSync(keyFile)) {
        const encrypted = fs.readFileSync(keyFile);
        return safeStorage.decryptString(encrypted);
      }
      const rawKey = crypto.randomBytes(32).toString('hex');
      const encrypted = safeStorage.encryptString(rawKey);
      fs.writeFileSync(keyFile, encrypted, { mode: 0o600 });
      return rawKey;
    }
  } catch (err) {
    console.warn('[netscope-electron] safeStorage unavailable, falling back to backend vault key:', err);
  }
  return undefined;
}

function createTrayIcon(): Electron.NativeImage {
  // Simple crisp cyan radar ring PNG embedded as SVG data URL
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="7" fill="#081021"/>
    <circle cx="16" cy="16" r="10" fill="none" stroke="#22d3ee" stroke-width="2.2" opacity="0.45"/>
    <circle cx="16" cy="16" r="6" fill="none" stroke="#38bdf8" stroke-width="2.2"/>
    <circle cx="16" cy="16" r="2.6" fill="#22d3ee"/>
  </svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

function resolveBackendEntry(): string | null {
  if (isDev) {
    const devDist = path.resolve(__dirname, '..', '..', 'backend', 'dist', 'index.js');
    if (fs.existsSync(devDist)) return devDist;
    return null;
  }
  const packaged = path.join(process.resourcesPath, 'backend', 'dist', 'index.js');
  return fs.existsSync(packaged) ? packaged : null;
}

function resolveAgentDir(): string {
  return isDev
    ? path.resolve(__dirname, '..', '..', 'network-agent')
    : path.join(process.resourcesPath, 'network-agent');
}

function startBackend(): void {
  const dataDir = getDataDir();
  const vaultKey = getOrCreateVaultKey(dataDir);

  if (isDev && process.env.NETSCOPE_EXTERNAL_BACKEND === '1') {
    const tokenFile = path.join(dataDir, '.session-token');
    sessionToken = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : '';
    return;
  }

  const entry = resolveBackendEntry();
  if (!entry) {
    console.warn('[netscope-electron] Backend dist entrypoint not found; expecting standalone backend.');
    const tokenFile = path.join(dataDir, '.session-token');
    sessionToken = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : '';
    return;
  }

  sessionToken = crypto.randomBytes(32).toString('hex');
  const dbPath = path.join(dataDir, 'netscope.db').replace(/\\/g, '/');

  backendProcess = fork(entry, [], {
    silent: false,
    env: {
      ...process.env,
      NETSCOPE_HOST: '127.0.0.1',
      NETSCOPE_PORT: String(BACKEND_PORT),
      NETSCOPE_TOKEN: sessionToken,
      NETSCOPE_EPHEMERAL_TOKEN: '1',
      NETSCOPE_DATA_DIR: dataDir,
      NETSCOPE_AGENT_DIR: resolveAgentDir(),
      DATABASE_URL: `file:${dbPath}`,
      ...(vaultKey ? { NETSCOPE_VAULT_KEY: vaultKey } : {}),
    },
  });

  backendProcess.on('exit', (code) => {
    console.log(`[netscope-electron] Backend exited with code ${code}`);
    backendProcess = null;
  });
}

function stopBackend(): void {
  if (backendProcess) {
    try {
      backendProcess.kill('SIGTERM');
    } catch {
      // ignore
    }
    backendProcess = null;
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#060d1b',
    title: 'NetScope — Network Monitoring & Analytics',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' && ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
        shell.openExternal(url).catch(() => undefined);
      }
    } catch {
      // deny invalid URLs
    }
    return { action: 'deny' };
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL).catch(() => undefined);
  } else {
    const indexHtml = path.join(__dirname, '..', 'dist', 'index.html');
    mainWindow.loadFile(indexHtml).catch(() => undefined);
  }
}

function createTray(): void {
  try {
    tray = new Tray(createTrayIcon());
    tray.setToolTip('NetScope — Network Monitoring');
    const menu = Menu.buildFromTemplate([
      {
        label: 'Open NetScope',
        click: () => {
          mainWindow?.show();
          mainWindow?.focus();
        },
      },
      { type: 'separator' },
      {
        label: 'Quit NetScope',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
    tray.on('double-click', () => {
      mainWindow?.show();
      mainWindow?.focus();
    });
  } catch (err) {
    console.warn('[netscope-electron] Tray creation failed:', err);
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('netscope:get-connection-info', () => ({
    apiUrl: BACKEND_URL,
    token: sessionToken,
    isDesktop: true,
  }));

  ipcMain.handle('netscope:set-auto-start', (_evt, enabled: boolean) => {
    if (process.platform === 'win32' || process.platform === 'darwin') {
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    }
    return { ok: true };
  });

  ipcMain.handle('netscope:set-minimize-to-tray', (_evt, enabled: boolean) => {
    minimizeToTray = Boolean(enabled);
    return { ok: true };
  });

  ipcMain.handle('netscope:open-external', async (_evt, url: string) => {
    try {
      const parsed = new URL(String(url));
      if (parsed.protocol === 'https:' && ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
        await shell.openExternal(parsed.toString());
        return { ok: true };
      }
    } catch {
      // blocked
    }
    return { ok: false };
  });

  ipcMain.handle('netscope:get-platform-info', () => ({
    platform: process.platform,
    arch: process.arch,
    version: app.getVersion(),
  }));
}

const singleLock = app.requestSingleInstanceLock();
if (!singleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    startBackend();
    createWindow();
    createTray();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    stopBackend();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
