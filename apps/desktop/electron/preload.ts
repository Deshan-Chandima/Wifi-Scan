import { contextBridge, ipcRenderer } from 'electron';

export interface NetScopeBridge {
  getConnectionInfo: () => Promise<{ apiUrl: string; token: string; isDesktop: boolean }>;
  setAutoStart: (enabled: boolean) => Promise<{ ok: boolean }>;
  setMinimizeToTray: (enabled: boolean) => Promise<{ ok: boolean }>;
  openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
  getPlatformInfo: () => Promise<{ platform: string; arch: string; version: string }>;
}

const bridge: NetScopeBridge = {
  getConnectionInfo: () => ipcRenderer.invoke('netscope:get-connection-info'),
  setAutoStart: (enabled: boolean) => ipcRenderer.invoke('netscope:set-auto-start', enabled),
  setMinimizeToTray: (enabled: boolean) => ipcRenderer.invoke('netscope:set-minimize-to-tray', enabled),
  openExternalUrl: (url: string) => ipcRenderer.invoke('netscope:open-external', url),
  getPlatformInfo: () => ipcRenderer.invoke('netscope:get-platform-info'),
};

contextBridge.exposeInMainWorld('netscope', bridge);
