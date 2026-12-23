import React, { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import type { MonitoringConfigDTO, NetworkInterfaceDTO, SystemStatusDTO } from '@netscope/shared';
import { api } from '../services/api';
import { Card, NoticeBanner } from '../components/ui';

export function SettingsPage({
  config,
  status,
  interfaces,
  onSaved,
  onRefreshInterfaces,
}: {
  config: MonitoringConfigDTO;
  status: SystemStatusDTO | null;
  interfaces: NetworkInterfaceDTO[];
  onSaved: (cfg: MonitoringConfigDTO) => void;
  onRefreshInterfaces: () => void;
}) {
  const [draft, setDraft] = useState<MonitoringConfigDTO>(config);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const handleSave = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const updated = await api.updateConfig(draft);
      if (window.netscope) {
        await window.netscope.setAutoStart(updated.autoStart);
        await window.netscope.setMinimizeToTray(updated.minimizeToTray);
      }
      onSaved(updated);
      setMsg('Settings saved and applied.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCleanup = async () => {
    const res = await api.runCleanup();
    setMsg(
      `Cleanup complete: removed ${res.deletedObservations} observations, ${res.deletedTraffic} traffic rows, ${res.deletedDns} DNS entries.`,
    );
  };

  const openNpcap = () => {
    if (window.netscope) {
      window.netscope.openExternalUrl('https://npcap.com/#download');
    } else {
      window.open('https://npcap.com/#download', '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">Settings & System</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Network interface selection, collectors, alert thresholds, Windows integration & retention
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving…' : 'Save Settings'}
        </button>
      </div>

      {msg && <NoticeBanner tone="info" title="Status" message={msg} />}

      {/* Demo Mode Toggle */}
      <Card className="flex flex-wrap items-center justify-between gap-4 border-amber-500/25">
        <div>
          <h2 className="text-sm font-semibold text-amber-300">Demo Mode (Sample Data Preview)</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Explicitly opt in to clearly labeled sample data for UI preview. Demo records are never written to your real SQLite database.
          </p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-white">
          <input
            type="checkbox"
            checked={draft.demoModeEnabled}
            onChange={(e) => setDraft({ ...draft, demoModeEnabled: e.target.checked })}
            className="h-4 w-4 accent-amber-500"
          />
          {draft.demoModeEnabled ? 'Enabled' : 'Disabled'}
        </label>
      </Card>

      {/* Network Interface & Discovery */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Network Interface & Discovery</h2>
          <button
            onClick={onRefreshInterfaces}
            className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Interfaces
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] text-slate-400">Active Interface (Auto or Manual Override)</label>
            <select
              value={draft.selectedInterfaceName ?? ''}
              onChange={(e) => setDraft({ ...draft, selectedInterfaceName: e.target.value || null })}
              className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-slate-200"
            >
              <option value="">Automatic (prefer active Wi-Fi)</option>
              {interfaces.map((i) => (
                <option key={i.id} value={i.name}>
                  {i.name} — {i.ipv4Address ?? 'No IP'} ({i.connectionType}, {i.status})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">Discovery Interval (sec)</label>
            <input
              type="number"
              min={15}
              max={3600}
              value={draft.discoveryIntervalSec}
              onChange={(e) => setDraft({ ...draft, discoveryIntervalSec: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">Offline Grace (missed scans)</label>
            <input
              type="number"
              min={2}
              max={20}
              value={draft.offlineGraceScans}
              onChange={(e) => setDraft({ ...draft, offlineGraceScans: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 text-xs text-slate-300">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={draft.enableIcmpScan} onChange={(e) => setDraft({ ...draft, enableIcmpScan: e.target.checked })} className="accent-cyan-500" />
            Gentle ICMP Ping Sweep
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={draft.enableMdnsDiscovery} onChange={(e) => setDraft({ ...draft, enableMdnsDiscovery: e.target.checked })} className="accent-cyan-500" />
            mDNS Hostname Discovery
          </label>
        </div>
      </Card>

      {/* Collectors */}
      <Card className="space-y-4">
        <h2 className="text-sm font-semibold text-white">Flow & DNS Syslog Collectors</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
            <label className="flex items-center justify-between text-xs font-medium text-white">
              <span>NetFlow / IPFIX / sFlow</span>
              <input
                type="checkbox"
                checked={draft.flowCollectorEnabled}
                onChange={(e) => setDraft({ ...draft, flowCollectorEnabled: e.target.checked })}
                className="accent-cyan-500"
              />
            </label>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <input
                type="number"
                value={draft.netflowPort}
                onChange={(e) => setDraft({ ...draft, netflowPort: Number(e.target.value) })}
                placeholder="NetFlow UDP"
                className="mono rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              />
              <input
                type="number"
                value={draft.sflowPort}
                onChange={(e) => setDraft({ ...draft, sflowPort: Number(e.target.value) })}
                placeholder="sFlow UDP"
                className="mono rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              />
            </div>
            <div className="mt-2 text-[10px] text-slate-500">
              Status: {status?.collectors.netflowActive ? `Listening UDP ${status.collectors.netflowPort}` : 'Stopped'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
            <label className="flex items-center justify-between text-xs font-medium text-white">
              <span>DNS Syslog Receiver</span>
              <input
                type="checkbox"
                checked={draft.dnsSyslogEnabled}
                onChange={(e) => setDraft({ ...draft, dnsSyslogEnabled: e.target.checked })}
                className="accent-cyan-500"
              />
            </label>
            <input
              type="number"
              value={draft.dnsSyslogPort}
              onChange={(e) => setDraft({ ...draft, dnsSyslogPort: Number(e.target.value) })}
              placeholder="UDP Port (default 5514)"
              className="mono mt-3 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
            />
            <div className="mt-2 text-[10px] text-slate-500">
              Status: {status?.collectors.dnsSyslogActive ? `Listening UDP ${status.collectors.dnsSyslogPort}` : 'Stopped'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
            <div className="text-xs font-medium text-white">Data Retention (Days)</div>
            <input
              type="number"
              min={1}
              max={365}
              value={draft.retentionDays}
              onChange={(e) => setDraft({ ...draft, retentionDays: Number(e.target.value) })}
              className="mono mt-3 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
            />
            <button
              onClick={handleCleanup}
              className="mt-2 inline-flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300"
            >
              <Trash2 className="h-3 w-3" /> Run cleanup now
            </button>
          </div>
        </div>
      </Card>

      {/* Alert Thresholds */}
      <Card className="space-y-4">
        <h2 className="text-sm font-semibold text-white">Alert Thresholds</h2>
        <div className="grid grid-cols-1 gap-3 text-xs text-slate-300 md:grid-cols-3">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.alertThresholds.alertOnNewDevice}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  alertThresholds: { ...draft.alertThresholds, alertOnNewDevice: e.target.checked },
                })
              }
              className="accent-cyan-500"
            />
            Alert on new device discovered
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.alertThresholds.alertOnUnknownDevice}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  alertThresholds: { ...draft.alertThresholds, alertOnUnknownDevice: e.target.checked },
                })
              }
              className="accent-cyan-500"
            />
            Alert on unknown device
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.alertThresholds.alertOnDeviceDisconnect}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  alertThresholds: { ...draft.alertThresholds, alertOnDeviceDisconnect: e.target.checked },
                })
              }
              className="accent-cyan-500"
            />
            Alert on device disconnect
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.alertThresholds.alertOnNetworkChange}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  alertThresholds: { ...draft.alertThresholds, alertOnNetworkChange: e.target.checked },
                })
              }
              className="accent-cyan-500"
            />
            Alert on network switch
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.alertThresholds.alertOnRouterFailure}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  alertThresholds: { ...draft.alertThresholds, alertOnRouterFailure: e.target.checked },
                })
              }
              className="accent-cyan-500"
            />
            Alert on router sync failure
          </label>
          <div className="flex items-center gap-2">
            <span>High BW (Mbps):</span>
            <input
              type="number"
              min={1}
              value={draft.alertThresholds.highBandwidthMbps}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  alertThresholds: { ...draft.alertThresholds, highBandwidthMbps: Number(e.target.value) },
                })
              }
              className="mono w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
            />
          </div>
        </div>
      </Card>

      {/* Windows System Integration & Npcap */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-white">Windows Desktop Integration</h2>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={draft.autoStart}
              onChange={(e) => setDraft({ ...draft, autoStart: e.target.checked })}
              className="accent-cyan-500"
            />
            Launch NetScope automatically when signing into Windows
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={draft.minimizeToTray}
              onChange={(e) => setDraft({ ...draft, minimizeToTray: e.target.checked })}
              className="accent-cyan-500"
            />
            Minimize to system tray when closing window
          </label>
          <div className="flex items-center gap-2 pt-2 text-[11px] text-slate-400">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Running elevated: {status?.isElevated ? 'Yes (Administrator)' : 'No (Standard user — recommended)'}
          </div>
        </Card>

        <Card className="space-y-2">
          <h2 className="text-sm font-semibold text-white">Optional Packet Capture (Npcap) & Python Agent</h2>
          <p className="text-xs text-slate-400">{status?.npcap.message}</p>
          <p className="text-[11px] text-slate-500">
            Python Agent: {status?.pythonAgent.message}
          </p>
          {!status?.npcap.installed && (
            <button
              onClick={openNpcap}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-200 hover:bg-cyan-500/20"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Npcap Official Download & Guidance
            </button>
          )}
        </Card>
      </div>
    </div>
  );
}
