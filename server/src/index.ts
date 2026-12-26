import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiRouter } from './routes/api.js';
import { pluginEngine } from './core/pluginEngine.js';
import { calendarPlugin } from './plugins/calendar.js';
import { weatherPlugin } from './plugins/weather.js';
import { schedulePlugin } from './plugins/schedule.js';
import { serverMonitorPlugin } from './plugins/serverMonitor.js';
import { aiQuotaPlugin } from './plugins/aiQuota.js';
import { hotSearchPlugin } from './plugins/hotSearch.js';
import { newsAggregatorPlugin } from './plugins/newsAggregator.js';
import { screepsProgressPlugin } from './plugins/screepsProgress.js';
import { screepsResourcesPlugin } from './plugins/screepsResources.js';
import { screepsResourceTrendPlugin } from './plugins/screepsResourceTrend.js';
import { screepsCombatPlugin } from './plugins/screepsCombat.js';
import { githubActivityPlugin } from './plugins/githubActivity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3880;
const app = express();

app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.use('/api', apiRouter);

// Serve built client static assets when present (production / unified launch)
const clientDistCandidates = [
  path.resolve(process.cwd(), '../client/dist'),
  path.resolve(process.cwd(), 'client/dist'),
  path.resolve(__dirname, '../../../client/dist'),
  path.resolve(__dirname, '../../../../client/dist'),
  path.resolve(__dirname, '../../../../../client/dist'),
];
const clientDist = clientDistCandidates.find((p) => fs.existsSync(path.join(p, 'index.html')));

if (clientDist) {
  app.use(express.static(clientDist));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

async function bootstrap() {
  // Register built-in & official plugins
  pluginEngine.register(weatherPlugin);
  pluginEngine.register(calendarPlugin);
  pluginEngine.register(schedulePlugin);
  pluginEngine.register(serverMonitorPlugin);
  pluginEngine.register(aiQuotaPlugin);
  pluginEngine.register(hotSearchPlugin);
  pluginEngine.register(newsAggregatorPlugin);
  pluginEngine.register(screepsProgressPlugin);
  pluginEngine.register(screepsResourcesPlugin);
  pluginEngine.register(screepsResourceTrendPlugin);
  pluginEngine.register(screepsCombatPlugin);
  pluginEngine.register(githubActivityPlugin);

  // Auto-discover external drop-in plugins
  const externalDirCandidates = [
    path.resolve(process.cwd(), '../plugins-external'),
    path.resolve(process.cwd(), 'plugins-external'),
    path.resolve(__dirname, '../../../plugins-external'),
    path.resolve(__dirname, '../../../../plugins-external'),
    path.resolve(__dirname, '../../../../../plugins-external'),
  ];
  const externalDir = externalDirCandidates.find((p) => fs.existsSync(p));
  if (externalDir) {
    await pluginEngine.loadExternalPlugins(externalDir);
  }

  await pluginEngine.startAll();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[AuraDeck Server] Listening on http://0.0.0.0:${PORT}`);
    console.log(`[AuraDeck Server] Loaded ${pluginEngine.listPlugins().length} plugins`);
  });
}

bootstrap().catch((err) => {
  console.error('[AuraDeck Server] Fatal startup error:', err);
  process.exit(1);
});
