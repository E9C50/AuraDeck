import type { PluginConfigField } from '../../../shared/types.js';
import type { ServerPluginContext } from '../core/pluginEngine.js';

export interface SingleScreepsServerConfig {
  serverName: string;
  serverType: 'mmo' | 'private';
  serverUrl: string;
  shard: string;
  authToken: string;
  accountEmail: string;
  accountPassword: string;
}

export interface ScreepsRoomRef {
  room: string;
  shard: string;
}

/** Unified 10-minute auto-refresh interval for all Screeps monitors */
export const SCREEPS_POLL_INTERVAL_MS = 10 * 60_000;

/**
 * Collect ALL rooms across ALL shards returned by `/api/user/rooms`.
 * For MMO official server, never restricts to a single shard.
 */
export function collectAllShardRooms(
  roomsRes: { shards?: Record<string, string[]>; rooms?: string[] },
  srv: SingleScreepsServerConfig
): ScreepsRoomRef[] {
  const entries: ScreepsRoomRef[] = [];
  if (roomsRes.shards && Object.keys(roomsRes.shards).length > 0) {
    const shardNames = Object.keys(roomsRes.shards).sort();
    for (const sh of shardNames) {
      const list = roomsRes.shards[sh] ?? [];
      for (const rm of list) {
        entries.push({ room: rm, shard: sh });
      }
    }
  } else if (roomsRes.rooms) {
    const sh = srv.shard || 'shard0';
    for (const rm of roomsRes.rooms) {
      entries.push({ room: rm, shard: sh });
    }
  }
  return entries;
}

export const RCL_TOTALS: Record<number, number> = {
  1: 200,
  2: 45_000,
  3: 135_000,
  4: 405_000,
  5: 1_215_000,
  6: 3_645_000,
  7: 10_935_000,
  8: 0,
};

export function buildSingleServerConfigSchema(extraFields: PluginConfigField[]): PluginConfigField[] {
  return [
    {
      key: 'cardTitle',
      label: '自定义卡片标题 (可选)',
      type: 'text',
      placeholder: '如 官服 shard3 / 本地私服',
      defaultValue: '',
    },
    {
      key: 'serverName',
      label: '服务器名称',
      type: 'text',
      defaultValue: '官服 MMO',
    },
    {
      key: 'serverType',
      label: '服务器类型',
      type: 'select',
      options: [
        { label: '官服 (MMO)', value: 'mmo' },
        { label: '私服 (Private Server)', value: 'private' },
      ],
      defaultValue: 'mmo',
    },
    {
      key: 'serverUrl',
      label: '服务器地址',
      type: 'text',
      placeholder: '官服 https://screeps.com 或 私服 http://ip:21025',
      defaultValue: 'https://screeps.com',
    },
    {
      key: 'shard',
      label: 'Shard (官服自动拉取全 Shard，仅私服需要)',
      type: 'text',
      placeholder: '官服留空即可，私服通常 shard0',
      defaultValue: '',
    },
    {
      key: 'authToken',
      label: 'Auth Token (优先使用)',
      type: 'password',
      placeholder: '填 Token 或在下方填账号密码',
      defaultValue: '',
    },
    {
      key: 'accountEmail',
      label: '账号 / 邮箱 (无 Token 时自动登录)',
      type: 'text',
      placeholder: 'email@example.com 或私服用户名',
      defaultValue: '',
    },
    {
      key: 'accountPassword',
      label: '账号密码',
      type: 'password',
      defaultValue: '',
    },
    ...extraFields,
  ];
}

export function extractServerConfig(cfg: Record<string, unknown>): SingleScreepsServerConfig {
  const serverType = cfg.serverType === 'private' ? 'private' : 'mmo';
  return {
    serverName: String(cfg.serverName || '官服 MMO').trim(),
    serverType,
    serverUrl: String(cfg.serverUrl || 'https://screeps.com').trim().replace(/\/+$/, ''),
    shard: String(cfg.shard || (serverType === 'private' ? 'shard0' : '')).trim(),
    authToken: String(cfg.authToken || '').trim(),
    accountEmail: String(cfg.accountEmail || '').trim(),
    accountPassword: String(cfg.accountPassword || ''),
  };
}

export async function resolveScreepsAuth(
  ctx: ServerPluginContext,
  srv: SingleScreepsServerConfig
): Promise<{ token: string; headers: Record<string, string>; authStatus: string }> {
  if (srv.authToken) {
    return {
      token: srv.authToken,
      headers: { 'X-Token': srv.authToken, 'X-Username': srv.authToken },
      authStatus: 'Token 认证',
    };
  }
  if (srv.accountEmail && srv.accountPassword) {
    const cached = ctx.storage.get<{ token: string; expiresAt: number; key: string }>('auth_signin_cache');
    const key = `${srv.serverUrl}|${srv.accountEmail}`;
    if (cached && cached.key === key && cached.expiresAt > Date.now()) {
      return {
        token: cached.token,
        headers: { 'X-Token': cached.token, 'X-Username': cached.token },
        authStatus: '账密已登录',
      };
    }
    try {
      const res = await ctx.fetchJson<{ token?: string; error?: string }>(`${srv.serverUrl}/api/auth/signin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: srv.accountEmail, password: srv.accountPassword }),
        timeoutMs: 6000,
      });
      if (res.token) {
        ctx.storage.set('auth_signin_cache', {
          token: res.token,
          key,
          expiresAt: Date.now() + 25 * 60_000,
        });
        return {
          token: res.token,
          headers: { 'X-Token': res.token, 'X-Username': res.token },
          authStatus: '账密登录成功',
        };
      }
      return { token: '', headers: {}, authStatus: res.error || '登录失败' };
    } catch (err) {
      return {
        token: '',
        headers: {},
        authStatus: `登录失败: ${err instanceof Error ? err.message : '网络错误'}`,
      };
    }
  }
  return { token: '', headers: {}, authStatus: '公开模式' };
}

export function formatEtaHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '已满级';
  if (hours > 24 * 365) return '> 1 年';
  if (hours >= 48) {
    const days = Math.floor(hours / 24);
    const remH = Math.round(hours % 24);
    return `${days}天 ${remH}小时`;
  }
  if (hours >= 1) {
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    return `${h}小时 ${m}分`;
  }
  return `${Math.max(1, Math.round(hours * 60))} 分钟`;
}
