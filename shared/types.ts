export type NotificationLevel = 'info' | 'success' | 'warning' | 'critical';
export type NotificationChannel = 'system' | 'qq' | 'email';

export interface NotificationPayload {
  title: string;
  body: string;
  level?: NotificationLevel;
  sourcePlugin?: string;
  channels?: NotificationChannel[];
  dedupeKey?: string;
  cooldownMs?: number;
  metadata?: Record<string, unknown>;
}

export interface NotificationRecord {
  id: string;
  title: string;
  body: string;
  level: NotificationLevel;
  sourcePlugin: string;
  channels: NotificationChannel[];
  deliveryResults: Record<string, { ok: boolean; detail?: string }>;
  read: boolean;
  createdAt: number;
  metadata?: Record<string, unknown>;
}

export interface NapCatConfig {
  enabled: boolean;
  httpUrl: string;
  token: string;
  defaultUserId: string;
  defaultGroupId: string;
}

export interface EmailConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
}

export interface SystemNotificationConfig {
  enabled: boolean;
  sound: boolean;
  defaultChannels: NotificationChannel[];
}

export interface AppearanceConfig {
  theme: 'light' | 'dark' | 'auto';
  wallpaper: 'aurora' | 'sequoia' | 'monterey' | 'mist' | 'midnight';
  blurIntensity: 'normal' | 'strong';
  compactMobile: boolean;
}

export interface ScreepsServerPreset {
  id: string;
  name: string;
  serverType: 'mmo' | 'private';
  serverUrl: string;
  shard: string;
  authToken: string;
  accountEmail: string;
  accountPassword: string;
  defaultPlayer?: string;
}

export interface ScreepsGlobalConfig {
  servers: ScreepsServerPreset[];
}

export interface GlobalSettings {
  napcat: NapCatConfig;
  email: EmailConfig;
  notifications: SystemNotificationConfig;
  appearance: AppearanceConfig;
  screeps: ScreepsGlobalConfig;
  apiBaseUrl?: string;
}

export type PluginCategory = 'system' | 'monitor' | 'info' | 'game' | 'custom';

export interface PluginConfigField {
  key: string;
  label: string;
  type: 'text' | 'password' | 'number' | 'boolean' | 'select' | 'textarea' | 'json' | 'screepsServer';
  description?: string;
  placeholder?: string;
  options?: { label: string; value: string }[];
  defaultValue?: unknown;
}

export interface PluginGridSize {
  w: number;
  h: number;
  minW: number;
  minH: number;
  maxW?: number;
  maxH?: number;
}

export interface PluginManifest {
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  category: PluginCategory;
  icon: string;
  accentColor: string;
  defaultSize: PluginGridSize;
  pollIntervalMs?: number;
  configSchema: PluginConfigField[];
  isExternal?: boolean;
}

export interface PluginDataEnvelope<T = unknown> {
  pluginId: string;
  instanceId?: string;
  mode: 'live' | 'demo' | 'hybrid';
  updatedAt: number;
  statusText?: string;
  error?: string;
  data: T;
  // Optional declarative widgets for external backend-only plugins
  declarative?: {
    summary?: string;
    metrics?: { label: string; value: string; delta?: string; color?: string }[];
    items?: { title: string; subtitle?: string; badge?: string; url?: string }[];
    actions?: { id: string; label: string; variant?: 'primary' | 'secondary' | 'danger' }[];
  };
}

export interface PluginStateSummary {
  manifest: PluginManifest;
  enabled: boolean;
  config: Record<string, unknown>;
  latestData: PluginDataEnvelope | null;
}

export interface WidgetInstanceRef {
  instanceId: string;
  pluginId: string;
  customTitle?: string;
}

export interface PluginInstanceState {
  instanceId: string;
  pluginId: string;
  manifest: PluginManifest;
  config: Record<string, unknown>;
  latestData: PluginDataEnvelope | null;
}

export interface GridLayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
}

export type ResponsiveLayouts = Record<'lg' | 'md' | 'sm' | 'xs', GridLayoutItem[]>;

export interface WorkspacePanel {
  id: string;
  name: string;
  pluginIds: string[];
  widgets?: WidgetInstanceRef[];
  layouts: ResponsiveLayouts;
}

export interface WorkspacesState {
  activeId: string;
  panels: WorkspacePanel[];
}

export interface SSEEventMessage {
  type: 'connected' | 'plugin:update' | 'notification:new' | 'napcat:message';
  payload: unknown;
  timestamp: number;
}
