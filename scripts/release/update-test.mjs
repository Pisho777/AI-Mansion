#!/usr/bin/env node
/**
 * End-to-end update test A -> B on Windows, fully local:
 *   1. silently installs installer A into a temp folder (per-user NSIS);
 *   2. serves build B (latest.yml + installer + blockmap) on a loopback HTTP feed;
 *   3. launches A with AI_MANSION_UPDATE_FEED pointing at that feed and an isolated
 *      AI_MANSION_USER_DATA, creates a session with a message;
 *   4. check -> download (sha512 verified by electron-updater) -> install through the bridge;
 *   5. waits for B to relaunch, verifies version, data, pre-update backup and journal;
 *   6. quits B and uninstalls, checking that user data survives.
 *
 * Usage:
 *   node scripts/release/update-test.mjs --installer-a <A.exe> --feed-dir <dir with B latest.yml>
 */
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const args = process.argv.slice(2);
const arg = name => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const installerA = resolve(arg('--installer-a') ?? '');
const feedDir = resolve(arg('--feed-dir') ?? '');
const work = mkdtempSync(join(tmpdir(), 'ai-mansion-update-'));
const installDir = join(work, 'app');
const userData = join(work, 'userdata');
const bridgeFile = join(userData, 'bridge-connection.json');
const report = { startedAt: new Date().toISOString(), work, steps: [] };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const step = (name, ok, detail) => {
  report.steps.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${JSON.stringify(detail)}` : ''}`);
  return ok;
};

function readDiscovery(notPid) {
  if (!existsSync(bridgeFile)) return null;
  try {
    const d = JSON.parse(readFileSync(bridgeFile, 'utf8'));
    if (!d.httpUrl || !d.token) return null;
    if (notPid && d.pid === notPid) return null;
    return d;
  } catch {
    return null;
  }
}

async function http(info, method, path, body) {
  try {
    const res = await fetch(info.httpUrl.replace(/\/$/, '') + path, {
      method,
      headers: { Authorization: `Bearer ${info.token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    try {
      return { status: res.status, data: JSON.parse(text) };
    } catch {
      return { status: res.status, data: text };
    }
  } catch (err) {
    return { status: 0, data: { error: err.message } };
  }
}

function isRunning(exePath) {
  const r = spawnSync(
    'powershell',
    ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter \"Name='AI MANSION.exe'\" | Where-Object { $_.ExecutablePath -eq '${exePath}' } | Measure-Object).Count`],
    { encoding: 'utf8', windowsHide: true }
  );
  return Number((r.stdout || '0').trim()) > 0;
}

async function waitFor(fn, ms, every = 500) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await fn();
    if (v) return v;
    await sleep(every);
  }
  return null;
}

