import crypto from 'node:crypto';
import type { ServerPluginDefinition } from '../core/pluginEngine.js';

export type TaskColumnStatus = 'todo' | 'doing' | 'done';

export interface ScheduleItem {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  tag: '工作' | '个人' | '重要' | '会议';
  status: TaskColumnStatus;
  done: boolean;
}

export interface ScheduleData {
  items: ScheduleItem[];
  counts: Record<TaskColumnStatus, number>;
  todayCount: number;
  completedCount: number;
}

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function defaultSeedItems(): ScheduleItem[] {
  const today = getTodayIso();
  const tomorrowDate = new Date(Date.now() + 86400_000);
  const tomorrow = `${tomorrowDate.getFullYear()}-${String(tomorrowDate.getMonth() + 1).padStart(2, '0')}-${String(tomorrowDate.getDate()).padStart(2, '0')}`;
  return [
    { id: 'seed-1', title: '检查本地 AI 平台额度与每日 Token 墙', date: today, time: '10:00', tag: '工作', status: 'doing', done: false },
    { id: 'seed-2', title: '巡检 Screeps 多服房间升级与资源状态', date: today, time: '14:30', tag: '重要', status: 'todo', done: false },
    { id: 'seed-3', title: '处理 GitHub 未读通知与开源 Issue', date: today, time: '16:00', tag: '工作', status: 'todo', done: false },
    { id: 'seed-4', title: '配置 NapCat QQ 机器人推送回调', date: tomorrow, time: '11:00', tag: '个人', status: 'todo', done: false },
    { id: 'seed-5', title: '完成 AuraDeck 全屏微网格排版调优', date: today, time: '09:30', tag: '工作', status: 'done', done: true },
  ];
}

function normalizeItems(raw: ScheduleItem[]): ScheduleItem[] {
  return raw.map((item) => {
    const status: TaskColumnStatus =
      item.status === 'todo' || item.status === 'doing' || item.status === 'done'
        ? item.status
        : item.done
          ? 'done'
          : 'todo';
    return { ...item, status, done: status === 'done' };
  });
}

export const schedulePlugin: ServerPluginDefinition<ScheduleData> = {
  manifest: {
    id: 'schedule',
    name: '任务管理看板',
    description: '三列 Kanban 任务看板（待办 / 进行中 / 已完成），支持跨列拖拽、流转、与日历下方列表实时同步',
    version: '2.0.0',
    author: 'AuraDeck Built-in',
    category: 'system',
    icon: 'CheckCircle2',
    accentColor: '#34C759',
    defaultSize: { w: 16, h: 10, minW: 5, minH: 4 },
    pollIntervalMs: 0,
    configSchema: [],
  },

  async fetchData(ctx) {
    let items = ctx.storage.get<ScheduleItem[]>('items');
    if (!items) {
      items = defaultSeedItems();
      ctx.storage.set('items', items);
    } else {
      items = normalizeItems(items);
    }

    const today = getTodayIso();
    const counts: Record<TaskColumnStatus, number> = {
      todo: items.filter((i) => i.status === 'todo').length,
      doing: items.filter((i) => i.status === 'doing').length,
      done: items.filter((i) => i.status === 'done').length,
    };

    return {
      mode: 'live',
      statusText: `待办 ${counts.todo} · 进行中 ${counts.doing} · 完成 ${counts.done}`,
      data: {
        items,
        counts,
        todayCount: items.filter((i) => i.date === today && i.status !== 'done').length,
        completedCount: counts.done,
      },
    };
  },

  async handleAction(action, payload, ctx) {
    const items = normalizeItems(ctx.storage.get<ScheduleItem[]>('items') ?? defaultSeedItems());

    if (action === 'add') {
      const title = String(payload.title ?? '').trim();
      if (!title) return { ok: false, message: '请输入任务标题' };
      const status: TaskColumnStatus =
        payload.status === 'doing' || payload.status === 'done' ? payload.status : 'todo';
      const item: ScheduleItem = {
        id: crypto.randomUUID(),
        title,
        date: String(payload.date || getTodayIso()),
        time: String(payload.time || '09:00'),
        tag: (['工作', '个人', '重要', '会议'].includes(String(payload.tag))
          ? payload.tag
          : '工作') as ScheduleItem['tag'],
        status,
        done: status === 'done',
      };
      items.unshift(item);
      ctx.storage.set('items', items);
      return { ok: true, message: '已创建任务', refresh: true };
    }

    if (action === 'moveStatus') {
      const id = String(payload.id ?? '');
      const status: TaskColumnStatus =
        payload.status === 'doing' || payload.status === 'done' ? payload.status : 'todo';
      const updated = items.map((i) => (i.id === id ? { ...i, status, done: status === 'done' } : i));
      ctx.storage.set('items', updated);
      return { ok: true, refresh: true };
    }

    if (action === 'toggle') {
      const id = String(payload.id ?? '');
      const updated = items.map((i) => {
        if (i.id !== id) return i;
        const nextStatus: TaskColumnStatus = i.status === 'done' ? 'todo' : 'done';
        return { ...i, status: nextStatus, done: nextStatus === 'done' };
      });
      ctx.storage.set('items', updated);
      return { ok: true, refresh: true };
    }

    if (action === 'delete') {
      const id = String(payload.id ?? '');
      ctx.storage.set(
        'items',
        items.filter((i) => i.id !== id)
      );
      return { ok: true, message: '已删除任务', refresh: true };
    }

    if (action === 'remind') {
      const id = String(payload.id ?? '');
      const item = items.find((i) => i.id === id);
      if (!item) return { ok: false, message: '未找到任务' };
      await ctx.notify({
        title: `任务提醒：${item.title}`,
        body: `计划时间：${item.date} ${item.time} [${item.tag}]`,
        level: item.tag === '重要' ? 'warning' : 'info',
      });
      return { ok: true, message: '已发送任务提醒通知' };
    }

    return { ok: false, message: '未知任务操作' };
  },
};
