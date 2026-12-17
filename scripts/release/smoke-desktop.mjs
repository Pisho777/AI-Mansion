#!/usr/bin/env node
/**
 * Desktop smoke test — launches a real AI MANSION build and verifies:
 *   1. backend starts and writes the bridge discovery file
 *   2. /v1/health answers with the token
 *   3. the Godot client connects to the bridge (bridgeClients >= 1)
 *   4. a session + message round-trip with the mock agent persists in SQLite
 *   5. graceful shutdown leaves no ai-mansion-godot.exe / app processes behind
 *
 * Usage:
 *   node scripts/release/smoke-desktop.mjs --exe "<path to AI MANSION.exe>" [--user-data <dir>] [--keep-data]
 *   node scripts/release/smoke-desktop.mjs --dev            (electron dist/main/index.js --godot)
 *
 * Writes a JSON report to <user-data>/smoke-report.json and prints it.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const arg = name => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const has = name => args.includes(name);

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const userData = resolve(arg('--user-data') ?? mkdtempSync(join(tmpdir(), 'ai-mansion-smoke-')));
const bridgeFile = join(userData, 'bridge-connection.json');
const timeoutMs = Number(arg('--timeout') ?? 90_000);
const report = { startedAt: new Date().toISOString(), userData, steps: [] };
const step = (name, ok, detail) => {
  report.steps.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${JSON.stringify(detail)}` : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function listProcs(imageName) {
  const r = spawnSync('tasklist', ['/FI', `IMAGENAME eq ${imageName}`, '/FO', 'CSV', '/NH'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return (r.stdout || '')
    .split(/\r?\n/)
    .filter(l => l.startsWith('"'))
    .map(l => Number(l.split('","')[1]));
}

async function http(info, method, path, body) {
  const res = await fetch(info.httpUrl.replace(/\/$/, '') + path, {
    method,
    headers: {
      Authorization: `Bearer ${info.token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function main() {
  let command;
  let cmdArgs;
  if (has('--dev')) {
    command = join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
    cmdArgs = [join(root, 'dist', 'main', 'index.js'), '--godot'];
  } else {
    command = resolve(arg('--exe') ?? join(root, 'release', 'win-unpacked', 'AI MANSION.exe'));
    cmdArgs = [];
  }
  if (!existsSync(command)) throw new Error(`executable not found: ${command}`);
  report.executable = command;

  const godotBaseline = new Set(listProcs('ai-mansion-godot.exe'));
  const child = spawn(command, cmdArgs, {
    env: {
      ...process.env,
      AI_MANSION_USER_DATA: userData,
      // Godot saves pets and position under %APPDATA%: never in the real user's folder.
      APPDATA: join(userData, 'appdata'),
      ELECTRON_ENABLE_LOGGING: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: false,
  });
  let output = '';
  child.stdout.on('data', d => (output += d.toString()));
  child.stderr.on('data', d => (output += d.toString()));
  const t0 = Date.now();

  // 1. discovery file
  let info = null;
  while (Date.now() - t0 < timeoutMs && !info) {
    if (child.exitCode !== null) break;
    if (existsSync(bridgeFile)) {
      try {
        const parsed = JSON.parse(readFileSync(bridgeFile, 'utf8'));
        if (parsed.httpUrl && parsed.token) info = parsed;
      } catch {
        /* partial write */
      }
    }
    if (!info) await sleep(250);
  }
  step('backend_started_and_discovery_written', Boolean(info), {
    ms: Date.now() - t0,
    exitCode: child.exitCode,
  });
  if (!info) throw new Error('backend did not start');

  // 2. health
  const health = await http(info, 'GET', '/v1/health');
  step('bridge_health', health.status === 200 && health.data?.ok === true, {
    status: health.status,
    connectedAgents: health.data?.connectedAgents,
  });

  // 3. Godot client connected
  let clients = 0;
  const tGodot = Date.now();
  if (!has('--no-godot')) {
    while (Date.now() - tGodot < timeoutMs) {
      const h = await http(info, 'GET', '/v1/health');
      clients = h.data?.bridgeClients ?? 0;
      if (clients > 0) break;
      await sleep(500);
    }
    const godotPids = listProcs('ai-mansion-godot.exe').filter(p => !godotBaseline.has(p));
    step('godot_client_connected', clients > 0, {
      bridgeClients: clients,
      ms: Date.now() - tGodot,
      godotPids,
    });
  }

  // 4. session + message persistence through the bridge (mock agent)
  const created = await http(info, 'POST', '/v1/sessions', {
    characterId: 'mock',
    title: 'smoke-test',
  });
  const sessionId = created.data?.session?.id ?? created.data?.id ?? created.data?.sessionId;
  step('session_created', created.status < 300 && Boolean(sessionId), {
    status: created.status,
    sessionId,
  });
  if (sessionId) {
    const sent = await http(info, 'POST', `/v1/sessions/${sessionId}/messages`, {
      content: 'Olá da verificação automática',
    });
    step('message_accepted', sent.status < 300, { status: sent.status });
    let messages = [];
    const tMsg = Date.now();
    while (Date.now() - tMsg < 20_000) {
      const list = await http(info, 'GET', `/v1/sessions/${sessionId}/messages`);
      messages = list.data?.messages ?? [];
      if (messages.some(m => m.role === 'assistant' || m.sender === 'agent')) break;
      await sleep(500);
    }
    step('assistant_reply_persisted', messages.length >= 2, { count: messages.length });
    report.sessionId = sessionId;
  }

  // 5. graceful shutdown: close Godot through the supervisor path (app quits on clean exit)
  const tStop = Date.now();
  const info2 = await http(info, 'GET', '/v1/system/info');
  report.systemInfo = info2.data?.info;
  const quit = await http(info, 'POST', '/v1/system/quit');
  step('quit_requested', quit.status === 202, { status: quit.status });
  const exited = await Promise.race([
    new Promise(r => child.once('exit', code => r({ code }))),
    sleep(20_000).then(() => null),
  ]);
  if (!exited) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
  }
  await sleep(1500);
  const leftovers = listProcs('ai-mansion-godot.exe').filter(p => !godotBaseline.has(p));
  step('graceful_shutdown', Boolean(exited), { ms: Date.now() - tStop, exit: exited });
  step('no_orphan_godot_processes', leftovers.length === 0, { leftovers });
  for (const pid of leftovers) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
  }

  report.ok = report.steps.every(s => s.ok);
  report.finishedAt = new Date().toISOString();
  report.outputTail = output.split(/\r?\n/).slice(-40);
  writeFileSync(join(userData, 'smoke-report.json'), JSON.stringify(report, null, 2));
  console.log(`\nSMOKE ${report.ok ? 'OK' : 'FAILED'} — report: ${join(userData, 'smoke-report.json')}`);
  process.exitCode = report.ok ? 0 : 1;
}

main().catch(err => {
  step('fatal', false, { error: err.message });
  report.ok = false;
  try {
    writeFileSync(join(userData, 'smoke-report.json'), JSON.stringify(report, null, 2));
  } catch {
    /* ignore */
  }
  process.exitCode = 1;
});
