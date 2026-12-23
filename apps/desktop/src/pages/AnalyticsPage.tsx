import React, { useMemo } from 'react';
import { BarChart3, Wifi } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DeviceDTO, NetworkProfileDTO } from '@netscope/shared';
import { Card, EmptyState, StatusBadge } from '../components/ui';

const COLORS = ['#22d3ee', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#64748b'];

export function AnalyticsPage({
  devices,
  networks,
}: {
  devices: DeviceDTO[];
  networks: NetworkProfileDTO[];
}) {
  const byType = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of devices) {
      counts.set(d.deviceType, (counts.get(d.deviceType) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [devices]);

  const byVendor = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of devices) {
      const v = d.vendor || 'Unknown';
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([vendor, count]) => ({ vendor, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [devices]);

  const randomizedCount = devices.filter((d) => d.isRandomizedMac).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white">Network Analytics</h1>
        <p className="mt-0.5 text-xs text-slate-400">
          Fleet composition, randomized MAC tracking, and isolated historical network profiles
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-sm font-semibold text-white">Devices by Type</h2>
          {byType.length === 0 ? (
            <EmptyState icon={BarChart3} title="No Device Inventory Yet" description="Run a discovery scan to analyze device categories." />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={byType} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={52} outerRadius={88} paddingAngle={3}>
                    {byType.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: '#0b152a', borderColor: 'rgba(34,211,238,0.3)', borderRadius: 8, fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-300">
            {byType.map((t, i) => (
              <span key={t.name} className="inline-flex items-center gap-1.5 capitalize">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                {t.name}: {t.value}
              </span>
            ))}
          </div>
        </Card>

        <Card>
          <h2 className="mb-4 text-sm font-semibold text-white">Top Manufacturers (OUI)</h2>
          {byVendor.length === 0 ? (
            <EmptyState icon={BarChart3} title="No Vendor Data" description="Manufacturer prefixes are resolved locally from IEEE OUIs." />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byVendor} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis type="number" stroke="#64748b" fontSize={11} allowDecimals={false} />
                  <YAxis type="category" dataKey="vendor" stroke="#94a3b8" fontSize={11} width={120} />
                  <Tooltip contentStyle={{ backgroundColor: '#0b152a', borderColor: 'rgba(34,211,238,0.3)', borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="count" fill="#22d3ee" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="mt-3 text-xs text-slate-400">
            Randomized / Private MAC addresses detected:{' '}
            <span className="font-semibold text-amber-300">{randomizedCount}</span> of {devices.length}
          </p>
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex items-center gap-2">
          <Wifi className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-white">Isolated Network Profiles ({networks.length})</h2>
        </div>
        <p className="mb-4 text-xs text-slate-400">
          NetScope fingerprints each network by SSID, gateway MAC, and subnet CIDR so records from different Wi-Fi networks are never mixed.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2">Network Name</th>
                <th className="py-2">Interface</th>
                <th className="py-2">Subnet</th>
                <th className="py-2">Gateway</th>
                <th className="py-2">Status</th>
                <th className="py-2 text-right">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {networks.map((n) => (
                <tr key={n.id}>
                  <td className="py-2.5 font-semibold text-white">{n.name}</td>
                  <td className="py-2.5 text-slate-300">{n.interfaceName}</td>
                  <td className="mono py-2.5 text-slate-300">{n.subnetCidr ?? '—'}</td>
                  <td className="mono py-2.5 text-slate-400">{n.gatewayIp ?? '—'}</td>
                  <td className="py-2.5">
                    <StatusBadge status={n.isActive ? 'online' : 'offline'} />
                  </td>
                  <td className="py-2.5 text-right text-slate-500">{new Date(n.lastSeenAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
