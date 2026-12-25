import React, { useEffect, useState } from 'react';
import { Bell, Bot, CheckCircle2, Mail, Palette, Send, Settings, Smartphone, X } from 'lucide-react';
import type { GlobalSettings, NotificationChannel } from '@shared/types';
import { api, requestSystemNotificationPermission } from '../services/api';
import { ActionButton, SegmentedControl, StatusPill } from '../sdk/ui';

type SettingsTab = 'appearance' | 'napcat' | 'notifications';

export const SettingsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  settings: GlobalSettings;
  onSave: (next: GlobalSettings) => Promise<void>;
  onToast: (title: string, body?: string) => void;
}> = ({ open, onClose, settings, onSave, onToast }) => {
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [draft, setDraft] = useState<GlobalSettings>(settings);
  const [napcatTestResult, setNapcatTestResult] = useState<string>('');
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [apiBaseInput, setApiBaseInput] = useState(() => localStorage.getItem('auradeck_api_base') || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(structuredClone(settings));
      setNapcatTestResult('');
      void api.getHealth().then((h) => setLanUrls(h.lanUrls ?? [])).catch(() => {});
    }
  }, [open, settings]);

  if (!open) return null;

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
              { key: 'appearance', label: '外观与移动打包' },
              { key: 'napcat', label: 'NapCat QQ 机器人' },
              { key: 'notifications', label: '多渠道通知 & 邮件' },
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
