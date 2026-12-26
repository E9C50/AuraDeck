import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Database } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { StatusPill, WidgetShell } from '../sdk/ui';

type TrendRangeKey = '6h' | '24h' | '7d' | '30d';
type ResourceCategoryGroup = 'telemetry' | 'aggregate' | 'core' | 'mineral' | 'boost' | 'other';
type AxisSide = 'left' | 'right';

export interface ResourceCatalogEntry {
  key: string;
  label: string;
  group: ResourceCategoryGroup;
  latestTotal: number;
  deltaTotal: number;
}

interface ShardResourcesBucket {
  roomCount: number;
  values: Record<string, number>;
}

interface ResourceTrendPoint {
  ts: number;
  label: string;
  all: ShardResourcesBucket;
  perShard: Record<string, ShardResourcesBucket>;
}

interface ShardTrendSummary {
  shard: string;
  roomCount: number;
  latest: Record<string, number>;
  first: Record<string, number>;
}

export interface ScreepsResourceTrendData {
  serverName: string;
  serverUrl: string;
  player: string;
  range: TrendRangeKey;
  selectedResources: string[];
  resourceAxes?: Record<string, AxisSide>;
  rollingWindow?: number;
  showRangeAvg?: boolean;
  enableAxisBreak?: boolean;
  intervalMinutes: number;
  sampleCount: number;
  oldestTs: number | null;
  latestTs: number | null;
  shards: string[];
  resourceCatalog: ResourceCatalogEntry[];
  points: ResourceTrendPoint[];
  summaryAll: ShardTrendSummary | null;
  summaryPerShard: ShardTrendSummary[];
}

const RANGE_OPTIONS: Array<{ key: TrendRangeKey; label: string }> = [
  { key: '6h', label: '6H' },
  { key: '24h', label: '24H' },
  { key: '7d', label: '7D' },
  { key: '30d', label: '30D' },
];

const SHARD_COLOR_MAP: Record<string, string> = {
  all: '#0A84FF',
  shard0: '#AF52DE',
  shard1: '#30D158',
  shard2: '#FF9500',
  shard3: '#32ADE6',
};

const RESOURCE_PALETTE = [
  '#0A84FF',
  '#30D158',
  '#FF9500',
  '#AF52DE',
  '#32ADE6',
  '#FF2D55',
  '#FFCC00',
  '#5E5CE6',
  '#2DD4BF',
  '#F87171',
];

// Official Screeps in-game UI resource color palette (tuned for crisp legibility in both Light & Dark glass modes)
const SCREEPS_RESOURCE_COLORS: Record<string, string> = {
  // Telemetry & Aggregates
  __cpu__: '#FF3B30',
  __bucket__: '#FF9500',
  __cr__: '#EAB308',
  __gcl_rate__: '#29B6F6',
  __gpl_rate__: '#F41F33',
  __total__: '#0A84FF',
  __storage__: '#5E5CE6',
  __minerals__: '#30D158',
  __boosts__: '#AF52DE',

  // Core
  energy: '#F5B800',
  battery: '#EAB308',
  power: '#F41F33',
  ops: '#D946EF',

  // Base Minerals & Bars
  H: '#94A3B8',
  reductant: '#64748B',
  O: '#78909C',
  oxidant: '#546E7A',
  U: '#38BDF8',
  utrium_bar: '#0EA5E9',
  L: '#4ADE80',
  lemergium_bar: '#22C55E',
  K: '#C084FC',
  keanium_bar: '#A855F7',
  Z: '#FACC15',
  zynthium_bar: '#F59E0B',
  X: '#F87171',
  purifier: '#EF4444',
  G: '#2DD4BF',
  ghodium_melt: '#14B8A6',

  // Intermediate Compounds
  OH: '#94A3B8',
  ZK: '#71717A',
  UL: '#52525B',

  // U Family Boosts (Blue / Cyan)
  UH: '#7DD3FC',
  UH2O: '#38BDF8',
  XUH2O: '#0284C7',
  UO: '#60A5FA',
  UHO2: '#3B82F6',
  XUHO2: '#2563EB',

  // L Family Boosts (Green)
  LH: '#86EFAC',
  LH2O: '#4ADE80',
  XLH2O: '#16A34A',
  LO: '#34D399',
  LHO2: '#10B981',
  XLHO2: '#059669',

  // K Family Boosts (Purple)
  KH: '#D8B4FE',
  KH2O: '#C084FC',
  XKH2O: '#9333EA',
  KO: '#E879F9',
  KHO2: '#A855F7',
  XKHO2: '#7E22CE',

  // Z Family Boosts (Yellow / Gold)
  ZH: '#FDE047',
  ZH2O: '#FACC15',
  XZH2O: '#CA8A04',
  ZO: '#FBBF24',
  ZHO2: '#F59E0B',
  XZHO2: '#D97706',

  // G Family Boosts (Silver / Teal-White)
  GH: '#CBD5E1',
  GH2O: '#94A3B8',
  XGH2O: '#64748B',
  GO: '#99F6E4',
  GHO2: '#2DD4BF',
  XGHO2: '#0D9488',

  // Biomass Chain (Lime-Green)
  biomass: '#84CC16',
  cell: '#84CC16',
  phlegm: '#65A30D',
  tissue: '#4D7C0F',
  muscle: '#65A30D',
  organoid: '#4D7C0F',
  organism: '#3F6212',

  // Metal Chain (Warm Bronze-Grey)
  metal: '#A8A29E',
  alloy: '#A8A29E',
  tube: '#8D7B68',
  fixtures: '#78716C',
  frame: '#78716C',
  hydraulics: '#57534E',
  machine: '#57534E',

  // Silicon Chain (Electric Blue)
  silicon: '#60A5FA',
  wire: '#3B82F6',
  switch: '#2563EB',
  transistor: '#1D4ED8',
  microchip: '#3B82F6',
  circuit: '#2563EB',
  device: '#1D4ED8',

  // Mist Chain (Pink / Magenta)
  mist: '#F472B6',
  condensate: '#EC4899',
  concentrate: '#DB2777',
  extract: '#BE185D',
  spirit: '#EC4899',
  emanation: '#DB2777',
  essence: '#BE185D',

  // Regional Commodities
  composite: '#94A3B8',
  crystal: '#38BDF8',
  liquid: '#2DD4BF',
};

