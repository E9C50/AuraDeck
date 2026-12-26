import {
  getPluginConfigRecord,
  listScreepsHistoryTargets,
  queryScreepsResourceHistory,
  queryScreepsTelemetryHistory,
  type ScreepsTelemetryRow,
} from '../core/db.js';
import { pluginEngine, type ServerPluginDefinition } from '../core/pluginEngine.js';
import { findGlobalScreepsPreset, SCREEPS_POLL_INTERVAL_MS } from './screepsShared.js';

export type TrendRangeKey = '6h' | '24h' | '7d' | '30d';
export type ResourceCategoryGroup = 'telemetry' | 'aggregate' | 'core' | 'mineral' | 'boost' | 'other';

export interface ResourceCatalogEntry {
  key: string;
  label: string;
  group: ResourceCategoryGroup;
  latestTotal: number;
  deltaTotal: number;
}

export interface ShardResourcesBucket {
  roomCount: number;
  values: Record<string, number>;
}

export interface ResourceTrendPoint {
  ts: number;
  label: string;
  all: ShardResourcesBucket;
  perShard: Record<string, ShardResourcesBucket>;
}

export interface ShardTrendSummary {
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
  resourceAxes: Record<string, 'left' | 'right'>;
  rollingWindow: number;
  showRangeAvg: boolean;
  enableAxisBreak: boolean;
  intervalMinutes: number;
  sampleCount: number;
  oldestTs: number | null;
  latestTs: number | null;
  shards: string[];
  resourceCatalog: ResourceCatalogEntry[];
  points: ResourceTrendPoint[];
  summaryAll: ShardTrendSummary | null;
  summaryPerShard: ShardTrendSummary[];
  availableTargets: Array<{ serverUrl: string; player: string; pointCount: number }>;
}

const TELEMETRY_KEYS = ['__cpu__', '__bucket__', '__cr__', '__gcl_rate__', '__gpl_rate__'] as const;
const CORE_KEYS = ['energy', 'G', 'ops', 'power'] as const;
const MINERAL_KEYS = ['X', 'O', 'H', 'U', 'L', 'K', 'Z'] as const;
const BOOST_KEYS = [
  'XGH2O', 'GH2O', 'GH',
  'XGHO2', 'GHO2', 'GO',
  'XLH2O', 'LH2O', 'LH',
  'XLHO2', 'LHO2', 'LO',
  'XKH2O', 'KH2O', 'KH',
  'XKHO2', 'KHO2', 'KO',
  'XUH2O', 'UH2O', 'UH',
  'XUHO2', 'UHO2', 'UO',
  'XZH2O', 'ZH2O', 'ZH',
  'XZHO2', 'ZHO2', 'ZO',
] as const;

const AGGREGATE_DEFS: Array<{ key: string; label: string }> = [
  { key: '__total__', label: '资源总量' },
  { key: '__storage__', label: '总存储' },
  { key: '__minerals__', label: '原矿合计' },
  { key: '__boosts__', label: '化合物合计' },
];

const FRIENDLY_LABELS: Record<string, string> = {
  __cpu__: 'CPU 消耗',
  __bucket__: 'Bucket',
  __cr__: 'CR 余额',
  __gcl_rate__: 'GCL 增速 (/h)',
  __gpl_rate__: 'GPL 增速 (/h)',
  __total__: '资源总量',
  __storage__: '总存储',
  __minerals__: '原矿合计',
  __boosts__: '化合物合计',
  energy: 'energy (能量)',
  G: 'G (Ghodium)',
  ops: 'ops',
  power: 'power',
};

const RANGE_MS: Record<TrendRangeKey, number> = {
  '6h': 6 * 3600_000,
  '24h': 24 * 3600_000,
  '7d': 7 * 86_400_000,
  '30d': 30 * 86_400_000,
};

