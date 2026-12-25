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
`);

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
};

export function getGlobalSettings(): GlobalSettings {
  const row = db
    .prepare('SELECT value FROM system_settings WHERE key = ?')
    .get('global') as { value: string } | undefined;
  if (!row) return structuredClone(DEFAULT_SETTINGS);
  try {
    const parsed = JSON.parse(row.value) as Partial<GlobalSettings>;
    return {
      napcat: { ...DEFAULT_SETTINGS.napcat, ...(parsed.napcat ?? {}) },
      email: { ...DEFAULT_SETTINGS.email, ...(parsed.email ?? {}) },
      notifications: { ...DEFAULT_SETTINGS.notifications, ...(parsed.notifications ?? {}) },
      appearance: { ...DEFAULT_SETTINGS.appearance, ...(parsed.appearance ?? {}) },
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
