import React from 'react';
import { CheckCircle2, Clock, Zap } from 'lucide-react';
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
  source: 'live' | 'demo';
}

interface RoomUpgradeEntry extends ProgressTracker {
  roomName: string;
  shard: string;
}

interface ScreepsProgressData {
  serverName: string;
  serverType: 'mmo' | 'private';
  shard: string;
  shards?: string[];
  authStatus: string;
  username: string;
  totalRooms?: number;
  maxLevelRooms?: number;
  gcl: ProgressTracker;
  gpl: ProgressTracker;
  upgradingRooms?: RoomUpgradeEntry[];
}

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function shortShard(sh?: string): string {
  if (!sh) return '';
  return sh.replace(/^shard/i, 's');
}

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
      {({ form }) => {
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
        const showShardBadge = data.serverType === 'mmo';

        const renderRoomRow = (rm: RoomUpgradeEntry, compactLine = false) => (
          <div
            key={`${rm.shard}:${rm.roomName}`}
            className={`rounded-xl glass-subtle ${compactLine ? 'px-2 py-1 space-y-1' : 'px-2.5 py-1.5 space-y-1'}`}
          >
            <div className="flex items-center justify-between gap-1.5 text-[10.5px] tabular-nums leading-none">
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-semibold text-[#0A84FF] truncate">{rm.roomName}</span>
                {showShardBadge && rm.shard && (
                  <span
                    className="rounded px-1 py-0.5 text-[8.5px] leading-none shrink-0"
                    style={{ background: 'var(--surface-hairline)', color: 'var(--text-tertiary)' }}
                  >
                    {shortShard(rm.shard)}
                  </span>
                )}
                <span className="text-[9.5px] font-semibold text-[#FF9500] shrink-0">Lv{rm.level}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-semibold text-[#FF9500]">{rm.percent}%</span>
                <span className="text-[9px]" style={{ color: 'var(--text-tertiary)' }}>
                  剩 {fmtNum(rm.remaining)}
                </span>
                <span className="inline-flex items-center gap-0.5 text-[9px]" style={{ color: 'var(--text-secondary)' }}>
                  <Clock className="w-2.5 h-2.5" />
                  {rm.etaText}
                </span>
              </div>
            </div>
            <BarMeter percent={rm.percent} color="#FF9500" height={3} />
          </div>
        );

        const emptyAllMaxed = (
          <div
            className="h-full rounded-xl px-2.5 py-2 glass-subtle flex items-center justify-center gap-1.5 text-[10.5px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#34C759] shrink-0" />
            <span>全部 {totalRooms} 房已满级 RCL 8</span>
          </div>
        );

        const renderMetricCard = (
          title: string,
          tracker: ProgressTracker,
          accent: string,
          fillHeight = false
        ) => (
          <div
            className={`rounded-2xl px-2.5 py-2 glass-subtle flex flex-col justify-center gap-1.5 ${
              fillHeight ? 'flex-1 min-h-0' : ''
            }`}
          >
            <div className="flex items-baseline justify-between gap-1 leading-none">
              <span className="text-[11.5px] font-semibold tracking-tight">{title}</span>
              <span className="text-[11px] font-semibold tabular-nums" style={{ color: accent }}>
                {tracker.percent}%
              </span>
            </div>
            <BarMeter percent={tracker.percent} color={accent} height={4} />
            <div className="flex items-center justify-between gap-1 text-[9.5px] tabular-nums leading-none">
              <span style={{ color: 'var(--text-tertiary)' }}>剩 {fmtNum(tracker.remaining)}</span>
              <span className="inline-flex items-center gap-0.5 font-medium" style={{ color: 'var(--text-secondary)' }}>
                <Clock className="w-2.5 h-2.5" />
                {tracker.etaText}
              </span>
            </div>
          </div>
        );

        if (form === 'micro') {
          return (
            <div className="h-full flex flex-col gap-1.5 min-h-0">
              <div className="flex items-center justify-between gap-1 shrink-0">
                <span className="text-[11px] font-semibold tabular-nums truncate">
                  GCL {gcl.level} ({gcl.percent}%) · GPL {gpl.level}
                </span>
                <StatusPill
                  label={upgradingRooms.length > 0 ? `${upgradingRooms.length} 升级` : '全满8'}
                  tone={upgradingRooms.length > 0 ? 'warning' : 'success'}
                />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto glass-scroll space-y-1">
                {upgradingRooms.length > 0 ? upgradingRooms.map((rm) => renderRoomRow(rm, true)) : emptyAllMaxed}
              </div>
            </div>
          );
        }

        // WIDE (tuned precisely for 13x6 landscape card: Left 5-col GCL/GPL stacked cards, Right 7-col upgrading rooms)
        if (form === 'wide') {
          return (
            <div className="h-full grid grid-cols-12 gap-2 min-h-0">
              <div className="col-span-5 h-full flex flex-col gap-1.5 min-h-0">
                {renderMetricCard(`GCL ${gcl.level}`, gcl, '#0A84FF', true)}
                {renderMetricCard(`GPL ${gpl.level}`, gpl, '#AF52DE', true)}
              </div>

              <div className="col-span-7 h-full rounded-2xl p-2 glass-subtle flex flex-col gap-1.5 min-h-0">
                <div className="flex items-center justify-between text-[10px] px-0.5 shrink-0 leading-none">
                  <span className="font-semibold inline-flex items-center gap-1">
                    <Zap className="w-3 h-3 text-[#FF9500]" />
                    未满 8 级 ({upgradingRooms.length}/{totalRooms})
                  </span>
                  <span style={{ color: 'var(--text-tertiary)' }}>{data.shard}</span>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto glass-scroll space-y-1.5 pr-0.5">
                  {upgradingRooms.length > 0 ? upgradingRooms.map((rm) => renderRoomRow(rm, true)) : emptyAllMaxed}
                </div>
              </div>
            </div>
          );
        }

        // COMPACT & EXPANDED
        return (
          <div className="h-full flex flex-col gap-2 min-h-0">
            <div className="grid grid-cols-2 gap-1.5 shrink-0">
              {renderMetricCard(`GCL ${gcl.level}`, gcl, '#0A84FF')}
              {renderMetricCard(`GPL ${gpl.level}`, gpl, '#AF52DE')}
            </div>

            <div className="flex items-center justify-between text-[10px] px-0.5 shrink-0">
              <span className="font-semibold inline-flex items-center gap-1">
                <Zap className="w-3 h-3 text-[#FF9500]" />
                未满 8 级房间 ({upgradingRooms.length}/{totalRooms})
              </span>
              <span style={{ color: 'var(--text-tertiary)' }}>{data.shard}</span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto glass-scroll space-y-1.5">
              {upgradingRooms.length > 0
                ? upgradingRooms.map((rm) => renderRoomRow(rm, form === 'compact'))
                : emptyAllMaxed}
            </div>
          </div>
        );
      }}
    </WidgetShell>
  );
};
