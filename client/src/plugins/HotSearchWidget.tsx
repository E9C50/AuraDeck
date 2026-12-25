import React, { useState } from 'react';
import { ExternalLink, Send } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { ActionButton, SegmentedControl, WidgetShell } from '../sdk/ui';

type HotPlatformKey = 'weibo' | 'zhihu' | 'bilibili' | 'x';

interface HotItem {
  rank: number;
  title: string;
  hotValue: string;
  tag?: string;
  url: string;
}

interface HotSearchData {
  platforms: Record<HotPlatformKey, { key: HotPlatformKey; label: string; source: 'live' | 'demo'; items: HotItem[] }>;
}

export const HotSearchWidget: PluginWidgetComponent<HotSearchData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const [tab, setTab] = useState<HotPlatformKey>('weibo');
  const platforms = envelope?.data?.platforms;
  const activeFeed = platforms?.[tab];
  const items = activeFeed?.items ?? [];

  const renderRow = (item: HotItem, dense = false) => {
    const topColor =
      item.rank === 1
        ? '#FF3B30'
        : item.rank === 2
          ? '#FF9500'
          : item.rank === 3
            ? '#FFCC00'
            : 'var(--text-tertiary)';

    return (
      <a
        key={`${tab}-${item.rank}`}
        href={item.url}
        target="_blank"
        rel="noreferrer"
        className={`group flex items-center gap-2 rounded-xl hover:bg-[var(--surface-hover)] transition-colors no-underline ${
          dense ? 'px-2 py-1' : 'px-2.5 py-1.5'
        }`}
        style={{ color: 'var(--text-primary)' }}
      >
        <span
          className="w-4 text-center text-[11px] font-bold tabular-nums shrink-0"
          style={{ color: topColor }}
        >
          {item.rank}
        </span>
        <span className="flex-1 text-xs leading-snug line-clamp-1 group-hover:text-[#007AFF] transition-colors">
          {item.title}
        </span>
        {!dense && item.tag && (
          <span className="rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold bg-[#FF9500]/15 text-[#C95C00] dark:text-[#FF9F0A] shrink-0">
            {item.tag}
          </span>
        )}
        <span className="text-[10px] tabular-nums shrink-0" style={{ color: 'var(--text-tertiary)' }}>
          {item.hotValue}
        </span>
        {!dense && <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-60 shrink-0 transition-opacity" />}
      </a>
    );
  };

  const tabBar = (
    <SegmentedControl<HotPlatformKey>
      value={tab}
      onChange={setTab}
      options={[
        { key: 'weibo', label: '微博', dot: platforms?.weibo?.source === 'live' },
        { key: 'zhihu', label: '知乎', dot: platforms?.zhihu?.source === 'live' },
        { key: 'bilibili', label: 'B站', dot: platforms?.bilibili?.source === 'live' },
        { key: 'x', label: 'X', dot: platforms?.x?.source === 'live' },
      ]}
    />
  );

  return (
    <WidgetShell
      manifest={manifest}
      mode={activeFeed?.source ?? envelope?.mode ?? 'demo'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
      footerActions={
        <>
          <span className="text-[10.5px]" style={{ color: 'var(--text-tertiary)' }}>
            {activeFeed?.label ?? '热搜'} · {activeFeed?.source === 'live' ? '实时' : '演示'}
          </span>
          <ActionButton
            variant="secondary"
            onClick={() =>
              void onAction('pushTop5', {
                platform: tab,
                items,
              })
            }
          >
            <Send className="w-3 h-3" />
            推送 Top 5
          </ActionButton>
        </>
      }
    >
      {({ form }) => {
        // 1. MICRO — Top 3 Headlines Glance
        if (form === 'micro') {
          return (
            <div className="h-full flex flex-col justify-between gap-1">
              <div className="text-[10px] font-semibold text-[#FF9500]">
                {activeFeed?.label ?? '热搜'} Top 3
              </div>
              <div className="space-y-1 flex-1 flex flex-col justify-center">
                {items.slice(0, 3).map((it) => (
                  <a
                    key={it.rank}
                    href={it.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 text-[11px] no-underline hover:text-[#007AFF]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span className="font-bold tabular-nums text-[#FF3B30]">{it.rank}</span>
                    <span className="truncate">{it.title}</span>
                  </a>
                ))}
              </div>
            </div>
          );
        }

        // 2. WIDE — 2-Column Ranked Board (All Top 10 at a glance)
        if (form === 'wide') {
          return (
            <div className="h-full flex flex-col gap-2">
              {tabBar}
              <div className="flex-1 min-h-0 overflow-y-auto glass-scroll grid grid-cols-2 gap-x-3 gap-y-0.5 content-start">
                {items.map((item) => renderRow(item, false))}
              </div>
            </div>
          );
        }

        // 3. COMPACT — Dense List
        if (form === 'compact') {
          return (
            <div className="space-y-1.5">
              {tabBar}
              <div className="space-y-0.5">{items.map((item) => renderRow(item, true))}</div>
            </div>
          );
        }

        // 4. EXPANDED — Rich Single-Column Ranked Feed
        return (
          <div className="space-y-2">
            {tabBar}
            <div className="space-y-0.5">{items.map((item) => renderRow(item, false))}</div>
          </div>
        );
      }}
    </WidgetShell>
  );
};
