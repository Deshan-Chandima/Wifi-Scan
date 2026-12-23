import React from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Laptop2,
  ShieldAlert,
  Wifi,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatBitrate, formatBytes } from '@netscope/shared';
import type { DashboardSummaryDTO, SystemStatusDTO } from '@netscope/shared';
import {
  Card,
  DataSourcePill,
  EmptyState,
  formatRelativeTime,
  NoticeBanner,
  StatCard,
} from '../components/ui';
import type { NavSection } from '../layouts/AppShell';

export function OverviewPage({
  dashboard,
  status,
  onNavigate,
  onSelectDevice,
}: {
  dashboard: DashboardSummaryDTO;
  status: SystemStatusDTO | null;
  onNavigate: (section: NavSection) => void;
  onSelectDevice: (id: string) => void;
}) {
  const liveChartData = dashboard.liveSeries.map((p) => ({
    time: new Date(p.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    downloadMbps: Number((p.downloadRateBps / 1_000_000).toFixed(2)),
    uploadMbps: Number((p.uploadRateBps / 1_000_000).toFixed(2)),
  }));

  const dailyChartData = dashboard.dailyUsage.map((p) => ({
    day: new Date(p.timestamp).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }),
    downloadGB: Number((p.downloadBytes / 1_073_741_824).toFixed(2)),
    uploadGB: Number((p.uploadBytes / 1_073_741_824).toFixed(2)),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">Network Overview</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Authorized real-time visibility for{' '}
            <span className="text-cyan-300">{dashboard.activeNetwork?.name ?? 'current local network'}</span>
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span>Traffic Source:</span>
          <DataSourcePill source={dashboard.trafficSource} />
        </div>
      </div>

      {!dashboard.demoMode && status?.trafficCapability.limitationMessage && (
        <NoticeBanner
          tone="info"
          title="Per-Device Bandwidth Telemetry Unavailable"
          message={status.trafficCapability.limitationMessage}
          action={
            <button
              onClick={() => onNavigate('routers')}
              className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
            >
              Configure Router
            </button>
          }
        />
      )}

      {/* Primary KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <StatCard
          label="Total Devices"
          value={dashboard.totalDevices}
          sublabel={`${dashboard.activeDevices} active now`}
          icon={Laptop2}
          accent="cyan"
        />
        <StatCard
          label="Active Devices"
          value={dashboard.activeDevices}
          sublabel="Online on LAN"
          icon={Wifi}
          accent="emerald"
        />
        <StatCard
          label="Unknown Devices"
          value={dashboard.unknownDevices}
          sublabel="Unlabeled / review"
          icon={ShieldAlert}
          accent={dashboard.unknownDevices > 0 ? 'amber' : 'slate'}
        />
        <StatCard
          label="Download Speed"
          value={formatBitrate(dashboard.currentDownloadRateBps)}
          sublabel={`Total: ${formatBytes(dashboard.totalDownloadBytes)}`}
          icon={ArrowDownLeft}
          accent="cyan"
          source={dashboard.trafficSource}
        />
        <StatCard
          label="Upload Speed"
          value={formatBitrate(dashboard.currentUploadRateBps)}
          sublabel={`Total: ${formatBytes(dashboard.totalUploadBytes)}`}
          icon={ArrowUpRight}
          accent="blue"
          source={dashboard.trafficSource}
        />
        <StatCard
          label="DNS Queries (24h)"
          value={dashboard.dnsAvailable ? dashboard.dnsQueriesLast24h.toLocaleString() : 'N/A'}
          sublabel={dashboard.dnsAvailable ? 'Queries (not visits)' : 'No DNS source'}
          icon={Activity}
          accent={dashboard.dnsAvailable ? 'blue' : 'slate'}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Live Network Bandwidth</h2>
              <p className="text-xs text-slate-400">Upload vs download throughput (Mbps)</p>
            </div>
            <DataSourcePill source={dashboard.trafficSource} />
          </div>
          {liveChartData.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No Live Throughput Samples Yet"
              description="Connect a supported router adapter or enable NetFlow/IPFIX/sFlow to stream live bandwidth telemetry."
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={liveChartData}>
                  <defs>
                    <linearGradient id="dlGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#22d3ee" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="ulGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis dataKey="time" stroke="#64748b" fontSize={11} />
                  <YAxis stroke="#64748b" fontSize={11} unit=" M" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0b152a',
                      borderColor: 'rgba(34,211,238,0.3)',
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Area type="monotone" dataKey="downloadMbps" name="Download (Mbps)" stroke="#22d3ee" strokeWidth={2} fill="url(#dlGrad)" />
                  <Area type="monotone" dataKey="uploadMbps" name="Upload (Mbps)" stroke="#3b82f6" strokeWidth={2} fill="url(#ulGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Daily Consumption</h2>
              <p className="text-xs text-slate-400">Upload vs download (GB)</p>
            </div>
          </div>
          {dailyChartData.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No Daily History"
              description="Historical totals accumulate automatically once a traffic source is active."
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis dataKey="day" stroke="#64748b" fontSize={10} />
                  <YAxis stroke="#64748b" fontSize={11} unit="G" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0b152a',
                      borderColor: 'rgba(34,211,238,0.3)',
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="downloadGB" name="Download (GB)" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="uploadGB" name="Upload (GB)" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Bottom Row: Top Devices + Latest Events */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Top Bandwidth Consumers</h2>
              <p className="text-xs text-slate-400">Per-device traffic from authorized sources only</p>
            </div>
            <button
              onClick={() => onNavigate('bandwidth')}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              View all →
            </button>
          </div>
          {dashboard.topDevices.length === 0 ? (
            <EmptyState
              icon={Laptop2}
              title="Per-Device Data Unavailable"
              description="NetScope will never estimate other devices' traffic from this PC's network card. Enable router client stats or NetFlow/sFlow."
            />
          ) : (
            <div className="space-y-3">
              {dashboard.topDevices.map((d) => {
                const maxTotal = dashboard.topDevices[0]?.totalBytes || 1;
                const pct = Math.max(4, Math.round((d.totalBytes / maxTotal) * 100));
                return (
                  <button
                    key={d.deviceId}
                    onClick={() => onSelectDevice(d.deviceId)}
                    className="block w-full rounded-lg border border-transparent p-2 text-left transition hover:border-cyan-500/25 hover:bg-slate-800/40"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-medium text-slate-100">
                        {d.name}{' '}
                        <span className="mono text-[10px] text-slate-500">{d.ipAddress ?? ''}</span>
                      </span>
                      <span className="tabular-nums text-slate-300">
                        {formatBytes(d.totalBytes)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                      <span>↓ {formatBytes(d.downloadBytes)} · ↑ {formatBytes(d.uploadBytes)}</span>
                      <DataSourcePill source={d.source} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Latest Network Events</h2>
              <p className="text-xs text-slate-400">Discovery, topology, and threshold alerts</p>
            </div>
            <button
              onClick={() => onNavigate('events')}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              Event log →
            </button>
          </div>
          {dashboard.latestEvents.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No Events Recorded"
              description="Network changes, device arrivals, and alerts will appear here in real time."
            />
          ) : (
            <div className="space-y-2.5">
              {dashboard.latestEvents.map((evt) => (
                <div
                  key={evt.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-800/80 bg-slate-900/50 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          evt.severity === 'critical'
                            ? 'bg-rose-500'
                            : evt.severity === 'warning'
                              ? 'bg-amber-400'
                              : 'bg-cyan-400'
                        }`}
                      />
                      <span className="truncate text-xs font-semibold text-slate-100">{evt.title}</span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">{evt.message}</p>
                  </div>
                  <span className="shrink-0 text-[10px] text-slate-500">
                    {formatRelativeTime(evt.occurredAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
