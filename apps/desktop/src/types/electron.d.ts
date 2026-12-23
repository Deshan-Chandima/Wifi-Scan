export {};

declare global {
  interface Window {
    netscope?: {
      getConnectionInfo: () => Promise<{ apiUrl: string; token: string; isDesktop: boolean }>;
      setAutoStart: (enabled: boolean) => Promise<{ ok: boolean }>;
      setMinimizeToTray: (enabled: boolean) => Promise<{ ok: boolean }>;
      openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
      getPlatformInfo: () => Promise<{ platform: string; arch: string; version: string }>;
    };
  }
}
