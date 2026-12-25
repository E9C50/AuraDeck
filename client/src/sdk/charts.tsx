import React, { useId, useMemo, useState } from 'react';

export interface ChartPoint {
  label: string;
  value: number;
}

export interface HeatmapDay {
  date: string; // YYYY-MM-DD
  count: number;
  detail?: string;
}

/**
 * Unified Apple-style Smooth Area & Line Spark Chart
 */
export const AreaSparkChart: React.FC<{
  data: ChartPoint[];
  color?: string;
  height?: number;
  unit?: string;
  min?: number;
  max?: number;
  showLabels?: boolean;
}> = ({ data, color = '#007AFF', height = 96, unit = '', min, max, showLabels = true }) => {
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data || data.length < 2) {
    return (
      <div
        className="flex items-center justify-center text-xs"
        style={{ height, color: 'var(--text-tertiary)' }}
      >
        等待数据采样…
      </div>
    );
  }

  const width = 320;
  const padTop = 10;
  const padBottom = showLabels ? 20 : 6;
  const padX = 6;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const vals = data.map((d) => d.value);
  const vMin = min !== undefined ? min : Math.min(...vals);
  const vMax = max !== undefined ? max : Math.max(...vals);
  const span = Math.max(1, vMax - vMin);

  const pts = data.map((d, i) => ({
    x: padX + (i / (data.length - 1)) * plotW,
    y: padTop + plotH - ((d.value - vMin) / span) * plotH,
    ...d,
  }));

  let linePath = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    linePath += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;
  const active = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div className="relative w-full select-none">
      {active && (
        <div
          className="pointer-events-none absolute -top-1 right-1 z-10 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums glass-subtle"
          style={{ color: 'var(--text-primary)' }}
        >
          {active.label} · {active.value}
          {unit}
        </div>
      )}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible"
        style={{ height }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.34" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <line
          x1={padX}
          y1={padTop + plotH}
          x2={width - padX}
          y2={padTop + plotH}
          stroke="var(--surface-hairline)"
          strokeWidth="1"
        />
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {active && (
          <>
            <line
              x1={active.x}
              y1={padTop}
              x2={active.x}
              y2={padTop + plotH}
              stroke={color}
              strokeOpacity="0.3"
              strokeDasharray="3 3"
            />
            <circle cx={active.x} cy={active.y} r="4.2" fill={color} stroke="#fff" strokeWidth="1.8" />
          </>
        )}
        {pts.map((p, idx) => (
          <rect
            key={idx}
            x={p.x - plotW / data.length / 2}
            y={0}
            width={plotW / data.length}
            height={height}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(idx)}
          />
        ))}
        {showLabels && (
          <>
            <text x={padX} y={height - 3} fontSize="10" fill="var(--text-tertiary)" className="tabular-nums">
              {pts[0].label}
            </text>
            <text
              x={width / 2}
              y={height - 3}
              textAnchor="middle"
              fontSize="10"
              fill="var(--text-tertiary)"
              className="tabular-nums"
            >
              {pts[Math.floor(pts.length / 2)].label}
            </text>
            <text
              x={width - padX}
              y={height - 3}
              textAnchor="end"
              fontSize="10"
              fill="var(--text-tertiary)"
              className="tabular-nums"
            >
              {pts[pts.length - 1].label}
            </text>
          </>
        )}
      </svg>
    </div>
  );
};

/**
 * Unified Apple Activity-style Circular Ring Gauge
 */
export const RingGauge: React.FC<{
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label: string;
  valueText?: string;
}> = ({ percent, size = 70, strokeWidth = 6.5, color = '#007AFF', label, valueText }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--surface-hairline)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 500ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </svg>
        <span className="absolute text-xs font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
          {valueText ?? `${Math.round(clamped)}%`}
        </span>
      </div>
      <span className="text-[10.5px] font-medium truncate max-w-full" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </span>
    </div>
  );
};

/**
 * Unified Rounded Progress Bar Meter
 */
