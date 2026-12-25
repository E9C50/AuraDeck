import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type {
  GlobalSettings,
  NotificationPayload,
  NotificationRecord,
  PluginDataEnvelope,
  PluginInstanceState,
  PluginStateSummary,
  ResponsiveLayouts,
  SSEEventMessage,
  WidgetInstanceRef,
  WorkspacesState,
} from '@shared/types';

function getApiBase(): string {
  const saved = localStorage.getItem('auradeck_api_base');
  if (saved) return saved.replace(/\/+$/, '');
  return '';
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  getHealth: () =>
    req<{ ok: boolean; lanUrls?: string[]; plugins: number }>('/api/health'),
  getPlugins: () => req<{ ok: boolean; plugins: PluginStateSummary[] }>('/api/plugins'),
  getBatchInstances: (refs: WidgetInstanceRef[]) =>
    req<{ ok: boolean; instances: PluginInstanceState[] }>('/api/instances/batch', {
      method: 'POST',
      body: JSON.stringify({ refs }),
    }),
  deleteInstance: (instanceId: string) =>
    req<{ ok: boolean }>(`/api/instances/${encodeURIComponent(instanceId)}`, { method: 'DELETE' }),

  refreshPlugin: (pluginId: string, instanceId?: string) => {
    const q = instanceId ? `&instanceId=${encodeURIComponent(instanceId)}` : '';
    return req<{ ok: boolean; envelope: PluginDataEnvelope }>(
      `/api/plugins/${encodeURIComponent(pluginId)}/data?refresh=1${q}`
    );
  },
  runPluginAction: (
    pluginId: string,
    action: string,
    payload: Record<string, unknown> = {},
    instanceId?: string
  ) =>
    req<{ ok: boolean; message?: string; data?: unknown; envelope?: PluginDataEnvelope }>(
      `/api/plugins/${encodeURIComponent(pluginId)}/action`,
      {
        method: 'POST',
        body: JSON.stringify({ action, payload, instanceId }),
      }
    ),
  updatePluginConfig: (
    pluginId: string,
    patch: { enabled?: boolean; config?: Record<string, unknown> },
    instanceId?: string
  ) =>
    req<{ ok: boolean; instance: PluginInstanceState; plugin: PluginInstanceState }>(
      `/api/plugins/${encodeURIComponent(pluginId)}/config`,
      {
        method: 'PUT',
        body: JSON.stringify({ ...patch, instanceId }),
      }
    ),

  getLayouts: () => req<{ ok: boolean; layouts: ResponsiveLayouts | null }>('/api/layouts'),
  saveLayouts: (layouts: ResponsiveLayouts) =>
    req<{ ok: boolean }>('/api/layouts', { method: 'PUT', body: JSON.stringify({ layouts }) }),
  resetLayouts: () => req<{ ok: boolean }>('/api/layouts', { method: 'DELETE' }),

  getWorkspaces: () => req<{ ok: boolean; workspaces: WorkspacesState | null }>('/api/workspaces'),
  saveWorkspaces: (workspaces: WorkspacesState) =>
    req<{ ok: boolean }>('/api/workspaces', { method: 'PUT', body: JSON.stringify({ workspaces }) }),
  resetWorkspaces: () => req<{ ok: boolean }>('/api/workspaces', { method: 'DELETE' }),

  getSettings: () => req<{ ok: boolean; settings: GlobalSettings }>('/api/settings'),
  saveSettings: (settings: Partial<GlobalSettings>) =>
    req<{ ok: boolean; settings: GlobalSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  getNotifications: () => req<{ ok: boolean; notifications: NotificationRecord[] }>('/api/notifications'),
  sendNotification: (payload: NotificationPayload) =>
    req<{ ok: boolean; record: NotificationRecord }>('/api/notifications/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  markNotificationsRead: (ids?: string[]) =>
    req<{ ok: boolean }>('/api/notifications/read', { method: 'POST', body: JSON.stringify({ ids }) }),
  clearNotifications: () => req<{ ok: boolean }>('/api/notifications', { method: 'DELETE' }),

  getNapCatStatus: () =>
    req<{ ok: boolean; data?: { online?: boolean; nickname?: string; user_id?: number }; error?: string }>(
      '/api/napcat/status'
    ),
  sendNapCatTest: (message: string, targetType: 'default' | 'private' | 'group' = 'default', targetId?: string) =>
    req<{ ok: boolean; detail?: string; error?: string }>('/api/napcat/send', {
      method: 'POST',
      body: JSON.stringify({ targetType, targetId, message }),
    }),
};

export function subscribeEvents(onEvent: (msg: SSEEventMessage) => void): () => void {
  const es = new EventSource(`${getApiBase()}/api/events`);
  es.onmessage = (evt) => {
    try {
      const parsed = JSON.parse(evt.data) as SSEEventMessage;
      onEvent(parsed);
    } catch {
      // ignore
    }
  };
  return () => es.close();
}

export async function requestSystemNotificationPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (Capacitor.isNativePlatform()) {
    try {
      const perm = await LocalNotifications.requestPermissions();
      return perm.display === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'unsupported';
    }
  }
  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') return 'granted';
    const res = await Notification.requestPermission();
    return res === 'granted' ? 'granted' : 'denied';
  }
  return 'unsupported';
}

export async function pushLocalSystemNotification(record: NotificationRecord): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.floor(Date.now() % 2147483000),
            title: record.title,
            body: record.body,
            schedule: { at: new Date(Date.now() + 200) },
          },
        ],
      });
    } catch {
      // ignore
    }
    return;
  }

  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(record.title, {
        body: record.body,
        tag: record.id,
      });
    } catch {
      // ignore
    }
  }
}
