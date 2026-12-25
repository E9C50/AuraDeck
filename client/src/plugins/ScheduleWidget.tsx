import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, BellRing, Plus, Trash2 } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { ActionButton, SegmentedControl, WidgetShell } from '../sdk/ui';

type TaskColumnStatus = 'todo' | 'doing' | 'done';

interface ScheduleItem {
  id: string;
  title: string;
  date: string;
  time: string;
  tag: '工作' | '个人' | '重要' | '会议';
  status: TaskColumnStatus;
  done: boolean;
}

interface ScheduleData {
  items: ScheduleItem[];
  counts: Record<TaskColumnStatus, number>;
}

const COLUMNS: Array<{ key: TaskColumnStatus; label: string; color: string }> = [
  { key: 'todo', label: '待办', color: '#FF9500' },
  { key: 'doing', label: '进行中', color: '#007AFF' },
  { key: 'done', label: '已完成', color: '#34C759' },
];

const TAG_COLOR: Record<string, string> = {
  工作: '#007AFF',
  个人: '#34C759',
  重要: '#FF3B30',
  会议: '#AF52DE',
};

export const ScheduleWidget: PluginWidgetComponent<ScheduleData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const data = envelope?.data;
  const items = data?.items ?? [];

  const [compactCol, setCompactCol] = useState<TaskColumnStatus>('todo');
  const [addingCol, setAddingCol] = useState<TaskColumnStatus | null>(null);
  const [title, setTitle] = useState('');
  const [tag, setTag] = useState<ScheduleItem['tag']>('工作');
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await onAction('add', { title: title.trim(), tag, status: addingCol ?? 'todo' });
    setTitle('');
    setAddingCol(null);
  };

  const stepStatus = (item: ScheduleItem, dir: -1 | 1) => {
    const order: TaskColumnStatus[] = ['todo', 'doing', 'done'];
    const idx = order.indexOf(item.status);
    const next = order[idx + dir];
    if (next) void onAction('moveStatus', { id: item.id, status: next });
  };

  const renderKanbanCard = (item: ScheduleItem) => (
    <div
      key={item.id}
      draggable
      onDragStart={() => setDraggedId(item.id)}
      onDragEnd={() => setDraggedId(null)}
      className="group rounded-xl p-2 glass-subtle hover:bg-[var(--surface-hover)] transition-all space-y-1.5 cursor-grab active:cursor-grabbing"
    >
      <div className={`text-[11.5px] font-medium leading-snug ${item.status === 'done' ? 'line-through opacity-55' : ''}`}>
        {item.title}
      </div>
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 min-w-0">
          <span
            className="rounded-full px-1.5 py-0.2 text-[9.5px] font-medium shrink-0"
            style={{
              color: TAG_COLOR[item.tag] || '#007AFF',
              background: `${TAG_COLOR[item.tag] || '#007AFF'}1A`,
            }}
          >
            {item.tag}
          </span>
          <span className="text-[9.5px] tabular-nums truncate" style={{ color: 'var(--text-tertiary)' }}>
            {item.date.slice(5)}
          </span>
        </div>

        <div className="flex items-center gap-0.5 opacity-60 group-hover:opacity-100 shrink-0">
          {item.status !== 'todo' && (
            <button
              type="button"
              title="移回上一列"
              onClick={() => stepStatus(item, -1)}
              className="p-0.5 rounded hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
            </button>
          )}
          {item.status !== 'done' && (
            <button
              type="button"
              title="推进下一列"
              onClick={() => stepStatus(item, 1)}
              className="p-0.5 rounded hover:bg-[var(--surface-hover)] cursor-pointer text-[#007AFF]"
            >
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            title="发送提醒"
            onClick={() => void onAction('remind', { id: item.id })}
            className="p-0.5 rounded hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <BellRing className="w-2.5 h-2.5" />
          </button>
          <button
            type="button"
            title="删除"
            onClick={() => void onAction('delete', { id: item.id })}
            className="p-0.5 rounded hover:text-[#FF3B30] cursor-pointer"
          >
            <Trash2 className="w-2.5 h-2.5" />
          </button>
        </div>
      </div>
    </div>
  );

  const addForm = addingCol ? (
    <form onSubmit={handleAdd} className="rounded-2xl p-2 glass-subtle flex items-center gap-1.5 mb-2">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={`添加到「${COLUMNS.find((c) => c.key === addingCol)?.label}」…`}
        className="flex-1 rounded-xl px-2.5 py-1 text-xs glass-subtle outline-none"
        autoFocus
      />
      <select
        value={tag}
        onChange={(e) => setTag(e.target.value as ScheduleItem['tag'])}
        className="rounded-xl px-2 py-1 text-[11px] glass-subtle outline-none"
      >
        <option value="工作">工作</option>
        <option value="重要">重要</option>
        <option value="会议">会议</option>
        <option value="个人">个人</option>
      </select>
      <ActionButton variant="primary" onClick={() => void handleAdd({ preventDefault() {} } as React.FormEvent)}>
        添加
      </ActionButton>
    </form>
  ) : null;

  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'live'}
      statusText={envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
      headerActions={
        <ActionButton variant="primary" onClick={() => setAddingCol((c) => (c ? null : 'todo'))}>
          <Plus className="w-3 h-3" />
          任务
        </ActionButton>
      }
    >
      {({ form, width }) => {
        if (form === 'micro') {
          return (
            <div className="h-full grid grid-cols-3 gap-1.5 items-center text-center">
              {COLUMNS.map((col) => (
                <div key={col.key} className="rounded-xl py-2 px-1 glass-subtle">
                  <div className="text-lg font-semibold tabular-nums" style={{ color: col.color }}>
                    {data?.counts?.[col.key] ?? 0}
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--text-tertiary)' }}>
                    {col.label}
                  </div>
                </div>
              ))}
            </div>
          );
        }

        // Narrow card: clean single-column tabbed Kanban switcher
        if (width < 360) {
          const colItems = items.filter((i) => i.status === compactCol);
          return (
            <div className="h-full flex flex-col gap-2">
              {addForm}
              <SegmentedControl<TaskColumnStatus>
                value={compactCol}
                onChange={setCompactCol}
                options={COLUMNS.map((c) => ({
                  key: c.key,
                  label: `${c.label} ${data?.counts?.[c.key] ?? 0}`,
                }))}
              />
              <div className="flex-1 overflow-y-auto glass-scroll space-y-1.5">
                {colItems.length === 0 ? (
                  <div className="text-center text-xs py-6" style={{ color: 'var(--text-tertiary)' }}>
                    此列暂无任务
                  </div>
                ) : (
                  colItems.map(renderKanbanCard)
                )}
              </div>
            </div>
          );
        }

        // Wide & Expanded: True 3-Column Drag-and-Drop Kanban Board
        return (
          <div className="h-full flex flex-col min-h-0">
            {addForm}
            <div className="flex-1 min-h-0 grid grid-cols-3 gap-2">
              {COLUMNS.map((col) => {
                const colItems = items.filter((i) => i.status === col.key);
                return (
                  <div
                    key={col.key}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedId) {
                        void onAction('moveStatus', { id: draggedId, status: col.key });
                        setDraggedId(null);
                      }
                    }}
                    className="flex flex-col min-h-0 rounded-2xl p-2 glass-subtle"
                  >
                    <div className="flex items-center justify-between px-1 pb-1.5 mb-1" style={{ borderBottom: '1px solid var(--surface-hairline)' }}>
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ background: col.color }} />
                        <span className="text-[11px] font-semibold">{col.label}</span>
                        <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                          {colItems.length}
                        </span>
                      </div>
                      <button
                        type="button"
                        title={`在「${col.label}」新建`}
                        onClick={() => setAddingCol(col.key)}
                        className="p-0.5 rounded-full hover:bg-[var(--surface-hover)] cursor-pointer"
                        style={{ color: 'var(--text-tertiary)' }}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto glass-scroll space-y-1.5 pr-0.5">
                      {colItems.length === 0 ? (
                        <div className="text-center text-[10.5px] py-4" style={{ color: 'var(--text-tertiary)' }}>
                          拖入任务
                        </div>
                      ) : (
                        colItems.map(renderKanbanCard)
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }}
    </WidgetShell>
  );
};
