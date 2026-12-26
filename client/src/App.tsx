import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import GridLayout, { type Layout } from 'react-grid-layout';
import {
  Bell,
  LayoutGrid,
  Lock,
  Monitor,
  Moon,
  Plus,
  Puzzle,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Tablet,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  GlobalSettings,
  GridLayoutItem,
  NotificationRecord,
  PluginDataEnvelope,
  PluginInstanceState,
  PluginStateSummary,
  ResponsiveLayouts,
  WidgetInstanceRef,
  WorkspacePanel,
  WorkspacesState,
} from '@shared/types';
import { api, pushLocalSystemNotification, subscribeEvents } from './services/api';
import { getPluginWidget } from './sdk/registry';
import { ActionButton } from './sdk/ui';
import { NotificationCenter, ToastStack } from './components/NotificationCenter';
import { PluginConfigModal, PluginManagerModal } from './components/PluginConfigModal';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';

// Three independent device layout profiles — saved ONLY per browser in localStorage (never cross-device synced!)
type DeviceProfile = 'desktop' | 'tablet' | 'mobile';
type BrowserLayoutsStore = Record<DeviceProfile, Record<string, GridLayoutItem[]>>;

const BROWSER_LAYOUTS_STORAGE_KEY = 'auradeck_browser_layouts_v1';
const BROWSER_ACTIVE_PANEL_KEY = 'auradeck_active_panel_v1';

const GRID_MARGIN: [number, number] = [6, 6];
const GRID_PADDING: [number, number] = [10, 10];

const DEVICE_PROFILE_SPEC: Record<
  DeviceProfile,
  {
    label: string;
    cols: number;
    staticViewport: boolean;
    minW: number;
    minH: number;
  }
> = {
  desktop: { label: '电脑版', cols: 48, staticViewport: true, minW: 5, minH: 4 },
  tablet: { label: '平板版', cols: 24, staticViewport: false, minW: 6, minH: 4 },
  mobile: { label: '手机版', cols: 12, staticViewport: false, minW: 6, minH: 4 },
};

const DEFAULT_SETTINGS: GlobalSettings = {
  napcat: { enabled: false, httpUrl: 'http://127.0.0.1:3000', token: '', defaultUserId: '', defaultGroupId: '' },
  email: { enabled: false, host: 'smtp.qq.com', port: 465, secure: true, user: '', pass: '', from: '', to: '' },
  notifications: { enabled: true, sound: true, defaultChannels: ['system'] },
  appearance: { theme: 'light', wallpaper: 'aurora', blurIntensity: 'normal', compactMobile: false },
  screeps: { servers: [] },
};

function getDeviceProfileForWidth(width: number): DeviceProfile {
  if (width >= 1024) return 'desktop';
  if (width >= 640) return 'tablet';
  return 'mobile';
}

function emptyBrowserLayoutsStore(): BrowserLayoutsStore {
  return { desktop: {}, tablet: {}, mobile: {} };
}

function loadBrowserLayoutsStore(): BrowserLayoutsStore {
  try {
    const raw = localStorage.getItem(BROWSER_LAYOUTS_STORAGE_KEY);
    if (!raw) return emptyBrowserLayoutsStore();
    const parsed = JSON.parse(raw) as Partial<BrowserLayoutsStore>;
    return {
      desktop: parsed.desktop && typeof parsed.desktop === 'object' ? parsed.desktop : {},
      tablet: parsed.tablet && typeof parsed.tablet === 'object' ? parsed.tablet : {},
      mobile: parsed.mobile && typeof parsed.mobile === 'object' ? parsed.mobile : {},
    };
  } catch {
    return emptyBrowserLayoutsStore();
  }
}

