import {
  recordScreepsResourceSnapshot,
  recordScreepsTelemetrySnapshot,
  type ScreepsShardSnapshotInput,
} from '../core/db.js';
import { pluginEngine, type ServerPluginDefinition } from '../core/pluginEngine.js';
import {
  buildSingleServerConfigSchema,
  collectAllShardRooms,
  extractServerConfig,
  fetchScreepsShardTelemetry,
  RCL_TOTALS,
  resolveScreepsAuth,
  SCREEPS_POLL_INTERVAL_MS,
} from './screepsShared.js';

export interface RoomResourceEntry {
  roomName: string;
  shard: string;
  rcl: number;
  rclPercent: number;
  storageUsed: number;
  storageCapacity: number;
  storagePercent: number;
  terminalUsed: number;
  terminalCapacity: number;
  terminalPercent: number;
  nukerReady: boolean | null; // true=ready, false=charging, null=none
  totalEnergy: number;
  resources: Record<string, number>;
}

export interface ScreepsResourcesData {
  serverName: string;
  serverType: 'mmo' | 'private';
  shard: string;
  authStatus: string;
  player: string;
  totalRooms: number;
  scannedRooms: number;
  totalStorageUsed: number;
  totalStorageCapacity: number;
  totals: Record<string, number>;
  rooms: RoomResourceEntry[];
}

function buildDemoResources(
  serverName: string,
  serverType: 'mmo' | 'private',
  shard: string,
  authStatus: string,
  player: string
): ScreepsResourcesData {
  const rooms: RoomResourceEntry[] = [
    {
      roomName: 'E38N6',
      shard,
      rcl: 8,
      rclPercent: 100,
      storageUsed: 710_500,
      storageCapacity: 1_000_000,
      storagePercent: 71.1,
      terminalUsed: 50_000,
      terminalCapacity: 300_000,
      terminalPercent: 16.7,
      nukerReady: true,
      totalEnergy: 220_640,
      resources: {
        energy: 220_640, G: 80_240, ops: 335_020, power: 0,
        X: 93_060, O: 86_940, H: 88_750, U: 315_580, L: 328_710, K: 359_370, Z: 304_750,
        XGH2O: 146_780, GH2O: 22_960, GH: 20_000,
        XGHO2: 178_900, GHO2: 20_480, GO: 145_930,
        XLH2O: 566_400, LH2O: 12_260, LH: 19_470,
        XLHO2: 181_460, LHO2: 17_520, LO: 20_000,
        XKH2O: 183_210, KH2O: 20_000, KH: 23_000,
        XKHO2: 179_420, KHO2: 22_440, KO: 123_160,
        XUH2O: 179_940, UH2O: 16_920, UH: 20_000,
        XUHO2: 179_240, UHO2: 22_160, UO: 20_000,
        XZH2O: 176_070, ZH2O: 24_250, ZH: 20_000,
        XZHO2: 405_640, ZHO2: 16_260, ZO: 20_000,
      },
    },
    {
      roomName: 'E34N3',
      shard,
      rcl: 8,
      rclPercent: 100,
      storageUsed: 849_680,
      storageCapacity: 1_000_000,
      storagePercent: 85.0,
      terminalUsed: 50_000,
      terminalCapacity: 300_000,
      terminalPercent: 16.7,
      nukerReady: true,
      totalEnergy: 286_840,
      resources: {
        energy: 286_840, G: 10_010, ops: 5_000, power: 0,
        X: 18_000, O: 17_200, H: 17_200, U: 15_380, L: 16_240, K: 15_000, Z: 15_070,
        XGH2O: 24_820, GH2O: 10_000, GH: 13_000,
        XGHO2: 30_000, GHO2: 10_000, GO: 10_570,
        XLH2O: 30_000, LH2O: 11_520, LH: 10_000,
        XLHO2: 30_440, LHO2: 10_510, LO: 10_000,
        XKH2O: 30_000, KH2O: 10_000, KH: 10_000,
        XKHO2: 31_040, KHO2: 11_000, KO: 10_200,
        XUH2O: 31_110, UH2O: 11_900, UH: 10_000,
        XUHO2: 30_000, UHO2: 10_000, UO: 10_020,
        XZH2O: 30_840, ZH2O: 10_000, ZH: 10_000,
        XZHO2: 30_000, ZHO2: 11_700, ZO: 10_000,
      },
    },
    {
      roomName: 'E35N1',
      shard,
      rcl: 8,
      rclPercent: 100,
      storageUsed: 782_820,
      storageCapacity: 1_000_000,
      storagePercent: 78.3,
      terminalUsed: 50_000,
      terminalCapacity: 300_000,
      terminalPercent: 16.7,
      nukerReady: true,
      totalEnergy: 228_200,
      resources: {
        energy: 228_200, G: 10_000, ops: 5_000, power: 6_740,
        X: 18_000, O: 15_000, H: 15_000, U: 15_000, L: 15_850, K: 15_460, Z: 15_110,
        XGH2O: 24_380, GH2O: 11_480, GH: 11_520,
        XGHO2: 30_450, GHO2: 10_000, GO: 10_570,
        XLH2O: 30_000, LH2O: 10_400, LH: 10_000,
        XLHO2: 30_280, LHO2: 9_150, LO: 10_000,
        XKH2O: 30_000, KH2O: 10_000, KH: 10_510,
        XKHO2: 31_290, KHO2: 10_000, KO: 10_000,
        XUH2O: 30_000, UH2O: 9_160, UH: 10_000,
        XUHO2: 30_000, UHO2: 10_000, UO: 10_000,
        XZH2O: 30_000, ZH2O: 10_000, ZH: 10_160,
        XZHO2: 30_000, ZHO2: 8_660, ZO: 10_000,
      },
    },
    {
      roomName: 'E39N5',
      shard,
      rcl: 6,
      rclPercent: 26.9,
      storageUsed: 106_040,
      storageCapacity: 1_000_000,
      storagePercent: 10.6,
      terminalUsed: 0,
      terminalCapacity: 300_000,
      terminalPercent: 0,
      nukerReady: null,
      totalEnergy: 106_040,
      resources: { energy: 106_040 },
    },
  ];

  const totals: Record<string, number> = {};
  let totalStorageUsed = 0;
  let totalStorageCapacity = 0;
  for (const r of rooms) {
    totalStorageUsed += r.storageUsed + r.terminalUsed;
    totalStorageCapacity += r.storageCapacity + r.terminalCapacity;
    for (const [res, amt] of Object.entries(r.resources)) {
      totals[res] = (totals[res] ?? 0) + amt;
    }
  }
  return {
    serverName,
    serverType,
    shard,
    authStatus,
    player,
    totalRooms: rooms.length,
    scannedRooms: rooms.length,
    totalStorageUsed,
    totalStorageCapacity,
    totals,
    rooms,
  };
}

