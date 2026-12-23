import React, { useEffect, useState } from 'react';
import { ArrowLeft, Globe, History, Save, ShieldCheck } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatBitrate, formatBytes } from '@netscope/shared';
import { api, type DeviceDetailsResponse } from '../services/api';
import {
  Card,
  DataSourcePill,
  EmptyState,
  formatRelativeTime,
  LoadingState,
  NoticeBanner,
  StatusBadge,
} from '../components/ui';

type TabId = 'overview' | 'bandwidth' | 'activity' | 'history';

export function DeviceDetailsPage({
  deviceId,
  onBack,
  onSaved,
}: {
  deviceId: string;
  onBack: () => void;
  onSaved: () => void;
}) {
  const [data, setData] = useState<DeviceDetailsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>('overview');

  const [label, setLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [isKnown, setIsKnown] = useState(false);
  const [deviceType, setDeviceType] = useState('unknown');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .getDevice(deviceId)
      .then((res) => {
        setData(res);
        setLabel(res.device.customLabel ?? '');
        setNotes(res.device.notes ?? '');
        setIsKnown(res.device.isKnown);
        setDeviceType(res.device.deviceType);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [deviceId]);

  const handleSave = async () => {
    if (!data || data.demoMode) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      await api.updateDevice(deviceId, {
        customLabel: label.trim() || null,
        notes: notes.trim() || null,
        isKnown,
        deviceType,
      });
      setSaveMsg('Saved.');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState label="Loading device details…" />;
  if (error) return <NoticeBanner tone="error" title="Failed to load device" message={error} />;
  if (!data) return null;

  const { device } = data;
  const chartData = data.trafficHourly.map((p) => ({
    time: new Date(p.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    downloadMbps: Number((p.downloadRateBps / 1_000_000).toFixed(2)),
    uploadMbps: Number((p.uploadRateBps / 1_000_000).toFixed(2)),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="rounded-lg border border-slate-700 bg-slate-800/80 p-2 text-slate-300 hover:border-cyan-500/40 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold text-white">
                {device.customLabel || device.hostname || device.ipAddress || 'Device'}
              </h1>
              <StatusBadge status={device.status} />
            </div>
            <p className="mono mt-0.5 text-xs text-slate-400">
              {device.ipAddress ?? 'No IP'} · {device.macAddress ?? 'No MAC'} · {device.vendor ?? 'Unknown vendor'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <DataSourcePill source={device.discoverySource} />
          <DataSourcePill source={device.trafficSource} />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-800">
        {(['overview', 'bandwidth', 'activity', 'history'] as TabId[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`border-b-2 px-4 py-2.5 text-xs font-medium capitalize transition ${
              tab === t
                ? 'border-cyan-400 text-cyan-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold text-white">Device Identification</h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-500">Hostname</span>
                <div className="mono mt-0.5 text-slate-200">{device.hostname ?? '—'}</div>
              </div>
              <div>
                <span className="text-slate-500">Manufacturer</span>
                <div className="mt-0.5 text-slate-200">{device.vendor ?? 'Unknown'}</div>
              </div>
              <div>
                <span className="text-slate-500">IPv4 Address</span>
                <div className="mono mt-0.5 text-slate-200">{device.ipAddress ?? '—'}</div>
              </div>
              <div>
                <span className="text-slate-500">MAC Address</span>
                <div className="mono mt-0.5 text-slate-200">
                  {device.macAddress ?? '—'}{' '}
                  {device.isRandomizedMac && <span className="text-amber-400">(Randomized)</span>}
                </div>
              </div>
              <div>
                <span className="text-slate-500">First Seen</span>
                <div className="mt-0.5 text-slate-200">{new Date(device.firstSeenAt).toLocaleString()}</div>
              </div>
              <div>
                <span className="text-slate-500">Last Seen</span>
                <div className="mt-0.5 text-slate-200">{formatRelativeTime(device.lastSeenAt)}</div>
              </div>
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Administrator Label & Notes</h2>
              {saveMsg && <span className="text-xs text-emerald-400">{saveMsg}</span>}
            </div>
            <input
              type="text"
              value={label}
              disabled={data.demoMode}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Custom device label (e.g. Office Laptop)"
              className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white outline-none focus:border-cyan-500/50 disabled:opacity-50"
            />
            <div className="flex items-center gap-4">
              <select
                value={deviceType}
                disabled={data.demoMode}
                onChange={(e) => setDeviceType(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-slate-200 outline-none"
              >
                <option value="unknown">Unknown Type</option>
                <option value="router">Router</option>
                <option value="computer">Computer</option>
                <option value="phone">Phone</option>
                <option value="tablet">Tablet</option>
                <option value="tv">TV / Media</option>
                <option value="iot">IoT</option>
                <option value="nas">NAS</option>
                <option value="printer">Printer</option>
                <option value="camera">Camera</option>
                <option value="server">Server</option>
                <option value="console">Console</option>
              </select>

              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={isKnown}
                  disabled={data.demoMode}
                  onChange={(e) => setIsKnown(e.target.checked)}
                  className="accent-cyan-500"
                />
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Mark as Known Device
              </label>
            </div>
            <textarea
              rows={3}
              value={notes}
              disabled={data.demoMode}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional administrator notes…"
              className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white outline-none focus:border-cyan-500/50 disabled:opacity-50"
            />
            <button
              onClick={handleSave}
              disabled={saving || data.demoMode}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-cyan-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {data.demoMode ? 'Read-only in Demo Mode' : saving ? 'Saving…' : 'Save Changes'}
            </button>
          </Card>
        </div>
      )}

      {tab === 'bandwidth' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card>
              <div className="text-[11px] uppercase text-slate-400">Current Download</div>
              <div className="tabular-nums mt-1 text-xl font-semibold text-cyan-300">{formatBitrate(device.downloadRateBps)}</div>
              <div className="mt-2"><DataSourcePill source={device.trafficSource} /></div>
            </Card>
            <Card>
              <div className="text-[11px] uppercase text-slate-400">Current Upload</div>
              <div className="tabular-nums mt-1 text-xl font-semibold text-blue-300">{formatBitrate(device.uploadRateBps)}</div>
              <div className="mt-2"><DataSourcePill source={device.trafficSource} /></div>
            </Card>
            <Card>
              <div className="text-[11px] uppercase text-slate-400">Total Download</div>
              <div className="tabular-nums mt-1 text-xl font-semibold text-white">{formatBytes(device.downloadBytes)}</div>
              <div className="mt-2"><DataSourcePill source={device.trafficSource} /></div>
            </Card>
            <Card>
              <div className="text-[11px] uppercase text-slate-400">Total Upload</div>
              <div className="tabular-nums mt-1 text-xl font-semibold text-white">{formatBytes(device.uploadBytes)}</div>
              <div className="mt-2"><DataSourcePill source={device.trafficSource} /></div>
            </Card>
          </div>
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-white">Historical Throughput</h2>
            {chartData.length === 0 ? (
              <EmptyState
                icon={History}
                title="Per-Device Bandwidth Unavailable"
                description="This device has no traffic telemetry yet. Connect a router with per-client statistics or enable NetFlow/IPFIX/sFlow."
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="time" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} unit=" M" />
                    <Tooltip contentStyle={{ backgroundColor: '#0b152a', borderColor: 'rgba(34,211,238,0.3)', borderRadius: 8, fontSize: 12 }} />
                    <Area type="monotone" dataKey="downloadMbps" name="Download (Mbps)" stroke="#22d3ee" fill="rgba(34,211,238,0.18)" />
                    <Area type="monotone" dataKey="uploadMbps" name="Upload (Mbps)" stroke="#3b82f6" fill="rgba(59,130,246,0.15)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'activity' && (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Associated DNS Queries</h2>
            <span className="text-[11px] text-amber-300/90">DNS queries ≠ confirmed website visits</span>
          </div>
          {data.dnsActivity.length === 0 ? (
            <EmptyState
              icon={Globe}
              title="No DNS Queries Logged for This Device"
              description="Configure Pi-hole, AdGuard Home, or authorized DNS syslog forwarding to correlate DNS queries with this IP."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="py-2">Domain</th>
                    <th className="py-2">Type</th>
                    <th className="py-2">Status</th>
                    <th className="py-2">Source</th>
                    <th className="py-2 text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {data.dnsActivity.map((d) => (
                    <tr key={d.id}>
                      <td className="mono py-2 text-cyan-300">{d.domain}</td>
                      <td className="py-2 text-slate-300">{d.recordType}</td>
                      <td className="py-2 text-slate-400">{d.responseStatus}</td>
                      <td className="py-2"><DataSourcePill source={d.source} /></td>
                      <td className="py-2 text-right text-slate-400">{new Date(d.queriedAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'history' && (
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-white">Connection Observations Timeline</h2>
          {data.observations.length === 0 ? (
            <EmptyState
              icon={History}
              title="No Observations Recorded"
              description="Periodic scans append timestamped reachability observations here."
            />
          ) : (
            <div className="space-y-2">
              {data.observations.map((obs) => (
                <div
                  key={obs.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/70 bg-slate-900/50 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <StatusBadge status={obs.status} />
                    <span className="mono text-slate-300">{obs.ipAddress ?? '—'}</span>
                    <DataSourcePill source={obs.source} />
                    {obs.rttMs !== null && <span className="text-slate-500">{obs.rttMs.toFixed(1)} ms RTT</span>}
                  </div>
                  <span className="text-slate-500">{new Date(obs.observedAt).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
