import {
  backfillTelemetryGclGpl,
  queryScreeps1hCpuAverages,
  recordScreepsTelemetrySnapshot,
} from '../core/db.js';
import { pluginEngine, type ServerPluginDefinition } from '../core/pluginEngine.js';
import {
  buildSingleServerConfigSchema,
  collectAllShardRooms,
  extractServerConfig,
  fetchScreepsShardTelemetry,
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
  sampleMinutes?: number;
  source: 'live' | 'demo';
}

interface VelocitySample {
  ts: number;
  val: number;
}

type VelocityHistoryMap = Record<string, VelocitySample[]>;

interface RollingRateResult {
  ratePerHour: number;
  spanMinutes: number;
  status: 'measured' | 'stalled' | 'measuring';
}

const VELOCITY_RETENTION_MS = 24 * 3600_000;
const VELOCITY_MIN_SPAN_MS = 45_000;
const VELOCITY_MIN_DEDUP_MS = 50_000;
const GCL_LOOKBACK_MS = 6 * 3600_000;
const ROOM_LOOKBACK_MS = 2 * 3600_000;

/**
 * Append a (ts, val) sample to the scoped rolling history and compute average growth per hour
 * over the recent lookback window. Automatically resets cleanly if value drops (e.g. room level-up).
 */
function recordAndMeasureRollingRate(
  historyMap: VelocityHistoryMap,
  scopedKey: string,
  currentVal: number,
  lookbackMs: number,
  now = Date.now()
): RollingRateResult {
  const cutoff = now - VELOCITY_RETENTION_MS;
  let series = (historyMap[scopedKey] ?? []).filter(
    (pt) => Number.isFinite(pt.ts) && Number.isFinite(pt.val) && pt.ts >= cutoff && pt.ts <= now
  );

  const last = series[series.length - 1];
  if (last && currentVal < last.val) {
    // Value decreased (e.g. controller leveled up and progress reset to 0) -> restart cleanly
    series = [{ ts: now, val: currentVal }];
  } else if (!last) {
    series = [{ ts: now, val: currentVal }];
  } else if (now - last.ts >= VELOCITY_MIN_DEDUP_MS) {
    series.push({ ts: now, val: currentVal });
  } else if (currentVal > last.val) {
    // Update the latest point in place if sampled rapidly
    series[series.length - 1] = { ts: now, val: currentVal };
  }

  if (series.length > 240) {
    series = series.slice(series.length - 240);
  }
  historyMap[scopedKey] = series;

  const latest = series[series.length - 1];
  const windowStart = now - lookbackMs;

  // Pick earliest sample inside the lookback window (or the oldest available if history < lookback)
  let anchor = series[0];
  for (const pt of series) {
    if (pt.ts >= windowStart) {
      anchor = pt;
      break;
    }
  }
  // If the first in-window sample is too close to latest, step back to the preceding sample if one exists
  if (latest.ts - anchor.ts < VELOCITY_MIN_SPAN_MS && series.length >= 2) {
    anchor = series[0];
  }

  const spanMs = latest.ts - anchor.ts;
  const spanMinutes = Math.round(spanMs / 60_000);
  if (spanMs < VELOCITY_MIN_SPAN_MS) {
    return { ratePerHour: 0, spanMinutes, status: 'measuring' };
  }

  const delta = latest.val - anchor.val;
  if (delta <= 0) {
    return { ratePerHour: 0, spanMinutes, status: 'stalled' };
  }

  const ratePerHour = delta / (spanMs / 3600_000);
  return { ratePerHour, spanMinutes, status: 'measured' };
}

function buildTrackerEta(remaining: number, rateInfo: RollingRateResult): { ratePerHour: number; etaText: string } {
  if (remaining <= 0) return { ratePerHour: Math.round(rateInfo.ratePerHour), etaText: '已满级' };
  if (rateInfo.status === 'measuring') return { ratePerHour: 0, etaText: '测速中…' };
  if (rateInfo.status === 'stalled' || rateInfo.ratePerHour <= 0) return { ratePerHour: 0, etaText: '暂无增长' };
  return {
    ratePerHour: Math.round(rateInfo.ratePerHour),
    etaText: formatEtaHours(remaining / rateInfo.ratePerHour),
  };
}

