import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  GlobalSettings,
  NotificationRecord,
  ResponsiveLayouts,
  WorkspacesState,
} from '../../../shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'auradeck.sqlite');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS layouts (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS plugin_configs (
    plugin_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    config TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS plugin_storage (
    plugin_id TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (plugin_id, storage_key)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    level TEXT NOT NULL,
    source_plugin TEXT NOT NULL,
    channels TEXT NOT NULL,
    delivery_results TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    metadata TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS screeps_resource_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_url TEXT NOT NULL,
    player TEXT NOT NULL,
    shard TEXT NOT NULL,
    ts INTEGER NOT NULL,
    room_count INTEGER NOT NULL DEFAULT 0,
    storage_used INTEGER NOT NULL DEFAULT 0,
    storage_capacity INTEGER NOT NULL DEFAULT 0,
    total_resources INTEGER NOT NULL DEFAULT 0,
    totals_json TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_screeps_hist_lookup
    ON screeps_resource_history (server_url, player, ts DESC);

  CREATE TABLE IF NOT EXISTS screeps_telemetry_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_url TEXT NOT NULL,
    player TEXT NOT NULL,
    shard TEXT NOT NULL,
    ts INTEGER NOT NULL,
    cpu_used REAL,
    cpu_limit REAL,
    bucket INTEGER,
    credits REAL
  );

  CREATE INDEX IF NOT EXISTS idx_screeps_tel_lookup
    ON screeps_telemetry_history (server_url, player, ts DESC);
`);

// Safe incremental migrations for existing databases
for (const colDef of ['gcl_points REAL', 'gpl_points REAL']) {
  try {
    db.exec(`ALTER TABLE screeps_telemetry_history ADD COLUMN ${colDef}`);
  } catch {
    // column already exists
  }
}

export const DEFAULT_SETTINGS: GlobalSettings = {
  napcat: {
    enabled: false,
    httpUrl: 'http://127.0.0.1:3000',
    token: '',
    defaultUserId: '',
    defaultGroupId: '',
  },
  email: {
    enabled: false,
    host: 'smtp.qq.com',
    port: 465,
    secure: true,
    user: '',
    pass: '',
    from: '',
    to: '',
  },
  notifications: {
    enabled: true,
    sound: true,
    defaultChannels: ['system'],
  },
  appearance: {
    theme: 'light',
    wallpaper: 'aurora',
    blurIntensity: 'normal',
    compactMobile: false,
  },
  screeps: {
    servers: [],
  },
};

function seedInitialScreepsPresetsFromExisting(): GlobalSettings['screeps'] {
  try {
    const resCfg = getPluginConfigRecord('screeps-resources')?.config ?? {};
    const progCfg = getPluginConfigRecord('screeps-progress')?.config ?? {};
    const token = String(resCfg.authToken || progCfg.authToken || '').trim();
    const email = String(resCfg.accountEmail || progCfg.accountEmail || '').trim();
    const password = String(resCfg.accountPassword || progCfg.accountPassword || '');
    const serverUrl = String(resCfg.serverUrl || progCfg.serverUrl || 'https://screeps.com').trim();
    const serverName = String(resCfg.serverName || progCfg.serverName || '官服 MMO').trim();
    const serverType = resCfg.serverType === 'private' ? 'private' : 'mmo';
    const defaultPlayer = String(resCfg.resourcePlayer || progCfg.myUsername || '').trim();
    return {
      servers: [
        {
          id: 'screeps-mmo-default',
          name: serverName || '官服 MMO',
          serverType,
          serverUrl: serverUrl || 'https://screeps.com',
          shard: serverType === 'private' ? String(resCfg.shard || 'shard0') : '',
          authToken: token,
          accountEmail: email,
          accountPassword: password,
          defaultPlayer,
        },
      ],
    };
  } catch {
    return { servers: [] };
  }
}

export function getGlobalSettings(): GlobalSettings {
  const row = db
    .prepare('SELECT value FROM system_settings WHERE key = ?')
    .get('global') as { value: string } | undefined;
  if (!row) {
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      screeps: seedInitialScreepsPresetsFromExisting(),
    };
  }
  try {
    const parsed = JSON.parse(row.value) as Partial<GlobalSettings>;
    const screeps = parsed.screeps
      ? { servers: Array.isArray(parsed.screeps.servers) ? parsed.screeps.servers : [] }
      : seedInitialScreepsPresetsFromExisting();
    return {
      napcat: { ...DEFAULT_SETTINGS.napcat, ...(parsed.napcat ?? {}) },
      email: { ...DEFAULT_SETTINGS.email, ...(parsed.email ?? {}) },
      notifications: { ...DEFAULT_SETTINGS.notifications, ...(parsed.notifications ?? {}) },
      appearance: { ...DEFAULT_SETTINGS.appearance, ...(parsed.appearance ?? {}) },
      screeps,
      apiBaseUrl: parsed.apiBaseUrl,
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveGlobalSettings(next: Partial<GlobalSettings>): GlobalSettings {
  const current = getGlobalSettings();
  const merged: GlobalSettings = {
    napcat: { ...current.napcat, ...(next.napcat ?? {}) },
    email: { ...current.email, ...(next.email ?? {}) },
    notifications: { ...current.notifications, ...(next.notifications ?? {}) },
    appearance: { ...current.appearance, ...(next.appearance ?? {}) },
    screeps: next.screeps
      ? { servers: Array.isArray(next.screeps.servers) ? next.screeps.servers : current.screeps.servers }
      : current.screeps,
    apiBaseUrl: next.apiBaseUrl ?? current.apiBaseUrl,
  };
  db.prepare(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES ('global', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(JSON.stringify(merged), Date.now());
  return merged;
}

export function getSavedLayouts(): ResponsiveLayouts | null {
  const row = db
    .prepare('SELECT data FROM layouts WHERE id = ?')
    .get('default') as { data: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.data) as ResponsiveLayouts;
  } catch {
    return null;
  }
}

export function saveLayouts(layouts: ResponsiveLayouts): void {
  db.prepare(
    `INSERT INTO layouts (id, data, updated_at)
     VALUES ('default', ?, ?)
     ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  ).run(JSON.stringify(layouts), Date.now());
}

