import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { StatusPill, WidgetShell } from '../sdk/ui';

interface RoomResourceEntry {
  roomName: string;
  shard: string;
  rcl: number;
  rclPercent: number;
  storageUsed: number;
  storageCapacity: number;
  storagePercent: number;
  terminalUsed: number;
  terminalCapacity: number;
  terminalPercent: number;
  nukerReady: boolean | null;
  totalEnergy: number;
  resources: Record<string, number>;
}

interface ScreepsResourcesData {
  serverName: string;
  serverType: 'mmo' | 'private';
  shard: string;
  authStatus: string;
  player: string;
  totalRooms: number;
  scannedRooms: number;
  totalStorageUsed: number;
  totalStorageCapacity: number;
  totals: Record<string, number>;
  rooms: RoomResourceEntry[];
}

// Exact E9Bot Resource Column Schema
const CORE_COLS = [
  { key: 'energy', label: 'energy', color: '#EAB308', warn: 150_000, low: 50_000 },
  { key: 'G', label: 'G', color: '#2DD4BF', warn: 8_000, low: 2_000 },
  { key: 'ops', label: 'ops', color: '#C084FC', warn: 4_000, low: 1_000 },
  { key: 'power', label: 'power', color: '#F43F5E', warn: 3_000, low: 1_000 },
] as const;

const MINERAL_COLS = [
  { key: 'X', label: 'X', color: '#F87171' },
  { key: 'O', label: 'O', color: 'var(--text-secondary)' },
  { key: 'H', label: 'H', color: 'var(--text-secondary)' },
  { key: 'U', label: 'U', color: '#38BDF8' },
  { key: 'L', label: 'L', color: '#4ADE80' },
  { key: 'K', label: 'K', color: '#C084FC' },
  { key: 'Z', label: 'Z', color: '#FACC15' },
] as const;

const BOOST_FAMILIES = [
  { t3: 'XGH2O', t2: 'GH2O', t1: 'GH', cn: '升级', color: '#E2E8F0' },
  { t3: 'XGHO2', t2: 'GHO2', t1: 'GO', cn: '减伤', color: '#E2E8F0' },
  { t3: 'XLH2O', t2: 'LH2O', t1: 'LH', cn: '修墙', color: '#4ADE80' },
  { t3: 'XLHO2', t2: 'LHO2', t1: 'LO', cn: '治疗', color: '#4ADE80' },
  { t3: 'XKH2O', t2: 'KH2O', t1: 'KH', cn: '容量', color: '#C084FC' },
  { t3: 'XKHO2', t2: 'KHO2', t1: 'KO', cn: '蓝球', color: '#C084FC' },
  { t3: 'XUH2O', t2: 'UH2O', t1: 'UH', cn: '近战', color: '#38BDF8' },
  { t3: 'XUHO2', t2: 'UHO2', t1: 'UO', cn: '采矿', color: '#38BDF8' },
  { t3: 'XZH2O', t2: 'ZH2O', t1: 'ZH', cn: '拆迁', color: '#FACC15' },
  { t3: 'XZHO2', t2: 'ZHO2', t1: 'ZO', cn: '移速', color: '#FACC15' },
] as const;

