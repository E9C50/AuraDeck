import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type {
  NotificationChannel,
  NotificationPayload,
  NotificationRecord,
} from '../../../shared/types.js';
import {
  clearNotifications,
  getGlobalSettings,
  insertNotification,
  listNotifications,
  markNotificationsRead,
} from '../core/db.js';
import { eventBus } from './eventBus.js';
import { napCatService } from './napcat.js';

/**
 * Multi-Channel Notification Hub
 * Channels:
 *  - system: Real-time SSE push -> Web Notification API / Capacitor Local Notification / In-App Glass Banner
 *  - qq:     NapCat OneBot v11 private/group message
 *  - email:  SMTP HTML email via nodemailer
 */
class NotificationService {
  private dedupeTimestamps = new Map<string, number>();

  async send(payload: NotificationPayload): Promise<NotificationRecord | null> {
    const now = Date.now();
    if (payload.dedupeKey) {
      const cooldown = payload.cooldownMs ?? 15 * 60 * 1000;
      const last = this.dedupeTimestamps.get(payload.dedupeKey);
      if (last && now - last < cooldown) {
        return null;
      }
      this.dedupeTimestamps.set(payload.dedupeKey, now);
    }

    const settings = getGlobalSettings();
    const level = payload.level ?? 'info';
    const sourcePlugin = payload.sourcePlugin ?? 'system';

    // Choose requested channels or fallback to configured default channels
    const requestedChannels: NotificationChannel[] =
      payload.channels && payload.channels.length > 0
        ? payload.channels
        : settings.notifications.defaultChannels.length > 0
          ? settings.notifications.defaultChannels
          : ['system'];

    const deliveryResults: Record<string, { ok: boolean; detail?: string }> = {};

    const record: NotificationRecord = {
      id: crypto.randomUUID(),
      title: payload.title,
      body: payload.body,
      level,
      sourcePlugin,
      channels: requestedChannels,
      deliveryResults,
      read: false,
      createdAt: now,
      metadata: payload.metadata,
    };

    const tasks = requestedChannels.map(async (channel) => {
      if (channel === 'system') {
        if (!settings.notifications.enabled) {
          deliveryResults.system = { ok: false, detail: '系统通知总开关已关闭' };
          return;
        }
        eventBus.broadcast('notification:new', record);
        deliveryResults.system = {
          ok: true,
          detail: `已推送至 ${eventBus.clientCount} 个在线终端`,
        };
      } else if (channel === 'qq') {
        const prefix = level === 'critical' ? '🚨 [紧急告警]' : level === 'warning' ? '⚠️ [提醒]' : '📌 [通知]';
        const text = `${prefix} ${payload.title}\n${payload.body}\n— AuraDeck (${sourcePlugin})`;
        const result = await napCatService.sendToDefaultTargets(text);
        deliveryResults.qq = result;
      } else if (channel === 'email') {
        deliveryResults.email = await this.sendEmail(payload.title, payload.body, level, sourcePlugin);
      }
    });

    await Promise.all(tasks);
    insertNotification(record);
    return record;
  }

  private async sendEmail(
    title: string,
    body: string,
    level: string,
    sourcePlugin: string
  ): Promise<{ ok: boolean; detail?: string }> {
    const cfg = getGlobalSettings().email;
    if (!cfg.enabled) {
      return { ok: false, detail: '邮件通知未启用' };
    }
    if (!cfg.host || !cfg.user || !cfg.pass || !cfg.to) {
      return { ok: false, detail: 'SMTP 发件配置不完整' };
    }

    try {
      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port || 465,
        secure: cfg.secure,
        auth: {
          user: cfg.user,
          pass: cfg.pass,
        },
        connectionTimeout: 8000,
      });

      const badgeColor =
        level === 'critical' ? '#FF3B30' : level === 'warning' ? '#FF9500' : level === 'success' ? '#34C759' : '#007AFF';

      await transporter.sendMail({
        from: cfg.from || cfg.user,
        to: cfg.to,
        subject: `[AuraDeck · ${level.toUpperCase()}] ${title}`,
        text: `${title}\n\n${body}\n\n来源插件: ${sourcePlugin}`,
        html: `
          <div style="font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',sans-serif;max-width:520px;margin:0 auto;padding:24px;border-radius:18px;background:#f7f8fa;border:1px solid #e5e7eb;">
            <div style="display:inline-block;padding:3px 10px;border-radius:999px;background:${badgeColor};color:#fff;font-size:12px;font-weight:600;margin-bottom:12px;">
              ${level.toUpperCase()} · ${sourcePlugin}
            </div>
            <h2 style="margin:0 0 10px;font-size:18px;color:#111827;">${this.escapeHtml(title)}</h2>
            <p style="margin:0;font-size:14px;line-height:1.6;color:#374151;white-space:pre-line;">${this.escapeHtml(body)}</p>
            <div style="margin-top:20px;padding-top:12px;border-top:1px solid #e5e7eb;font-size:12px;color:#9ca3af;">
              Sent by AuraDeck Notification Hub · ${new Date().toLocaleString('zh-CN')}
            </div>
          </div>
        `,
      });
      return { ok: true, detail: `邮件已发送至 ${cfg.to}` };
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  getHistory(limit = 50): NotificationRecord[] {
    return listNotifications(limit);
  }

  markRead(ids?: string[]): void {
    markNotificationsRead(ids);
  }

  clearAll(): void {
    clearNotifications();
  }
}

export const notificationService = new NotificationService();
