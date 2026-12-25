import React, { useEffect, useState } from 'react';
import { CopyPlus, Plus, Puzzle, Settings2, Trash2, X } from 'lucide-react';
import type { PluginInstanceState, PluginStateSummary, WidgetInstanceRef } from '@shared/types';
import { ActionButton, PluginIcon, StatusPill } from '../sdk/ui';

/**
 * Per-Card Independent Settings Modal
 * Every card instance stores its own isolated config (including custom card title, tokens, accounts, SSH nodes).
 */
export const PluginConfigModal: React.FC<{
  instance: PluginInstanceState | null;
  onClose: () => void;
  onSave: (pluginId: string, instanceId: string, config: Record<string, unknown>) => Promise<void>;
  onDuplicate?: (pluginId: string) => void;
  onRemove?: (instanceId: string) => void;
}> = ({ instance, onClose, onSave, onDuplicate, onRemove }) => {
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (instance) setForm({ ...instance.config });
  }, [instance]);

  if (!instance) return null;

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

          {fields.map((field) => (
            <div key={field.key} className="space-y-1">
              <label className="block text-xs font-medium">{field.label}</label>
              {field.type === 'boolean' ? (
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form[field.key])}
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
                  onDuplicate(instance.pluginId);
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
