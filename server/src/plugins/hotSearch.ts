import type { ServerPluginDefinition, ServerPluginContext } from '../core/pluginEngine.js';

export type HotPlatformKey = 'weibo' | 'zhihu' | 'bilibili' | 'x';

export interface HotItem {
  rank: number;
  title: string;
  hotValue: string;
  tag?: string;
  url: string;
}

export interface HotPlatformFeed {
  key: HotPlatformKey;
  label: string;
  source: 'live' | 'demo';
  items: HotItem[];
}

export interface HotSearchData {
  platforms: Record<HotPlatformKey, HotPlatformFeed>;
}

const DEMO_FEEDS: Record<HotPlatformKey, HotItem[]> = {
  weibo: [
    { rank: 1, title: '多模态 AI Agent 桌面工作台趋势升温', hotValue: '184.2万', tag: '热', url: 'https://s.weibo.com/weibo?q=AI+Agent' },
    { rank: 2, title: '苹果液态玻璃设计语言引发交互讨论', hotValue: '132.6万', tag: '新', url: 'https://s.weibo.com/weibo?q=Apple+Design' },
    { rank: 3, title: '国产开源推理模型刷新编程基准榜单', hotValue: '98.4万', tag: '爆', url: 'https://s.weibo.com/weibo?q=开源大模型' },
    { rank: 4, title: '跨平台 Web 打包原生移动端方案对比', hotValue: '76.1万', url: 'https://s.weibo.com/weibo?q=Capacitor' },
    { rank: 5, title: '个人私有化自动化面板搭建指南', hotValue: '63.9万', url: 'https://s.weibo.com/weibo?q=仪表盘' },
    { rank: 6, title: '年末开发者效率工具年度盘点', hotValue: '51.2万', url: 'https://s.weibo.com/weibo?q=效率工具' },
  ],
  zhihu: [
    { rank: 1, title: '2026 年独立开发者如何用插件化架构打造个人效率中枢？', hotValue: '612万热度', tag: '热议', url: 'https://www.zhihu.com/hot' },
    { rank: 2, title: '如何评价新一代本地优先 + 云端协同的 AI 工作流？', hotValue: '489万热度', url: 'https://www.zhihu.com/hot' },
    { rank: 3, title: 'Screeps 为什么被称为程序员最硬核的 RTS 编程游戏？', hotValue: '342万热度', tag: '精选', url: 'https://www.zhihu.com/hot' },
    { rank: 4, title: 'OneBot v11 协议下 NapCat 机器人稳定部署有哪些避坑经验？', hotValue: '275万热度', url: 'https://www.zhihu.com/hot' },
    { rank: 5, title: '毛玻璃 UI 在深浅色主题切换时如何保持文字可读性？', hotValue: '198万热度', url: 'https://www.zhihu.com/hot' },
    { rank: 6, title: 'SQLite 在个人控制台场景下能否完全替代 PostgreSQL？', hotValue: '164万热度', url: 'https://www.zhihu.com/hot' },
  ],
  bilibili: [
    { rank: 1, title: '手搓苹果风毛玻璃全能工作面板，支持拖拽和插件扩展！', hotValue: '142.5万播放', tag: '必看', url: 'https://www.bilibili.com/v/popular/all' },
    { rank: 2, title: '【硬核评测】主流 AI 编程助手与 API 中转额度实测对比', hotValue: '96.8万播放', tag: '热', url: 'https://www.bilibili.com/v/popular/all' },
    { rank: 3, title: '当我在 Screeps 里写了一套自动拦截核弹的防御算法', hotValue: '74.3万播放', url: 'https://www.bilibili.com/v/popular/all' },
    { rank: 4, title: '十分钟教你用 NapCat 搭建多渠道监控告警机器人', hotValue: '61.0万播放', url: 'https://www.bilibili.com/v/popular/all' },
    { rank: 5, title: 'Web 项目一键 Capacitor 打包手机 App 全流程实战', hotValue: '49.2万播放', url: 'https://www.bilibili.com/v/popular/all' },
    { rank: 6, title: '极简桌面美学：2026 程序员桌搭与副屏信息面板分享', hotValue: '41.7万播放', url: 'https://www.bilibili.com/v/popular/all' },
  ],
  x: [
    { rank: 1, title: '#AIagents · Autonomous coding & multi-agent workflows trending', hotValue: '248K posts', tag: 'Trending', url: 'https://x.com/search?q=%23AIagents' },
    { rank: 2, title: 'Open-weights reasoning models hit new latency milestone', hotValue: '186K posts', tag: 'Tech', url: 'https://x.com/search?q=reasoning+models' },
    { rank: 3, title: 'Liquid Glass UI & spatial dashboard design patterns', hotValue: '112K posts', url: 'https://x.com/search?q=Liquid+Glass+UI' },
    { rank: 4, title: 'Local-first personal command centers & self-hosted hubs', hotValue: '84.5K posts', url: 'https://x.com/search?q=self-hosted+dashboard' },
    { rank: 5, title: '#Screeps · Massive shard2 alliance war & nuke launches', hotValue: '39.2K posts', tag: 'Gaming', url: 'https://x.com/search?q=%23Screeps' },
    { rank: 6, title: 'TypeScript + Vite + Capacitor cross-platform stack', hotValue: '31.4K posts', url: 'https://x.com/search?q=Capacitor' },
  ],
};

