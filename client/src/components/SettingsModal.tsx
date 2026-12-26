import React, { useEffect, useState } from 'react';
import { Bell, Bot, CheckCircle2, Mail, Palette, Plus, Send, Server, Settings, Smartphone, Trash2, X } from 'lucide-react';
import type { GlobalSettings, NotificationChannel, ScreepsServerPreset } from '@shared/types';
import { api, requestSystemNotificationPermission } from '../services/api';
import { ActionButton, SegmentedControl, StatusPill } from '../sdk/ui';

export type SettingsTab = 'appearance' | 'screeps' | 'napcat' | 'notifications';

export const SettingsModal: React.FC<{
  open: boolean;
  initialTab?: SettingsTab;
  onClose: () => void;
  settings: GlobalSettings;
  onSave: (next: GlobalSettings) => Promise<void>;
  onToast: (title: string, body?: string) => void;
}> = ({ open, initialTab = 'appearance', onClose, settings, onSave, onToast }) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [draft, setDraft] = useState<GlobalSettings>(settings);
  const [napcatTestResult, setNapcatTestResult] = useState<string>('');
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [apiBaseInput, setApiBaseInput] = useState(() => localStorage.getItem('auradeck_api_base') || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      const cloned = structuredClone(settings);
      if (!cloned.screeps) cloned.screeps = { servers: [] };
      setDraft(cloned);
      setNapcatTestResult('');
      void api.getHealth().then((h) => setLanUrls(h.lanUrls ?? [])).catch(() => {});
    }
  }, [open, settings, initialTab]);

  if (!open) return null;

  const screepsServers = draft.screeps?.servers ?? [];

  const addScreepsServer = () => {
    const next: ScreepsServerPreset = {
      id: `screeps-${Date.now().toString(36)}`,
      name: screepsServers.length === 0 ? '官服 MMO' : `私服 #${screepsServers.length}`,
      serverType: screepsServers.length === 0 ? 'mmo' : 'private',
      serverUrl: screepsServers.length === 0 ? 'https://screeps.com' : 'http://127.0.0.1:21025',
      shard: screepsServers.length === 0 ? '' : 'shard0',
      authToken: '',
      accountEmail: '',
      accountPassword: '',
      defaultPlayer: '',
    };
    setDraft({
      ...draft,
      screeps: { servers: [...screepsServers, next] },
    });
  };

  const updateScreepsServer = (id: string, patch: Partial<ScreepsServerPreset>) => {
    setDraft({
      ...draft,
      screeps: {
        servers: screepsServers.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      },
    });
  };

  const removeScreepsServer = (id: string) => {
    setDraft({
      ...draft,
      screeps: {
        servers: screepsServers.filter((s) => s.id !== id),
      },
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (apiBaseInput.trim()) {
        localStorage.setItem('auradeck_api_base', apiBaseInput.trim());
      } else {
        localStorage.removeItem('auradeck_api_base');
      }
      await onSave(draft);
      onToast('系统设置已保存');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const toggleDefaultChannel = (ch: NotificationChannel) => {
    const set = new Set(draft.notifications.defaultChannels);
    if (set.has(ch)) set.delete(ch);
    else set.add(ch);
    setDraft({
      ...draft,
      notifications: { ...draft.notifications, defaultChannels: Array.from(set) },
    });
  };

  const testNapCat = async () => {
    await onSave(draft);
    const res = await api.getNapCatStatus();
    if (res.ok) {
      setNapcatTestResult(`连接成功：${res.data?.nickname ?? 'Bot'} (${res.data?.user_id ?? 'OK'})`);
    } else {
      setNapcatTestResult(`未连通：${res.error}`);
    }
  };

  const sendNapCatPing = async () => {
    await onSave(draft);
    const res = await api.sendNapCatTest('✨ AuraDeck 控制台测试消息：NapCat OneBot v11 接口已就绪！');
    setNapcatTestResult(res.ok ? `发送成功：${res.detail ?? 'OK'}` : `发送失败：${res.detail ?? res.error}`);
  };

  const testMultiNotify = async () => {
    await onSave(draft);
    const res = await api.sendNotification({
      title: 'AuraDeck 多渠道通知测试',
      body: '这是一条来自开放通知 API 的测试消息，已同步下发至所选通道。',
      level: 'success',
      sourcePlugin: 'system-settings',
      channels: draft.notifications.defaultChannels,
    });
    const summary = Object.entries(res.record.deliveryResults)
      .map(([k, v]) => `${k.toUpperCase()}: ${v.ok ? '成功' : v.detail}`)
      .join('\n');
    onToast('测试通知已触发', summary);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[3px] p-4" onClick={onClose}>
      <div
        className="glass-panel-elevated w-full max-w-xl rounded-[28px] overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid var(--surface-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-[#007AFF]" />
            <h2 className="text-sm font-semibold">控制台设置与开放接口</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3">
          <SegmentedControl<SettingsTab>
            value={tab}
            onChange={setTab}
            options={[
              { key: 'appearance', label: '外观与移动' },
              { key: 'screeps', label: 'Screeps 全局' },
              { key: 'napcat', label: 'NapCat QQ' },
              { key: 'notifications', label: '通知 & 邮件' },
            ]}
          />
        </div>

        <div className="p-5 overflow-y-auto glass-scroll space-y-4">
          {tab === 'appearance' && (
            <>
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Palette className="w-3.5 h-3.5 text-[#007AFF]" />
                  玻璃主题模式
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['light', 'dark', 'auto'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setDraft({ ...draft, appearance: { ...draft.appearance, theme: mode } })}
                      className={`rounded-2xl p-2.5 text-left glass-subtle cursor-pointer transition-all space-y-1.5 ${
                        draft.appearance.theme === mode ? 'ring-2 ring-[#007AFF]' : ''
                      }`}
                    >
                      <div
                        className={`h-7 rounded-xl border ${
                          mode === 'light'
                            ? 'bg-white/90 border-slate-200'
                            : mode === 'dark'
                              ? 'bg-[#121622] border-white/15'
                              : 'bg-gradient-to-r from-white via-slate-200 to-[#121622] border-slate-300/60'
                        }`}
                      />
                      <div className="text-xs font-medium text-center">
                        {mode === 'light' ? '白色模式' : mode === 'dark' ? '暗黑模式' : '跟随系统'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold">环境光壁纸</div>
                <div className="grid grid-cols-5 gap-2">
                  {(
                    [
                      ['aurora', '极光'],
                      ['sequoia', '红杉'],
                      ['mist', '极简雾'],
                      ['monterey', '暮光'],
                      ['midnight', '午夜'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDraft({ ...draft, appearance: { ...draft.appearance, wallpaper: key } })}
                      className={`rounded-2xl p-2 text-center cursor-pointer glass-subtle ${
                        draft.appearance.wallpaper === key ? 'ring-2 ring-[#007AFF]' : ''
                      }`}
                    >
                      <div className={`h-8 rounded-xl mb-1 wallpaper-${key}`} />
                      <span className="text-[11px] font-medium">{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl p-3.5 glass-subtle space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Smartphone className="w-3.5 h-3.5 text-[#34C759]" />
                  局域网访问 & 手机 APP (Capacitor)
                </div>
                {lanUrls.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      同局域网手机或电脑浏览器可直接访问：
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {lanUrls.map((u) => (
                        <code
                          key={u}
                          className="rounded-lg px-2 py-1 text-[11px] font-mono glass-subtle select-all"
                        >
                          {u}
                        </code>
                      ))}
                    </div>
                  </div>
                )}
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Web 端直接留空即可；打包为 Android / iOS App 后，在此填写上方局域网地址或公网后端地址。
                </p>
                <input
                  value={apiBaseInput}
                  onChange={(e) => setApiBaseInput(e.target.value)}
                  placeholder="留空默认同源 /api，移动端填 http://192.168.x.x:3880"
                  className="w-full rounded-xl px-3 py-2 text-xs glass-subtle outline-none"
                />
              </div>
            </>
          )}

          {tab === 'screeps' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 rounded-2xl p-3 glass-subtle">
                <div className="flex items-center gap-2 min-w-0">
                  <Server className="w-4 h-4 text-[#30B0C7] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">Screeps 全局服务器预设池</div>
                    <div className="text-[10.5px]" style={{ color: 'var(--text-tertiary)' }}>
                      在此统一配置多个官服/私服账号与 Token，所有 Screeps 卡片（资源/走势/GCL/战况）可直接下拉选用
                    </div>
                  </div>
                </div>
                <ActionButton variant="primary" size="xs" onClick={addScreepsServer}>
                  <Plus className="w-3 h-3" />
                  新增服务器
                </ActionButton>
              </div>

              {screepsServers.length === 0 ? (
                <div
                  className="rounded-2xl p-6 text-center glass-subtle text-xs space-y-2"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  <div>尚未配置全局 Screeps 服务器</div>
                  <ActionButton variant="primary" size="sm" onClick={addScreepsServer}>
                    <Plus className="w-3.5 h-3.5" />
                    添加第一个服务器
                  </ActionButton>
                </div>
              ) : (
                <div className="space-y-3">
                  {screepsServers.map((srv, idx) => (
                    <div key={srv.id} className="rounded-2xl p-3.5 glass-subtle space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-semibold truncate">
                            #{idx + 1} {srv.name || '未命名服务器'}
                          </span>
                          <StatusPill
                            label={srv.serverType === 'private' ? '私服' : '官服全Shard'}
                            tone={srv.serverType === 'private' ? 'warning' : 'live'}
                          />
                        </div>
                        <button
                          type="button"
                          title="删除此服务器预设"
                          onClick={() => removeScreepsServer(srv.id)}
                          className="p-1 rounded-full hover:text-[#FF3B30] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-0.5">
                          <label className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            服务器名称
                          </label>
                          <input
                            value={srv.name}
                            onChange={(e) => updateScreepsServer(srv.id, { name: e.target.value })}
                            placeholder="如 官服 MMO / 本地私服"
                            className="w-full rounded-xl px-2.5 py-1.5 text-xs glass-subtle outline-none"
                          />
                        </div>
                        <div className="space-y-0.5">
                          <label className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            服务器类型
                          </label>
                          <select
                            value={srv.serverType}
                            onChange={(e) =>
                              updateScreepsServer(srv.id, {
                                serverType: e.target.value === 'private' ? 'private' : 'mmo',
                                serverUrl:
                                  e.target.value === 'mmo' && !srv.serverUrl
                                    ? 'https://screeps.com'
                                    : srv.serverUrl,
                              })
                            }
                            className="w-full rounded-xl px-2.5 py-1.5 text-xs glass-subtle outline-none"
                          >
                            <option value="mmo">官服 (MMO · 自动全 Shard)</option>
                            <option value="private">私服 (Private Server)</option>
                          </select>
                        </div>

                        <div className="col-span-2 space-y-0.5">
                          <label className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            服务器地址
                          </label>
                          <input
                            value={srv.serverUrl}
                            onChange={(e) => updateScreepsServer(srv.id, { serverUrl: e.target.value })}
                            placeholder="官服 https://screeps.com 或 私服 http://ip:21025"
                            className="w-full rounded-xl px-2.5 py-1.5 text-xs glass-subtle outline-none"
                          />
                        </div>

                        <div className="space-y-0.5">
                          <label className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            默认监控玩家名 (可选)
                          </label>
                          <input
                            value={srv.defaultPlayer ?? ''}
                            onChange={(e) => updateScreepsServer(srv.id, { defaultPlayer: e.target.value })}
                            placeholder="如 E9C50"
                            className="w-full rounded-xl px-2.5 py-1.5 text-xs glass-subtle outline-none"
                          />
                        </div>

                        <div className="space-y-0.5">
                          <label className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Shard {srv.serverType === 'mmo' ? '(官服自动全服)' : '(私服必填)'}
                          </label>
                          <input
                            value={srv.shard}
                            onChange={(e) => updateScreepsServer(srv.id, { shard: e.target.value })}
                            placeholder={srv.serverType === 'mmo' ? '留空自动全 Shard' : 'shard0'}
                            className="w-full rounded-xl px-2.5 py-1.5 text-xs glass-subtle outline-none"
                          />
                        </div>

                        <div className="col-span-2 space-y-0.5">
                          <label className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Auth Token (优先使用)
                          </label>
                          <input
                            type="password"
                            value={srv.authToken}
                            onChange={(e) => updateScreepsServer(srv.id, { authToken: e.target.value })}
                            placeholder="填 Token，或在下方填账号密码"
                            className="w-full rounded-xl px-2.5 py-1.5 text-xs glass-subtle outline-none"
                          />
                        </div>

                        <div className="space-y-0.5">
                          <label className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            账号 / 邮箱 (无 Token 时)
                          </label>
                          <input
                            value={srv.accountEmail}
                            onChange={(e) => updateScreepsServer(srv.id, { accountEmail: e.target.value })}
                            placeholder="email@example.com"
                            className="w-full rounded-xl px-2.5 py-1.5 text-xs glass-subtle outline-none"
                          />
                        </div>
                        <div className="space-y-0.5">
                          <label className="text-[10.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            账号密码
                          </label>
                          <input
                            type="password"
                            value={srv.accountPassword}
                            onChange={(e) => updateScreepsServer(srv.id, { accountPassword: e.target.value })}
                            placeholder="密码"
                            className="w-full rounded-xl px-2.5 py-1.5 text-xs glass-subtle outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'napcat' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-2xl p-3 glass-subtle">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-[#007AFF]" />
                  <div>
                    <div className="text-xs font-semibold">启用 NapCat (OneBot v11) 开放接口</div>
                    <div className="text-[10.5px]" style={{ color: 'var(--text-tertiary)' }}>
                      所有插件均可通过 ctx.napcat 或 /api/napcat/* 发送消息与接收事件
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={draft.napcat.enabled}
                  onChange={(e) => setDraft({ ...draft, napcat: { ...draft.napcat, enabled: e.target.checked } })}
                  className="accent-[#007AFF] w-4 h-4 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium">NapCat HTTP 服务地址</label>
                  <input
                    value={draft.napcat.httpUrl}
                    onChange={(e) => setDraft({ ...draft, napcat: { ...draft.napcat, httpUrl: e.target.value } })}
                    placeholder="http://127.0.0.1:3000"
                    className="w-full rounded-xl px-3 py-2 text-xs glass-subtle outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium">Access Token (可选)</label>
                  <input
                    type="password"
                    value={draft.napcat.token}
                    onChange={(e) => setDraft({ ...draft, napcat: { ...draft.napcat, token: e.target.value } })}
                    placeholder="Bearer Token"
                    className="w-full rounded-xl px-3 py-2 text-xs glass-subtle outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium">默认接收私聊 QQ 号</label>
                  <input
                    value={draft.napcat.defaultUserId}
                    onChange={(e) => setDraft({ ...draft, napcat: { ...draft.napcat, defaultUserId: e.target.value } })}
                    placeholder="例如 123456789"
                    className="w-full rounded-xl px-3 py-2 text-xs glass-subtle outline-none tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium">默认接收通知 QQ 群号</label>
                  <input
                    value={draft.napcat.defaultGroupId}
                    onChange={(e) => setDraft({ ...draft, napcat: { ...draft.napcat, defaultGroupId: e.target.value } })}
                    placeholder="例如 987654321"
                    className="w-full rounded-xl px-3 py-2 text-xs glass-subtle outline-none tabular-nums"
                  />
                </div>
              </div>

              <div className="rounded-2xl p-3 glass-subtle text-[11px] space-y-1" style={{ color: 'var(--text-secondary)' }}>
                <div className="font-medium">NapCat 反向事件上报 Webhook 地址：</div>
                <code className="block font-mono text-[11px] select-all">
                  {window.location.origin}/api/napcat/webhook
                </code>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <ActionButton variant="secondary" size="sm" onClick={() => void testNapCat()}>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  探测连接状态
                </ActionButton>
                <ActionButton variant="primary" size="sm" onClick={() => void sendNapCatPing()}>
                  <Send className="w-3.5 h-3.5" />
                  发送测试 QQ 消息
                </ActionButton>
              </div>

              {napcatTestResult && (
                <div className="rounded-xl px-3 py-2 text-xs glass-subtle">{napcatTestResult}</div>
              )}
            </div>
          )}

          {tab === 'notifications' && (
            <div className="space-y-3.5">
              {/* Default channels */}
              <div className="rounded-2xl p-3.5 glass-subtle space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Bell className="w-3.5 h-3.5 text-[#007AFF]" />
                    默认通知分发渠道
                  </div>
                  <ActionButton
                    variant="secondary"
                    onClick={async () => {
                      const p = await requestSystemNotificationPermission();
                      onToast('系统通知权限', p === 'granted' ? '已授权电脑/手机系统推送' : `当前状态: ${p}`);
                    }}
                  >
                    授权系统通知
                  </ActionButton>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {(
                    [
                      ['system', '电脑/APP 系统通知'],
                      ['qq', 'QQ 机器人 (NapCat)'],
                      ['email', '电子邮件 (SMTP)'],
                    ] as const
                  ).map(([ch, label]) => {
                    const active = draft.notifications.defaultChannels.includes(ch);
                    return (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => toggleDefaultChannel(ch)}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium cursor-pointer transition-all ${
                          active
                            ? 'bg-[#007AFF] text-white'
                            : 'glass-subtle opacity-75 hover:opacity-100'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SMTP Email config */}
              <div className="rounded-2xl p-3.5 glass-subtle space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Mail className="w-3.5 h-3.5 text-[#5E5CE6]" />
                    SMTP 邮件通道配置
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.email.enabled}
                      onChange={(e) => setDraft({ ...draft, email: { ...draft.email, enabled: e.target.checked } })}
                      className="accent-[#007AFF] w-4 h-4"
                    />
                    启用邮件
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={draft.email.host}
                    onChange={(e) => setDraft({ ...draft, email: { ...draft.email, host: e.target.value } })}
                    placeholder="SMTP 主机 (如 smtp.qq.com)"
                    className="rounded-xl px-3 py-1.5 text-xs glass-subtle outline-none"
                  />
                  <input
                    type="number"
                    value={draft.email.port}
                    onChange={(e) => setDraft({ ...draft, email: { ...draft.email, port: Number(e.target.value) } })}
                    placeholder="端口 (465)"
                    className="rounded-xl px-3 py-1.5 text-xs glass-subtle outline-none tabular-nums"
                  />
                  <input
                    value={draft.email.user}
                    onChange={(e) => setDraft({ ...draft, email: { ...draft.email, user: e.target.value } })}
                    placeholder="发件邮箱账号"
                    className="rounded-xl px-3 py-1.5 text-xs glass-subtle outline-none"
                  />
                  <input
                    type="password"
                    value={draft.email.pass}
                    onChange={(e) => setDraft({ ...draft, email: { ...draft.email, pass: e.target.value } })}
                    placeholder="SMTP 授权码"
                    className="rounded-xl px-3 py-1.5 text-xs glass-subtle outline-none"
                  />
                  <input
                    value={draft.email.to}
                    onChange={(e) => setDraft({ ...draft, email: { ...draft.email, to: e.target.value } })}
                    placeholder="默认收件人邮箱"
                    className="col-span-2 rounded-xl px-3 py-1.5 text-xs glass-subtle outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between">
                <StatusPill label="POST /api/notifications/send" tone="neutral" />
                <ActionButton variant="primary" size="sm" onClick={() => void testMultiNotify()}>
                  <Send className="w-3.5 h-3.5" />
                  触发多渠道测试通知
                </ActionButton>
              </div>
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-3.5"
          style={{ borderTop: '1px solid var(--surface-hairline)' }}
        >
          <ActionButton variant="secondary" size="sm" onClick={onClose}>
            取消
          </ActionButton>
          <ActionButton variant="primary" size="sm" disabled={saving} onClick={() => void handleSave()}>
            {saving ? '保存中…' : '保存全部设置'}
          </ActionButton>
        </div>
      </div>
    </div>
  );
};
