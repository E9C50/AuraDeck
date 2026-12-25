import type { ServerPluginDefinition } from '../core/pluginEngine.js';
import {
  buildSingleServerConfigSchema,
  collectAllShardRooms,
  extractServerConfig,
  resolveScreepsAuth,
  SCREEPS_POLL_INTERVAL_MS,
  type ScreepsRoomRef,
} from './screepsShared.js';

export type ThreatLevel = 'safe' | 'attack' | 'nuke';

export interface ScreepsCombatAlert {
  id: string;
  player: string;
  shard: string;
  room: string;
  type: 'attack' | 'nuke';
  detail: string;
  detectedAt: number;
  landingTicks?: number;
}

export interface WatchedCombatPlayer {
  username: string;
  gclLevel?: number;
  rooms: string[];
  shard: string;
  shards: string[];
  status: ThreatLevel;
  statusNote: string;
  activeNukes: Array<{ room: string; shard: string; ticksLeft?: number }>;
  underAttackRooms: Array<{ room: string; shard: string }>;
  source: 'live' | 'demo';
}

export interface ScreepsCombatData {
  serverName: string;
  serverType: 'mmo' | 'private';
  shard: string;
  authStatus: string;
  players: WatchedCombatPlayer[];
  alerts: ScreepsCombatAlert[];
  overallThreat: ThreatLevel;
}

/** Spread room budget evenly across shards so no shard is starved when a player owns many rooms */
function pickRoomsAcrossShards(entries: ScreepsRoomRef[], maxRooms: number): ScreepsRoomRef[] {
  if (entries.length <= maxRooms) return entries;
  const byShard = new Map<string, ScreepsRoomRef[]>();
  for (const e of entries) {
    const arr = byShard.get(e.shard) ?? [];
    arr.push(e);
    byShard.set(e.shard, arr);
  }
  const queues = Array.from(byShard.values());
  const picked: ScreepsRoomRef[] = [];
  let idx = 0;
  while (picked.length < maxRooms && queues.some((q) => q.length > 0)) {
    const q = queues[idx % queues.length];
    if (q.length > 0) picked.push(q.shift()!);
    idx++;
  }
  return picked;
}