export function clearSavedLayouts(): void {
  db.prepare('DELETE FROM layouts WHERE id = ?').run('default');
}

export function getSavedWorkspaces(): WorkspacesState | null {
  const row = db
    .prepare('SELECT data FROM layouts WHERE id = ?')
    .get('workspaces_v4') as { data: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.data) as WorkspacesState;
  } catch {
    return null;
  }
}

export function saveWorkspaces(state: WorkspacesState): void {
  db.prepare(
    `INSERT INTO layouts (id, data, updated_at)
     VALUES ('workspaces_v4', ?, ?)
     ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  ).run(JSON.stringify(state), Date.now());
}

export function clearSavedWorkspaces(): void {
  db.prepare('DELETE FROM layouts WHERE id = ?').run('workspaces_v4');
}

export function getPluginConfigRecord(pluginId: string): { enabled: boolean; config: Record<string, unknown> } | null {
  const row = db
    .prepare('SELECT enabled, config FROM plugin_configs WHERE plugin_id = ?')
    .get(pluginId) as { enabled: number; config: string } | undefined;
  if (!row) return null;
  try {
    return { enabled: row.enabled === 1, config: JSON.parse(row.config) };
  } catch {
    return { enabled: row.enabled === 1, config: {} };
  }
}

export function upsertPluginConfigRecord(
  pluginId: string,
  enabled: boolean,
  config: Record<string, unknown>
): void {
  db.prepare(
    `INSERT INTO plugin_configs (plugin_id, enabled, config, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(plugin_id) DO UPDATE SET enabled = excluded.enabled, config = excluded.config, updated_at = excluded.updated_at`
  ).run(pluginId, enabled ? 1 : 0, JSON.stringify(config), Date.now());
}

export function pluginStorageGet<T = unknown>(pluginId: string, key: string): T | null {
  const row = db
    .prepare('SELECT value FROM plugin_storage WHERE plugin_id = ? AND storage_key = ?')
    .get(pluginId, key) as { value: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export function pluginStorageSet(pluginId: string, key: string, value: unknown): void {
  db.prepare(
    `INSERT INTO plugin_storage (plugin_id, storage_key, value, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(plugin_id, storage_key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(pluginId, key, JSON.stringify(value), Date.now());
}

export function pluginStorageDelete(pluginId: string, key: string): void {
  db.prepare('DELETE FROM plugin_storage WHERE plugin_id = ? AND storage_key = ?').run(pluginId, key);
}

export function deletePluginInstanceRecords(instanceId: string): void {
  db.prepare('DELETE FROM plugin_configs WHERE plugin_id = ?').run(instanceId);
  db.prepare('DELETE FROM plugin_storage WHERE plugin_id = ?').run(instanceId);
}

export function listConfiguredInstanceIds(): string[] {
  const rows = db
    .prepare('SELECT plugin_id FROM plugin_configs WHERE enabled = 1')
    .all() as Array<{ plugin_id: string }>;
  return rows.map((r) => r.plugin_id);
}

export function insertNotification(record: NotificationRecord): void {
  db.prepare(
    `INSERT INTO notifications (id, title, body, level, source_plugin, channels, delivery_results, read, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    record.id,
    record.title,
    record.body,
    record.level,
    record.sourcePlugin,
    JSON.stringify(record.channels),
    JSON.stringify(record.deliveryResults),
    record.read ? 1 : 0,
    record.metadata ? JSON.stringify(record.metadata) : null,
    record.createdAt
  );
}

export function listNotifications(limit = 50): NotificationRecord[] {
  const rows = db
    .prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<{
    id: string;
    title: string;
    body: string;
    level: string;
    source_plugin: string;
    channels: string;
    delivery_results: string;
    read: number;
    metadata: string | null;
    created_at: number;
  }>;

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    body: r.body,
    level: r.level as NotificationRecord['level'],
    sourcePlugin: r.source_plugin,
    channels: JSON.parse(r.channels),
    deliveryResults: JSON.parse(r.delivery_results),
    read: r.read === 1,
    metadata: r.metadata ? JSON.parse(r.metadata) : undefined,
    createdAt: r.created_at,
  }));
}

export function markNotificationsRead(ids?: string[]): void {
  if (!ids || ids.length === 0) {
    db.prepare('UPDATE notifications SET read = 1').run();
    return;
  }
  const stmt = db.prepare('UPDATE notifications SET read = 1 WHERE id = ?');
  for (const id of ids) {
    stmt.run(id);
  }
}

export function clearNotifications(): void {
  db.prepare('DELETE FROM notifications').run();
}

export interface ScreepsShardSnapshotInput {
  shard: string;
  roomCount: number;
  storageUsed: number;
  storageCapacity: number;
  totalResources: number;
  totals: Record<string, number>;
}

export interface ScreepsShardHistoryRow {
  serverUrl: string;
  player: string;
  shard: string;
  ts: number;
  roomCount: number;
  storageUsed: number;
  storageCapacity: number;
  totalResources: number;
  totals: Record<string, number>;
}

export function recordScreepsResourceSnapshot(
  serverUrl: string,
  player: string,
  ts: number,
  shards: ScreepsShardSnapshotInput[]
): void {
  if (!serverUrl || !player || shards.length === 0) return;
  const normUrl = serverUrl.trim().replace(/\/+$/, '');
  const normPlayer = player.trim();

  // Dedupe rapid manual refreshes within 60s by replacing that batch, while preserving every 10-min sync point
  const latest = db
    .prepare(
      `SELECT MAX(ts) AS max_ts FROM screeps_resource_history
       WHERE server_url = ? AND LOWER(player) = LOWER(?)`
    )
    .get(normUrl, normPlayer) as { max_ts: number | null } | undefined;

  if (latest?.max_ts && ts - latest.max_ts < 60_000) {
    db.prepare(
      `DELETE FROM screeps_resource_history
       WHERE server_url = ? AND LOWER(player) = LOWER(?) AND ts = ?`
    ).run(normUrl, normPlayer, latest.max_ts);
  }

  const insertStmt = db.prepare(
    `INSERT INTO screeps_resource_history
       (server_url, player, shard, ts, room_count, storage_used, storage_capacity, total_resources, totals_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const s of shards) {
    insertStmt.run(
      normUrl,
      normPlayer,
      s.shard || 'shard0',
      ts,
      s.roomCount,
      Math.round(s.storageUsed),
      Math.round(s.storageCapacity),
      Math.round(s.totalResources),
      JSON.stringify(s.totals)
    );
  }

  // Keep 30 days of 10-minute history
  const cutoff = ts - 30 * 86_400_000;
  db.prepare('DELETE FROM screeps_resource_history WHERE ts < ?').run(cutoff);
}

export function queryScreepsResourceHistory(
  serverUrl: string,
  player: string,
  sinceTs: number
): ScreepsShardHistoryRow[] {
  const normUrl = serverUrl.trim().replace(/\/+$/, '');
  const normPlayer = player.trim();
  const rows = db
    .prepare(
      `SELECT server_url, player, shard, ts, room_count, storage_used, storage_capacity, total_resources, totals_json
       FROM screeps_resource_history
       WHERE server_url = ? AND LOWER(player) = LOWER(?) AND ts >= ?
       ORDER BY ts ASC, shard ASC`
    )
    .all(normUrl, normPlayer, sinceTs) as Array<{
    server_url: string;
    player: string;
    shard: string;
    ts: number;
    room_count: number;
    storage_used: number;
    storage_capacity: number;
    total_resources: number;
    totals_json: string;
  }>;

  return rows.map((r) => {
    let totals: Record<string, number> = {};
    try {
      totals = JSON.parse(r.totals_json) as Record<string, number>;
    } catch {
      totals = {};
    }
    return {
      serverUrl: r.server_url,
      player: r.player,
      shard: r.shard,
      ts: r.ts,
      roomCount: r.room_count,
      storageUsed: r.storage_used,
      storageCapacity: r.storage_capacity,
      totalResources: r.total_resources,
      totals,
    };
  });
}

export function listScreepsHistoryTargets(): Array<{
  serverUrl: string;
  player: string;
  latestTs: number;
  pointCount: number;
}> {
  const rows = db
    .prepare(
      `SELECT server_url, player, MAX(ts) AS latest_ts, COUNT(DISTINCT ts) AS point_count
       FROM screeps_resource_history
       GROUP BY server_url, LOWER(player)
       ORDER BY latest_ts DESC`
    )
    .all() as Array<{
    server_url: string;
    player: string;
    latest_ts: number;
    point_count: number;
  }>;

  return rows.map((r) => ({
    serverUrl: r.server_url,
    player: r.player,
    latestTs: r.latest_ts,
    pointCount: r.point_count,
  }));
}

export interface ScreepsTelemetryInput {
  shard: string;
  cpuUsed: number | null;
  cpuLimit: number | null;
  bucket: number | null;
  credits: number | null;
  gclPoints?: number | null;
  gplPoints?: number | null;
}

export interface ScreepsTelemetryRow {
  serverUrl: string;
  player: string;
  shard: string;
  ts: number;
  cpuUsed: number | null;
  cpuLimit: number | null;
  bucket: number | null;
  credits: number | null;
  gclPoints: number | null;
  gplPoints: number | null;
}

export function recordScreepsTelemetrySnapshot(
  serverUrl: string,
  player: string,
  ts: number,
  entries: ScreepsTelemetryInput[]
): void {
  if (!serverUrl || !player || entries.length === 0) return;
  const normUrl = serverUrl.trim().replace(/\/+$/, '');
  const normPlayer = player.trim();

  // Dedupe bursts within 45s so manual clicks update latest batch cleanly
  const latest = db
    .prepare(
      `SELECT MAX(ts) AS max_ts FROM screeps_telemetry_history
       WHERE server_url = ? AND LOWER(player) = LOWER(?)`
    )
    .get(normUrl, normPlayer) as { max_ts: number | null } | undefined;

  if (latest?.max_ts && ts - latest.max_ts < 45_000) {
    db.prepare(
      `DELETE FROM screeps_telemetry_history
       WHERE server_url = ? AND LOWER(player) = LOWER(?) AND ts = ?`
    ).run(normUrl, normPlayer, latest.max_ts);
  }

  const stmt = db.prepare(
    `INSERT INTO screeps_telemetry_history
       (server_url, player, shard, ts, cpu_used, cpu_limit, bucket, credits, gcl_points, gpl_points)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const e of entries) {
    stmt.run(
      normUrl,
      normPlayer,
      e.shard || 'shard0',
      ts,
      e.cpuUsed !== null && Number.isFinite(e.cpuUsed) ? Math.round(e.cpuUsed * 100) / 100 : null,
      e.cpuLimit !== null && Number.isFinite(e.cpuLimit) ? Math.round(e.cpuLimit * 100) / 100 : null,
      e.bucket !== null && Number.isFinite(e.bucket) ? Math.round(e.bucket) : null,
      e.credits !== null && Number.isFinite(e.credits) ? Math.round(e.credits * 100) / 100 : null,
      e.gclPoints !== undefined && e.gclPoints !== null && Number.isFinite(e.gclPoints) ? Math.round(e.gclPoints) : null,
      e.gplPoints !== undefined && e.gplPoints !== null && Number.isFinite(e.gplPoints) ? Math.round(e.gplPoints) : null
    );
  }

  const cutoff = ts - 30 * 86_400_000;
  db.prepare('DELETE FROM screeps_telemetry_history WHERE ts < ?').run(cutoff);
}

export function backfillTelemetryGclGpl(
  serverUrl: string,
  player: string,
  samples: Array<{ ts: number; gcl?: number; gpl?: number }>
): void {
  if (!serverUrl || !player || samples.length === 0) return;
  const normUrl = serverUrl.trim().replace(/\/+$/, '');
  const normPlayer = player.trim();
  const updateStmt = db.prepare(
    `UPDATE screeps_telemetry_history
     SET gcl_points = COALESCE(gcl_points, ?),
         gpl_points = COALESCE(gpl_points, ?)
     WHERE server_url = ? AND LOWER(player) = LOWER(?) AND ts BETWEEN ? AND ?`
  );
  for (const s of samples) {
    updateStmt.run(
      s.gcl !== undefined && Number.isFinite(s.gcl) ? Math.round(s.gcl) : null,
      s.gpl !== undefined && Number.isFinite(s.gpl) ? Math.round(s.gpl) : null,
      normUrl,
      normPlayer,
      s.ts - 65_000,
      s.ts + 65_000
    );
  }
}

export function queryScreepsTelemetryHistory(
  serverUrl: string,
  player: string,
  sinceTs: number
): ScreepsTelemetryRow[] {
  const normUrl = serverUrl.trim().replace(/\/+$/, '');
  const normPlayer = player.trim();
  const rows = db
    .prepare(
      `SELECT server_url, player, shard, ts, cpu_used, cpu_limit, bucket, credits, gcl_points, gpl_points
       FROM screeps_telemetry_history
       WHERE server_url = ? AND LOWER(player) = LOWER(?) AND ts >= ?
       ORDER BY ts ASC, shard ASC`
    )
    .all(normUrl, normPlayer, sinceTs) as Array<{
    server_url: string;
    player: string;
    shard: string;
    ts: number;
    cpu_used: number | null;
    cpu_limit: number | null;
    bucket: number | null;
    credits: number | null;
    gcl_points: number | null;
    gpl_points: number | null;
  }>;

  return rows.map((r) => ({
    serverUrl: r.server_url,
    player: r.player,
    shard: r.shard,
    ts: r.ts,
    cpuUsed: r.cpu_used,
    cpuLimit: r.cpu_limit,
    bucket: r.bucket,
    credits: r.credits,
    gclPoints: r.gcl_points,
    gplPoints: r.gpl_points,
  }));
}

export function queryScreeps1hCpuAverages(
  serverUrl: string,
  player: string
): Record<string, { avgCpu: number; samples: number }> {
  const normUrl = serverUrl.trim().replace(/\/+$/, '');
  const normPlayer = player.trim();
  const sinceTs = Date.now() - 3600_000;
  const rows = db
    .prepare(
      `SELECT shard, AVG(cpu_used) AS avg_cpu, COUNT(cpu_used) AS samples
       FROM screeps_telemetry_history
       WHERE server_url = ? AND LOWER(player) = LOWER(?) AND ts >= ? AND cpu_used IS NOT NULL
       GROUP BY shard`
    )
    .all(normUrl, normPlayer, sinceTs) as Array<{
    shard: string;
    avg_cpu: number | null;
    samples: number;
  }>;

  const out: Record<string, { avgCpu: number; samples: number }> = {};
  for (const r of rows) {
    if (r.avg_cpu !== null) {
      out[r.shard] = {
        avgCpu: Math.round(r.avg_cpu * 100) / 100,
        samples: r.samples,
      };
    }
  }
  return out;
}
