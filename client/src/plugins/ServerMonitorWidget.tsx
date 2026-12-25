import React, { useState } from 'react';
import { Pencil, Plus, Send, Server, Terminal, Trash2 } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { ActionButton, StatusPill, WidgetShell } from '../sdk/ui';

interface ServerNodeStatus {
  id: string;
  name: string;
  host: string;
  port: number;
  username?: string;
  role: string;
  isLocal: boolean;
  online: boolean;
  cores?: number;
  cpuPercent: number;
  memPercent: number;
  memText: string;
  diskPercent: number;
  diskText: string;
  load1: number;
  loadPercent?: number;
  rxBytesPerSec?: number;
  txBytesPerSec?: number;
  rxPercent?: number;
  txPercent?: number;
  uptimeHours: number;
  latencyMs?: number;
  error?: string;
  source: 'live' | 'demo';
}

interface MultiServerMetricsData {
  servers: ServerNodeStatus[];
  onlineCount: number;
  totalCount: number;
}

function toneColor(pct: number): string {
  if (pct >= 85) return '#FF3B30';
  if (pct >= 65) return '#FF9500';
  return '#34C759';
}

function fmtSpeedCompact(bps?: number): string {
  const v = Number(bps ?? 0);
  if (v >= 1024 * 1024 * 100) return `${Math.round(v / 1024 / 1024)}M`;
  if (v >= 1024 * 1024) return `${(v / 1024 / 1024).toFixed(1)}M`;
  if (v >= 1024 * 100) return `${Math.round(v / 1024)}K`;
  if (v >= 1024) return `${(v / 1024).toFixed(0)}K`;
  return `${Math.round(v)}B`;
}

function fmtSpeedFull(bps?: number): string {
  const v = Number(bps ?? 0);
  if (v >= 1024 * 1024) return `${(v / 1024 / 1024).toFixed(2)} MB/s`;
  if (v >= 1024) return `${(v / 1024).toFixed(1)} KB/s`;
  return `${Math.round(v)} B/s`;
}

/**
 * Full-height responsive Apple Activity Ring with both value + label tucked inside
 * so the circular ring fills the entire row height cleanly!
 */