function shardColor(shard: string, idx = 0): string {
  return SHARD_COLOR_MAP[shard] ?? RESOURCE_PALETTE[idx % RESOURCE_PALETTE.length];
}

export function getScreepsResourceColor(key: string, idx = 0): string {
  return SCREEPS_RESOURCE_COLORS[key] ?? RESOURCE_PALETTE[idx % RESOURCE_PALETTE.length];
}

function resourceColor(key: string, idx: number): string {
  return getScreepsResourceColor(key, idx);
}

function shortShardLabel(sh: string): string {
  return sh.replace(/^shard/i, 's');
}

function shortResLabel(key: string, catalog: ResourceCatalogEntry[]): string {
  if (key === '__cpu__') return 'CPU';
  if (key === '__bucket__') return 'Bucket';
  if (key === '__cr__') return 'CR';
  if (key === '__gcl_rate__') return 'GCL增速';
  if (key === '__gpl_rate__') return 'GPL增速';
  if (key === '__total__') return '资源总量';
  if (key === '__storage__') return '总存储';
  if (key === '__minerals__') return '原矿合计';
  if (key === '__boosts__') return '化合物合计';
  const hit = catalog.find((c) => c.key === key);
  if (hit) return hit.key === 'energy' ? 'energy' : hit.key === 'G' ? 'G' : hit.label;
  return key;
}

function fmtCompact(n?: number): string {
  const v = Number(n ?? 0);
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  if (abs > 0 && abs < 100 && Math.abs(v - Math.round(v)) > 0.05) {
    return `${sign}${abs.toFixed(1)}`;
  }
  return `${sign}${Math.round(abs)}`;
}

function isRateMetric(key?: string): boolean {
  return key === '__gcl_rate__' || key === '__gpl_rate__';
}

function fmtMetric(n: number | undefined, key?: string): string {
  return `${fmtCompact(n)}${isRateMetric(key) ? '/h' : ''}`;
}

function fmtDelta(delta: number, key?: string): string {
  if (Math.abs(delta) < 0.05) return '±0';
  return `${delta > 0 ? '+' : ''}${fmtCompact(delta)}${isRateMetric(key) ? '/h' : ''}`;
}

/** Trailing rolling moving average with warm-up over initial prefix so no points are dropped */
function computeRollingAverage(values: number[], windowSize: number): number[] {
  if (windowSize <= 1 || values.length <= 1) return values;
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= windowSize) sum -= values[i - windowSize];
    out.push(sum / Math.min(i + 1, windowSize));
  }
  return out;
}

interface ChartSeries {
  id: string;
  metricKey?: string;
  label: string;
  color: string;
  axis: AxisSide;
  values: number[];
  rawValues: number[];
}

interface AxisBand {
  min: number;
  max: number;
  pxBottom: number;
  pxTop: number;
}

interface AxisTick {
  y: number;
  val: number;
  labelDy?: number;
}

interface AxisScale {
  bands: AxisBand[];
  breaks: Array<{ yCenter: number; yTop: number; yBottom: number; gapFrom: number; gapTo: number }>;
  ticks: AxisTick[];
  yFor: (v: number) => number;
}

const TELEMETRY_KEY_SET = new Set(['__cpu__', '__bucket__', '__cr__', '__gcl_rate__', '__gpl_rate__']);

/**
 * Piecewise Broken-Axis Scale Builder:
 * When multiple curves on the same axis have a large empty vertical gap (>= 32% of span),
 * compresses the empty gap into a crisp visual break band with explicit Y-axis // notches.
 */