function classifyResource(key: string): { group: ResourceCategoryGroup; order: number } {
  const telIdx = (TELEMETRY_KEYS as readonly string[]).indexOf(key);
  if (telIdx >= 0) return { group: 'telemetry', order: telIdx };
  const aggIdx = AGGREGATE_DEFS.findIndex((a) => a.key === key);
  if (aggIdx >= 0) return { group: 'aggregate', order: 50 + aggIdx };
  const coreIdx = (CORE_KEYS as readonly string[]).indexOf(key);
  if (coreIdx >= 0) return { group: 'core', order: 100 + coreIdx };
  const minIdx = (MINERAL_KEYS as readonly string[]).indexOf(key);
  if (minIdx >= 0) return { group: 'mineral', order: 200 + minIdx };
  const boostIdx = (BOOST_KEYS as readonly string[]).indexOf(key);
  if (boostIdx >= 0) return { group: 'boost', order: 300 + boostIdx };
  return { group: 'other', order: 500 };
}

function enrichValues(
  storageUsed: number,
  totalResources: number,
  rawTotals: Record<string, number>
): Record<string, number> {
  const out: Record<string, number> = {};
  let sumAll = 0;
  for (const [k, v] of Object.entries(rawTotals)) {
    const n = Number(v) || 0;
    if (n > 0) {
      out[k] = n;
      sumAll += n;
    }
  }
  let minerals = 0;
  for (const k of MINERAL_KEYS) minerals += out[k] ?? 0;
  let boosts = 0;
  for (const k of BOOST_KEYS) boosts += out[k] ?? 0;

  out.__total__ = totalResources > 0 ? totalResources : sumAll;
  out.__storage__ = storageUsed;
  out.__minerals__ = minerals;
  out.__boosts__ = boosts;
  return out;
}

