import type { ServerPluginDefinition } from '../core/pluginEngine.js';
import {
  buildSingleServerConfigSchema,
  collectAllShardRooms,
  extractServerConfig,
  formatEtaHours,
  RCL_TOTALS,
  resolveScreepsAuth,
  SCREEPS_POLL_INTERVAL_MS,
} from './screepsShared.js';

export interface ProgressTracker {
  level: number;
  current: number;
  total: number;
  remaining: number;
  percent: number;
  etaText: string;
  ratePerHour: number;
  source: 'live' | 'demo';
}

export interface RoomUpgradeEntry extends ProgressTracker {
  roomName: string;
  shard: string;
}

export interface ScreepsProgressData {
  serverName: string;
  serverType: 'mmo' | 'private';
  shard: string;
  shards: string[];
  authStatus: string;
  username: string;
  totalRooms: number;
  maxLevelRooms: number;
  gcl: ProgressTracker;
  gpl: ProgressTracker;
  upgradingRooms: RoomUpgradeEntry[];
}

function calcGcl(pts: number, ratePerHour: number, source: 'live' | 'demo'): ProgressTracker {
  const safe = Math.max(0, pts);
  const level = Math.floor(Math.pow(safe / 1_000_000, 1 / 2.4)) + 1;
  const base = Math.pow(level - 1, 2.4) * 1_000_000;
  const next = Math.pow(level, 2.4) * 1_000_000;
  const total = Math.max(1, Math.round(next - base));
  const current = Math.max(0, Math.round(safe - base));
  const remaining = Math.max(0, total - current);
  const rate = Math.max(1000, ratePerHour);
  return {
    level,
    current,
    total,
    remaining,
    percent: Math.min(100, Math.round((current / total) * 1000) / 10),
    ratePerHour: Math.round(rate),
    etaText: formatEtaHours(remaining / rate),
    source,
  };
}

function calcGpl(pts: number, ratePerHour: number, source: 'live' | 'demo'): ProgressTracker {
  const safe = Math.max(0, pts);
  const level = Math.floor(Math.sqrt(safe / 1000));
  const base = level * level * 1000;
  const next = (level + 1) * (level + 1) * 1000;
  const total = Math.max(1, Math.round(next - base));
  const current = Math.max(0, Math.round(safe - base));
  const remaining = Math.max(0, total - current);
  const rate = Math.max(10, ratePerHour);
  return {
    level,
    current,
    total,
    remaining,
    percent: Math.min(100, Math.round((current / total) * 1000) / 10),
    ratePerHour: Math.round(rate),
    etaText: formatEtaHours(remaining / rate),
    source,
  };
}

