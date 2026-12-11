#!/usr/bin/env node
/**
 * Load / concurrency / leak check against a running AI MANSION backend (mock agent only,
 * so it costs nothing and needs no provider).
 *
 *   node scripts/release/load-test.mjs --bridge-file <bridge-connection.json>
 *        [--sessions 20] [--messages 5] [--ws-cycles 30] [--pid <backend pid>]
 *
 * Measures: turn latency (p50/p95/max), errors, SQLite persistence of every turn,
 * WebSocket connect/disconnect churn, and the backend's memory before/after (Windows).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { randomBytes } from 'node:crypto';

const args = process.argv.slice(2);
const arg = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const info = JSON.parse(readFileSync(arg('--bridge-file'), 'utf8'));
const SESSIONS = Number(arg('--sessions', 20));
const MESSAGES = Number(arg('--messages', 5));
const WS_CYCLES = Number(arg('--ws-cycles', 30));
const pid = Number(arg('--pid', info.pid));
const H = { Authorization: `Bearer ${info.token}`, 'Content-Type': 'application/json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function memoryOf(processId) {
  const r = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `(Get-Process -Id ${processId} -ErrorAction SilentlyContinue).WorkingSet64`,
    ],
    { encoding: 'utf8', windowsHide: true }
  );
  return Number((r.stdout || '0').trim()) || 0;
}

async function api(method, path, body) {
  const res = await fetch(info.httpUrl + path, {
    method,
    headers: H,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  try {
    return { status: res.status, data: JSON.parse(text) };
  } catch {
    return { status: res.status, data: text };
  }
}

async function runSession(idx, latencies, errors) {
  const created = await api('POST', '/v1/sessions', { characterId: 'mock', title: `load-${idx}` });
  const sessionId = created.data?.session?.id;
  if (!sessionId) {
    errors.push({ idx, step: 'create', status: created.status });
    return null;
  }
  for (let m = 0; m < MESSAGES; m += 1) {
    const t0 = Date.now();
    const sent = await api('POST', `/v1/sessions/${sessionId}/messages`, {
      content: `carga ${idx}/${m}`,
    });
    if (sent.status !== 202) {
      errors.push({ idx, m, step: 'send', status: sent.status, error: sent.data?.error?.code });
      continue;
    }
    // wait for the assistant message to settle
    let done = false;
    for (let i = 0; i < 200 && !done; i += 1) {
      const list = await api('GET', `/v1/sessions/${sessionId}/messages`);
      const msg = (list.data?.messages ?? []).find(x => x.id === sent.data.assistantMessageId);
      done = Boolean(msg && msg.status !== 'streaming');
      if (!done) await sleep(50);
    }
    if (!done) errors.push({ idx, m, step: 'settle_timeout' });
    latencies.push(Date.now() - t0);
  }
  const final = await api('GET', `/v1/sessions/${sessionId}/messages?limit=500`);
  return { sessionId, persisted: final.data?.messages?.length ?? 0 };
}

function wsCycle() {
  return new Promise(resolve => {
    const url = new URL(info.wsUrl);
    const req = httpRequest({
      hostname: url.hostname,
      port: Number(url.port),
      path: url.pathname,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
        'Sec-WebSocket-Version': '13',
        Authorization: `Bearer ${info.token}`,
      },
    });
    req.on('upgrade', (_res, socket) => {
      setTimeout(() => {
        socket.destroy();
        resolve(true);
      }, 30);
    });
    req.on('response', () => resolve(false));
    req.on('error', () => resolve(false));
    req.end();
  });
}

const pct = (arr, p) => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

async function main() {
  const report = { startedAt: new Date().toISOString(), sessions: SESSIONS, messages: MESSAGES };
  report.memoryBeforeMB = Math.round(memoryOf(pid) / 1048576);

  const latencies = [];
  const errors = [];
  const t0 = Date.now();
  const results = await Promise.all(
    Array.from({ length: SESSIONS }, (_, i) => runSession(i, latencies, errors))
  );
  report.durationMs = Date.now() - t0;
  report.turns = latencies.length;
  report.latencyMs = {
    p50: pct(latencies, 50),
    p95: pct(latencies, 95),
    max: Math.max(0, ...latencies),
  };
  report.errors = errors;
  report.allPersisted = results.every(r => r && r.persisted === MESSAGES * 2);

  let wsOk = 0;
  for (let i = 0; i < WS_CYCLES; i += 1) if (await wsCycle()) wsOk += 1;
  await sleep(1500);
  const health = await api('GET', '/v1/health');
  report.ws = { cycles: WS_CYCLES, ok: wsOk, clientsAfter: health.data?.bridgeClients };

  if (global.gc) global.gc();
  await sleep(3000);
  report.memoryAfterMB = Math.round(memoryOf(pid) / 1048576);
  report.ok =
    errors.length === 0 &&
    report.allPersisted &&
    wsOk === WS_CYCLES &&
    report.ws.clientsAfter === 0;
  console.log(JSON.stringify(report, null, 2));
  if (arg('--out')) writeFileSync(arg('--out'), JSON.stringify(report, null, 2));
  process.exitCode = report.ok ? 0 : 1;
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
