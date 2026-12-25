import type { ServerPluginDefinition, ServerPluginContext } from '../core/pluginEngine.js';

export type NewsCategoryKey = 'ai' | 'tech' | 'oss' | 'general';

export interface NewsItem {
  id: string;
  title: string;
  source: string;
  score: number;
  comments: number;
  publishedAt: string;
  tag: string;
  url: string;
  summary?: string;
}

export interface NewsAggregatorData {
  categories: Record<NewsCategoryKey, { label: string; source: 'live' | 'demo'; items: NewsItem[] }>;
}

const DEMO_NEWS: Record<NewsCategoryKey, NewsItem[]> = {
  ai: [
    {
      id: 'ai-1',
      title: 'Reasoning & Tool-Use Agents: 2026 Multi-Step Planning Benchmarks Surge',
      source: 'HuggingFace Daily',
      score: 642,
      comments: 184,
      publishedAt: '2小时前',
      tag: 'AI Agent',
      url: 'https://huggingface.co/papers',
    },
    {
      id: 'ai-2',
      title: 'Lightweight Local Models Achieve Near-Frontier Coding Accuracy on Consumer GPUs',
      source: 'Hacker News AI',
      score: 518,
      comments: 210,
      publishedAt: '3小时前',
      tag: 'Local LLM',
      url: 'https://news.ycombinator.com/',
    },
    {
      id: 'ai-3',
      title: 'Real-Time Multimodal Audio & Vision APIs Lower Latency Below 250ms',
      source: 'AI Digest',
      score: 412,
      comments: 95,
      publishedAt: '5小时前',
      tag: 'Multimodal',
      url: 'https://news.ycombinator.com/',
    },
    {
      id: 'ai-4',
      title: 'MCP (Model Context Protocol) Ecosystem Expands Across Desktop Dashboards',
      source: 'Dev Weekly',
      score: 365,
      comments: 87,
      publishedAt: '6小时前',
      tag: 'MCP',
      url: 'https://news.ycombinator.com/',
    },
    {
      id: 'ai-5',
      title: 'Long-Context Memory Compression Cuts Inference Cost by 60%',
      source: 'arXiv cs.AI',
      score: 290,
      comments: 54,
      publishedAt: '8小时前',
      tag: 'Paper',
      url: 'https://arxiv.org/list/cs.AI/recent',
    },
  ],
  tech: [
    {
      id: 'tech-1',
      title: 'Node.js Native SQLite Reaches Production Stability for Local-First Apps',
      source: 'Hacker News',
      score: 488,
      comments: 162,
      publishedAt: '2小时前',
      tag: 'Runtime',
      url: 'https://nodejs.org/',
    },
    {
      id: 'tech-2',
      title: 'WebGPU & CSS Backdrop Filters Unlock Desktop-Class Visuals on Mobile',
      source: 'Web.dev',
      score: 320,
      comments: 74,
      publishedAt: '4小时前',
      tag: 'Frontend',
      url: 'https://web.dev/',
    },
    {
      id: 'tech-3',
      title: 'Zero-Downtime Edge Deployments with Lightweight Container Runtimes',
      source: 'Cloud Native',
      score: 244,
      comments: 41,
      publishedAt: '7小时前',
      tag: 'Infra',
      url: 'https://news.ycombinator.com/',
    },
  ],
  oss: [
    {
      id: 'oss-1',
      title: 'Open-Source Personal Telemetry & Plugin Dashboard Templates',
      source: 'GitHub Trending',
      score: 510,
      comments: 63,
      publishedAt: '1小时前',
      tag: 'Open Source',
      url: 'https://github.com/trending',
    },
    {
      id: 'oss-2',
      title: 'Next-Gen Rust & TypeScript Build Toolchains Benchmark Roundup',
      source: 'GitHub Trending',
      score: 392,
      comments: 118,
      publishedAt: '5小时前',
      tag: 'Tooling',
      url: 'https://github.com/trending',
    },
  ],
  general: [
    {
      id: 'gen-1',
      title: 'Global Developer Survey Highlights Shift Toward Autonomous Workflows',
      source: 'Tech Brief',
      score: 356,
      comments: 132,
      publishedAt: '3小时前',
      tag: 'Industry',
      url: 'https://news.ycombinator.com/',
    },
    {
      id: 'gen-2',
      title: 'Hardware Spotlight: Ultra-Efficient ARM Mini-Servers for Home Labs',
      source: 'Hardware Daily',
      score: 289,
      comments: 94,
      publishedAt: '6小时前',
      tag: 'Homelab',
      url: 'https://news.ycombinator.com/',
    },
  ],
};

function formatAgo(iso?: string): string {
  if (!iso) return '刚刚';
  const diffMin = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}小时前`;
  return `${Math.floor(diffH / 24)}天前`;
}

async function fetchHnCategory(
  ctx: ServerPluginContext,
  query: string,
  tagLabel: string,
  fallback: NewsItem[]
): Promise<{ source: 'live' | 'demo'; items: NewsItem[] }> {
  try {
    const since = Math.floor((Date.now() - 7 * 86400_000) / 1000);
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&numericFilters=created_at_i>${since}&hitsPerPage=8`;
    const res = await ctx.fetchJson<{
      hits?: Array<{
        objectID: string;
        title?: string;
        url?: string;
        points?: number;
        num_comments?: number;
        created_at?: string;
      }>;
    }>(url, { timeoutMs: 6000 });

    if (res.hits && res.hits.length > 0) {
      const sorted = [...res.hits]
        .filter((h) => h.title)
        .sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
      return {
        source: 'live',
        items: sorted.slice(0, 8).map((h) => ({
          id: h.objectID,
          title: h.title!,
          source: 'Hacker News',
          score: h.points ?? 0,
          comments: h.num_comments ?? 0,
          publishedAt: formatAgo(h.created_at),
          tag: tagLabel,
          url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        })),
      };
    }
  } catch {
    // fallback
  }
  return { source: 'demo', items: fallback };
}

