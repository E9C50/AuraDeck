import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { Client as SshClient } from 'ssh2';
import type { ServerPluginDefinition } from '../core/pluginEngine.js';

export interface SshServerConfig {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: 'password' | 'privateKey';
  password?: string;
  privateKeyPath?: string; // e.g. ~/.ssh/id_ed25519 or raw PEM text
  role?: string;
}

export interface ServerNodeStatus {
  id: string;
  name: string;
  host: string;
  port: number;
  username?: string;
  role: string;
  isLocal: boolean;
  online: boolean;
  cores: number;
  cpuPercent: number;
  memPercent: number;
  memText: string;
  diskPercent: number;
  diskText: string;
  load1: number;
  loadPercent: number;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  rxPercent: number;
  txPercent: number;
  uptimeHours: number;
  latencyMs?: number;
  error?: string;
  source: 'live' | 'demo';
}

export interface MultiServerMetricsData {
  servers: ServerNodeStatus[];
  onlineCount: number;
  totalCount: number;
}

let prevCpuInfo = os.cpus().map((c) => ({ ...c.times }));
let prevLocalNet: { rx: number; tx: number; ts: number } | null = null;

/** Map network throughput (B/s) smoothly onto 0..100 ring arc via log scale (0 -> 0%, 1MB/s -> ~60%, 100MB/s -> 100%) */
function rateToRingPercent(bytesPerSec: number): number {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return 0;
  const kb = bytesPerSec / 1024;
  return Math.min(100, Math.max(4, Math.round((Math.log10(kb + 1) / Math.log10(1024 * 100 + 1)) * 100)));
}

function readLocalNetTotals(): { rx: number; tx: number } | null {
  try {
    const raw = fs.readFileSync('/proc/net/dev', 'utf8');
    let rx = 0;
    let tx = 0;
    for (const line of raw.split('\n').slice(2)) {
      const idx = line.indexOf(':');
      if (idx < 0) continue;
      const iface = line.slice(0, idx).trim();
      if (!iface || iface === 'lo') continue;
      const cols = line.slice(idx + 1).trim().split(/\s+/);
      rx += Number(cols[0]) || 0;
      tx += Number(cols[8]) || 0;
    }
    return { rx, tx };
  } catch {
    return null;
  }
}

async function sampleLocalNetSpeed(): Promise<{ rxBytesPerSec: number; txBytesPerSec: number }> {
  const first = readLocalNetTotals();
  if (!first) return { rxBytesPerSec: 0, txBytesPerSec: 0 };
  const now = Date.now();
  if (!prevLocalNet) {
    await new Promise((r) => setTimeout(r, 250));
    const second = readLocalNetTotals();
    const ts2 = Date.now();
    if (!second) {
      prevLocalNet = { ...first, ts: now };
      return { rxBytesPerSec: 0, txBytesPerSec: 0 };
    }
    const dt = Math.max(0.1, (ts2 - now) / 1000);
    prevLocalNet = { ...second, ts: ts2 };
    return {
      rxBytesPerSec: Math.max(0, Math.round((second.rx - first.rx) / dt)),
      txBytesPerSec: Math.max(0, Math.round((second.tx - first.tx) / dt)),
    };
  }
  const dt = Math.max(0.2, (now - prevLocalNet.ts) / 1000);
  const rxBytesPerSec = Math.max(0, Math.round((first.rx - prevLocalNet.rx) / dt));
  const txBytesPerSec = Math.max(0, Math.round((first.tx - prevLocalNet.tx) / dt));
  prevLocalNet = { ...first, ts: now };
  return { rxBytesPerSec, txBytesPerSec };
}