export const screepsResourcesPlugin: ServerPluginDefinition<ScreepsResourcesData> = {
  manifest: {
    id: 'screeps-resources',
    name: 'Screeps 玩家资源',
    description: '单服专用：仿 E9Bot 运营总览矩阵，按核心资源、基础原矿、T3/T2/T1 强化化合物与仓/终占用率展示玩家全房间资源',
    version: '2.0.0',
    author: 'AuraDeck Official',
    category: 'game',
    icon: 'Boxes',
    accentColor: '#30B0C7',
    defaultSize: { w: 24, h: 12, minW: 6, minH: 4 },
    pollIntervalMs: SCREEPS_POLL_INTERVAL_MS,
    configSchema: buildSingleServerConfigSchema([
      { key: 'resourcePlayer', label: '监控资源的目标玩家名', type: 'text', defaultValue: 'Tigga' },
    ]),
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<Record<string, unknown>>();
    const srv = extractServerConfig(cfg);
    const rawPlayer = String(cfg.resourcePlayer || '').trim();
    const player = (rawPlayer && rawPlayer !== 'Tigga' ? rawPlayer : srv.defaultPlayer || rawPlayer || 'Tigga').trim();
    const { token, headers, authStatus } = await resolveScreepsAuth(ctx, srv);

    if (player && (token || srv.serverType === 'private')) {
      try {
        const uRes = await ctx.fetchJson<{ user?: { _id?: string; username?: string } }>(
          `${srv.serverUrl}/api/user/find?username=${encodeURIComponent(player)}`,
          { headers, timeoutMs: 5500 }
        );
        if (uRes.user?._id) {
          const roomsRes = await ctx.fetchJson<{ shards?: Record<string, string[]>; rooms?: string[] }>(
            `${srv.serverUrl}/api/user/rooms?id=${encodeURIComponent(uRes.user._id)}`,
            { headers, timeoutMs: 5500 }
          );

          const entries = collectAllShardRooms(roomsRes, srv);

          if (entries.length > 0) {
            const scanned: RoomResourceEntry[] = [];
            const totals: Record<string, number> = {};
            let totalStorageUsed = 0;
            let totalStorageCapacity = 0;

            for (const entry of entries.slice(0, 48)) {
              try {
                const shQ = srv.serverType === 'mmo' && entry.shard ? `&shard=${encodeURIComponent(entry.shard)}` : '';
                const objRes = await ctx.fetchJson<{
                  objects?: Array<{
                    type?: string;
                    level?: number;
                    progress?: number;
                    progressTotal?: number;
                    store?: Record<string, number>;
                    storeCapacity?: number;
                    cooldownTime?: number;
                  }>;
                }>(`${srv.serverUrl}/api/game/room-objects?room=${encodeURIComponent(entry.room)}${shQ}`, {
                  headers,
                  timeoutMs: 5000,
                });

                const rmRes: Record<string, number> = {};
                let rcl = 0;
                let rclPercent = 0;
                let storageUsed = 0;
                let storageCapacity = 0;
                let terminalUsed = 0;
                let terminalCapacity = 0;
                let nukerReady: boolean | null = null;

                for (const o of objRes.objects ?? []) {
                  if (o.type === 'controller') {
                    rcl = Number(o.level ?? 0);
                    if (rcl >= 8) {
                      rclPercent = 100;
                    } else {
                      const tot = o.progressTotal || RCL_TOTALS[rcl] || 1;
                      rclPercent = Math.min(100, Math.round((Number(o.progress ?? 0) / tot) * 1000) / 10);
                    }
                    continue;
                  }

                  if (o.type === 'nuker') {
                    const e = Number(o.store?.energy ?? 0);
                    const g = Number(o.store?.G ?? 0);
                    nukerReady = e >= 300_000 && g >= 5_000;
                  }

                  if (o.type === 'storage') {
                    storageCapacity = Number(o.storeCapacity ?? 1_000_000);
                    storageUsed = Object.values(o.store ?? {}).reduce((s, v) => s + (Number(v) || 0), 0);
                  } else if (o.type === 'terminal') {
                    terminalCapacity = Number(o.storeCapacity ?? 300_000);
                    terminalUsed = Object.values(o.store ?? {}).reduce((s, v) => s + (Number(v) || 0), 0);
                  }

                  if (!['storage', 'terminal', 'factory', 'container', 'lab', 'powerSpawn'].includes(o.type || '')) {
                    continue;
                  }
                  if (o.store) {
                    for (const [k, v] of Object.entries(o.store)) {
                      const n = Number(v) || 0;
                      if (n > 0) {
                        rmRes[k] = (rmRes[k] ?? 0) + n;
                        totals[k] = (totals[k] ?? 0) + n;
                      }
                    }
                  }
                }

                totalStorageUsed += storageUsed + terminalUsed;
                totalStorageCapacity += storageCapacity + terminalCapacity;

                scanned.push({
                  roomName: entry.room,
                  shard: entry.shard,
                  rcl,
                  rclPercent,
                  storageUsed,
                  storageCapacity,
                  storagePercent: storageCapacity > 0 ? Math.round((storageUsed / storageCapacity) * 1000) / 10 : 0,
                  terminalUsed,
                  terminalCapacity,
                  terminalPercent: terminalCapacity > 0 ? Math.round((terminalUsed / terminalCapacity) * 1000) / 10 : 0,
                  nukerReady,
                  totalEnergy: rmRes.energy ?? 0,
                  resources: rmRes,
                });
              } catch {
                // skip rate-limited room
              }
            }

            if (scanned.length > 0) {
              const uniqueShards = Array.from(new Set(scanned.map((r) => r.shard).filter(Boolean)));
              const shardSummary =
                srv.serverType === 'mmo'
                  ? uniqueShards.length > 1
                    ? `全服 ${uniqueShards.length} Shards`
                    : uniqueShards[0] || '全服'
                  : srv.shard || 'shard0';
              const liveData: ScreepsResourcesData = {
                serverName: srv.serverName,
                serverType: srv.serverType,
                shard: shardSummary,
                authStatus,
                player: uRes.user.username || player,
                totalRooms: entries.length,
                scannedRooms: scanned.length,
                totalStorageUsed,
                totalStorageCapacity,
                totals,
                rooms: scanned,
              };
              const snapKey = `${srv.serverUrl}|${srv.serverType === 'mmo' ? 'all' : srv.shard}|${player.toLowerCase()}`;
              ctx.storage.set('last_live_snapshot', { key: snapKey, data: liveData });

              // Persist per-shard resource snapshot for the 10-minute Resource Trend chart card
              const shardMap = new Map<string, ScreepsShardSnapshotInput>();
              for (const rm of scanned) {
                const sh = rm.shard || 'shard0';
                let bucket = shardMap.get(sh);
                if (!bucket) {
                  bucket = {
                    shard: sh,
                    roomCount: 0,
                    storageUsed: 0,
                    storageCapacity: 0,
                    totalResources: 0,
                    totals: {},
                  };
                  shardMap.set(sh, bucket);
                }
                bucket.roomCount += 1;
                bucket.storageUsed += rm.storageUsed + rm.terminalUsed;
                bucket.storageCapacity += rm.storageCapacity + rm.terminalCapacity;
                for (const [k, v] of Object.entries(rm.resources)) {
                  if (v > 0) {
                    bucket.totals[k] = (bucket.totals[k] ?? 0) + v;
                    bucket.totalResources += v;
                  }
                }
              }
              try {
                const snapTs = Date.now();
                recordScreepsResourceSnapshot(
                  srv.serverUrl,
                  liveData.player,
                  snapTs,
                  Array.from(shardMap.values())
                );
                // Also persist per-shard CPU, Bucket, and CR telemetry alongside the 10-min resource snapshot
                if (token || srv.serverType === 'private') {
                  const tel = await fetchScreepsShardTelemetry(
                    ctx,
                    srv,
                    headers,
                    Array.from(shardMap.keys()).sort()
                  );
                  if (tel.entries.length > 0) {
                    recordScreepsTelemetrySnapshot(srv.serverUrl, liveData.player, snapTs, tel.entries);
                  }
                }
                // Immediately refresh any mounted Screeps Resource Trend cards via SSE
                void pluginEngine.refreshPluginInstances('screeps-resource-trend');
              } catch (err) {
                ctx.logger.warn('Failed to persist resource history snapshot:', err);
              }

              return {
                mode: 'live',
                statusText: `${srv.serverName} · ${uRes.user.username || player} (${scanned.length}/${entries.length} 房${
                  uniqueShards.length > 1 ? ` · ${uniqueShards.length} Shards` : ''
                })`,
                data: liveData,
              };
            }
          }
        }
      } catch {
        // Transient network / rate-limit failure: preserve last live snapshot instead of falling back to fake demo rooms
        const snapKey = `${srv.serverUrl}|${srv.serverType === 'mmo' ? 'all' : srv.shard}|${player.toLowerCase()}`;
        const prev = ctx.storage.get<{ key: string; data: ScreepsResourcesData }>('last_live_snapshot');
        if (prev && prev.key === snapKey && prev.data?.rooms?.length > 0) {
          return {
            mode: 'live',
            statusText: `${srv.serverName} · ${prev.data.player} (短暂限流，保留上次实时数据)`,
            data: prev.data,
          };
        }
      }
    }

    return {
      mode: 'demo',
      statusText: `${srv.serverName} · ${player} (${authStatus})`,
      data: buildDemoResources(srv.serverName, srv.serverType, srv.shard, authStatus, player),
    };
  },

  async handleAction(action, payload, ctx) {
    if (action === 'setPlayer' && typeof payload.player === 'string' && payload.player.trim()) {
      ctx.setConfig({ resourcePlayer: payload.player.trim() });
      return { ok: true, message: `已切换资源监控玩家为 ${payload.player.trim()}`, refresh: true };
    }
    return { ok: false, message: '未知操作' };
  },
};
