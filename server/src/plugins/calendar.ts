import crypto from 'node:crypto';
import type { ServerPluginDefinition } from '../core/pluginEngine.js';
import { pluginStorageGet, pluginStorageSet } from '../core/db.js';

interface ScheduleItem {
  id: string;
  title: string;
  date: string;
  time: string;
  tag: '工作' | '个人' | '重要' | '会议';
  status?: 'todo' | 'doing' | 'done';
  done: boolean;
}

export interface CalendarData {
  todayIso: string;
  year: number;
  month: number;
  day: number;
  weekday: string;
  weekOfYear: number;
  eventDates: Record<string, number>;
  todos: ScheduleItem[];
}

function getWeekOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 1);
  const diff = date.getTime() - start.getTime();
  return Math.ceil((diff / 86400000 + start.getDay() + 1) / 7);
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export const calendarPlugin: ServerPluginDefinition<CalendarData> = {
  manifest: {
    id: 'calendar',
    name: '日历与待办列表',
    description: '紧凑可折叠月历（支持收起为单行周视图），下方空间专注展示与任务看板实时联动的待办列表',
    version: '2.0.0',
    author: 'AuraDeck Built-in',
    category: 'system',
    icon: 'Calendar',
    accentColor: '#FF3B30',
    defaultSize: { w: 12, h: 11, minW: 5, minH: 4 },
    pollIntervalMs: 60_000,
    configSchema: [
      {
        key: 'weekStartsOnMonday',
        label: '周一作为每周第一天',
        type: 'boolean',
        defaultValue: true,
      },
    ],
  },

  async fetchData() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const day = now.getDate();
    const todayIso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    const rawItems = pluginStorageGet<ScheduleItem[]>('schedule', 'items') ?? [];
    const todos = rawItems
      .map((it) => ({
        ...it,
        status: it.status ?? (it.done ? 'done' : 'todo'),
        done: it.status ? it.status === 'done' : Boolean(it.done),
      }))
      .sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        return `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`);
      });

    const eventDates: Record<string, number> = {};
    for (const item of todos) {
      if (!item.date) continue;
      eventDates[item.date] = (eventDates[item.date] ?? 0) + 1;
    }

    return {
      mode: 'live',
      statusText: `第 ${getWeekOfYear(now)} 周 · 待办 ${todos.filter((t) => !t.done).length}`,
      data: {
        todayIso,
        year,
        month,
        day,
        weekday: WEEKDAYS[now.getDay()],
        weekOfYear: getWeekOfYear(now),
        eventDates,
        todos,
      },
    };
  },

  async handleAction(action, payload) {
    const items = pluginStorageGet<ScheduleItem[]>('schedule', 'items') ?? [];

    if (action === 'toggleTodo') {
      const id = String(payload.id ?? '');
      const next = items.map((it) => {
        if (it.id !== id) return it;
        const done = !(it.status === 'done' || it.done);
        return { ...it, done, status: done ? 'done' : 'todo' };
      });
      pluginStorageSet('schedule', 'items', next);
      return { ok: true, refresh: true };
    }

    if (action === 'quickAddTodo') {
      const title = String(payload.title ?? '').trim();
      if (!title) return { ok: false, message: '请输入待办内容' };
      const date = String(payload.date || new Date().toISOString().slice(0, 10));
      items.unshift({
        id: crypto.randomUUID(),
        title,
        date,
        time: '09:00',
        tag: '工作',
        status: 'todo',
        done: false,
      });
      pluginStorageSet('schedule', 'items', items);
      return { ok: true, message: '已添加到待办列表', refresh: true };
    }

    return { ok: false, message: '未知操作' };
  },
};
