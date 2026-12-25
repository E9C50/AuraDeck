import type { ServerPluginDefinition } from '../core/pluginEngine.js';

export interface GithubContributionDay {
  date: string;
  count: number;
}

export interface GithubNotificationItem {
  id: string;
  repo: string;
  title: string;
  type: string;
  reason: string;
  updatedAt: string;
  url: string;
}

export interface GithubIssueItem {
  id: string;
  repo: string;
  number: number;
  title: string;
  author: string;
  comments: number;
  updatedAt: string;
  isPr: boolean;
  url: string;
}

export interface GithubActivityData {
  username: string;
  totalContributions: number;
  currentStreak: number;
  calendar: GithubContributionDay[];
  notifications: GithubNotificationItem[];
  issues: GithubIssueItem[];
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatAgo(iso?: string): string {
  if (!iso) return '刚刚';
  const mins = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins}分钟前`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}小时前`;
  return `${Math.floor(h / 24)}天前`;
}

function calcStreak(days: GithubContributionDay[]): number {
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].count > 0) streak++;
    else if (i < days.length - 1) break;
  }
  return streak;
}

function buildDemoGithub(username: string): GithubActivityData {
  const now = new Date();
  const calendar: GithubContributionDay[] = [];
  let total = 0;
  for (let i = 365 - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400_000);
    const seed = (d.getDate() * 19 + d.getMonth() * 13 + i * 5) % 14;
    const count = seed > 4 ? seed - 4 : 0;
    total += count;
    calendar.push({ date: isoDate(d), count });
  }

  return {
    username: username || '未配置 GitHub 账号',
    totalContributions: total,
    currentStreak: calcStreak(calendar),
    calendar,
    notifications: [
      {
        id: 'demo-n1',
        repo: 'auradeck/panel',
        title: 'feat: add GitHub contribution wall & Screeps multi-server support',
        type: 'PullRequest',
        reason: 'review_requested',
        updatedAt: '18分钟前',
        url: 'https://github.com/notifications',
      },
      {
        id: 'demo-n2',
        repo: 'auradeck/plugins',
        title: 'Question: NapCat OneBot v11 webhook secret verification',
        type: 'Issue',
        reason: 'mention',
        updatedAt: '2小时前',
        url: 'https://github.com/notifications',
      },
    ],
    issues: [
      {
        id: 'demo-i1',
        repo: 'auradeck/panel',
        number: 42,
        title: '支持自定义 Screeps 私服端口与 GCL 升级时间估算',
        author: 'contributor-dev',
        comments: 4,
        updatedAt: '1小时前',
        isPr: false,
        url: 'https://github.com/issues',
      },
      {
        id: 'demo-i2',
        repo: 'auradeck/panel',
        number: 39,
        title: 'Kanban 待办看板支持跨列拖拽与键盘快捷键',
        author: 'ui-lover',
        comments: 2,
        updatedAt: '5小时前',
        isPr: false,
        url: 'https://github.com/issues',
      },
    ],
  };
}