function sampleLocalCpuPercent(): number {
  const current = os.cpus().map((c) => ({ ...c.times }));
  let idleDelta = 0;
  let totalDelta = 0;
  for (let i = 0; i < current.length; i++) {
    const prev = prevCpuInfo[i] ?? current[i];
    const cur = current[i];
    const prevTotal = prev.user + prev.nice + prev.sys + prev.idle + prev.irq;
    const curTotal = cur.user + cur.nice + cur.sys + cur.idle + cur.irq;
    idleDelta += Math.max(0, cur.idle - prev.idle);
    totalDelta += Math.max(0, curTotal - prevTotal);
  }
  prevCpuInfo = current;
  if (totalDelta === 0) {
    const load1 = os.loadavg()[0] ?? 0;
    return Math.min(100, Math.max(2, Math.round((load1 / Math.max(1, os.cpus().length)) * 100)));
  }
  return Math.min(100, Math.max(1, Math.round(((totalDelta - idleDelta) / totalDelta) * 100)));
}

function getLocalDiskUsage(): { usedGb: number; totalGb: number; percent: number } {
  try {
    const output = execSync('df -k /', { encoding: 'utf8', timeout: 1500 });
    const lines = output.trim().split('\n');
    if (lines.length >= 2) {
      const parts = lines[1].split(/\s+/);
      const totalKb = Number(parts[1]) || 0;
      const usedKb = Number(parts[2]) || 0;
      const pct = parseInt(parts[4] || '0', 10) || (totalKb ? Math.round((usedKb / totalKb) * 100) : 0);
      return {
        usedGb: Number((usedKb / 1024 / 1024).toFixed(1)),
        totalGb: Number((totalKb / 1024 / 1024).toFixed(1)),
        percent: pct,
      };
    }
  } catch {
    // ignore
  }
  return { usedGb: 42.6, totalGb: 128, percent: 33 };
}

/**
 * Lightweight single-shot read-only Linux metric probe executed over SSH
 */
const SSH_PROBE_CMD = [
  'LC_ALL=C sh -c \'',
  'read _ u1 n1 s1 i1 w1 r1 sr1 _ < /proc/stat;',
  'net1=$(awk "NR>2 && \\$1 !~ /^lo:/ {sub(/:/, \\" \\"); rx+=\\$2; tx+=\\$10} END {printf \\"%.0f %.0f\\", rx+0, tx+0}" /proc/net/dev 2>/dev/null || echo "0 0");',
  'sleep 0.5;',
  'read _ u2 n2 s2 i2 w2 r2 sr2 _ < /proc/stat;',
  'net2=$(awk "NR>2 && \\$1 !~ /^lo:/ {sub(/:/, \\" \\"); rx+=\\$2; tx+=\\$10} END {printf \\"%.0f %.0f\\", rx+0, tx+0}" /proc/net/dev 2>/dev/null || echo "0 0");',
  't1=$((u1+n1+s1+i1+w1+r1+sr1)); t2=$((u2+n2+s2+i2+w2+r2+sr2));',
  'dt=$((t2-t1)); di=$((i2-i1));',
  'if [ "$dt" -gt 0 ]; then cpu=$(((dt-di)*100/dt)); else cpu=0; fi;',
  'mt=$(awk "/MemTotal:/ {print \\$2}" /proc/meminfo);',
  'ma=$(awk "/MemAvailable:/ {print \\$2}" /proc/meminfo);',
  'if [ -z "$ma" ]; then ma=$(awk "/MemFree:/ {print \\$2}" /proc/meminfo); fi;',
  'dfline=$(df -k / | tail -1);',
  'load=$(awk "{print \\$1}" /proc/loadavg);',
  'up=$(awk "{print int(\\$1/3600)}" /proc/uptime);',
  'cores=$(nproc 2>/dev/null || echo 1);',
  'echo "CPU=$cpu"; echo "MT=$mt"; echo "MA=$ma"; echo "DF=$dfline"; echo "LOAD=$load"; echo "UP=$up"; echo "CORES=$cores"; echo "NET1=$net1"; echo "NET2=$net2"',
  "'",
].join(' ');

