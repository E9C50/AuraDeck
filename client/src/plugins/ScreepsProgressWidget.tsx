import React from 'react';
import { CheckCircle2, Clock, Coins, Cpu, Database, Zap } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { BarMeter } from '../sdk/charts';
import { StatusPill, WidgetShell } from '../sdk/ui';

interface ProgressTracker {
  level: number;
  current: number;
  total: number;
  remaining: number;
  percent: number;
  etaText: string;
  ratePerHour: number;
  sampleMinutes?: number;
  source: 'live' | 'demo';
}

interface RoomUpgradeEntry extends ProgressTracker {
  roomName: string;
  shard: string;
}

interface ShardTelemetryEntry {
  shard: string;
  bucket: number | null;
  cpuUsed: number | null;
  cpuAvg1h: number | null;
  cpuLimit: number | null;
  samples1h: number;
}

interface ScreepsProgressData {
  serverName: string;
  serverType: 'mmo' | 'private';
  shard: string;
  shards?: string[];
  authStatus: string;
  username: string;
  credits?: number | null;
  totalCpuLimit?: number | null;
  shardStats?: ShardTelemetryEntry[];
  totalRooms?: number;
  maxLevelRooms?: number;
  gcl: ProgressTracker;
  gpl: ProgressTracker;
  upgradingRooms?: RoomUpgradeEntry[];
}

