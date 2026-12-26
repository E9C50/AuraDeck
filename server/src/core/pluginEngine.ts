import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  NotificationPayload,
  PluginDataEnvelope,
  PluginInstanceState,
  PluginManifest,
  PluginStateSummary,
  WidgetInstanceRef,
} from '../../../shared/types.js';
import {
  deletePluginInstanceRecords,
  getPluginConfigRecord,
  listConfiguredInstanceIds,
  pluginStorageDelete,
  pluginStorageGet,
  pluginStorageSet,
  upsertPluginConfigRecord,
} from './db.js';
import { eventBus } from '../services/eventBus.js';
import { napCatService } from '../services/napcat.js';
import { notificationService } from '../services/notifications.js';

export interface ServerPluginContext {
  pluginId: string;
  instanceId: string;
  getConfig: <T extends Record<string, unknown> = Record<string, unknown>>() => T;
  setConfig: (patch: Record<string, unknown>) => Record<string, unknown>;
  storage: {
    get: <T = unknown>(key: string) => T | null;
    set: (key: string, value: unknown) => void;
    delete: (key: string) => void;
  };
  notify: (payload: Omit<NotificationPayload, 'sourcePlugin'>) => Promise<unknown>;
  napcat: typeof napCatService;
  fetchJson: <T = unknown>(url: string, init?: RequestInit & { timeoutMs?: number }) => Promise<T>;
  fetchText: (url: string, init?: RequestInit & { timeoutMs?: number }) => Promise<string>;
  broadcastUpdate: (envelope: PluginDataEnvelope) => void;
  logger: {
    info: (msg: string, ...args: unknown[]) => void;
    warn: (msg: string, ...args: unknown[]) => void;
    error: (msg: string, ...args: unknown[]) => void;
  };
}

export interface ServerPluginDefinition<TData = unknown> {
  manifest: PluginManifest;
  init?: (ctx: ServerPluginContext) => Promise<void> | void;
  fetchData: (ctx: ServerPluginContext) => Promise<Omit<PluginDataEnvelope<TData>, 'pluginId' | 'updatedAt'>>;
  handleAction?: (
    action: string,
    payload: Record<string, unknown>,
    ctx: ServerPluginContext
  ) => Promise<{ ok: boolean; message?: string; data?: unknown; refresh?: boolean }>;
}

/**
 * Multi-Instance Plugin Host Engine
 * Every widget card on a panel has an independent `instanceId` (e.g. `weather` or `weather__inst_123`),
 * with completely isolated SQLite config, isolated SQLite storage, isolated cache, and independent polling!
 */
class PluginEngine {
  private plugins = new Map<string, ServerPluginDefinition>();
  private cache = new Map<string, PluginDataEnvelope>(); // keyed by instanceId
  private timers = new Map<string, NodeJS.Timeout>(); // keyed by instanceId
  private inFlight = new Map<string, Promise<PluginDataEnvelope>>(); // keyed by instanceId
  private instancePluginMap = new Map<string, string>(); // instanceId -> pluginId

  resolvePluginId(instanceId: string, explicitPluginId?: string): string {
    if (explicitPluginId && this.plugins.has(explicitPluginId)) return explicitPluginId;
    const mapped = this.instancePluginMap.get(instanceId);
    if (mapped && this.plugins.has(mapped)) return mapped;
    const prefix = instanceId.split('__')[0];
    if (this.plugins.has(prefix)) return prefix;
    return instanceId;
  }

  register(plugin: ServerPluginDefinition): void {
    const id = plugin.manifest.id;
    this.plugins.set(id, plugin);
    this.instancePluginMap.set(id, id);

    const existing = getPluginConfigRecord(id);
    if (!existing) {
      const defaults = this.getDefaultConfig(plugin);
      upsertPluginConfigRecord(id, true, defaults);
    }
  }

  private getDefaultConfig(plugin: ServerPluginDefinition): Record<string, unknown> {
    const defaults: Record<string, unknown> = {};
    for (const field of plugin.manifest.configSchema) {
      if (field.defaultValue !== undefined) {
        defaults[field.key] = field.defaultValue;
      }
    }
    return defaults;
  }

