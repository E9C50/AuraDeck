import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ServerPluginDefinition } from '../core/pluginEngine.js';

export interface QuotaWindow {
  label: string;
  remaining: number; // 0..100
  total: number;
  unit: string;
  nextResetAt: number;
  resetText: string;
  imminent: boolean;
}

export interface AiPlatformAccount {
  id: string;
  name: string;
  provider: 'antigravity' | 'gpt' | 'deepseek' | 'custom';
  planLabel: string;
  detectedLocally?: boolean;
  remaining: number;
  total: number;
  unit: string;
  resetCycle: 'daily' | 'weekly' | 'monthly' | 'custom';
  nextResetAt: number;
  daysToReset: number;
  hoursToReset: number;
  resetImminent: boolean;
  lowQuota: boolean;
  windows?: QuotaWindow[];
  source: 'live' | 'demo';
  statusNote?: string;
}

export interface DailyTokenPoint {
  date: string; // YYYY-MM-DD
  count: number;
  detail?: string;
}

export interface AiQuotaData {
  platforms: AiPlatformAccount[];
  detectedLocalTools: string[];
  imminentResetCount: number;
  lowQuotaCount: number;
  avgRemainingPercent: number;
  dailyTokens: DailyTokenPoint[];
  todayTokens: number;
  weekTokens: number;
  monthTokens: number;
  yearTokens: number;
  tokenSource: 'live' | 'demo';
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatResetCountdown(targetMs?: number): string {
  if (!targetMs || !Number.isFinite(targetMs) || targetMs <= 0) return '满额未计时';
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) return '即将刷新';
  const totalMin = Math.ceil(diffMs / 60_000);
  if (totalMin < 60) return `${totalMin}分后重置`;
  const totalH = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalH < 24) return `${totalH}h${remMin > 0 ? `${remMin}m` : ''} 后重置`;
  const days = Math.floor(totalH / 24);
  const remH = totalH % 24;
  return `${days}天${remH > 0 ? `${remH}h` : ''} 后重置`;
}