export const BarMeter: React.FC<{
  percent: number;
  color?: string;
  height?: number;
}> = ({ percent, color = '#007AFF', height = 6 }) => {
  const clamped = Math.max(2, Math.min(100, percent));
  return (
    <div
      className="w-full overflow-hidden rounded-full"
      style={{ height, background: 'var(--surface-hairline)' }}
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${clamped}%`,
          background: color,
          transition: 'width 450ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
    </div>
  );
};

const HEATMAP_PALETTES: Record<'green' | 'purple' | 'blue', [string, string, string, string, string]> = {
  green: ['var(--surface-hairline)', 'rgba(52,199,89,0.28)', 'rgba(52,199,89,0.52)', 'rgba(40,180,75,0.78)', '#248A3D'],
  purple: ['var(--surface-hairline)', 'rgba(175,82,222,0.24)', 'rgba(175,82,222,0.48)', 'rgba(155,66,210,0.76)', '#8944AB'],
  blue: ['var(--surface-hairline)', 'rgba(0,122,255,0.22)', 'rgba(0,122,255,0.46)', 'rgba(0,122,255,0.75)', '#005EC4'],
};

/**
 * Unified 1-Year GitHub-style Contribution Calendar Heatmap Wall
 * Responsive pure SVG (52~53 weekly columns × 7 rows):
 * Auto-fits 100% of the current card width with ZERO horizontal scrollbars!
 */
export const ContributionHeatmap: React.FC<{
  days: HeatmapDay[];
  palette?: 'green' | 'purple' | 'blue';
  weeks?: number;
  formatValue?: (count: number) => string;
  title?: string;
}> = ({
  days,
  palette = 'green',
  weeks = 53,
  formatValue = (v) => String(v),
  title,
}) => {
  const [hovered, setHovered] = useState<HeatmapDay | null>(null);
  const colors = HEATMAP_PALETTES[palette];

  const { columns, monthHeaders, maxCount } = useMemo(() => {
    const sliceCount = weeks * 7;
    const trimmed = days.slice(-sliceCount);
    const max = Math.max(1, ...trimmed.map((d) => d.count));

    // Align first column to Sunday so every column is strictly 1 calendar week (Sun..Sat)
    const cols: Array<Array<HeatmapDay | null>> = [];
    if (trimmed.length > 0) {
      const firstDow = new Date(`${trimmed[0].date}T00:00:00`).getDay();
      let curCol: Array<HeatmapDay | null> = Array.from({ length: firstDow }, () => null);
      for (const day of trimmed) {
        curCol.push(day);
        if (curCol.length === 7) {
          cols.push(curCol);
          curCol = [];
        }
      }
      if (curCol.length > 0) {
        while (curCol.length < 7) curCol.push(null);
        cols.push(curCol);
      }
    }

    const months: Array<{ colIdx: number; label: string }> = [];
    let lastMonth = -1;
    let lastLabelCol = -10;
    cols.forEach((col, colIdx) => {
      const firstReal = col.find(Boolean);
      if (!firstReal) return;
      const m = Number(firstReal.date.slice(5, 7));
      if (m !== lastMonth) {
        lastMonth = m;
        // Ensure month labels never overlap even at narrow card widths
        if (colIdx - lastLabelCol >= 4) {
          months.push({ colIdx, label: `${m}月` });
          lastLabelCol = colIdx;
        }
      }
    });

    return { columns: cols, monthHeaders: months, maxCount: max };
  }, [days, weeks]);

  const levelFor = (count: number): number => {
    if (count <= 0) return 0;
    const ratio = count / maxCount;
    if (ratio <= 0.25) return 1;
    if (ratio <= 0.5) return 2;
    if (ratio <= 0.78) return 3;
    return 4;
  };

  const cell = 10;
  const gap = 2;
  const step = cell + gap;
  const leftW = 15;
  const topH = 14;
  const colCount = Math.max(1, columns.length);
  const vbWidth = leftW + colCount * step - gap;
  const vbHeight = topH + 7 * step - gap;

  return (
    <div className="space-y-1.5 select-none w-full">
      <div className="flex items-center justify-between gap-2 min-h-[16px]">
        <span className="text-[10px] font-medium truncate" style={{ color: 'var(--text-secondary)' }}>
          {hovered ? (
            <span className="tabular-nums font-semibold" style={{ color: 'var(--text-primary)' }}>
              {hovered.date} · {formatValue(hovered.count)}
              {hovered.detail ? ` (${hovered.detail})` : ''}
            </span>
          ) : (
            title || '近一年日历墙'
          )}
        </span>
        <div className="flex items-center gap-0.5 text-[9px] shrink-0" style={{ color: 'var(--text-tertiary)' }}>
          <span>少</span>
          {colors.map((c, idx) => (
            <span
              key={idx}
              className="h-2 w-2 rounded-[2px] inline-block"
              style={{ background: c }}
            />
          ))}
          <span>多</span>
        </div>
      </div>

      {/* Pure Responsive SVG: 100% auto-fits card width, zero horizontal scrollbar */}
      <svg
        viewBox={`0 0 ${vbWidth} ${vbHeight}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-auto max-h-[132px] block overflow-visible"
        onMouseLeave={() => setHovered(null)}
      >
        {/* Month Axis Labels */}
        {monthHeaders.map((mh) => (
          <text
            key={`${mh.colIdx}-${mh.label}`}
            x={leftW + mh.colIdx * step}
            y={10}
            fontSize="9"
            fill="var(--text-tertiary)"
          >
            {mh.label}
          </text>
        ))}

        {/* Weekday Legend (Mon / Wed / Fri) */}
        {[
          { row: 1, label: '一' },
          { row: 3, label: '三' },
          { row: 5, label: '五' },
        ].map((wd) => (
          <text
            key={wd.row}
            x={0}
            y={topH + wd.row * step + cell - 1.5}
            fontSize="8.5"
            fill="var(--text-tertiary)"
          >
            {wd.label}
          </text>
        ))}

        {/* 52~53 Weekly Columns × 7 Days */}
        {columns.map((week, wIdx) =>
          week.map((day, dIdx) => {
            if (!day) return null;
            const x = leftW + wIdx * step;
            const y = topH + dIdx * step;
            const isHovered = hovered?.date === day.date;
            return (
              <rect
                key={day.date}
                x={x}
                y={y}
                width={cell}
                height={cell}
                rx={2.2}
                fill={colors[levelFor(day.count)]}
                stroke={isHovered ? 'var(--text-primary)' : 'none'}
                strokeWidth={isHovered ? 1.2 : 0}
                className="cursor-pointer transition-opacity duration-100"
                onMouseEnter={() => setHovered(day)}
              >
                <title>
                  {day.date}: {formatValue(day.count)}
                  {day.detail ? ` (${day.detail})` : ''}
                </title>
              </rect>
            );
          })
        )}
      </svg>
    </div>
  );
};
