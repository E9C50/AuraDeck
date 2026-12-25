# AuraDeck · 极简苹果风毛玻璃全能插件工作台

AuraDeck 是一个单页面、极简苹果毛玻璃（Liquid Glass）风格的全能信息控制台与插件化工作平台，原生适配 Web 桌面端与移动端，并支持通过 Capacitor 直接打包为 Android / iOS 手机 App。

## 核心特性

- **极简毛玻璃设计体系**：统一圆角卡片、半透明磨砂玻璃、浅色/深色主题与 5 套环境光壁纸、统一的 SVG 曲线/环形/进度条图表与操作按钮 SDK。
- **自由拖拽与缩放排版**：基于响应式网格自由拖动位置与调整大小，布局持久化至本地 SQLite。
- **开放插件架构**：内置插件与外部插件（`plugins-external/*.mjs`）统一通过 `PluginEngine` 接入，后端插件支持自动声明式渲染，无需重编前端即可上线。
- **开放核心接口**：
  - **NapCat (OneBot v11) QQ 机器人接口**：`ctx.napcat` 与 `/api/napcat/*`（支持私聊、群聊、通用 OneBot API 透传、反向 Webhook 监听）。
  - **多渠道通知中心 API**：`ctx.notify()` 与 `POST /api/notifications/send`，统一分发至 **电脑/APP 系统通知**（Web Notification / Capacitor LocalNotifications）、**QQ 机器人**、**SMTP 邮件**。
- **内置与定制插件（共 9 个含外部示例）**：
  1. 极简日历 (`calendar`) — 月视图、日程联动圆点
  2. 实时天气 (`weather`) — Open-Meteo 实时天气 + 24h 曲线 + 5 日预报
  3. 日程待办 (`schedule`) — SQLite 持久化 CRUD + 一键推送提醒
  4. 服务器监控 (`server-monitor`) — 本机真实 CPU/内存/磁盘/负载实时采样曲线 + HTTP 服务探测
  5. AI 额度与重置监控 (`ai-quota`) — OpenRouter / OpenAI / Claude / Gemini / Cursor / NewAPI 中转站余额与重置倒计时，临近重置自动提醒
  6. 全网热搜榜单 (`hot-search`) — 微博 / 知乎 / B站 / 海外 X 多平台榜单 + 一键推送 Top 5
  7. 分类新闻与 AI 趋势 (`news-aggregator`) — 每日 AI 热门话题榜（HN + HuggingFace Papers）/ 科技 / 开源 / 综合
  8. Screeps 战况与核弹监控 (`screeps-monitor`) — 监听关注名单玩家房间，检测遭受攻击与核弹（Nuke）来袭并触发紧急面板高亮 + 多渠道通知
  9. 外部扩展插件示例 (`plugins-external/example-ping.mjs`)

## 快速启动

```bash
# 开发模式（前端 5173 + 后端 3880 热重载）
npm run dev

# 生产构建并单端口启动（http://localhost:3880）
npm run build
npm start
```

## 打包为手机 App (Capacitor)

```bash
# 1. 构建前端并同步到原生工程
npm run mobile:sync

# 2. 首次添加 Android 或 iOS 平台（在 client 目录下）
cd client && npx cap add android   # 或 npx cap add ios

# 3. 打开 Android Studio / Xcode 打包安装包
npm run mobile:android             # 或 npm run mobile:ios
```

在手机 App 内打开右上角「设置 → 外观与移动打包」，填写部署好的后端地址（如 `http://192.168.x.x:3880`）即可实时连接并接收系统本地推送。
