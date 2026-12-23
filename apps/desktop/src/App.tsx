import React, { useCallback, useEffect, useState } from 'react';
import type {
  AlertDTO,
  DashboardSummaryDTO,
  DeviceDTO,
  MonitoringConfigDTO,
  NetworkEventDTO,
  NetworkInterfaceDTO,
  NetworkProfileDTO,
  SystemStatusDTO,
} from '@netscope/shared';
import { AppShell, type NavSection } from './layouts/AppShell';
import { api, connectSocket, setBrowserSessionToken } from './services/api';
import { LoadingState, NoticeBanner } from './components/ui';
import { OverviewPage } from './pages/OverviewPage';
import { DevicesPage } from './pages/DevicesPage';
import { DeviceDetailsPage } from './pages/DeviceDetailsPage';
import { BandwidthPage } from './pages/BandwidthPage';
import { DnsPage } from './pages/DnsPage';
import { EventsPage } from './pages/EventsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { RoutersPage } from './pages/RoutersPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [tokenInput, setTokenInput] = useState('');

  const [status, setStatus] = useState<SystemStatusDTO | null>(null);
  const [dashboard, setDashboard] = useState<DashboardSummaryDTO | null>(null);
  const [devices, setDevices] = useState<DeviceDTO[]>([]);
  const [networks, setNetworks] = useState<NetworkProfileDTO[]>([]);
  const [interfaces, setInterfaces] = useState<NetworkInterfaceDTO[]>([]);
  const [events, setEvents] = useState<NetworkEventDTO[]>([]);
  const [alerts, setAlerts] = useState<AlertDTO[]>([]);
  const [config, setConfig] = useState<MonitoringConfigDTO | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [st, dash, devs, nets, ifaces, evts, alrts, cfg] = await Promise.all([
        api.getStatus(),
        api.getDashboard(),
        api.getDevices(),
        api.getNetworks(),
        api.getInterfaces(),
        api.getEvents(),
        api.getAlerts(),
        api.getConfig(),
      ]);
      setStatus(st);
      setDashboard(dash);
      setDevices(devs);
      setNetworks(nets);
      setInterfaces(ifaces);
      setEvents(evts);
      setAlerts(alrts);
      setConfig(cfg);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach NetScope local backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      // Wait briefly if backend is just spawning inside Electron
      for (let attempt = 0; attempt < 10 && active; attempt++) {
        try {
          await refreshAll();
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      if (!active) return;

      const sock = await connectSocket();
      sock.on('connect', () => setSocketConnected(true));
      sock.on('disconnect', () => setSocketConnected(false));
      sock.on('system:status', (s: SystemStatusDTO) => setStatus(s));
      sock.on('discovery:updated', () => refreshAll());
      sock.on('metrics:tick', () => refreshAll());
      sock.on('network:event', (evt: NetworkEventDTO) => {
        setEvents((prev) => [evt, ...prev].slice(0, 150));
      });
      sock.on('network:alert', (alert: AlertDTO) => {
        setAlerts((prev) => [alert, ...prev]);
      });
    };

    boot();
    return () => {
      active = false;
    };
  }, [refreshAll]);

  const handleToggleMonitoring = async () => {
    if (status?.monitoringRunning) await api.stopMonitoring();
    else await api.startMonitoring();
    await refreshAll();
  };

  const handleScanNow = async () => {
    await api.triggerScan();
    await refreshAll();
  };

  const handleSelectDevice = (id: string) => {
    setSelectedDeviceId(id);
    setSection('devices');
  };

  const unreadAlerts = alerts.filter((a) => !a.acknowledged).length;

  return (
    <AppShell
      active={section}
      onNavigate={(s) => {
        setSelectedDeviceId(null);
        setSection(s);
      }}
      status={status}
      socketConnected={socketConnected}
      unreadAlerts={unreadAlerts}
      onToggleMonitoring={handleToggleMonitoring}
      onScanNow={handleScanNow}
    >
      {error && (
        <div className="space-y-3">
          <NoticeBanner
            tone="error"
            title="Backend Connection Error"
            message={error}
            action={
              <button
                onClick={refreshAll}
                className="rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1 text-xs font-medium text-rose-100"
              >
                Retry
              </button>
            }
          />
          {!window.netscope && /unauthorized/i.test(error) && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!tokenInput.trim()) return;
                setBrowserSessionToken(tokenInput);
                const sock = await connectSocket();
                sock.on('connect', () => setSocketConnected(true));
                sock.on('disconnect', () => setSocketConnected(false));
                await refreshAll();
              }}
              className="noc-card flex flex-wrap items-center gap-3 rounded-xl p-4"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-cyan-300">Browser Dev Preview — Local Session Token</div>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  In desktop mode Electron authenticates automatically. For browser preview, paste the token from{' '}
                  <code className="mono text-slate-200">data\.session-token</code> or launch the desktop app with{' '}
                  <code className="mono text-slate-200">npm run electron</code>.
                </p>
              </div>
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste local session token…"
                className="mono w-64 rounded-lg border border-slate-700 bg-slate-900/80 px-3 py-1.5 text-xs text-white outline-none focus:border-cyan-500/50"
              />
              <button
                type="submit"
                className="rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                Connect
              </button>
            </form>
          )}
        </div>
      )}

      {loading && !dashboard ? (
        <LoadingState label="Initializing NetScope local telemetry engine…" />
      ) : selectedDeviceId && section === 'devices' ? (
        <DeviceDetailsPage
          deviceId={selectedDeviceId}
          onBack={() => setSelectedDeviceId(null)}
          onSaved={refreshAll}
        />
      ) : section === 'overview' && dashboard ? (
        <OverviewPage
          dashboard={dashboard}
          status={status}
          onNavigate={setSection}
          onSelectDevice={handleSelectDevice}
        />
      ) : section === 'devices' ? (
        <DevicesPage
          devices={devices}
          onSelectDevice={handleSelectDevice}
          onScanNow={handleScanNow}
        />
      ) : section === 'bandwidth' ? (
        <BandwidthPage onSelectDevice={handleSelectDevice} />
      ) : section === 'dns' ? (
        <DnsPage config={config} onConfigChanged={refreshAll} />
      ) : section === 'events' ? (
        <EventsPage
          events={events}
          alerts={alerts}
          onAckAlert={async (id) => {
            await api.ackAlert(id);
            await refreshAll();
          }}
          onAckAll={async () => {
            await api.ackAllAlerts();
            await refreshAll();
          }}
        />
      ) : section === 'analytics' ? (
        <AnalyticsPage devices={devices} networks={networks} />
      ) : section === 'routers' ? (
        <RoutersPage gatewayIp={status?.activeNetwork?.gatewayIp} />
      ) : section === 'settings' && config ? (
        <SettingsPage
          config={config}
          status={status}
          interfaces={interfaces}
          onSaved={async () => {
            await refreshAll();
          }}
          onRefreshInterfaces={async () => {
            await api.refreshInterfaces();
            await refreshAll();
          }}
        />
      ) : null}
    </AppShell>
  );
}