export const githubActivityPlugin: ServerPluginDefinition<GithubActivityData> = {
  manifest: {
    id: 'github-activity',
    name: 'GitHub 动态与提交墙',
    description: '接入 GitHub 展示代码提交贡献日历墙、未读通知及他人提交的 Issues / PR 问题',
    version: '1.0.0',
    author: 'AuraDeck Official',
    category: 'info',
    icon: 'GitBranch',
    accentColor: '#34C759',
    defaultSize: { w: 12, h: 10, minW: 5, minH: 4 },
    pollIntervalMs: 5 * 60_000,
    configSchema: [
      {
        key: 'username',
        label: 'GitHub 用户名',
        type: 'text',
        placeholder: '例如 octocat（填 Token 时可留空自动识别）',
        defaultValue: '',
      },
      {
        key: 'token',
        label: 'GitHub Personal Access Token (建议勾选 repo, notifications, read:user)',
        type: 'password',
        placeholder: 'ghp_... 或 github_pat_...',
        defaultValue: '',
      },
      {
        key: 'notifyUnread',
        label: '检测到新未读通知时推送系统/QQ提醒',
        type: 'boolean',
        defaultValue: true,
      },
    ],
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<{ username: string; token: string; notifyUnread: boolean }>();
    const token = (cfg.token || process.env.GITHUB_TOKEN || '').trim();
    let username = (cfg.username || '').trim();

    if (!token && !username) {
      return {
        mode: 'demo',
        statusText: '填入 Token 或用户名启用实时同步',
        data: buildDemoGithub(''),
      };
    }

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    try {
      let calendar: GithubContributionDay[] = [];
      let totalContributions = 0;
      const notifications: GithubNotificationItem[] = [];
      const issues: GithubIssueItem[] = [];

      if (token) {
        // 1. Official GitHub GraphQL Contribution Calendar + login
        const gqlRes = await ctx.fetchJson<{
          data?: {
            viewer?: {
              login: string;
              contributionsCollection?: {
                contributionCalendar?: {
                  totalContributions: number;
                  weeks: Array<{
                    contributionDays: Array<{ date: string; contributionCount: number }>;
                  }>;
                };
              };
            };
          };
        }>('https://api.github.com/graphql', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: `query {
              viewer {
                login
                contributionsCollection {
                  contributionCalendar {
                    totalContributions
                    weeks {
                      contributionDays {
                        date
                        contributionCount
                      }
                    }
                  }
                }
              }
            }`,
          }),
          timeoutMs: 8000,
        });

        const viewer = gqlRes.data?.viewer;
        if (viewer?.login) username = viewer.login;
        const cal = viewer?.contributionsCollection?.contributionCalendar;
        if (cal) {
          totalContributions = cal.totalContributions;
          for (const w of cal.weeks) {
            for (const d of w.contributionDays) {
              calendar.push({ date: d.date, count: d.contributionCount });
            }
          }
          // Full 1-year contribution calendar (~52-53 weeks)
          calendar = calendar.slice(-371);
        }

        // 2. Real Unread Notifications
        try {
          const notifRes = await ctx.fetchJson<
            Array<{
              id: string;
              reason: string;
              updated_at: string;
              repository?: { full_name: string };
              subject?: { title: string; type: string; url?: string };
            }>
          >('https://api.github.com/notifications?per_page=15', { headers, timeoutMs: 7000 });

          for (const n of notifRes) {
            const repo = n.repository?.full_name ?? 'github';
            notifications.push({
              id: n.id,
              repo,
              title: n.subject?.title ?? 'Notification',
              type: n.subject?.type ?? 'Issue',
              reason: n.reason,
              updatedAt: formatAgo(n.updated_at),
              url: `https://github.com/${repo}`,
            });
          }
        } catch {
          // Token may not have notifications scope
        }
      } else if (username) {
        // Public events fallback when only username is provided
        const events = await ctx.fetchJson<
          Array<{ type: string; created_at: string; payload?: { commits?: unknown[] } }>
        >(`https://api.github.com/users/${encodeURIComponent(username)}/events/public?per_page=100`, {
          headers,
          timeoutMs: 7000,
        });

        const map = new Map<string, number>();
        for (const ev of events) {
          const dStr = ev.created_at.slice(0, 10);
          const weight = ev.type === 'PushEvent' ? Math.max(1, ev.payload?.commits?.length ?? 1) : 1;
          map.set(dStr, (map.get(dStr) ?? 0) + weight);
        }
        const now = new Date();
        for (let i = 365 - 1; i >= 0; i--) {
          const dStr = isoDate(new Date(now.getTime() - i * 86400_000));
          const c = map.get(dStr) ?? 0;
          totalContributions += c;
          calendar.push({ date: dStr, count: c });
        }
      }

      // 3. Open Issues raised by others on user's repos or involving user
      if (username) {
        try {
          const q = encodeURIComponent(`is:open involves:${username} -author:${username}`);
          const searchRes = await ctx.fetchJson<{
            items?: Array<{
              id: number;
              number: number;
              title: string;
              comments: number;
              updated_at: string;
              html_url: string;
              repository_url: string;
              pull_request?: unknown;
              user?: { login: string };
            }>;
          }>(`https://api.github.com/search/issues?q=${q}&sort=updated&per_page=10`, {
            headers,
            timeoutMs: 7000,
          });

          for (const it of searchRes.items ?? []) {
            const repo = it.repository_url.split('/repos/')[1] ?? 'repo';
            issues.push({
              id: String(it.id),
              repo,
              number: it.number,
              title: it.title,
              author: it.user?.login ?? 'user',
              comments: it.comments,
              updatedAt: formatAgo(it.updated_at),
              isPr: Boolean(it.pull_request),
              url: it.html_url,
            });
          }
        } catch {
          // ignore search rate limit
        }
      }

      if (cfg.notifyUnread && notifications.length > 0) {
        await ctx.notify({
          title: `GitHub 有 ${notifications.length} 条未读通知`,
          body: notifications
            .slice(0, 3)
            .map((n) => `• [${n.repo}] ${n.title}`)
            .join('\n'),
          level: 'info',
          dedupeKey: `gh-notif-${notifications[0].id}`,
          cooldownMs: 30 * 60_000,
        });
      }

      return {
        mode: 'live',
        statusText: `@${username} · ${notifications.length} 通知 · ${issues.length} 问题`,
        data: {
          username,
          totalContributions,
          currentStreak: calcStreak(calendar),
          calendar,
          notifications,
          issues,
        },
      };
    } catch {
      return {
        mode: 'demo',
        statusText: `${username || 'GitHub'} (离线演示)`,
        data: buildDemoGithub(username),
      };
    }
  },

  async handleAction(action, payload, ctx) {
    if (action === 'pushDigest') {
      const notifCount = Number(payload.notifCount) || 0;
      const issueCount = Number(payload.issueCount) || 0;
      const topIssue = String(payload.topIssue || '暂无待处理问题');
      await ctx.notify({
        title: `GitHub 速报：${notifCount} 条未读通知 · ${issueCount} 个待处理问题`,
        body: `最新关注：${topIssue}`,
        level: notifCount > 0 ? 'warning' : 'info',
      });
      return { ok: true, message: '已推送 GitHub 动态提醒' };
    }
    return { ok: false, message: '未知操作' };
  },
};
