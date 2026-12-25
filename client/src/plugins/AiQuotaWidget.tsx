import React, { useState } from 'react';
import { BellRing, Clock, Laptop, Plus, Trash2 } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { BarMeter, ContributionHeatmap, RingGauge, type HeatmapDay } from '../sdk/charts';
import { ActionButton, StatusPill, WidgetShell } from '../sdk/ui';

interface QuotaWindow {
  label: string;
  remaining: number;
  total: number;
  unit: string;
  nextResetAt: number;
  resetText: string;
  imminent: boolean;
}

interface AiPlatformAccount {
  id: string;
  name: string;
  provider: string;
  planLabel: string;
  detectedLocally?: boolean;
  remaining: number;
  total: number;
  unit: string;
  daysToReset: number;
  hoursToReset: number;
  resetImminent: boolean;
  lowQuota: boolean;
  windows?: QuotaWindow[];
  source: 'live' | 'demo';
  statusNote?: string;
}

interface AiQuotaData {
  platforms: AiPlatformAccount[];
  detectedLocalTools: string[];
  imminentResetCount: number;
  lowQuotaCount: number;
  avgRemainingPercent: number;
  dailyTokens: HeatmapDay[];
  todayTokens: number;
  weekTokens: number;
  monthTokens: number;
  yearTokens: number;
  tokenSource: 'live' | 'demo';
}