const MetricRing: React.FC<{
  percent: number;
  valueText: string;
  label: string;
  color: string;
  title?: string;
}> = ({ percent, valueText, label, color, title }) => {
  const vb = 56;
  const stroke = 4.4;
  const clamped = Math.max(0, Math.min(100, percent));
  const r = (vb - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  return (
    <div
      className="relative h-full max-h-[60px] aspect-square flex items-center justify-center shrink-0 select-none"
      title={title}
    >
      <svg viewBox={`0 0 ${vb} ${vb}`} className="w-full h-full -rotate-90">
        <circle
          cx={vb / 2}
          cy={vb / 2}
          r={r}
          fill="none"
          stroke="var(--surface-hairline)"
          strokeWidth={stroke}
        />
        <circle
          cx={vb / 2}
          cy={vb / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none pointer-events-none">
        <span className="text-[10.5px] font-semibold tabular-nums tracking-tight" style={{ color: 'var(--text-primary)' }}>
          {valueText}
        </span>
        <span className="text-[8px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
          {label}
        </span>
      </div>
    </div>
  );
};

export const ServerMonitorWidget: PluginWidgetComponent<MultiServerMetricsData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const data = envelope?.data;
  const servers = data?.servers ?? [];

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [authType, setAuthType] = useState<'password' | 'privateKey'>('password');
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState('~/.ssh/id_ed25519');
  const [role, setRole] = useState('');

  const openAdd = () => {
    setEditingId(null);
    setName('');
    setHost('');
    setPort('22');
    setUsername('root');
    setAuthType('password');
    setPassword('');
    setRole('');
    setFormOpen((v) => !v);
  };

  const openEdit = (s: ServerNodeStatus) => {
    setEditingId(s.id);
    setName(s.name);
    setHost(s.host);
    setPort(String(s.port || 22));
    setUsername(s.username || 'root');
    setAuthType('password');
    setPassword('');
    setRole(s.role.replace(/^\d+C · /, ''));
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !host.trim()) return;
    const payload = {
      id: editingId ?? undefined,
      name: name.trim(),
      host: host.trim(),
      port: Number(port) || 22,
      username: username.trim() || 'root',
      authType,
      password,
      privateKeyPath: privateKeyPath.trim(),
      role: role.trim() || 'SSH 节点',
    };
    await onAction(editingId ? 'updateServer' : 'addServer', payload);
    setFormOpen(false);
    setEditingId(null);
  };

  // Single-row server line with 6 full-height circular gauges: 负载 / CPU / 内存 / 磁盘 / 下载 / 上传
  const renderServerLine = (s: ServerNodeStatus, fillHalf = false) => {
    const loadPct = s.loadPercent ?? Math.min(100, Math.round((s.load1 / Math.max(1, s.cores || 4)) * 100));
    const rxPct = s.rxPercent ?? 0;
    const txPct = s.txPercent ?? 0;

    return (
      <div
        key={s.id}
        className={`group rounded-2xl px-2.5 py-1.5 glass-subtle hover:bg-[var(--surface-hover)] transition-colors flex items-center justify-between gap-2 ${
          fillHalf ? 'flex-1 min-h-[60px]' : 'h-[62px] shrink-0'
        }`}
      >
        {/* Left: Status Dot + Name + Host + Inline SSH Edit/Delete */}
        <div className="flex items-center gap-1.5 min-w-[66px] max-w-[116px] shrink">
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${s.online ? 'bg-[#34C759]' : 'bg-[#FF3B30]'}`}
          />
          <div className="min-w-0 flex-1">
            <div className="text-[11.5px] font-semibold truncate leading-tight" title={s.name}>
              {s.name}
            </div>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="text-[9px] truncate tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                {s.isLocal ? '本机' : s.host}
              </span>
              {!s.isLocal && (
                <span className="inline-flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title="编辑 SSH 配置"
                    onClick={() => openEdit(s)}
                    className="opacity-50 group-hover:opacity-100 p-0.5 hover:text-[#007AFF] cursor-pointer"
                  >
                    <Pencil className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    title="移除主机"
                    onClick={() => void onAction('removeServer', { id: s.id })}
                    className="opacity-50 group-hover:opacity-100 p-0.5 hover:text-[#FF3B30] cursor-pointer"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right: 6 Full-Height Circular Gauges (负载 / CPU / 内存 / 磁盘 / 下载 / 上传) */}
        {s.online ? (
          <div className="h-full flex items-center justify-end gap-1.5 shrink-0">
            <MetricRing
              percent={loadPct}
              valueText={s.load1 >= 10 ? s.load1.toFixed(1) : s.load1.toFixed(2)}
              label="负载"
              color={toneColor(loadPct)}
              title={`1分钟负载 ${s.load1} (${s.cores || '?'}核 · ${loadPct}%)`}
            />
            <MetricRing
              percent={s.cpuPercent}
              valueText={`${s.cpuPercent}%`}
              label="CPU"
              color={toneColor(s.cpuPercent)}
              title={`CPU 使用率 ${s.cpuPercent}%`}
            />
            <MetricRing
              percent={s.memPercent}
              valueText={`${s.memPercent}%`}
              label="内存"
              color="#0A84FF"
              title={`内存 ${s.memPercent}% (${s.memText})`}
            />
            <MetricRing
              percent={s.diskPercent}
              valueText={`${s.diskPercent}%`}
              label="磁盘"
              color="#5E5CE6"
              title={`磁盘 ${s.diskPercent}% (${s.diskText})`}
            />
            <MetricRing
              percent={rxPct}
              valueText={fmtSpeedCompact(s.rxBytesPerSec)}
              label="下载"
              color="#30D158"
              title={`实时下载 ${fmtSpeedFull(s.rxBytesPerSec)}`}
            />
            <MetricRing
              percent={txPct}
              valueText={fmtSpeedCompact(s.txBytesPerSec)}
              label="上传"
              color="#32ADE6"
              title={`实时上传 ${fmtSpeedFull(s.txBytesPerSec)}`}
            />
          </div>
        ) : (
          <div className="flex-1 min-w-0 text-right">
            <span className="text-[11px] text-[#FF3B30] font-medium truncate inline-block max-w-full" title={s.error}>
              离线{s.error ? ` · ${s.error}` : ''}
            </span>
          </div>
        )}
      </div>
    );
  };

  const sshForm = (
    <form onSubmit={handleSubmit} className="h-full flex flex-col justify-between gap-1.5 rounded-2xl p-2 glass-subtle">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 text-[10px] font-semibold text-[#5E5CE6]">
          <Terminal className="w-3 h-3" />
          {editingId ? '编辑 SSH 节点' : '添加 SSH 主机'}
        </span>
        <div className="flex items-center gap-1">
          <ActionButton variant="ghost" onClick={() => setFormOpen(false)}>
            取消
          </ActionButton>
          <ActionButton variant="primary" onClick={() => void handleSubmit({ preventDefault() {} } as React.FormEvent)}>
            {editingId ? '保存' : '连接'}
          </ActionButton>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-1">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="名称"
          className="col-span-4 rounded-lg px-2 py-1 text-[10.5px] glass-subtle outline-none"
          autoFocus
        />
        <input
          value={host}
          onChange={(e) => setHost(e.target.value)}
          placeholder="IP / 域名"
          className="col-span-5 rounded-lg px-2 py-1 text-[10.5px] glass-subtle outline-none"
        />
        <input
          type="number"
          value={port}
          onChange={(e) => setPort(e.target.value)}
          placeholder="端口"
          className="col-span-3 rounded-lg px-1.5 py-1 text-[10.5px] glass-subtle outline-none tabular-nums"
        />
      </div>

      <div className="grid grid-cols-12 gap-1">
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="用户"
          className="col-span-3 rounded-lg px-2 py-1 text-[10.5px] glass-subtle outline-none"
        />
        <select
          value={authType}
          onChange={(e) => setAuthType(e.target.value as 'password' | 'privateKey')}
          className="col-span-3 rounded-lg px-1 py-1 text-[10.5px] glass-subtle outline-none"
        >
          <option value="password">密码</option>
          <option value="privateKey">私钥</option>
        </select>
        {authType === 'password' ? (
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={editingId ? '留空不改密码' : 'SSH 密码'}
            className="col-span-6 rounded-lg px-2 py-1 text-[10.5px] glass-subtle outline-none"
          />
        ) : (
          <input
            value={privateKeyPath}
            onChange={(e) => setPrivateKeyPath(e.target.value)}
            placeholder="~/.ssh/id_ed25519"
            className="col-span-6 rounded-lg px-2 py-1 text-[10.5px] glass-subtle outline-none"
          />
        )}
      </div>
    </form>
  );

  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'live'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      alertTone={servers.some((s) => !s.online || s.cpuPercent >= 90) ? 'warning' : 'none'}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
      headerActions={
        <div className="flex items-center gap-1">
          <ActionButton variant="secondary" title="推送服务器快报" onClick={() => void onAction('pushReport')}>
            <Send className="w-3 h-3" />
          </ActionButton>
          <ActionButton variant="primary" onClick={openAdd}>
            <Plus className="w-3 h-3" />
            SSH
          </ActionButton>
        </div>
      }
    >
      {({ form }) => {
        if (formOpen) return sshForm;

        if (form === 'micro') {
          return (
            <div className="h-full flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between">
                <Server className="w-4 h-4 text-[#5E5CE6]" />
                <StatusPill label={`${data?.onlineCount ?? 0}/${data?.totalCount ?? 0}`} tone="live" />
              </div>
              <div className="space-y-1">
                {servers.slice(0, 3).map((s) => (
                  <div key={s.id} className="flex items-center justify-between text-[10px] tabular-nums">
                    <span className="truncate font-medium max-w-[46%]">{s.name}</span>
                    <span style={{ color: s.online ? 'var(--text-secondary)' : '#FF3B30' }}>
                      {s.online ? `C${s.cpuPercent}% M${s.memPercent}%` : '离线'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        const fillTwo = servers.length <= 2;
        return (
          <div className="h-full flex flex-col gap-1.5 overflow-y-auto glass-scroll">
            {servers.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--text-tertiary)' }}>
                点击右上角「+ SSH」添加主机
              </div>
            ) : (
              servers.map((s) => renderServerLine(s, fillTwo))
            )}
          </div>
        );
      }}
    </WidgetShell>
  );
};
