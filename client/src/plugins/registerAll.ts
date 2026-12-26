import { registerPluginWidget } from '../sdk/registry';
import { CalendarWidget } from './CalendarWidget';
import { WeatherWidget } from './WeatherWidget';
import { ScheduleWidget } from './ScheduleWidget';
import { ServerMonitorWidget } from './ServerMonitorWidget';
import { AiQuotaWidget } from './AiQuotaWidget';
import { HotSearchWidget } from './HotSearchWidget';
import { NewsAggregatorWidget } from './NewsAggregatorWidget';
import { ScreepsProgressWidget } from './ScreepsProgressWidget';
import { ScreepsResourcesWidget } from './ScreepsResourcesWidget';
import { ScreepsResourceTrendWidget } from './ScreepsResourceTrendWidget';
import { ScreepsCombatWidget } from './ScreepsCombatWidget';
import { GithubWidget } from './GithubWidget';

export function registerBuiltInPlugins(): void {
  registerPluginWidget('calendar', CalendarWidget);
  registerPluginWidget('weather', WeatherWidget);
  registerPluginWidget('schedule', ScheduleWidget);
  registerPluginWidget('server-monitor', ServerMonitorWidget);
  registerPluginWidget('ai-quota', AiQuotaWidget);
  registerPluginWidget('hot-search', HotSearchWidget);
  registerPluginWidget('news-aggregator', NewsAggregatorWidget);
  registerPluginWidget('screeps-progress', ScreepsProgressWidget);
  registerPluginWidget('screeps-resources', ScreepsResourcesWidget);
  registerPluginWidget('screeps-resource-trend', ScreepsResourceTrendWidget);
  registerPluginWidget('screeps-combat', ScreepsCombatWidget);
  registerPluginWidget('github-activity', GithubWidget);
}