  async loadExternalPlugins(externalDir: string): Promise<void> {
    if (!fs.existsSync(externalDir)) return;
    const entries = fs.readdirSync(externalDir, { withFileTypes: true });
    for (const entry of entries) {
      let targetFile: string | null = null;
      if (entry.isFile() && (entry.name.endsWith('.mjs') || entry.name.endsWith('.js'))) {
        targetFile = path.join(externalDir, entry.name);
      } else if (entry.isDirectory()) {
        const idxMjs = path.join(externalDir, entry.name, 'index.mjs');
        const idxJs = path.join(externalDir, entry.name, 'index.js');
        if (fs.existsSync(idxMjs)) targetFile = idxMjs;
        else if (fs.existsSync(idxJs)) targetFile = idxJs;
      }
      if (!targetFile) continue;

      try {
        const mod = await import(pathToFileURL(targetFile).href);
        const def: ServerPluginDefinition | undefined = mod.default ?? mod.plugin;
        if (def && def.manifest?.id && typeof def.fetchData === 'function') {
          def.manifest.isExternal = true;
          this.register(def);
          console.log(`[PluginEngine] Loaded external plugin: ${def.manifest.id}`);
        }
      } catch (err) {
        console.warn(`[PluginEngine] Failed to load external plugin ${targetFile}:`, err);
      }
    }
  }

  private createContext(pluginId: string, instanceId: string): ServerPluginContext {
    this.instancePluginMap.set(instanceId, pluginId);

    const getConfig = <T extends Record<string, unknown> = Record<string, unknown>>(): T => {
      const def = this.plugins.get(pluginId);
      const defaults = def ? this.getDefaultConfig(def) : {};
      const saved = getPluginConfigRecord(instanceId);
      return { ...defaults, ...(saved?.config ?? {}) } as T;
    };

    const setConfig = (patch: Record<string, unknown>) => {
      const saved = getPluginConfigRecord(instanceId);
      const merged = { ...(saved?.config ?? {}), ...patch };
      upsertPluginConfigRecord(instanceId, saved?.enabled ?? true, merged);
      return merged;
    };

    const fetchWithTimeout = async (url: string, init?: RequestInit & { timeoutMs?: number }) => {
      const controller = new AbortController();
      const timeoutMs = init?.timeoutMs ?? 8000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          ...init,
          headers: {
            'User-Agent': 'AuraDeck/1.0 (Minimalist Plugin Dashboard)',
            ...(init?.headers ?? {}),
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        return res;
      } finally {
        clearTimeout(timer);
      }
    };

    return {
      pluginId,
      instanceId,
      getConfig,
      setConfig,
      storage: {
        get: <T = unknown>(key: string) => pluginStorageGet<T>(instanceId, key),
        set: (key: string, value: unknown) => pluginStorageSet(instanceId, key, value),
        delete: (key: string) => pluginStorageDelete(instanceId, key),
      },
      notify: (payload) => notificationService.send({ ...payload, sourcePlugin: instanceId }),
      napcat: napCatService,
      fetchJson: async <T = unknown>(url: string, init?: RequestInit & { timeoutMs?: number }) => {
        const res = await fetchWithTimeout(url, init);
        return (await res.json()) as T;
      },
      fetchText: async (url: string, init?: RequestInit & { timeoutMs?: number }) => {
        const res = await fetchWithTimeout(url, init);
        return await res.text();
      },
      broadcastUpdate: (envelope: PluginDataEnvelope) => {
        const stamped = { ...envelope, pluginId, instanceId };
        this.cache.set(instanceId, stamped);
        eventBus.broadcast('plugin:update', stamped);
      },
      logger: {
        info: (msg, ...args) => console.log(`[Plugin:${instanceId}] ${msg}`, ...args),
        warn: (msg, ...args) => console.warn(`[Plugin:${instanceId}] ${msg}`, ...args),
        error: (msg, ...args) => console.error(`[Plugin:${instanceId}] ${msg}`, ...args),
      },
    };
  }

