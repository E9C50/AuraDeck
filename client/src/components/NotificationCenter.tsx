import React from 'react';
import { Bell, CheckCheck, Mail, MessageSquare, MonitorSmartphone, Trash2, X } from 'lucide-react';
import type { NotificationRecord } from '@shared/types';
import { ActionButton, StatusPill } from '../sdk/ui';

export const NotificationCenter: React.FC<{
  open: boolean;
  onClose: () => void;
  notifications: NotificationRecord[];
  onMarkAllRead: () => void;
  onClearAll: () => void;
}> = ({ open, onClose, notifications, onMarkAllRead, onClearAll }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/20 backdrop-blur-[2px]" onClick={onClose}>
      <div
        className="glass-panel-elevated safe-top safe-bottom m-3 w-full max-w-md rounded-[28px] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid var(--surface-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#007AFF]" />
            <h2 className="text-sm font-semibold">通知中心</h2>
            <StatusPill label={`${notifications.length}`} />
          </div>
          <div className="flex items-center gap-1">
            <ActionButton variant="ghost" onClick={onMarkAllRead} title="全部标为已读">
              <CheckCheck className="w-3.5 h-3.5" />
            </ActionButton>
            <ActionButton variant="ghost" onClick={onClearAll} title="清空通知">
              <Trash2 className="w-3.5 h-3.5" />
            </ActionButton>
            <button
              type="button"
              onClick={onClose}
              className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto glass-scroll p-4 space-y-2.5">
          {notifications.length === 0 ? (
            <div className="py-16 text-center text-xs" style={{ color: 'var(--text-tertiary)' }}>
              暂无通知记录，各插件触发提醒或告警后将显示在此处
            </div>
          ) : (
            notifications.map((n) => {
              const tone =
                n.level === 'critical'
                  ? 'danger'
                  : n.level === 'warning'
                    ? 'warning'
                    : n.level === 'success'
                      ? 'success'
                      : 'neutral';
              return (
                <div
                  key={n.id}
                  className={`rounded-2xl p-3 glass-subtle space-y-1.5 ${!n.read ? 'ring-1 ring-[#007AFF]/35' : 'opacity-85'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold leading-snug">{n.title}</div>
                    <StatusPill label={n.sourcePlugin} tone={tone} />
                  </div>
                  <p className="text-[11.5px] leading-relaxed whitespace-pre-line" style={{ color: 'var(--text-secondary)' }}>
                    {n.body}
                  </p>
                  <div className="flex items-center justify-between pt-1 text-[10px]" style={{ color: 'var(--text-tertiary)' }}>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {Object.entries(n.deliveryResults ?? {}).map(([ch, res]) => (
                        <span
                          key={ch}
                          title={res.detail}
                          className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 ${
                            res.ok
                              ? 'bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158]'
                              : 'bg-[#FF9500]/14 text-[#B25000] dark:text-[#FF9F0A]'
                          }`}
                        >
                          {ch === 'qq' ? (
                            <MessageSquare className="w-2.5 h-2.5" />
                          ) : ch === 'email' ? (
                            <Mail className="w-2.5 h-2.5" />
                          ) : (
                            <MonitorSmartphone className="w-2.5 h-2.5" />
                          )}
                          {ch.toUpperCase()}
                        </span>
                      ))}
                    </div>
                    <span className="tabular-nums">
                      {new Date(n.createdAt).toLocaleTimeString('zh-CN', { hour12: false })}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export const ToastStack: React.FC<{
  toasts: Array<{ id: string; title: string; body?: string; level?: string }>;
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed top-18 right-4 z-50 flex flex-col gap-2 w-[320px] max-w-[calc(100vw-32px)] pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto glass-panel-elevated rounded-2xl px-3.5 py-2.5 flex items-start gap-2.5 ${
            t.level === 'critical' ? 'ring-2 ring-[#FF2D55]/65' : ''
          }`}
        >
          <div className="flex-1 min-w-0">
            <div className="text-xs font-semibold truncate">{t.title}</div>
            {t.body && (
              <div className="text-[11px] mt-0.5 line-clamp-2 whitespace-pre-line" style={{ color: 'var(--text-secondary)' }}>
                {t.body}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="p-0.5 rounded-full hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