function formatTokenShort(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function resolveBinary(candidates: string[]): string | null {
  for (const c of candidates) {
    if (c.includes('/')) {
      if (fs.existsSync(c)) return c;
    } else {
      return c;
    }
  }
  return null;
}

interface OfficialAgyQuota {
  ok: boolean;
  windows: QuotaWindow[];
  weeklyRemaining: number;
  weeklyResetAt: number;
  note: string;
}

/**
 * Queries official Antigravity CLI (`agy usage --json`) for exact live remaining quotas & reset timestamps.
 */
async function fetchOfficialAntigravityQuota(): Promise<OfficialAgyQuota> {
  const agyBin = resolveBinary([
    path.join(os.homedir(), '.local', 'bin', 'agy'),
    '/usr/local/bin/agy',
    'agy',
  ]);
  if (!agyBin) {
    return { ok: false, windows: [], weeklyRemaining: 0, weeklyResetAt: 0, note: '未找到 agy CLI' };
  }

  return new Promise((resolve) => {
    execFile(agyBin, ['usage', '--json'], { timeout: 14_000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout) {
        resolve({
          ok: false,
          windows: [],
          weeklyRemaining: 0,
          weeklyResetAt: 0,
          note: `agy usage 调用失败: ${err?.message || '无输出'}`,
        });
        return;
      }

      try {
        // Strip any spinner text before JSON payload
        const jsonStart = stdout.indexOf('{');
        const parsed = JSON.parse(jsonStart >= 0 ? stdout.slice(jsonStart) : stdout) as {
          command?: {
            data?: {
              groups?: Array<{
                name?: string;
                buckets?: Array<{
                  id?: string;
                  name?: string;
                  window?: string;
                  remaining_fraction?: number;
                  reset_time?: string;
                }>;
              }>;
            };
          };
        };

        const groups = parsed.command?.data?.groups ?? [];
        const geminiGroup =
          groups.find((g) => (g.name || '').toLowerCase().includes('gemini')) ?? groups[0];
        const thirdPartyGroup = groups.find(
          (g) => g !== geminiGroup && (g.name || '').toLowerCase().includes('claude')
        );

        const windows: QuotaWindow[] = [];
        let weeklyRemaining = 100;
        let weeklyResetAt = 0;

        const pushGroupWindows = (
          group: { name?: string; buckets?: Array<{ id?: string; window?: string; remaining_fraction?: number; reset_time?: string }> } | undefined,
          prefix: string,
          isPrimary: boolean
        ) => {
          const buckets = group?.buckets ?? [];
          const b5h = buckets.find((b) => b.window === '5h' || (b.id || '').includes('5h'));
          const bWk = buckets.find((b) => b.window === 'weekly' || (b.id || '').includes('weekly'));

          if (b5h && typeof b5h.remaining_fraction === 'number') {
            const pct = Math.max(0, Math.min(100, Math.round(b5h.remaining_fraction * 100)));
            const resetMs = b5h.reset_time ? new Date(b5h.reset_time).getTime() : 0;
            windows.push({
              label: `${prefix} 5小时`,
              remaining: pct,
              total: 100,
              unit: '%',
              nextResetAt: resetMs,
              resetText: formatResetCountdown(resetMs),
              imminent: resetMs > 0 && resetMs - Date.now() <= 3600_000,
            });
          }

          if (bWk && typeof bWk.remaining_fraction === 'number') {
            const pct = Math.max(0, Math.min(100, Math.round(bWk.remaining_fraction * 100)));
            const resetMs = bWk.reset_time ? new Date(bWk.reset_time).getTime() : 0;
            if (isPrimary) {
              weeklyRemaining = pct;
              weeklyResetAt = resetMs;
            }
            windows.push({
              label: `${prefix} 周额度`,
              remaining: pct,
              total: 100,
              unit: '%',
              nextResetAt: resetMs,
              resetText: formatResetCountdown(resetMs),
              imminent: resetMs > 0 && resetMs - Date.now() <= 24 * 3600_000,
            });
          }
        };

        pushGroupWindows(geminiGroup, 'Gemini', true);
        if (thirdPartyGroup) {
          pushGroupWindows(thirdPartyGroup, 'Claude/GPT', false);
        }

        resolve({
          ok: windows.length > 0,
          windows,
          weeklyRemaining,
          weeklyResetAt,
          note: '官方 agy usage 实时同步',
        });
      } catch (parseErr) {
        resolve({
          ok: false,
          windows: [],
          weeklyRemaining: 0,
          weeklyResetAt: 0,
          note: `agy JSON 解析失败: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`,
        });
      }
    });
  });
}

interface OfficialCodexQuota {
  ok: boolean;
  planType: string;
  windows: QuotaWindow[];
  primaryRemaining: number;
  primaryResetAt: number;
  note: string;
}

function windowDurationLabel(mins?: number): string {
  if (!mins || mins <= 0) return '周期额度';
  if (mins >= 9000) return '周额度';
  if (mins >= 1300) return `${Math.round(mins / 1440)}天额度`;
  if (mins >= 60) return `${Math.round(mins / 60)}小时额度`;
  return `${mins}分额度`;
}

/**
 * Queries official Codex CLI (`codex app-server --stdio` -> `account/rateLimits/read`)
 * for exact live ChatGPT/Codex plan rate limits & reset timestamps without reading auth.json!
 */