async function fetchAiTrends(ctx: ServerPluginContext, customKeywords: string): Promise<{ source: 'live' | 'demo'; items: NewsItem[] }> {
  const combined: NewsItem[] = [];
  let gotLive = false;

  // 1. Fetch Hacker News top AI stories (ranked by heat)
  try {
    const since = Math.floor((Date.now() - 3 * 86400_000) / 1000);
    const q = customKeywords.trim() || 'AI LLM Claude Gemini OpenAI DeepSeek Agent';
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q.split(/[,，\s]+/)[0] || 'AI')}&tags=story&numericFilters=created_at_i>${since}&hitsPerPage=8`;
    const hn = await ctx.fetchJson<{
      hits?: Array<{
        objectID: string;
        title?: string;
        url?: string;
        points?: number;
        num_comments?: number;
        created_at?: string;
      }>;
    }>(url, { timeoutMs: 5500 });

    if (hn.hits && hn.hits.length > 0) {
      gotLive = true;
      for (const h of hn.hits) {
        if (!h.title) continue;
        combined.push({
          id: `hn-${h.objectID}`,
          title: h.title,
          source: 'HN AI 热度榜',
          score: h.points ?? 0,
          comments: h.num_comments ?? 0,
          publishedAt: formatAgo(h.created_at),
          tag: 'AI 热门',
          url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        });
      }
    }
  } catch {
    // continue
  }

  // 2. Fetch HuggingFace Daily Papers for frontier AI research
  try {
    const hf = await ctx.fetchJson<
      Array<{
        paper?: { id?: string; title?: string; upvotes?: number };
        publishedAt?: string;
      }>
    >('https://huggingface.co/api/daily_papers?limit=5', { timeoutMs: 5500 });
    if (Array.isArray(hf) && hf.length > 0) {
      gotLive = true;
      for (const p of hf.slice(0, 4)) {
        if (!p.paper?.title) continue;
        combined.push({
          id: `hf-${p.paper.id}`,
          title: p.paper.title,
          source: 'HuggingFace Papers',
          score: (p.paper.upvotes ?? 10) * 5,
          comments: p.paper.upvotes ?? 0,
          publishedAt: formatAgo(p.publishedAt),
          tag: '前沿论文',
          url: `https://huggingface.co/papers/${p.paper.id}`,
        });
      }
    }
  } catch {
    // continue
  }

  if (gotLive && combined.length > 0) {
    combined.sort((a, b) => b.score - a.score);
    return { source: 'live', items: combined.slice(0, 10) };
  }

  return { source: 'demo', items: DEMO_NEWS.ai };
}

export const newsAggregatorPlugin: ServerPluginDefinition<NewsAggregatorData> = {
  manifest: {
    id: 'news-aggregator',
    name: '分类新闻与 AI 趋势',
    description: '按分类聚合每日 AI 前沿趋势榜单、科技开发与开源热点，支持自定义关键词与一键推送 AI 早报',
    version: '1.0.0',
    author: 'AuraDeck Official',
    category: 'info',
    icon: 'Newspaper',
    accentColor: '#30B0C7',
    defaultSize: { w: 4, h: 6, minW: 4, minH: 5 },
    pollIntervalMs: 15 * 60_000,
    configSchema: [
      {
        key: 'aiKeywords',
        label: 'AI 焦点关键词',
        type: 'text',
        placeholder: 'AI, LLM, Agent, Gemini, Claude',
        defaultValue: 'AI, LLM, Agent',
      },
    ],
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<{ aiKeywords?: string }>();
    const [ai, tech, oss, general] = await Promise.all([
      fetchAiTrends(ctx, cfg.aiKeywords || 'AI'),
      fetchHnCategory(ctx, 'TypeScript Rust React Web', '科技', DEMO_NEWS.tech),
      fetchHnCategory(ctx, 'open source GitHub release', '开源', DEMO_NEWS.oss),
      fetchHnCategory(ctx, 'Show HN', '综合', DEMO_NEWS.general),
    ]);

    const categories: NewsAggregatorData['categories'] = {
      ai: { label: 'AI 前沿榜', ...ai },
      tech: { label: '科技开发', ...tech },
      oss: { label: '开源热点', ...oss },
      general: { label: '综合资讯', ...general },
    };

    const liveCats = Object.values(categories).filter((c) => c.source === 'live').length;

    return {
      mode: liveCats === 4 ? 'live' : liveCats > 0 ? 'hybrid' : 'demo',
      statusText: `今日 AI 话题 ${ai.items.length} 条`,
      data: { categories },
    };
  },

  async handleAction(action, payload, ctx) {
    if (action === 'pushAiBrief') {
      const items = (payload.items as NewsItem[] | undefined) ?? DEMO_NEWS.ai;
      const lines = items
        .slice(0, 5)
        .map((it, i) => `${i + 1}. ${it.title} [${it.source} · 热度 ${it.score}]`)
        .join('\n');
      await ctx.notify({
        title: '今日 AI 热门趋势速递',
        body: lines,
        level: 'info',
      });
      return { ok: true, message: '已推送 AI 热门趋势早报' };
    }
    return { ok: false, message: '未知操作' };
  },
};
