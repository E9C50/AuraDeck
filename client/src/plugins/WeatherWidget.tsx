import React, { useState } from 'react';
import { Cloud, CloudRain, CloudSnow, Droplets, MapPin, Sun, Thermometer, Wind } from 'lucide-react';
import type { PluginWidgetComponent } from '../sdk/registry';
import { AreaSparkChart } from '../sdk/charts';
import { ActionButton, WidgetShell } from '../sdk/ui';

interface WeatherData {
  city: string;
  temp: number;
  feelsLike: number;
  condition: string;
  weatherCode: number;
  humidity: number;
  windSpeed: number;
  tempMin: number;
  tempMax: number;
  hourly: Array<{ label: string; value: number }>;
  daily: Array<{ date: string; weekday: string; min: number; max: number; code: number; condition: string }>;
}

function WeatherGlyph({ code, className = 'w-5 h-5' }: { code: number; className?: string }) {
  if (code === 0 || code === 1) return <Sun className={`${className} text-[#FF9500]`} />;
  if (code >= 71 && code <= 77) return <CloudSnow className={`${className} text-[#5AC8FA]`} />;
  if (code >= 51) return <CloudRain className={`${className} text-[#007AFF]`} />;
  return <Cloud className={`${className} text-[#8E8E93]`} />;
}