async function fetchOfficialChatGptQuota(): Promise<OfficialCodexQuota> {
  const codexBin = resolveBinary([
    '/usr/lib/chatgpt/resources/codex',
    path.join(os.homedir(), '.local', 'bin', 'codex'),
    '/usr/local/bin/codex',
    'codex',
  ]);
  if (!codexBin) {
    return {
      ok: false,
      planType: '',
      windows: [],
      primaryRemaining: 0,
      primaryResetAt: 0,
      note: '未找到本机 Codex / ChatGPT 客户端',
    };
  }

  return new Promise((resolve) => {
    let settled = false;
    const child = spawn(codexBin, ['app-server', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });

    const done = (res: OfficialCodexQuota) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // ignore
      }
      resolve(res);
    };

    const timer = setTimeout(() => {
      done({
        ok: false,
        planType: '',
        windows: [],
        primaryRemaining: 0,
        primaryResetAt: 0,
        note: 'codex app-server 读取超时',
      });
    }, 10_000);

    let buf = '';
    child.stdout.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line) as {
            id?: number;
            error?: { message?: string };
            result?: {
              rateLimits?: {
                planType?: string;
                primary?: { usedPercent?: number; windowDurationMins?: number; resetsAt?: number } | null;
                secondary?: { usedPercent?: number; windowDurationMins?: number; resetsAt?: number } | null;
                credits?: { hasCredits?: boolean; unlimited?: boolean; balance?: string } | null;
              };
            };
          };

          if (msg.id === 1) {
            child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized', params: {} }) + '\n');
            child.stdin.write(
              JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read', params: {} }) + '\n'
            );
          } else if (msg.id === 2) {
            if (msg.error) {
              done({
                ok: false,
                planType: '',
                windows: [],
                primaryRemaining: 0,
                primaryResetAt: 0,
                note: msg.error.message || 'ChatGPT 未登录',
              });
              return;
            }
            const rl = msg.result?.rateLimits;
            const planType = rl?.planType || 'chatgpt';
            const rawBuckets = [rl?.primary, rl?.secondary].filter(
              (b): b is { usedPercent?: number; windowDurationMins?: number; resetsAt?: number } =>
                Boolean(b && typeof b.usedPercent === 'number')
            );

            // Sort shorter window (e.g. 5h) before longer window (weekly)
            rawBuckets.sort((a, b) => (a.windowDurationMins ?? 99999) - (b.windowDurationMins ?? 99999));

            const windows: QuotaWindow[] = rawBuckets.map((b) => {
              const rem = Math.max(0, Math.min(100, Math.round(100 - (b.usedPercent ?? 0))));
              const resetMs = b.resetsAt ? b.resetsAt * 1000 : 0;
              const isShort = (b.windowDurationMins ?? 10080) <= 600;
              return {
                label: windowDurationLabel(b.windowDurationMins),
                remaining: rem,
                total: 100,
                unit: '%',
                nextResetAt: resetMs,
                resetText: formatResetCountdown(resetMs),
                imminent: resetMs > 0 && resetMs - Date.now() <= (isShort ? 3600_000 : 24 * 3600_000),
              };
            });

            const weeklyOrFirst = windows[windows.length - 1] ?? windows[0];
            const creditsNote =
              rl?.credits?.hasCredits && rl.credits.balance && rl.credits.balance !== '0'
                ? ` · 附加余额 ${rl.credits.balance}`
                : '';

            done({
              ok: windows.length > 0,
              planType,
              windows,
              primaryRemaining: weeklyOrFirst?.remaining ?? 0,
              primaryResetAt: weeklyOrFirst?.nextResetAt ?? 0,
              note: `官方 ChatGPT (${planType}) 实时同步${creditsNote}`,
            });
          }
        } catch {
          // ignore non-JSON lines
        }
      }
    });

    child.on('error', (err) => {
      done({
        ok: false,
        planType: '',
        windows: [],
        primaryRemaining: 0,
        primaryResetAt: 0,
        note: `codex 启动失败: ${err.message}`,
      });
    });

    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'auradeck', version: '1.0.0' } },
      }) + '\n'
    );
  });
}

/**
 * Scans local Antigravity & Codex logs strictly for the 1-year Daily Token Calendar Wall.
 */