function fmtNum(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function fmtCreditsFull(cr?: number | null): string {
  if (cr === null || cr === undefined || !Number.isFinite(cr)) return '--';
  return Math.round(cr).toLocaleString('en-US');
}

function shortShard(sh?: string): string {
  if (!sh) return '';
  return sh.replace(/^shard/i, 's');
}

function bucketTone(bucket: number | null): string {
  if (bucket === null) return 'var(--text-tertiary)';
  if (bucket < 2000) return '#FF3B30';
  if (bucket < 5000) return '#FF9500';
  return '#30D158';
}

function cpuTone(used: number | null, limit: number | null): string {
  if (used === null) return 'var(--text-tertiary)';
  if (!limit || limit <= 0) return 'var(--text-primary)';
  const ratio = used / limit;
  if (ratio >= 0.9) return '#FF3B30';
  if (ratio >= 0.72) return '#FF9500';
  return '#30D158';
}

/**
 * Responsive Apple Activity Circular Ring tailored for GCL / GPL progress tiles
 */
const ProgressRingTile: React.FC<{
  label: string;
  level: number;
  tracker: ProgressTracker;
  color: string;
  compact?: boolean;
}> = ({ label, level, tracker, color, compact = false }) => {
  const vb = 56;
  const stroke = 4.8;
  const clamped = Math.max(0, Math.min(100, tracker.percent));
  const r = (vb - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  const spanLabel =
    tracker.sampleMinutes && tracker.sampleMinutes >= 60
      ? `过去 ${(tracker.sampleMinutes / 60).toFixed(1)}h`
      : tracker.sampleMinutes && tracker.sampleMinutes > 0
        ? `过去 ${tracker.sampleMinutes}m`
        : '采样中';
  const rateLabel = tracker.ratePerHour > 0 ? `+${fmtNum(tracker.ratePerHour)}/h (${spanLabel})` : tracker.etaText;

  return (
    <div
      title={`${label} ${level} · ${tracker.percent}% · 距下一级还剩 ${tracker.remaining.toLocaleString('en-US')} · 速率 ${rateLabel} · 预计 ${tracker.etaText}`}
      className="rounded-2xl glass-subtle h-full flex items-center justify-center gap-2 px-2 py-1.5 min-h-0 min-w-0"
    >
      <div
        className={`relative aspect-square flex items-center justify-center shrink-0 ${
          compact ? 'h-[40px] w-[40px]' : 'h-[48px] w-[48px]'
        }`}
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
            style={{ transition: 'stroke-dashoffset 500ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center leading-none tabular-nums pointer-events-none">
          <span className={`${compact ? 'text-[9.5px]' : 'text-[10.5px]'} font-bold tracking-tight`} style={{ color }}>
            {tracker.percent}%
          </span>
        </div>
      </div>

      <div className="min-w-0 flex flex-col justify-center gap-0.5 tabular-nums leading-tight">
        <div className="flex items-baseline gap-1">
          <span className="font-semibold text-[10.5px]" style={{ color }}>
            {label} {level}
          </span>
        </div>
        <div className="text-[8.5px] whitespace-nowrap" style={{ color: 'var(--text-tertiary)' }}>
          剩 {fmtNum(tracker.remaining)}
        </div>
        <div
          className="inline-flex items-center gap-0.5 text-[9px] font-medium whitespace-nowrap"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Clock className="w-2.5 h-2.5 shrink-0 opacity-75" />
          <span>{tracker.etaText}</span>
        </div>
      </div>
    </div>
  );
};

export const ScreepsProgressWidget: PluginWidgetComponent<ScreepsProgressData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onOpenSettings,
}) => {
  const data = envelope?.data;

  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'demo'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
    >
      {({ form, width }) => {
        if (!data) {
          return (
            <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--text-tertiary)' }}>
              正在扫描全服升级进度…
            </div>
          );
        }

        const { gcl, gpl } = data;
        const upgradingRooms = data.upgradingRooms ?? [];
        const totalRooms = data.totalRooms ?? upgradingRooms.length;
        const shardStats = data.shardStats ?? [];
        const hasCredits = data.credits !== null && data.credits !== undefined;
        const showShardBadge = data.serverType === 'mmo';
        const isCompactRing = width < 400;

        const renderRoomRow = (rm: RoomUpgradeEntry) => (
          <div
            key={`${rm.shard}:${rm.roomName}`}
            className="rounded-xl glass-subtle px-2 py-1 space-y-1"
          >
            <div className="flex items-center justify-between gap-1 text-[10px] tabular-nums leading-none">
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-semibold text-[#0A84FF] truncate">{rm.roomName}</span>
                {showShardBadge && rm.shard && (
                  <span
                    className="rounded px-1 py-0.5 text-[8px] leading-none shrink-0"
                    style={{ background: 'var(--surface-hairline)', color: 'var(--text-tertiary)' }}
                  >
                    {shortShard(rm.shard)}
                  </span>
                )}
                <span className="text-[9px] font-semibold text-[#FF9500] shrink-0">Lv{rm.level}</span>
              </div>
              <span className="font-semibold text-[#FF9500] shrink-0">{rm.percent}%</span>
            </div>

            <BarMeter percent={rm.percent} color="#FF9500" height={3} />

            <div className="flex items-center justify-between gap-1 text-[8.5px] tabular-nums leading-none">
              <span className="truncate" style={{ color: 'var(--text-tertiary)' }}>
                剩 {fmtNum(rm.remaining)}
              </span>
              <span className="inline-flex items-center gap-0.5 font-medium shrink-0" style={{ color: 'var(--text-secondary)' }}>
                <Clock className="w-2.5 h-2.5" />
                {rm.etaText}
              </span>
            </div>
          </div>
        );

        const emptyAllMaxed = (
          <div
            className="h-full rounded-xl px-2 py-2 glass-subtle flex items-center justify-center gap-1 text-[10px] text-center"
            style={{ color: 'var(--text-secondary)' }}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#34C759] shrink-0" />
            <span>全部 {totalRooms} 房满8级</span>
          </div>
        );

        if (form === 'micro') {
          return (
            <div className="h-full flex flex-col gap-1 min-h-0">
              <div className="flex items-center justify-between gap-1 shrink-0">
                <span className="text-[10.5px] font-semibold tabular-nums truncate">
                  GCL {gcl.level} · GPL {gpl.level}
                </span>
                <StatusPill
                  label={upgradingRooms.length > 0 ? `${upgradingRooms.length} 升级` : '全满8'}
                  tone={upgradingRooms.length > 0 ? 'warning' : 'success'}
                />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto glass-scroll space-y-1">
                {upgradingRooms.length > 0 ? upgradingRooms.map(renderRoomRow) : emptyAllMaxed}
              </div>
            </div>
          );
        }

        // Left (~62%): Top GCL/GPL Circular Rings + Middle single-row Shards (s1/s2/s3) + Bottom full-width CR with commas
        // Right (~38%): Compact Upgrading Rooms (< RCL 8) list
        return (
          <div className="h-full grid grid-cols-[minmax(0,13fr)_minmax(0,8fr)] gap-2 min-h-0">
            {/* LEFT: 3-tier balanced hierarchy — Primary GCL/GPL (~60%), Secondary Shards (~40%), Prominent CR bar */}
            <div className="h-full flex flex-col gap-1.5 min-h-0">
              {/* Row 1: Primary GCL & GPL Circular Rings */}
              <div className="flex-[1.25] min-h-0 grid grid-cols-2 gap-1.5">
                <ProgressRingTile label="GCL" level={gcl.level} tracker={gcl} color="#29B6F6" compact={isCompactRing} />
                <ProgressRingTile label="GPL" level={gpl.level} tracker={gpl} color="#F41F33" compact={isCompactRing} />
              </div>

              {/* Row 2: Secondary 3 Shards on ONE row (smaller than GCL/GPL, comfortable 2-line height) */}
              {shardStats.length > 0 && (
                <div
                  className="flex-[0.85] min-h-0 grid gap-1.5"
                  style={{ gridTemplateColumns: `repeat(${shardStats.length}, minmax(0, 1fr))` }}
                >
                  {shardStats.map((st) => {
                    const avg = st.cpuAvg1h ?? st.cpuUsed;
                    const bColor = bucketTone(st.bucket);
                    const cColor = cpuTone(avg, st.cpuLimit);
                    return (
                      <div
                        key={st.shard}
                        title={`${st.shard} · Bucket: ${st.bucket ?? '--'}/10000 · 过去1h均CPU: ${
                          avg !== null ? avg.toFixed(2) : '--'
                        }${st.cpuLimit ? `/${st.cpuLimit}` : ''} (${st.samples1h}次采样)`}
                        className="rounded-xl glass-subtle h-full px-2 py-1 tabular-nums min-w-0 flex flex-col justify-center gap-1"
                      >
                        <div className="flex items-center justify-between gap-1 text-[9.5px] leading-none">
                          <span className="font-semibold text-[#29B6F6] shrink-0">{shortShard(st.shard)}</span>
                          <span className="inline-flex items-center gap-0.5 font-semibold truncate" style={{ color: bColor }}>
                            <Database className="w-2.5 h-2.5 opacity-75 shrink-0" />
                            {st.bucket !== null
                              ? st.bucket >= 1000
                                ? `${(st.bucket / 1000).toFixed(1)}k`
                                : st.bucket
                              : '--'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1 text-[9px] leading-none">
                          <span className="inline-flex items-center gap-0.5 shrink-0" style={{ color: 'var(--text-tertiary)' }}>
                            <Cpu className="w-2.5 h-2.5" />
                            {!isCompactRing && '1h'}
                          </span>
                          <span className="font-semibold truncate" style={{ color: cColor }}>
                            {avg !== null ? avg.toFixed(1) : '--'}
                            {st.cpuLimit ? <span className="font-normal opacity-60">/{st.cpuLimit}</span> : null}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Row 3: Prominent Full-width Credits (CR) Bar with Larger Font */}
              <div
                title={hasCredits ? `市场信用点余额：${fmtCreditsFull(data.credits)} CR` : '未读取到 CR 余额'}
                className="rounded-xl px-3 py-1.5 glass-subtle flex items-center justify-between gap-2 shrink-0 tabular-nums"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D97706] dark:text-[#FFD60A] shrink-0">
                  <Coins className="w-3.5 h-3.5" />
                  CR 余额
                </span>
                <span className="text-sm font-bold tracking-tight truncate text-[#B27600] dark:text-[#FFD60A]">
                  {fmtCreditsFull(data.credits)}
                </span>
              </div>
            </div>

            {/* RIGHT (~38%): Compact Upgrading Rooms (< RCL 8) List */}
            <div className="h-full rounded-2xl p-1.5 glass-subtle flex flex-col gap-1 min-h-0">
              <div className="flex items-center justify-between gap-1 text-[9.5px] px-0.5 shrink-0 leading-none">
                <span className="font-semibold inline-flex items-center gap-1 truncate">
                  <Zap className="w-3 h-3 text-[#FF9500] shrink-0" />
                  未满8级 ({upgradingRooms.length}/{totalRooms})
                </span>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto glass-scroll space-y-1 pr-0.5">
                {upgradingRooms.length > 0 ? upgradingRooms.map(renderRoomRow) : emptyAllMaxed}
              </div>
            </div>
          </div>
        );
      }}
    </WidgetShell>
  );
};
