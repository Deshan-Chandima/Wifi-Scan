import React, { useEffect, useState } from 'react';
import { Globe, Plus, Search, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { MonitoringConfigDTO } from '@netscope/shared';
import { api, type DnsResponse } from '../services/api';
import { Card, DataSourcePill, EmptyState, LoadingState, NoticeBanner } from '../components/ui';

export function DnsPage({
  config,
  onConfigChanged,
}: {
  config: MonitoringConfigDTO | null;
  onConfigChanged: () => void;
}) {
  const [search, setSearch] = useState('');
  const [hours, setHours] = useState(24);
  const [data, setData] = useState<DnsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [showAdd, setShowAdd] = useState(false);
  const [cName, setCName] = useState('Local AdGuard Home');
  const [cType, setCType] = useState<'pihole' | 'adguard' | 'logfile'>('adguard');
  const [cUrl, setCUrl] = useState('http://192.168.1.2:3000');
  const [cUser, setCUser] = useState('');
  const [cSecret, setCSecret] = useState('');
  const [cPath, setCPath] = useState('');

  const load = () => {
    setLoading(true);
    api
      .getDns({ search: search.trim() || undefined, hours })
      .then(setData)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, hours]);

  const handleAddConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.addDnsConnector({
      name: cName,
      type: cType,
      enabled: true,
      url: cType === 'logfile' ? undefined : cUrl,
      username: cType === 'adguard' ? cUser : undefined,
      password: cType === 'adguard' ? cSecret : undefined,
      apiToken: cType === 'pihole' ? cSecret : undefined,
      logPath: cType === 'logfile' ? cPath : undefined,
    });
    setShowAdd(false);
    setCSecret('');
    onConfigChanged();
  };

  const handleDeleteConnector = async (id: string) => {
    await api.deleteDnsConnector(id);
    onConfigChanged();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">Domain Activity (DNS)</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Authorized DNS query logs only · Never decrypts HTTPS or inspects private traffic
          </p>
        </div>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3.5 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
        >
          <Plus className="h-3.5 w-3.5" />
          Add DNS Source
        </button>
      </div>

      <NoticeBanner
        tone="info"
        title="DNS Queries ≠ Confirmed Website Visits"
        message="Background apps, CDNs, ads, and OS telemetry generate DNS queries continuously. Encrypted DNS (DoH / DoT) bypasses plain LAN DNS resolvers and cannot be observed without an authorized resolver."
      />

      {showAdd && (
        <Card>
          <form onSubmit={handleAddConnector} className="space-y-3">
            <h2 className="text-sm font-semibold text-white">Add Authorized DNS Connector</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <input
                required
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                placeholder="Connector Name"
                className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
              />
              <select
                value={cType}
                onChange={(e) => setCType(e.target.value as 'pihole' | 'adguard' | 'logfile')}
                className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-slate-200"
              >
                <option value="adguard">AdGuard Home API</option>
                <option value="pihole">Pi-hole API (v5 / v6)</option>
                <option value="logfile">Local DNS Log File (dnsmasq/BIND/Unbound)</option>
              </select>
              {cType === 'logfile' ? (
                <input
                  required
                  value={cPath}
                  onChange={(e) => setCPath(e.target.value)}
                  placeholder="C:\logs\dnsmasq.log"
                  className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
                />
              ) : (
                <input
                  required
                  value={cUrl}
                  onChange={(e) => setCUrl(e.target.value)}
                  placeholder="http://192.168.1.2:3000"
                  className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
                />
              )}
            </div>
            {cType !== 'logfile' && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {cType === 'adguard' && (
                  <input
                    value={cUser}
                    onChange={(e) => setCUser(e.target.value)}
                    placeholder="Read-only username"
                    className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
                  />
                )}
                <input
                  type="password"
                  value={cSecret}
                  onChange={(e) => setCSecret(e.target.value)}
                  placeholder={cType === 'pihole' ? 'API Token (encrypted in vault)' : 'Password (encrypted in vault)'}
                  className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-cyan-500"
              >
                Save Connector
              </button>
            </div>
          </form>
        </Card>
      )}

      {/* Configured connectors strip */}
      {(config?.dnsConnectors.length ?? 0) > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {config!.dnsConnectors.map((c) => (
            <Card key={c.id} className="flex items-center justify-between p-4">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">{c.name}</div>
                <div className="truncate text-[11px] text-slate-400">
                  {c.type.toUpperCase()} · {c.url || c.logPath}
                </div>
              </div>
              <button
                onClick={() => handleDeleteConnector(c.id)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                title="Remove connector"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </Card>
          ))}
        </div>
      )}

      {/* Search & Filter */}
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search domains…"
            className="w-full rounded-lg border border-slate-700/80 bg-slate-900/70 py-2 pl-9 pr-3 text-xs text-white outline-none focus:border-cyan-500/50"
          />
        </div>
        <select
          value={hours}
          onChange={(e) => setHours(Number(e.target.value))}
          className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs text-slate-200"
        >
          <option value={1}>Last 1 hour</option>
          <option value={24}>Last 24 hours</option>
          <option value={168}>Last 7 days</option>
          <option value={720}>Last 30 days</option>
        </select>
      </Card>

      {loading ? (
        <LoadingState label="Loading DNS activity…" />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <h2 className="mb-4 text-sm font-semibold text-white">Query Activity Timeline</h2>
            {!data?.timeline.length ? (
              <EmptyState
                icon={Globe}
                title="No DNS Queries Available"
                description={data?.capability.limitationMessage ?? 'Add an authorized DNS source above or enable DNS Syslog in Settings.'}
              />
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.timeline.map((t) => ({
                      time: new Date(t.hour).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                      count: t.count,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="time" stroke="#64748b" fontSize={10} />
                    <YAxis stroke="#64748b" fontSize={11} />
                    <Tooltip contentStyle={{ backgroundColor: '#0b152a', borderColor: 'rgba(34,211,238,0.3)', borderRadius: 8, fontSize: 12 }} />
                    <Bar dataKey="count" name="DNS Queries" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card>
            <h2 className="mb-4 text-sm font-semibold text-white">Top Queried Domains</h2>
            {!data?.topDomains.length ? (
              <p className="text-xs text-slate-500">No domains logged yet.</p>
            ) : (
              <div className="space-y-2">
                {data.topDomains.slice(0, 12).map((d) => (
                  <div key={d.domain} className="flex items-center justify-between text-xs">
                    <span className="mono truncate pr-2 text-cyan-300">{d.domain}</span>
                    <span className="tabular-nums shrink-0 text-slate-400">{d.count}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="lg:col-span-3">
            <h2 className="mb-3 text-sm font-semibold text-white">Recent DNS Queries ({data?.totalCount ?? 0})</h2>
            {!data?.entries.length ? (
              <p className="text-xs text-slate-500">No matching DNS query records.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="py-2">Domain</th>
                      <th className="py-2">Device / IP</th>
                      <th className="py-2">Record</th>
                      <th className="py-2">Status</th>
                      <th className="py-2">Source</th>
                      <th className="py-2 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {data.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="mono py-2 text-cyan-300">{e.domain}</td>
                        <td className="py-2 text-slate-300">
                          {e.deviceName ? `${e.deviceName} ` : ''}
                          <span className="mono text-[10px] text-slate-500">({e.deviceIp})</span>
                        </td>
                        <td className="py-2 text-slate-400">{e.recordType}</td>
                        <td className="py-2 text-slate-400">{e.responseStatus}</td>
                        <td className="py-2"><DataSourcePill source={e.source} /></td>
                        <td className="py-2 text-right text-slate-500">{new Date(e.queriedAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
