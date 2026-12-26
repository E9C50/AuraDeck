import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Boxes,
  Calendar,
  CheckCircle2,
  CloudSun,
  Cpu,
  Flame,
  GitBranch,
  GripHorizontal,
  Layers,
  Newspaper,
  Puzzle,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sparkles,
  Terminal,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type { PluginManifest } from '@shared/types';

export type WidgetForm = 'micro' | 'compact' | 'wide' | 'expanded';
export type WidgetViewMode = 'auto' | 'glance' | 'detail';

export interface WidgetLayoutMetrics {
  width: number;
  height: number;
  form: WidgetForm;
  viewMode: WidgetViewMode;
}

const WidgetLayoutContext = createContext<WidgetLayoutMetrics>({
  width: 360,
  height: 320,
  form: 'expanded',
  viewMode: 'auto',
});

export function useWidgetLayout(): WidgetLayoutMetrics {
  return useContext(WidgetLayoutContext);
}

function computeWidgetForm(width: number, height: number, viewMode: WidgetViewMode): WidgetForm {
  if (viewMode === 'glance') return 'micro';
  if (viewMode === 'detail') {
    if (width >= 420 && width / Math.max(1, height) >= 1.48) return 'wide';
    return 'expanded';
  }
  // Auto morph based on actual card pixel dimensions (tuned for 9x5, 9x6, 9x9, 14x12 layouts)
  if (width < 200 || height < 145) return 'micro';
  if (width >= 430 && width / Math.max(1, height) >= 1.48) return 'wide';
  if (width < 340 || height < 285) return 'compact';
  return 'expanded';
}

const ICON_MAP: Record<string, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
  Boxes,
  Calendar,
  CloudSun,
  CheckCircle2,
  Cpu,
  Sparkles,
  Flame,
  GitBranch,
  Newspaper,
  ShieldAlert,
  Terminal,
  TrendingUp,
  Bell,
  Puzzle,
  Zap,
};

export const PluginIcon: React.FC<{
  name: string;
  color?: string;
  className?: string;
}> = ({ name, color, className = 'w-4 h-4' }) => {
  const Icon = ICON_MAP[name] ?? Puzzle;
  return <Icon className={className} style={color ? { color } : undefined} />;
};

/**
 * Unified Apple Glass Action Pill Button for Plugin Operations
 */
export const ActionButton: React.FC<{
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'xs' | 'sm';
  disabled?: boolean;
  title?: string;
  className?: string;
}> = ({
  children,
  onClick,
  variant = 'secondary',
  size = 'xs',
  disabled = false,
  title,
  className = '',
}) => {
  const base =
    'inline-flex items-center justify-center gap-1 rounded-full font-medium transition-all duration-150 cursor-pointer active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed select-none whitespace-nowrap';
  const sizing = size === 'xs' ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs';

  const variantStyle: Record<string, string> = {
    primary: 'bg-[#007AFF] text-white hover:bg-[#0066D6] shadow-xs',
    secondary: 'glass-subtle hover:bg-[var(--surface-hover)] text-[var(--text-primary)]',
    danger: 'bg-[#FF3B30]/14 text-[#FF3B30] hover:bg-[#FF3B30]/22 border border-[#FF3B30]/25',
    ghost: 'hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
  };

  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      className={`${base} ${sizing} ${variantStyle[variant]} ${className}`}
    >
      {children}
    </button>
  );
};

/**
 * Apple-style Segmented Tab Control
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ key: T; label: string; dot?: boolean }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div
      className="inline-flex w-full items-center gap-0.5 rounded-full p-0.5 shrink-0"
      style={{ background: 'var(--surface-hairline)' }}
    >
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <button
            key={opt.key}
            type="button"
            onClick={() => onChange(opt.key)}
            className={`relative flex-1 rounded-full px-2 py-1 text-[11px] font-medium transition-all cursor-pointer truncate ${
              active ? 'shadow-xs' : 'opacity-70 hover:opacity-100'
            }`}
            style={{
              background: active ? 'var(--glass-bg-elevated)' : 'transparent',
              color: 'var(--text-primary)',
            }}
          >
            <span className="inline-flex items-center justify-center gap-1">
              {opt.label}
              {opt.dot && <span className="h-1.5 w-1.5 rounded-full bg-[#34C759]" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Unified Status Badge
 */