function buildAxisScale(
  seriesList: ChartSeries[],
  padT: number,
  plotH: number,
  enableBreak: boolean
): AxisScale {
  const validSeries = seriesList.filter((s) => s.values.length > 0);
  if (validSeries.length === 0) {
    const yBottom = padT + plotH;
    const band: AxisBand = { min: 0, max: 100, pxBottom: yBottom, pxTop: padT };
    return {
      bands: [band],
      breaks: [],
      ticks: [
        { y: yBottom, val: 0 },
        { y: padT, val: 100 },
      ],
      yFor: (v) => yBottom - ((v - 0) / 100) * plotH,
    };
  }

  // First pass: per-series min/max and global span
  // Always anchor Y-axis bounds to the raw sampled resource values (as well as smoothed values)
  // so enabling rolling average never shrinks the Y-axis or truncates raw peaks/valleys.
  const seriesRanges: Array<{ sMin: number; sMax: number }> = [];
  let globalMin = Infinity;
  let globalMax = -Infinity;

  for (const s of validSeries) {
    let sMin = Infinity;
    let sMax = -Infinity;
    const sources = s.rawValues.length > 0 ? [s.rawValues, s.values] : [s.values];
    for (const arr of sources) {
      for (const v of arr) {
        if (!Number.isFinite(v)) continue;
        if (v < sMin) sMin = v;
        if (v > sMax) sMax = v;
      }
    }
    if (!Number.isFinite(sMin) || !Number.isFinite(sMax)) continue;
    if (sMin < globalMin) globalMin = sMin;
    if (sMax > globalMax) globalMax = sMax;
    seriesRanges.push({ sMin, sMax });
  }

  const globalSpan = Math.max(1e-6, globalMax - globalMin);

  // Second pass: tight padded intervals (bounded relative to globalSpan so flat lines don't eat gaps)
  const rawIntervals = seriesRanges.map(({ sMin, sMax }) => {
    const span = sMax - sMin;
    const pad =
      span > 0
        ? Math.min(span * 0.14, globalSpan * 0.08)
        : Math.min(Math.max(1, sMax * 0.03), Math.max(1, globalSpan * 0.03));
    return { min: Math.max(0, sMin - pad), max: sMax + pad };
  });

  // Merge overlapping or close intervals when broken-axis is enabled
  let merged: Array<{ min: number; max: number }> = [];
  if (enableBreak && rawIntervals.length >= 2 && plotH >= 60) {
    const sorted = [...rawIntervals].sort((a, b) => a.min - b.min);
    merged = [{ ...sorted[0] }];
    for (let i = 1; i < sorted.length; i++) {
      const cur = merged[merged.length - 1];
      const next = sorted[i];
      // Merge if overlapping or separated by < 20% of total span
      if (next.min <= cur.max + globalSpan * 0.2) {
        cur.max = Math.max(cur.max, next.max);
      } else {
        merged.push({ ...next });
      }
    }
    // Cap at 3 bands max by merging closest gap if > 3
    while (merged.length > 3) {
      let minGapIdx = 0;
      let minGap = Infinity;
      for (let i = 0; i < merged.length - 1; i++) {
        const g = merged[i + 1].min - merged[i].max;
        if (g < minGap) {
          minGap = g;
          minGapIdx = i;
        }
      }
      merged[minGapIdx].max = merged[minGapIdx + 1].max;
      merged.splice(minGapIdx + 1, 1);
    }

    // Only activate axis break if compressed empty gap(s) are genuinely substantial (>= 32% of span)
    const totalGap = merged.slice(0, -1).reduce((acc, b, idx) => acc + Math.max(0, merged[idx + 1].min - b.max), 0);
    if (merged.length < 2 || totalGap / globalSpan < 0.32) {
      merged = [];
    }
  }

  // Standard single continuous linear axis
  if (merged.length < 2) {
    const span = globalMax - globalMin;
    const pad =
      span > 0
        ? span * 0.12
        : globalMax > 1000
          ? globalMax * 0.1
          : Math.max(2, Number((globalMax * 0.15).toFixed(1)));
    const min = Math.max(0, globalMin - pad);
    const max = globalMax + pad;
    const ySpan = Math.max(1e-6, max - min);
    const yBottom = padT + plotH;
    const band: AxisBand = { min, max, pxBottom: yBottom, pxTop: padT };
    const ticks: AxisTick[] = [0, 0.33, 0.66, 1].map((t) => ({
      y: yBottom - t * plotH,
      val: min + t * ySpan,
    }));
    return {
      bands: [band],
      breaks: [],
      ticks,
      yFor: (v) => yBottom - ((v - min) / ySpan) * plotH,
    };
  }

  // Broken multi-band axis!
  const BREAK_H = plotH < 90 ? 12 : 15;
  const breakCount = merged.length - 1;
  const availH = Math.max(24, plotH - breakCount * BREAK_H);
  const bandH = availH / merged.length;

  const bands: AxisBand[] = [];
  const breaks: AxisScale['breaks'] = [];
  let cursorBottom = padT + plotH;

  for (let i = 0; i < merged.length; i++) {
    const pxBottom = cursorBottom;
    const pxTop = pxBottom - bandH;
    bands.push({
      min: merged[i].min,
      max: merged[i].max,
      pxBottom,
      pxTop,
    });
    if (i < merged.length - 1) {
      const yBottom = pxTop;
      const yTop = pxTop - BREAK_H;
      breaks.push({
        yCenter: (yTop + yBottom) / 2,
        yTop,
        yBottom,
        gapFrom: merged[i].max,
        gapTo: merged[i + 1].min,
      });
      cursorBottom = yTop;
    }
  }

  // Build crisp non-overlapping ticks per band, nudging break-boundary labels away from the // notch
  const ticks: AxisTick[] = [];
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    const h = b.pxBottom - b.pxTop;
    const hasBreakBelow = i > 0;
    const hasBreakAbove = i < bands.length - 1;
    ticks.push({ y: b.pxBottom, val: b.min, labelDy: hasBreakBelow ? 0.5 : 3 });
    if (h >= 46) {
      ticks.push({ y: (b.pxBottom + b.pxTop) / 2, val: (b.min + b.max) / 2, labelDy: 3 });
    }
    ticks.push({ y: b.pxTop, val: b.max, labelDy: hasBreakAbove ? 5.5 : 3 });
  }
  const cleanTicks: AxisTick[] = [];
  for (const tk of ticks) {
    const tkTextY = tk.y + (tk.labelDy ?? 3);
    if (cleanTicks.every((prev) => Math.abs(prev.y + (prev.labelDy ?? 3) - tkTextY) >= 10)) {
      cleanTicks.push(tk);
    }
  }

  const yFor = (v: number): number => {
    for (let i = 0; i < bands.length; i++) {
      const b = bands[i];
      if (v <= b.max || i === bands.length - 1) {
        if (v < b.min && i > 0) {
          const br = breaks[i - 1];
          const t = (v - br.gapFrom) / Math.max(1e-6, br.gapTo - br.gapFrom);
          return br.yBottom - Math.max(0, Math.min(1, t)) * (br.yBottom - br.yTop);
        }
        const t = Math.max(0, Math.min(1, (v - b.min) / Math.max(1e-6, b.max - b.min)));
        return b.pxBottom - t * (b.pxBottom - b.pxTop);
      }
    }
    return padT + plotH;
  };

  return { bands, breaks, ticks: cleanTicks, yFor };
}

function resolveEffectiveAxes(
  seriesBase: Array<{ id: string; maxVal: number }>,
  manualAxes: Record<string, AxisSide>,
  allowAutoDualSplit: boolean,
  enableAxisBreak: boolean
): Record<string, AxisSide> {
  const out: Record<string, AxisSide> = {};
  if (seriesBase.length <= 1) {
    for (const s of seriesBase) out[s.id] = 'left';
    return out;
  }

  const unpinned: Array<{ id: string; maxVal: number }> = [];
  for (const s of seriesBase) {
    if (manualAxes[s.id]) out[s.id] = manualAxes[s.id];
    else unpinned.push(s);
  }

  if (unpinned.length > 0) {
    if (allowAutoDualSplit) {
      const hasTelemetry = seriesBase.some((s) => TELEMETRY_KEY_SET.has(s.id));
      const hasResource = seriesBase.some((s) => !TELEMETRY_KEY_SET.has(s.id));

      if (hasTelemetry && hasResource) {
        // Different units (e.g. energy + CPU/Bucket): always dual-axis (resources on left, telemetry on right)
        for (const s of unpinned) {
          out[s.id] = TELEMETRY_KEY_SET.has(s.id) ? 'right' : 'left';
        }
      } else if (hasTelemetry || !enableAxisBreak) {
        // Mixed telemetry units (CPU vs Bucket vs CR) or broken-axis disabled: auto-split when >= 5x scale gap
        const positives = seriesBase.map((s) => Math.max(1, s.maxVal));
        const maxMag = Math.max(...positives);
        const minMag = Math.min(...positives);
        const needsAutoSplit = maxMag / Math.max(1, minMag) >= 5;
        if (needsAutoSplit) {
          const logMid = (Math.log10(maxMag) + Math.log10(minMag)) / 2;
          for (const s of unpinned) {
            const logV = Math.log10(Math.max(1, s.maxVal));
            out[s.id] = logV < logMid ? 'right' : 'left';
          }
        } else {
          for (const s of unpinned) out[s.id] = 'left';
        }
      } else {
        // All same-unit resources with broken-axis enabled: keep unpinned curves on Left axis
        // so piecewise Broken Y-Axis cleanly compresses empty gaps while preserving magnitude order!
        for (const s of unpinned) out[s.id] = 'left';
      }
    } else {
      for (const s of unpinned) out[s.id] = 'left';
    }
  }

  const allRight = seriesBase.every((s) => out[s.id] === 'right');
  if (allRight && seriesBase.length > 0) {
    out[seriesBase[0].id] = 'left';
  }
  return out;
}