export interface RoomUpgradeEntry extends ProgressTracker {
  roomName: string;
  shard: string;
}

export interface ShardTelemetryEntry {
  shard: string;
  bucket: number | null;
  cpuUsed: number | null;
  cpuAvg1h: number | null;
  cpuLimit: number | null;
  samples1h: number;
}

export interface ScreepsProgressData {
  serverName: string;
  serverType: 'mmo' | 'private';
  shard: string;
  shards: string[];
  authStatus: string;
  username: string;
  credits: number | null;
  totalCpuLimit: number | null;
  shardStats: ShardTelemetryEntry[];
  totalRooms: number;
  maxLevelRooms: number;
  gcl: ProgressTracker;
  gpl: ProgressTracker;
  upgradingRooms: RoomUpgradeEntry[];
}

function calcGcl(pts: number, rateInfo: RollingRateResult, source: 'live' | 'demo'): ProgressTracker {
  const safe = Math.max(0, pts);
  const level = Math.floor(Math.pow(safe / 1_000_000, 1 / 2.4)) + 1;
  const base = Math.pow(level - 1, 2.4) * 1_000_000;
  const next = Math.pow(level, 2.4) * 1_000_000;
  const total = Math.max(1, Math.round(next - base));
  const current = Math.max(0, Math.round(safe - base));
  const remaining = Math.max(0, total - current);
  const { ratePerHour, etaText } = buildTrackerEta(remaining, rateInfo);
  return {
    level,
    current,
    total,
    remaining,
    percent: Math.min(100, Math.round((current / total) * 1000) / 10),
    ratePerHour,
    sampleMinutes: rateInfo.spanMinutes,
    etaText,
    source,
  };
}

function calcGpl(pts: number, rateInfo: RollingRateResult, source: 'live' | 'demo'): ProgressTracker {
  const safe = Math.max(0, pts);
  const level = Math.floor(Math.sqrt(safe / 1000));
  const base = level * level * 1000;
  const next = (level + 1) * (level + 1) * 1000;
  const total = Math.max(1, Math.round(next - base));
  const current = Math.max(0, Math.round(safe - base));
  const remaining = Math.max(0, total - current);
  const { ratePerHour, etaText } = buildTrackerEta(remaining, rateInfo);
  return {
    level,
    current,
    total,
    remaining,
    percent: Math.min(100, Math.round((current / total) * 1000) / 10),
    ratePerHour,
    sampleMinutes: rateInfo.spanMinutes,
    etaText,
    source,
  };
}

const telemetryTimers = new Map<string, NodeJS.Timeout>();
const warmupTimers = new Map<string, NodeJS.Timeout>();