  async startAll(): Promise<void> {
    // 1. Initialize base plugins
    for (const [id, plugin] of this.plugins.entries()) {
      const ctx = this.createContext(id, id);
      if (plugin.init) {
        try {
          await plugin.init(ctx);
        } catch (err) {
          ctx.logger.error('Init failed:', err);
        }
      }
      this.schedulePolling(id, id);
      const state = getPluginConfigRecord(id);
      if (state?.enabled !== false) {
        void this.refreshInstance(id, id);
      }
    }

    // 2. Restore polling for any additional saved multi-instances
    for (const instId of listConfiguredInstanceIds()) {
      if (this.plugins.has(instId)) continue;
      const pluginId = this.resolvePluginId(instId);
      if (!this.plugins.has(pluginId)) continue;
      this.schedulePolling(pluginId, instId);
      void this.refreshInstance(pluginId, instId);
    }
  }

  private schedulePolling(pluginId: string, instanceId: string): void {
    const existing = this.timers.get(instanceId);
    if (existing) clearInterval(existing);

    const plugin = this.plugins.get(pluginId);
    if (!plugin?.manifest.pollIntervalMs || plugin.manifest.pollIntervalMs < 2000) return;

    const timer = setInterval(() => {
      const rec = getPluginConfigRecord(instanceId);
      if (rec && !rec.enabled) return;
      void this.refreshInstance(pluginId, instanceId);
    }, plugin.manifest.pollIntervalMs);
    this.timers.set(instanceId, timer);
  }

  async refreshInstance(pluginIdOrInstance: string, explicitInstanceId?: string): Promise<PluginDataEnvelope> {
    const instanceId = explicitInstanceId || pluginIdOrInstance;
    const pluginId = this.resolvePluginId(instanceId, explicitInstanceId ? pluginIdOrInstance : undefined);
    const plugin = this.plugins.get(pluginId);
    if (!plugin) {
      throw new Error(`Plugin not found: ${pluginId}`);
    }

    // Ensure polling timer exists for new instances
    if (!this.timers.has(instanceId) && plugin.manifest.pollIntervalMs && plugin.manifest.pollIntervalMs >= 2000) {
      this.schedulePolling(pluginId, instanceId);
    }

    const running = this.inFlight.get(instanceId);
    if (running) return running;

    const task = (async () => {
      const ctx = this.createContext(pluginId, instanceId);
      try {
        const result = await plugin.fetchData(ctx);
        const envelope: PluginDataEnvelope = {
          pluginId,
          instanceId,
          updatedAt: Date.now(),
          ...result,
        };
        this.cache.set(instanceId, envelope);
        eventBus.broadcast('plugin:update', envelope);
        return envelope;
      } catch (err) {
        const fallback: PluginDataEnvelope = {
          pluginId,
          instanceId,
          mode: 'demo',
          updatedAt: Date.now(),
          error: err instanceof Error ? err.message : String(err),
          data: this.cache.get(instanceId)?.data ?? null,
        };
        this.cache.set(instanceId, fallback);
        return fallback;
      } finally {
        this.inFlight.delete(instanceId);
      }
    })();

    this.inFlight.set(instanceId, task);
    return task;
  }

  async getPluginData(
    pluginId: string,
    forceRefresh = false,
    instanceId?: string
  ): Promise<PluginDataEnvelope> {
    const inst = instanceId || pluginId;
    if (!forceRefresh && this.cache.has(inst)) {
      return this.cache.get(inst)!;
    }
    return this.refreshInstance(pluginId, inst);
  }

  /** Refresh base instance and all configured multi-instances of a given pluginId */
  async refreshPluginInstances(targetPluginId: string): Promise<void> {
    if (!this.plugins.has(targetPluginId)) return;
    const ids = new Set<string>([targetPluginId]);
    for (const instId of listConfiguredInstanceIds()) {
      if (this.resolvePluginId(instId) === targetPluginId) {
        ids.add(instId);
      }
    }
    await Promise.allSettled(Array.from(ids).map((instId) => this.refreshInstance(targetPluginId, instId)));
  }

