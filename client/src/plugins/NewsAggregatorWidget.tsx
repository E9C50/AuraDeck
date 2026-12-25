import React, { useState } from 'react';
import { ArrowUpRight, Flame, MessageSquare, Send } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { ActionButton, SegmentedControl, WidgetShell } from '../sdk/ui';

type NewsCategoryKey = 'ai' | 'tech' | 'oss' | 'general';

interface NewsItem {
  id: string;
  title: string;
  source: string;
  score: number;
  comments: number;
  publishedAt: string;
  tag: string;
  url: string;
}

interface NewsAggregatorData {
  categories: Record<NewsCategoryKey, { label: string; source: 'live' | 'demo'; items: NewsItem[] }>;
}

export const NewsAggregatorWidget: PluginWidgetComponent<NewsAggregatorData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const [cat, setCat] = useState<NewsCategoryKey>('ai');
  const categories = envelope?.data?.categories;
  const active = categories?.[cat];
  const items = active?.items ?? [];

  const tabBar = (
    <SegmentedControl<NewsCategoryKey>
      value={cat}
      onChange={setCat}
      options={[
        { key: 'ai', label: 'AI 趋势', dot: categories?.ai?.source === 'live' },
        { key: 'tech', label: '科技', dot: categories?.tech?.source === 'live' },
        { key: 'oss', label: '开源', dot: categories?.oss?.source === 'live' },
        { key: 'general', label: '综合', dot: categories?.general?.source === 'live' },
      ]}
    />
  );

  const renderCard = (item: NewsItem, idx: number, dense = false) => (
    <a
      key={item.id}
      href={item.url}
      target="_blank"
      rel="noreferrer"
      className={`group block rounded-2xl glass-subtle hover:bg-[var(--surface-hover)] transition-colors no-underline ${
        dense ? 'px-2.5 py-1.5' : 'px-3 py-2'
      }`}
      style={{ color: 'var(--text-primary)' }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <span
            className="mt-0.5 text-[11px] font-bold tabular-nums shrink-0"
            style={{ color: idx < 3 ? '#30B0C7' : 'var(--text-tertiary)' }}
          >
            {String(idx + 1).padStart(2, '0')}
          </span>
          <span
            className={`text-xs font-medium leading-snug group-hover:text-[#007AFF] transition-colors ${
              dense ? 'line-clamp-1' : 'line-clamp-2'
            }`}
          >
            {item.title}
          </span>
        </div>
        {!dense && <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-30 group-hover:opacity-90 mt-0.5" />}
      </div>

      <div
        className={`flex items-center justify-between text-[10px] pl-5 ${dense ? 'mt-0.5' : 'mt-1.5'}`}
        style={{ color: 'var(--text-tertiary)' }}
      >
        <div className="flex items-center gap-1.5 truncate">
          <span className="rounded-full px-1.5 bg-[#30B0C7]/15 text-[#008299] dark:text-[#64D2FF] font-medium">
            {item.tag}
          </span>
          <span className="truncate">{item.source}</span>
          {!dense && <span>· {item.publishedAt}</span>}
        </div>
        <div className="flex items-center gap-2 tabular-nums shrink-0">
          <span className="inline-flex items-center gap-0.5">
            <Flame className="w-2.5 h-2.5 text-[#FF9500]" />
            {item.score}
          </span>
          {!dense && (
            <span className="inline-flex items-center gap-0.5">
              <MessageSquare className="w-2.5 h-2.5" />
              {item.comments}
            </span>
          )}
        </div>
      </div>
    </a>
  );

  return (
    <WidgetShell
      manifest={manifest}
      mode={active?.source ?? envelope?.mode ?? 'demo'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
      footerActions={
        <>
          <span className="text-[10.5px]" style={{ color: 'var(--text-tertiary)' }}>
            按热度实时排序
          </span>
          <ActionButton
            variant="secondary"
            onClick={() =>
              void onAction('pushAiBrief', {
                items: categories?.ai?.items ?? [],
              })
            }
          >
            <Send className="w-3 h-3" />
            推送 AI 早报
          </ActionButton>
        </>
      }
    >
      {({ form, width }) => {
        // 1. MICRO — AI Headline Digest
        if (form === 'micro') {
          const aiItems = categories?.ai?.items ?? items;
          return (
            <div className="h-full flex flex-col justify-between gap-1">
              <div className="text-[10px] font-semibold text-[#30B0C7]">今日 AI 焦点</div>
              <div className="space-y-1 flex-1 flex flex-col justify-center">
                {aiItems.slice(0, 3).map((it, idx) => (
                  <a
                    key={it.id}
                    href={it.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 text-[11px] no-underline hover:text-[#007AFF]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span className="font-bold tabular-nums text-[#30B0C7]">{idx + 1}</span>
                    <span className="truncate">{it.title}</span>
                  </a>
                ))}
              </div>
            </div>
          );
        }

        // 2. WIDE — 2-Column Editorial Bento Grid
        if (form === 'wide') {
          const colClass = width >= 760 ? 'grid-cols-3' : 'grid-cols-2';
          return (
            <div className="h-full flex flex-col gap-2">
              {tabBar}
              <div className={`flex-1 min-h-0 overflow-y-auto glass-scroll grid ${colClass} gap-2 content-start`}>
                {items.map((item, idx) => renderCard(item, idx, false))}
              </div>
            </div>
          );
        }

        // 3. COMPACT — Dense 1-line Cards
        if (form === 'compact') {
          return (
            <div className="space-y-1.5">
              {tabBar}
              <div className="space-y-1">{items.map((item, idx) => renderCard(item, idx, true))}</div>
            </div>
          );
        }

        // 4. EXPANDED — Rich 2-line Cards
        return (
          <div className="space-y-2">
            {tabBar}
            <div className="space-y-1.5">{items.map((item, idx) => renderCard(item, idx, false))}</div>
          </div>
        );
      }}
    </WidgetShell>
  );
};