async function fetchBilibili(ctx: ServerPluginContext): Promise<HotPlatformFeed> {
  try {
    const res = await ctx.fetchJson<{
      code?: number;
      data?: { trending?: { list?: Array<{ show_name?: string; keyword?: string; icon?: string; heat_score?: number }> } };
    }>('https://api.bilibili.com/x/web-interface/wbi/search/square?limit=12', {
      headers: { Referer: 'https://www.bilibili.com/' },
      timeoutMs: 5500,
    });
    const list = res.data?.trending?.list;
    if (list && list.length > 0) {
      return {
        key: 'bilibili',
        label: 'B站',
        source: 'live',
        items: list.slice(0, 10).map((item, idx) => ({
          rank: idx + 1,
          title: item.show_name || item.keyword || '热门',
          hotValue: item.heat_score ? `${(item.heat_score / 10000).toFixed(1)}万` : `Top ${idx + 1}`,
          tag: idx < 3 ? '热' : undefined,
          url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(item.keyword || item.show_name || '')}`,
        })),
      };
    }
  } catch {
    // fallback below
  }
  return { key: 'bilibili', label: 'B站', source: 'demo', items: DEMO_FEEDS.bilibili };
}

async function fetchWeibo(ctx: ServerPluginContext): Promise<HotPlatformFeed> {
  try {
    const res = await ctx.fetchJson<{
      data?: {
        realtime?: Array<{
          word?: string;
          note?: string;
          num?: number;
          label_name?: string;
        }>;
      };
    }>('https://weibo.com/ajax/side/hotSearch', {
      headers: {
        Referer: 'https://weibo.com/',
        Accept: 'application/json, text/plain, */*',
      },
      timeoutMs: 5500,
    });
    const list = res.data?.realtime?.filter((r) => r.word && r.num);
    if (list && list.length > 0) {
      return {
        key: 'weibo',
        label: '微博',
        source: 'live',
        items: list.slice(0, 10).map((item, idx) => ({
          rank: idx + 1,
          title: item.note || item.word || '',
          hotValue: item.num ? `${(item.num / 10000).toFixed(1)}万` : '',
          tag: item.label_name || undefined,
          url: `https://s.weibo.com/weibo?q=${encodeURIComponent(item.word || '')}`,
        })),
      };
    }
  } catch {
    // fallback below
  }
  return { key: 'weibo', label: '微博', source: 'demo', items: DEMO_FEEDS.weibo };
}

async function fetchZhihu(ctx: ServerPluginContext): Promise<HotPlatformFeed> {
  try {
    const res = await ctx.fetchJson<{
      data?: Array<{
        target?: { title?: string; id?: number };
        detail_text?: string;
      }>;
    }>('https://www.zhihu.com/api/v3/feed/topstory/hot-lists/total?limit=12', {
      headers: { Referer: 'https://www.zhihu.com/hot' },
      timeoutMs: 5500,
    });
    const list = res.data;
    if (list && list.length > 0) {
      return {
        key: 'zhihu',
        label: '知乎',
        source: 'live',
        items: list.slice(0, 10).map((item, idx) => ({
          rank: idx + 1,
          title: item.target?.title || '知乎热榜',
          hotValue: item.detail_text || `Top ${idx + 1}`,
          tag: idx === 0 ? '热议' : undefined,
          url: item.target?.id ? `https://www.zhihu.com/question/${item.target.id}` : 'https://www.zhihu.com/hot',
        })),
      };
    }
  } catch {
    // fallback below
  }
  return { key: 'zhihu', label: '知乎', source: 'demo', items: DEMO_FEEDS.zhihu };
}

