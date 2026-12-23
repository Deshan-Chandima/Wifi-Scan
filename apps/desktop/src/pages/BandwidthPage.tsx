import React, { useEffect, useState } from 'react';
import { Gauge } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatBytes } from '@netscope/shared';
import { api, type TrafficResponse } from '../services/api';
import { Card, DataSourcePill, EmptyState, LoadingState, NoticeBanner } from '../components/ui';

const RANGES = ['live', 'hourly', 'daily', 'weekly', 'monthly'] as const;

export function BandwidthPage({ onSelectDevice }: { onSelectDevice: (id: string) => void }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>('live');
  const [data, setData] = useState<TrafficResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getTraffic(range)
      .then(setData)
      .finally(() => setLoading(false));
  }, [range]);

  const series = (data?.series ?? []).map((p) => ({
    label:
      range === 'live' || range === 'hourly'
        ? new Date(p.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : new Date(p.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' }),
    downloadMbps: Number((p.downloadRateBps / 1_000_000).toFixed(2)),
    uploadMbps: Number((p.uploadRateBps / 1_000_000).toFixed(2)),
    downloadMB: Number((p.downloadBytes / 1_048_576).toFixed(2)),
    uploadMB: Number((p.uploadBytes / 1_048_576).toFixed(2)),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">Bandwidth Analytics</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Stored internally in bytes · Displayed in KB / MB / GB / TB
          </p>
        </div>

        <div className="flex rounded-lg border border-slate-800 bg-slate-900/70 p-1">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition ${
                range === r ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-white'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {data?.capability.limitationMessage && (
        <NoticeBanner
          tone="warning"
          title="Traffic Source Limitation"
          message={data.capability.limitationMessage}
        />
      )}

      {loading ? (
        <LoadingState />
      ) : (
        <>
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                {range === 'live' ? 'Live Throughput (Mbps)' : `Traffic Consumption (${range})`}
              </h2>
              <div className="flex gap-1.5">
                {(data?.capability.activeSources ?? ['unavailable']).map((s) => (
                  <DataSourcePill key={s} source={s} />
                ))}
              </div>
            </div>
            {series.length === 0 ? (
              <EmptyState
                icon={Gauge}
                title="No Traffic Data Recorded"
                description="Enable NetFlow/IPFIX/sFlow collectors in Settings or connect a router adapter exposing traffic counters."
              />
            ) : range === 'live' ? (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} unit=" M" />
                    <Tooltip contentStyle={{ backgroundColor: '#0b152a', borderColor: 'rgba(34,211,238,0.3)', borderRadius: 8, fontSize: 12 }} />
                    <Area type="monotone" dataKey="downloadMbps" name="Download (Mbps)" stroke="#22d3ee" fill="rgba(34,211,238,0.22)" />
                    <Area type="monotone" dataKey="uploadMbps" name="Upload (Mbps)" stroke="#3b82f6" fill="rgba(59,130,246,0.18)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} unit=" MB" />
                    <Tooltip contentStyle={{ backgroundColor: '#0b152a', borderColor: 'rgba(34,211,238,0.3)', borderRadius: 8, fontSize: 12 }} />
                    <Bar dataKey="downloadMB" name="Download (MB)" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="uploadMB" name="Upload (MB)" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card>
            <h2 className="mb-4 text-sm font-semibold text-white">Top Devices by Combined Traffic</h2>
            {!data?.topDevices.length ? (
              <EmptyState
                icon={Gauge}
                title="Individual Usage Unavailable"
                description="NetScope never estimates individual device traffic from the local computer's interface counters."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="py-2">Device</th>
                      <th className="py-2">IP Address</th>
                      <th className="py-2 text-right">Upload</th>
                      <th className="py-2 text-right">Download</th>
                      <th className="py-2 text-right">Combined</th>
                      <th className="py-2 text-right">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {data.topDevices.map((d) => (
                      <tr
                        key={d.deviceId}
                        onClick={() => onSelectDevice(d.deviceId)}
                        className="cursor-pointer hover:bg-cyan-500/5"
                      >
                        <td className="py-2.5 font-medium text-white">{d.name}</td>
                        <td className="mono py-2.5 text-slate-400">{d.ipAddress ?? '—'}</td>
                        <td className="tabular-nums py-2.5 text-right text-blue-300">{formatBytes(d.uploadBytes)}</td>
                        <td className="tabular-nums py-2.5 text-right text-cyan-300">{formatBytes(d.downloadBytes)}</td>
                        <td className="tabular-nums py-2.5 text-right font-semibold text-white">{formatBytes(d.totalBytes)}</td>
                        <td className="py-2.5 text-right"><DataSourcePill source={d.source} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
