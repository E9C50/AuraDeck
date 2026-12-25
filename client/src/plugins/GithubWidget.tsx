import React, { useState } from 'react';
import { BellDot, ExternalLink, GitPullRequest, CircleDot, Send } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { ContributionHeatmap, type HeatmapDay } from '../sdk/charts';
import { ActionButton, SegmentedControl, StatusPill, WidgetShell } from '../sdk/ui';

interface GithubNotificationItem {
  id: string;
  repo: string;
  title: string;
  type: string;
  reason: string;
  updatedAt: string;
  url: string;
}

interface GithubIssueItem {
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

interface GithubActivityData {
  username: string;
  totalContributions: number;
  currentStreak: number;
  calendar: HeatmapDay[];
  notifications: GithubNotificationItem[];
  issues: GithubIssueItem[];
}

export const GithubWidget: PluginWidgetComponent<GithubActivityData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const data = envelope?.data;
  const [subTab, setSubTab] = useState<'all' | 'notifications' | 'issues'>('all');

  const notifs = data?.notifications ?? [];
  const issues = data?.issues ?? [];
  const calendar = data?.calendar ?? [];

  const renderNotificationsList = (limit = 6) =>
    notifs.length === 0 ? (
      <div className="text-[11px] py-2" style={{ color: 'var(--text-tertiary)' }}>
        当前无未读通知 ✨
      </div>
    ) : (
      <div className="space-y-1">
        {notifs.slice(0, limit).map((n) => (
          <a
            key={n.id}
            href={n.url}
            target="_blank"
            rel="noreferrer"
            className="group flex items-start gap-2 rounded-xl px-2.5 py-1.5 glass-subtle hover:bg-[var(--surface-hover)] no-underline transition-colors"
            style={{ color: 'var(--text-primary)' }}
          >
            <BellDot className="w-3.5 h-3.5 text-[#007AFF] shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-medium truncate group-hover:text-[#007AFF]">{n.title}</div>
              <div className="text-[10px] truncate" style={{ color: 'var(--text-tertiary)' }}>
                {n.repo} · {n.reason} · {n.updatedAt}
              </div>
            </div>
            <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-60 shrink-0 mt-0.5" />
          </a>
        ))}
      </div>
    );

