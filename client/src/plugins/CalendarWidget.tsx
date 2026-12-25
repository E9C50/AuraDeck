import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Plus } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { ActionButton, WidgetShell } from '../sdk/ui';

interface TodoItem {
  id: string;
  title: string;
  date: string;
  time: string;
  tag: string;
  status: 'todo' | 'doing' | 'done';
  done: boolean;
}

interface CalendarData {
  todayIso: string;
  year: number;
  month: number;
  day: number;
  weekday: string;
  weekOfYear: number;
  eventDates: Record<string, number>;
  todos: TodoItem[];
}

export const CalendarWidget: PluginWidgetComponent<CalendarData> = ({
  manifest,
  config,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const data = envelope?.data;
  const now = new Date();
  const defaultToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const [viewYear, setViewYear] = useState(data?.year ?? now.getFullYear());
  const [viewMonth, setViewMonth] = useState(data?.month ?? now.getMonth() + 1);
  const [selectedIso, setSelectedIso] = useState<string>(data?.todayIso ?? defaultToday);
  const [collapsed, setCollapsed] = useState<boolean | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'day'>('all');
  const [quickTitle, setQuickTitle] = useState('');

  const mondayFirst = config.weekStartsOnMonday !== false;
  const weekLabels = mondayFirst ? ['一', '二', '三', '四', '五', '六', '日'] : ['日', '一', '二', '三', '四', '五', '六'];
  const todayIso = data?.todayIso ?? defaultToday;

  const { fullWeeks, selectedWeekRow } = useMemo(() => {
    const first = new Date(viewYear, viewMonth - 1, 1);
    const totalDays = new Date(viewYear, viewMonth, 0).getDate();
    let startOffset = first.getDay();
    if (mondayFirst) startOffset = (startOffset + 6) % 7;

    const cells: Array<{ day: number | null; iso?: string }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ day: null });
    for (let d = 1; d <= totalDays; d++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, iso });
    }
    while (cells.length % 7 !== 0) cells.push({ day: null });

    const weeks: Array<Array<{ day: number | null; iso?: string }>> = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

    // Find the single week row containing selectedIso (or todayIso, or first week)
    const activeWeek =
      weeks.find((w) => w.some((c) => c.iso === selectedIso)) ??
      weeks.find((w) => w.some((c) => c.iso === todayIso)) ??
      weeks[0] ??
      [];

    return { fullWeeks: weeks, selectedWeekRow: activeWeek };
  }, [viewYear, viewMonth, mondayFirst, selectedIso, todayIso]);

  const shiftMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setViewYear(y);
    setViewMonth(m);
  };

  const todos = data?.todos ?? [];
  const displayedTodos =
    filterMode === 'day' ? todos.filter((t) => t.date === selectedIso) : todos;

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    await onAction('quickAddTodo', { title: quickTitle.trim(), date: selectedIso });
    setQuickTitle('');
  };

  const renderCalendarHeaderAndRows = (isCollapsed: boolean) => {
    const rowsToRender = isCollapsed ? [selectedWeekRow] : fullWeeks;
    return (
      <div className="shrink-0 space-y-1 pb-2" style={{ borderBottom: '1px solid var(--surface-hairline)' }}>
        {/* Ultra-compact top bar: Month | Nav | Today | Collapse to 1 Row */}
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <span className="text-xs font-semibold tabular-nums">
              {viewYear}.{String(viewMonth).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const d = new Date();
                setViewYear(d.getFullYear());
                setViewMonth(d.getMonth() + 1);
                setSelectedIso(todayIso);
              }}
              className="rounded-full px-2 py-0.5 text-[10px] font-medium glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              今天
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((v) => !(v ?? isCollapsed))}
              title={isCollapsed ? '展开整月日历' : '收起为单行周历'}
              className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-medium glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              {isCollapsed ? (
                <>
                  展开 <ChevronDown className="w-2.5 h-2.5" />
                </>
              ) : (
                <>
                  收起 <ChevronUp className="w-2.5 h-2.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Tight Weekday Header */}
        <div className="grid grid-cols-7 text-center text-[9.5px] font-medium" style={{ color: 'var(--text-tertiary)' }}>
          {weekLabels.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>

        {/* Compact 1-Row or Full-Month Grid */}
        <div className="space-y-0.5">
          {rowsToRender.map((week, wIdx) => (
            <div key={wIdx} className="grid grid-cols-7 text-center">
              {week.map((c, cIdx) => {
                if (!c.day || !c.iso) return <div key={cIdx} />;
                const isToday = c.iso === todayIso;
                const isSelected = c.iso === selectedIso;
                const hasEvents = (data?.eventDates?.[c.iso] ?? 0) > 0;
                return (
                  <button
                    key={c.iso}
                    type="button"
                    onClick={() => {
                      setSelectedIso(c.iso!);
                      setFilterMode('day');
                    }}
                    className={`relative mx-auto flex h-5.5 w-5.5 items-center justify-center rounded-full text-[11px] tabular-nums transition-all cursor-pointer ${
                      isToday
                        ? 'bg-[#FF3B30] text-white font-semibold'
                        : isSelected
                          ? 'bg-[#007AFF]/20 text-[#007AFF] font-semibold'
                          : 'hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    <span>{c.day}</span>
                    {hasEvents && (
                      <span
                        className={`absolute bottom-0 h-1 w-1 rounded-full ${isToday ? 'bg-white' : 'bg-[#007AFF]'}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderTodoListArea = () => (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 pt-1.5">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
              filterMode === 'all' ? 'bg-[#007AFF] text-white' : 'glass-subtle opacity-75'
            }`}
          >
            全部待办 ({todos.filter((t) => !t.done).length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('day')}
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums cursor-pointer transition-colors ${
              filterMode === 'day' ? 'bg-[#007AFF] text-white' : 'glass-subtle opacity-75'
            }`}
          >
            {selectedIso.slice(5)}
          </button>
        </div>
      </div>

      {/* Scrollable Todo List occupying ALL remaining space */}
      <div className="flex-1 min-h-0 overflow-y-auto glass-scroll space-y-1 pr-0.5">
        {displayedTodos.length === 0 ? (
          <div className="text-[11px] py-4 text-center" style={{ color: 'var(--text-tertiary)' }}>
            {filterMode === 'day' ? `${selectedIso.slice(5)} 暂无待办` : '暂无待办事项'}
          </div>
        ) : (
          displayedTodos.map((item) => (
            <div
              key={item.id}
              onClick={() => void onAction('toggleTodo', { id: item.id })}
              className="flex items-center gap-2 rounded-xl px-2.5 py-1.5 glass-subtle hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
            >
              <span
                className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                  item.done ? 'bg-[#34C759] border-[#34C759] text-white' : 'border-[var(--text-tertiary)]'
                }`}
              >
                {item.done && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
              </span>
              <span className={`flex-1 text-[11.5px] truncate ${item.done ? 'line-through opacity-45' : ''}`}>
                {item.title}
              </span>
              <span className="text-[10px] tabular-nums shrink-0" style={{ color: 'var(--text-tertiary)' }}>
                {item.date.slice(5)}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Compact inline quick-add */}
      <form onSubmit={handleQuickAdd} className="shrink-0 flex items-center gap-1 pt-0.5">
        <input
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder="快速添加待办…"
          className="flex-1 rounded-full px-2.5 py-1 text-[11px] glass-subtle outline-none"
        />
        <ActionButton variant="primary" onClick={() => void handleQuickAdd({ preventDefault() {} } as React.FormEvent)}>
          <Plus className="w-3 h-3" />
        </ActionButton>
      </form>
    </div>
  );

  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'live'}
      statusText={data ? `${data.weekday} · 第 ${data.weekOfYear} 周` : undefined}
      isLoading={isLoading}
      isEditing={isEditing}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
    >
      {({ form, height }) => {
        // Auto-collapse calendar to a sleek single week row on compact cards (e.g. 9x6) so todos get maximum room!
        const effectiveCollapsed = collapsed !== null ? collapsed : height < 310;

        if (form === 'micro') {
          const pending = todos.filter((t) => !t.done);
          return (
            <div className="h-full flex flex-col justify-between">
              <div className="text-[11px] font-semibold text-[#FF3B30]">
                {data?.weekday ?? ''} · {data?.month ?? now.getMonth() + 1}月
              </div>
              <div className="text-4xl font-light tabular-nums leading-none">{data?.day ?? now.getDate()}</div>
              <div className="text-[10.5px] truncate" style={{ color: 'var(--text-secondary)' }}>
                {pending.length > 0 ? `${pending.length} 待办 · ${pending[0].title}` : '今日无待办'}
              </div>
            </div>
          );
        }

        if (form === 'wide') {
          return (
            <div className="h-full grid grid-cols-12 gap-3 min-h-0">
              <div className="col-span-5 flex flex-col justify-center">{renderCalendarHeaderAndRows(false)}</div>
              <div className="col-span-7 flex flex-col min-h-0">{renderTodoListArea()}</div>
            </div>
          );
        }

        return (
          <div className="h-full flex flex-col min-h-0">
            {renderCalendarHeaderAndRows(effectiveCollapsed)}
            {renderTodoListArea()}
          </div>
        );
      }}
    </WidgetShell>
  );
};
