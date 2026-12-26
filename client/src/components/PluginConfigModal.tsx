import React, { useEffect, useMemo, useState } from 'react';
import { Check, CopyPlus, Plus, Puzzle, Search, Server, Settings2, Trash2, TrendingUp, X } from 'lucide-react';
import type { PluginInstanceState, PluginStateSummary, ScreepsServerPreset, WidgetInstanceRef } from '@shared/types';
import {
  getScreepsResourceColor,
  type ResourceCatalogEntry,
  type ScreepsResourceTrendData,
} from '../plugins/ScreepsResourceTrendWidget';
import { ActionButton, PluginIcon, StatusPill } from '../sdk/ui';

const TREND_GROUP_LABELS: Record<ResourceCatalogEntry['group'], string> = {
  telemetry: '系统指标 (CPU / Bucket / CR / GCL·GPL 增速)',
  aggregate: '综合汇总',
  core: '核心资源',
  mineral: '基础原矿',
  boost: '强化化合物',
  other: '商品 / 其他',
};

function fmtTrendCount(n?: number, key?: string): string {
  const v = Number(n ?? 0);
  const abs = Math.abs(v);
  let numStr: string;
  if (abs >= 1_000_000_000) numStr = `${(v / 1_000_000_000).toFixed(2)}B`;
  else if (abs >= 1_000_000) numStr = `${(v / 1_000_000).toFixed(2)}M`;
  else if (abs >= 1_000) numStr = `${(v / 1_000).toFixed(1)}k`;
  else if (abs > 0 && abs < 100 && Math.abs(v - Math.round(v)) > 0.05) numStr = v.toFixed(1);
  else numStr = String(Math.round(v));
  return key === '__gcl_rate__' || key === '__gpl_rate__' ? `${numStr}/h` : numStr;
}

const MANUAL_SCREEPS_SERVER_KEYS = new Set([
  'serverName',
  'serverType',
  'serverUrl',
  'shard',
  'authToken',
  'accountEmail',
  'accountPassword',
]);

/**
 * Per-Card Independent Settings Modal
 * Every card instance stores its own isolated config (including custom card title, tokens, accounts, SSH nodes).
 */