function fmtTok(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function windowColor(rem: number, label: string): string {
  if (rem <= 20) return '#FF3B30';
  if (rem <= 45) return '#FF9500';
  const is5h = label.includes('5小时') || label.includes('小时');
  if (label.includes('Claude')) return is5h ? '#30B0C7' : '#5E5CE6';
  return is5h ? '#0A84FF' : '#AF52DE';
}

export const AiQuotaWidget: PluginWidgetComponent<AiQuotaData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const data = envelope?.data;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [remaining, setRemaining] = useState('80');
  const [total, setTotal] = useState('100');
  const [unit, setUnit] = useState('%');
  const [daysUntilReset, setDaysUntilReset] = useState('7');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onAction('addPlatform', {
      name: name.trim(),
      remaining: Number(remaining),
      total: Number(total),
      unit,
      daysUntilReset: Number(daysUntilReset),
    });
    setName('');
    setAdding(false);
  };

  const platforms = data?.platforms ?? [];
  const dailyTokens = data?.dailyTokens ?? [];

  const renderPlatformCard = (acc: AiPlatformAccount) => {
    const hasDualWindows = Boolean(acc.windows && acc.windows.length > 0);
    const pct = acc.total > 0 ? Math.round((acc.remaining / acc.total) * 100) : 0;
    const singleBarColor = acc.lowQuota ? '#FF3B30' : acc.resetImminent ? '#FF9500' : '#AF52DE';

    return (
      <div key={acc.id} className="group rounded-2xl p-2 glass-subtle space-y-1.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="text-xs font-semibold truncate">{acc.name}</span>
            {acc.detectedLocally && (
              <span title="本机直读" className="text-[#34C759] shrink-0">
                <Laptop className="w-3 h-3" />
              </span>
            )}
            {!hasDualWindows && acc.lowQuota && <StatusPill label="低余量" tone="danger" />}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!hasDualWindows && (
              <span className="text-[11.5px] font-semibold tabular-nums">
                {acc.unit === '$' || acc.unit === '¥'
                  ? `${acc.unit}${acc.remaining}`
                  : `${acc.remaining}${acc.unit}`}
                {acc.unit === '%' ? '' : (
                  <span className="font-normal opacity-45">
                    /{acc.unit === '$' || acc.unit === '¥' ? `${acc.unit}${acc.total}` : `${acc.total}${acc.unit}`}
                  </span>
                )}
              </span>
            )}
            <button
              type="button"
              title="移除此平台"
              onClick={() => void onAction('deletePlatform', { id: acc.id })}
              className="opacity-45 group-hover:opacity-100 p-0.5 rounded hover:text-[#FF3B30] transition-opacity cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Multi-Window Display for Antigravity (Gemini + Claude/GPT 5h & Weekly) & ChatGPT */}
        {hasDualWindows ? (
          <div className="space-y-1.5">
            {acc.windows!.map((w) => {
              const color = windowColor(w.remaining, w.label);
              return (
                <div key={w.label} className="space-y-0.5">
                  <div className="flex items-center justify-between text-[10px] tabular-nums">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {w.label}
                      <span className="ml-1.5 font-semibold" style={{ color }}>
                        剩 {w.remaining}%
                      </span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 ${w.imminent ? 'text-[#FF9500] font-medium' : ''}`}
                      style={w.imminent ? undefined : { color: 'var(--text-tertiary)' }}
                    >
                      <Clock className="w-2.5 h-2.5" />
                      {w.resetText}
                    </span>
                  </div>
                  <BarMeter percent={w.remaining} color={color} height={3.5} />
                </div>
              );
            })}
          </div>
        ) : (
          <>
            <BarMeter percent={pct} color={singleBarColor} height={4} />
            <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--text-tertiary)' }}>
              <span className="truncate">{acc.statusNote || acc.planLabel}</span>
              <span className="inline-flex items-center gap-0.5 shrink-0 tabular-nums">
                <Clock className="w-2.5 h-2.5" />
                {acc.daysToReset > 0 ? `${acc.daysToReset}天` : `${acc.hoursToReset}h`}
              </span>
            </div>
          </>
        )}
      </div>
    );
  };

  const renderTopHeatmapWall = () => (
    <div className="rounded-2xl p-2 glass-subtle space-y-1.5 shrink-0">
      <ContributionHeatmap
        days={dailyTokens}
        palette="purple"
        weeks={53}
        title={`Token 墙 · 今日 ${fmtTok(data?.todayTokens ?? 0)} · 近1年 ${fmtTok(data?.yearTokens ?? 0)}`}
        formatValue={(v) => `${fmtTok(v)} tokens`}
      />
    </div>
  );

  const addForm = adding ? (
    <form onSubmit={handleAdd} className="rounded-2xl p-2 glass-subtle space-y-1.5">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="平台名称"
        className="w-full rounded-xl px-2.5 py-1 text-xs glass-subtle outline-none"
        autoFocus
      />
      <div className="grid grid-cols-4 gap-1">
        <input
          type="number"
          value={remaining}
          onChange={(e) => setRemaining(e.target.value)}
          placeholder="剩余"
          className="rounded-xl px-2 py-1 text-[10.5px] glass-subtle outline-none tabular-nums"
        />
        <input
          type="number"
          value={total}
          onChange={(e) => setTotal(e.target.value)}
          placeholder="总额"
          className="rounded-xl px-2 py-1 text-[10.5px] glass-subtle outline-none tabular-nums"
        />
        <input
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          placeholder="单位"
          className="rounded-xl px-2 py-1 text-[10.5px] glass-subtle outline-none"
        />
        <input
          type="number"
          value={daysUntilReset}
          onChange={(e) => setDaysUntilReset(e.target.value)}
          placeholder="重置天"
          className="rounded-xl px-2 py-1 text-[10.5px] glass-subtle outline-none tabular-nums"
        />
      </div>
      <div className="flex justify-end gap-1">
        <ActionButton variant="ghost" onClick={() => setAdding(false)}>
          取消
        </ActionButton>
        <ActionButton variant="primary" onClick={() => void handleAdd({ preventDefault() {} } as React.FormEvent)}>
          添加
        </ActionButton>
      </div>
    </form>
  ) : null;

  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'demo'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
      headerActions={
        <div className="flex items-center gap-1">
          <ActionButton variant="ghost" onClick={() => void onAction('syncLocal')} title="同步本机已登录的 AI 平台 (Antigravity / ChatGPT)">
            <Laptop className="w-3 h-3" />
            同步
          </ActionButton>
          <ActionButton variant="primary" onClick={() => setAdding((v) => !v)}>
            <Plus className="w-3 h-3" />
            平台
          </ActionButton>
        </div>
      }
      footerActions={
        <>
          <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
            本周 {fmtTok(data?.weekTokens ?? 0)} · 近1年 {fmtTok(data?.yearTokens ?? 0)}
          </span>
          <ActionButton variant="secondary" onClick={() => void onAction('notifyResetCheck')}>
            <BellRing className="w-3 h-3" />
            提醒
          </ActionButton>
        </>
      }
    >
      {({ form }) => {
        if (form === 'micro') {
          return (
            <div className="h-full flex items-center gap-2.5">
              <RingGauge
                percent={data?.avgRemainingPercent ?? 0}
                size={54}
                strokeWidth={5}
                color="#AF52DE"
                label="周余量"
              />
              <div className="min-w-0 flex-1 space-y-0.5 text-[10.5px]">
                <div className="font-semibold tabular-nums">今日 {fmtTok(data?.todayTokens ?? 0)}</div>
                <div className="truncate" style={{ color: 'var(--text-secondary)' }}>
                  本周 {fmtTok(data?.weekTokens ?? 0)}
                </div>
              </div>
            </div>
          );
        }

        // WIDE: Top-to-Bottom or Left Token Wall + Right Quota Cards
        if (form === 'wide') {
          return (
            <div className="h-full flex flex-col gap-2 min-h-0">
              {renderTopHeatmapWall()}
              {addForm}
              <div className="flex-1 min-h-0 overflow-y-auto glass-scroll grid grid-cols-2 gap-2 content-start">
                {platforms.map(renderPlatformCard)}
              </div>
            </div>
          );
        }

        // STANDARD (9x9 & compact/expanded): Top 1-Year Token Heatmap Wall + Bottom Quota List (exact parity with GitHub!)
        return (
          <div className="space-y-2">
            {renderTopHeatmapWall()}
            {addForm}
            <div className="space-y-1.5">{platforms.map(renderPlatformCard)}</div>
          </div>
        );
      }}
    </WidgetShell>
  );
};
