import React from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import { dataSourceLabel } from '@netscope/shared';

export function Card({
  children,
  className = '',
  hover = false,
}: {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
}) {
  return (
    <div className={`noc-card rounded-xl p-5 ${hover ? 'noc-card-hover' : ''} ${className}`}>
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  accent = 'cyan',
  source,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: 'cyan' | 'blue' | 'emerald' | 'amber' | 'rose' | 'slate';
  source?: string;
}) {
  const accentMap = {
    cyan: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20',
    blue: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
    emerald: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    amber: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
    rose: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
    slate: 'text-slate-300 bg-slate-500/10 border-slate-500/20',
  };

  return (
    <Card hover className="flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-slate-400">{label}</span>
        <div className={`rounded-lg border p-2 ${accentMap[accent]}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <div>
        <div className="tabular-nums text-2xl font-semibold tracking-tight text-white">{value}</div>
        <div className="mt-1 flex items-center justify-between gap-2">
          {sublabel && <span className="text-xs text-slate-400">{sublabel}</span>}
          {source && <DataSourcePill source={source} />}
        </div>
      </div>
    </Card>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { cls: string; dot: string; label: string }> = {
    online: { cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25', dot: 'bg-emerald-400', label: 'Online' },
    connected: { cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25', dot: 'bg-emerald-400', label: 'Connected' },
    idle: { cls: 'bg-amber-500/10 text-amber-300 border-amber-500/25', dot: 'bg-amber-400', label: 'Idle' },
    offline: { cls: 'bg-slate-500/10 text-slate-400 border-slate-500/25', dot: 'bg-slate-500', label: 'Offline' },
    disconnected: { cls: 'bg-slate-500/10 text-slate-400 border-slate-500/25', dot: 'bg-slate-500', label: 'Disconnected' },
    error: { cls: 'bg-rose-500/10 text-rose-300 border-rose-500/25', dot: 'bg-rose-400', label: 'Error' },
    authenticated: { cls: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25', dot: 'bg-cyan-400', label: 'Authenticated' },
    failed: { cls: 'bg-rose-500/10 text-rose-300 border-rose-500/25', dot: 'bg-rose-400', label: 'Auth Failed' },
  };
  const cfg = map[status.toLowerCase()] ?? {
    cls: 'bg-slate-500/10 text-slate-300 border-slate-500/25',
    dot: 'bg-slate-400',
    label: status,
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

export function DataSourcePill({ source }: { source: string }) {
  const isDemo = source === 'demo';
  const isUnavailable = source === 'unavailable';
  const cls = isDemo
    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
    : isUnavailable
      ? 'bg-slate-700/40 text-slate-400 border-slate-600/40'
      : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25';

  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${cls}`}>
      {dataSourceLabel(source)}
    </span>
  );
}

export function CapabilityPill({
  label,
  supported,
  reason,
}: {
  label: string;
  supported: boolean;
  reason?: string;
}) {
  return (
    <span
      title={reason || (supported ? 'Supported by this adapter' : 'Not supported by this adapter')}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${
        supported
          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
          : 'border-slate-700 bg-slate-800/60 text-slate-400'
      }`}
    >
      {supported ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
      {label}
    </span>
  );
}

export function NoticeBanner({
  tone = 'info',
  title,
  message,
  action,
}: {
  tone?: 'info' | 'warning' | 'error';
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  const styles = {
    info: { cls: 'border-cyan-500/25 bg-cyan-500/8 text-cyan-100', Icon: Info, ic: 'text-cyan-400' },
    warning: { cls: 'border-amber-500/30 bg-amber-500/10 text-amber-100', Icon: AlertTriangle, ic: 'text-amber-400' },
    error: { cls: 'border-rose-500/30 bg-rose-500/10 text-rose-100', Icon: ShieldAlert, ic: 'text-rose-400' },
  }[tone];

  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4 ${styles.cls}`}>
      <div className="flex items-start gap-3">
        <styles.Icon className={`mt-0.5 h-5 w-5 shrink-0 ${styles.ic}`} />
        <div>
          <div className="text-sm font-semibold">{title}</div>
          <p className="mt-0.5 text-xs opacity-90">{message}</p>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function LoadingState({ label = 'Loading telemetry…' }: { label?: string }) {
  return (
    <div className="flex h-56 flex-col items-center justify-center gap-3 text-slate-400">
      <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-700/80 bg-slate-900/30 px-6 py-12 text-center">
      <div className="mb-3 rounded-xl border border-slate-700/80 bg-slate-800/60 p-3 text-slate-400">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-slate-400">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="noc-card w-full max-w-md rounded-xl p-6">
        <h3 className="text-base font-semibold text-white">{title}</h3>
        <p className="mt-2 text-sm text-slate-300">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-rose-500"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `${day}d ago`;
}