export const screepsCombatPlugin: ServerPluginDefinition<ScreepsCombatData> = {
  manifest: {
    id: 'screeps-combat',
    name: 'Screeps 战况与核弹',
    description: '单服专用：同时扫描全 Shard 下关注玩家的遇袭与核弹(Nuke)来袭状态，触发面板高危预警与多渠道通知（每 10 分钟自动刷新）',
    version: '2.0.0',
    author: 'AuraDeck Official',
    category: 'game',
    icon: 'ShieldAlert',
    accentColor: '#FF2D55',
    defaultSize: { w: 12, h: 10, minW: 5, minH: 4 },
    pollIntervalMs: SCREEPS_POLL_INTERVAL_MS,
    configSchema: buildSingleServerConfigSchema([
      { key: 'watchlist', label: '关注玩家名单 (逗号分隔)', type: 'text', defaultValue: 'Tigga, W4rl0ck, Geir1983' },
      { key: 'notifyChannels', label: '告警通知通道 (system,qq,email)', type: 'text', defaultValue: 'system,qq,email' },
    ]),
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<Record<string, unknown>>();
    const srv = extractServerConfig(cfg);
    const channels = String(cfg.notifyChannels || 'system,qq,email')
      .split(',')
      .map((s) => s.trim())
      .filter((s): s is 'system' | 'qq' | 'email' => ['system', 'qq', 'email'].includes(s));

    const names = String(cfg.watchlist || 'Tigga, W4rl0ck, Geir1983')
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const { token, headers, authStatus } = await resolveScreepsAuth(ctx, srv);
    const storedAlerts = ctx.storage.get<ScreepsCombatAlert[]>('alerts') ?? [];

    // Lazy per-shard game time cache so nuke landingTicks are exact on every shard
    const gameTimeByShard = new Map<string, number>();
    const getGameTime = async (shard: string): Promise<number> => {
      const key = srv.serverType === 'mmo' ? shard : 'private';
      if (gameTimeByShard.has(key)) return gameTimeByShard.get(key)!;
      try {
        const q = srv.serverType === 'mmo' && shard ? `?shard=${encodeURIComponent(shard)}` : '';
        const tRes = await ctx.fetchJson<{ time?: number }>(`${srv.serverUrl}/api/game/time${q}`, {
          headers,
          timeoutMs: 4000,
        });
        const t = tRes.time ?? 0;
        gameTimeByShard.set(key, t);
        return t;
      } catch {
        gameTimeByShard.set(key, 0);
        return 0;
      }
    };

    const players: WatchedCombatPlayer[] = [];
    let liveCount = 0;
    let remainingRoomBudget = 44;
    const maxPerPlayer = Math.max(8, Math.floor(44 / Math.max(1, names.slice(0, 10).length)));

    for (const username of names.slice(0, 10)) {
      try {
        const uRes = await ctx.fetchJson<{ user?: { _id: string; username: string; gcl?: number } }>(
          `${srv.serverUrl}/api/user/find?username=${encodeURIComponent(username)}`,
          { headers, timeoutMs: 5000 }
        );
        if (!uRes.user?._id) throw new Error('not found');
        const uid = uRes.user._id;
        const rRes = await ctx.fetchJson<{ shards?: Record<string, string[]>; rooms?: string[] }>(
          `${srv.serverUrl}/api/user/rooms?id=${encodeURIComponent(uid)}`,
          { headers, timeoutMs: 5000 }
        );

        const allEntries = collectAllShardRooms(rRes, srv);
        const shards = Array.from(new Set(allEntries.map((e) => e.shard))).sort();
        const displayRooms = allEntries.map((e) => (shards.length > 1 ? `${e.shard.replace(/^shard/, 's')}/${e.room}` : e.room));

        const activeNukes: WatchedCombatPlayer['activeNukes'] = [];
        const underAttackRooms: WatchedCombatPlayer['underAttackRooms'] = [];

        if (token || srv.serverType === 'private') {
          const toScan = pickRoomsAcrossShards(allEntries, Math.min(maxPerPlayer, remainingRoomBudget));
          remainingRoomBudget = Math.max(0, remainingRoomBudget - toScan.length);

          for (const entry of toScan) {
            try {
              const shQ = srv.serverType === 'mmo' && entry.shard ? `&shard=${encodeURIComponent(entry.shard)}` : '';
              const objRes = await ctx.fetchJson<{
                objects?: Array<{ type?: string; user?: string; landTime?: number }>;
              }>(`${srv.serverUrl}/api/game/room-objects?room=${encodeURIComponent(entry.room)}${shQ}`, {
                headers,
                timeoutMs: 4500,
              });
              for (const o of objRes.objects ?? []) {
                if (o.type === 'nuke') {
                  const curTime = await getGameTime(entry.shard);
                  const ticksLeft = o.landTime && curTime ? Math.max(0, o.landTime - curTime) : undefined;
                  activeNukes.push({ room: entry.room, shard: entry.shard, ticksLeft });
                }
              }
              const hostiles = (objRes.objects ?? []).filter(
                (o) => (o.type === 'creep' || o.type === 'powerCreep') && o.user && o.user !== uid && o.user !== '2'
              );
              if (hostiles.length > 0) underAttackRooms.push({ room: entry.room, shard: entry.shard });
            } catch {
              // ignore individual rate-limited room
            }
          }
        }

        let status: ThreatLevel = 'safe';
        const shardLabel = shards.length > 1 ? `${shards.length} Shards` : shards[0] || '全服';
        let statusNote = `${allEntries.length} 房 (${shardLabel}) · 安全`;

        if (activeNukes.length > 0) {
          status = 'nuke';
          statusNote = `☢️ ${activeNukes.length} 枚核弹来袭`;
          for (const nk of activeNukes) {
            const al: ScreepsCombatAlert = {
              id: `nuke-${ctx.instanceId}-${username}-${nk.shard}-${nk.room}`,
              player: username,
              shard: nk.shard,
              room: nk.room,
              type: 'nuke',
              detail: `[${srv.serverName} · ${nk.shard}] ${username} 房间 ${nk.room} 检测到核弹来袭！`,
              detectedAt: Date.now(),
              landingTicks: nk.ticksLeft,
            };
            if (!storedAlerts.some((a) => a.id === al.id)) storedAlerts.unshift(al);
            await ctx.notify({
              title: `☢️ Screeps 核弹预警：${username} (${nk.shard}/${nk.room})`,
              body: al.detail,
              level: 'critical',
              channels,
              dedupeKey: al.id,
              cooldownMs: 30 * 60_000,
            });
          }
        } else if (underAttackRooms.length > 0) {
          status = 'attack';
          const atkText = underAttackRooms.map((r) => `${r.shard.replace(/^shard/, 's')}/${r.room}`).join(', ');
          statusNote = `⚔️ ${atkText} 遇袭`;
          const first = underAttackRooms[0];
          const al: ScreepsCombatAlert = {
            id: `atk-${ctx.instanceId}-${username}-${first.shard}-${first.room}-${Math.floor(Date.now() / 600_000)}`,
            player: username,
            shard: first.shard,
            room: first.room,
            type: 'attack',
            detail: `[${srv.serverName}] ${username} 房间 ${atkText} 正在遭受攻击！`,
            detectedAt: Date.now(),
          };
          if (!storedAlerts.some((a) => a.id === al.id)) storedAlerts.unshift(al);
          await ctx.notify({
            title: `⚔️ Screeps 遇袭：${username}`,
            body: al.detail,
            level: 'warning',
            channels,
            dedupeKey: al.id,
            cooldownMs: 10 * 60_000,
          });
        }

        liveCount++;
        players.push({
          username: uRes.user.username,
          gclLevel: uRes.user.gcl ? Math.floor(Math.pow(uRes.user.gcl / 1_000_000, 1 / 2.4)) + 1 : undefined,
          rooms: displayRooms,
          shard: shardLabel,
          shards,
          status,
          statusNote,
          activeNukes,
          underAttackRooms,
          source: 'live',
        });
      } catch {
        players.push({
          username,
          gclLevel: 16 + players.length * 3,
          rooms: [`W${12 + players.length}N21`],
          shard: srv.serverType === 'mmo' ? '全服' : srv.shard || 'shard0',
          shards: [],
          status: 'safe',
          statusNote: srv.serverType === 'private' ? '私服未连接（演示状态）' : '安全（配置 Token/账密深度扫描）',
          activeNukes: [],
          underAttackRooms: [],
          source: 'demo',
        });
      }
    }

    const recentCutoff = Date.now() - 10 * 60_000;
    for (const al of storedAlerts) {
      if (al.detectedAt < recentCutoff) continue;
      const p = players.find((x) => x.username.toLowerCase() === al.player.toLowerCase());
      if (p && p.status === 'safe') {
        p.status = al.type;
        p.statusNote = al.detail;
      }
    }

    ctx.storage.set('alerts', storedAlerts.slice(0, 15));

    const overallThreat: ThreatLevel = players.some((p) => p.status === 'nuke')
      ? 'nuke'
      : players.some((p) => p.status === 'attack')
        ? 'attack'
        : 'safe';

    return {
      mode: liveCount === players.length && players.length > 0 ? 'live' : liveCount > 0 ? 'hybrid' : 'demo',
      statusText:
        overallThreat === 'nuke'
          ? `☢️ ${srv.serverName} · 全服核弹预警`
          : overallThreat === 'attack'
            ? `⚔️ ${srv.serverName} · 全服遇袭`
            : `${srv.serverName} · 全服 ${players.length} 人安全`,
      data: {
        serverName: srv.serverName,
        serverType: srv.serverType,
        shard: srv.serverType === 'mmo' ? '全服' : srv.shard || 'shard0',
        authStatus,
        players,
        alerts: storedAlerts.slice(0, 15),
        overallThreat,
      },
    };
  },

  async handleAction(action, payload, ctx) {
    const cfg = ctx.getConfig<Record<string, unknown>>();
    const srv = extractServerConfig(cfg);
    const list = String(cfg.watchlist || '')
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (action === 'addPlayer') {
      const name = String(payload.username ?? '').trim();
      if (!name) return { ok: false, message: '请输入玩家名' };
      if (!list.some((x) => x.toLowerCase() === name.toLowerCase())) {
        list.push(name);
        ctx.setConfig({ watchlist: list.join(', ') });
      }
      return { ok: true, message: `已添加战况监听：${name}`, refresh: true };
    }

    if (action === 'removePlayer') {
      const name = String(payload.username ?? '').trim();
      ctx.setConfig({ watchlist: list.filter((x) => x.toLowerCase() !== name.toLowerCase()).join(', ') });
      return { ok: true, message: `已取消监听：${name}`, refresh: true };
    }

    if (action === 'clearAlerts') {
      ctx.storage.set('alerts', []);
      return { ok: true, message: '已清除告警记录', refresh: true };
    }

    if (action === 'simulateAlert') {
      const type = payload.type === 'attack' ? 'attack' : 'nuke';
      const targetPlayer = String(payload.username || list[0] || 'Tigga');
      const room = 'W15N22';
      const shard = srv.shard || 'shard3';
      const alert: ScreepsCombatAlert = {
        id: `sim-${Date.now()}`,
        player: targetPlayer,
        shard,
        room,
        type,
        detail:
          type === 'nuke'
            ? `[演练][${srv.serverName} · ${shard}] ${targetPlayer} 房间 ${room} 遭到核弹锁定！`
            : `[演练][${srv.serverName} · ${shard}] ${targetPlayer} 房间 ${room} 检测到敌袭！`,
        detectedAt: Date.now(),
        landingTicks: type === 'nuke' ? 48_200 : undefined,
      };
      const alerts = ctx.storage.get<ScreepsCombatAlert[]>('alerts') ?? [];
      alerts.unshift(alert);
      ctx.storage.set('alerts', alerts.slice(0, 15));

      const channels = String(cfg.notifyChannels || 'system,qq,email')
        .split(',')
        .map((s) => s.trim())
        .filter((s): s is 'system' | 'qq' | 'email' => ['system', 'qq', 'email'].includes(s));

      await ctx.notify({
        title: type === 'nuke' ? `☢️ Screeps 核弹预警：${targetPlayer}` : `⚔️ Screeps 遇袭：${targetPlayer}`,
        body: alert.detail,
        level: type === 'nuke' ? 'critical' : 'warning',
        channels,
      });
      return { ok: true, message: `已触发${type === 'nuke' ? '核弹' : '遇袭'}演练通知`, refresh: true };
    }

    return { ok: false, message: '未知操作' };
  },
};
