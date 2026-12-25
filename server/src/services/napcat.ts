import { EventEmitter } from 'node:events';
import { getGlobalSettings } from '../core/db.js';
import { eventBus } from './eventBus.js';

export interface OneBotMessageEvent {
  post_type: string;
  message_type?: 'private' | 'group';
  user_id?: number;
  group_id?: number;
  raw_message?: string;
  message?: unknown;
  sender?: { nickname?: string; card?: string; user_id?: number };
  time?: number;
}

export interface NapCatCallResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

/**
 * Open NapCat (OneBot v11) Bot Service
 * Exposed directly to plugins via `ctx.napcat` and REST `/api/napcat/*`
 */
class NapCatService {
  private emitter = new EventEmitter();
  private recentEvents: OneBotMessageEvent[] = [];

  private getConfig() {
    return getGlobalSettings().napcat;
  }

  async callApi<T = unknown>(action: string, params: Record<string, unknown> = {}): Promise<NapCatCallResult<T>> {
    const cfg = this.getConfig();
    if (!cfg.httpUrl) {
      return { ok: false, error: 'NapCat HTTP URL 未配置' };
    }

    const base = cfg.httpUrl.replace(/\/+$/, '');
    const url = `${base}/${action.replace(/^\/+/, '')}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (cfg.token) {
      headers['Authorization'] = `Bearer ${cfg.token}`;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
        signal: controller.signal,
      });
      const json = (await res.json()) as { status?: string; retcode?: number; data?: T; message?: string; wording?: string };
      if (!res.ok || (json.retcode !== undefined && json.retcode !== 0)) {
        return {
          ok: false,
          error: json.wording || json.message || `NapCat HTTP ${res.status} (retcode=${json.retcode})`,
        };
      }
      return { ok: true, data: json.data };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `无法连接 NapCat (${base}): ${msg}` };
    } finally {
      clearTimeout(timeout);
    }
  }

  async getStatus(): Promise<NapCatCallResult<{ online?: boolean; good?: boolean; nickname?: string; user_id?: number }>> {
    const cfg = this.getConfig();
    if (!cfg.enabled) {
      return { ok: false, error: 'NapCat 接口未启用' };
    }
    const login = await this.callApi<{ nickname?: string; user_id?: number }>('get_login_info');
    if (!login.ok) return login;
    const status = await this.callApi<{ online?: boolean; good?: boolean }>('get_status');
    return {
      ok: true,
      data: {
        online: status.data?.online ?? true,
        good: status.data?.good ?? true,
        nickname: login.data?.nickname,
        user_id: login.data?.user_id,
      },
    };
  }

  async getGroupList() {
    return this.callApi<Array<{ group_id: number; group_name: string; member_count?: number }>>('get_group_list');
  }

  async sendPrivateMessage(userId: string | number, message: string): Promise<NapCatCallResult> {
    const numId = Number(userId);
    if (!numId) return { ok: false, error: '无效的 QQ 号 (user_id)' };
    return this.callApi('send_private_msg', {
      user_id: numId,
      message,
    });
  }

  async sendGroupMessage(groupId: string | number, message: string): Promise<NapCatCallResult> {
    const numId = Number(groupId);
    if (!numId) return { ok: false, error: '无效的 QQ 群号 (group_id)' };
    return this.callApi('send_group_msg', {
      group_id: numId,
      message,
    });
  }

  async sendToDefaultTargets(message: string): Promise<{ ok: boolean; detail: string }> {
    const cfg = this.getConfig();
    if (!cfg.enabled) {
      return { ok: false, detail: 'NapCat 未启用（请在设置中开启并填写地址）' };
    }
    const targets: string[] = [];
    const errors: string[] = [];

    if (cfg.defaultUserId.trim()) {
      const r = await this.sendPrivateMessage(cfg.defaultUserId.trim(), message);
      if (r.ok) targets.push(`私聊(${cfg.defaultUserId.trim()})`);
      else errors.push(r.error ?? '私聊发送失败');
    }
    if (cfg.defaultGroupId.trim()) {
      const r = await this.sendGroupMessage(cfg.defaultGroupId.trim(), message);
      if (r.ok) targets.push(`群聊(${cfg.defaultGroupId.trim()})`);
      else errors.push(r.error ?? '群聊发送失败');
    }

    if (targets.length === 0 && errors.length === 0) {
      return { ok: false, detail: '未配置默认 QQ 号或群号' };
    }
    if (errors.length > 0 && targets.length === 0) {
      return { ok: false, detail: errors.join('; ') };
    }
    return {
      ok: true,
      detail: `已发送至 ${targets.join(' & ')}${errors.length ? ` (部分失败: ${errors.join('; ')})` : ''}`,
    };
  }

  handleIncomingWebhook(event: OneBotMessageEvent): void {
    this.recentEvents.unshift({ ...event, time: event.time ?? Math.floor(Date.now() / 1000) });
    if (this.recentEvents.length > 50) this.recentEvents.pop();
    this.emitter.emit('event', event);
    if (event.post_type === 'message') {
      this.emitter.emit('message', event);
      eventBus.broadcast('napcat:message', event);
    }
  }

  onMessage(handler: (event: OneBotMessageEvent) => void): () => void {
    this.emitter.on('message', handler);
    return () => this.emitter.off('message', handler);
  }

  getRecentEvents(): OneBotMessageEvent[] {
    return this.recentEvents;
  }
}

export const napCatService = new NapCatService();