export const screepsProgressPlugin: ServerPluginDefinition<ScreepsProgressData> = {
  manifest: {
    id: 'screeps-progress',
    name: 'Screeps 升级与 GCL/GPL',
    description: '单服专用：自动扫描全 Shard 下所有未满 8 级房间的升级进度与耗时 ETA，以及总 GCL / GPL 进度倒计时（每 10 分钟自动刷新）',
    version: '2.0.0',
    author: 'AuraDeck Official',
    category: 'game',
    icon: 'Zap',
    accentColor: '#FF9500',
    defaultSize: { w: 12, h: 10, minW: 5, minH: 4 },
    pollIntervalMs: SCREEPS_POLL_INTERVAL_MS,
    configSchema: buildSingleServerConfigSchema([
      {
        key: 'myUsername',
        label: '监控玩家名 (留空且已配 Token 时自动读本人账号)',
        type: 'text',
        defaultValue: '',
        placeholder: '如 E9C50（留空则读 Token 账号）',
      },
    ]),
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<Record<string, unknown>>();
    const srv = extractServerConfig(cfg);
    const configuredUsername = String(cfg.myUsername || '').trim();

    const { token, headers, authStatus } = await resolveScreepsAuth(ctx, srv);
    const velocity = ctx.storage.get<Record<string, { val: number; ts: number; rate: number }>>('velocity') ?? {};

    const measureRate = (key: string, currentVal: number, fallback: number): number => {
      const prev = velocity[key];
      const now = Date.now();
      if (prev && now > prev.ts + 20_000 && currentVal > prev.val) {
        const hours = (now - prev.ts) / 3600_000;
        const measured = (currentVal - prev.val) / hours;
        const smooth = prev.rate > 0 ? prev.rate * 0.6 + measured * 0.4 : measured;
        velocity[key] = { val: currentVal, ts: now, rate: smooth };
        return smooth;
      }
      if (!prev) velocity[key] = { val: currentVal, ts: now, rate: fallback };
      return prev?.rate || fallback;
    };

    let gotLive = false;
    let scannedRoomsLive = false;
    let resolvedUser = configuredUsername || 'Tigga';
    let userId: string | undefined;
    let gcl = calcGcl(42_650_000, 48_000, 'demo');
    let gpl = calcGpl(38_400, 320, 'demo');

    try {
      let userObj: { _id?: string; username?: string; gcl?: number; power?: number } | undefined;
      if (token && (!configuredUsername || configuredUsername === 'Tigga')) {
        const me = await ctx.fetchJson<{ _id?: string; username?: string; gcl?: number; power?: number }>(
          `${srv.serverUrl}/api/auth/me`,
          { headers, timeoutMs: 5500 }
        );
        if (me._id) userObj = me;
      }
      if (!userObj) {
        const lookup = configuredUsername || 'Tigga';
        const found = await ctx.fetchJson<{ user?: { _id?: string; username?: string; gcl?: number; power?: number } }>(
          `${srv.serverUrl}/api/user/find?username=${encodeURIComponent(lookup)}`,
          { headers, timeoutMs: 5500 }
        );
        userObj = found.user;
      }
      if (userObj) {
        gotLive = true;
        userId = userObj._id;
        if (userObj.username) resolvedUser = userObj.username;
        const gclPts = Number(userObj.gcl ?? 0);
        const pwrPts = Number(userObj.power ?? 0);
        gcl = calcGcl(gclPts, measureRate('gcl', gclPts, 54_000), 'live');
        gpl = calcGpl(pwrPts, measureRate('gpl', pwrPts, 420), 'live');
      }
    } catch {
      // handled below
    }

    const upgradingRooms: RoomUpgradeEntry[] = [];
    let totalRooms = 0;
    let maxLevelRooms = 0;
    const shardSet = new Set<string>();

    if (userId && (token || srv.serverType === 'private')) {
      try {
        const roomsRes = await ctx.fetchJson<{ shards?: Record<string, string[]>; rooms?: string[] }>(
          `${srv.serverUrl}/api/user/rooms?id=${encodeURIComponent(userId)}`,
          { headers, timeoutMs: 5500 }
        );
        const allEntries = collectAllShardRooms(roomsRes, srv);
        totalRooms = allEntries.length;

        let okCount = 0;
        for (const entry of allEntries.slice(0, 48)) {
          shardSet.add(entry.shard);
          try {
            const shQ = srv.serverType === 'mmo' && entry.shard ? `&shard=${encodeURIComponent(entry.shard)}` : '';
            const objRes = await ctx.fetchJson<{
              objects?: Array<{ type?: string; level?: number; progress?: number; progressTotal?: number }>;
            }>(`${srv.serverUrl}/api/game/room-objects?room=${encodeURIComponent(entry.room)}${shQ}`, {
              headers,
              timeoutMs: 5000,
            });
            const ctrl = objRes.objects?.find((o) => o.type === 'controller');
            if (ctrl && typeof ctrl.level === 'number') {
              okCount++;
              const lvl = ctrl.level;
              if (lvl >= 8) {
                maxLevelRooms++;
              } else {
                const total = ctrl.progressTotal || RCL_TOTALS[lvl] || 1;
                const cur = Number(ctrl.progress ?? 0);
                const rem = Math.max(0, total - cur);
                const pct = Math.min(100, Math.round((cur / total) * 1000) / 10);
                const rate = measureRate(`room:${entry.shard}:${entry.room}`, cur, 15_400);
                upgradingRooms.push({
                  roomName: entry.room,
                  shard: entry.shard,
                  level: lvl,
                  current: cur,
                  total,
                  remaining: rem,
                  percent: pct,
                  ratePerHour: Math.round(rate),
                  etaText: formatEtaHours(rem / Math.max(500, rate)),
                  source: 'live',
                });
              }
            }
          } catch {
            // skip individual rate-limited room
          }
        }
        if (okCount > 0 || allEntries.length === 0) {
          scannedRoomsLive = true;
        }
      } catch {
        // preserve snapshot below if available
      }
    }

    ctx.storage.set('velocity', velocity);

    const snapKey = `${srv.serverUrl}|${resolvedUser.toLowerCase()}`;
    if (gotLive && scannedRoomsLive) {
      upgradingRooms.sort((a, b) => a.shard.localeCompare(b.shard) || b.level - a.level || b.percent - a.percent);
      const shards = Array.from(shardSet).sort();
      const liveData: ScreepsProgressData = {
        serverName: srv.serverName,
        serverType: srv.serverType,
        shard: srv.serverType === 'mmo' ? (shards.length > 1 ? `全服 ${shards.length} Shards` : shards[0] || '全服') : srv.shard || 'shard0',
        shards,
        authStatus,
        username: resolvedUser,
        totalRooms,
        maxLevelRooms,
        gcl,
        gpl,
        upgradingRooms,
      };
      ctx.storage.set('last_live_snapshot', { key: snapKey, data: liveData });
      return {
        mode: 'live',
        statusText: `${srv.serverName} · ${resolvedUser} · 升级中 ${upgradingRooms.length}/${totalRooms} 房`,
        data: liveData,
      };
    }

    // Preserve previous live snapshot if transient network/rate-limit failure occurred
    const prev = ctx.storage.get<{ key: string; data: ScreepsProgressData }>('last_live_snapshot');
    if (prev && prev.key === snapKey) {
      return {
        mode: 'live',
        statusText: `${srv.serverName} · ${prev.data.username} (短暂限流，保留上次实时数据)`,
        data: prev.data,
      };
    }

    // Demo fallback when no auth token / server unreachable
    const demoUpgrading: RoomUpgradeEntry[] = [
      {
        roomName: 'E39N5',
        shard: srv.shard || 'shard3',
        level: 6,
        current: 981_000,
        total: 3_645_000,
        remaining: 2_664_000,
        percent: 26.9,
        ratePerHour: 16_200,
        etaText: formatEtaHours(2_664_000 / 16_200),
        source: 'demo',
      },
    ];

    return {
      mode: gotLive ? 'hybrid' : 'demo',
      statusText: `${srv.serverName} · ${authStatus}`,
      data: {
        serverName: srv.serverName,
        serverType: srv.serverType,
        shard: srv.serverType === 'mmo' ? '全服' : srv.shard || 'shard0',
        shards: [srv.shard || 'shard3'],
        authStatus,
        username: resolvedUser,
        totalRooms: gotLive ? totalRooms : 4,
        maxLevelRooms: gotLive ? maxLevelRooms : 3,
        gcl,
        gpl,
        upgradingRooms: gotLive ? upgradingRooms : demoUpgrading,
      },
    };
  },
};