  const renderIssuesList = (limit = 6) =>
    issues.length === 0 ? (
      <div className="text-[11px] py-2" style={{ color: 'var(--text-tertiary)' }}>
        暂无他人新提交的问题
      </div>
    ) : (
      <div className="space-y-1">
        {issues.slice(0, limit).map((it) => (
          <a
            key={it.id}
            href={it.url}
            target="_blank"
            rel="noreferrer"
            className="group flex items-start gap-2 rounded-xl px-2.5 py-1.5 glass-subtle hover:bg-[var(--surface-hover)] no-underline transition-colors"
            style={{ color: 'var(--text-primary)' }}
          >
            {it.isPr ? (
              <GitPullRequest className="w-3.5 h-3.5 text-[#AF52DE] shrink-0 mt-0.5" />
            ) : (
              <CircleDot className="w-3.5 h-3.5 text-[#34C759] shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-medium truncate group-hover:text-[#007AFF]">
                #{it.number} {it.title}
              </div>
              <div className="text-[10px] truncate" style={{ color: 'var(--text-tertiary)' }}>
                {it.repo} · @{it.author} · {it.comments} 评论 · {it.updatedAt}
              </div>
            </div>
          </a>
        ))}
      </div>
    );

  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'demo'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      alertTone={notifs.length > 0 ? 'warning' : 'none'}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
      footerActions={
        <>
          <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
            连续提交 {data?.currentStreak ?? 0} 天 · 累计 {data?.totalContributions ?? 0} 次
          </span>
          <ActionButton
            variant="secondary"
            onClick={() =>
              void onAction('pushDigest', {
                notifCount: notifs.length,
                issueCount: issues.length,
                topIssue: issues[0]?.title || notifs[0]?.title || '',
              })
            }
          >
            <Send className="w-3 h-3" />
            推送提醒
          </ActionButton>
        </>
      }
    >
      {({ form }) => {
        if (form === 'micro') {
          return (
            <div className="h-full flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-2xl font-semibold tabular-nums text-[#34C759]">
                  {data?.totalContributions ?? 0}
                </span>
                <StatusPill
                  label={notifs.length > 0 ? `${notifs.length} 未读` : '无未读'}
                  tone={notifs.length > 0 ? 'warning' : 'success'}
                />
              </div>
              <div className="text-[10.5px] space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                <div className="truncate">@{data?.username || 'GitHub'} · 连击 {data?.currentStreak ?? 0} 天</div>
                <div className="truncate">{issues.length} 个他人提出的问题</div>
              </div>
            </div>
          );
        }

        // WIDE: Contribution Heatmap Left | Notifications & Issues Right
        if (form === 'wide') {
          return (
            <div className="h-full grid grid-cols-12 gap-3 min-h-0">
              <div className="col-span-6 flex flex-col justify-between gap-2 min-h-0">
                <div className="rounded-2xl p-2.5 glass-subtle">
                  <ContributionHeatmap
                    days={calendar}
                    palette="green"
                    weeks={53}
                    title={`@${data?.username || 'GitHub'} 近一年提交日历墙`}
                    formatValue={(v) => `${v} 次提交`}
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-xl py-1.5 glass-subtle">
                    <div className="text-xs font-semibold tabular-nums text-[#34C759]">
                      {data?.totalContributions ?? 0}
                    </div>
                    <div className="text-[9.5px]" style={{ color: 'var(--text-tertiary)' }}>
                      提交总数
                    </div>
                  </div>
                  <div className="rounded-xl py-1.5 glass-subtle">
                    <div className="text-xs font-semibold tabular-nums text-[#007AFF]">{notifs.length}</div>
                    <div className="text-[9.5px]" style={{ color: 'var(--text-tertiary)' }}>
                      未读通知
                    </div>
                  </div>
                  <div className="rounded-xl py-1.5 glass-subtle">
                    <div className="text-xs font-semibold tabular-nums text-[#FF9500]">{issues.length}</div>
                    <div className="text-[9.5px]" style={{ color: 'var(--text-tertiary)' }}>
                      待看问题
                    </div>
                  </div>
                </div>
              </div>

              <div className="col-span-6 flex flex-col gap-2 min-h-0">
                <SegmentedControl
                  value={subTab === 'all' ? 'notifications' : subTab}
                  onChange={(v) => setSubTab(v)}
                  options={[
                    { key: 'notifications', label: `通知 (${notifs.length})`, dot: notifs.length > 0 },
                    { key: 'issues', label: `他人提问 (${issues.length})`, dot: issues.length > 0 },
                  ]}
                />
                <div className="flex-1 overflow-y-auto glass-scroll">
                  {(subTab === 'issues' ? renderIssuesList(8) : renderNotificationsList(8))}
                </div>
              </div>
            </div>
          );
        }

        // COMPACT & EXPANDED (Tuned for 9x9 ~310x340px — Top 1-Year Wall + Bottom Notifications/Issues)
        return (
          <div className="space-y-2">
            <div className="rounded-2xl p-2 glass-subtle">
              <ContributionHeatmap
                days={calendar}
                palette="green"
                weeks={53}
                title={`@${data?.username || 'GitHub'} · 近1年 ${data?.totalContributions ?? 0} 次提交`}
                formatValue={(v) => `${v} 次提交`}
              />
            </div>

            <SegmentedControl
              value={subTab}
              onChange={setSubTab}
              options={[
                { key: 'all', label: '概览' },
                { key: 'notifications', label: `通知 ${notifs.length}`, dot: notifs.length > 0 },
                { key: 'issues', label: `问题 ${issues.length}`, dot: issues.length > 0 },
              ]}
            />

            {subTab === 'notifications' && renderNotificationsList(6)}
            {subTab === 'issues' && renderIssuesList(6)}
            {subTab === 'all' && (
              <div className="space-y-1.5">
                <div>
                  <div className="text-[10px] font-medium mb-1" style={{ color: 'var(--text-tertiary)' }}>
                    未读通知 ({notifs.length})
                  </div>
                  {renderNotificationsList(2)}
                </div>
                <div>
                  <div className="text-[10px] font-medium mb-1" style={{ color: 'var(--text-tertiary)' }}>
                    他人提出的问题 ({issues.length})
                  </div>
                  {renderIssuesList(2)}
                </div>
              </div>
            )}
          </div>
        );
      }}
    </WidgetShell>
  );
};