function scanLocalDailyTokens(): {
  dailyMap: Map<string, { total: number; byPlatform: Record<string, number> }>;
  foundRealTokens: boolean;
} {
  const home = os.homedir();
  const dailyMap = new Map<string, { total: number; byPlatform: Record<string, number> }>();
  let foundRealTokens = false;
  const yearCutoff = Date.now() - 366 * 86400_000;

  const addTokens = (dateStr: string, eventTs: number, platform: string, count: number) => {
    if (!dateStr || count <= 0 || !Number.isFinite(count) || eventTs < yearCutoff) return;
    foundRealTokens = true;
    const rounded = Math.round(count);
    const entry = dailyMap.get(dateStr) ?? { total: 0, byPlatform: {} };
    entry.total += rounded;
    entry.byPlatform[platform] = (entry.byPlatform[platform] ?? 0) + rounded;
    dailyMap.set(dateStr, entry);
  };

  const walkRecentFiles = (rootDir: string, matcher: (name: string) => boolean, limit = 240): string[] => {
    const found: Array<{ file: string; mtime: number }> = [];
    if (!fs.existsSync(rootDir)) return [];
    const stack = [rootDir];
    while (stack.length > 0 && found.length < limit * 2) {
      const cur = stack.pop()!;
      try {
        for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
          const full = path.join(cur, e.name);
          if (e.isDirectory()) {
            if (!e.name.startsWith('node_modules') && !e.name.startsWith('.git')) stack.push(full);
          } else if (e.isFile() && matcher(e.name)) {
            try {
              const st = fs.statSync(full);
              if (st.mtimeMs >= yearCutoff) found.push({ file: full, mtime: st.mtimeMs });
            } catch {
              // ignore
            }
          }
        }
      } catch {
        // ignore
      }
    }
    found.sort((a, b) => b.mtime - a.mtime);
    return found.slice(0, limit).map((x) => x.file);
  };

  // 1. Antigravity transcripts
  const agyBrain = path.join(home, '.gemini', 'antigravity', 'brain');
  for (const f of walkRecentFiles(agyBrain, (n) => n === 'transcript.jsonl', 240)) {
    try {
      const stat = fs.statSync(f);
      addTokens(isoDate(stat.mtime), stat.mtimeMs, 'Antigravity', Math.max(800, Math.round(stat.size / 3.5)));
    } catch {
      // ignore
    }
  }

  // 2. Codex sessions & state_5.sqlite threads
  const codexDir = path.join(home, '.codex');
  let parsedCodexJsonl = false;
  for (const f of walkRecentFiles(path.join(codexDir, 'sessions'), (n) => n.endsWith('.jsonl'), 180)) {
    try {
      const stat = fs.statSync(f);
      if (stat.size > 15 * 1024 * 1024) continue;
      for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
        if (!line.includes('total_tokens') && !line.includes('input_tokens')) continue;
        try {
          const obj = JSON.parse(line);
          const info = obj?.payload?.info?.last_token_usage ?? obj?.payload?.info?.total_token_usage ?? obj?.usage;
          if (!info) continue;
          const total = Number(info.total_tokens) || (Number(info.input_tokens) || 0) + (Number(info.output_tokens) || 0);
          if (total > 0) {
            parsedCodexJsonl = true;
            const ts = obj.timestamp ? new Date(obj.timestamp).getTime() : stat.mtimeMs;
            addTokens(obj.timestamp ? String(obj.timestamp).slice(0, 10) : isoDate(stat.mtime), ts, 'ChatGPT', total);
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

  const stateDbPath = path.join(codexDir, 'state_5.sqlite');
  if (!parsedCodexJsonl && fs.existsSync(stateDbPath)) {
    try {
      const sdb = new DatabaseSync(stateDbPath, { readOnly: true });
      const rows = sdb
        .prepare('SELECT tokens_used, updated_at_ms, created_at_ms FROM threads ORDER BY updated_at_ms DESC LIMIT 300')
        .all() as Array<{ tokens_used?: number; updated_at_ms?: number; created_at_ms?: number }>;
      for (const row of rows) {
        const tok = Number(row.tokens_used) || 0;
        const ts = Number(row.updated_at_ms || row.created_at_ms) || Date.now();
        if (tok > 0) addTokens(isoDate(new Date(ts)), ts, 'ChatGPT', tok);
      }
      sdb.close();
    } catch {
      // ignore
    }
  }

  return { dailyMap, foundRealTokens };
}

function buildOneYearTokenCalendar(
  realDailyMap: Map<string, { total: number; byPlatform: Record<string, number> }>,
  manualDaily: Record<string, number>,
  useDemoFill: boolean
): DailyTokenPoint[] {
  const days: DailyTokenPoint[] = [];
  const now = new Date();
  for (let i = 365 - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400_000);
    const key = isoDate(d);
    const realEntry = realDailyMap.get(key);
    const manual = manualDaily[key] ?? 0;
    let count = (realEntry?.total ?? 0) + manual;
    let detail: string | undefined;

    if (realEntry && Object.keys(realEntry.byPlatform).length > 0) {
      detail = Object.entries(realEntry.byPlatform)
        .map(([k, v]) => `${k} ${formatTokenShort(v)}`)
        .join(', ');
    } else if (useDemoFill && count === 0) {
      const seed = (d.getDate() * 31 + d.getMonth() * 17 + i * 7) % 100;
      if (seed > 28) {
        count = Math.round((seed - 24) * 4800 + (i % 6 === 0 ? 160_000 : 10_000));
        detail = '演示估算';
      }
    }
    days.push({ date: key, count, detail });
  }
  return days;
}

function buildInitialAccounts(): AiPlatformAccount[] {
  return [
    {
      id: 'acc-antigravity',
      name: 'Antigravity',
      provider: 'antigravity',
      planLabel: '官方实时额度',
      remaining: 100,
      total: 100,
      unit: '%',
      resetCycle: 'weekly',
      nextResetAt: Date.now() + 7 * 86400_000,
      daysToReset: 7,
      hoursToReset: 168,
      resetImminent: false,
      lowQuota: false,
      source: 'live',
      statusNote: '官方 agy usage',
    },
    {
      id: 'acc-gpt',
      name: 'ChatGPT (本机)',
      provider: 'gpt',
      planLabel: '官方实时额度',
      remaining: 100,
      total: 100,
      unit: '%',
      resetCycle: 'weekly',
      nextResetAt: Date.now() + 7 * 86400_000,
      daysToReset: 7,
      hoursToReset: 168,
      resetImminent: false,
      lowQuota: false,
      source: 'live',
      statusNote: '官方 codex app-server',
    },
    {
      id: 'acc-deepseek',
      name: 'DeepSeek',
      provider: 'deepseek',
      planLabel: '官方 API 余额',
      remaining: 0,
      total: 50,
      unit: '¥',
      resetCycle: 'monthly',
      nextResetAt: Date.now() + 14 * 86400_000,
      daysToReset: 14,
      hoursToReset: 336,
      resetImminent: false,
      lowQuota: false,
      source: 'demo',
      statusNote: '点击右上角齿轮填入 DeepSeek API Key',
    },
  ];
}

function recomputeTimings(acc: AiPlatformAccount): AiPlatformAccount {
  const diffMs = Math.max(0, (acc.nextResetAt || Date.now()) - Date.now());
  const hoursToReset = Math.ceil(diffMs / 3600_000);
  const daysToReset = Math.floor(hoursToReset / 24);
  const pct = acc.total > 0 ? (acc.remaining / acc.total) * 100 : 0;

  return {
    ...acc,
    hoursToReset,
    daysToReset,
    resetImminent: acc.nextResetAt > 0 && hoursToReset <= 24,
    lowQuota: acc.source === 'live' && pct <= 20,
  };
}

export const aiQuotaPlugin: ServerPluginDefinition<AiQuotaData> = {
  manifest: {
    id: 'ai-quota',
    name: 'AI 额度与 Token 墙',
    description: '通过官方 agy usage 与 codex app-server 实时读取 Antigravity & ChatGPT 真实剩余额度与重置时间，支持 DeepSeek API Key 余额与 1 年 Token 日历墙',
    version: '3.0.0',
    author: 'AuraDeck Official',
    category: 'monitor',
    icon: 'Sparkles',
    accentColor: '#AF52DE',
    defaultSize: { w: 12, h: 11, minW: 5, minH: 4 },
    pollIntervalMs: 3 * 60_000,
    configSchema: [
      {
        key: 'cardTitle',
        label: '自定义卡片标题 (可选)',
        type: 'text',
        placeholder: '留空使用默认名称',
        defaultValue: '',
      },
      {
        key: 'deepseekKey',
        label: 'DeepSeek API Key (填入后实时读取官方余额)',
        type: 'password',
        placeholder: 'sk-...',
        defaultValue: '',
      },
    ],
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<{ deepseekKey?: string }>();

    let accounts = ctx.storage.get<AiPlatformAccount[]>('accounts');
    const initialized = ctx.storage.get<boolean>('initialized_v22');
    if (!initialized || !accounts) {
      accounts = buildInitialAccounts();
      ctx.storage.set('initialized_v22', true);
      ctx.storage.set('accounts', accounts);
    }

    const needAgy = accounts.some((a) => a.provider === 'antigravity');
    const needGpt = accounts.some((a) => a.provider === 'gpt');

    // Run official CLI collectors in parallel!
    const [agyOfficial, gptOfficial] = await Promise.all([
      needAgy ? fetchOfficialAntigravityQuota() : Promise.resolve(null),
      needGpt ? fetchOfficialChatGptQuota() : Promise.resolve(null),
    ]);

    const detectedLocalTools: string[] = [];
    if (agyOfficial?.ok) detectedLocalTools.push('Antigravity');
    if (gptOfficial?.ok) detectedLocalTools.push('ChatGPT');

    let liveCount = 0;
    const updated: AiPlatformAccount[] = [];

    for (const rawAcc of accounts) {
      let acc = { ...rawAcc };

      // 1. Antigravity — Official `agy usage --json`
      if (acc.provider === 'antigravity' && agyOfficial) {
        acc.name = 'Antigravity';
        acc.unit = '%';
        acc.total = 100;
        if (agyOfficial.ok) {
          acc.detectedLocally = true;
          acc.remaining = agyOfficial.weeklyRemaining;
          acc.nextResetAt = agyOfficial.weeklyResetAt;
          acc.windows = agyOfficial.windows;
          acc.source = 'live';
          acc.statusNote = agyOfficial.note;
        } else {
          acc.source = 'demo';
          acc.statusNote = agyOfficial.note;
        }
      }

      // 2. ChatGPT / Codex — Official `codex app-server --stdio` -> `account/rateLimits/read`
      if (acc.provider === 'gpt' && gptOfficial) {
        acc.name = gptOfficial.planType ? `ChatGPT (${gptOfficial.planType})` : 'ChatGPT (本机)';
        acc.unit = '%';
        acc.total = 100;
        if (gptOfficial.ok) {
          acc.detectedLocally = true;
          acc.remaining = gptOfficial.primaryRemaining;
          acc.nextResetAt = gptOfficial.primaryResetAt;
          acc.windows = gptOfficial.windows;
          acc.source = 'live';
          acc.statusNote = gptOfficial.note;
        } else {
          acc.source = 'demo';
          acc.statusNote = gptOfficial.note;
        }
      }

      // 3. DeepSeek — Official `/user/balance` API
      if (acc.provider === 'deepseek') {
        const dsKey = (cfg.deepseekKey || process.env.DEEPSEEK_API_KEY || '').trim();
        if (dsKey) {
          try {
            const res = await ctx.fetchJson<{
              balance_infos?: Array<{
                currency?: string;
                total_balance?: string;
                granted_balance?: string;
                topped_up_balance?: string;
              }>;
            }>('https://api.deepseek.com/user/balance', {
              headers: { Authorization: `Bearer ${dsKey}` },
              timeoutMs: 6000,
            });
            const b = res.balance_infos?.[0];
            if (b) {
              const bal = Number(b.total_balance ?? 0);
              acc.remaining = Number(bal.toFixed(2));
              acc.total = Number(Math.max(bal, 50).toFixed(2));
              acc.unit = b.currency === 'USD' ? '$' : '¥';
              acc.source = 'live';
              acc.statusNote = `充值 ${b.topped_up_balance ?? '0'} · 赠金 ${b.granted_balance ?? '0'}`;
            }
          } catch (err) {
            acc.source = 'demo';
            acc.statusNote = `读取失败: ${err instanceof Error ? err.message : '网络错误'}`;
          }
        } else {
          acc.source = 'demo';
          acc.statusNote = '点击右上角齿轮填入 DeepSeek API Key';
        }
      }

      if (acc.source === 'live') liveCount++;
      acc = recomputeTimings(acc);
      updated.push(acc);
    }

    ctx.storage.set('accounts', updated);

    const tokenScan = scanLocalDailyTokens();
    const manualDaily = ctx.storage.get<Record<string, number>>('manualDailyTokens') ?? {};
    const dailyTokens = buildOneYearTokenCalendar(tokenScan.dailyMap, manualDaily, !tokenScan.foundRealTokens);
    const todayTokens = dailyTokens[dailyTokens.length - 1]?.count ?? 0;
    const weekTokens = dailyTokens.slice(-7).reduce((s, d) => s + d.count, 0);
    const monthTokens = dailyTokens.slice(-30).reduce((s, d) => s + d.count, 0);
    const yearTokens = dailyTokens.reduce((s, d) => s + d.count, 0);

    const imminentResetCount = updated.filter((a) => a.resetImminent).length;
    const lowQuotaCount = updated.filter((a) => a.lowQuota).length;
    const avgRemainingPercent = updated.length
      ? Math.round(
          updated.reduce((sum, a) => sum + (a.total > 0 ? (a.remaining / a.total) * 100 : 0), 0) /
            updated.length
        )
      : 0;

    return {
      mode: liveCount === updated.length && updated.length > 0 ? 'live' : liveCount > 0 ? 'hybrid' : 'demo',
      statusText: `官方实时 · 今日 ${formatTokenShort(todayTokens)} tok`,
      data: {
        platforms: updated,
        detectedLocalTools,
        imminentResetCount,
        lowQuotaCount,
        avgRemainingPercent,
        dailyTokens,
        todayTokens,
        weekTokens,
        monthTokens,
        yearTokens,
        tokenSource: tokenScan.foundRealTokens ? 'live' : 'demo',
      },
    };
  },

  async handleAction(action, payload, ctx) {
    const accounts = ctx.storage.get<AiPlatformAccount[]>('accounts') ?? buildInitialAccounts();

    if (action === 'syncLocal') {
      const defaults = buildInitialAccounts();
      let added = 0;
      if (!accounts.some((a) => a.provider === 'antigravity')) {
        accounts.unshift(defaults.find((d) => d.provider === 'antigravity')!);
        added++;
      }
      if (!accounts.some((a) => a.provider === 'gpt')) {
        accounts.splice(Math.min(1, accounts.length), 0, defaults.find((d) => d.provider === 'gpt')!);
        added++;
      }
      ctx.storage.set('accounts', accounts);
      ctx.storage.set('initialized_v22', true);
      return {
        ok: true,
        message: added > 0 ? `已同步并加入 ${added} 个本机平台` : '已调用官方 CLI 刷新最新额度',
        refresh: true,
      };
    }

    if (action === 'addPlatform') {
      const name = String(payload.name ?? '').trim();
      if (!name) return { ok: false, message: '请输入平台名称' };
      const total = Math.max(1, Number(payload.total) || 100);
      const remaining = Math.min(total, Math.max(0, Number(payload.remaining) || total));
      const daysUntilReset = Math.max(0, Number(payload.daysUntilReset) || 7);
      const item: AiPlatformAccount = recomputeTimings({
        id: `acc-${crypto.randomUUID().slice(0, 8)}`,
        name,
        provider: 'custom',
        planLabel: '自定义额度',
        remaining,
        total,
        unit: String(payload.unit || '%'),
        resetCycle: 'weekly',
        nextResetAt: Date.now() + daysUntilReset * 86400_000,
        daysToReset: daysUntilReset,
        hoursToReset: daysUntilReset * 24,
        resetImminent: daysUntilReset <= 1,
        lowQuota: remaining / total <= 0.2,
        source: 'live',
        statusNote: '手动添加',
      });
      accounts.push(item);
      ctx.storage.set('accounts', accounts);
      ctx.storage.set('initialized_v22', true);
      return { ok: true, message: `已添加 ${name}`, refresh: true };
    }

    if (action === 'deletePlatform') {
      const id = String(payload.id ?? '');
      ctx.storage.set(
        'accounts',
        accounts.filter((a) => a.id !== id)
      );
      ctx.storage.set('initialized_v22', true);
      return { ok: true, message: '已移除该平台', refresh: true };
    }

    if (action === 'notifyResetCheck') {
      const lines = accounts.map((a) => {
        if (a.windows && a.windows.length > 0) {
          return `• ${a.name}: ${a.windows.map((w) => `${w.label} 剩${w.remaining}% (${w.resetText})`).join(' | ')}`;
        }
        return `• ${a.name}: 剩余 ${a.remaining}${a.unit}/${a.total}${a.unit}`;
      });
      await ctx.notify({
        title: 'AI 平台真实额度与重置状态',
        body: lines.join('\n') || '当前未添加平台',
        level: 'info',
      });
      return { ok: true, message: '已发送真实额度提醒通知' };
    }

    return { ok: false, message: '未知操作' };
  },
};
