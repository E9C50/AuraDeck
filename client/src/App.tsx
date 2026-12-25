import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Responsive, type Layouts } from 'react-grid-layout';
import {
  Bell,
  LayoutGrid,
  Lock,
  Moon,
  Plus,
  Puzzle,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sun,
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
import { SettingsModal } from './components/SettingsModal';

// Ultra-fine 1:1 SQUARE grid spec (48 cols on desktop -> ~24-34px crisp squares)
const GRID_BREAKPOINTS = { lg: 1200, md: 820, sm: 540, xs: 0 } as const;
const GRID_COLS = { lg: 48, md: 24, sm: 12, xs: 6 } as const;
const GRID_MARGIN: [number, number] = [6, 6];
const GRID_PADDING: [number, number] = [10, 10];

type BreakpointKey = keyof typeof GRID_COLS;

const DEFAULT_SETTINGS: GlobalSettings = {
  napcat: { enabled: false, httpUrl: 'http://127.0.0.1:3000', token: '', defaultUserId: '', defaultGroupId: '' },
  email: { enabled: false, host: 'smtp.qq.com', port: 465, secure: true, user: '', pass: '', from: '', to: '' },
  notifications: { enabled: true, sound: true, defaultChannels: ['system'] },
  appearance: { theme: 'light', wallpaper: 'aurora', blurIntensity: 'normal', compactMobile: false },
};

function getBreakpointForWidth(width: number): BreakpointKey {
  if (width >= GRID_BREAKPOINTS.lg) return 'lg';
  if (width >= GRID_BREAKPOINTS.md) return 'md';
  if (width >= GRID_BREAKPOINTS.sm) return 'sm';
  return 'xs';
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
  maxRows: number,
  w: number,
  h: number
): { x: number; y: number; w: number; h: number } | null {
  const trySizes: Array<[number, number]> = [
    [w, h],
    [Math.max(5, Math.floor(w * 0.75)), Math.max(4, Math.floor(h * 0.75))],
    [Math.min(6, cols), 5],
    [Math.min(5, cols), 4],
  ];
  const collides = (ax: number, ay: number, aw: number, ah: number) =>
    existing.some((b) => ax < b.x + b.w && ax + aw > b.x && ay < b.y + b.h && ay + ah > b.y);

  for (const [tw, th] of trySizes) {
    const cw = Math.min(tw, cols);
    const ch = Math.min(th, maxRows);
    for (let y = 0; y <= maxRows - ch; y++) {
      for (let x = 0; x <= cols - cw; x++) {
        if (!collides(x, y, cw, ch)) {
          return { x, y, w: cw, h: ch };
        }
      }
    }
  }
  return null;
}

function clampLayoutsToViewport(layouts: ResponsiveLayouts, maxRows: number): ResponsiveLayouts {
  const safeMax = Math.max(8, maxRows);
  const clampList = (list: GridLayoutItem[], colLimit: number): GridLayoutItem[] => {
    const maxBottom = list.reduce((m, it) => Math.max(m, it.y + it.h), 0);
    const scaleY = maxBottom > safeMax ? safeMax / maxBottom : 1;

    return list.map((it) => {
      const h = Math.max(3, Math.min(safeMax, Math.floor(it.h * scaleY)));
      const y = Math.max(0, Math.min(safeMax - h, Math.floor(it.y * scaleY)));
      const w = Math.max(2, Math.min(colLimit, it.w));
      const x = Math.max(0, Math.min(colLimit - w, it.x));
      return {
        ...it,
        x,
        y,
        w,
        h,
        minW: Math.min(it.minW ?? 4, colLimit),
        minH: Math.min(it.minH ?? 3, safeMax),
      };
    });
  };

  return {
    lg: clampList(layouts.lg ?? [], GRID_COLS.lg),
    md: clampList(layouts.md ?? [], GRID_COLS.md),
    sm: clampList(layouts.sm ?? [], GRID_COLS.sm),
    xs: clampList(layouts.xs ?? [], GRID_COLS.xs),
  };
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
  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_SETTINGS);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});

  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const [layoutLocked, setLayoutLocked] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addingPanel, setAddingPanel] = useState(false);
  const [newPanelName, setNewPanelName] = useState('');

  const [notifOpen, setNotifOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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

  const activeBreakpoint = useMemo(() => getBreakpointForWidth(canvasSize.w), [canvasSize.w]);
  const cols = GRID_COLS[activeBreakpoint];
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

        const ws =
          wRes.workspaces && wRes.workspaces.panels.length > 0
            ? normalizeWorkspaces(wRes.workspaces)
            : buildDefaultWorkspaces(pRes.plugins, maxRowsRef.current);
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

  const clampedActiveLayouts = useMemo(() => {
    if (!activePanel) return { lg: [], md: [], sm: [], xs: [] };
    return clampLayoutsToViewport(activePanel.layouts, maxRows);
  }, [activePanel, maxRows]);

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
    setWorkspaces((prev) => {
      const next = { ...prev, activeId: panelId };
      persistWorkspaces(next);
      return next;
    });
    const target = workspaces.panels.find((p) => p.id === panelId);
    if (target) void hydratePanelInstances(getPanelWidgets(target));
  };

  const handleLayoutChange = useCallback(
    (_current: unknown, allLayouts: Layouts) => {
      if (!initializedRef.current || !activePanel) return;
      const clamped = clampLayoutsToViewport(allLayouts as unknown as ResponsiveLayouts, maxRowsRef.current);
      setWorkspaces((prev) => {
        const next: WorkspacesState = {
          ...prev,
          panels: prev.panels.map((p) => (p.id === activePanel.id ? { ...p, layouts: clamped } : p)),
        };
        persistWorkspaces(next);
        return next;
      });
    },
    [activePanel, persistWorkspaces]
  );

  /**
   * Add a brand-new independent card instance of ANY plugin onto the active panel!
   * Supports unlimited duplicates, each with completely isolated config & storage.
   */
  const handleAddWidgetInstance = async (pluginId: string) => {
    if (!activePanel) return;

    const currentWidgets = getPanelWidgets(activePanel);
    const alreadyHasBase = currentWidgets.some((w) => w.instanceId === pluginId);
    const instanceId = alreadyHasBase
      ? `${pluginId}__${Date.now().toString(36).slice(-5)}`
      : pluginId;

    const currentLg = activePanel.layouts.lg ?? [];
    const targetW = 12;
    const targetH = Math.min(9, Math.max(4, Math.floor(maxRowsRef.current / 2)));
    const freeLg = findFreeGridSlot(currentLg, GRID_COLS.lg, maxRowsRef.current, targetW, targetH);

    if (!freeLg && activeBreakpoint === 'lg') {
      pushToast('当前面板暂无足够空位', '请先缩小或移除一张卡片，腾出空白网格后再添加', 'warning');
      return;
    }

    const newRef: WidgetInstanceRef = { instanceId, pluginId };

    setWorkspaces((prev) => {
      const next: WorkspacesState = {
        ...prev,
        panels: prev.panels.map((panel) => {
          if (panel.id !== activePanel.id) return panel;
          const nextWidgets = [...getPanelWidgets(panel), newRef];
          const nextLayouts: ResponsiveLayouts = { lg: [], md: [], sm: [], xs: [] };
          (['lg', 'md', 'sm', 'xs'] as const).forEach((bp) => {
            const existing = [...(panel.layouts[bp] ?? [])];
            const wPref = Math.min(GRID_COLS[bp], bp === 'lg' ? 12 : GRID_COLS[bp]);
            const hPref = Math.min(9, Math.max(4, Math.floor(maxRowsRef.current / 2)));
            const slot = findFreeGridSlot(existing, GRID_COLS[bp], maxRowsRef.current, wPref, hPref) ?? {
              x: 0,
              y: 0,
              w: Math.min(5, GRID_COLS[bp]),
              h: 4,
            };
            existing.push({
              i: instanceId,
              x: slot.x,
              y: slot.y,
              w: slot.w,
              h: slot.h,
              minW: Math.min(5, GRID_COLS[bp]),
              minH: 4,
            });
            nextLayouts[bp] = existing;
          });
          return {
            ...panel,
            widgets: nextWidgets,
            pluginIds: nextWidgets.map((w) => w.instanceId),
            layouts: nextLayouts,
          };
        }),
      };
      persistWorkspaces(next);
      return next;
    });

    await hydratePanelInstances([newRef]);
    const pName = plugins.find((p) => p.manifest.id === pluginId)?.manifest.name ?? pluginId;
    pushToast(`已添加独立卡片「${pName}」`, '点击卡片右上角齿轮可单独配置此卡片参数');
  };

  const handleRemoveWidgetInstance = async (instanceId: string) => {
    if (!activePanel) return;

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
          const nextLayouts: ResponsiveLayouts = {
            lg: (panel.layouts.lg ?? []).filter((it) => it.i !== instanceId),
            md: (panel.layouts.md ?? []).filter((it) => it.i !== instanceId),
            sm: (panel.layouts.sm ?? []).filter((it) => it.i !== instanceId),
            xs: (panel.layouts.xs ?? []).filter((it) => it.i !== instanceId),
          };
          return {
            ...panel,
            widgets: nextWidgets,
            pluginIds: nextWidgets.map((w) => w.instanceId),
            layouts: nextLayouts,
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
    setMenuOpen(false);
    pushToast('已恢复默认预设面板与全屏排版');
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
                className="glass-panel-elevated absolute right-0 top-10 z-50 w-56 rounded-2xl p-2 space-y-1 text-xs"
              >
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
                    setIsEditingLayout((v) => !v);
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
                    setLayoutLocked((v) => !v);
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  {layoutLocked ? <Lock className="w-3.5 h-3.5 text-[#FF9500]" /> : <Unlock className="w-3.5 h-3.5" />}
                  {layoutLocked ? '解锁卡片拖拽' : '锁定卡片位置'}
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

      {/* Static Non-Scrolling Full-Screen 1:1 Square Grid Canvas */}
      <main
        className={`relative flex-1 min-h-0 w-full overflow-hidden ${isEditingLayout ? 'layout-editing' : ''} ${
          isInteracting ? 'layout-interacting' : ''
        }`}
      >
        <div ref={canvasRef} className="relative h-full w-full overflow-hidden">
          <SquareGridBackdrop cols={cols} rows={maxRows} cellSize={squareCellSize} />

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
              <Responsive
                key={activePanel.id}
                className="layout relative z-10 h-full"
                width={canvasSize.w}
                layouts={clampedActiveLayouts}
                breakpoints={GRID_BREAKPOINTS}
                cols={GRID_COLS}
                rowHeight={squareCellSize}
                maxRows={maxRows}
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
                onDragStop={() => setIsInteracting(false)}
                onResizeStart={() => setIsInteracting(true)}
                onResizeStop={() => setIsInteracting(false)}
                onLayoutChange={handleLayoutChange}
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
              </Responsive>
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
        onClose={() => setConfigInstanceId(null)}
        onSave={handleSaveInstanceConfig}
        onDuplicate={(pid) => void handleAddWidgetInstance(pid)}
        onRemove={(instId) => void handleRemoveWidgetInstance(instId)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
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