const MultiTrendChart: React.FC<{
  labels: string[];
  timestamps: number[];
  series: ChartSeries[];
  singleArea?: boolean;
  rollingWindow: number;
  showRangeAvg: boolean;
  enableAxisBreak: boolean;
  emptyHint?: string;
  onEmptyClick?: () => void;
}> = ({
  labels,
  timestamps,
  series,
  singleArea = false,
  rollingWindow,
  showRangeAvg,
  enableAxisBreak,
  emptyHint,
  onEmptyClick,
}) => {
  const gradId = useId();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 360, h: 160 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const sync = () => {
      if (el.clientWidth > 20 && el.clientHeight > 20) {
        setSize({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const leftSeries = useMemo(() => series.filter((s) => s.axis === 'left'), [series]);
  const rightSeries = useMemo(() => series.filter((s) => s.axis === 'right'), [series]);
  const hasDualAxis = leftSeries.length > 0 && rightSeries.length > 0;

  const n = labels.length;
  const padL = 32;
  const padR = hasDualAxis ? 32 : 4;
  const padT = hasDualAxis ? 12 : 8;
  const padB = 16;
  const plotW = Math.max(40, size.w - padL - padR);
  const plotH = Math.max(30, size.h - padT - padB);

  const leftScale = useMemo(
    () => buildAxisScale(leftSeries.length > 0 ? leftSeries : series, padT, plotH, enableAxisBreak),
    [leftSeries, series, padT, plotH, enableAxisBreak]
  );
  const rightScale = useMemo(
    () => buildAxisScale(rightSeries, padT, plotH, enableAxisBreak),
    [rightSeries, padT, plotH, enableAxisBreak]
  );

  const xFor = (i: number) => (n <= 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW);
  const yFor = (v: number, axis: AxisSide) => (axis === 'right' && hasDualAxis ? rightScale.yFor(v) : leftScale.yFor(v));

  const buildSmoothPath = (vals: number[], axis: AxisSide) => {
    if (vals.length === 0) return '';
    if (vals.length === 1) return `M ${xFor(0).toFixed(1)} ${yFor(vals[0], axis).toFixed(1)}`;
    let d = `M ${xFor(0).toFixed(1)} ${yFor(vals[0], axis).toFixed(1)}`;
    for (let i = 0; i < vals.length - 1; i++) {
      const x0 = xFor(i);
      const y0 = yFor(vals[i], axis);
      const x1 = xFor(i + 1);
      const y1 = yFor(vals[i + 1], axis);
      const cx = ((x0 + x1) / 2).toFixed(1);
      d += ` C ${cx} ${y0.toFixed(1)}, ${cx} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    }
    return d;
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (n === 0 || series.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left - padL;
    if (n === 1) {
      setHoverIdx(0);
      return;
    }
    const ratio = Math.max(0, Math.min(1, relX / plotW));
    setHoverIdx(Math.round(ratio * (n - 1)));
  };

  const activeTimeFull =
    hoverIdx !== null && timestamps[hoverIdx]
      ? new Date(timestamps[hoverIdx]).toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })
      : '';

  const tooltipLeft = hoverIdx !== null && xFor(hoverIdx) > size.w * 0.54;
  const leftAxisColor = hasDualAxis ? leftSeries[0]?.color ?? 'var(--text-tertiary)' : 'var(--text-tertiary)';
  const rightAxisColor = hasDualAxis ? rightSeries[0]?.color ?? 'var(--text-tertiary)' : 'var(--text-tertiary)';
  const isSmoothed = rollingWindow > 1;

  // Compute per-series arithmetic mean over the currently filtered range (using true raw values)
  const rangeAvgs = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of series) {
      const src = s.rawValues.length > 0 ? s.rawValues : s.values;
      let sum = 0;
      let count = 0;
      for (const v of src) {
        if (!Number.isFinite(v)) continue;
        sum += v;
        count++;
      }
      if (count > 0) map.set(s.id, sum / count);
    }
    return map;
  }, [series]);

  // Compute non-overlapping label positions for range average reference lines
  const avgLines = useMemo(() => {
    if (!showRangeAvg || n === 0) return [];
    const items = series
      .map((s) => {
        const avg = rangeAvgs.get(s.id);
        if (avg === undefined) return null;
        const y = yFor(avg, s.axis);
        const text = `均 ${fmtMetric(avg, s.metricKey ?? s.id)}`;
        return { s, avg, y, labelY: y - 3, text };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.y - b.y);

    // Clamp & gently separate vertically adjacent labels so multi-series mean tags don't overlap
    const minY = padT + 9;
    const maxY = padT + plotH - 3;
    for (let i = 0; i < items.length; i++) {
      let ly = Math.max(minY, Math.min(maxY, items[i].y - 3));
      if (i > 0 && ly - items[i - 1].labelY < 11) {
        ly = Math.min(maxY, items[i - 1].labelY + 11);
      }
      items[i].labelY = ly;
    }
    return items;
  }, [showRangeAvg, n, series, rangeAvgs, leftScale, rightScale, hasDualAxis, padT, plotH]);

  return (
    <div ref={boxRef} className="relative w-full h-full min-h-[70px] select-none">
      {series.length === 0 || n === 0 ? (
        <button
          type="button"
          onClick={onEmptyClick}
          className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[11px] px-3 text-center cursor-pointer hover:opacity-100 opacity-80 transition-opacity"
          style={{ color: 'var(--text-tertiary)' }}
        >
          <Database className="w-4 h-4 opacity-55" />
          <span>{emptyHint || '尚无历史快照，请在卡片设置中触发采样或等待自动同步'}</span>
        </button>
      ) : (
        <>
          <svg
            width={size.w}
            height={size.h}
            className="block overflow-visible"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <clipPath id={`${gradId}-plot`}>
                <rect x={padL - 2} y={padT - 3} width={plotW + 4} height={plotH + 6} />
              </clipPath>
              {series.map((s) => (
                <linearGradient key={s.id} id={`${gradId}-${s.id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
                </linearGradient>
              ))}
            </defs>

            {hasDualAxis && (
              <>
                <text x={padL - 3} y={7.5} textAnchor="end" fontSize="8" fontWeight="600" fill={leftAxisColor}>
                  左
                </text>
                <text x={padL + plotW + 3} y={7.5} textAnchor="start" fontSize="8" fontWeight="600" fill={rightAxisColor}>
                  右
                </text>
              </>
            )}

            {/* Left Y-Axis Spine (drawn cleanly around breaks when axis break is active) */}
            {leftScale.breaks.length > 0 &&
              leftScale.bands.map((b, i) => (
                <line
                  key={`lspine-${i}`}
                  x1={padL}
                  y1={b.pxTop}
                  x2={padL}
                  y2={b.pxBottom}
                  stroke="var(--surface-hairline)"
                  strokeWidth="1"
                />
              ))}

            {/* Right Y-Axis Spine when right axis is broken */}
            {hasDualAxis &&
              rightScale.breaks.length > 0 &&
              rightScale.bands.map((b, i) => (
                <line
                  key={`rspine-${i}`}
                  x1={padL + plotW}
                  y1={b.pxTop}
                  x2={padL + plotW}
                  y2={b.pxBottom}
                  stroke="var(--surface-hairline)"
                  strokeWidth="1"
                />
              ))}

            {/* Left Y-Axis Gridlines & Ticks */}
            {leftScale.ticks.map((tk, idx) => (
              <g key={`lt-${idx}`}>
                <line
                  x1={padL}
                  y1={tk.y}
                  x2={padL + plotW}
                  y2={tk.y}
                  stroke="var(--surface-hairline)"
                  strokeWidth="1"
                  strokeDasharray={idx === 0 ? undefined : '2.5 3'}
                />
                <text
                  x={padL - 3}
                  y={tk.y + (tk.labelDy ?? 3)}
                  textAnchor="end"
                  fontSize="8.5"
                  fill={leftAxisColor}
                  fillOpacity={hasDualAxis ? 0.88 : 1}
                  className="tabular-nums"
                >
                  {fmtCompact(tk.val)}
                </text>
              </g>
            ))}

            {/* Right Y-Axis Ticks */}
            {hasDualAxis &&
              rightScale.ticks.map((tk, idx) => (
                <text
                  key={`rt-${idx}`}
                  x={padL + plotW + 3}
                  y={tk.y + (tk.labelDy ?? 3)}
                  textAnchor="start"
                  fontSize="8.5"
                  fill={rightAxisColor}
                  fillOpacity={0.88}
                  className="tabular-nums"
                >
                  {fmtCompact(tk.val)}
                </text>
              ))}

            {/* Explicit Left Axis Break Bands & Zigzag // Notches */}
            {leftScale.breaks.map((br, idx) => (
              <g key={`lbr-${idx}`}>
                <title>{`纵轴断层截断：已压缩空白区间 ${fmtCompact(br.gapFrom)} ~ ${fmtCompact(br.gapTo)}`}</title>
                {/* Subtle shaded cut strip across chart */}
                <rect
                  x={padL}
                  y={br.yTop + 1}
                  width={plotW}
                  height={Math.max(2, br.yBottom - br.yTop - 2)}
                  fill="var(--surface-hairline)"
                  fillOpacity="0.45"
                />
                <line
                  x1={padL}
                  y1={br.yTop + 1}
                  x2={padL + plotW}
                  y2={br.yTop + 1}
                  stroke="var(--text-tertiary)"
                  strokeOpacity="0.42"
                  strokeWidth="0.9"
                  strokeDasharray="4 3"
                />
                <line
                  x1={padL}
                  y1={br.yBottom - 1}
                  x2={padL + plotW}
                  y2={br.yBottom - 1}
                  stroke="var(--text-tertiary)"
                  strokeOpacity="0.42"
                  strokeWidth="0.9"
                  strokeDasharray="4 3"
                />
                {/* Classic Double-Slash Break Symbol right on the Left Y-Axis */}
                <line
                  x1={padL - 5}
                  y1={br.yCenter - 1}
                  x2={padL + 4}
                  y2={br.yCenter - 5}
                  stroke="#FF9500"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
                <line
                  x1={padL - 5}
                  y1={br.yCenter + 4}
                  x2={padL + 4}
                  y2={br.yCenter}
                  stroke="#FF9500"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </g>
            ))}

            {/* Explicit Right Axis Break Notches if Right Axis also breaks */}
            {hasDualAxis &&
              rightScale.breaks.map((br, idx) => (
                <g key={`rbr-${idx}`}>
                  <line
                    x1={padL + plotW - 4}
                    y1={br.yCenter - 1}
                    x2={padL + plotW + 5}
                    y2={br.yCenter - 5}
                    stroke="#FF9500"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  <line
                    x1={padL + plotW - 4}
                    y1={br.yCenter + 4}
                    x2={padL + plotW + 5}
                    y2={br.yCenter}
                    stroke="#FF9500"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </g>
              ))}

            {n === 1 &&
              series.map((s) => {
                const y = yFor(s.values[0] ?? 0, s.axis);
                return (
                  <g key={`single-${s.id}`}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={padL + plotW}
                      y2={y}
                      stroke={s.color}
                      strokeOpacity="0.45"
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                    />
                    <circle cx={xFor(0)} cy={y} r="4.2" fill={s.color} stroke="#fff" strokeWidth="1.5" />
                  </g>
                );
              })}

            {n >= 2 &&
              series.map((s) => {
                const linePath = buildSmoothPath(s.values, s.axis);
                const areaPath = `${linePath} L ${xFor(n - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
                const ghostRawPath = isSmoothed && series.length <= 2 ? buildSmoothPath(s.rawValues, s.axis) : '';
                return (
                  <g key={s.id}>
                    {singleArea && series.length === 1 && leftScale.breaks.length === 0 && (
                      <path d={areaPath} fill={`url(#${gradId}-${s.id})`} />
                    )}
                    {ghostRawPath && (
                      <path
                        d={ghostRawPath}
                        clipPath={`url(#${gradId}-plot)`}
                        fill="none"
                        stroke={s.color}
                        strokeOpacity={series.length === 1 ? '0.28' : '0.16'}
                        strokeWidth="1.1"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    <path
                      d={linePath}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={series.length === 1 ? '2.2' : '1.9'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={hasDualAxis && s.axis === 'right' ? '4.5 2.5' : undefined}
                    />
                    {n <= 18 &&
                      s.values.map((v, i) => (
                        <circle key={i} cx={xFor(i)} cy={yFor(v, s.axis)} r="2.1" fill={s.color} fillOpacity="0.85" />
                      ))}
                  </g>
                );
              })}

            {/* Current Filtered Time-Range Average Reference Line(s) */}
            {showRangeAvg &&
              avgLines.map(({ s, avg, y, labelY, text }) => (
                <g key={`avg-${s.id}`}>
                  <title>{`${s.label} 当前范围均值: ${fmtMetric(avg, s.metricKey ?? s.id)}`}</title>
                  <line
                    x1={padL}
                    y1={y}
                    x2={padL + plotW}
                    y2={y}
                    stroke={s.color}
                    strokeOpacity={series.length === 1 ? '0.82' : '0.68'}
                    strokeWidth="1.35"
                    strokeDasharray="5 3.5"
                  />
                  <text
                    x={padL + plotW - 2}
                    y={labelY}
                    textAnchor="end"
                    fontSize="8.5"
                    fontWeight="600"
                    fill={s.color}
                    stroke="var(--glass-bg-elevated)"
                    strokeWidth="2.6"
                    paintOrder="stroke"
                    className="tabular-nums"
                  >
                    {text}
                  </text>
                </g>
              ))}

            {hoverIdx !== null && (
              <g>
                <line
                  x1={xFor(hoverIdx)}
                  y1={padT}
                  x2={xFor(hoverIdx)}
                  y2={padT + plotH}
                  stroke="var(--text-tertiary)"
                  strokeOpacity="0.45"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                {series.map((s) => {
                  const val = s.values[hoverIdx];
                  if (val === undefined) return null;
                  return (
                    <circle
                      key={`dot-${s.id}`}
                      cx={xFor(hoverIdx)}
                      cy={yFor(val, s.axis)}
                      r="3.8"
                      fill={s.color}
                      stroke="#fff"
                      strokeWidth="1.5"
                    />
                  );
                })}
              </g>
            )}

            {n === 1 ? (
              <text
                x={xFor(0)}
                y={size.h - 4}
                textAnchor="middle"
                fontSize="9"
                fill="var(--text-tertiary)"
                className="tabular-nums"
              >
                {labels[0]}
              </text>
            ) : (
              <>
                <text x={padL} y={size.h - 4} textAnchor="start" fontSize="9" fill="var(--text-tertiary)" className="tabular-nums">
                  {labels[0]}
                </text>
                {n >= 3 && (
                  <text
                    x={padL + plotW / 2}
                    y={size.h - 4}
                    textAnchor="middle"
                    fontSize="9"
                    fill="var(--text-tertiary)"
                    className="tabular-nums"
                  >
                    {labels[Math.floor((n - 1) / 2)]}
                  </text>
                )}
                <text
                  x={padL + plotW}
                  y={size.h - 4}
                  textAnchor="end"
                  fontSize="9"
                  fill="var(--text-tertiary)"
                  className="tabular-nums"
                >
                  {labels[n - 1]}
                </text>
              </>
            )}
          </svg>

          {hoverIdx !== null && (
            <div
              className={`pointer-events-none absolute top-1 z-20 rounded-xl px-2 py-1 glass-panel-elevated text-[10px] tabular-nums space-y-0.5 min-w-[132px] max-h-[85%] overflow-hidden ${
                tooltipLeft ? 'left-9' : hasDualAxis ? 'right-9' : 'right-1'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                <span>{activeTimeFull}</span>
                {isSmoothed && <span className="text-[8.5px] text-[#0A84FF]">MA{rollingWindow}</span>}
              </div>
              {series.map((s) => {
                const v = s.values[hoverIdx] ?? 0;
                const raw = s.rawValues[hoverIdx] ?? v;
                const d = v - (s.values[0] ?? v);
                return (
                  <div key={s.id} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 truncate">
                      <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: s.color }} />
                      <span className="truncate">{s.label}</span>
                      {hasDualAxis && (
                        <span className="text-[8.5px] opacity-60">[{s.axis === 'right' ? '右' : '左'}]</span>
                      )}
                    </span>
                    <span className="font-semibold shrink-0">
                      {fmtMetric(v, s.metricKey ?? s.id)}
                      {isSmoothed ? (
                        <span className="ml-1 text-[8.5px] font-normal opacity-60">
                          原{fmtMetric(raw, s.metricKey ?? s.id)}
                        </span>
                      ) : n >= 2 ? (
                        <span
                          className="ml-1 text-[9px] font-normal"
                          style={{ color: d > 0 ? '#30D158' : d < 0 ? '#FF3B30' : 'var(--text-tertiary)' }}
                        >
                          ({fmtDelta(d, s.metricKey ?? s.id)})
                        </span>
                      ) : null}
                      {showRangeAvg && rangeAvgs.has(s.id) && (
                        <span className="ml-1 text-[8.5px] font-normal opacity-70">
                          均{fmtMetric(rangeAvgs.get(s.id), s.metricKey ?? s.id)}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export const ScreepsResourceTrendWidget: PluginWidgetComponent<ScreepsResourceTrendData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const data = envelope?.data;
  const [shardView, setShardView] = useState<string>('all');

  const catalog = data?.resourceCatalog ?? [];
  const selectedResources = data?.selectedResources ?? [];
  const manualAxes = data?.resourceAxes ?? {};
  const rollingWindow = data?.rollingWindow ?? 1;
  const showRangeAvg = data?.showRangeAvg === true;
  const enableAxisBreak = data?.enableAxisBreak !== false;
  const isEmptySelection = selectedResources.length === 0;
  const isMultiResource = selectedResources.length > 1;
  const activeRange: TrendRangeKey = data?.range ?? '24h';

  useEffect(() => {
    if (isMultiResource && shardView === 'compare') {
      setShardView('all');
    }
  }, [isMultiResource, shardView]);

  const handleRangeChange = (r: TrendRangeKey) => {
    void onAction('setRange', { range: r });
  };

  const chartModel = useMemo(() => {
    if (!data || data.points.length === 0 || isEmptySelection) {
      return {
        labels: [] as string[],
        timestamps: [] as number[],
        series: [] as ChartSeries[],
        singleArea: true,
        effectiveAxes: {} as Record<string, AxisSide>,
      };
    }
    const labels = data.points.map((p) => p.label);
    const timestamps = data.points.map((p) => p.ts);

    if (isMultiResource) {
      const targetShard = shardView !== 'all' && shardView !== 'compare' && data.shards.includes(shardView) ? shardView : null;
      const rawList = selectedResources.map((resKey, idx) => {
        const rawValues = data.points.map((p) =>
          targetShard ? p.perShard[targetShard]?.values[resKey] ?? 0 : p.all.values[resKey] ?? 0
        );
        const values = computeRollingAverage(rawValues, rollingWindow);
        const maxVal = rawValues.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
        return {
          id: resKey,
          label: shortResLabel(resKey, catalog),
          color: resourceColor(resKey, idx),
          values,
          rawValues,
          maxVal,
        };
      });

      const effectiveAxes = resolveEffectiveAxes(
        rawList.map((r) => ({ id: r.id, maxVal: r.maxVal })),
        manualAxes,
        true,
        enableAxisBreak
      );

      const series: ChartSeries[] = rawList.map((r) => ({
        id: r.id,
        label: r.label,
        color: r.color,
        axis: effectiveAxes[r.id] ?? 'left',
        values: r.values,
        rawValues: r.rawValues,
      }));
      return { labels, timestamps, series, singleArea: false, effectiveAxes };
    }

    const resKey = selectedResources[0];
    const resLabel = shortResLabel(resKey, catalog);

    if (shardView === 'compare' && data.shards.length > 1) {
      // Multi-shard comparison of the SAME resource: keep on Left axis so Broken Y-Axis cleanly compresses gaps!
      const rawShards = data.shards.map((sh, idx) => {
        const rawValues = data.points.map((p) => p.perShard[sh]?.values[resKey] ?? 0);
        const values = computeRollingAverage(rawValues, rollingWindow);
        const maxVal = rawValues.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
        return {
          id: sh,
          label: `${shortShardLabel(sh)}·${resLabel}`,
          color: shardColor(sh, idx),
          values,
          rawValues,
          maxVal,
        };
      });
      const effectiveAxes = resolveEffectiveAxes(
        rawShards.map((r) => ({ id: r.id, maxVal: r.maxVal })),
        manualAxes,
        false,
        enableAxisBreak
      );
      const series: ChartSeries[] = rawShards.map((r) => ({
        id: r.id,
        metricKey: resKey,
        label: r.label,
        color: r.color,
        axis: effectiveAxes[r.id] ?? 'left',
        values: r.values,
        rawValues: r.rawValues,
      }));
      return { labels, timestamps, series, singleArea: false, effectiveAxes };
    }

    if (shardView !== 'all' && shardView !== 'compare' && data.shards.includes(shardView)) {
      const idx = data.shards.indexOf(shardView);
      const rawValues = data.points.map((p) => p.perShard[shardView]?.values[resKey] ?? 0);
      const values = computeRollingAverage(rawValues, rollingWindow);
      return {
        labels,
        timestamps,
        series: [
          {
            id: shardView,
            metricKey: resKey,
            label: `${shortShardLabel(shardView)}·${resLabel}`,
            color: shardColor(shardView, idx),
            axis: 'left' as AxisSide,
            values,
            rawValues,
          },
        ],
        singleArea: true,
        effectiveAxes: { [resKey]: 'left' as AxisSide },
      };
    }

    const rawValues = data.points.map((p) => p.all.values[resKey] ?? 0);
    const values = computeRollingAverage(rawValues, rollingWindow);
    return {
      labels,
      timestamps,
      series: [
        {
          id: resKey,
          metricKey: resKey,
          label: `全服·${resLabel}`,
          color: resourceColor(resKey, 0),
          axis: 'left' as AxisSide,
          values,
          rawValues,
        },
      ],
      singleArea: true,
      effectiveAxes: { [resKey]: 'left' as AxisSide },
    };
  }, [data, shardView, selectedResources, isEmptySelection, isMultiResource, catalog, manualAxes, rollingWindow, enableAxisBreak]);

  const activeScopeSummary = useMemo(() => {
    if (!data?.summaryAll) return null;
    if (shardView !== 'all' && shardView !== 'compare') {
      return data.summaryPerShard.find((s) => s.shard === shardView) ?? data.summaryAll;
    }
    return data.summaryAll;
  }, [data, shardView]);

  const primaryKey = selectedResources[0];
  const primaryLatest = primaryKey ? activeScopeSummary?.latest[primaryKey] ?? 0 : 0;
  const primaryDelta = primaryKey ? primaryLatest - (activeScopeSummary?.first[primaryKey] ?? primaryLatest) : 0;

  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'demo'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
    >
      {({ form }) => {
        if (!data) {
          return (
            <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--text-tertiary)' }}>
              正在读取资源历史走势…
            </div>
          );
        }

        if (form === 'micro') {
          return (
            <div className="h-full flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold truncate">
                  {primaryKey ? shortResLabel(primaryKey, catalog) : '未选资源'}
                </span>
                <StatusPill label={`${data.sampleCount} 点`} tone={data.sampleCount > 0 ? 'live' : 'demo'} />
              </div>
              {isEmptySelection ? (
                <div className="text-[10.5px]" style={{ color: 'var(--text-tertiary)' }}>
                  点右上角设置选资源
                </div>
              ) : (
                <div className="tabular-nums">
                  <div className="text-lg font-semibold leading-none">{fmtMetric(primaryLatest, primaryKey)}</div>
                  <div
                    className="text-[10px] mt-1 font-medium"
                    style={{ color: primaryDelta > 0 ? '#30D158' : primaryDelta < 0 ? '#FF3B30' : 'var(--text-tertiary)' }}
                  >
                    {activeRange.toUpperCase()} {fmtDelta(primaryDelta, primaryKey)}
                  </div>
                </div>
              )}
            </div>
          );
        }

        const hasMultiShards = data.shards.length > 1;

        return (
          <div className="h-full flex flex-col gap-1.5 min-h-0">
            {/* Compact Single-Line Top Control Bar: Scope Tabs + Time Range */}
            <div className="flex items-center justify-between gap-1 flex-nowrap shrink-0 min-w-0">
              <div
                className="inline-flex items-center gap-0.5 rounded-full p-0.5 overflow-x-auto glass-scroll min-w-0"
                style={{ background: 'var(--surface-hairline)' }}
              >
                <button
                  type="button"
                  title="全服合计"
                  onClick={() => setShardView('all')}
                  className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                    shardView === 'all' ? 'shadow-xs' : 'opacity-65 hover:opacity-100'
                  }`}
                  style={{
                    background: shardView === 'all' ? 'var(--glass-bg-elevated)' : 'transparent',
                    color: 'var(--text-primary)',
                  }}
                >
                  全服
                </button>
                {hasMultiShards && !isMultiResource && (
                  <button
                    type="button"
                    title="多 Shard 同图对比（自动截断高低断层）"
                    onClick={() => setShardView('compare')}
                    className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                      shardView === 'compare' ? 'shadow-xs' : 'opacity-65 hover:opacity-100'
                    }`}
                    style={{
                      background: shardView === 'compare' ? 'var(--glass-bg-elevated)' : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    多S
                  </button>
                )}
                {data.shards.map((sh, idx) => {
                  const active = shardView === sh;
                  return (
                    <button
                      key={sh}
                      type="button"
                      title={sh}
                      onClick={() => setShardView(sh)}
                      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                        active ? 'shadow-xs' : 'opacity-65 hover:opacity-100'
                      }`}
                      style={{
                        background: active ? 'var(--glass-bg-elevated)' : 'transparent',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: shardColor(sh, idx) }} />
                      {shortShardLabel(sh)}
                    </button>
                  );
                })}
              </div>

              <div
                className="inline-flex items-center rounded-full p-0.5 shrink-0"
                style={{ background: 'var(--surface-hairline)' }}
              >
                {RANGE_OPTIONS.map((r) => {
                  const active = activeRange === r.key;
                  return (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => handleRangeChange(r.key)}
                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold transition-all cursor-pointer ${
                        active ? 'shadow-xs' : 'opacity-60 hover:opacity-100'
                      }`}
                      style={{
                        background: active ? 'var(--glass-bg-elevated)' : 'transparent',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Full-Height Interactive Dual-Axis + Broken-Axis + Rolling-Average Chart */}
            <div className="flex-1 min-h-0 rounded-2xl px-1 pt-1 pb-0.5 glass-subtle flex flex-col">
              <div className="flex items-center justify-between gap-1.5 px-1 pb-0.5 shrink-0 text-[10px] tabular-nums">
                {isEmptySelection ? (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="text-[10px] hover:underline cursor-pointer truncate"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    未勾选资源 · 点设置选择曲线
                  </button>
                ) : isMultiResource ? (
                  <div className="flex items-center gap-1 overflow-x-auto glass-scroll min-w-0">
                    {(() => {
                      const showAxisTag = chartModel.series.some((s) => s.axis === 'right');
                      return selectedResources.map((k, idx) => {
                        const axis = chartModel.effectiveAxes[k] ?? 'left';
                        return (
                          <span
                            key={k}
                            className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-medium shrink-0"
                            style={{ background: 'var(--surface-hairline)' }}
                          >
                            <span className="h-1.5 w-1.5 rounded-full" style={{ background: resourceColor(k, idx) }} />
                            <span>{shortResLabel(k, catalog)}</span>
                            {showAxisTag && (
                              <span
                                className="text-[8px] font-semibold"
                                style={{ color: axis === 'right' ? '#FF9500' : '#0A84FF' }}
                              >
                                {axis === 'right' ? '右' : '左'}
                              </span>
                            )}
                          </span>
                        );
                      });
                    })()}
                  </div>
                ) : (
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="font-semibold text-xs" style={{ color: 'var(--text-primary)' }}>
                      {fmtMetric(primaryLatest, primaryKey)}
                    </span>
                    <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                      {shortResLabel(primaryKey!, catalog)}
                    </span>
                    {data.sampleCount >= 2 && (
                      <span
                        className="inline-flex items-center font-semibold shrink-0"
                        style={{
                          color: primaryDelta > 0 ? '#30D158' : primaryDelta < 0 ? '#FF3B30' : 'var(--text-tertiary)',
                        }}
                      >
                        {primaryDelta > 0 ? (
                          <ArrowUpRight className="w-3 h-3" />
                        ) : primaryDelta < 0 ? (
                          <ArrowDownRight className="w-3 h-3" />
                        ) : null}
                        {fmtDelta(primaryDelta, primaryKey)}
                      </span>
                    )}
                  </div>
                )}

                <span className="inline-flex items-center gap-1 text-[9px] shrink-0" style={{ color: 'var(--text-tertiary)' }}>
                  {showRangeAvg && !isMultiResource && chartModel.series.length === 1 && chartModel.series[0].rawValues.length > 0 && (
                    <span
                      className="rounded px-1 py-0.5 text-[8px] font-semibold leading-none"
                      style={{ background: `${chartModel.series[0].color}22`, color: chartModel.series[0].color }}
                    >
                      均
                      {fmtMetric(
                        chartModel.series[0].rawValues.reduce((a, b) => a + b, 0) /
                          chartModel.series[0].rawValues.length,
                        primaryKey
                      )}
                    </span>
                  )}
                  {rollingWindow > 1 && (
                    <span className="rounded px-1 py-0.5 text-[8px] font-semibold bg-[#0A84FF]/15 text-[#0A84FF] leading-none">
                      MA{rollingWindow}
                    </span>
                  )}
                  <span>{data.sampleCount}点</span>
                </span>
              </div>

              <div className="flex-1 min-h-0">
                <MultiTrendChart
                  labels={chartModel.labels}
                  timestamps={chartModel.timestamps}
                  series={chartModel.series}
                  singleArea={chartModel.singleArea}
                  rollingWindow={rollingWindow}
                  showRangeAvg={showRangeAvg}
                  enableAxisBreak={enableAxisBreak}
                  emptyHint={
                    isEmptySelection
                      ? '未勾选任何资源，点击卡片右上角齿轮设置选择要展示的曲线'
                      : undefined
                  }
                  onEmptyClick={onOpenSettings}
                />
              </div>
            </div>
          </div>
        );
      }}
    </WidgetShell>
  );
};