  async runAction(
    pluginId: string,
    action: string,
    payload: Record<string, unknown> = {},
    instanceId?: string
  ): Promise<{ ok: boolean; message?: string; data?: unknown; envelope?: PluginDataEnvelope }> {
    const inst = instanceId || pluginId;
    const resolvedPluginId = this.resolvePluginId(inst, pluginId);
    const plugin = this.plugins.get(resolvedPluginId);
    if (!plugin) return { ok: false, message: `Plugin not found: ${resolvedPluginId}` };
    if (!plugin.handleAction) return { ok: false, message: `Plugin ${resolvedPluginId} has no action handlers` };

    const ctx = this.createContext(resolvedPluginId, inst);
    const res = await plugin.handleAction(action, payload, ctx);
    let envelope: PluginDataEnvelope | undefined;
    if (res.refresh) {
      envelope = await this.refreshInstance(resolvedPluginId, inst);
    }
    return { ...res, envelope };
  }

  updatePluginConfig(
    pluginId: string,
    patch: { enabled?: boolean; config?: Record<string, unknown> },
    instanceId?: string
  ): PluginInstanceState | null {
    const inst = instanceId || pluginId;
    const resolvedPluginId = this.resolvePluginId(inst, pluginId);
    const plugin = this.plugins.get(resolvedPluginId);
    if (!plugin) return null;

    const current = getPluginConfigRecord(inst) ?? { enabled: true, config: this.getDefaultConfig(plugin) };
    const nextEnabled = patch.enabled ?? current.enabled;
    const nextConfig = patch.config ? { ...current.config, ...patch.config } : current.config;
    upsertPluginConfigRecord(inst, nextEnabled, nextConfig);
    this.instancePluginMap.set(inst, resolvedPluginId);

    if (nextEnabled) {
      this.schedulePolling(resolvedPluginId, inst);
      void this.refreshInstance(resolvedPluginId, inst);
    }
    return this.getInstanceState(resolvedPluginId, inst);
  }

  deleteInstance(instanceId: string): void {
    const timer = this.timers.get(instanceId);
    if (timer) {
      clearInterval(timer);
      this.timers.delete(instanceId);
    }
    this.cache.delete(instanceId);
    this.inFlight.delete(instanceId);
    // Keep base plugin default record if instanceId === pluginId; delete custom clones cleanly
    if (!this.plugins.has(instanceId)) {
      deletePluginInstanceRecords(instanceId);
      this.instancePluginMap.delete(instanceId);
    }
  }

  getInstanceState(pluginId: string, instanceId?: string): PluginInstanceState | null {
    const inst = instanceId || pluginId;
    const resolvedPluginId = this.resolvePluginId(inst, pluginId);
    const plugin = this.plugins.get(resolvedPluginId);
    if (!plugin) return null;

    // Ensure record exists for newly created instances
    if (!getPluginConfigRecord(inst)) {
      upsertPluginConfigRecord(inst, true, this.getDefaultConfig(plugin));
    }

    const ctx = this.createContext(resolvedPluginId, inst);
    return {
      instanceId: inst,
      pluginId: resolvedPluginId,
      manifest: plugin.manifest,
      config: ctx.getConfig(),
      latestData: this.cache.get(inst) ?? null,
    };
  }

  async getBatchInstances(refs: WidgetInstanceRef[]): Promise<PluginInstanceState[]> {
    const out: PluginInstanceState[] = [];
    for (const ref of refs) {
      const state = this.getInstanceState(ref.pluginId, ref.instanceId);
      if (!state) continue;
      if (!state.latestData) {
        try {
          state.latestData = await this.getPluginData(ref.pluginId, false, ref.instanceId);
        } catch {
          // ignore
        }
      }
      out.push(state);
    }
    return out;
  }

  getPluginSummary(pluginId: string): PluginStateSummary | null {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) return null;
    const ctx = this.createContext(pluginId, pluginId);
    const saved = getPluginConfigRecord(pluginId);
    return {
      manifest: plugin.manifest,
      enabled: saved?.enabled ?? true,
      config: ctx.getConfig(),
      latestData: this.cache.get(pluginId) ?? null,
    };
  }

  listPlugins(): PluginStateSummary[] {
    const out: PluginStateSummary[] = [];
    for (const id of this.plugins.keys()) {
      const summary = this.getPluginSummary(id);
      if (summary) out.push(summary);
    }
    return out;
  }
}

export const pluginEngine = new PluginEngine();