export const PluginConfigModal: React.FC<{
  instance: PluginInstanceState | null;
  screepsServers?: ScreepsServerPreset[];
  onOpenScreepsGlobalSettings?: () => void;
  onAction?: (pluginId: string, instanceId: string, action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  onClose: () => void;
  onSave: (pluginId: string, instanceId: string, config: Record<string, unknown>) => Promise<void>;
  onDuplicate?: (pluginId: string, sourceInstanceId: string) => void;
  onRemove?: (instanceId: string) => void;
}> = ({
  instance,
  screepsServers = [],
  onOpenScreepsGlobalSettings,
  onAction,
  onClose,
  onSave,
  onDuplicate,
  onRemove,
}) => {
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [syncingSample, setSyncingSample] = useState(false);
  const [resSearch, setResSearch] = useState('');

  useEffect(() => {
    if (instance) {
      const nextForm: Record<string, unknown> = { ...instance.config };
      for (const field of instance.manifest.configSchema) {
        if (nextForm[field.key] === undefined && field.defaultValue !== undefined) {
          nextForm[field.key] = field.defaultValue;
        }
      }
      if (instance.pluginId === 'screeps-resource-trend') {
        const trendData = instance.latestData?.data as ScreepsResourceTrendData | undefined;
        if (nextForm.selectedResources === undefined) {
          nextForm.selectedResources = trendData?.selectedResources ?? [];
        }
        if (nextForm.resourceAxes === undefined) {
          nextForm.resourceAxes = trendData?.resourceAxes ?? {};
        }
      }
      setForm(nextForm);
      setResSearch('');
    }
  }, [instance]);

  const isTrendCard = instance?.pluginId === 'screeps-resource-trend';
  const trendData = isTrendCard ? (instance?.latestData?.data as ScreepsResourceTrendData | undefined) : undefined;
  const trendCatalog = trendData?.resourceCatalog ?? [];
  const selectedResources: string[] = Array.isArray(form.selectedResources)
    ? (form.selectedResources as string[])
    : [];
  const resourceAxes: Record<string, 'left' | 'right'> =
    form.resourceAxes && typeof form.resourceAxes === 'object' && !Array.isArray(form.resourceAxes)
      ? (form.resourceAxes as Record<string, 'left' | 'right'>)
      : {};

  const filteredTrendGroups = useMemo(() => {
    if (!isTrendCard) return [];
    const q = resSearch.trim().toLowerCase();
    const list = q
      ? trendCatalog.filter((c) => c.key.toLowerCase().includes(q) || c.label.toLowerCase().includes(q))
      : trendCatalog;
    const groups: Array<{ group: ResourceCatalogEntry['group']; items: ResourceCatalogEntry[] }> = [];
    for (const g of ['telemetry', 'aggregate', 'core', 'mineral', 'boost', 'other'] as ResourceCatalogEntry['group'][]) {
      const items = list.filter((c) => c.group === g);
      if (items.length > 0) groups.push({ group: g, items });
    }
    return groups;
  }, [isTrendCard, trendCatalog, resSearch]);

  if (!instance) return null;

  const setTrendResources = (next: string[]) => {
    setForm((f) => ({ ...f, selectedResources: next.slice(0, 10) }));
  };

  const toggleTrendResource = (key: string) => {
    if (selectedResources.includes(key)) {
      setTrendResources(selectedResources.filter((k) => k !== key));
    } else {
      setTrendResources([...selectedResources, key]);
    }
  };

  const toggleTrendAxis = (key: string) => {
    const cur = resourceAxes[key] ?? 'left';
    setForm((f) => ({
      ...f,
      resourceAxes: { ...resourceAxes, [key]: cur === 'left' ? 'right' : 'left' },
    }));
  };

  const handleManualSync = async () => {
    if (!onAction) return;
    setSyncingSample(true);
    try {
      await onAction(instance.pluginId, instance.instanceId, 'syncNow', {});
    } finally {
      setSyncingSample(false);
    }
  };

  const hasCustomTitleField = instance.manifest.configSchema.some((f) => f.key === 'cardTitle');
  const fields = hasCustomTitleField
    ? instance.manifest.configSchema
    : [
        {
          key: 'cardTitle',
          label: '自定义卡片标题 (仅此卡片独立生效)',
          type: 'text' as const,
          placeholder: `默认：${instance.manifest.name}`,
          defaultValue: '',
        },
        ...instance.manifest.configSchema,
      ];

  const selectedPresetId = String(form.serverPresetId ?? '').trim();
  const selectedPreset = screepsServers.find((s) => s.id === selectedPresetId) ?? null;

  const visibleFields = fields.filter((field) => {
    if (selectedPreset && MANUAL_SCREEPS_SERVER_KEYS.has(field.key)) {
      return false;
    }
    return true;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(instance.pluginId, instance.instanceId, form);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[3px] p-4" onClick={onClose}>
      <div
        className="glass-panel-elevated w-full max-w-lg rounded-[28px] overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-5 py-4 shrink-0"
          style={{ borderBottom: '1px solid var(--surface-hairline)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{ background: `${instance.manifest.accentColor}20` }}
            >
              <PluginIcon name={instance.manifest.icon} color={instance.manifest.accentColor} className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate">
                {String(form.cardTitle || instance.manifest.name)} · 独立卡片设置
              </h3>
              <p className="text-[10.5px] truncate" style={{ color: 'var(--text-tertiary)' }}>
                仅作用于当前卡片 · 实例 {instance.instanceId}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-hover)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3 overflow-y-auto glass-scroll flex-1">
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {instance.manifest.description}
          </p>

          {visibleFields.map((field) => (
            <div key={field.key} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium">{field.label}</label>
                {field.type === 'screepsServer' && onOpenScreepsGlobalSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenScreepsGlobalSettings();
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#007AFF] hover:underline cursor-pointer"
                  >
                    <Server className="w-3 h-3" />
                    管理全局服务器 ({screepsServers.length})
                  </button>
                )}
              </div>
              {field.type === 'screepsServer' ? (
                <div className="space-y-1.5">
                  <select
                    value={String(form[field.key] ?? '')}
                    onChange={(e) => setForm((f) => ({ ...f, [field.key]: e.target.value }))}
                    className="w-full rounded-xl px-3 py-2 text-xs glass-subtle outline-none"
                  >
                    <option value="">自定义当前卡片独立服务器</option>
                    {screepsServers.map((srv) => (
                      <option key={srv.id} value={srv.id}>
                        [全局] {srv.name} ({srv.serverUrl}
                        {srv.defaultPlayer ? ` · ${srv.defaultPlayer}` : ''})
                      </option>
                    ))}
                  </select>
                  {selectedPreset && (
                    <div
                      className="rounded-xl px-3 py-2 glass-subtle text-[11px] space-y-0.5"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#30B0C7]">{selectedPreset.name}</span>
                        <StatusPill
                          label={selectedPreset.authToken ? 'Token 已配置' : selectedPreset.accountEmail ? '账密已配置' : '公开模式'}
                          tone={selectedPreset.authToken || selectedPreset.accountEmail ? 'live' : 'neutral'}
                        />
                      </div>
                      <div className="text-[10.5px] truncate" style={{ color: 'var(--text-tertiary)' }}>
                        {selectedPreset.serverUrl}
                        {selectedPreset.serverType === 'private' ? ` · 私服 (${selectedPreset.shard || 'shard0'})` : ' · 官服全 Shard'}
                        {selectedPreset.defaultPlayer ? ` · 默认玩家 ${selectedPreset.defaultPlayer}` : ''}
                      </div>
                    </div>
                  )}
                </div>
              ) : field.type === 'boolean' ? (
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form[field.key] ?? field.defaultValue)}
                    onChange={(e) => setForm((f) => ({ ...f, [field.key]: e.target.checked }))}
                    className="accent-[#007AFF] w-4 h-4"
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>启用</span>
                </label>
              ) : field.type === 'select' ? (
                <select
                  value={String(form[field.key] ?? field.defaultValue ?? '')}
                  onChange={(e) => setForm((f) => ({ ...f, [field.key]: e.target.value }))}
                  className="w-full rounded-xl px-3 py-2 text-xs glass-subtle outline-none"
                >
                  {(field.options ?? []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : field.type === 'textarea' ? (
                <textarea
                  rows={3}
                  value={String(form[field.key] ?? '')}
                  placeholder={field.placeholder}
                  onChange={(e) => setForm((f) => ({ ...f, [field.key]: e.target.value }))}
                  className="w-full rounded-xl px-3 py-2 text-xs glass-subtle outline-none resize-none"
                />
              ) : (
                <input
                  type={field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'}
                  value={String(form[field.key] ?? '')}
                  placeholder={field.placeholder}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      [field.key]: field.type === 'number' ? Number(e.target.value) : e.target.value,
                    }))
                  }
                  className="w-full rounded-xl px-3 py-2 text-xs glass-subtle outline-none"
                />
              )}
            </div>
          ))}

          {/* Screeps Resource Trend: Resource Multi-Picker, Dual-Axis Selector & Manual Sample Button */}
          {isTrendCard && (
            <div className="rounded-2xl p-3 glass-subtle space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold">曲线资源选择 & 左右双轴 ({selectedResources.length})</div>
                  <div className="text-[10px]" style={{ color: 'var(--text-tertiary)' }}>
                    支持单选、多选或清空全部；多选时点击「左 / 右」分配独立纵坐标轴
                  </div>
                </div>
                {onAction && (
                  <ActionButton
                    variant="secondary"
                    size="xs"
                    disabled={syncingSample}
                    onClick={() => void handleManualSync()}
                    title="立即拉取一次最新各 Shard 资源与 CPU/Bucket/CR 快照"
                  >
                    <TrendingUp className="w-3 h-3" />
                    {syncingSample ? '采样中…' : '立即采样'}
                  </ActionButton>
                )}
              </div>

              <div className="flex items-center gap-1.5 rounded-full px-2.5 py-1 glass-subtle">
                <Search className="w-3 h-3 opacity-60 shrink-0" />
                <input
                  value={resSearch}
                  onChange={(e) => setResSearch(e.target.value)}
                  placeholder="搜索资源或指标 (energy / CPU / GCL / GPL / XGH2O)…"
                  className="flex-1 min-w-0 bg-transparent text-[11px] outline-none"
                />
                {resSearch && (
                  <button type="button" onClick={() => setResSearch('')} className="cursor-pointer opacity-60 hover:opacity-100">
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 flex-wrap text-[10px]">
                <button
                  type="button"
                  onClick={() => setTrendResources([])}
                  className="rounded-full px-2 py-0.5 text-[#FF3B30] bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 cursor-pointer font-medium"
                >
                  清空全部
                </button>
                <button
                  type="button"
                  onClick={() => setTrendResources(['__total__'])}
                  className="rounded-full px-2 py-0.5 glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  资源总量
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTrendResources(['energy', '__cpu__']);
                    setForm((f) => ({ ...f, resourceAxes: { ...resourceAxes, energy: 'left', __cpu__: 'right' } }));
                  }}
                  className="rounded-full px-2 py-0.5 glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  能量 + CPU (双轴)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTrendResources(['__cpu__', '__bucket__']);
                    setForm((f) => ({ ...f, resourceAxes: { ...resourceAxes, __cpu__: 'left', __bucket__: 'right' } }));
                  }}
                  className="rounded-full px-2 py-0.5 glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  CPU + Bucket
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTrendResources(['__gcl_rate__', '__gpl_rate__']);
                    setForm((f) => ({
                      ...f,
                      resourceAxes: { ...resourceAxes, __gcl_rate__: 'left', __gpl_rate__: 'right' },
                    }));
                  }}
                  className="rounded-full px-2 py-0.5 glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  GCL + GPL 增速
                </button>
                <button
                  type="button"
                  onClick={() => setTrendResources(['__cr__'])}
                  className="rounded-full px-2 py-0.5 glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  CR 余额
                </button>
                <button
                  type="button"
                  onClick={() => setTrendResources(['energy', 'G', 'ops', 'power'])}
                  className="rounded-full px-2 py-0.5 glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  核心 4 项
                </button>
                <button
                  type="button"
                  onClick={() => setTrendResources(['X', 'O', 'H', 'U', 'L', 'K', 'Z'])}
                  className="rounded-full px-2 py-0.5 glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  原矿 7 项
                </button>
              </div>

              <div className="max-h-56 overflow-y-auto glass-scroll space-y-2 pr-0.5">
                {filteredTrendGroups.length === 0 ? (
                  <div className="py-4 text-center text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                    暂无可选资源目录，可先点击右上角「立即采样」
                  </div>
                ) : (
                  filteredTrendGroups.map((sec) => (
                    <div key={sec.group} className="space-y-1">
                      <div className="text-[10px] font-semibold px-0.5" style={{ color: 'var(--text-tertiary)' }}>
                        {TREND_GROUP_LABELS[sec.group]}
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {sec.items.map((item) => {
                          const checked = selectedResources.includes(item.key);
                          const axis = resourceAxes[item.key] ?? 'left';
                          const resColor = getScreepsResourceColor(item.key);
                          return (
                            <div
                              key={item.key}
                              className={`rounded-xl px-2 py-1 flex items-center justify-between gap-1 text-[10.5px] tabular-nums transition-all ${
                                checked ? 'ring-1 ring-[#0A84FF]/70 glass-subtle font-semibold' : 'glass-subtle opacity-80 hover:opacity-100'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleTrendResource(item.key)}
                                className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                              >
                                <span
                                  className="h-3 w-3 rounded-[4px] flex items-center justify-center shrink-0"
                                  style={{
                                    background: checked ? resColor : 'var(--surface-hairline)',
                                    border: checked ? undefined : `1.5px solid ${resColor}`,
                                    color: '#fff',
                                  }}
                                >
                                  {checked && <Check className="w-2.5 h-2.5" />}
                                </span>
                                <span className="truncate">{item.label}</span>
                              </button>
                              <div className="flex items-center gap-1 shrink-0">
                                {checked && selectedResources.length > 1 && (
                                  <button
                                    type="button"
                                    title="点击切换该曲线使用左轴 / 右轴"
                                    onClick={() => toggleTrendAxis(item.key)}
                                    className="rounded px-1 py-0.5 text-[8.5px] font-semibold leading-none cursor-pointer"
                                    style={{
                                      background: axis === 'right' ? '#FF950026' : '#0A84FF22',
                                      color: axis === 'right' ? '#FF9500' : '#0A84FF',
                                    }}
                                  >
                                    {axis === 'right' ? '右轴' : '左轴'}
                                  </button>
                                )}
                                <span className="text-[9.5px]" style={{ color: 'var(--text-tertiary)' }}>
                                  {fmtTrendCount(item.latestTotal, item.key)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </form>

        <div
          className="flex items-center justify-between gap-2 px-5 py-3.5 shrink-0 flex-wrap"
          style={{ borderTop: '1px solid var(--surface-hairline)' }}
        >
          <div className="flex items-center gap-1.5">
            {onDuplicate && (
              <ActionButton
                variant="secondary"
                size="xs"
                onClick={() => {
                  onDuplicate(instance.pluginId, instance.instanceId);
                  onClose();
                }}
              >
                <CopyPlus className="w-3 h-3" />
                再添加一张
              </ActionButton>
            )}
            {onRemove && (
              <ActionButton
                variant="danger"
                size="xs"
                onClick={() => {
                  onRemove(instance.instanceId);
                  onClose();
                }}
              >
                <Trash2 className="w-3 h-3" />
                移除此卡
              </ActionButton>
            )}
          </div>

          <div className="flex items-center gap-2">
            <ActionButton variant="secondary" size="sm" onClick={onClose}>
              取消
            </ActionButton>
            <ActionButton
              variant="primary"
              size="sm"
              disabled={saving}
              onClick={() => void handleSubmit({ preventDefault() {} } as React.FormEvent)}
            >
              {saving ? '保存中…' : '保存此卡配置'}
            </ActionButton>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Multi-Instance Plugin Library & Active Panel Cards Manager
 * Allows adding unlimited independent copies of ANY plugin onto the current panel!
 */
export const PluginManagerModal: React.FC<{
  open: boolean;
  onClose: () => void;
  panelName?: string;
  activeWidgets: WidgetInstanceRef[];
  instancesMap: Record<string, PluginInstanceState>;
  plugins: PluginStateSummary[];
  onAddInstance: (pluginId: string) => Promise<void>;
  onRemoveInstance: (instanceId: string) => Promise<void>;
  onConfigureInstance: (instance: PluginInstanceState) => void;
}> = ({
  open,
  onClose,
  panelName,
  activeWidgets,
  instancesMap,
  plugins,
  onAddInstance,
  onRemoveInstance,
  onConfigureInstance,
}) => {
  if (!open) return null;

  const countByPlugin = new Map<string, number>();
  for (const w of activeWidgets) {
    countByPlugin.set(w.pluginId, (countByPlugin.get(w.pluginId) ?? 0) + 1);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[3px] p-4" onClick={onClose}>
      <div
        className="glass-panel-elevated w-full max-w-2xl rounded-[28px] overflow-hidden flex flex-col max-h-[84vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-5 py-4 shrink-0"
          style={{ borderBottom: '1px solid var(--surface-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <Puzzle className="w-4 h-4 text-[#007AFF]" />
            <h2 className="text-sm font-semibold">
              「{panelName || '当前'}」面板组件与多开库
            </h2>
            <StatusPill label={`共 ${activeWidgets.length} 张卡片`} tone="live" />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto glass-scroll space-y-4">
          {/* Active instances on current panel */}
          {activeWidgets.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                当前面板已放置的卡片（每张均可独立设置或移除）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeWidgets.map((w) => {
                  const inst = instancesMap[w.instanceId];
                  const pluginDef = plugins.find((p) => p.manifest.id === w.pluginId);
                  const label = String(inst?.config?.cardTitle || pluginDef?.manifest.name || w.pluginId);
                  return (
                    <div
                      key={w.instanceId}
                      className="inline-flex items-center gap-1.5 rounded-full pl-2.5 pr-1.5 py-1 glass-subtle text-xs"
                    >
                      <PluginIcon
                        name={pluginDef?.manifest.icon || 'Puzzle'}
                        color={pluginDef?.manifest.accentColor}
                        className="w-3 h-3"
                      />
                      <span className="max-w-[140px] truncate font-medium">{label}</span>
                      {inst && (
                        <button
                          type="button"
                          title="独立设置"
                          onClick={() => {
                            onClose();
                            onConfigureInstance(inst);
                          }}
                          className="p-0.5 rounded-full hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <Settings2 className="w-3 h-3 opacity-70" />
                        </button>
                      )}
                      <button
                        type="button"
                        title="从此面板移除"
                        onClick={() => void onRemoveInstance(w.instanceId)}
                        className="p-0.5 rounded-full hover:text-[#FF3B30] cursor-pointer"
                      >
                        <X className="w-3 h-3 opacity-70" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Plugin Catalog: Repeatable Add */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              组件库（所有卡片均支持重复添加多张，彼此配置完全独立）
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {plugins.map((p) => {
                const count = countByPlugin.get(p.manifest.id) ?? 0;
                return (
                  <div key={p.manifest.id} className="rounded-2xl p-3 glass-subtle flex flex-col justify-between gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                          style={{ background: `${p.manifest.accentColor}20` }}
                        >
                          <PluginIcon name={p.manifest.icon} color={p.manifest.accentColor} className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold truncate">{p.manifest.name}</span>
                            {p.manifest.isExternal && <StatusPill label="外部" tone="success" />}
                          </div>
                          <div className="text-[10px]" style={{ color: 'var(--text-tertiary)' }}>
                            {count > 0 ? `当前面板已放 ${count} 张` : '未放置'}
                          </div>
                        </div>
                      </div>
                      <ActionButton variant="primary" onClick={() => void onAddInstance(p.manifest.id)}>
                        <Plus className="w-3 h-3" />
                        添加
                      </ActionButton>
                    </div>
                    <p className="text-[11px] leading-relaxed line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                      {p.manifest.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
