/**
 * Diagnostic Script: Real Electron UtilityProcess & DPAPI safeStorage Validation
 * Runs under real Electron runtime (not Node/Vitest mocks).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { app, safeStorage } = require('electron');

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@shared/')) {
    return origResolve.call(
      this,
      path.join(process.cwd(), 'dist', 'shared', request.slice(8)),
      parent,
      isMain,
      options
    );
  }
  return origResolve.call(this, request, parent, isMain, options);
};

const { SecretsManager } = require('../../dist/main/security/secrets-manager.js');
const { AdapterHost } = require('../../dist/main/adapter-host.js');
const MockAdapter = require('../../dist/main/adapters/mock-adapter.js').default;

app.whenReady().then(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-mansion-electron-rt-'));
  try {
    // 1. Validate real Electron safeStorage / DPAPI
    const available = safeStorage.isEncryptionAvailable();
    console.log('DPAPI_AVAILABLE:', available);
    if (!available) {
      throw new Error('safeStorage.isEncryptionAvailable() returned false');
    }

    const secrets = new SecretsManager({ userDataPath: tmpDir });
    await secrets.store('rt_test_key', 'real-dpapi-secret-2026');
    const encRaw = fs.readFileSync(path.join(tmpDir, 'secrets', 'rt_test_key.enc'), 'utf-8');
    if (encRaw.includes('real-dpapi-secret-2026')) {
      throw new Error('Secret was stored in plaintext on disk!');
    }
    secrets.clearCache();
    const decrypted = await secrets.retrieve('rt_test_key');
    if (decrypted !== 'real-dpapi-secret-2026') {
      throw new Error(`Decrypted mismatch: ${decrypted}`);
    }
    await secrets.delete('rt_test_key');
    console.log('DPAPI_SECRETS_OK: true');

    // 2. Validate real Electron UtilityProcess via AdapterHost
    const host = new AdapterHost({
      adapterId: 'mock',
      name: 'Mock Agent',
      capabilities: new MockAdapter().capabilities,
      workerPath: path.join(process.cwd(), 'dist', 'main', 'adapter-worker.js'),
    });

    await host.initialize({
      id: 'mock',
      name: 'Mock Agent',
      enabled: true,
      mock: { latencyMs: 5 },
    });
    const health = await host.healthCheck();
    console.log('UTILITY_PROCESS_HEALTH:', JSON.stringify(health));
    if (!health.healthy) {
      throw new Error('UtilityProcess AdapterHost healthCheck failed');
    }

    const sid = await host.createSession({
      sessionId: 'electron-rt-sess-1',
      characterId: 'electron-rt-char-1',
    });
    const stream = await host.sendMessage(sid, 'Hello real UtilityProcess');
    const types = [];
    for await (const ev of stream) {
      types.push(ev.type);
    }
    console.log('UTILITY_PROCESS_EVENTS:', JSON.stringify(types));
    if (!types.includes('message_complete') || !types.includes('turn_complete')) {
      throw new Error('Missing expected streamed events from UtilityProcess');
    }

    await host.shutdown();
    console.log('ELECTRON_RUNTIME_VALIDATION: PASSED');
    app.exit(0);
  } catch (err) {
    console.error('ELECTRON_RUNTIME_VALIDATION_FAILED:', err);
    app.exit(1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