function fmtE9(n?: number): string {
  const v = Number(n ?? 0);
  if (v <= 0) return '0';
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(2)}k`;
  return String(Math.round(v));
}

function stockColor(val: number, okMin: number, lowMax: number): string {
  if (val <= 0) return 'var(--text-tertiary)';
  if (val < lowMax) return '#FF3B30';
  if (val < okMin) return '#F59E0B';
  return '#22C55E';
}

export const ScreepsResourcesWidget: PluginWidgetComponent<ScreepsResourcesData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onOpenSettings,
}) => {
  const data = envelope?.data;
  const [collapsedShards, setCollapsedShards] = useState<Record<string, boolean>>({});
  const toggleShard = (shard: string) => {
    setCollapsedShards((prev) => ({ ...prev, [shard]: !prev[shard] }));
  };
  const updatedTimeText = envelope?.updatedAt
    ? new Date(envelope.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })
    : '';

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
        <div className="flex items-center gap-2 text-[10px]">
          {updatedTimeText && (
            <span className="hidden sm:inline tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
              {envelope?.mode === 'live' ? `实时 ${updatedTimeText}` : `演示 ${updatedTimeText}`}
            </span>
          )}
          <span className="hidden md:inline-flex items-center gap-1 text-[#22C55E]">
            <span className="h-2 w-2 rounded-[2px] bg-[#22C55E]" />充足
          </span>
          <span className="hidden md:inline-flex items-center gap-1 text-[#F59E0B]">
            <span className="h-2 w-2 rounded-[2px] bg-[#F59E0B]" />警戒
          </span>
          <span className="hidden md:inline-flex items-center gap-1 text-[#FF3B30]">
            <span className="h-2 w-2 rounded-[2px] bg-[#FF3B30]" />偏低
          </span>
        </div>
      }
    >
      {({ form, width }) => {
        if (!data) {
          return (
            <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--text-tertiary)' }}>
              正在扫描房间资源…
            </div>
          );
        }

        if (form === 'micro') {
          return (
            <div className="h-full flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold truncate">{data.player}</span>
                <StatusPill label={`${data.totalRooms} 房`} tone="live" />
              </div>
              <div className="space-y-0.5 text-[10.5px] tabular-nums">
                <div className="text-[#22C55E] font-semibold">⚡ {fmtE9(data.totals.energy)}</div>
                <div style={{ color: 'var(--text-tertiary)' }}>
                  总存储 {fmtE9(data.totalStorageUsed)} / {fmtE9(data.totalStorageCapacity)}
                </div>
              </div>
            </div>
          );
        }

        const showStorageCol = width >= 460;
        const leftColSpan = showStorageCol ? 2 : 1;
        const totalCols = leftColSpan + CORE_COLS.length + MINERAL_COLS.length + 1 + BOOST_FAMILIES.length;

        const shardGroups: Array<{
          shard: string;
          rooms: RoomResourceEntry[];
          totals: Record<string, number>;
          storageUsed: number;
          storageCapacity: number;
        }> = [];
        for (const rm of data.rooms) {
          const sh = rm.shard || 'shard0';
          let group = shardGroups.find((g) => g.shard === sh);
          if (!group) {
            group = { shard: sh, rooms: [], totals: {}, storageUsed: 0, storageCapacity: 0 };
            shardGroups.push(group);
          }
          group.rooms.push(rm);
          group.storageUsed += rm.storageUsed + rm.terminalUsed;
          group.storageCapacity += rm.storageCapacity + rm.terminalCapacity;
          for (const [k, v] of Object.entries(rm.resources)) {
            if (v > 0) group.totals[k] = (group.totals[k] ?? 0) + v;
          }
        }
        const hasMultipleShards = shardGroups.length > 1;

        return (
          <div className="h-full min-h-0 overflow-auto glass-scroll rounded-2xl glass-subtle">
            <table className="w-max min-w-full min-h-full table-auto border-separate border-spacing-0 text-[10.5px] tabular-nums whitespace-nowrap">
              <thead className="sticky top-0 z-20" style={{ background: 'var(--glass-bg-elevated)' }}>
                {/* Group Super-Header Row */}
                <tr>
                  <th
                    colSpan={leftColSpan}
                    className="px-2 py-1 text-center text-[10px] font-semibold"
                    style={{
                      background: 'var(--glass-bg-elevated)',
                      color: 'var(--text-secondary)',
                      borderBottom: '1px solid var(--surface-hairline)',
                      borderRight: '1px solid var(--surface-hairline)',
                    }}
                  >
                    运营与设施
                  </th>
                  <th
                    colSpan={4}
                    className="px-1 py-1 text-center text-[10px] font-semibold"
                    style={{
                      background: 'var(--glass-bg-elevated)',
                      color: 'var(--text-secondary)',
                      borderBottom: '1px solid var(--surface-hairline)',
                      borderRight: '1px solid var(--surface-hairline)',
                    }}
                  >
                    核心资源
                  </th>
                  <th
                    colSpan={7}
                    className="px-1 py-1 text-center text-[10px] font-semibold"
                    style={{
                      background: 'var(--glass-bg-elevated)',
                      color: 'var(--text-secondary)',
                      borderBottom: '1px solid var(--surface-hairline)',
                      borderRight: '1px solid var(--surface-hairline)',
                    }}
                  >
                    基础原矿
                  </th>
                  <th
                    colSpan={11}
                    className="px-2 py-1 text-center text-[10px] font-semibold"
                    style={{
                      background: 'var(--glass-bg-elevated)',
                      color: 'var(--text-secondary)',
                      borderBottom: '1px solid var(--surface-hairline)',
                    }}
                  >
                    强化化合物（同列由上至下：T3 · T2 · T1）
                  </th>
                </tr>

                {/* Column Header Row */}
                <tr>
                  <th
                    className="sticky left-0 z-30 px-2 py-1.5 text-center font-semibold"
                    style={{
                      background: 'var(--glass-bg-elevated)',
                      borderBottom: '1px solid var(--surface-hairline)',
                      borderRight: !showStorageCol ? '1px solid var(--surface-hairline)' : undefined,
                    }}
                  >
                    房间
                  </th>
                  {showStorageCol && (
                    <th
                      className="px-2 py-1.5 text-center font-medium"
                      style={{
                        background: 'var(--glass-bg-elevated)',
                        color: 'var(--text-secondary)',
                        borderBottom: '1px solid var(--surface-hairline)',
                        borderRight: '1px solid var(--surface-hairline)',
                      }}
                    >
                      存储 / 终端
                    </th>
                  )}

                  {CORE_COLS.map((c, idx) => (
                    <th
                      key={c.key}
                      className={`py-1.5 text-center text-[10px] font-semibold ${
                        idx === 0 ? 'pl-1.5 pr-1' : idx === CORE_COLS.length - 1 ? 'pl-1 pr-1.5' : 'px-1'
                      }`}
                      style={{
                        background: 'var(--glass-bg-elevated)',
                        color: c.color,
                        borderBottom: '1px solid var(--surface-hairline)',
                        borderRight: idx === CORE_COLS.length - 1 ? '1px solid var(--surface-hairline)' : undefined,
                      }}
                    >
                      {c.label}
                    </th>
                  ))}

                  {MINERAL_COLS.map((m, idx) => (
                    <th
                      key={m.key}
                      className={`py-1.5 text-center text-[10px] font-semibold ${
                        idx === 0 ? 'pl-1.5 pr-1' : idx === MINERAL_COLS.length - 1 ? 'pl-1 pr-1.5' : 'px-1'
                      }`}
                      style={{
                        background: 'var(--glass-bg-elevated)',
                        color: m.color,
                        borderBottom: '1px solid var(--surface-hairline)',
                        borderRight: idx === MINERAL_COLS.length - 1 ? '1px solid var(--surface-hairline)' : undefined,
                      }}
                    >
                      {m.label}
                    </th>
                  ))}

                  <th
                    className="px-1.5 py-1.5 text-center font-medium"
                    style={{
                      background: 'var(--glass-bg-elevated)',
                      color: 'var(--text-tertiary)',
                      borderBottom: '1px solid var(--surface-hairline)',
                    }}
                  >
                    阶
                  </th>
                  {BOOST_FAMILIES.map((bf) => (
                    <th
                      key={bf.t3}
                      className="px-2 py-1 text-center leading-tight"
                      style={{
                        background: 'var(--glass-bg-elevated)',
                        borderBottom: '1px solid var(--surface-hairline)',
                      }}
                    >
                      <div className="font-semibold" style={{ color: bf.color === '#E2E8F0' ? 'var(--text-primary)' : bf.color }}>
                        {bf.t3}
                      </div>
                      <div className="text-[9px] font-normal" style={{ color: 'var(--text-tertiary)' }}>
                        {bf.cn}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {shardGroups.map((group) => {
                  const isCollapsed = hasMultipleShards && Boolean(collapsedShards[group.shard]);
                  return (
                    <React.Fragment key={group.shard}>
                      {/* Per-Shard Summary Row ABOVE its rooms (click to fold/expand this shard) */}
                      {hasMultipleShards && (
                        <tr
                          onClick={() => toggleShard(group.shard)}
                          title={isCollapsed ? `点击展开 ${group.shard}` : `点击折叠 ${group.shard}`}
                          className="font-semibold cursor-pointer select-none hover:brightness-95 dark:hover:brightness-110 transition-all"
                        >
                          <td
                            colSpan={leftColSpan}
                            className="sticky left-0 z-10 px-2 py-1.5 text-left"
                            style={{
                              background: 'var(--glass-bg-elevated)',
                              borderTop: '1px solid var(--glass-border)',
                              borderBottom: '1px solid var(--surface-hairline)',
                              borderRight: '1px solid var(--surface-hairline)',
                            }}
                          >
                            <span className="inline-flex items-center gap-1">
                              {isCollapsed ? (
                                <ChevronRight className="w-3 h-3 text-[#0A84FF] shrink-0" />
                              ) : (
                                <ChevronDown className="w-3 h-3 text-[#0A84FF] shrink-0" />
                              )}
                              <span className="text-[#0A84FF]">{group.shard}</span>
                              <span>汇总 ({group.rooms.length} 房)</span>
                              {showStorageCol && (
                                <span className="ml-1 text-[9px] font-normal" style={{ color: 'var(--text-tertiary)' }}>
                                  {fmtE9(group.storageUsed)}/{fmtE9(group.storageCapacity)}
                                </span>
                              )}
                            </span>
                          </td>

                          {CORE_COLS.map((c, idx) => (
                            <td
                              key={c.key}
                              className={`py-1.5 text-right text-[10px] ${
                                idx === 0 ? 'pl-1.5 pr-1' : idx === CORE_COLS.length - 1 ? 'pl-1 pr-1.5' : 'px-1'
                              }`}
                              style={{
                                background: 'var(--surface-hairline)',
                                borderTop: '1px solid var(--glass-border)',
                                borderBottom: '1px solid var(--surface-hairline)',
                                borderRight: idx === CORE_COLS.length - 1 ? '1px solid var(--surface-hairline)' : undefined,
                              }}
                            >
                              {fmtE9(group.totals[c.key])}
                            </td>
                          ))}

                          {MINERAL_COLS.map((m, idx) => (
                            <td
                              key={m.key}
                              className={`py-1.5 text-right text-[10px] ${
                                idx === 0 ? 'pl-1.5 pr-1' : idx === MINERAL_COLS.length - 1 ? 'pl-1 pr-1.5' : 'px-1'
                              }`}
                              style={{
                                background: 'var(--surface-hairline)',
                                borderTop: '1px solid var(--glass-border)',
                                borderBottom: '1px solid var(--surface-hairline)',
                                borderRight: idx === MINERAL_COLS.length - 1 ? '1px solid var(--surface-hairline)' : undefined,
                              }}
                            >
                              {fmtE9(group.totals[m.key])}
                            </td>
                          ))}

                          <td
                            className="px-1.5 py-1 text-center text-[9px] leading-[13px]"
                            style={{
                              background: 'var(--surface-hairline)',
                              borderTop: '1px solid var(--glass-border)',
                              borderBottom: '1px solid var(--surface-hairline)',
                            }}
                          >
                            <div className="text-[#F59E0B]">T3</div>
                            <div className="text-[#38BDF8]">T2</div>
                            <div style={{ color: 'var(--text-tertiary)' }}>T1</div>
                          </td>
                          {BOOST_FAMILIES.map((bf) => (
                            <td
                              key={bf.t3}
                              className="px-2 py-1 text-right text-[10px] leading-[13px]"
                              style={{
                                background: 'var(--surface-hairline)',
                                borderTop: '1px solid var(--glass-border)',
                                borderBottom: '1px solid var(--surface-hairline)',
                              }}
                            >
                              <div>{fmtE9(group.totals[bf.t3])}</div>
                              <div className="opacity-80">{fmtE9(group.totals[bf.t2])}</div>
                              <div className="opacity-65">{fmtE9(group.totals[bf.t1])}</div>
                            </td>
                          ))}
                        </tr>
                      )}

                      {!isCollapsed &&
                        group.rooms.map((rm) => (
                          <tr
                            key={`${rm.shard}:${rm.roomName}`}
                            className="hover:bg-[var(--surface-hover)] transition-colors"
                          >
                            {/* Room Name + RCL Level (Sticky Left) */}
                            <td
                              className="sticky left-0 z-10 px-2 py-1.5 leading-tight"
                              style={{
                                background: 'var(--glass-bg)',
                                borderBottom: '1px solid var(--surface-hairline)',
                                borderRight: !showStorageCol ? '1px solid var(--surface-hairline)' : undefined,
                              }}
                            >
                              <div className="font-semibold text-[#0A84FF]">{rm.roomName}</div>
                              <div className="mt-0.5 flex items-center gap-1 text-[9px]">
                                <span className={rm.rcl >= 8 ? 'text-[#22C55E] font-semibold' : 'text-[#38BDF8] font-semibold'}>
                                  Lv {rm.rcl}
                                </span>
                                <span style={{ color: 'var(--text-tertiary)' }}>
                                  {rm.rcl >= 8 ? '满级' : `${rm.rclPercent}%`}
                                </span>
                              </div>
                            </td>

                    {/* Storage / Terminal */}
                    {showStorageCol && (
                      <td
                        className="px-2 py-1.5 leading-tight text-[9.5px]"
                        style={{
                          borderBottom: '1px solid var(--surface-hairline)',
                          borderRight: '1px solid var(--surface-hairline)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span style={{ color: 'var(--text-tertiary)' }}>仓</span>
                          <span
                            className="font-semibold"
                            style={{
                              color: rm.storagePercent >= 85 ? '#F59E0B' : '#22C55E',
                            }}
                          >
                            {rm.storagePercent.toFixed(1)}%
                          </span>
                          <span style={{ color: 'var(--text-tertiary)' }}>{fmtE9(rm.storageUsed)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span style={{ color: 'var(--text-tertiary)' }}>终</span>
                          <span className="font-semibold text-[#22C55E]">
                            {rm.terminalPercent.toFixed(1)}%
                          </span>
                          <span style={{ color: 'var(--text-tertiary)' }}>{fmtE9(rm.terminalUsed)}</span>
                        </div>
                      </td>
                    )}

                    {/* Core Resources */}
                    {CORE_COLS.map((c, idx) => {
                      const v = rm.resources[c.key] ?? 0;
                      return (
                        <td
                          key={c.key}
                          className={`py-1.5 text-right text-[10px] font-medium ${
                            idx === 0 ? 'pl-1.5 pr-1' : idx === CORE_COLS.length - 1 ? 'pl-1 pr-1.5' : 'px-1'
                          }`}
                          style={{
                            color: stockColor(v, c.warn, c.low),
                            borderBottom: '1px solid var(--surface-hairline)',
                            borderRight: idx === CORE_COLS.length - 1 ? '1px solid var(--surface-hairline)' : undefined,
                          }}
                        >
                          {fmtE9(v)}
                        </td>
                      );
                    })}

                    {/* Base Minerals */}
                    {MINERAL_COLS.map((m, idx) => {
                      const v = rm.resources[m.key] ?? 0;
                      return (
                        <td
                          key={m.key}
                          className={`py-1.5 text-right text-[10px] font-medium ${
                            idx === 0 ? 'pl-1.5 pr-1' : idx === MINERAL_COLS.length - 1 ? 'pl-1 pr-1.5' : 'px-1'
                          }`}
                          style={{
                            color: stockColor(v, 10_000, 3_000),
                            borderBottom: '1px solid var(--surface-hairline)',
                            borderRight: idx === MINERAL_COLS.length - 1 ? '1px solid var(--surface-hairline)' : undefined,
                          }}
                        >
                          {fmtE9(v)}
                        </td>
                      );
                    })}

                    {/* T3 / T2 / T1 Stacked Boost Compounds */}
                    <td
                      className="px-1.5 py-1 text-center text-[9px] leading-[13px] font-semibold"
                      style={{ borderBottom: '1px solid var(--surface-hairline)' }}
                    >
                      <div className="text-[#F59E0B]">T3</div>
                      <div className="text-[#38BDF8]">T2</div>
                      <div style={{ color: 'var(--text-tertiary)' }}>T1</div>
                    </td>
                    {BOOST_FAMILIES.map((bf) => {
                      const v3 = rm.resources[bf.t3] ?? 0;
                      const v2 = rm.resources[bf.t2] ?? 0;
                      const v1 = rm.resources[bf.t1] ?? 0;
                      return (
                        <td
                          key={bf.t3}
                          className="px-2 py-1 text-right text-[10px] leading-[13px] font-medium"
                          style={{ borderBottom: '1px solid var(--surface-hairline)' }}
                        >
                          <div style={{ color: stockColor(v3, 20_000, 5_000) }}>{fmtE9(v3)}</div>
                          <div style={{ color: stockColor(v2, 10_000, 3_000) }}>{fmtE9(v2)}</div>
                          <div style={{ color: stockColor(v1, 10_000, 3_000) }}>{fmtE9(v1)}</div>
                        </td>
                      );
                    })}
                          </tr>
                        ))}
                    </React.Fragment>
                  );
                })}
                {/* Flexible spacer row so grand total stays pinned at the bottom even when shards are collapsed */}
                <tr className="h-full pointer-events-none">
                  <td colSpan={totalCols} className="p-0 border-0" />
                </tr>
              </tbody>

              {/* Always-Pinned Grand Total Footer Row (全服汇总，置底不受滚动影响) */}
              <tfoot className="sticky bottom-0 z-20 font-semibold">
                <tr>
                  <td
                    colSpan={leftColSpan}
                    className="sticky left-0 bottom-0 z-30 px-2.5 py-1.5 text-left"
                    style={{
                      background: 'var(--glass-bg-elevated)',
                      boxShadow: 'inset 0 1.5px 0 var(--glass-border)',
                      borderRight: '1px solid var(--surface-hairline)',
                    }}
                  >
                    <span>{hasMultipleShards ? `全服总计 (${data.rooms.length} 房)` : `合计 (${data.rooms.length} 房)`}</span>
                    {showStorageCol && (
                      <span className="ml-2 text-[9.5px] font-normal" style={{ color: 'var(--text-tertiary)' }}>
                        总存储 {fmtE9(data.totalStorageUsed)} / {fmtE9(data.totalStorageCapacity)}
                      </span>
                    )}
                  </td>

                  {CORE_COLS.map((c, idx) => (
                    <td
                      key={c.key}
                      className={`sticky bottom-0 z-20 py-1.5 text-right text-[10px] ${
                        idx === 0 ? 'pl-1.5 pr-1' : idx === CORE_COLS.length - 1 ? 'pl-1 pr-1.5' : 'px-1'
                      }`}
                      style={{
                        background: 'var(--glass-bg-elevated)',
                        boxShadow: 'inset 0 1.5px 0 var(--glass-border)',
                        borderRight: idx === CORE_COLS.length - 1 ? '1px solid var(--surface-hairline)' : undefined,
                      }}
                    >
                      {fmtE9(data.totals[c.key])}
                    </td>
                  ))}

                  {MINERAL_COLS.map((m, idx) => (
                    <td
                      key={m.key}
                      className={`sticky bottom-0 z-20 py-1.5 text-right text-[10px] ${
                        idx === 0 ? 'pl-1.5 pr-1' : idx === MINERAL_COLS.length - 1 ? 'pl-1 pr-1.5' : 'px-1'
                      }`}
                      style={{
                        background: 'var(--glass-bg-elevated)',
                        boxShadow: 'inset 0 1.5px 0 var(--glass-border)',
                        borderRight: idx === MINERAL_COLS.length - 1 ? '1px solid var(--surface-hairline)' : undefined,
                      }}
                    >
                      {fmtE9(data.totals[m.key])}
                    </td>
                  ))}

                  <td
                    className="sticky bottom-0 z-20 px-1.5 py-1 text-center text-[9px] leading-[13px]"
                    style={{
                      background: 'var(--glass-bg-elevated)',
                      boxShadow: 'inset 0 1.5px 0 var(--glass-border)',
                    }}
                  >
                    <div className="text-[#F59E0B]">T3</div>
                    <div className="text-[#38BDF8]">T2</div>
                    <div style={{ color: 'var(--text-tertiary)' }}>T1</div>
                  </td>
                  {BOOST_FAMILIES.map((bf) => (
                    <td
                      key={bf.t3}
                      className="sticky bottom-0 z-20 px-2 py-1 text-right text-[10px] leading-[13px]"
                      style={{
                        background: 'var(--glass-bg-elevated)',
                        boxShadow: 'inset 0 1.5px 0 var(--glass-border)',
                      }}
                    >
                      <div>{fmtE9(data.totals[bf.t3])}</div>
                      <div className="opacity-80">{fmtE9(data.totals[bf.t2])}</div>
                      <div className="opacity-65">{fmtE9(data.totals[bf.t1])}</div>
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        );
      }}
    </WidgetShell>
  );
};
