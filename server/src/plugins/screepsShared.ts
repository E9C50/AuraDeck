import zlib from 'node:zlib';
import type { PluginConfigField, ScreepsServerPreset } from '../../../shared/types.js';
import { getGlobalSettings, type ScreepsTelemetryInput } from '../core/db.js';
import type { ServerPluginContext } from '../core/pluginEngine.js';

export interface SingleScreepsServerConfig {
  presetId?: string;
  serverName: string;
  serverType: 'mmo' | 'private';
  serverUrl: string;
  shard: string;
  authToken: string;
  accountEmail: string;
  accountPassword: string;
  defaultPlayer?: string;
}

export function listGlobalScreepsPresets(): ScreepsServerPreset[] {
  return getGlobalSettings().screeps?.servers ?? [];
}

export function findGlobalScreepsPreset(presetId?: string): ScreepsServerPreset | null {
  if (!presetId) return null;
  return listGlobalScreepsPresets().find((s) => s.id === presetId) ?? null;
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
      placeholder: '如 官服全服 / 本地私服',
      defaultValue: '',
    },
    {
      key: 'serverPresetId',
      label: 'Screeps 服务器 (优先使用全局预设)',
      type: 'screepsServer',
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
  const presetId = String(cfg.serverPresetId || '').trim();
  const preset = findGlobalScreepsPreset(presetId);
  if (preset) {
    const serverType = preset.serverType === 'private' ? 'private' : 'mmo';
    return {
      presetId: preset.id,
      serverName: String(preset.name || '官服 MMO').trim(),
      serverType,
      serverUrl: String(preset.serverUrl || 'https://screeps.com').trim().replace(/\/+$/, ''),
      shard: String(preset.shard || (serverType === 'private' ? 'shard0' : '')).trim(),
      authToken: String(preset.authToken || '').trim(),
      accountEmail: String(preset.accountEmail || '').trim(),
      accountPassword: String(preset.accountPassword || ''),
      defaultPlayer: String(preset.defaultPlayer || '').trim(),
    };
  }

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

export function decodeScreepsMemory(raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' && raw.startsWith('gz:')) {
    try {
      const buf = Buffer.from(raw.slice(3), 'base64');
      return JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
    } catch {
      return null;
    }
  }
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export interface ScreepsMeTelemetry {
  credits: number | null;
  totalCpuLimit: number | null;
  cpuShard: Record<string, number>;
}

/**
 * Fetch per-shard CPU used, CPU limit, Bucket (from Memory.stats.cpu) and account CR balance (from /api/auth/me).
 */
export async function fetchScreepsShardTelemetry(
  ctx: ServerPluginContext,
  srv: SingleScreepsServerConfig,
  headers: Record<string, string>,
  shards: string[],
  existingMe?: { username?: string; gcl?: number; power?: number; money?: number; cpu?: number; cpuShard?: Record<string, number> }
): Promise<{
  username: string | null;
  gcl: number | null;
  power: number | null;
  credits: number | null;
  totalCpuLimit: number | null;
  entries: ScreepsTelemetryInput[];
}> {
  let username: string | null = existingMe?.username ? String(existingMe.username) : null;
  let gcl: number | null =
    typeof existingMe?.gcl === 'number' && Number.isFinite(existingMe.gcl) ? existingMe.gcl : null;
  let power: number | null =
    typeof existingMe?.power === 'number' && Number.isFinite(existingMe.power) ? existingMe.power : null;
  let credits: number | null =
    typeof existingMe?.money === 'number' && Number.isFinite(existingMe.money) ? existingMe.money : null;
  let totalCpuLimit: number | null =
    typeof existingMe?.cpu === 'number' && Number.isFinite(existingMe.cpu) ? existingMe.cpu : null;
  let cpuShard: Record<string, number> = existingMe?.cpuShard ?? {};

  if (credits === null && Object.keys(headers).length > 0) {
    try {
      const me = await ctx.fetchJson<{
        username?: string;
        gcl?: number;
        power?: number;
        money?: number;
        cpu?: number;
        cpuShard?: Record<string, number>;
      }>(
        `${srv.serverUrl}/api/auth/me`,
        { headers, timeoutMs: 4500 }
      );
      if (me.username) username = String(me.username);
      if (typeof me.gcl === 'number' && Number.isFinite(me.gcl)) gcl = me.gcl;
      if (typeof me.power === 'number' && Number.isFinite(me.power)) power = me.power;
      if (typeof me.money === 'number' && Number.isFinite(me.money)) credits = me.money;
      if (typeof me.cpu === 'number' && Number.isFinite(me.cpu)) totalCpuLimit = me.cpu;
      if (me.cpuShard) cpuShard = me.cpuShard;
    } catch {
      // ignore
    }
  }

  const targetShards =
    shards.length > 0
      ? shards
      : Object.entries(cpuShard)
          .filter(([, limit]) => Number(limit) > 0)
          .map(([sh]) => sh)
          .sort();

  const entries: ScreepsTelemetryInput[] = [];
  if (Object.keys(headers).length > 0 || srv.serverType === 'private') {
    for (const sh of targetShards) {
      let cpuUsed: number | null = null;
      let cpuLimit: number | null =
        typeof cpuShard[sh] === 'number' && Number.isFinite(cpuShard[sh]) ? cpuShard[sh] : null;
      let bucket: number | null = null;

      try {
        const shQ = srv.serverType === 'mmo' && sh ? `&shard=${encodeURIComponent(sh)}` : '';
        const memRes = await ctx.fetchJson<{ ok?: number; data?: unknown }>(
          `${srv.serverUrl}/api/user/memory?path=stats.cpu${shQ}`,
          { headers, timeoutMs: 4500 }
        );
        const decoded = decodeScreepsMemory(memRes.data) as {
          used?: number;
          limit?: number;
          bucket?: number;
        } | null;
        if (decoded && typeof decoded === 'object') {
          if (typeof decoded.used === 'number' && Number.isFinite(decoded.used)) cpuUsed = decoded.used;
          if (typeof decoded.limit === 'number' && Number.isFinite(decoded.limit)) cpuLimit = decoded.limit;
          if (typeof decoded.bucket === 'number' && Number.isFinite(decoded.bucket)) bucket = Math.round(decoded.bucket);
        }
      } catch {
        // ignore shards without Memory.stats.cpu
      }

      if (
        cpuUsed !== null ||
        bucket !== null ||
        cpuLimit !== null ||
        credits !== null ||
        gcl !== null ||
        power !== null
      ) {
        entries.push({ shard: sh, cpuUsed, cpuLimit, bucket, credits, gclPoints: gcl, gplPoints: power });
      }
    }
  }

  return { username, gcl, power, credits, totalCpuLimit, entries };
}