export const StatusPill: React.FC<{
  label: string;
  tone?: 'neutral' | 'live' | 'demo' | 'warning' | 'danger' | 'success';
}> = ({ label, tone = 'neutral' }) => {
  const styles: Record<string, string> = {
    neutral: 'bg-[var(--surface-hairline)] text-[var(--text-secondary)]',
    live: 'bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158]',
    demo: 'bg-[#FF9500]/14 text-[#B25000] dark:text-[#FF9F0A]',
    warning: 'bg-[#FF9500]/16 text-[#C95C00] dark:text-[#FF9F0A]',
    danger: 'bg-[#FF3B30]/16 text-[#D70015] dark:text-[#FF453A]',
    success: 'bg-[#34C759]/16 text-[#248A3D] dark:text-[#30D158]',
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide shrink-0 ${styles[tone]}`}>
      {tone === 'live' && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {label}
    </span>
  );
};

/**
 * Unified Stat KPI Tile
 */
export const StatTile: React.FC<{
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}> = ({ label, value, sub, accent }) => (
  <div className="rounded-2xl px-3 py-2 glass-subtle flex flex-col justify-between min-w-0">
    <span className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
      {label}
    </span>
    <span
      className="text-base font-semibold tracking-tight tabular-nums truncate mt-0.5"
      style={{ color: accent || 'var(--text-primary)' }}
    >
      {value}
    </span>
    {sub && (
      <span className="text-[10px] truncate mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
        {sub}
      </span>
    )}
  </div>
);

/**
 * Unified Size-Aware Glassmorphic Widget Shell
 * Measures its own pixel dimensions via ResizeObserver and exposes live WidgetForm
 * ('micro' | 'compact' | 'wide' | 'expanded') + manual form cycling to all child widgets.
 */
export const WidgetShell: React.FC<{
  manifest: PluginManifest;
  mode?: 'live' | 'demo' | 'hybrid';
  statusText?: string;
  isLoading?: boolean;
  isEditing?: boolean;
  alertTone?: 'none' | 'warning' | 'danger';
  headerActions?: React.ReactNode;
  footerActions?: React.ReactNode;
  onRefresh?: () => void;
  onOpenSettings?: () => void;
  children: React.ReactNode | ((layout: WidgetLayoutMetrics) => React.ReactNode);
}> = ({
  manifest,
  mode = 'live',
  statusText,
  isLoading = false,
  isEditing = false,
  alertTone = 'none',
  headerActions,
  footerActions,
  onRefresh,
  onOpenSettings,
  children,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [dims, setDims] = useState({ width: 360, height: 320 });
  const [viewMode, setViewMode] = useState<WidgetViewMode>(() => {
    try {
      const saved = localStorage.getItem(`auradeck_view_${manifest.id}`);
      if (saved === 'glance' || saved === 'detail' || saved === 'auto') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const sync = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setDims((prev) =>
          Math.abs(prev.width - el.clientWidth) > 2 || Math.abs(prev.height - el.clientHeight) > 2
            ? { width: el.clientWidth, height: el.clientHeight }
            : prev
        );
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cycleViewMode = () => {
    const order: WidgetViewMode[] = ['auto', 'glance', 'detail'];
    const next = order[(order.indexOf(viewMode) + 1) % order.length];
    setViewMode(next);
    try {
      localStorage.setItem(`auradeck_view_${manifest.id}`, next);
    } catch {
      // ignore
    }
  };

  const layoutMetrics = useMemo<WidgetLayoutMetrics>(
    () => ({
      width: dims.width,
      height: dims.height,
      form: computeWidgetForm(dims.width, dims.height, viewMode),
      viewMode,
    }),
    [dims.width, dims.height, viewMode]
  );

  const isMicro = layoutMetrics.form === 'micro';
  const isShort = dims.height < 235;
  const isTight = dims.width < 280 || dims.height < 210;

  const alertBorder =
    alertTone === 'danger'
      ? 'ring-2 ring-[#FF2D55]/70 alert-pulse'
      : alertTone === 'warning'
        ? 'ring-1 ring-[#FF9500]/60'
        : '';

  const modeLabel =
    viewMode === 'auto' ? '形态：自动适配' : viewMode === 'glance' ? '形态：极简概览' : '形态：完整详情';

  return (
    <WidgetLayoutContext.Provider value={layoutMetrics}>
      <div
        ref={rootRef}
        className={`widget-card-root glass-panel h-full w-full rounded-[22px] flex flex-col overflow-hidden transition-shadow duration-200 ${alertBorder}`}
      >
        {/* Adaptive Card Header (Drag Handle) */}
        <div
          className={`widget-drag-handle group/hdr flex items-center justify-between gap-1.5 shrink-0 cursor-grab active:cursor-grabbing ${
            isMicro || isShort ? 'px-3 pt-2 pb-1.5' : 'px-3.5 pt-3 pb-2'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`flex shrink-0 items-center justify-center rounded-xl ${
                isMicro || isShort ? 'h-6 w-6' : 'h-7 w-7'
              }`}
              style={{
                background: `${manifest.accentColor}1F`,
                border: `1px solid ${manifest.accentColor}30`,
              }}
            >
              <PluginIcon
                name={manifest.icon}
                color={manifest.accentColor}
                className={isMicro || isShort ? 'w-3 h-3' : 'w-3.5 h-3.5'}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3
                  className={`font-semibold tracking-tight truncate ${
                    isMicro || isShort ? 'text-[12px]' : 'text-[13px]'
                  }`}
                  style={{ color: 'var(--text-primary)' }}
                >
                  {manifest.name}
                </h3>
                {!isTight && (
                  <StatusPill
                    label={mode === 'live' ? 'LIVE' : mode === 'hybrid' ? 'MIX' : 'DEMO'}
                    tone={mode === 'live' ? 'live' : mode === 'hybrid' ? 'success' : 'demo'}
                  />
                )}
              </div>
              {statusText && !isMicro && dims.height >= 245 && (
                <p
                  className="text-[10px] truncate leading-tight mt-0.5"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  {statusText}
                </p>
              )}
            </div>
          </div>

          <div
            className="flex items-center gap-0.5 shrink-0"
            onMouseDown={(e) => e.stopPropagation()}
          >
            {!isMicro && headerActions}
            <button
              type="button"
              onClick={cycleViewMode}
              title={`${modeLabel}（点击切换卡片形态）`}
              className={`flex h-6 w-6 items-center justify-center rounded-full hover:bg-[var(--surface-hover)] transition-all cursor-pointer ${
                viewMode !== 'auto'
                  ? 'text-[#007AFF] opacity-100'
                  : 'opacity-45 group-hover/hdr:opacity-100'
              }`}
              style={viewMode === 'auto' ? { color: 'var(--text-secondary)' } : undefined}
            >
              <Layers className="w-3 h-3" />
            </button>
            {onRefresh && !isMicro && (
              <button
                type="button"
                onClick={onRefresh}
                title="刷新数据"
                className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-[var(--surface-hover)] opacity-55 group-hover/hdr:opacity-100 transition-all cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            )}
            {onOpenSettings && !isMicro && (
              <button
                type="button"
                onClick={onOpenSettings}
                title="插件配置"
                className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-[var(--surface-hover)] opacity-55 group-hover/hdr:opacity-100 transition-all cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Settings2 className="w-3 h-3" />
              </button>
            )}
            {isEditing && (
              <span className="ml-0.5 opacity-60" title="拖动卡片排序">
                <GripHorizontal className="w-3.5 h-3.5" />
              </span>
            )}
          </div>
        </div>

        {/* Adaptive Body */}
        <div
          className={`flex-1 min-h-0 overflow-y-auto glass-scroll ${
            isMicro || isShort ? 'px-3 pb-2' : 'px-3.5 pb-2.5'
          }`}
        >
          {typeof children === 'function' ? children(layoutMetrics) : children}
        </div>

        {/* Footer hides automatically in short/micro cards to maximize content room */}
        {footerActions && !isMicro && dims.height >= 245 && (
          <div
            className="px-3.5 py-2 flex items-center justify-between gap-2 shrink-0 flex-wrap"
            style={{ borderTop: '1px solid var(--surface-hairline)' }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {footerActions}
          </div>
        )}
      </div>
    </WidgetLayoutContext.Provider>
  );
};