export const WeatherWidget: PluginWidgetComponent<WeatherData> = ({
  manifest,
  envelope,
  isLoading,
  isEditing,
  onRefresh,
  onAction,
  onOpenSettings,
}) => {
  const data = envelope?.data;
  const [editingCity, setEditingCity] = useState(false);
  const [cityInput, setCityInput] = useState('');

  const handleCitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cityInput.trim()) return;
    await onAction('setCity', { city: cityInput.trim() });
    setEditingCity(false);
    setCityInput('');
  };

  return (
    <WidgetShell
      manifest={manifest}
      mode={envelope?.mode ?? 'demo'}
      statusText={data ? `${data.city} · ${data.condition}` : envelope?.statusText}
      isLoading={isLoading}
      isEditing={isEditing}
      onRefresh={onRefresh}
      onOpenSettings={onOpenSettings}
      headerActions={
        <ActionButton variant="ghost" onClick={() => setEditingCity((v) => !v)} title="切换城市">
          <MapPin className="w-3 h-3" />
          切换
        </ActionButton>
      }
    >
      {({ form, width, height }) => {
        if (!data) {
          return (
            <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--text-tertiary)' }}>
              正在获取气象数据…
            </div>
          );
        }

        const cityForm = editingCity ? (
          <form onSubmit={handleCitySubmit} className="mb-1.5 flex items-center gap-1.5 shrink-0">
            <input
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              placeholder="输入城市名 (如 Beijing / Tokyo)"
              className="flex-1 rounded-full px-2.5 py-0.5 text-xs glass-subtle outline-none"
              autoFocus
            />
            <ActionButton variant="primary" onClick={() => void handleCitySubmit({ preventDefault() {} } as React.FormEvent)}>
              确定
            </ActionButton>
          </form>
        ) : null;

        // 1. MICRO TILE — Pure Apple iOS Small Weather Widget
        if (form === 'micro') {
          return (
            <div className="h-full flex flex-col justify-between">
              <div className="flex items-start justify-between">
                <span className="text-4xl font-light tracking-tight tabular-nums leading-none">
                  {data.temp}°
                </span>
                <WeatherGlyph code={data.weatherCode} className="w-7 h-7" />
              </div>
              <div>
                <div className="text-xs font-medium truncate">
                  {data.city} · {data.condition}
                </div>
                <div className="text-[10.5px] tabular-nums mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                  最高 {data.tempMax}° · 最低 {data.tempMin}°
                </div>
              </div>
            </div>
          );
        }

        // 2. LANDSCAPE BENTO (Tuned for 11x5 ~420x185px and wide cards — zero dead space!)
        if (form === 'wide' || (form === 'compact' && width >= 330)) {
          const chartH = Math.max(44, Math.min(82, Math.round((height - 115) * 0.56)));
          return (
            <div className="h-full flex flex-col min-h-0">
              {cityForm}
              <div className="flex-1 min-h-0 grid grid-cols-12 gap-2">
                {/* Left 5 cols: Hero Temp + Condition + 3-Metric Strip */}
                <div className="col-span-5 h-full rounded-2xl p-2.5 glass-subtle flex flex-col justify-between min-h-0">
                  <div className="flex items-start justify-between gap-1">
                    <div className="min-w-0">
                      <div className="text-3xl font-light tracking-tight tabular-nums leading-none">
                        {data.temp}°
                      </div>
                      <div className="mt-1 text-[11px] font-semibold truncate">{data.condition}</div>
                      <div className="text-[9.5px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                        高 {data.tempMax}° · 低 {data.tempMin}°
                      </div>
                    </div>
                    <WeatherGlyph code={data.weatherCode} className="w-8 h-8 shrink-0" />
                  </div>

                  {/* Compact 3-Metric Glass Strip */}
                  <div className="grid grid-cols-3 gap-1 text-center tabular-nums">
                    <div className="rounded-lg py-1 px-0.5" style={{ background: 'var(--surface-hairline)' }}>
                      <div className="text-[8.5px] flex items-center justify-center gap-0.5" style={{ color: 'var(--text-tertiary)' }}>
                        <Thermometer className="w-2.5 h-2.5 text-[#FF9500]" />
                        体感
                      </div>
                      <div className="text-[10.5px] font-semibold leading-tight">{data.feelsLike}°</div>
                    </div>
                    <div className="rounded-lg py-1 px-0.5" style={{ background: 'var(--surface-hairline)' }}>
                      <div className="text-[8.5px] flex items-center justify-center gap-0.5" style={{ color: 'var(--text-tertiary)' }}>
                        <Droplets className="w-2.5 h-2.5 text-[#0A84FF]" />
                        湿度
                      </div>
                      <div className="text-[10.5px] font-semibold leading-tight">{data.humidity}%</div>
                    </div>
                    <div className="rounded-lg py-1 px-0.5" style={{ background: 'var(--surface-hairline)' }}>
                      <div className="text-[8.5px] flex items-center justify-center gap-0.5" style={{ color: 'var(--text-tertiary)' }}>
                        <Wind className="w-2.5 h-2.5 text-[#5AC8FA]" />
                        风速
                      </div>
                      <div className="text-[10.5px] font-semibold leading-tight">{data.windSpeed}</div>
                    </div>
                  </div>
                </div>

                {/* Right 7 cols: 24h Temp Curve + 5-Day Forecast Strip */}
                <div className="col-span-7 h-full flex flex-col justify-between gap-1.5 min-h-0">
                  <div className="flex-1 min-h-0 rounded-2xl px-2.5 pt-1.5 pb-1 glass-subtle flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[9.5px] leading-none">
                      <span className="font-medium" style={{ color: 'var(--text-tertiary)' }}>
                        24 小时气温趋势
                      </span>
                      <span className="tabular-nums font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {data.tempMin}° ~ {data.tempMax}°
                      </span>
                    </div>
                    <AreaSparkChart data={data.hourly} color="#0A84FF" height={chartH} unit="°C" />
                  </div>

                  <div className="grid grid-cols-5 gap-1 shrink-0">
                    {data.daily.slice(0, 5).map((d) => (
                      <div key={d.date} className="rounded-xl py-1 px-0.5 glass-subtle flex flex-col items-center gap-0.5">
                        <span className="text-[9px] leading-none" style={{ color: 'var(--text-secondary)' }}>
                          {d.weekday}
                        </span>
                        <WeatherGlyph code={d.code} className="w-3.5 h-3.5" />
                        <span className="text-[9.5px] font-semibold tabular-nums leading-none">
                          {d.max}°<span className="font-normal opacity-45">/{d.min}°</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        }

        // 3. COMPACT NARROW (< 330px wide)
        if (form === 'compact') {
          return (
            <div className="h-full flex flex-col justify-between gap-1.5">
              {cityForm}
              <div className="flex items-center justify-between px-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-3xl font-light tracking-tight tabular-nums leading-none">{data.temp}°</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">
                      {data.city} · {data.condition}
                    </div>
                    <div className="text-[10px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                      体感{data.feelsLike}° · 湿{data.humidity}% · 风{data.windSpeed}
                    </div>
                  </div>
                </div>
                <WeatherGlyph code={data.weatherCode} className="w-7 h-7 shrink-0" />
              </div>

              <div className="grid grid-cols-5 gap-1">
                {data.daily.slice(0, 5).map((d) => (
                  <div key={d.date} className="rounded-xl py-1 px-0.5 glass-subtle flex flex-col items-center gap-0.5">
                    <span className="text-[9.5px]" style={{ color: 'var(--text-secondary)' }}>
                      {d.weekday}
                    </span>
                    <WeatherGlyph code={d.code} className="w-3.5 h-3.5" />
                    <span className="text-[9.5px] font-semibold tabular-nums">
                      {d.max}°<span className="opacity-45">/{d.min}°</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        // 4. EXPANDED — Full Hero + 24h Curve + 5-day Forecast
        const expChartH = Math.max(66, Math.min(108, height - 220));
        return (
          <div className="h-full flex flex-col justify-between gap-2.5">
            {cityForm}
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="text-4xl font-light tracking-tight tabular-nums leading-none">{data.temp}°</span>
                  <span className="text-sm font-medium">{data.condition}</span>
                </div>
                <div className="flex items-center gap-3 mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  <span>
                    {data.tempMin}° / {data.tempMax}°
                  </span>
                  <span>体感 {data.feelsLike}°</span>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <WeatherGlyph code={data.weatherCode} className="w-9 h-9" />
                <div className="flex items-center gap-2 text-[10.5px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  <span className="inline-flex items-center gap-0.5">
                    <Droplets className="w-3 h-3 text-[#0A84FF]" />
                    {data.humidity}%
                  </span>
                  <span className="inline-flex items-center gap-0.5">
                    <Wind className="w-3 h-3 text-[#5AC8FA]" />
                    {data.windSpeed}km/h
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl px-3 pt-2 pb-1 glass-subtle">
              <div className="text-[10px] font-medium mb-0.5" style={{ color: 'var(--text-tertiary)' }}>
                未来 24 小时气温曲线
              </div>
              <AreaSparkChart data={data.hourly} color="#0A84FF" height={expChartH} unit="°C" />
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {data.daily.slice(0, 5).map((d) => (
                <div key={d.date} className="flex flex-col items-center gap-1 rounded-2xl py-1.5 px-1 glass-subtle">
                  <span className="text-[10px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {d.weekday}
                  </span>
                  <WeatherGlyph code={d.code} className="w-4 h-4" />
                  <span className="text-[10.5px] font-semibold tabular-nums">
                    {d.max}°<span className="font-normal opacity-50">/{d.min}°</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      }}
    </WidgetShell>
  );
};