function startFeed() {
  const server = createServer((req, res) => {
    const name = decodeURIComponent((req.url ?? '/').split('?')[0].replace(/^\//, ''));
    const file = join(feedDir, basename(name));
    if (!name || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Length': statSync(file).size });
    createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

async function main() {
  if (!existsSync(installerA)) throw new Error(`installer A not found: ${installerA}`);
  if (!existsSync(join(feedDir, 'latest.yml'))) throw new Error(`latest.yml missing in ${feedDir}`);
  report.feedFiles = readdirSync(feedDir);

  // 1. install A
  const inst = spawnSync(installerA, ['/S', `/D=${installDir}`], { windowsHide: true });
  const exe = join(installDir, 'AI MANSION.exe');
  step('install_a', inst.status === 0 && existsSync(exe), { status: inst.status, installDir });

  // 2. feed
  const server = await startFeed();
  const feedUrl = `http://127.0.0.1:${server.address().port}/`;
  report.feedUrl = feedUrl;

  // 3. run A
  const defaultBaselinePid = (() => {
    try {
      return JSON.parse(readFileSync(join(process.env.APPDATA ?? '', 'ai-mansion', 'bridge-connection.json'), 'utf8')).pid;
    } catch {
      return null;
    }
  })();
  const env = { ...process.env, AI_MANSION_USER_DATA: userData, AI_MANSION_UPDATE_FEED: feedUrl };
  const childA = spawn(exe, [], { env, stdio: 'ignore', detached: false });
  const infoA = await waitFor(() => readDiscovery(), 90_000);
  step('a_started', Boolean(infoA));
  if (!infoA) throw new Error('A did not start');
  const sysA = await http(infoA, 'GET', '/v1/system/info');
  step('a_version', sysA.data?.info?.appVersion !== undefined, { version: sysA.data?.info?.appVersion });
  report.versionA = sysA.data?.info?.appVersion;

  const created = await http(infoA, 'POST', '/v1/sessions', { characterId: 'mock', title: 'antes da atualização' });
  const sessionId = created.data?.session?.id ?? created.data?.id;
  await http(infoA, 'POST', `/v1/sessions/${sessionId}/messages`, { content: 'mensagem criada na versão A' });
  const msgsA = await waitFor(async () => {
    const r = await http(infoA, 'GET', `/v1/sessions/${sessionId}/messages`);
    return (r.data?.messages?.length ?? 0) >= 2 ? r.data.messages : null;
  }, 20_000);
  step('a_session_with_messages', Boolean(msgsA), { sessionId, count: msgsA?.length });

  // 4. check / download / install
  const check = await http(infoA, 'POST', '/v1/system/update/check');
  step('update_available', check.data?.status?.phase === 'available', {
    phase: check.data?.status?.phase,
    available: check.data?.status?.available?.version,
    error: check.data?.status?.error,
  });
  await http(infoA, 'POST', '/v1/system/update/download');
  const downloaded = await waitFor(async () => {
    const s = await http(infoA, 'GET', '/v1/system/update');
    const phase = s.data?.status?.phase;
    if (phase === 'error') return { phase, error: s.data?.status?.error };
    return phase === 'downloaded' ? { phase } : null;
  }, 180_000, 1000);
  step('update_downloaded_and_verified', downloaded?.phase === 'downloaded', downloaded);
  report.versionB = check.data?.status?.available?.version;

  const install = await http(infoA, 'POST', '/v1/system/update/install', { force: false });
  step('install_started', install.status === 202, { status: install.status, result: install.data?.result });

  const aExited = await Promise.race([
    new Promise(r => childA.once('exit', code => r({ code }))),
    sleep(60_000).then(() => null),
  ]);
  step('a_exited_for_update', Boolean(aExited), aExited);

  // 5. The installer relaunches the app (forceRunAfter). That relaunch comes from the
  //    installer/shell, so the test-only AI_MANSION_USER_DATA override is not inherited and
  //    the relaunched app opens the default profile. Detect it there, confirm the version,
  //    close it, then reopen the updated install with the isolated profile for data checks.
  const defaultDiscovery = join(process.env.APPDATA ?? '', 'ai-mansion', 'bridge-connection.json');
  const relaunched = await waitFor(async () => {
    for (const file of [bridgeFile, defaultDiscovery]) {
      if (!existsSync(file)) continue;
      try {
        const d = JSON.parse(readFileSync(file, 'utf8'));
        if (d.pid === infoA.pid || d.pid === defaultBaselinePid) continue;
        const s = await http(d, 'GET', '/v1/system/info');
        if (s.status === 200) return { d, info: s.data.info, file };
      } catch {
        /* not ready */
      }
    }
    return null;
  }, 240_000, 1000);
  step('installer_relaunched_app', Boolean(relaunched), {
    version: relaunched?.info?.appVersion,
    profile: relaunched?.info?.userData,
  });
  report.versionB = check.data?.status?.available?.version;
  if (relaunched) {
    await http(relaunched.d, 'POST', '/v1/system/quit');
    await waitFor(() => (isRunning(exe) ? null : true), 30_000);
  }

  const childB = spawn(exe, [], { env, stdio: 'ignore' });
  const infoB = await waitFor(async () => {
    const d = readDiscovery(infoA.pid);
    if (!d || d.pid === relaunched?.d?.pid) return null;
    const s = await http(d, 'GET', '/v1/system/info');
    return s.status === 200 ? { d, info: s.data.info } : null;
  }, 90_000, 1000);
  step('b_started_on_same_profile', Boolean(infoB), { version: infoB?.info?.appVersion });
  if (infoB) {
    step('b_version_is_newer', infoB.info.appVersion === report.versionB, {
      from: report.versionA,
      to: infoB.info.appVersion,
    });
    const msgsB = await http(infoB.d, 'GET', `/v1/sessions/${sessionId}/messages`);
    step('data_preserved_after_update', (msgsB.data?.messages?.length ?? 0) >= 2, {
      count: msgsB.data?.messages?.length,
    });
    const upd = await http(infoB.d, 'GET', '/v1/system/update');
    step('journal_marks_success', upd.data?.status?.lastUpdate?.outcome === 'succeeded', upd.data?.status?.lastUpdate);
    const backups = await http(infoB.d, 'GET', '/v1/system/backups');
    step('pre_update_backup_exists', (backups.data?.backups ?? []).some(b => b.kind === 'pre-update'), {
      kinds: (backups.data?.backups ?? []).map(b => b.kind),
    });
    await http(infoB.d, 'POST', '/v1/system/quit');
  }
  await Promise.race([new Promise(r => childB.once('exit', r)), sleep(30_000)]);
  await waitFor(() => (isRunning(exe) ? null : true), 30_000);
  server.close();

  // 6. uninstall, data stays
  const uninst = join(installDir, 'Uninstall AI MANSION.exe');
  if (existsSync(uninst)) {
    spawnSync(uninst, ['/S'], { windowsHide: true });
    await waitFor(() => !existsSync(exe), 30_000);
  }
  step('uninstalled_and_user_data_kept', !existsSync(exe) && existsSync(join(userData, 'data', 'ai-mansion.sqlite')));

  report.ok = report.steps.every(s => s.ok);
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(work, 'update-report.json'), JSON.stringify(report, null, 2));
  console.log(`\nUPDATE TEST ${report.ok ? 'OK' : 'FAILED'} — report: ${join(work, 'update-report.json')}`);
  process.exitCode = report.ok ? 0 : 1;
}

main().catch(err => {
  step('fatal', false, { error: err.message });
  writeFileSync(join(work, 'update-report.json'), JSON.stringify(report, null, 2));
  process.exitCode = 1;
});
