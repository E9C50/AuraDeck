import os from 'node:os';
import { Router } from 'express';
import type {
  NotificationPayload,
  ResponsiveLayouts,
  WidgetInstanceRef,
  WorkspacesState,
} from '../../../shared/types.js';
import {
  clearSavedLayouts,
  clearSavedWorkspaces,
  getGlobalSettings,
  getSavedLayouts,
  getSavedWorkspaces,
  saveGlobalSettings,
  saveLayouts,
  saveWorkspaces,
} from '../core/db.js';
import { pluginEngine } from '../core/pluginEngine.js';
import { eventBus } from '../services/eventBus.js';
import { napCatService } from '../services/napcat.js';
import { notificationService } from '../services/notifications.js';

export const apiRouter = Router();

function getLanUrls(port: number): string[] {
  const nets = os.networkInterfaces();
  const urls: string[] = [];
  for (const entries of Object.values(nets)) {
    for (const net of entries ?? []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

// Health check
apiRouter.get('/health', (_req, res) => {
  const port = Number(process.env.PORT) || 3880;
  res.json({
    ok: true,
    service: 'AuraDeck',
    timestamp: Date.now(),
    sseClients: eventBus.clientCount,
    plugins: pluginEngine.listPlugins().length,
    lanUrls: getLanUrls(port),
  });
});

// Real-time Server-Sent Events stream
apiRouter.get('/events', (_req, res) => {
  eventBus.addClient(res);
});

// ----- Plugins & Multi-Instance Widgets API -----
apiRouter.get('/plugins', (_req, res) => {
  res.json({ ok: true, plugins: pluginEngine.listPlugins() });
});

apiRouter.post('/instances/batch', async (req, res) => {
  const { refs } = (req.body ?? {}) as { refs?: WidgetInstanceRef[] };
  if (!Array.isArray(refs)) {
    res.status(400).json({ ok: false, error: 'Missing refs array' });
    return;
  }
  const instances = await pluginEngine.getBatchInstances(refs);
  res.json({ ok: true, instances });
});

apiRouter.delete('/instances/:instanceId', (req, res) => {
  pluginEngine.deleteInstance(req.params.instanceId);
  res.json({ ok: true });
});

apiRouter.get('/plugins/:id/data', async (req, res) => {
  try {
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    const instanceId = typeof req.query.instanceId === 'string' ? req.query.instanceId : undefined;
    const data = await pluginEngine.getPluginData(req.params.id, force, instanceId);
    res.json({ ok: true, envelope: data });
  } catch (err) {
    res.status(404).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/plugins/:id/action', async (req, res) => {
  try {
    const { action, payload, instanceId } = req.body as {
      action?: string;
      payload?: Record<string, unknown>;
      instanceId?: string;
    };
    if (!action) {
      res.status(400).json({ ok: false, error: 'Missing action name' });
      return;
    }
    const result = await pluginEngine.runAction(req.params.id, action, payload ?? {}, instanceId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/plugins/:id/config', (req, res) => {
  const { enabled, config, instanceId } = req.body as {
    enabled?: boolean;
    config?: Record<string, unknown>;
    instanceId?: string;
  };
  const updated = pluginEngine.updatePluginConfig(req.params.id, { enabled, config }, instanceId);
  if (!updated) {
    res.status(404).json({ ok: false, error: 'Plugin not found' });
    return;
  }
  res.json({ ok: true, instance: updated, plugin: updated });
});

// ----- Layouts API -----
apiRouter.get('/layouts', (_req, res) => {
  res.json({ ok: true, layouts: getSavedLayouts() });
});

apiRouter.put('/layouts', (req, res) => {
  const { layouts } = req.body as { layouts?: ResponsiveLayouts };
  if (!layouts) {
    res.status(400).json({ ok: false, error: 'Missing layouts' });
    return;
  }
  saveLayouts(layouts);
  res.json({ ok: true });
});

apiRouter.delete('/layouts', (_req, res) => {
  clearSavedLayouts();
  res.json({ ok: true });
});

// ----- Multi-Panel Workspaces API -----
apiRouter.get('/workspaces', (_req, res) => {
  res.json({ ok: true, workspaces: getSavedWorkspaces() });
});

apiRouter.put('/workspaces', (req, res) => {
  const { workspaces } = req.body as { workspaces?: WorkspacesState };
  if (!workspaces || !Array.isArray(workspaces.panels)) {
    res.status(400).json({ ok: false, error: 'Missing workspaces payload' });
    return;
  }
  saveWorkspaces(workspaces);
  res.json({ ok: true });
});

apiRouter.delete('/workspaces', (_req, res) => {
  clearSavedWorkspaces();
  res.json({ ok: true });
});

// ----- Open Notification API (callable by plugins & external scripts) -----
apiRouter.get('/notifications', (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  res.json({ ok: true, notifications: notificationService.getHistory(limit) });
});

apiRouter.post('/notifications/send', async (req, res) => {
  const payload = req.body as NotificationPayload;
  if (!payload?.title || !payload?.body) {
    res.status(400).json({ ok: false, error: 'title 和 body 不能为空' });
    return;
  }
  const record = await notificationService.send({
    title: payload.title,
    body: payload.body,
    level: payload.level ?? 'info',
    sourcePlugin: payload.sourcePlugin ?? 'open-api',
    channels: payload.channels,
    metadata: payload.metadata,
  });
  res.json({ ok: true, record });
});

apiRouter.post('/notifications/read', (req, res) => {
  const { ids } = (req.body ?? {}) as { ids?: string[] };
  notificationService.markRead(ids);
  res.json({ ok: true });
});

apiRouter.delete('/notifications', (_req, res) => {
  notificationService.clearAll();
  res.json({ ok: true });
});

// ----- Open NapCat (OneBot v11) API -----
apiRouter.get('/napcat/status', async (_req, res) => {
  const status = await napCatService.getStatus();
  res.json(status);
});

apiRouter.get('/napcat/groups', async (_req, res) => {
  const groups = await napCatService.getGroupList();
  res.json(groups);
});

apiRouter.post('/napcat/send', async (req, res) => {
  const { targetType, targetId, message } = req.body as {
    targetType?: 'private' | 'group' | 'default';
    targetId?: string | number;
    message?: string;
  };
  if (!message?.trim()) {
    res.status(400).json({ ok: false, error: '消息内容不能为空' });
    return;
  }
  if (targetType === 'private' && targetId) {
    res.json(await napCatService.sendPrivateMessage(targetId, message));
    return;
  }
  if (targetType === 'group' && targetId) {
    res.json(await napCatService.sendGroupMessage(targetId, message));
    return;
  }
  res.json(await napCatService.sendToDefaultTargets(message));
});

apiRouter.post('/napcat/call', async (req, res) => {
  const { action, params } = req.body as { action?: string; params?: Record<string, unknown> };
  if (!action) {
    res.status(400).json({ ok: false, error: '缺少 OneBot action 名称' });
    return;
  }
  res.json(await napCatService.callApi(action, params ?? {}));
});

// Incoming OneBot v11 HTTP POST webhook from NapCat
apiRouter.post('/napcat/webhook', (req, res) => {
  if (req.body && typeof req.body === 'object') {
    napCatService.handleIncomingWebhook(req.body);
  }
  res.json({ ok: true });
});

apiRouter.get('/napcat/events', (_req, res) => {
  res.json({ ok: true, events: napCatService.getRecentEvents() });
});

// ----- System Global Settings -----
apiRouter.get('/settings', (_req, res) => {
  res.json({ ok: true, settings: getGlobalSettings() });
});

apiRouter.put('/settings', (req, res) => {
  const updated = saveGlobalSettings(req.body ?? {});
  // Refresh all Screeps plugin instances whenever global Screeps server presets are updated
  if (req.body && typeof req.body === 'object' && 'screeps' in req.body) {
    void Promise.allSettled([
      pluginEngine.refreshPluginInstances('screeps-resources'),
      pluginEngine.refreshPluginInstances('screeps-progress'),
      pluginEngine.refreshPluginInstances('screeps-combat'),
      pluginEngine.refreshPluginInstances('screeps-resource-trend'),
    ]);
  }
  res.json({ ok: true, settings: updated });
});
