/**
 * Example External Plugin for AuraDeck
 * Drop any `.mjs` file into `plugins-external/` and restart the server —
 * AuraDeck auto-discovers it and renders it with the Apple Glass declarative UI!
 */
export default {
  manifest: {
    id: 'external-quick-actions',
    name: '快捷指令扩展',
    description: '示例外部插件（plugins-external/example-ping.mjs）：演示如何调用开放的通知 API 与 NapCat QQ 机器人 API',
    version: '1.0.0',
    author: 'External SDK Demo',
    category: 'custom',
    icon: 'Terminal',
    accentColor: '#32ADE6',
    defaultSize: { w: 4, h: 4, minW: 3, minH: 3 },
    pollIntervalMs: 0,
    configSchema: [
      {
        key: 'greeting',
        label: '自定义通知内容',
        type: 'text',
        defaultValue: '来自外部扩展插件的快捷打卡通知！',
      },
    ],
  },

  async fetchData(ctx) {
    const count = ctx.storage.get('triggerCount') ?? 0;
    const lastTime = ctx.storage.get('lastTriggerTime') ?? '尚未触发';
    return {
      mode: 'live',
      statusText: '外部扩展已挂载',
      data: { count, lastTime },
      declarative: {
        summary: '此卡片由 plugins-external/example-ping.mjs 零前端代码动态加载，可直接调用通知与 NapCat 接口。',
        metrics: [
          { label: '已触发次数', value: String(count), color: '#32ADE6' },
          { label: '最近触发', value: String(lastTime), color: '#34C759' },
        ],
        actions: [
          { id: 'triggerNotify', label: '调用开放通知 API', variant: 'primary' },
          { id: 'pingNapcat', label: '探测 NapCat 状态', variant: 'secondary' },
        ],
      },
    };
  },

  async handleAction(action, _payload, ctx) {
    if (action === 'triggerNotify') {
      const cfg = ctx.getConfig();
      const count = (ctx.storage.get('triggerCount') ?? 0) + 1;
      const nowStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      ctx.storage.set('triggerCount', count);
      ctx.storage.set('lastTriggerTime', nowStr);
      await ctx.notify({
        title: '外部插件通知触发',
        body: `${cfg.greeting || '快捷打卡通知'} (第 ${count} 次)`,
        level: 'success',
      });
      return { ok: true, message: '外部插件已调用通知 API', refresh: true };
    }

    if (action === 'pingNapcat') {
      const status = await ctx.napcat.getStatus();
      return {
        ok: status.ok,
        message: status.ok
          ? `NapCat 在线: ${status.data?.nickname ?? status.data?.user_id ?? 'OK'}`
          : `NapCat 状态: ${status.error}`,
      };
    }

    return { ok: false, message: '未知操作' };
  },
};
