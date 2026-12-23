import React from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Gauge,
  Globe,
  Laptop2,
  LayoutDashboard,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Router,
  Settings,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import type { SystemStatusDTO } from '@netscope/shared';

export type NavSection =
  | 'overview'
  | 'devices'
  | 'bandwidth'
  | 'dns'
  | 'events'
  | 'analytics'
  | 'routers'
  | 'settings';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'devices', label: 'Connected Devices', icon: Laptop2 },
  { id: 'bandwidth', label: 'Bandwidth', icon: Gauge },
  { id: 'dns', label: 'Domain Activity', icon: Globe },
  { id: 'events', label: 'Network Events', icon: Activity },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'routers', label: 'Router Integrations', icon: Router },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AppShell({
  active,
  onNavigate,
  status,
  socketConnected,
  unreadAlerts,
  onToggleMonitoring,
  onScanNow,
  children,
}: {
  active: NavSection;
  onNavigate: (section: NavSection) => void;
  status: SystemStatusDTO | null;
  socketConnected: boolean;
  unreadAlerts: number;
  onToggleMonitoring: () => void;
  onScanNow: () => void;
  children: React.ReactNode;
}) {
  const running = status?.monitoringRunning ?? false;
  const scanning = status?.scanningInProgress ?? false;
  const activeNet = status?.activeNetwork;

  return (
    <div className="noc-bg flex h-screen w-screen overflow-hidden text-slate-100">
      {/* Left Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#070f1f]/95">
        <div className="flex items-center gap-3 border-b border-slate-800/80 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/35 bg-gradient-to-br from-cyan-500/20 to-blue-600/20 shadow-lg shadow-cyan-500/10">
            <Radar className="h-5 w-5 text-cyan-400" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-wide text-white">NETSCOPE</div>
            <div className="text-[10px] font-medium uppercase tracking-widest text-cyan-400/80">
              Network Operations
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-all ${
                  isActive
                    ? 'border border-cyan-500/30 bg-gradient-to-r from-cyan-500/15 to-blue-500/10 text-cyan-200 shadow-sm'
                    : 'border border-transparent text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 ${isActive ? 'text-cyan-400' : 'text-slate-500 group-hover:text-slate-300'}`} />
                  {item.label}
                </span>
                {item.id === 'events' && unreadAlerts > 0 && (
                  <span className="rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                    {unreadAlerts > 99 ? '99+' : unreadAlerts}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 p-3">
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Local-only data
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-medium ${
                  socketConnected ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${socketConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                {socketConnected ? 'Live' : 'Reconnecting'}
              </span>
            </div>
            <div className="mt-2 truncate text-[10px] text-slate-500">
              v{status?.backendVersion ?? '0.1.0'} · Npcap: {status?.npcap.installed ? 'Detected' : 'Optional / Absent'}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-800/80 bg-[#070f1f]/80 px-6 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5">
              <Wifi className={`h-4 w-4 shrink-0 ${activeNet ? 'text-cyan-400' : 'text-slate-500'}`} />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">
                  {activeNet ? activeNet.name : 'No active network detected'}
                </div>
                <div className="truncate text-[10px] text-slate-400 mono">
                  {activeNet
                    ? `${activeNet.subnetCidr ?? activeNet.localIp ?? ''} · GW ${activeNet.gatewayIp ?? 'N/A'}`
                    : 'Check interface selection in Settings'}
                </div>
              </div>
            </div>

            {status?.demoMode && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-amber-300">
                Demo Mode · Sample Data
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onScanNow}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/40 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin text-cyan-400' : ''}`} />
              {scanning ? 'Scanning…' : 'Scan Now'}
            </button>

            <button
              onClick={onToggleMonitoring}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                running
                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'border-cyan-500/35 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
              }`}
            >
              {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {running ? 'Monitoring' : 'Start Monitoring'}
            </button>

            <button
              onClick={() => onNavigate('events')}
              title="Notifications & Events"
              className="relative rounded-lg border border-slate-700 bg-slate-800/80 p-2 text-slate-300 transition hover:border-cyan-500/40 hover:text-white"
            >
              <Bell className="h-4 w-4" />
              {unreadAlerts > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                  {unreadAlerts > 9 ? '9+' : unreadAlerts}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Scrollable View Body */}
        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-[1440px] space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
