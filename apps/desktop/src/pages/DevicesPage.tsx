import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Laptop2, Search, ShieldAlert } from 'lucide-react';
import { formatBytes } from '@netscope/shared';
import type { DeviceDTO } from '@netscope/shared';
import { Card, DataSourcePill, EmptyState, formatRelativeTime, StatusBadge } from '../components/ui';

type SortKey = 'name' | 'ipAddress' | 'status' | 'downloadBytes' | 'uploadBytes' | 'lastSeenAt';

export function DevicesPage({
  devices,
  onSelectDevice,
  onScanNow,
}: {
  devices: DeviceDTO[];
  onSelectDevice: (id: string) => void;
  onScanNow: () => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('online');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [hideInfra, setHideInfra] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('lastSeenAt');
  const [sortAsc, setSortAsc] = useState(false);

  const clientCount = useMemo(
    () => devices.filter((d) => d.deviceType !== 'router' && d.deviceType !== 'ap').length,
    [devices],
  );
  const infraCount = devices.length - clientCount;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices
      .filter((d) => {
        if (hideInfra && (d.deviceType === 'router' || d.deviceType === 'ap')) return false;
        if (statusFilter !== 'all' && statusFilter !== 'unknown_only' && d.status !== statusFilter) return false;
        if (statusFilter === 'unknown_only' && d.isKnown) return false;
        if (typeFilter !== 'all' && d.deviceType !== typeFilter) return false;
        if (!q) return true;
        return [d.customLabel, d.hostname, d.ipAddress, d.macAddress, d.vendor, d.deviceType]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(q));
      })
      .sort((a, b) => {
        const dir = sortAsc ? 1 : -1;
        if (sortKey === 'name') {
          const na = (a.customLabel || a.hostname || a.ipAddress || '').toLowerCase();
          const nb = (b.customLabel || b.hostname || b.ipAddress || '').toLowerCase();
          return na.localeCompare(nb) * dir;
        }
        if (sortKey === 'downloadBytes' || sortKey === 'uploadBytes') {
          return ((a[sortKey] ?? -1) - (b[sortKey] ?? -1)) * dir;
        }
        if (sortKey === 'lastSeenAt') {
          return (new Date(a.lastSeenAt).getTime() - new Date(b.lastSeenAt).getTime()) * dir;
        }
        return String(a[sortKey] ?? '').localeCompare(String(b[sortKey] ?? '')) * dir;
      });
  }, [devices, search, statusFilter, typeFilter, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(key === 'name');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">Connected Devices</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            {devices.length} total · {devices.filter((d) => d.status === 'online').length} online ·{' '}
            {devices.filter((d) => !d.isKnown).length} unknown
          </p>
        </div>
        <button
          onClick={onScanNow}
          className="rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3.5 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
        >
          Run Discovery Scan
        </button>
      </div>

      {/* Filters */}
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <div className="flex rounded-lg border border-slate-700/80 bg-slate-900/70 p-0.5 text-xs">
          <button
            onClick={() => setHideInfra(true)}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              hideInfra ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-white'
            }`}
          >
            Clients ({clientCount})
          </button>
          <button
            onClick={() => setHideInfra(false)}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              !hideInfra ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-white'
            }`}
          >
            All incl. Router ({clientCount + infraCount})
          </button>
        </div>

        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, IP, MAC, vendor…"
            className="w-full rounded-lg border border-slate-700/80 bg-slate-900/70 py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-500/50"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs text-slate-200 outline-none focus:border-cyan-500/50"
        >
          <option value="all">All Statuses</option>
          <option value="online">Online</option>
          <option value="idle">Idle</option>
          <option value="offline">Offline</option>
          <option value="unknown_only">Unknown Devices Only</option>
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs text-slate-200 outline-none focus:border-cyan-500/50"
        >
          <option value="all">All Device Types</option>
          <option value="router">Router</option>
          <option value="computer">Computer</option>
          <option value="phone">Phone</option>
          <option value="tablet">Tablet</option>
          <option value="tv">TV / Media</option>
          <option value="iot">IoT</option>
          <option value="nas">NAS</option>
          <option value="printer">Printer</option>
          <option value="server">Server</option>
          <option value="unknown">Unknown</option>
        </select>
      </Card>

      {/* Table */}
      <Card className="overflow-hidden p-0">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Laptop2}
              title="No Devices Match"
              description="Run a discovery scan to populate connected devices on the current network, or adjust your filters."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/60 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">
                    <button onClick={() => toggleSort('name')} className="inline-flex items-center gap-1 hover:text-white">
                      Device Name <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button onClick={() => toggleSort('ipAddress')} className="inline-flex items-center gap-1 hover:text-white">
                      IP Address <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">MAC Address</th>
                  <th className="px-4 py-3">Manufacturer</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">
                    <button onClick={() => toggleSort('status')} className="inline-flex items-center gap-1 hover:text-white">
                      Status <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right">
                    <button onClick={() => toggleSort('uploadBytes')} className="inline-flex items-center gap-1 hover:text-white">
                      Upload <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right">
                    <button onClick={() => toggleSort('downloadBytes')} className="inline-flex items-center gap-1 hover:text-white">
                      Download <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right">
                    <button onClick={() => toggleSort('lastSeenAt')} className="inline-flex items-center gap-1 hover:text-white">
                      Last Seen <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.map((dev) => (
                  <tr
                    key={dev.id}
                    onClick={() => onSelectDevice(dev.id)}
                    className="cursor-pointer transition hover:bg-cyan-500/5"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">
                          {dev.customLabel || dev.hostname || 'Unknown Host'}
                        </span>
                        {!dev.isKnown && (
                          <span title="Unknown / unlabeled device" className="text-amber-400">
                            <ShieldAlert className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                        <DataSourcePill source={dev.discoverySource} />
                        {dev.isRandomizedMac && (
                          <span className="rounded border border-amber-500/25 bg-amber-500/10 px-1 py-0.5 text-[9px] text-amber-300">
                            Randomized MAC
                          </span>
                        )}
                        {!dev.customLabel && !dev.hostname && (
                          <span className="italic text-slate-500">Click to set label</span>
                        )}
                      </div>
                    </td>
                    <td className="mono px-4 py-3 text-slate-200">{dev.ipAddress ?? '—'}</td>
                    <td className="mono px-4 py-3 text-slate-400">{dev.macAddress ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-300">{dev.vendor ?? 'Unknown'}</td>
                    <td className="px-4 py-3 capitalize text-slate-300">{dev.deviceType}</td>
                    <td className="px-4 py-3"><StatusBadge status={dev.status} /></td>
                    <td className="tabular-nums px-4 py-3 text-right text-slate-300">
                      {dev.uploadBytes !== null ? formatBytes(dev.uploadBytes) : <span className="text-slate-600">N/A</span>}
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right text-slate-200">
                      {dev.downloadBytes !== null ? formatBytes(dev.downloadBytes) : <span className="text-slate-600">N/A</span>}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-400">{formatRelativeTime(dev.lastSeenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