function saveBrowserLayoutsStore(store: BrowserLayoutsStore): void {
  try {
    localStorage.setItem(BROWSER_LAYOUTS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

function preferredCardSizeForDevice(pluginId: string, profile: DeviceProfile): { w: number; h: number } {
  if (profile === 'mobile') {
    if (pluginId === 'screeps-resources') return { w: 12, h: 14 };
    if (['ai-quota', 'github-activity', 'calendar', 'schedule', 'screeps-resource-trend'].includes(pluginId)) {
      return { w: 12, h: 10 };
    }
    return { w: 12, h: 8 };
  }
  if (profile === 'tablet') {
    if (pluginId === 'screeps-resources') return { w: 24, h: 13 };
    if (['ai-quota', 'github-activity', 'calendar', 'schedule', 'screeps-resource-trend'].includes(pluginId)) {
      return { w: 12, h: 9 };
    }
    return { w: 12, h: 7 };
  }
  // Desktop (48 cols)
  if (pluginId === 'screeps-resources') return { w: 26, h: 16 };
  if (pluginId === 'screeps-resource-trend') return { w: 12, h: 9 };
  if (['ai-quota', 'github-activity'].includes(pluginId)) return { w: 11, h: 9 };
  if (['weather', 'server-monitor', 'screeps-progress', 'screeps-combat'].includes(pluginId)) {
    return { w: 11, h: 5 };
  }
  return { w: 11, h: 6 };
}

function getPanelWidgets(panel: WorkspacePanel): WidgetInstanceRef[] {
  if (panel.widgets && panel.widgets.length > 0) return panel.widgets;
  return (panel.pluginIds ?? []).map((id) => ({
    instanceId: id,
    pluginId: id.split('__')[0],
  }));
}

function buildResponsiveForPanel(
  widgets: WidgetInstanceRef[],
  lgPreset: Record<string, { x: number; y: number; w: number; h: number; minW?: number; minH?: number }>,
  targetRows: number
): ResponsiveLayouts {
  const safeRows = Math.max(12, targetRows);
  const halfH = Math.max(5, Math.floor(safeRows / 2));

  let cursorX = 0;
  let cursorY = 0;

  const lg: GridLayoutItem[] = widgets.map((wRef) => {
    const pre = lgPreset[wRef.instanceId];
    if (pre) {
      return {
        i: wRef.instanceId,
        x: pre.x,
        y: pre.y,
        w: pre.w,
        h: pre.h,
        minW: pre.minW ?? 5,
        minH: pre.minH ?? 4,
      };
    }
    const w = 12;
    const h = halfH;
    if (cursorX + w > 48) {
      cursorX = 0;
      cursorY = Math.min(safeRows - h, cursorY + h);
    }
    const item: GridLayoutItem = { i: wRef.instanceId, x: cursorX, y: cursorY, w, h, minW: 5, minH: 4 };
    cursorX += w;
    return item;
  });

  const mdRowsPerItem = Math.max(4, Math.floor(safeRows / Math.max(1, Math.ceil(widgets.length / 2))));
  const md: GridLayoutItem[] = widgets.map((wRef, idx) => ({
    i: wRef.instanceId,
    x: (idx % 2) * 12,
    y: Math.min(safeRows - mdRowsPerItem, Math.floor(idx / 2) * mdRowsPerItem),
    w: 12,
    h: mdRowsPerItem,
    minW: 5,
    minH: 4,
  }));

  const smRowsPerItem = Math.max(3, Math.floor(safeRows / Math.max(1, Math.ceil(widgets.length / 2))));
  const sm: GridLayoutItem[] = widgets.map((wRef, idx) => ({
    i: wRef.instanceId,
    x: (idx % 2) * 6,
    y: Math.min(safeRows - smRowsPerItem, Math.floor(idx / 2) * smRowsPerItem),
    w: 6,
    h: smRowsPerItem,
    minW: 3,
    minH: 3,
  }));

  const xsRowsPerItem = Math.max(3, Math.floor(safeRows / Math.max(1, Math.ceil(widgets.length / 2))));
  const xs: GridLayoutItem[] = widgets.map((wRef, idx) => ({
    i: wRef.instanceId,
    x: (idx % 2) * 3,
    y: Math.min(safeRows - xsRowsPerItem, Math.floor(idx / 2) * xsRowsPerItem),
    w: 3,
    h: xsRowsPerItem,
    minW: 2,
    minH: 3,
  }));

  return { lg, md, sm, xs };
}

function buildDefaultWorkspaces(plugins: PluginStateSummary[], maxRows: number): WorkspacesState {
  const allIds = new Set(plugins.map((p) => p.manifest.id));
  const pickWidgets = (ids: string[]): WidgetInstanceRef[] =>
    ids.filter((id) => allIds.has(id)).map((id) => ({ instanceId: id, pluginId: id }));

  const R = Math.max(14, maxRows);
  const topH = Math.floor(R * 0.48);
  const botH = R - topH;
  const tallTopH = Math.floor(R * 0.56);
  const shortBotH = R - tallTopH;

  const overviewW = pickWidgets([
    'calendar',
    'schedule',
    'ai-quota',
    'github-activity',
    'server-monitor',
    'screeps-combat',
    'weather',
    'hot-search',
  ]);
  const workW = pickWidgets(['calendar', 'schedule', 'github-activity', 'ai-quota']);
  const opsW = pickWidgets(['server-monitor', 'ai-quota', 'github-activity', 'screeps-combat']);
  const screepsW = pickWidgets(['screeps-progress', 'screeps-resources', 'screeps-combat']);
  const feedW = pickWidgets(['hot-search', 'news-aggregator', 'weather']);

  const panels: WorkspacePanel[] = [
    {
      id: 'overview',
      name: '总览',
      pluginIds: overviewW.map((w) => w.instanceId),
      widgets: overviewW,
      layouts: buildResponsiveForPanel(
        overviewW,
        {
          calendar: { x: 0, y: 0, w: 10, h: topH },
          schedule: { x: 10, y: 0, w: 18, h: topH },
          'ai-quota': { x: 28, y: 0, w: 10, h: topH },
          'server-monitor': { x: 38, y: 0, w: 10, h: topH },
          'github-activity': { x: 0, y: topH, w: 14, h: botH },
          'screeps-combat': { x: 14, y: topH, w: 14, h: botH },
          'hot-search': { x: 28, y: topH, w: 11, h: botH },
          weather: { x: 39, y: topH, w: 9, h: botH },
        },
        R
      ),
    },
    {
      id: 'work',
      name: '工作',
      pluginIds: workW.map((w) => w.instanceId),
      widgets: workW,
      layouts: buildResponsiveForPanel(
        workW,
        {
          calendar: { x: 0, y: 0, w: 14, h: R },
          schedule: { x: 14, y: 0, w: 34, h: topH },
          'github-activity': { x: 14, y: topH, w: 17, h: botH },
          'ai-quota': { x: 31, y: topH, w: 17, h: botH },
        },
        R
      ),
    },
    {
      id: 'screeps',
      name: 'Screeps',
      pluginIds: screepsW.map((w) => w.instanceId),
      widgets: screepsW,
      layouts: buildResponsiveForPanel(
        screepsW,
        {
          'screeps-progress': { x: 0, y: 0, w: 16, h: R },
          'screeps-resources': { x: 16, y: 0, w: 16, h: R },
          'screeps-combat': { x: 32, y: 0, w: 16, h: R },
        },
        R
      ),
    },
    {
      id: 'ops',
      name: '监控',
      pluginIds: opsW.map((w) => w.instanceId),
      widgets: opsW,
      layouts: buildResponsiveForPanel(
        opsW,
        {
          'server-monitor': { x: 0, y: 0, w: 16, h: tallTopH },
          'ai-quota': { x: 16, y: 0, w: 16, h: tallTopH },
          'screeps-combat': { x: 32, y: 0, w: 16, h: R },
          'github-activity': { x: 0, y: tallTopH, w: 32, h: shortBotH },
        },
        R
      ),
    },
    {
      id: 'feed',
      name: '资讯',
      pluginIds: feedW.map((w) => w.instanceId),
      widgets: feedW,
      layouts: buildResponsiveForPanel(
        feedW,
        {
          'hot-search': { x: 0, y: 0, w: 20, h: R },
          'news-aggregator': { x: 20, y: 0, w: 18, h: R },
          weather: { x: 38, y: 0, w: 10, h: R },
        },
        R
      ),
    },
  ];

  return { activeId: 'overview', panels };
}

function findFreeGridSlot(
  existing: GridLayoutItem[],
  cols: number,
  maxRows: number | null,
  w: number,
  h: number
): { x: number; y: number; w: number; h: number } | null {
  const trySizes: Array<[number, number]> =
    maxRows !== null
      ? [
          [w, h],
          [Math.max(5, Math.floor(w * 0.75)), Math.max(4, Math.floor(h * 0.75))],
          [Math.min(6, cols), 5],
          [Math.min(5, cols), 4],
        ]
      : [[w, h]];

  const collides = (ax: number, ay: number, aw: number, ah: number) =>
    existing.some((b) => ax < b.x + b.w && ax + aw > b.x && ay < b.y + b.h && ay + ah > b.y);

  const maxExistingY = existing.reduce((m, b) => Math.max(m, b.y + b.h), 0);

  for (const [tw, th] of trySizes) {
    const cw = Math.min(tw, cols);
    const ch = maxRows !== null ? Math.min(th, maxRows) : th;
    const searchMaxY = maxRows !== null ? maxRows - ch : maxExistingY + 40;
    for (let y = 0; y <= searchMaxY; y++) {
      for (let x = 0; x <= cols - cw; x++) {
        if (!collides(x, y, cw, ch)) {
          return { x, y, w: cw, h: ch };
        }
      }
    }
  }
  return null;
}

function buildDefaultLayoutForDevice(
  widgets: WidgetInstanceRef[],
  profile: DeviceProfile,
  desktopMaxRows: number,
  desktopSeed?: GridLayoutItem[]
): GridLayoutItem[] {
  const spec = DEVICE_PROFILE_SPEC[profile];

  // For desktop first load in this browser, seed cleanly from server's lg layout if present
  if (profile === 'desktop' && desktopSeed && desktopSeed.length > 0) {
    const widgetSet = new Set(widgets.map((w) => w.instanceId));
    const seeded = desktopSeed
      .filter((it) => widgetSet.has(it.i))
      .map((it) => ({
        i: it.i,
        x: Math.max(0, Math.min(spec.cols - Math.min(it.w, spec.cols), it.x)),
        y: Math.max(0, it.y),
        w: Math.max(spec.minW, Math.min(spec.cols, it.w)),
        h: Math.max(spec.minH, it.h),
        minW: spec.minW,
        minH: spec.minH,
      }));
    const seededIds = new Set(seeded.map((it) => it.i));
    for (const wRef of widgets) {
      if (seededIds.has(wRef.instanceId)) continue;
      const pref = preferredCardSizeForDevice(wRef.pluginId, 'desktop');
      const slot = findFreeGridSlot(seeded, spec.cols, desktopMaxRows, pref.w, pref.h) ?? {
        x: 0,
        y: seeded.reduce((m, b) => Math.max(m, b.y + b.h), 0),
        w: Math.min(pref.w, spec.cols),
        h: pref.h,
      };
      seeded.push({ i: wRef.instanceId, ...slot, minW: spec.minW, minH: spec.minH });
    }
    return seeded;
  }

  // Fresh, spacious, non-overlapping layout tailored to tablet (24 cols) / mobile (12 cols) / desktop (48 cols)
  const placed: GridLayoutItem[] = [];
  for (const wRef of widgets) {
    const pref = preferredCardSizeForDevice(wRef.pluginId, profile);
    const slot = findFreeGridSlot(
      placed,
      spec.cols,
      profile === 'desktop' ? desktopMaxRows : null,
      pref.w,
      pref.h
    ) ?? {
      x: 0,
      y: placed.reduce((m, b) => Math.max(m, b.y + b.h), 0),
      w: Math.min(pref.w, spec.cols),
      h: pref.h,
    };
    placed.push({
      i: wRef.instanceId,
      x: slot.x,
      y: slot.y,
      w: slot.w,
      h: slot.h,
      minW: spec.minW,
      minH: spec.minH,
    });
  }
  return placed;
}

/**
 * Reconcile this browser's local layout for (profile, panel) with the server-synced widget list:
 * - Preserves EVERY existing card's local position/size untouched
 * - Drops cards deleted on another device
 * - Auto-places ONLY cards newly added on another device
 */
function reconcileLayoutForDevice(
  panel: WorkspacePanel,
  profile: DeviceProfile,
  savedLocal: GridLayoutItem[] | undefined,
  desktopMaxRows: number
): GridLayoutItem[] {
  const widgets = getPanelWidgets(panel);
  const spec = DEVICE_PROFILE_SPEC[profile];

  if (!savedLocal || savedLocal.length === 0) {
    return buildDefaultLayoutForDevice(widgets, profile, desktopMaxRows, panel.layouts?.lg);
  }

  const widgetIds = new Set(widgets.map((w) => w.instanceId));
  const kept: GridLayoutItem[] = savedLocal
    .filter((it) => widgetIds.has(it.i))
    .map((it) => {
      const w = Math.max(spec.minW, Math.min(spec.cols, it.w));
      const x = Math.max(0, Math.min(spec.cols - w, it.x));
      return {
        ...it,
        x,
        y: Math.max(0, it.y),
        w,
        h: Math.max(spec.minH, it.h),
        minW: spec.minW,
        minH: spec.minH,
      };
    });

  const keptIds = new Set(kept.map((it) => it.i));
  for (const wRef of widgets) {
    if (keptIds.has(wRef.instanceId)) continue;
    const pref = preferredCardSizeForDevice(wRef.pluginId, profile);
    const slot = findFreeGridSlot(
      kept,
      spec.cols,
      profile === 'desktop' ? desktopMaxRows : null,
      pref.w,
      pref.h
    ) ?? {
      x: 0,
      y: kept.reduce((m, b) => Math.max(m, b.y + b.h), 0),
      w: Math.min(pref.w, spec.cols),
      h: pref.h,
    };
    kept.push({
      i: wRef.instanceId,
      x: slot.x,
      y: slot.y,
      w: slot.w,
      h: slot.h,
      minW: spec.minW,
      minH: spec.minH,
    });
  }

  return kept;
}

/** In-memory display clamping for desktop static viewport ONLY — NEVER persisted back over saved coordinates! */
function clampDesktopDisplayOnly(items: GridLayoutItem[], maxRows: number): GridLayoutItem[] {
  const safeMax = Math.max(8, maxRows);
  const maxBottom = items.reduce((m, it) => Math.max(m, it.y + it.h), 0);
  if (maxBottom <= safeMax) return items;
  const scaleY = safeMax / maxBottom;
  return items.map((it) => {
    const h = Math.max(3, Math.min(safeMax, Math.floor(it.h * scaleY)));
    const y = Math.max(0, Math.min(safeMax - h, Math.floor(it.y * scaleY)));
    return { ...it, y, h, minH: Math.min(it.minH ?? 4, h) };
  });
}

function normalizeWorkspaces(ws: WorkspacesState): WorkspacesState {
  return {
    ...ws,
    panels: ws.panels.map((p) => {
      const widgets = getPanelWidgets(p);
      return {
        ...p,
        widgets,
        pluginIds: widgets.map((w) => w.instanceId),
      };
    }),
  };
}

const SquareGridBackdrop: React.FC<{
  cols: number;
  rows: number;
  cellSize: number;
}> = ({ cols, rows, cellSize }) => {
  const stepX = cellSize + GRID_MARGIN[0];
  const stepY = cellSize + GRID_MARGIN[1];
  const totalW = Math.max(0, cols * stepX - GRID_MARGIN[0]);
  const totalH = Math.max(0, rows * stepY - GRID_MARGIN[1]);

  return (
    <svg
      aria-hidden="true"
      width={totalW}
      height={totalH}
      className="square-grid-backdrop pointer-events-none absolute z-0"
      style={{ left: GRID_PADDING[0], top: GRID_PADDING[1] }}
    >
      <defs>
        <pattern id="aura-square-grid" width={stepX} height={stepY} patternUnits="userSpaceOnUse">
          <rect
            x="0.5"
            y="0.5"
            width={Math.max(4, cellSize - 1)}
            height={Math.max(4, cellSize - 1)}
            rx="5"
            fill="var(--grid-cell-fill-active)"
            stroke="var(--grid-cell-border-active)"
            strokeWidth="1"
            strokeDasharray="2.5 2.5"
          />
        </pattern>
      </defs>
      <rect width={totalW} height={totalH} fill="url(#aura-square-grid)" />
    </svg>
  );
};

export default function App() {
  const [plugins, setPlugins] = useState<PluginStateSummary[]>([]);
  const [instancesMap, setInstancesMap] = useState<Record<string, PluginInstanceState>>({});
  const [workspaces, setWorkspaces] = useState<WorkspacesState>({ activeId: 'overview', panels: [] });
  const [browserLayouts, setBrowserLayouts] = useState<BrowserLayoutsStore>(loadBrowserLayoutsStore);
  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_SETTINGS);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});

  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const [layoutLocked, setLayoutLocked] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addingPanel, setAddingPanel] = useState(false);
  const [newPanelName, setNewPanelName] = useState('');

  const [notifOpen, setNotifOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('appearance');
  const [pluginMgrOpen, setPluginMgrOpen] = useState(false);
  const [configInstanceId, setConfigInstanceId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Array<{ id: string; title: string; body?: string; level?: string }>>([]);
  const formatFullDateTime = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const w = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return { datePart: `${y}年${m}月${d}日 ${w}`, timePart: `${hh}:${mm}:${ss}` };
  };

  const [clock, setClock] = useState(formatFullDateTime);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? Math.max(400, window.innerHeight - 56) : 840,
  }));

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setCanvasSize({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const deviceProfile = useMemo(() => getDeviceProfileForWidth(canvasSize.w), [canvasSize.w]);
  const deviceSpec = DEVICE_PROFILE_SPEC[deviceProfile];
  const cols = deviceSpec.cols;
  const squareCellSize = useMemo(() => {
    const usableW = canvasSize.w - GRID_PADDING[0] * 2 - GRID_MARGIN[0] * (cols - 1);
    return Math.max(16, usableW / cols);
  }, [canvasSize.w, cols]);

  const maxRows = useMemo(() => {
    const usableH = canvasSize.h - GRID_PADDING[1] * 2;
    return Math.max(8, Math.floor((usableH + GRID_MARGIN[1]) / (squareCellSize + GRID_MARGIN[1])));
  }, [canvasSize.h, squareCellSize]);

  const maxRowsRef = useRef(maxRows);
  maxRowsRef.current = maxRows;

  const updateBrowserLayouts = useCallback((updater: (prev: BrowserLayoutsStore) => BrowserLayoutsStore) => {
    setBrowserLayouts((prev) => {
      const next = updater(prev);
      saveBrowserLayoutsStore(next);
      return next;
    });
  }, []);

  const saveTimer = useRef<number | null>(null);
  const initializedRef = useRef(false);

  const persistWorkspaces = useCallback((next: WorkspacesState) => {
    if (!initializedRef.current) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void api.saveWorkspaces(next);
    }, 350);
  }, []);

  const pushToast = useCallback((title: string, body?: string, level?: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [{ id, title, body, level }, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const hydratePanelInstances = useCallback(async (refs: WidgetInstanceRef[]) => {
    if (refs.length === 0) return;
    try {
      const res = await api.getBatchInstances(refs);
      setInstancesMap((prev) => {
        const next = { ...prev };
        for (const inst of res.instances) {
          next[inst.instanceId] = inst;
        }
        return next;
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => {
      setClock(formatFullDateTime());
    }, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuOpen]);

  const isDarkActive = useMemo(() => {
    if (settings.appearance.theme === 'dark') return true;
    if (settings.appearance.theme === 'light') return false;
    return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }, [settings.appearance.theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDarkActive);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDarkActive ? '#090c14' : '#f3f6fb');
  }, [isDarkActive]);

  // Initial load
  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const [pRes, wRes, sRes, nRes] = await Promise.all([
          api.getPlugins(),
          api.getWorkspaces(),
          api.getSettings(),
          api.getNotifications(),
        ]);
        if (!alive) return;
        setPlugins(pRes.plugins);

        // Seed base instancesMap from base plugins
        const initialMap: Record<string, PluginInstanceState> = {};
        for (const p of pRes.plugins) {
          initialMap[p.manifest.id] = {
            instanceId: p.manifest.id,
            pluginId: p.manifest.id,
            manifest: p.manifest,
            config: p.config,
            latestData: p.latestData,
          };
        }
        setInstancesMap(initialMap);

        const wsRaw =
          wRes.workspaces && wRes.workspaces.panels.length > 0
            ? normalizeWorkspaces(wRes.workspaces)
            : buildDefaultWorkspaces(pRes.plugins, maxRowsRef.current);

        // Keep active panel selection per browser when valid, falling back to server default
        let localActiveId = wsRaw.activeId;
        try {
          const savedActive = localStorage.getItem(BROWSER_ACTIVE_PANEL_KEY);
          if (savedActive && wsRaw.panels.some((p) => p.id === savedActive)) {
            localActiveId = savedActive;
          }
        } catch {
          // ignore
        }
        const ws: WorkspacesState = { ...wsRaw, activeId: localActiveId };
        setWorkspaces(ws);
        setSettings(sRes.settings);
        setNotifications(nRes.notifications);
        initializedRef.current = true;

        // Hydrate any custom/multi instances across all panels
        const allRefs: WidgetInstanceRef[] = [];
        const seen = new Set<string>();
        for (const panel of ws.panels) {
          for (const ref of getPanelWidgets(panel)) {
            if (!seen.has(ref.instanceId)) {
              seen.add(ref.instanceId);
              allRefs.push(ref);
            }
          }
        }
        void hydratePanelInstances(allRefs);
      } catch (err) {
        pushToast('连接后端失败', err instanceof Error ? err.message : String(err), 'critical');
      }
    }
    void load();
    return () => {
      alive = false;
    };
  }, [hydratePanelInstances, pushToast]);

  // Real-time SSE updates keyed strictly by instanceId
  useEffect(() => {
    const unsub = subscribeEvents((evt) => {
      if (evt.type === 'plugin:update') {
        const envelope = evt.payload as PluginDataEnvelope;
        const instKey = envelope.instanceId || envelope.pluginId;
        setInstancesMap((prev) => {
          const cur = prev[instKey];
          if (!cur) return prev;
          return { ...prev, [instKey]: { ...cur, latestData: envelope } };
        });
      } else if (evt.type === 'notification:new') {
        const record = evt.payload as NotificationRecord;
        setNotifications((prev) => [record, ...prev.filter((r) => r.id !== record.id)].slice(0, 60));
        pushToast(record.title, record.body, record.level);
        void pushLocalSystemNotification(record);
      }
    });
    return unsub;
  }, [pushToast]);

  const activePanel: WorkspacePanel | undefined = useMemo(
    () => workspaces.panels.find((p) => p.id === workspaces.activeId) ?? workspaces.panels[0],
    [workspaces]
  );

  const activeWidgets = useMemo(() => (activePanel ? getPanelWidgets(activePanel) : []), [activePanel]);

  // Active layout for THIS browser + THIS device profile (desktop / tablet / mobile), reconciled with server-synced widgets
  const activeDeviceLayout = useMemo(() => {
    if (!activePanel) return [] as GridLayoutItem[];
    const savedLocal = browserLayouts[deviceProfile]?.[activePanel.id];
    const reconciled = reconcileLayoutForDevice(activePanel, deviceProfile, savedLocal, maxRows);
    return deviceSpec.staticViewport ? clampDesktopDisplayOnly(reconciled, maxRows) : reconciled;
  }, [activePanel, browserLayouts, deviceProfile, deviceSpec.staticViewport, maxRows]);

  const backdropRows = useMemo(() => {
    if (deviceSpec.staticViewport) return maxRows;
    const contentBottom = activeDeviceLayout.reduce((m, it) => Math.max(m, it.y + it.h), 0);
    return Math.max(maxRows, contentBottom + 4);
  }, [deviceSpec.staticViewport, maxRows, activeDeviceLayout]);

  const handleRefreshInstance = useCallback(async (pluginId: string, instanceId: string) => {
    setLoadingMap((m) => ({ ...m, [instanceId]: true }));
    try {
      const res = await api.refreshPlugin(pluginId, instanceId);
      setInstancesMap((prev) => {
        const cur = prev[instanceId];
        if (!cur) return prev;
        return { ...prev, [instanceId]: { ...cur, latestData: res.envelope } };
      });
    } finally {
      setLoadingMap((m) => ({ ...m, [instanceId]: false }));
    }
  }, []);

  const handleInstanceAction = useCallback(
    async (pluginId: string, instanceId: string, action: string, payload: Record<string, unknown> = {}) => {
      setLoadingMap((m) => ({ ...m, [instanceId]: true }));
      try {
        const res = await api.runPluginAction(pluginId, action, payload, instanceId);
        if (res.envelope) {
          setInstancesMap((prev) => {
            const cur = prev[instanceId];
            if (!cur) return prev;
            return { ...prev, [instanceId]: { ...cur, latestData: res.envelope! } };
          });
        }
        // Keep base calendar & schedule synced
        if (pluginId === 'schedule') {
          void handleRefreshInstance('calendar', 'calendar');
        } else if (pluginId === 'calendar') {
          void handleRefreshInstance('schedule', 'schedule');
        }
        if (res.message) pushToast(res.message);
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        pushToast('操作失败', msg, 'critical');
        return { ok: false, message: msg };
      } finally {
        setLoadingMap((m) => ({ ...m, [instanceId]: false }));
      }
    },
    [handleRefreshInstance, pushToast]
  );

  const handleSwitchPanel = (panelId: string) => {
    try {
      localStorage.setItem(BROWSER_ACTIVE_PANEL_KEY, panelId);
    } catch {
      // ignore
    }
    setWorkspaces((prev) => ({ ...prev, activeId: panelId }));
    const target = workspaces.panels.find((p) => p.id === panelId);
    if (target) void hydratePanelInstances(getPanelWidgets(target));
  };

  /**
   * Persist layout ONLY when the user finishes dragging or resizing a card,
   * and ONLY into THIS browser's localStorage under the active device profile (desktop / tablet / mobile).
   * Never syncs card geometry back to server or other browsers/devices!
   */
  const commitActiveDeviceLayout = useCallback(
    (nextLayout: Layout[]) => {
      if (!initializedRef.current || !activePanel) return;
      const spec = DEVICE_PROFILE_SPEC[deviceProfile];
      const cleaned: GridLayoutItem[] = nextLayout.map((it) => ({
        i: it.i,
        x: Math.max(0, Math.min(spec.cols - Math.min(it.w, spec.cols), it.x)),
        y: Math.max(0, it.y),
        w: Math.max(spec.minW, Math.min(spec.cols, it.w)),
        h: Math.max(spec.minH, it.h),
        minW: spec.minW,
        minH: spec.minH,
      }));
      updateBrowserLayouts((prev) => ({
        ...prev,
        [deviceProfile]: {
          ...prev[deviceProfile],
          [activePanel.id]: cleaned,
        },
      }));
    },
    [activePanel, deviceProfile, updateBrowserLayouts]
  );

  const handleResetCurrentDeviceLayout = () => {
    if (!activePanel) return;
    const fresh = buildDefaultLayoutForDevice(
      activeWidgets,
      deviceProfile,
      maxRowsRef.current,
      deviceProfile === 'desktop' ? activePanel.layouts?.lg : undefined
    );
    updateBrowserLayouts((prev) => ({
      ...prev,
      [deviceProfile]: {
        ...prev[deviceProfile],
        [activePanel.id]: fresh,
      },
    }));
    setMenuOpen(false);
    pushToast(`已重置本机「${deviceSpec.label}」排版`, '其他设备及卡片配置不受影响');
  };

  /**
   * Add a brand-new independent card instance of ANY plugin onto the active panel!
   * When duplicated from an existing card (`sourceInstanceId`), keeps the EXACT same width & height as that card!
   */
  const handleAddWidgetInstance = async (pluginId: string, sourceInstanceId?: string) => {
    if (!activePanel) return;

    const currentWidgets = getPanelWidgets(activePanel);
    const alreadyHasBase = currentWidgets.some((w) => w.instanceId === pluginId);
    const instanceId = alreadyHasBase
      ? `${pluginId}__${Date.now().toString(36).slice(-5)}`
      : pluginId;

    const srcItem = sourceInstanceId
      ? activeDeviceLayout.find((it) => it.i === sourceInstanceId)
      : undefined;
    const pref = srcItem
      ? { w: Math.min(deviceSpec.cols, srcItem.w), h: srcItem.h }
      : preferredCardSizeForDevice(pluginId, deviceProfile);

    // When duplicating from a card, strictly look for an exact-size slot first so size stays identical
    const exactOnly = Boolean(srcItem);
    let freeSlot = exactOnly
      ? findFreeGridSlot(
          activeDeviceLayout,
          deviceSpec.cols,
          deviceSpec.staticViewport ? maxRowsRef.current : null,
          pref.w,
          pref.h
        )
      : null;

    if (exactOnly && freeSlot && (freeSlot.w !== pref.w || freeSlot.h !== pref.h)) {
      // Check if an exact-size slot wasn't available in static viewport; keep exact size if non-static
      if (!deviceSpec.staticViewport) {
        freeSlot = {
          x: 0,
          y: activeDeviceLayout.reduce((m, b) => Math.max(m, b.y + b.h), 0),
          w: pref.w,
          h: pref.h,
        };
      }
    }

    if (!exactOnly) {
      freeSlot = findFreeGridSlot(
        activeDeviceLayout,
        deviceSpec.cols,
        deviceSpec.staticViewport ? maxRowsRef.current : null,
        pref.w,
        pref.h
      );
    }

    if (!freeSlot && deviceSpec.staticViewport) {
      pushToast('当前面板暂无足够空位', '请先缩小或移除一张卡片，腾出空白网格后再添加', 'warning');
      return;
    }

    const placedSlot = freeSlot ?? {
      x: 0,
      y: activeDeviceLayout.reduce((m, b) => Math.max(m, b.y + b.h), 0),
      w: Math.min(pref.w, deviceSpec.cols),
      h: pref.h,
    };

    const newRef: WidgetInstanceRef = { instanceId, pluginId };

    // 1. Place new card in THIS browser's active device profile layout locally
    updateBrowserLayouts((prev) => ({
      ...prev,
      [deviceProfile]: {
        ...prev[deviceProfile],
        [activePanel.id]: [
          ...activeDeviceLayout,
          {
            i: instanceId,
            x: placedSlot.x,
            y: placedSlot.y,
            w: placedSlot.w,
            h: placedSlot.h,
            minW: deviceSpec.minW,
            minH: deviceSpec.minH,
          },
        ],
      },
    }));

    // 2. Sync ONLY the panel's widget roster (not this browser's device layout) to server
    setWorkspaces((prev) => {
      const next: WorkspacesState = {
        ...prev,
        panels: prev.panels.map((panel) => {
          if (panel.id !== activePanel.id) return panel;
          const nextWidgets = [...getPanelWidgets(panel), newRef];
          return {
            ...panel,
            widgets: nextWidgets,
            pluginIds: nextWidgets.map((w) => w.instanceId),
          };
        }),
      };
      persistWorkspaces(next);
      return next;
    });

    await hydratePanelInstances([newRef]);
    const pName = plugins.find((p) => p.manifest.id === pluginId)?.manifest.name ?? pluginId;
    pushToast(`已添加独立卡片「${pName}」`, '卡片列表已同步全设备，当前排版仅保存于本机浏览器');
  };

  const handleRemoveWidgetInstance = async (instanceId: string) => {
    if (!activePanel) return;

    // Remove from local layouts across all 3 profiles for this panel
    updateBrowserLayouts((prev) => {
      const next: BrowserLayoutsStore = {
        desktop: { ...prev.desktop },
        tablet: { ...prev.tablet },
        mobile: { ...prev.mobile },
      };
      (['desktop', 'tablet', 'mobile'] as const).forEach((prof) => {
        if (next[prof][activePanel.id]) {
          next[prof][activePanel.id] = next[prof][activePanel.id].filter((it) => it.i !== instanceId);
        }
      });
      return next;
    });

    let stillUsedElsewhere = false;
    setWorkspaces((prev) => {
      const next: WorkspacesState = {
        ...prev,
        panels: prev.panels.map((panel) => {
          if (panel.id !== activePanel.id) {
            if (getPanelWidgets(panel).some((w) => w.instanceId === instanceId)) {
              stillUsedElsewhere = true;
            }
            return panel;
          }
          const nextWidgets = getPanelWidgets(panel).filter((w) => w.instanceId !== instanceId);
          return {
            ...panel,
            widgets: nextWidgets,
            pluginIds: nextWidgets.map((w) => w.instanceId),
            layouts: {
              lg: (panel.layouts.lg ?? []).filter((it) => it.i !== instanceId),
              md: (panel.layouts.md ?? []).filter((it) => it.i !== instanceId),
              sm: (panel.layouts.sm ?? []).filter((it) => it.i !== instanceId),
              xs: (panel.layouts.xs ?? []).filter((it) => it.i !== instanceId),
            },
          };
        }),
      };
      persistWorkspaces(next);
      return next;
    });

    if (!stillUsedElsewhere && instanceId.includes('__')) {
      void api.deleteInstance(instanceId);
    }
    pushToast('已从当前面板移除该卡片');
  };

  const handleSaveInstanceConfig = async (
    pluginId: string,
    instanceId: string,
    config: Record<string, unknown>
  ) => {
    const res = await api.updatePluginConfig(pluginId, { config }, instanceId);
    setInstancesMap((prev) => ({
      ...prev,
      [instanceId]: res.instance,
    }));
    await handleRefreshInstance(pluginId, instanceId);
    pushToast('已保存当前卡片独立配置');
  };

  const handleAddPanel = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPanelName.trim();
    if (!name) return;
    const id = `panel-${Date.now()}`;
    const starter: WidgetInstanceRef[] = [];
    const panel: WorkspacePanel = {
      id,
      name,
      pluginIds: [],
      widgets: starter,
      layouts: { lg: [], md: [], sm: [], xs: [] },
    };
    setWorkspaces((prev) => {
      const next: WorkspacesState = { activeId: id, panels: [...prev.panels, panel] };
      persistWorkspaces(next);
      return next;
    });
    setNewPanelName('');
    setAddingPanel(false);
    setMenuOpen(false);
    setPluginMgrOpen(true);
    pushToast(`已新建空白面板「${name}」`, '可从组件库自由添加多张独立卡片');
  };

  const handleDeleteCurrentPanel = () => {
    if (!activePanel || workspaces.panels.length <= 1) return;
    const removedName = activePanel.name;
    setWorkspaces((prev) => {
      const remaining = prev.panels.filter((p) => p.id !== activePanel.id);
      const next: WorkspacesState = { activeId: remaining[0].id, panels: remaining };
      persistWorkspaces(next);
      return next;
    });
    setMenuOpen(false);
    pushToast(`已删除面板「${removedName}」`);
  };

  const handleResetAllWorkspaces = async () => {
    await api.resetWorkspaces();
    const fresh = buildDefaultWorkspaces(plugins, maxRows);
    setWorkspaces(fresh);
    updateBrowserLayouts(() => emptyBrowserLayoutsStore());
    setMenuOpen(false);
    pushToast('已恢复默认预设面板与本机排版');
  };

  const handleSaveSettings = async (next: GlobalSettings) => {
    const res = await api.saveSettings(next);
    setSettings(res.settings);
  };

  const toggleQuickTheme = async () => {
    const nextTheme = isDarkActive ? 'light' : 'dark';
    await handleSaveSettings({
      ...settings,
      appearance: { ...settings.appearance, theme: nextTheme },
    });
  };

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  const configInstance = configInstanceId ? instancesMap[configInstanceId] ?? null : null;

  return (
    <div
      className={`h-[100dvh] w-screen overflow-hidden flex flex-col wallpaper-${settings.appearance.wallpaper} transition-colors duration-300`}
    >
      {/* Ultra-Minimalist Fixed Top Header */}
      <header className="shrink-0 z-30 w-full px-2.5 pt-2.5">
        <div className="glass-panel relative w-full rounded-2xl px-3.5 py-1.5 flex items-center justify-between gap-2">
          {/* Left: Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-br from-[#007AFF] to-[#5E5CE6] text-white shadow-xs">
              <LayoutGrid className="w-3.5 h-3.5" />
            </div>
            <span className="text-[13.5px] font-semibold tracking-tight hidden sm:inline">AuraDeck</span>
          </div>

          {/* Center: Full Real-time Date & Time */}
          <div
            className="hidden md:flex items-center gap-2 pointer-events-none select-none md:absolute md:left-1/2 md:-translate-x-1/2 tabular-nums whitespace-nowrap"
          >
            <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              {clock.datePart}
            </span>
            <span className="text-[13px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              {clock.timePart}
            </span>
          </div>

          {/* Right: Layout Tabs + 3 Minimal Essential Icons */}
          <div className="relative flex items-center gap-2 shrink-0 min-w-0">
            <nav
              aria-label="切换工作面板"
              className="flex items-center gap-0.5 rounded-full p-0.5 max-w-[52vw] md:max-w-[36vw] overflow-x-auto glass-scroll"
              style={{ background: 'var(--surface-hairline)' }}
            >
              {workspaces.panels.map((panel) => {
                const active = panel.id === activePanel?.id;
                return (
                  <button
                    key={panel.id}
                    type="button"
                    onClick={() => handleSwitchPanel(panel.id)}
                    className={`rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                      active ? 'shadow-xs' : 'opacity-65 hover:opacity-100'
                    }`}
                    style={{
                      background: active ? 'var(--glass-bg-elevated)' : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {panel.name}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setLayoutLocked((locked) => {
                    const nextLocked = !locked;
                    if (nextLocked) {
                      setIsEditingLayout(false);
                      setIsInteracting(false);
                    }
                    return nextLocked;
                  });
                }}
                title={layoutLocked ? '布局已锁定（点击解锁拖动与缩放）' : '布局已解锁（可拖动与调整大小，点击锁定）'}
                aria-label={layoutLocked ? '解锁布局' : '锁定布局'}
                className={`flex h-7.5 w-7.5 items-center justify-center rounded-full cursor-pointer transition-colors ${
                  layoutLocked
                    ? 'glass-subtle hover:bg-[var(--surface-hover)]'
                    : 'bg-[#007AFF] text-white shadow-xs'
                }`}
              >
                {layoutLocked ? (
                  <Lock className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void toggleQuickTheme()}
                title={isDarkActive ? '切换到白色模式' : '切换到暗黑模式'}
                className="flex h-7.5 w-7.5 items-center justify-center rounded-full glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
              >
                {isDarkActive ? (
                  <Sun className="w-3.5 h-3.5 text-[#FF9F0A]" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-[#5E5CE6]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                title="通知中心"
                className="relative flex h-7.5 w-7.5 items-center justify-center rounded-full glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
              >
                <Bell className="w-3.5 h-3.5" />
                {unreadCount > 0 && <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[#FF3B30]" />}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen((v) => !v);
                  setAddingPanel(false);
                }}
                title="控制菜单"
                className={`flex h-7.5 w-7.5 items-center justify-center rounded-full cursor-pointer transition-colors ${
                  menuOpen || isEditingLayout
                    ? 'bg-[#007AFF] text-white'
                    : 'glass-subtle hover:bg-[var(--surface-hover)]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>

            {menuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="glass-panel-elevated absolute right-0 top-10 z-50 w-60 rounded-2xl p-2 space-y-1 text-xs"
              >
                <div
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-[10.5px]"
                  style={{ background: 'var(--surface-hairline)', color: 'var(--text-secondary)' }}
                >
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    {deviceProfile === 'desktop' ? (
                      <Monitor className="w-3 h-3 text-[#007AFF]" />
                    ) : deviceProfile === 'tablet' ? (
                      <Tablet className="w-3 h-3 text-[#AF52DE]" />
                    ) : (
                      <Smartphone className="w-3 h-3 text-[#34C759]" />
                    )}
                    {deviceSpec.label}布局 ({cols}列)
                  </span>
                  <span className="text-[9.5px]" style={{ color: 'var(--text-tertiary)' }}>
                    仅本机保存
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setPluginMgrOpen(true);
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-[var(--surface-hover)] cursor-pointer font-medium"
                >
                  <Puzzle className="w-3.5 h-3.5 text-[#007AFF]" />
                  添加 / 管理卡片实例
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsEditingLayout((v) => {
                      const next = !v;
                      if (next && layoutLocked) setLayoutLocked(false);
                      return next;
                    });
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  {isEditingLayout ? <Unlock className="w-3.5 h-3.5 text-[#007AFF]" /> : <LayoutGrid className="w-3.5 h-3.5" />}
                  {isEditingLayout ? '退出网格对齐模式' : '显示正方形对齐网格'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setLayoutLocked((locked) => {
                      const nextLocked = !locked;
                      if (nextLocked) {
                        setIsEditingLayout(false);
                        setIsInteracting(false);
                      }
                      return nextLocked;
                    });
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  {layoutLocked ? <Lock className="w-3.5 h-3.5 text-[#FF9500]" /> : <Unlock className="w-3.5 h-3.5" />}
                  {layoutLocked ? '解锁卡片拖动' : '锁定卡片位置'}
                </button>

                <div className="my-1" style={{ borderTop: '1px solid var(--surface-hairline)' }} />

                {addingPanel ? (
                  <form onSubmit={handleAddPanel} className="p-1.5 space-y-1.5">
                    <input
                      value={newPanelName}
                      onChange={(e) => setNewPanelName(e.target.value)}
                      placeholder="新面板名称…"
                      className="w-full rounded-xl px-2.5 py-1.5 text-xs glass-subtle outline-none"
                      autoFocus
                    />
                    <div className="flex justify-end gap-1">
                      <ActionButton variant="ghost" onClick={() => setAddingPanel(false)}>
                        取消
                      </ActionButton>
                      <ActionButton variant="primary" onClick={() => void handleAddPanel({ preventDefault() {} } as React.FormEvent)}>
                        创建
                      </ActionButton>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingPanel(true)}
                    className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    新建自定义面板
                  </button>
                )}

                {workspaces.panels.length > 1 && (
                  <button
                    type="button"
                    onClick={handleDeleteCurrentPanel}
                    className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-[#FF3B30] hover:bg-[#FF3B30]/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除当前面板
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleResetCurrentDeviceLayout}
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#007AFF]" />
                  重置本机{deviceSpec.label}排版
                </button>

                <button
                  type="button"
                  onClick={() => void handleResetAllWorkspaces()}
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  恢复默认预设面板
                </button>

                <div className="my-1" style={{ borderTop: '1px solid var(--surface-hairline)' }} />

                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(true);
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                  系统设置 · NapCat · 通知
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Adaptive Canvas: Desktop static 1:1 full-screen grid | Tablet & Mobile smooth vertical-scroll grid */}
      <main
        className={`relative flex-1 min-h-0 w-full overflow-hidden ${layoutLocked ? 'layout-locked' : ''} ${
          isEditingLayout ? 'layout-editing' : ''
        } ${isInteracting ? 'layout-interacting' : ''}`}
      >
        <div
          ref={canvasRef}
          className={`relative h-full w-full ${
            deviceSpec.staticViewport ? 'overflow-hidden' : 'overflow-y-auto overflow-x-hidden glass-scroll'
          }`}
        >
          <SquareGridBackdrop cols={cols} rows={backdropRows} cellSize={squareCellSize} />

          {activePanel && activeWidgets.length === 0 ? (
            <div className="relative z-10 h-full flex flex-col items-center justify-center gap-3">
              <div className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                「{activePanel.name}」面板当前为空
              </div>
              <ActionButton variant="primary" size="sm" onClick={() => setPluginMgrOpen(true)}>
                <Plus className="w-3.5 h-3.5" />
                从组件库添加卡片
              </ActionButton>
            </div>
          ) : (
            activePanel && (
              <GridLayout
                key={`${activePanel.id}__${deviceProfile}`}
                className={`layout relative z-10 ${deviceSpec.staticViewport ? 'h-full' : ''}`}
                width={canvasSize.w}
                layout={activeDeviceLayout}
                cols={cols}
                rowHeight={squareCellSize}
                maxRows={deviceSpec.staticViewport ? maxRows : undefined}
                margin={GRID_MARGIN}
                containerPadding={GRID_PADDING}
                compactType={null}
                preventCollision={true}
                allowOverlap={false}
                draggableHandle=".widget-drag-handle"
                resizeHandles={['se', 'e', 's']}
                isDraggable={!layoutLocked}
                isResizable={!layoutLocked}
                onDragStart={() => setIsInteracting(true)}
                onDragStop={(nextLayout) => {
                  setIsInteracting(false);
                  commitActiveDeviceLayout(nextLayout);
                }}
                onResizeStart={() => setIsInteracting(true)}
                onResizeStop={(nextLayout) => {
                  setIsInteracting(false);
                  commitActiveDeviceLayout(nextLayout);
                }}
              >
                {activeWidgets.map((wRef) => {
                  const inst = instancesMap[wRef.instanceId];
                  const baseDef = plugins.find((p) => p.manifest.id === wRef.pluginId);
                  if (!baseDef) return null;

                  const effectiveConfig = inst?.config ?? baseDef.config;
                  const customTitle = String(effectiveConfig?.cardTitle ?? '').trim();
                  const effectiveManifest = customTitle
                    ? { ...baseDef.manifest, name: customTitle }
                    : baseDef.manifest;

                  const WidgetComp = getPluginWidget(wRef.pluginId);
                  return (
                    <div key={wRef.instanceId} className="h-full">
                      <WidgetComp
                        manifest={effectiveManifest}
                        config={effectiveConfig}
                        envelope={inst?.latestData ?? null}
                        isLoading={Boolean(loadingMap[wRef.instanceId])}
                        isEditing={isEditingLayout}
                        onRefresh={() => void handleRefreshInstance(wRef.pluginId, wRef.instanceId)}
                        onAction={(action, payload) =>
                          handleInstanceAction(wRef.pluginId, wRef.instanceId, action, payload)
                        }
                        onOpenSettings={() => {
                          if (!instancesMap[wRef.instanceId]) {
                            setInstancesMap((prev) => ({
                              ...prev,
                              [wRef.instanceId]: {
                                instanceId: wRef.instanceId,
                                pluginId: wRef.pluginId,
                                manifest: baseDef.manifest,
                                config: effectiveConfig,
                                latestData: null,
                              },
                            }));
                          }
                          setConfigInstanceId(wRef.instanceId);
                        }}
                      />
                    </div>
                  );
                })}
              </GridLayout>
            )
          )}
        </div>
      </main>

      {isEditingLayout && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 glass-panel-elevated rounded-full px-4 py-1.5 flex items-center gap-3 text-xs">
          <span style={{ color: 'var(--text-secondary)' }}>正方形网格对齐辅助已开启</span>
          <ActionButton variant="primary" onClick={() => setIsEditingLayout(false)}>
            完成
          </ActionButton>
        </div>
      )}

      {/* Drawers & Modals */}
      <NotificationCenter
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        notifications={notifications}
        onMarkAllRead={async () => {
          await api.markNotificationsRead();
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
        }}
        onClearAll={async () => {
          await api.clearNotifications();
          setNotifications([]);
        }}
      />

      <PluginManagerModal
        open={pluginMgrOpen}
        onClose={() => setPluginMgrOpen(false)}
        panelName={activePanel?.name}
        activeWidgets={activeWidgets}
        instancesMap={instancesMap}
        plugins={plugins}
        onAddInstance={handleAddWidgetInstance}
        onRemoveInstance={handleRemoveWidgetInstance}
        onConfigureInstance={(inst) => setConfigInstanceId(inst.instanceId)}
      />

      <PluginConfigModal
        instance={configInstance}
        screepsServers={settings.screeps?.servers ?? []}
        onOpenScreepsGlobalSettings={() => {
          setSettingsInitialTab('screeps');
          setSettingsOpen(true);
        }}
        onAction={handleInstanceAction}
        onClose={() => setConfigInstanceId(null)}
        onSave={handleSaveInstanceConfig}
        onDuplicate={(pid, srcId) => void handleAddWidgetInstance(pid, srcId)}
        onRemove={(instId) => void handleRemoveWidgetInstance(instId)}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsInitialTab}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsInitialTab('appearance');
        }}
        settings={settings}
        onSave={handleSaveSettings}
        onToast={(title, body) => pushToast(title, body)}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
