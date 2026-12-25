import type { ServerPluginDefinition } from '../core/pluginEngine.js';

export interface WeatherData {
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

const WMO_TEXT: Record<number, string> = {
  0: '晴朗',
  1: '大部晴朗',
  2: '局部多云',
  3: '阴天',
  45: '薄雾',
  48: '霜雾',
  51: '毛毛雨',
  53: '小雨',
  55: '细雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  80: '阵雨',
  81: '强阵雨',
  95: '雷阵雨',
};

const WEEK_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function describeWmo(code: number): string {
  return WMO_TEXT[code] ?? (code >= 60 ? '降雨' : code >= 40 ? '多雾' : '多云');
}

function buildDemoWeather(city: string): WeatherData {
  const now = new Date();
  const base = 14;
  const hourly = Array.from({ length: 12 }, (_, i) => {
    const h = (now.getHours() + i * 2) % 24;
    const wave = Math.round(Math.sin(((h - 6) / 24) * Math.PI * 2) * 5);
    return { label: `${String(h).padStart(2, '0')}:00`, value: base + wave };
  });
  const daily = Array.from({ length: 5 }, (_, i) => {
    const d = new Date(now.getTime() + i * 86400_000);
    const code = i === 2 ? 61 : i === 0 ? 1 : 2;
    return {
      date: d.toISOString().slice(5, 10),
      weekday: i === 0 ? '今天' : WEEK_SHORT[d.getDay()],
      min: base - 4 + (i % 2),
      max: base + 5 - (i === 2 ? 2 : 0),
      code,
      condition: describeWmo(code),
    };
  });

  return {
    city,
    temp: base + 2,
    feelsLike: base + 1,
    condition: '大部晴朗',
    weatherCode: 1,
    humidity: 54,
    windSpeed: 11,
    tempMin: base - 4,
    tempMax: base + 5,
    hourly,
    daily,
  };
}

export const weatherPlugin: ServerPluginDefinition<WeatherData> = {
  manifest: {
    id: 'weather',
    name: '实时天气',
    description: '基于 Open-Meteo 实时天气与 24 小时温度曲线、5 日预报（免 Key 即用）',
    version: '1.0.0',
    author: 'AuraDeck Built-in',
    category: 'system',
    icon: 'CloudSun',
    accentColor: '#0A84FF',
    defaultSize: { w: 4, h: 5, minW: 3, minH: 4 },
    pollIntervalMs: 15 * 60_000,
    configSchema: [
      {
        key: 'city',
        label: '城市名称',
        type: 'text',
        placeholder: '例如 Shanghai / Beijing / Tokyo',
        defaultValue: 'Shanghai',
      },
      {
        key: 'latitude',
        label: '自定义纬度 (可选)',
        type: 'text',
        placeholder: '留空自动根据城市解析',
        defaultValue: '',
      },
      {
        key: 'longitude',
        label: '自定义经度 (可选)',
        type: 'text',
        placeholder: '留空自动根据城市解析',
        defaultValue: '',
      },
    ],
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<{ city: string; latitude?: string; longitude?: string }>();
    const city = (cfg.city || 'Shanghai').trim();

    try {
      let lat = Number(cfg.latitude);
      let lon = Number(cfg.longitude);
      let resolvedName = city;

      if (!lat || !lon || Number.isNaN(lat) || Number.isNaN(lon)) {
        const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=zh&format=json`;
        const geo = await ctx.fetchJson<{
          results?: Array<{ name: string; latitude: number; longitude: number }>;
        }>(geoUrl, { timeoutMs: 6000 });
        if (geo.results && geo.results.length > 0) {
          lat = geo.results[0].latitude;
          lon = geo.results[0].longitude;
          resolvedName = geo.results[0].name;
        } else {
          // Default Shanghai coords
          lat = 31.2304;
          lon = 121.4737;
        }
      }

      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m` +
        `&hourly=temperature_2m&daily=weather_code,temperature_2m_max,temperature_2m_min` +
        `&timezone=auto&forecast_days=5`;

      const res = await ctx.fetchJson<{
        current: {
          temperature_2m: number;
          relative_humidity_2m: number;
          apparent_temperature: number;
          weather_code: number;
          wind_speed_10m: number;
        };
        hourly: { time: string[]; temperature_2m: number[] };
        daily: {
          time: string[];
          weather_code: number[];
          temperature_2m_max: number[];
          temperature_2m_min: number[];
        };
      }>(url, { timeoutMs: 7000 });

      const nowHourPrefix = new Date().toISOString().slice(0, 13);
      let startIdx = res.hourly.time.findIndex((t) => t >= nowHourPrefix);
      if (startIdx < 0) startIdx = 0;

      const hourly: Array<{ label: string; value: number }> = [];
      for (let i = startIdx; i < Math.min(startIdx + 24, res.hourly.time.length); i += 2) {
        hourly.push({
          label: res.hourly.time[i].slice(11, 16),
          value: Math.round(res.hourly.temperature_2m[i]),
        });
      }

      const daily = res.daily.time.map((dateStr, i) => {
        const d = new Date(`${dateStr}T00:00:00`);
        const code = res.daily.weather_code[i] ?? 0;
        return {
          date: dateStr.slice(5),
          weekday: i === 0 ? '今天' : WEEK_SHORT[d.getDay()],
          min: Math.round(res.daily.temperature_2m_min[i]),
          max: Math.round(res.daily.temperature_2m_max[i]),
          code,
          condition: describeWmo(code),
        };
      });

      return {
        mode: 'live',
        statusText: resolvedName,
        data: {
          city: resolvedName,
          temp: Math.round(res.current.temperature_2m),
          feelsLike: Math.round(res.current.apparent_temperature),
          condition: describeWmo(res.current.weather_code),
          weatherCode: res.current.weather_code,
          humidity: Math.round(res.current.relative_humidity_2m),
          windSpeed: Math.round(res.current.wind_speed_10m),
          tempMin: daily[0]?.min ?? Math.round(res.current.temperature_2m - 4),
          tempMax: daily[0]?.max ?? Math.round(res.current.temperature_2m + 4),
          hourly,
          daily,
        },
      };
    } catch {
      return {
        mode: 'demo',
        statusText: `${city} (离线演示)`,
        data: buildDemoWeather(city),
      };
    }
  },

  async handleAction(action, payload, ctx) {
    if (action === 'setCity' && typeof payload.city === 'string' && payload.city.trim()) {
      ctx.setConfig({ city: payload.city.trim(), latitude: '', longitude: '' });
      return { ok: true, message: `已切换城市为 ${payload.city.trim()}`, refresh: true };
    }
    return { ok: false, message: '未知操作' };
  },
};