function formatTsLabel(ts: number, range: TrendRangeKey): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (range === '6h' || range === '24h') {
    return `${hh}:${mm}`;
  }
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${mo}-${da} ${hh}:${mm}`;
}

function downsamplePoints<T>(arr: T[], maxPoints: number): T[] {
  if (arr.length <= maxPoints) return arr;
  const out: T[] = [];
  const step = (arr.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    out.push(arr[Math.round(i * step)]);
  }
  return out;
}

function parseSelectedResources(raw: unknown): string[] {
  // Default new cards to empty [] (no resources checked until user picks them)
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x).trim()).filter(Boolean).slice(0, 10);
  }
  if (typeof raw === 'string') {
    if (!raw.trim()) return [];
    return raw
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
  }
  return [];
}

function parseResourceAxes(raw: unknown): Record<string, 'left' | 'right'> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, 'left' | 'right'> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === 'left' || v === 'right') out[k] = v;
  }
  return out;
}

function isTelemetryOnlySelection(selected: string[]): boolean {
  return selected.length > 0 && selected.every((k) => (TELEMETRY_KEYS as readonly string[]).includes(k));
}

function findNearestTelemetryBucket(
  telTimestamps: number[],
  telByTs: Map<number, Record<string, ScreepsTelemetryRow>>,
  targetTs: number,
  maxDiffMs: number
): Record<string, ScreepsTelemetryRow> | null {
  if (telTimestamps.length === 0) return null;
  let bestTs: number | null = null;
  let bestDiff = Infinity;
  for (const t of telTimestamps) {
    const diff = Math.abs(t - targetTs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestTs = t;
    }
  }
  if (bestTs !== null && bestDiff <= maxDiffMs) {
    return telByTs.get(bestTs) ?? null;
  }
  return null;
}

/**
 * Convert cumulative monotonic points (GCL / GPL) into hourly growth rate (pts/h)
 * using a >= 10-minute trailing slope window (falling back to >= 45s during initial warm-up)
 * so 2-minute tick jitter is suppressed while still capturing real trend shifts.
 */
function computeHourlyRateSeries(points: Array<{ ts: number; val: number }>): Map<number, number> {
  const out = new Map<number, number>();
  if (points.length < 2) return out;
  const TARGET_WINDOW_MS = 10 * 60_000;
  const MIN_SPAN_MS = 45_000;

  let anchorIdx = 0;
  for (let i = 1; i < points.length; i++) {
    const cur = points[i];
    // Advance anchorIdx as far right as possible while maintaining >= TARGET_WINDOW_MS span
    while (anchorIdx + 1 < i && cur.ts - points[anchorIdx + 1].ts >= TARGET_WINDOW_MS) {
      anchorIdx++;
    }
    const anchor = points[anchorIdx];
    const spanMs = cur.ts - anchor.ts;
    if (spanMs < MIN_SPAN_MS) continue;
    const delta = cur.val - anchor.val;
    const rate = delta > 0 ? delta / (spanMs / 3600_000) : 0;
    out.set(cur.ts, Math.round(rate * 10) / 10);
  }
  return out;
}

function attachTelemetryToBucket(
  shards: string[],
  perShard: Record<string, ShardResourcesBucket>,
  allValues: Record<string, number>,
  telBucket: Record<string, ScreepsTelemetryRow> | null,
  gclRate?: number,
  gplRate?: number
): void {
  if (telBucket) {
    let cpuSum = 0;
    let cpuHas = false;
    let bucketSum = 0;
    let bucketCount = 0;
    let crVal: number | null = null;

    for (const sh of shards) {
      const t = telBucket[sh];
      if (!t) continue;
      if (!perShard[sh]) perShard[sh] = { roomCount: 0, values: {} };
      if (t.cpuUsed !== null) {
        perShard[sh].values.__cpu__ = t.cpuUsed;
        cpuSum += t.cpuUsed;
        cpuHas = true;
      }
      if (t.bucket !== null) {
        perShard[sh].values.__bucket__ = t.bucket;
        bucketSum += t.bucket;
        bucketCount++;
      }
      if (t.credits !== null) {
        perShard[sh].values.__cr__ = t.credits;
        crVal = t.credits;
      }
    }

    if (cpuHas) allValues.__cpu__ = Math.round(cpuSum * 100) / 100;
    if (bucketCount > 0) allValues.__bucket__ = Math.round(bucketSum / bucketCount);
    if (crVal !== null) allValues.__cr__ = crVal;
  }

  if (gclRate !== undefined) {
    allValues.__gcl_rate__ = gclRate;
    for (const sh of shards) {
      if (!perShard[sh]) perShard[sh] = { roomCount: 0, values: {} };
      perShard[sh].values.__gcl_rate__ = gclRate;
    }
  }
  if (gplRate !== undefined) {
    allValues.__gpl_rate__ = gplRate;
    for (const sh of shards) {
      if (!perShard[sh]) perShard[sh] = { roomCount: 0, values: {} };
      perShard[sh].values.__gpl_rate__ = gplRate;
    }
  }
}

export const screepsResourceTrendPlugin: ServerPluginDefinition<ScreepsResourceTrendData> = {
  manifest: {
    id: 'screeps-resource-trend',
    name: 'Screeps 资源与运营走势',
    description: '独立趋势图卡片：统计每 10 分钟保存的各 Shard 全资源数量及 CPU / Bucket / CR 历史数据，支持单选或多选叠加对比走势',
    version: '2.2.0',
    author: 'AuraDeck Official',
    category: 'game',
    icon: 'TrendingUp',
    accentColor: '#30D158',
    defaultSize: { w: 14, h: 8, minW: 6, minH: 4 },
    pollIntervalMs: SCREEPS_POLL_INTERVAL_MS,
    configSchema: [
      {
        key: 'cardTitle',
        label: '自定义卡片标题 (可选)',
        type: 'text',
        placeholder: '如 官服全资源与 CPU 走势',
        defaultValue: '',
      },
      {
        key: 'serverPresetId',
        label: 'Screeps 服务器 (优先使用全局预设)',
        type: 'screepsServer',
        defaultValue: '',
      },
      {
        key: 'serverUrl',
        label: '自定义服务器地址 (未选全局预设时生效，留空自动跟随资源卡)',
        type: 'text',
        placeholder: '留空自动关联，或填 https://screeps.com',
        defaultValue: '',
      },
      {
        key: 'player',
        label: '玩家名 (留空自动跟随所选预设或资源卡)',
        type: 'text',
        placeholder: '留空自动关联，如 E9C50',
        defaultValue: '',
      },
      {
        key: 'timeRange',
        label: '默认时间范围',
        type: 'select',
        options: [
          { label: '最近 6 小时', value: '6h' },
          { label: '最近 24 小时', value: '24h' },
          { label: '最近 7 天', value: '7d' },
          { label: '最近 30 天', value: '30d' },
        ],
        defaultValue: '24h',
      },
      {
        key: 'rollingWindow',
        label: '滚动平均平滑 (平抑短期波动，突出整体走势)',
        type: 'select',
        options: [
          { label: '关闭 (显示原始采样值)', value: '1' },
          { label: '3 点滚动平均 (轻度平滑)', value: '3' },
          { label: '6 点滚动平均 (资源约 1h / 指标约 12m)', value: '6' },
          { label: '12 点滚动平均 (资源约 2h / 指标约 24m)', value: '12' },
          { label: '24 点滚动平均 (资源约 4h / 指标约 48m)', value: '24' },
          { label: '36 点滚动平均 (资源约 6h / 指标约 72m)', value: '36' },
        ],
        defaultValue: '1',
      },
      {
        key: 'showRangeAvg',
        label: '显示当前时间范围平均值线 (在图表上叠加绘制当前筛选时间段内的均值参考线)',
        type: 'boolean',
        defaultValue: false,
      },
      {
        key: 'enableAxisBreak',
        label: '纵轴断层截断 (同轴多曲线高低落差过大时，自动压缩中间空白并标注断层)',
        type: 'boolean',
        defaultValue: true,
      },
    ],
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<Record<string, unknown>>();
    const rangeRaw = String(cfg.timeRange || '24h');
    const range: TrendRangeKey = (['6h', '24h', '7d', '30d'].includes(rangeRaw) ? rangeRaw : '24h') as TrendRangeKey;
    const selectedResources = parseSelectedResources(cfg.selectedResources);
    const resourceAxes = parseResourceAxes(cfg.resourceAxes);
    const rollingRaw = Number(cfg.rollingWindow ?? 1);
    const rollingWindow = [1, 3, 6, 12, 24, 36].includes(rollingRaw) ? rollingRaw : 1;
    const showRangeAvg = cfg.showRangeAvg === true;
    const enableAxisBreak = cfg.enableAxisBreak !== false;

    const preset = findGlobalScreepsPreset(String(cfg.serverPresetId || '').trim());
    const availableTargets = listScreepsHistoryTargets();
    const baseResCfg = getPluginConfigRecord('screeps-resources')?.config ?? {};

    const serverName = preset?.name || String(baseResCfg.serverName || '官服 MMO');
    let serverUrl = String(preset?.serverUrl || cfg.serverUrl || baseResCfg.serverUrl || 'https://screeps.com')
      .trim()
      .replace(/\/+$/, '');
    let player = String(cfg.player || preset?.defaultPlayer || baseResCfg.resourcePlayer || '').trim();

    if (
      (!player ||
        !availableTargets.some((t) => t.serverUrl === serverUrl && t.player.toLowerCase() === player.toLowerCase())) &&
      availableTargets.length > 0 &&
      !cfg.player &&
      !preset
    ) {
      serverUrl = availableTargets[0].serverUrl;
      player = availableTargets[0].player;
    }

    const sinceTs = Date.now() - RANGE_MS[range];
    const rows = player ? queryScreepsResourceHistory(serverUrl, player, sinceTs) : [];
    // Fetch 30 extra minutes of telemetry baseline so rate slopes are ready right at the start of the range
    const telRows = player ? queryScreepsTelemetryHistory(serverUrl, player, sinceTs - 30 * 60_000) : [];

    const shardSet = new Set<string>();
    const resourceKeySet = new Set<string>([...TELEMETRY_KEYS, ...AGGREGATE_DEFS.map((a) => a.key), ...CORE_KEYS]);

    const resByTs = new Map<number, Record<string, ShardResourcesBucket>>();
    for (const r of rows) {
      shardSet.add(r.shard);
      let bucket = resByTs.get(r.ts);
      if (!bucket) {
        bucket = {};
        resByTs.set(r.ts, bucket);
      }
      const values = enrichValues(r.storageUsed, r.totalResources, r.totals);
      for (const k of Object.keys(values)) resourceKeySet.add(k);
      bucket[r.shard] = { roomCount: r.roomCount, values };
    }

    const telByTs = new Map<number, Record<string, ScreepsTelemetryRow>>();
    for (const t of telRows) {
      shardSet.add(t.shard);
      let bucket = telByTs.get(t.ts);
      if (!bucket) {
        bucket = {};
        telByTs.set(t.ts, bucket);
      }
      bucket[t.shard] = t;
    }

    const shards = Array.from(shardSet).sort();
    const resTimestamps = Array.from(resByTs.keys()).sort((a, b) => a - b);
    const allTelTimestamps = Array.from(telByTs.keys()).sort((a, b) => a - b);

    // Extract cumulative GCL / GPL series across all fetched telemetry points and derive pts/h rates
    const gclCumPoints: Array<{ ts: number; val: number }> = [];
    const gplCumPoints: Array<{ ts: number; val: number }> = [];
    for (const ts of allTelTimestamps) {
      const bucket = telByTs.get(ts)!;
      let gclVal: number | null = null;
      let gplVal: number | null = null;
      for (const row of Object.values(bucket)) {
        if (gclVal === null && row.gclPoints !== null && Number.isFinite(row.gclPoints)) gclVal = row.gclPoints;
        if (gplVal === null && row.gplPoints !== null && Number.isFinite(row.gplPoints)) gplVal = row.gplPoints;
      }
      if (gclVal !== null) gclCumPoints.push({ ts, val: gclVal });
      if (gplVal !== null) gplCumPoints.push({ ts, val: gplVal });
    }
    const gclRateByTs = computeHourlyRateSeries(gclCumPoints);
    const gplRateByTs = computeHourlyRateSeries(gplCumPoints);

    const telTimestamps = allTelTimestamps.filter((ts) => ts >= sinceTs);
    const rateTimestamps = Array.from(new Set([...gclRateByTs.keys(), ...gplRateByTs.keys()])).sort((a, b) => a - b);
    const findNearestRate = (rateMap: Map<number, number>, targetTs: number, maxDiffMs: number): number | undefined => {
      if (rateMap.size === 0) return undefined;
      let bestTs: number | null = null;
      let bestDiff = Infinity;
      for (const t of rateTimestamps) {
        if (!rateMap.has(t)) continue;
        const diff = Math.abs(t - targetTs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestTs = t;
        }
      }
      if (bestTs !== null && bestDiff <= maxDiffMs) return rateMap.get(bestTs);
      return undefined;
    };

    const latestResTs = resTimestamps[resTimestamps.length - 1] ?? null;
    const latestResRoomCountByShard: Record<string, number> = {};
    if (latestResTs !== null) {
      const b = resByTs.get(latestResTs)!;
      for (const sh of shards) latestResRoomCountByShard[sh] = b[sh]?.roomCount ?? 0;
    }

    const telemetryOnly = isTelemetryOnlySelection(selectedResources) && telTimestamps.length > 0;
    let rawPoints: ResourceTrendPoint[];

    if (telemetryOnly) {
      // High-resolution timeline directly from telemetry history (every 2-min / 10-min CPU, Bucket, CR, GCL/GPL rate)
      // Omit timestamps that carry none of the selected telemetry keys (e.g. older rows before GCL/GPL tracking began)
      rawPoints = [];
      for (const ts of telTimestamps) {
        const perShard: Record<string, ShardResourcesBucket> = {};
        const allValues: Record<string, number> = {};
        let allRooms = 0;
        for (const sh of shards) {
          const rc = latestResRoomCountByShard[sh] ?? 0;
          perShard[sh] = { roomCount: rc, values: {} };
          allRooms += rc;
        }
        attachTelemetryToBucket(
          shards,
          perShard,
          allValues,
          telByTs.get(ts) ?? null,
          gclRateByTs.get(ts),
          gplRateByTs.get(ts)
        );
        const hasAnySelected = selectedResources.some((k) => allValues[k] !== undefined);
        if (!hasAnySelected) continue;
        rawPoints.push({
          ts,
          label: formatTsLabel(ts, range),
          all: { roomCount: allRooms, values: allValues },
          perShard,
        });
      }
    } else {
      // Resource timeline (10-min snapshots) enriched with nearest telemetry & GCL/GPL rate snapshot
      rawPoints = resTimestamps.map((ts) => {
        const perShardRaw = resByTs.get(ts)!;
        const perShard: Record<string, ShardResourcesBucket> = {};
        const allValues: Record<string, number> = {};
        let allRooms = 0;

        for (const sh of shards) {
          const b = perShardRaw[sh] ?? { roomCount: 0, values: {} };
          perShard[sh] = { roomCount: b.roomCount, values: { ...b.values } };
          allRooms += b.roomCount;
          for (const [k, v] of Object.entries(b.values)) {
            allValues[k] = (allValues[k] ?? 0) + v;
          }
        }

        const nearTel = findNearestTelemetryBucket(telTimestamps, telByTs, ts, 12 * 60_000);
        const nearGclRate = findNearestRate(gclRateByTs, ts, 12 * 60_000);
        const nearGplRate = findNearestRate(gplRateByTs, ts, 12 * 60_000);
        attachTelemetryToBucket(shards, perShard, allValues, nearTel, nearGclRate, nearGplRate);

        return {
          ts,
          label: formatTsLabel(ts, range),
          all: { roomCount: allRooms, values: allValues },
          perShard,
        };
      });
    }

    const sampleCount = rawPoints.length;
    const points = downsamplePoints(rawPoints, 120);

    const firstPt = rawPoints[0] ?? null;
    const latestPt = rawPoints[rawPoints.length - 1] ?? null;

    // Also compute latest & first telemetry values independently so the picker always shows fresh CPU/Bucket/CR/GCL·GPL rates
    const latestTelBucket = telTimestamps.length > 0 ? telByTs.get(telTimestamps[telTimestamps.length - 1]) ?? null : null;
    const firstTelBucket = telTimestamps.length > 0 ? telByTs.get(telTimestamps[0]) ?? null : null;
    const gclRateInRange = telTimestamps.map((t) => gclRateByTs.get(t)).filter((v): v is number => v !== undefined);
    const gplRateInRange = telTimestamps.map((t) => gplRateByTs.get(t)).filter((v): v is number => v !== undefined);
    const latestTelAll: Record<string, number> = {};
    const firstTelAll: Record<string, number> = {};
    attachTelemetryToBucket(
      shards,
      {},
      latestTelAll,
      latestTelBucket,
      gclRateInRange[gclRateInRange.length - 1],
      gplRateInRange[gplRateInRange.length - 1]
    );
    attachTelemetryToBucket(
      shards,
      {},
      firstTelAll,
      firstTelBucket,
      gclRateInRange[0],
      gplRateInRange[0]
    );

    const summaryAll: ShardTrendSummary | null =
      latestPt && firstPt
        ? {
            shard: 'all',
            roomCount: latestPt.all.roomCount,
            latest: { ...latestTelAll, ...latestPt.all.values },
            first: { ...firstTelAll, ...firstPt.all.values },
          }
        : null;

    const summaryPerShard: ShardTrendSummary[] =
      latestPt && firstPt
        ? shards.map((sh) => ({
            shard: sh,
            roomCount: latestPt.perShard[sh]?.roomCount ?? 0,
            latest: latestPt.perShard[sh]?.values ?? {},
            first: firstPt.perShard[sh]?.values ?? {},
          }))
        : [];

    const latestResAll = latestResTs !== null ? (() => {
      const b = resByTs.get(latestResTs)!;
      const sum: Record<string, number> = {};
      for (const sh of shards) {
        for (const [k, v] of Object.entries(b[sh]?.values ?? {})) sum[k] = (sum[k] ?? 0) + v;
      }
      return sum;
    })() : {};
    const firstResTs = resTimestamps[0] ?? null;
    const firstResAll = firstResTs !== null ? (() => {
      const b = resByTs.get(firstResTs)!;
      const sum: Record<string, number> = {};
      for (const sh of shards) {
        for (const [k, v] of Object.entries(b[sh]?.values ?? {})) sum[k] = (sum[k] ?? 0) + v;
      }
      return sum;
    })() : {};

    const resourceCatalog: ResourceCatalogEntry[] = Array.from(resourceKeySet)
      .map((key) => {
        const cls = classifyResource(key);
        const isTel = cls.group === 'telemetry';
        const latestTotal = isTel ? latestTelAll[key] ?? 0 : latestResAll[key] ?? 0;
        const firstTotal = isTel ? firstTelAll[key] ?? 0 : firstResAll[key] ?? 0;
        return {
          key,
          label: FRIENDLY_LABELS[key] ?? key,
          group: cls.group,
          order: cls.order,
          latestTotal,
          deltaTotal: latestTotal - firstTotal,
        };
      })
      .filter(
        (entry) =>
          entry.group === 'telemetry' ||
          entry.group === 'aggregate' ||
          entry.group === 'core' ||
          entry.latestTotal > 0 ||
          entry.deltaTotal !== 0
      )
      .sort((a, b) => a.order - b.order || b.latestTotal - a.latestTotal || a.key.localeCompare(b.key))
      .map(({ order: _order, ...rest }) => rest);

    const hasLiveHistory = sampleCount > 0;

    return {
      mode: hasLiveHistory ? 'live' : 'demo',
      statusText: hasLiveHistory
        ? `${serverName} · ${player} · ${shards.length} Shards · ${sampleCount} 点`
        : `${serverName} · ${player || '待关联'} · 等待采样…`,
      data: {
        serverName,
        serverUrl,
        player: player || 'E9C50',
        range,
        selectedResources,
        resourceAxes,
        rollingWindow,
        showRangeAvg,
        enableAxisBreak,
        intervalMinutes: telemetryOnly ? 2 : 10,
        sampleCount,
        oldestTs: firstPt?.ts ?? null,
        latestTs: latestPt?.ts ?? null,
        shards,
        resourceCatalog,
        points,
        summaryAll,
        summaryPerShard,
        availableTargets: availableTargets.map((t) => ({
          serverUrl: t.serverUrl,
          player: t.player,
          pointCount: t.pointCount,
        })),
      },
    };
  },

  async handleAction(action, payload, ctx) {
    if (action === 'setRange' && typeof payload.range === 'string' && ['6h', '24h', '7d', '30d'].includes(payload.range)) {
      ctx.setConfig({ timeRange: payload.range });
      return { ok: true, refresh: true };
    }
    if (action === 'setSelectedResources' && Array.isArray(payload.resources)) {
      const cleaned = payload.resources.map((x) => String(x).trim()).filter(Boolean).slice(0, 10);
      ctx.setConfig({ selectedResources: cleaned });
      return { ok: true, refresh: true };
    }
    if (action === 'setResourceAxes' && payload.axes && typeof payload.axes === 'object') {
      const cleaned = parseResourceAxes(payload.axes);
      ctx.setConfig({ resourceAxes: cleaned });
      return { ok: true, refresh: true };
    }
    if (action === 'syncNow') {
      await Promise.allSettled([
        pluginEngine.refreshPluginInstances('screeps-resources'),
        pluginEngine.refreshPluginInstances('screeps-progress'),
      ]);
      return { ok: true, message: '已立即同步各 Shard 资源与 CPU/Bucket/CR 快照', refresh: true };
    }
    return { ok: false, message: '未知操作' };
  },
};
