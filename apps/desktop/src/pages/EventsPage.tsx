import React from 'react';
import { Activity, Bell, CheckCheck } from 'lucide-react';
import type { AlertDTO, NetworkEventDTO } from '@netscope/shared';
import { Card, EmptyState, formatRelativeTime } from '../components/ui';

export function EventsPage({
  events,
  alerts,
  onAckAlert,
  onAckAll,
}: {
  events: NetworkEventDTO[];
  alerts: AlertDTO[];
  onAckAlert: (id: string) => void;
  onAckAll: () => void;
}) {
  const unreadCount = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">Network Events & Alerts</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Passive monitoring alerts only · NetScope never blocks devices or alters router firewall rules
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            onClick={onAckAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Acknowledge All ({unreadCount})
          </button>
        )}
      </div>

      {/* Notification Center */}
      <Card>
        <div className="mb-4 flex items-center gap-2">
          <Bell className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-white">Notification Center</h2>
        </div>
        {alerts.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="All Clear"
            description="No active alerts. Configure alert thresholds inside Settings."
          />
        ) : (
          <div className="space-y-2.5">
            {alerts.map((a) => (
              <div
                key={a.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 ${
                  a.acknowledged
                    ? 'border-slate-800 bg-slate-900/40 opacity-65'
                    : a.severity === 'critical'
                      ? 'border-rose-500/35 bg-rose-500/10'
                      : 'border-amber-500/30 bg-amber-500/10'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">{a.title}</div>
                  <p className="mt-0.5 text-xs text-slate-300">{a.message}</p>
                  <div className="mt-1 text-[10px] text-slate-400">{new Date(a.createdAt).toLocaleString()}</div>
                </div>
                {!a.acknowledged && (
                  <button
                    onClick={() => onAckAlert(a.id)}
                    className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1 text-xs text-slate-200 hover:border-cyan-400/50 hover:text-white"
                  >
                    Acknowledge
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Event History */}
      <Card>
        <div className="mb-4 flex items-center gap-2">
          <Activity className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-white">Event Timeline ({events.length})</h2>
        </div>
        {events.length === 0 ? (
          <EmptyState
            icon={Activity}
            title="No Events Yet"
            description="Discovery arrivals, network switches, router failures, and lifecycle events are logged here."
          />
        ) : (
          <div className="divide-y divide-slate-800/70">
            {events.map((evt) => (
              <div key={evt.id} className="flex items-start justify-between gap-4 py-3">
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
                    <span className="text-xs font-semibold text-white">{evt.title}</span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                      {evt.type.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">{evt.message}</p>
                </div>
                <span className="shrink-0 text-[11px] text-slate-500">{formatRelativeTime(evt.occurredAt)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