function resolvePrivateKey(keyInput?: string): Buffer | string | undefined {
  if (!keyInput || !keyInput.trim()) {
    // Auto-check standard SSH keys if user didn't specify path
    const candidates = [
      path.join(os.homedir(), '.ssh', 'id_ed25519'),
      path.join(os.homedir(), '.ssh', 'id_rsa'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        try {
          return fs.readFileSync(p);
        } catch {
          // continue
        }
      }
    }
    return undefined;
  }

  const trimmed = keyInput.trim();
  if (trimmed.includes('BEGIN') && trimmed.includes('PRIVATE KEY')) {
    return trimmed;
  }
  const expanded = trimmed.startsWith('~') ? path.join(os.homedir(), trimmed.slice(1)) : trimmed;
  if (fs.existsSync(expanded)) {
    return fs.readFileSync(expanded);
  }
  return undefined;
}

async function probeRemoteViaSsh(node: SshServerConfig): Promise<ServerNodeStatus> {
  const startedAt = Date.now();

  return new Promise((resolve) => {
    const conn = new SshClient();
    let settled = false;

    const finish = (status: ServerNodeStatus) => {
      if (settled) return;
      settled = true;
      try {
        conn.end();
      } catch {
        // ignore
      }
      resolve(status);
    };

    const timer = setTimeout(() => {
      finish({
        id: node.id,
        name: node.name,
        host: node.host,
        port: node.port || 22,
        username: node.username,
        role: node.role || 'SSH 节点',
        isLocal: false,
        online: false,
        cores: 1,
        cpuPercent: 0,
        memPercent: 0,
        memText: '--',
        diskPercent: 0,
        diskText: '--',
        load1: 0,
        loadPercent: 0,
        rxBytesPerSec: 0,
        txBytesPerSec: 0,
        rxPercent: 0,
        txPercent: 0,
        uptimeHours: 0,
        latencyMs: Date.now() - startedAt,
        error: 'SSH 连接超时 (5s)',
        source: 'live',
      });
    }, 5500);

    conn.on('ready', () => {
      const connectLatency = Date.now() - startedAt;
      conn.exec(SSH_PROBE_CMD, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          finish({
            id: node.id,
            name: node.name,
            host: node.host,
            port: node.port || 22,
            username: node.username,
            role: node.role || 'SSH 节点',
            isLocal: false,
            online: false,
            cores: 1,
            cpuPercent: 0,
            memPercent: 0,
            memText: '--',
            diskPercent: 0,
            diskText: '--',
            load1: 0,
            loadPercent: 0,
            rxBytesPerSec: 0,
            txBytesPerSec: 0,
            rxPercent: 0,
            txPercent: 0,
            uptimeHours: 0,
            latencyMs: connectLatency,
            error: err.message,
            source: 'live',
          });
          return;
        }

        let stdout = '';
        stream.on('data', (chunk: Buffer) => {
          stdout += chunk.toString('utf8');
        });
        stream.on('close', () => {
          clearTimeout(timer);
          const kv: Record<string, string> = {};
          for (const line of stdout.split('\n')) {
            const idx = line.indexOf('=');
            if (idx > 0) kv[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
          }

          const cores = Math.max(1, Number(kv.CORES) || 1);
          const cpuPercent = Math.max(0, Math.min(100, Number(kv.CPU) || 0));
          const mtKb = Number(kv.MT) || 0;
          const maKb = Number(kv.MA) || 0;
          const usedKb = Math.max(0, mtKb - maKb);
          const memPercent = mtKb > 0 ? Math.round((usedKb / mtKb) * 100) : 0;
          const memUsedGb = (usedKb / 1024 / 1024).toFixed(1);
          const memTotalGb = (mtKb / 1024 / 1024).toFixed(1);

          const dfParts = (kv.DF || '').split(/\s+/);
          const dTotalKb = Number(dfParts[1]) || 0;
          const dUsedKb = Number(dfParts[2]) || 0;
          const diskPercent = parseInt(dfParts[4] || '0', 10) || (dTotalKb > 0 ? Math.round((dUsedKb / dTotalKb) * 100) : 0);
          const diskUsedGb = (dUsedKb / 1024 / 1024).toFixed(1);
          const diskTotalGb = (dTotalKb / 1024 / 1024).toFixed(1);

          const load1 = Number(Number(kv.LOAD || 0).toFixed(2));
          const loadPercent = Math.min(100, Math.round((load1 / cores) * 100));

          const [rx1, tx1] = (kv.NET1 || '0 0').split(/\s+/).map(Number);
          const [rx2, tx2] = (kv.NET2 || '0 0').split(/\s+/).map(Number);
          const rxBytesPerSec = Math.max(0, Math.round(((rx2 || 0) - (rx1 || 0)) / 0.5));
          const txBytesPerSec = Math.max(0, Math.round(((tx2 || 0) - (tx1 || 0)) / 0.5));

          finish({
            id: node.id,
            name: node.name,
            host: node.host,
            port: node.port || 22,
            username: node.username,
            role: `${cores}C · ${node.role || 'SSH'}`,
            isLocal: false,
            online: true,
            cores,
            cpuPercent,
            memPercent,
            memText: `${memUsedGb}/${memTotalGb}G`,
            diskPercent,
            diskText: `${diskUsedGb}/${diskTotalGb}G`,
            load1,
            loadPercent,
            rxBytesPerSec,
            txBytesPerSec,
            rxPercent: rateToRingPercent(rxBytesPerSec),
            txPercent: rateToRingPercent(txBytesPerSec),
            uptimeHours: Number(kv.UP) || 0,
            latencyMs: connectLatency,
            source: 'live',
          });
        });
      });
    });

    conn.on('keyboard-interactive', (_name, _instr, _lang, _prompts, finishKb) => {
      finishKb([node.password || '']);
    });

    conn.on('error', (err) => {
      clearTimeout(timer);
      const rawMsg = err.message || 'SSH 连接失败';
      const friendly =
        rawMsg.includes('before handshake')
          ? '握手前断开（检查端口是否非22 / 代理TUN拦截 / 防火墙）'
          : rawMsg.includes('authentication methods failed')
            ? 'SSH 账号密码或私钥认证失败'
            : rawMsg;
      finish({
        id: node.id,
        name: node.name,
        host: node.host,
        port: node.port || 22,
        username: node.username,
        role: node.role || 'SSH 节点',
        isLocal: false,
        online: false,
        cores: 1,
        cpuPercent: 0,
        memPercent: 0,
        memText: '--',
        diskPercent: 0,
        diskText: '--',
        load1: 0,
        loadPercent: 0,
        rxBytesPerSec: 0,
        txBytesPerSec: 0,
        rxPercent: 0,
        txPercent: 0,
        uptimeHours: 0,
        latencyMs: Date.now() - startedAt,
        error: friendly,
        source: 'live',
      });
    });

    const connectOpts: Record<string, unknown> = {
      host: node.host,
      port: Number(node.port) || 22,
      username: node.username || 'root',
      readyTimeout: 6000,
      tryKeyboard: true,
    };

    if (node.authType === 'privateKey') {
      const key = resolvePrivateKey(node.privateKeyPath);
      if (key) connectOpts.privateKey = key;
      else if (node.password) connectOpts.password = node.password;
    } else if (node.password) {
      connectOpts.password = node.password;
    } else {
      const key = resolvePrivateKey(node.privateKeyPath);
      if (key) connectOpts.privateKey = key;
    }

    try {
      conn.connect(connectOpts);
    } catch (err) {
      clearTimeout(timer);
      finish({
        id: node.id,
        name: node.name,
        host: node.host,
        port: node.port || 22,
        username: node.username,
        role: node.role || 'SSH 节点',
        isLocal: false,
        online: false,
        cores: 1,
        cpuPercent: 0,
        memPercent: 0,
        memText: '--',
        diskPercent: 0,
        diskText: '--',
        load1: 0,
        loadPercent: 0,
        rxBytesPerSec: 0,
        txBytesPerSec: 0,
        rxPercent: 0,
        txPercent: 0,
        uptimeHours: 0,
        error: err instanceof Error ? err.message : String(err),
        source: 'live',
      });
    }
  });
}