async function fetchXTrends(ctx: ServerPluginContext, customUrl?: string): Promise<HotPlatformFeed> {
  if (customUrl && customUrl.trim()) {
    try {
      const json = await ctx.fetchJson<Array<{ title?: string; name?: string; volume?: string; url?: string }>>(
        customUrl.trim(),
        { timeoutMs: 6000 }
      );
      if (Array.isArray(json) && json.length > 0) {
        return {
          key: 'x',
          label: 'X / 海外',
          source: 'live',
          items: json.slice(0, 10).map((it, idx) => ({
            rank: idx + 1,
            title: it.title || it.name || 'Trend',
            hotValue: it.volume || 'Trending',
            url: it.url || `https://x.com/search?q=${encodeURIComponent(it.title || it.name || '')}`,
          })),
        };
      }
    } catch {
      // fall through
    }
  }

  // Try HackerNews front-page tech/global buzz as live fallback if no X proxy configured, or cleanly show X trends
  try {
    const hn = await ctx.fetchJson<{
      hits?: Array<{ title?: string; points?: number; objectID?: string; url?: string }>;
    }>('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=8', { timeoutMs: 5000 });
    if (hn.hits && hn.hits.length > 0) {
      return {
        key: 'x',
        label: 'X / 海外',
        source: 'live',
        items: hn.hits.map((h, idx) => ({
          rank: idx + 1,
          title: h.title || 'Global Trend',
          hotValue: `${h.points ?? 100} pts`,
          tag: idx < 2 ? 'Global' : undefined,
          url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        })),
      };
    }
  } catch {
    // fallback demo
  }

  return { key: 'x', label: 'X / 海外', source: 'demo', items: DEMO_FEEDS.x };
}

export const hotSearchPlugin: ServerPluginDefinition<HotSearchData> = {
  manifest: {
    id: 'hot-search',
    name: '全网热搜榜单',
    description: '聚合微博、知乎、B站及海外 X 热门趋势榜单，支持一键将精选热榜推送至通知中心或 QQ',
    version: '1.0.0',
    author: 'AuraDeck Official',
    category: 'info',
    icon: 'Flame',
    accentColor: '#FF9500',
    defaultSize: { w: 4, h: 6, minW: 4, minH: 5 },
    pollIntervalMs: 10 * 60_000,
    configSchema: [
      {
        key: 'xTrendsEndpoint',
        label: '自定义 X / Twitter 趋势 JSON 接口 (可选)',
        type: 'text',
        placeholder: '留空将自动拉取海外公开科技趋势/演示榜单',
        defaultValue: '',
      },
    ],
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<{ xTrendsEndpoint?: string }>();
    const [weibo, zhihu, bilibili, x] = await Promise.all([
      fetchWeibo(ctx),
      fetchZhihu(ctx),
      fetchBilibili(ctx),
      fetchXTrends(ctx, cfg.xTrendsEndpoint),
    ]);

    const platforms: Record<HotPlatformKey, HotPlatformFeed> = { weibo, zhihu, bilibili, x };
    const liveCount = Object.values(platforms).filter((p) => p.source === 'live').length;

    return {
      mode: liveCount === 4 ? 'live' : liveCount > 0 ? 'hybrid' : 'demo',
      statusText: `${liveCount}/4 平台实时同步`,
      data: { platforms },
    };
  },

  async handleAction(action, payload, ctx) {
    if (action === 'pushTop5') {
      const platform = (payload.platform as HotPlatformKey) || 'weibo';
      const items = (payload.items as HotItem[] | undefined) ?? DEMO_FEEDS[platform] ?? [];
      const top5 = items.slice(0, 5).map((i) => `${i.rank}. ${i.title} (${i.hotValue})`).join('\n');
      await ctx.notify({
        title: `热搜精选 Top 5 · ${platform.toUpperCase()}`,
        body: top5,
        level: 'info',
      });
      return { ok: true, message: '已推送热搜 Top 5 到通知通道' };
    }
    return { ok: false, message: '未知操作' };
  },
};
