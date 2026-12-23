import React, { useEffect, useState } from 'react';
import { Plus, Radar, RefreshCw, Router, Trash2 } from 'lucide-react';
import type { RouterAdapterType, RouterConnectionDTO, RouterDetectionResult } from '@netscope/shared';
import { api, type AdapterCatalogItem } from '../services/api';
import {
  CapabilityPill,
  Card,
  ConfirmDialog,
  EmptyState,
  formatRelativeTime,
  NoticeBanner,
  StatusBadge,
} from '../components/ui';

export function RoutersPage({ gatewayIp }: { gatewayIp?: string | null }) {
  const [catalog, setCatalog] = useState<AdapterCatalogItem[]>([]);
  const [connections, setConnections] = useState<RouterConnectionDTO[]>([]);
  const [detectResults, setDetectResults] = useState<RouterDetectionResult[] | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RouterConnectionDTO | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('Main Router');
  const [adapterType, setAdapterType] = useState<RouterAdapterType>('snmp');
  const [host, setHost] = useState(gatewayIp || '192.168.1.1');
  const [port, setPort] = useState(161);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [snmpVersion, setSnmpVersion] = useState<'v3' | 'v2c'>('v3');
  const [snmpCommunity, setSnmpCommunity] = useState('');
  const [snmpAuthKey, setSnmpAuthKey] = useState('');
  const [snmpPrivKey, setSnmpPrivKey] = useState('');
  const [useHttps, setUseHttps] = useState(true);
  const [tlsVerify, setTlsVerify] = useState(false);
  const [site, setSite] = useState('default');

  const load = async () => {
    const [cat, list] = await Promise.all([api.getRouterCatalog(), api.getRouters()]);
    setCatalog(cat);
    setConnections(list);
  };

  useEffect(() => {
    load().catch((e) => setError(String(e)));
  }, []);

  useEffect(() => {
    const item = catalog.find((c) => c.type === adapterType);
    if (item) {
      setPort(item.defaultPort);
      setUseHttps(item.defaultHttps);
    }
  }, [adapterType, catalog]);

  const handleAutoDetect = async () => {
    setDetecting(true);
    setError(null);
    try {
      const results = await api.detectRouters(host);
      setDetectResults(results);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDetecting(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createRouter({
        name,
        adapterType,
        host,
        port: Number(port),
        username: username || undefined,
        tlsVerify,
        options: {
          useHttps,
          site: site || undefined,
          snmpVersion: adapterType === 'snmp' ? snmpVersion : undefined,
        },
        secrets: {
          password: password || undefined,
          apiToken: apiToken || undefined,
          snmpCommunity: snmpCommunity || undefined,
          snmpAuthKey: snmpAuthKey || undefined,
          snmpPrivKey: snmpPrivKey || undefined,
        },
      });
      setShowAdd(false);
      setPassword('');
      setApiToken('');
      setSnmpAuthKey('');
      setSnmpPrivKey('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSync = async (id: string) => {
    setSyncingId(id);
    setError(null);
    try {
      await api.syncRouter(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await api.deleteRouter(deleteTarget.id);
    setDeleteTarget(null);
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">Router Integrations</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Plugin-based read-only adapters · Credentials encrypted via Windows DPAPI / AES-256-GCM vault
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleAutoDetect}
            disabled={detecting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40"
          >
            <Radar className={`h-3.5 w-3.5 ${detecting ? 'animate-spin text-cyan-400' : ''}`} />
            {detecting ? 'Probing Gateway…' : 'Auto-Detect'}
          </button>
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Router Adapter
          </button>
        </div>
      </div>

      {error && <NoticeBanner tone="error" title="Router Integration Error" message={error} />}

      {detectResults && (
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-white">Auto-Detection Results for {host}</h2>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
            {detectResults.map((r) => (
              <div
                key={r.adapterType}
                className={`rounded-lg border p-3 text-xs ${
                  r.detected
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
                    : 'border-slate-800 bg-slate-900/50 text-slate-400'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span className="uppercase">{r.adapterType}</span>
                  <span>{r.detected ? `${Math.round(r.confidence * 100)}%` : 'Not detected'}</span>
                </div>
                <p className="mt-1 text-[11px] opacity-85">{r.reason}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {showAdd && (
        <Card>
          <form onSubmit={handleAdd} className="space-y-4">
            <h2 className="text-sm font-semibold text-white">Configure Router Adapter (Read-Only)</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Display Name"
                className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
              />
              <select
                value={adapterType}
                onChange={(e) => setAdapterType(e.target.value as RouterAdapterType)}
                className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-slate-200"
              >
                {catalog.map((c) => (
                  <option key={c.type} value={c.type}>{c.displayName}</option>
                ))}
              </select>
              <input
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="Host / Gateway IP"
                className="mono rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
              />
              <input
                required
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                placeholder="Port"
                className="mono rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
              />
            </div>

            {adapterType === 'snmp' ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <select
                  value={snmpVersion}
                  onChange={(e) => setSnmpVersion(e.target.value as 'v3' | 'v2c')}
                  className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-slate-200"
                >
                  <option value="v3">SNMPv3 (Recommended)</option>
                  <option value="v2c">SNMPv2c (Legacy)</option>
                </select>
                {snmpVersion === 'v3' ? (
                  <>
                    <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="SNMPv3 Username" className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white" />
                    <input type="password" value={snmpAuthKey} onChange={(e) => setSnmpAuthKey(e.target.value)} placeholder="Auth Key (SHA)" className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white" />
                    <input type="password" value={snmpPrivKey} onChange={(e) => setSnmpPrivKey(e.target.value)} placeholder="Priv Key (AES)" className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white" />
                  </>
                ) : (
                  <input type="password" value={snmpCommunity} onChange={(e) => setSnmpCommunity(e.target.value)} placeholder="Read-only Community String" className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white" />
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Read-only Username" className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white" />
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (encrypted)" className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white" />
                <input type="password" value={apiToken} onChange={(e) => setApiToken(e.target.value)} placeholder="API Token / Key (optional)" className="rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white" />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                {adapterType !== 'snmp' && (
                  <>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={useHttps} onChange={(e) => setUseHttps(e.target.checked)} className="accent-cyan-500" />
                      HTTPS
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={tlsVerify} onChange={(e) => setTlsVerify(e.target.checked)} className="accent-cyan-500" />
                      Verify TLS Cert
                    </label>
                  </>
                )}
                {(adapterType === 'unifi' || adapterType === 'omada') && (
                  <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="Site name" className="rounded border border-slate-700 bg-slate-900/70 px-2 py-1 text-xs text-white" />
                )}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowAdd(false)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300">
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-cyan-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500">
                  Save Adapter
                </button>
              </div>
            </div>
          </form>
        </Card>
      )}

      {/* Configured Connections */}
      {connections.length === 0 ? (
        <EmptyState
          icon={Router}
          title="No Router Adapters Configured"
          description="NetScope works out of the box with ARP/neighbor/ICMP/mDNS discovery. Add a router adapter to unlock DHCP leases, interface statistics, or per-device traffic where supported."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {connections.map((conn) => (
            <Card key={conn.id} className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-white">{conn.name}</h3>
                    <StatusBadge status={conn.status} />
                    <StatusBadge status={conn.authStatus} />
                  </div>
                  <div className="mono mt-1 text-xs text-slate-400">
                    {conn.adapterType.toUpperCase()} · {conn.host}:{conn.port} · Synced {formatRelativeTime(conn.lastSyncAt)}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleSync(conn.id)}
                    disabled={syncingId === conn.id}
                    className="rounded-lg border border-slate-700 bg-slate-800/80 p-2 text-slate-300 hover:border-cyan-500/40 hover:text-white"
                    title="Sync Now"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingId === conn.id ? 'animate-spin text-cyan-400' : ''}`} />
                  </button>
                  <button
                    onClick={() => setDeleteTarget(conn)}
                    className="rounded-lg border border-slate-700 bg-slate-800/80 p-2 text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
                    title="Delete Adapter"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {conn.lastError && (
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {conn.lastError}
                </div>
              )}

              <div>
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Capability Matrix
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <CapabilityPill label="Devices" supported={conn.capabilities.deviceInventory} reason={conn.capabilities.unsupportedReasons.deviceInventory} />
                  <CapabilityPill label="DHCP Leases" supported={conn.capabilities.dhcpLeases} reason={conn.capabilities.unsupportedReasons.dhcpLeases} />
                  <CapabilityPill label="Interface Stats" supported={conn.capabilities.interfaceStatistics} reason={conn.capabilities.unsupportedReasons.interfaceStatistics} />
                  <CapabilityPill label="Per-Device Traffic" supported={conn.capabilities.perDeviceTraffic} reason={conn.capabilities.unsupportedReasons.perDeviceTraffic} />
                  <CapabilityPill label="DNS Logs" supported={conn.capabilities.dnsLogs} reason={conn.capabilities.unsupportedReasons.dnsLogs} />
                  <CapabilityPill label="DNS Stats" supported={conn.capabilities.dnsStatistics} reason={conn.capabilities.unsupportedReasons.dnsStatistics} />
                  <CapabilityPill label="Signal (RSSI)" supported={conn.capabilities.signalStrength} reason={conn.capabilities.unsupportedReasons.signalStrength} />
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Adapter Catalog Reference */}
      <div>
        <h2 className="mb-3 text-sm font-semibold text-white">Supported Router Adapters ({catalog.length})</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {catalog.map((item) => (
            <Card key={item.type} className="space-y-1.5 p-4">
              <div className="text-xs font-semibold text-cyan-300">{item.displayName}</div>
              <p className="text-[11px] text-slate-400">{item.description}</p>
              <p className="text-[10px] text-slate-500">Read-only tip: {item.readOnlyHint}</p>
            </Card>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Router Integration"
        message={`Remove "${deleteTarget?.name}" and permanently wipe its stored encrypted credentials?`}
        confirmLabel="Delete"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