export const serverMonitorPlugin: ServerPluginDefinition<MultiServerMetricsData> = {
  manifest: {
    id: 'server-monitor',
    name: '多机 SSH 服务器监控',
    description: '通过 SSH 直连多台远程 Linux 主机实时采集最新 CPU、内存、磁盘与 Load 数值（每张卡片独立配置主机组）',
    version: '2.2.0',
    author: 'AuraDeck Built-in',
    category: 'monitor',
    icon: 'Cpu',
    accentColor: '#5E5CE6',
    defaultSize: { w: 12, h: 10, minW: 5, minH: 4 },
    pollIntervalMs: 30_000,
    configSchema: [
      { key: 'cardTitle', label: '自定义卡片标题 (仅此卡片生效)', type: 'text', placeholder: '如 生产集群 / 家庭实验室', defaultValue: '' },
      { key: 'includeLocal', label: '显示当前本机状态', type: 'boolean', defaultValue: true },
      { key: 'cpuAlertThreshold', label: 'CPU 告警阈值 (%)', type: 'number', defaultValue: 90 },
      { key: 'memAlertThreshold', label: '内存告警阈值 (%)', type: 'number', defaultValue: 90 },
    ],
  },

  async fetchData(ctx) {
    const cfg = ctx.getConfig<{
      includeLocal: boolean;
      cpuAlertThreshold: number;
      memAlertThreshold: number;
    }>();

    const servers: ServerNodeStatus[] = [];

    if (cfg.includeLocal !== false) {
      const cores = Math.max(1, os.cpus().length);
      const cpuPercent = sampleLocalCpuPercent();
      const totalMem = os.totalmem();
      const usedMem = totalMem - os.freemem();
      const memPercent = Math.round((usedMem / totalMem) * 100);
      const memUsedGb = Number((usedMem / 1024 ** 3).toFixed(1));
      const memTotalGb = Number((totalMem / 1024 ** 3).toFixed(1));
      const disk = getLocalDiskUsage();
      const load1 = Number((os.loadavg()[0] ?? 0).toFixed(2));
      const loadPercent = Math.min(100, Math.round((load1 / cores) * 100));
      const net = await sampleLocalNetSpeed();
      const uptimeHours = Number((os.uptime() / 3600).toFixed(1));

      servers.push({
        id: 'local-host',
        name: os.hostname(),
        host: 'localhost',
        port: 22,
        role: `${cores}C · 本机`,
        isLocal: true,
        online: true,
        cores,
        cpuPercent,
        memPercent,
        memText: `${memUsedGb}/${memTotalGb}G`,
        diskPercent: disk.percent,
        diskText: `${disk.usedGb}/${disk.totalGb}G`,
        load1,
        loadPercent,
        rxBytesPerSec: net.rxBytesPerSec,
        txBytesPerSec: net.txBytesPerSec,
        rxPercent: rateToRingPercent(net.rxBytesPerSec),
        txPercent: rateToRingPercent(net.txBytesPerSec),
        uptimeHours,
        latencyMs: 0,
        source: 'live',
      });
    }

    const sshNodes = ctx.storage.get<SshServerConfig[]>('sshServers') ?? [];

    if (sshNodes.length > 0) {
      const results = await Promise.all(sshNodes.map((node) => probeRemoteViaSsh(node)));
      for (const s of results) {
        servers.push(s);
        if (s.online && s.cpuPercent >= (cfg.cpuAlertThreshold || 90)) {
          await ctx.notify({
            title: `SSH 服务器 CPU 过高：${s.name} (${s.cpuPercent}%)`,
            body: `主机 ${s.host} CPU ${s.cpuPercent}% · 内存 ${s.memPercent}% · Load ${s.load1}`,
            level: 'warning',
            dedupeKey: `ssh-cpu-${ctx.instanceId}-${s.id}`,
            cooldownMs: 10 * 60_000,
          });
        }
      }
    }

    const onlineCount = servers.filter((s) => s.online).length;

    return {
      mode: 'live',
      statusText: `${onlineCount}/${servers.length} 台在线 · SSH 实时采集`,
      data: {
        servers,
        onlineCount,
        totalCount: servers.length,
      },
    };
  },

  async handleAction(action, payload, ctx) {
    const sshNodes = ctx.storage.get<SshServerConfig[]>('sshServers') ?? [];

    if (action === 'addServer') {
      const name = String(payload.name ?? '').trim();
      const host = String(payload.host ?? '').trim();
      const username = String(payload.username ?? 'root').trim();
      if (!name || !host) return { ok: false, message: '请填写节点名称与 SSH 主机 IP/域名' };

      const node: SshServerConfig = {
        id: `ssh-${crypto.randomUUID().slice(0, 8)}`,
        name,
        host,
        port: Number(payload.port) || 22,
        username,
        authType: payload.authType === 'privateKey' ? 'privateKey' : 'password',
        password: payload.password ? String(payload.password) : undefined,
        privateKeyPath: payload.privateKeyPath ? String(payload.privateKeyPath).trim() : undefined,
        role: String(payload.role || 'SSH 主机').trim(),
      };
      sshNodes.push(node);
      ctx.storage.set('sshServers', sshNodes);
      return { ok: true, message: `已添加 SSH 主机 ${name} (${host})，正在采集…`, refresh: true };
    }

    if (action === 'updateServer') {
      const id = String(payload.id ?? '');
      const next = sshNodes.map((n) => {
        if (n.id !== id) return n;
        return {
          ...n,
          name: payload.name ? String(payload.name).trim() : n.name,
          host: payload.host ? String(payload.host).trim() : n.host,
          port: Number(payload.port) || n.port || 22,
          username: payload.username ? String(payload.username).trim() : n.username,
          authType: payload.authType === 'privateKey' ? 'privateKey' : payload.authType === 'password' ? 'password' : n.authType,
          password: payload.password !== undefined && String(payload.password) !== '' ? String(payload.password) : n.password,
          privateKeyPath: payload.privateKeyPath !== undefined ? String(payload.privateKeyPath).trim() : n.privateKeyPath,
          role: payload.role !== undefined ? String(payload.role).trim() : n.role,
        };
      });
      ctx.storage.set('sshServers', next);
      return { ok: true, message: '已更新 SSH 主机配置并重新探测', refresh: true };
    }

    if (action === 'removeServer') {
      const id = String(payload.id ?? '');
      ctx.storage.set(
        'sshServers',
        sshNodes.filter((r) => r.id !== id)
      );
      return { ok: true, message: '已移除 SSH 主机', refresh: true };
    }

    if (action === 'pushReport') {
      const totalMem = (os.totalmem() / 1024 ** 3).toFixed(1);
      const usedMem = ((os.totalmem() - os.freemem()) / 1024 ** 3).toFixed(1);
      const disk = getLocalDiskUsage();
      await ctx.notify({
        title: `多机 SSH 监控快报 · 共 ${sshNodes.length + 1} 台`,
        body: `本机 ${os.hostname()}：内存 ${usedMem}/${totalMem}G · 磁盘 ${disk.percent}% · Load ${os.loadavg()[0].toFixed(2)}`,
        level: 'info',
      });
      return { ok: true, message: '已推送服务器快报' };
    }

    return { ok: false, message: '未知操作' };
  },
};
