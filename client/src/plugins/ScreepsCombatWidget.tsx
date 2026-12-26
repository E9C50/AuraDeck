import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Radiation, ShieldCheck, Swords, Trash2 } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { StatusPill, WidgetShell } from '../sdk/ui';

type ThreatLevel = 'safe' | 'attack' | 'nuke';

interface ScreepsCombatAlert {
  id: string;
  player: string;
  shard: string;
  room: string;
  type: 'attack' | 'nuke';
  detail: string;
  detectedAt: number;
  landingTicks?: number;
}

interface WatchedCombatPlayer {
  username: string;
  gclLevel?: number;
  rooms: string[];
  shard: string;
  shards?: string[];
  status: ThreatLevel;
  statusNote: string;
}

interface ScreepsCombatData {
  serverName: string;
  serverType: 'mmo' | 'private';
  shard: string;
  authStatus: string;
  players: WatchedCombatPlayer[];
  alerts: ScreepsCombatAlert[];
  overallThreat: ThreatLevel;
}

export const ScreepsCombatWidget: PluginWidgetComponent<ScreepsCombatData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const data = envelope?.data;
  const [manualExpandLog, setManualExpandLog] = useState(false);

  const threat = data?.overallThreat ?? 'safe';
  const players = data?.players ?? [];
  const alerts = data?.alerts ?? [];

  const renderPlayerRow = (p: WatchedCombatPlayer, singleLine = false) => (
    <div
      key={p.username}
      className={`group rounded-xl glass-subtle transition-colors ${singleLine ? 'px-2.5 py-1.5' : 'px-3 py-2'} ${
        p.status === 'nuke'
          ? 'border-[#FF2D55]/45 bg-[#FF2D55]/10'
          : p.status === 'attack'
            ? 'border-[#FF9500]/45 bg-[#FF9500]/10'
            : ''
      }`}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {p.status === 'nuke' ? (
            <Radiation className="w-3.5 h-3.5 text-[#FF2D55] shrink-0 animate-pulse" />
          ) : p.status === 'attack' ? (
            <Swords className="w-3.5 h-3.5 text-[#FF9500] shrink-0" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 text-[#34C759] shrink-0" />
          )}
          <span className="text-[11.5px] font-semibold truncate">{p.username}</span>
          {p.gclLevel && (
            <span className="text-[9.5px] tabular-nums opacity-65 shrink-0">GCL {p.gclLevel}</span>
          )}
          {singleLine && (
            <span className="text-[9.5px] tabular-nums truncate" style={{ color: 'var(--text-tertiary)' }}>
              · {p.rooms.length}房
              {p.shards && p.shards.length > 1 ? `/${p.shards.length}S` : ''}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <StatusPill
            label={p.status === 'nuke' ? '核弹' : p.status === 'attack' ? '遇袭' : '安全'}
            tone={p.status === 'nuke' ? 'danger' : p.status === 'attack' ? 'warning' : 'success'}
          />
          <button
            type="button"
            title="取消关注"
            onClick={() => void onAction('removePlayer', { username: p.username })}
            className="opacity-0 group-hover:opacity-100 p-0.5 hover:text-[#FF3B30] cursor-pointer transition-opacity"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {!singleLine && (
        <div className="mt-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--text-tertiary)' }}>
          <span className="truncate">{p.statusNote}</span>
          <span className="tabular-nums shrink-0 ml-2">
            {p.rooms.length > 0 ? `${p.rooms.slice(0, 2).join(', ')}${p.rooms.length > 2 ? ` +${p.rooms.length - 2}` : ''}` : '0 房'}
          </span>
        </div>
      )}
    </div>
  );

  const threatBanner =
    threat !== 'safe' ? (
      <div
        className={`rounded-xl px-2.5 py-1.5 text-[10.5px] font-medium flex items-center gap-1.5 shrink-0 ${
          threat === 'nuke'
            ? 'bg-[#FF2D55]/18 text-[#D70015] dark:text-[#FF453A] border border-[#FF2D55]/35'
            : 'bg-[#FF9500]/18 text-[#B25000] dark:text-[#FF9F0A] border border-[#FF9500]/35'
        }`}
      >
        {threat === 'nuke' ? (
          <Radiation className="w-3.5 h-3.5 shrink-0 animate-pulse" />
        ) : (
          <Swords className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="leading-snug line-clamp-2">{alerts[0]?.detail ?? '检测到高危威胁！'}</span>
      </div>
    ) : null;

  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'demo'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      alertTone={threat === 'nuke' ? 'danger' : threat === 'attack' ? 'warning' : 'none'}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
    >
      {({ form, width }) => {
        if (form === 'micro') {
          return (
            <div className="h-full flex flex-col justify-between">
              <div className="flex items-center justify-between">
                {threat === 'nuke' ? (
                  <Radiation className="w-6 h-6 text-[#FF2D55] animate-pulse" />
                ) : threat === 'attack' ? (
                  <Swords className="w-6 h-6 text-[#FF9500]" />
                ) : (
                  <ShieldCheck className="w-6 h-6 text-[#34C759]" />
                )}
                <StatusPill
                  label={threat === 'nuke' ? '核弹预警' : threat === 'attack' ? '遇袭' : '全员安全'}
                  tone={threat === 'nuke' ? 'danger' : threat === 'attack' ? 'warning' : 'success'}
                />
              </div>
              <div className="text-[10.5px] truncate" style={{ color: 'var(--text-secondary)' }}>
                {data?.serverName ?? 'Screeps'} · 全服监听 {players.length} 人
              </div>
            </div>
          );
        }

        // Auto-collapse right status/log panel into a slim safe strip when safe & no alerts;
        // auto-expands to 50/50 immediately whenever any threat or alert arrives (or manually clicked)!
        if (width >= 260) {
          const hasThreatOrAlerts = threat !== 'safe' || alerts.length > 0;
          const rightExpanded = hasThreatOrAlerts || manualExpandLog;

          return (
            <div className="h-full flex flex-col min-h-0">
              <div className="flex-1 min-h-0 flex gap-2">
                {/* Left Watchlist: takes remaining space when right strip is collapsed, or 50% when expanded */}
                <div
                  className={`h-full overflow-y-auto glass-scroll space-y-1.5 pr-0.5 min-w-0 transition-all duration-200 ${
                    rightExpanded ? 'flex-1 basis-1/2' : 'flex-1'
                  }`}
                >
                  {players.map((p) => renderPlayerRow(p, true))}
                </div>

                {/* Right Status / Combat Log: Collapsed Slim Safe Strip vs Expanded Full Log */}
                {!rightExpanded ? (
                  <button
                    type="button"
                    onClick={() => setManualExpandLog(true)}
                    title="全服安全 · 无核弹/敌袭（点击展开战况日志）"
                    className="w-[42px] shrink-0 h-full rounded-2xl glass-subtle bg-[#34C759]/10 hover:bg-[#34C759]/18 border border-[#34C759]/25 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-all select-none px-1"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#248A3D] dark:text-[#30D158] shrink-0" />
                    <span
                      className="text-[10px] font-semibold leading-tight text-[#248A3D] dark:text-[#30D158]"
                      style={{ writingMode: 'vertical-rl', letterSpacing: '0.12em' }}
                    >
                      安全
                    </span>
                    <ChevronLeft className="w-3 h-3 opacity-55 text-[#248A3D] dark:text-[#30D158]" />
                  </button>
                ) : (
                  <div className="flex-1 basis-1/2 min-w-0 h-full rounded-2xl p-2 glass-subtle flex flex-col gap-1.5 min-h-0 transition-all duration-200">
                    {threatBanner ?? (
                      <div className="rounded-xl px-2 py-1.5 bg-[#34C759]/10 flex items-center justify-between gap-1 shrink-0">
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#248A3D] dark:text-[#30D158] truncate">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          全服安全
                        </span>
                        <button
                          type="button"
                          onClick={() => setManualExpandLog(false)}
                          title="折叠右侧安全栏"
                          className="inline-flex items-center gap-0.5 text-[9.5px] opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          收起
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[9.5px] px-0.5 shrink-0" style={{ color: 'var(--text-tertiary)' }}>
                      <span>战况日志 ({alerts.length})</span>
                      {alerts.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => void onAction('clearAlerts')}
                          className="text-[9px] hover:text-[#FF3B30] cursor-pointer"
                        >
                          清除日志
                        </button>
                      ) : (
                        <span>全 Shard</span>
                      )}
                    </div>
                    <div className="flex-1 min-h-0 overflow-y-auto glass-scroll space-y-1 px-0.5">
                      {alerts.length === 0 ? (
                        <div className="h-full flex items-center justify-center text-[10.5px]" style={{ color: 'var(--text-tertiary)' }}>
                          暂无告警事件
                        </div>
                      ) : (
                        alerts.slice(0, 6).map((al) => (
                          <div key={al.id} className="text-[10px] flex items-center justify-between gap-1">
                            <span className="truncate">
                              {al.type === 'nuke' ? '☢️' : '⚔️'} {al.player} · {al.shard ? `${al.shard.replace(/^shard/, 's')}/` : ''}{al.room}
                            </span>
                            <span className="text-[9px] tabular-nums shrink-0" style={{ color: 'var(--text-tertiary)' }}>
                              {new Date(al.detectedAt).toLocaleTimeString('zh-CN', { hour12: false })}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        }

        // Narrow fallback
        return (
          <div className="h-full flex flex-col gap-1.5 min-h-0">
            {threatBanner}
            <div className="flex-1 min-h-0 overflow-y-auto glass-scroll space-y-1.5">
              {players.map((p) => renderPlayerRow(p, true))}
            </div>
          </div>
        );
      }}
    </WidgetShell>
  );
};