export const screepsProgressPlugin: ServerPluginDefinition<ScreepsProgressData> = {
  manifest: {
    id: 'screeps-progress',
    name: 'Screeps 升级与 GCL/GPL',
    description: '单服专用：展示 GCL/GPL 进度、CR 余额、各 Shard Bucket 与过去 1 小时平均 CPU，以及全 Shard 未满 8 级房间列表',
    version: '2.2.0',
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

  init(ctx) {
    // One-time safe backfill of recent GCL/GPL points from velocity_history_v2 into screeps_telemetry_history
    try {
      const historyMap = ctx.storage.get<VelocityHistoryMap>('velocity_history_v2') ?? {};
      const byTarget = new Map<string, { serverUrl: string; player: string; byTs: Map<number, { ts: number; gcl?: number; gpl?: number }> }>();
      for (const [k, list] of Object.entries(historyMap)) {
        const parts = k.split('|');
        if (parts.length !== 3) continue;
        const [serverUrl, player, metric] = parts;
        if (metric !== 'gcl' && metric !== 'gpl') continue;
        const tKey = `${serverUrl}|${player}`;
        let group = byTarget.get(tKey);
        if (!group) {
          group = { serverUrl, player, byTs: new Map() };
          byTarget.set(tKey, group);
        }
        for (const pt of list) {
          const entry = group.byTs.get(pt.ts) ?? { ts: pt.ts };
          if (metric === 'gcl') entry.gcl = pt.val;
          else entry.gpl = pt.val;
          group.byTs.set(pt.ts, entry);
        }
      }
      for (const g of byTarget.values()) {
        backfillTelemetryGclGpl(g.serverUrl, g.player, Array.from(g.byTs.values()));
      }
    } catch {
      // ignore backfill errors
    }

    // Lightweight 2-minute CPU/Bucket/CR/GCL/GPL telemetry sampler so past-1h average CPU & rate curves stay accurate
    // (~3 tiny 60-byte requests every 2 minutes, well inside Screeps' 60 req/min limit)
    const existing = telemetryTimers.get(ctx.instanceId);
    if (existing) clearInterval(existing);
    const timer = setInterval(async () => {
      try {
        const cfg = ctx.getConfig<Record<string, unknown>>();
        const srv = extractServerConfig(cfg);
        const { token, headers } = await resolveScreepsAuth(ctx, srv);
        if (!token && srv.serverType !== 'private') return;
        const lastSnap = ctx.storage.get<{ key: string; data: ScreepsProgressData }>('last_live_snapshot');
        const player = lastSnap?.data?.username || String(cfg.myUsername || srv.defaultPlayer || '').trim();
        const shards = lastSnap?.data?.shards ?? [];
        if (!player || shards.length === 0) return;

        const tel = await fetchScreepsShardTelemetry(ctx, srv, headers, shards);
        const now = Date.now();
        let shouldRefreshProgress = false;
        if (tel.gcl !== null || tel.power !== null) {
          const sameUser = !tel.username || tel.username.toLowerCase() === player.toLowerCase();
          if (sameUser) {
            const historyMap = ctx.storage.get<VelocityHistoryMap>('velocity_history_v2') ?? {};
            const prefix = `${srv.serverUrl}|${player.toLowerCase()}`;
            if (tel.gcl !== null) {
              const r = recordAndMeasureRollingRate(historyMap, `${prefix}|gcl`, tel.gcl, GCL_LOOKBACK_MS, now);
              if (r.status !== 'measuring' && lastSnap?.data?.gcl?.etaText === '测速中…') {
                shouldRefreshProgress = true;
              }
            }
            if (tel.power !== null) {
              const r = recordAndMeasureRollingRate(historyMap, `${prefix}|gpl`, tel.power, GCL_LOOKBACK_MS, now);
              if (r.status !== 'measuring' && lastSnap?.data?.gpl?.etaText === '测速中…') {
                shouldRefreshProgress = true;
              }
            }
            ctx.storage.set('velocity_history_v2', historyMap);
          }
        }
        if (tel.entries.length > 0) {
          recordScreepsTelemetrySnapshot(srv.serverUrl, player, now, tel.entries);
          // Refresh trend card quietly when new CPU/Bucket/CR telemetry arrives
          void pluginEngine.refreshPluginInstances('screeps-resource-trend');
        }
        if (shouldRefreshProgress) {
          void pluginEngine.refreshPluginInstances('screeps-progress');
        }
      } catch {
        // ignore transient telemetry errors
      }
    }, 2 * 60_000);
    telemetryTimers.set(ctx.instanceId, timer);
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<Record<string, unknown>>();
    const srv = extractServerConfig(cfg);
    const configuredUsername = String(cfg.myUsername || srv.defaultPlayer || '').trim();

    const { token, headers, authStatus } = await resolveScreepsAuth(ctx, srv);
    const historyMap = ctx.storage.get<VelocityHistoryMap>('velocity_history_v2') ?? {};
    const now = Date.now();

    let gotLive = false;
    let scannedRoomsLive = false;
    let resolvedUser = configuredUsername || 'Tigga';
    let userId: string | undefined;
    let liveGclPts: number | null = null;
    let liveGplPts: number | null = null;
    let gcl = calcGcl(42_650_000, { ratePerHour: 48_000, spanMinutes: 60, status: 'measured' }, 'demo');
    let gpl = calcGpl(38_400, { ratePerHour: 320, spanMinutes: 60, status: 'measured' }, 'demo');
    let needsWarmup = false;
    interface ScreepsUserPayload {
      _id?: string;
      username?: string;
      gcl?: number;
      power?: number;
      money?: number;
      cpu?: number;
      cpuShard?: Record<string, number>;
    }
    let meObj: ScreepsUserPayload | undefined;

    try {
      let userObj: ScreepsUserPayload | undefined;
      if (token && (!configuredUsername || configuredUsername === 'Tigga')) {
        const me = await ctx.fetchJson<ScreepsUserPayload>(`${srv.serverUrl}/api/auth/me`, {
          headers,
          timeoutMs: 5500,
        });
        if (me._id) {
          userObj = me;
          meObj = me;
        }
      }
      if (!userObj) {
        const lookup = configuredUsername || 'Tigga';
        const found = await ctx.fetchJson<{ user?: ScreepsUserPayload }>(
          `${srv.serverUrl}/api/user/find?username=${encodeURIComponent(lookup)}`,
          { headers, timeoutMs: 5500 }
        );
        userObj = found.user;
      }
      // If token is present and user explicitly matched their own username, also fetch /api/auth/me for CR & cpuShard
      if (token && !meObj) {
        try {
          const me = await ctx.fetchJson<ScreepsUserPayload>(`${srv.serverUrl}/api/auth/me`, {
            headers,
            timeoutMs: 4500,
          });
          if (me._id && (!userObj?.username || me.username?.toLowerCase() === userObj.username.toLowerCase())) {
            meObj = me;
          }
        } catch {
          // ignore
        }
      }

      if (userObj) {
        gotLive = true;
        userId = userObj._id;
        if (userObj.username) resolvedUser = userObj.username;
        const gclPts = Number(userObj.gcl ?? 0);
        const pwrPts = Number(userObj.power ?? 0);
        liveGclPts = Number.isFinite(gclPts) ? gclPts : null;
        liveGplPts = Number.isFinite(pwrPts) ? pwrPts : null;
        const scopePrefix = `${srv.serverUrl}|${resolvedUser.toLowerCase()}`;
        const gclRate = recordAndMeasureRollingRate(historyMap, `${scopePrefix}|gcl`, gclPts, GCL_LOOKBACK_MS, now);
        const gplRate = recordAndMeasureRollingRate(historyMap, `${scopePrefix}|gpl`, pwrPts, GCL_LOOKBACK_MS, now);
        if (gclRate.status === 'measuring' || gplRate.status === 'measuring') {
          needsWarmup = true;
        }
        gcl = calcGcl(gclPts, gclRate, 'live');
        gpl = calcGpl(pwrPts, gplRate, 'live');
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
                const scopePrefix = `${srv.serverUrl}|${resolvedUser.toLowerCase()}`;
                const roomRate = recordAndMeasureRollingRate(
                  historyMap,
                  `${scopePrefix}|room:${entry.shard}:${entry.room}`,
                  cur,
                  ROOM_LOOKBACK_MS,
                  now
                );
                if (roomRate.status === 'measuring') needsWarmup = true;
                const { ratePerHour, etaText } = buildTrackerEta(rem, roomRate);
                upgradingRooms.push({
                  roomName: entry.room,
                  shard: entry.shard,
                  level: lvl,
                  current: cur,
                  total,
                  remaining: rem,
                  percent: pct,
                  ratePerHour,
                  sampleMinutes: roomRate.spanMinutes,
                  etaText,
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

    ctx.storage.set('velocity_history_v2', historyMap);

    // If freshly started with only 1 sample, schedule a one-shot follow-up refresh ~65s later
    // so real growth rate & ETA appear within ~1 minute instead of waiting 10 minutes
    if (gotLive && needsWarmup && !warmupTimers.has(ctx.instanceId)) {
      const t = setTimeout(() => {
        warmupTimers.delete(ctx.instanceId);
        void pluginEngine.refreshPluginInstances('screeps-progress');
      }, 65_000);
      warmupTimers.set(ctx.instanceId, t);
    }

    const shards = Array.from(shardSet).sort();
    let credits: number | null = typeof meObj?.money === 'number' ? meObj.money : null;
    let totalCpuLimit: number | null = typeof meObj?.cpu === 'number' ? meObj.cpu : null;
    const shardStats: ShardTelemetryEntry[] = [];

    if (gotLive && (token || srv.serverType === 'private')) {
      try {
        const mergedMe = {
          ...(meObj ?? {}),
          username: resolvedUser,
          gcl: liveGclPts ?? meObj?.gcl,
          power: liveGplPts ?? meObj?.power,
        };
        const tel = await fetchScreepsShardTelemetry(ctx, srv, headers, shards, mergedMe);
        if (tel.credits !== null) credits = tel.credits;
        if (tel.totalCpuLimit !== null) totalCpuLimit = tel.totalCpuLimit;
        if (tel.entries.length > 0) {
          recordScreepsTelemetrySnapshot(srv.serverUrl, resolvedUser, Date.now(), tel.entries);
          void pluginEngine.refreshPluginInstances('screeps-resource-trend');
        } else if (liveGclPts !== null || liveGplPts !== null || credits !== null) {
          recordScreepsTelemetrySnapshot(srv.serverUrl, resolvedUser, Date.now(), [
            {
              shard: shards[0] || srv.shard || 'shard0',
              cpuUsed: null,
              cpuLimit: null,
              bucket: null,
              credits,
              gclPoints: liveGclPts,
              gplPoints: liveGplPts,
            },
          ]);
          void pluginEngine.refreshPluginInstances('screeps-resource-trend');
        }
        const avgMap = queryScreeps1hCpuAverages(srv.serverUrl, resolvedUser);
        for (const e of tel.entries) {
          const avg = avgMap[e.shard];
          shardStats.push({
            shard: e.shard,
            bucket: e.bucket,
            cpuUsed: e.cpuUsed !== null ? Math.round(e.cpuUsed * 100) / 100 : null,
            cpuAvg1h: avg ? avg.avgCpu : e.cpuUsed !== null ? Math.round(e.cpuUsed * 100) / 100 : null,
            cpuLimit: e.cpuLimit,
            samples1h: avg?.samples ?? (e.cpuUsed !== null ? 1 : 0),
          });
        }
      } catch {
        // ignore telemetry errors
      }
    }

    const snapKey = `${srv.serverUrl}|${resolvedUser.toLowerCase()}`;
    if (gotLive && scannedRoomsLive) {
      upgradingRooms.sort((a, b) => a.shard.localeCompare(b.shard) || b.level - a.level || b.percent - a.percent);
      const liveData: ScreepsProgressData = {
        serverName: srv.serverName,
        serverType: srv.serverType,
        shard: srv.serverType === 'mmo' ? (shards.length > 1 ? `全服 ${shards.length} Shards` : shards[0] || '全服') : srv.shard || 'shard0',
        shards,
        authStatus,
        username: resolvedUser,
        credits,
        totalCpuLimit,
        shardStats,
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

    const prev = ctx.storage.get<{ key: string; data: ScreepsProgressData }>('last_live_snapshot');
    if (prev && prev.key === snapKey) {
      return {
        mode: 'live',
        statusText: `${srv.serverName} · ${prev.data.username} (短暂限流，保留上次实时数据)`,
        data: prev.data,
      };
    }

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
        shards: shards.length > 0 ? shards : [srv.shard || 'shard3'],
        authStatus,
        username: resolvedUser,
        credits,
        totalCpuLimit,
        shardStats,
        totalRooms: gotLive ? totalRooms : 4,
        maxLevelRooms: gotLive ? maxLevelRooms : 3,
        gcl,
        gpl,
        upgradingRooms: gotLive ? upgradingRooms : demoUpgrading,
      },
    };
  },
};
