/**
 * Backend Central Services Unit & Integration Tests — AI MANSION
 * Verifies UsageTracker persistence & anti-double-counting, Budget Limits,
 * Personality vs Role isolation, DPAPI SecretsManager ProviderManager masking,
 * StoreService catalog & ownership lifecycle, and Preferences/Shutdown checks.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { AdapterRegistry } from '../../adapters';
import { ProviderManager } from '../../adapters/provider-manager';
import { PreferencesService } from '../../config/preferences-service';
import { EventBus } from '../../events/event-bus';
import { UsageTracker } from '../../events/usage-tracker';
import { MansionDatabase } from '../../persistence/database';
import { SecretsManager, type SafeStorageLike } from '../../security/secrets-manager';
import { StoreService } from '../../store/store-service';
import { OrganizationService } from '../organization-service';
import { PersonalityService } from '../personality-service';
import { PromptManager } from '../prompt-manager';

function createFakeSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: plain => Buffer.from(`enc:${Buffer.from(plain, 'utf8').toString('base64')}`),
    decryptString: buf => {
      const raw = buf.toString('utf8');
      if (!raw.startsWith('enc:')) throw new Error('Invalid cipher');
      return Buffer.from(raw.slice(4), 'base64').toString('utf8');
    },
  };
}

describe('Central Backend Services (Usage, Personalities, Providers, Store, Prefs)', () => {
  const tempDirs: string[] = [];
  const openDbs: MansionDatabase[] = [];

  afterEach(() => {
    for (const db of openDbs.splice(0)) {
      try {
        db.close();
      } catch {
        // already closed
      }
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempEnv(): { dir: string; dbPath: string; db: MansionDatabase } {
    const dir = mkdtempSync(join(tmpdir(), 'aimansion-central-test-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'mansion.sqlite');
    const db = new MansionDatabase(dbPath);
    db.seedDefaultCharacters();
    openDbs.push(db);
    return { dir, dbPath, db };
  }

  it('prevents double counting, resolves model, persists to SQLite, separates local vs estimated costs & enforces limits', () => {
    const { dbPath, db } = makeTempEnv();
    const bus = new EventBus();
    const tracker = new UsageTracker(bus, db);

    const ses = db.createSessionRecord({
      id: 'sess-1',
      characterId: 'hermes',
      agentId: 'hermes',
      modelId: 'nvidia/nemotron-test',
      title: 'Teste Uso',
    });

    // Simulate an adapter emitting BOTH message_complete and turn_complete for the same runId
    bus.emitEvent({
      type: 'message_complete',
      source: 'hermes',
      sessionId: ses.id,
      runId: 'run-abc',
      timestamp: Date.now(),
      payload: {
        text: 'Olá Master',
        usage: { promptTokens: 1200, completionTokens: 300, totalTokens: 1500 },
      },
    });
    bus.emitEvent({
      type: 'turn_complete',
      source: 'hermes',
      sessionId: ses.id,
      runId: 'run-abc',
      timestamp: Date.now() + 10,
      payload: {
        status: 'completed',
        usage: { promptTokens: 1200, completionTokens: 300, totalTokens: 1500 },
      },
    });

    // Local LLM usage (ollama) should be marked local with costUsd = null
    bus.emitEvent({
      type: 'turn_complete',
      source: 'ollama',
      sessionId: ses.id,
      runId: 'run-local',
      timestamp: Date.now() + 20,
      payload: {
        status: 'completed',
        usage: { promptTokens: 500, completionTokens: 100, totalTokens: 600 },
      },
    });

    // Configure estimated pricing for hermes/nemotron
    tracker.savePricingRule({
      id: 'pr_hermes',
      providerId: 'hermes',
      modelPattern: 'nvidia/nemotron-test',
      inputPer1mUsd: 2.0,
      outputPer1mUsd: 4.0,
    });

    tracker.recordUsage({
      adapterId: 'hermes',
      sessionId: ses.id,
      runId: 'run-priced',
      model: 'nvidia/nemotron-test',
      usage: { promptTokens: 1_000_000, completionTokens: 500_000, totalTokens: 1_500_000 },
    });

    const summary = tracker.getMonitoringSummary();
    // Run-abc was counted ONCE (1500), local (600), run-priced (1_500_000) -> 3 requests
    expect(summary.overall.totalRequests).toBe(3);
    expect(summary.overall.totalTokens).toBe(1_502_100);
    expect(summary.overall.localTokens).toBe(600);
    expect(summary.overall.estimatedCostUsd).toBeCloseTo(4.0, 4);
    expect(summary.byModel.some(m => m.key === 'nvidia/nemotron-test')).toBe(true);
    expect(summary.byModel.some(m => m.key === 'unknown')).toBe(false);

    // Budget Limit check + Master override
    const limit = tracker.saveLimit({
      id: 'lim_hermes',
      scopeType: 'agent',
      targetId: 'hermes',
      dailyTokenLimit: 1_000_000,
      alertThresholdPct: 80,
      onLimitAction: 'block',
      active: true,
    });
    const blockedEval = tracker.evaluateLimitsForExecution({ adapterId: 'hermes' });
    expect(blockedEval.allowed).toBe(false);
    expect(blockedEval.warnings.length).toBeGreaterThan(0);

    tracker.grantOverride(limit.id, 60_000);
    const overrideEval = tracker.evaluateLimitsForExecution({ adapterId: 'hermes' });
    expect(overrideEval.allowed).toBe(true);

    // Reload across fresh DB/Tracker restart
    tracker.shutdown();
    db.close();

    const db2 = new MansionDatabase(dbPath);
    openDbs.push(db2);
    const tracker2 = new UsageTracker(new EventBus(), db2);
    const reloaded = tracker2.getMonitoringSummary();
    expect(reloaded.overall.totalRequests).toBe(3);
    expect(reloaded.overall.totalTokens).toBe(1_502_100);
    tracker2.shutdown();
    db2.close();
  });

  it('keeps social Personality strictly separated from Role/Cargo and workflow prompts', () => {
    const { db } = makeTempEnv();
    const org = new OrganizationService({ database: db, registry: new AdapterRegistry() });
    const personalityService = new PersonalityService(db);
    const promptManager = new PromptManager(db);

    const dept = org.saveDepartment({ name: 'Editorial' });
    const role = org.saveRole({
      name: 'Revisora Técnica',
      departmentId: dept.id,
      responsibilities: ['Auditar código e apontar falhas críticas'],
      qualityCriteria: ['Zero bugs silenciosos'],
      systemInstructions: 'Aplique critério técnico estrito em entregas.',
    });
    const profile = org.saveAgentProfile({
      name: 'Hermes',
      departmentId: dept.id,
      roleId: role.id,
      providerAdapterId: 'hermes',
      characterId: 'hermes',
    });

    const templates = personalityService.listTemplates();
    expect(templates.length).toBeGreaterThanOrEqual(3);

    const customTpl = personalityService.saveTemplate({
      name: 'Conselheira Amigável',
      formOfAddress: 'Mestre',
      tone: 'Descontraída e gentil',
      formality: 'casual',
      humor: 'Alegre',
      behavioralTraits: ['simpática'],
      conversationInstructions: 'Converse com leveza no dia a dia da mansão.',
    });
    expect(customTpl.id).toBeTruthy();

    const savedPers = personalityService.savePersonality({
      agentProfileId: profile.id,
      characterId: 'hermes',
      templateId: customTpl.id,
      socialName: 'Hermes Social',
      formOfAddress: 'Mestre',
      tone: 'Descontraída e acolhedora',
      formality: 'casual',
      conversationInstructions: 'Fale com simpatia sobre a mansão.',
    });

    const socialPrompt = personalityService.composeSocialSystemPrompt(savedPers);
    expect(socialPrompt).toContain('Hermes Social');
    expect(socialPrompt).not.toContain('Revisora Técnica');
    expect(socialPrompt).not.toContain('Auditar código');

    const taskSnapshot = promptManager.composeSnapshot({
      agentProfileId: profile.id,
      taskTitle: 'Revisar módulo',
      taskInstructions: 'Analise segurança.',
    });
    expect(taskSnapshot.composedSystemPrompt).toContain('Revisora Técnica');
    expect(taskSnapshot.composedSystemPrompt).not.toContain('Fale com simpatia sobre a mansão');

    db.close();
  });

  it('seeds default Hermes, Codex, Antigravity and Claude accounts, also on an upgraded database', async () => {
    const { dir, db } = makeTempEnv();
    const secrets = new SecretsManager({ userDataPath: dir, safeStorage: createFakeSafeStorage() });
    const pm = new ProviderManager(db, new AdapterRegistry(), secrets);

    // Upgraded install: only Hermes was configured before
    await pm.saveProvider({
      providerKind: 'hermes',
      adapterId: 'hermes',
      name: 'Hermes Local',
      baseURL: 'http://127.0.0.1:8642',
      defaultModel: 'hermes-agent',
    });
    await pm.seedFromRuntimeConfig({ agents: {} } as unknown as Parameters<
      ProviderManager['seedFromRuntimeConfig']
    >[0]);
    await pm.seedFromRuntimeConfig({ agents: {} } as unknown as Parameters<
      ProviderManager['seedFromRuntimeConfig']
    >[0]);

    const kinds = db.central.listProviderConfigs().map(p => p.providerKind);
    for (const kind of ['hermes', 'codex', 'antigravity', 'claude'] as const) {
      expect(kinds.filter(k => k === kind)).toHaveLength(1);
    }
    db.close();
  });

  it('gives CLI agents the mansion workspace as folder and leaves the model to the agent', async () => {
    const { dir, db } = makeTempEnv();
    const secrets = new SecretsManager({ userDataPath: dir, safeStorage: createFakeSafeStorage() });
    const pm = new ProviderManager(db, new AdapterRegistry(), secrets, undefined, {
      defaultWorkingDirectory: dir,
    });
    await pm.seedFromRuntimeConfig({ agents: {} } as unknown as Parameters<
      ProviderManager['seedFromRuntimeConfig']
    >[0]);

    const configs = await pm.getEnabledAdapterConfigs();
    const find = (kind: string) => configs.find(c => c.providerKind === kind);
    expect(find('codex')?.codex).toMatchObject({ cwd: dir });
    expect(find('codex')?.codex?.defaultModel).toBeUndefined();
    expect(find('claude')?.claude?.cwd).toBe(dir);
    expect(find('antigravity')?.antigravity?.cwd).toBe(dir);
    db.close();
  });

  it('encrypts provider API keys only in SecretsManager and never exposes plaintext in SQLite or DTOs', async () => {
    const { dir, dbPath, db } = makeTempEnv();
    const secrets = new SecretsManager({
      userDataPath: dir,
      safeStorage: createFakeSafeStorage(),
    });
    const registry = new AdapterRegistry();
    const org = new OrganizationService({ database: db, registry });
    const providerMgr = new ProviderManager(db, registry, secrets);

    const saved = await providerMgr.saveProvider({
      providerKind: 'hermes',
      adapterId: 'hermes',
      name: 'Hermes Local',
      baseURL: 'http://127.0.0.1:8642',
      defaultModel: 'nemotron-super',
      apiKey: 'nvapi-super-secret-token-9876',
    });

    expect(saved.hasSecret).toBe(true);
    expect(saved.secretMask).toBe('••••9876');
    expect(JSON.stringify(saved)).not.toContain('nvapi-super-secret-token-9876');

    // Inspect raw SQLite file to verify zero plaintext API keys anywhere
    const rawDb = new Database(dbPath, { readonly: true });
    const rows = rawDb.prepare('SELECT * FROM provider_configs').all();
    expect(JSON.stringify(rows)).not.toContain('nvapi-super-secret-token-9876');
    rawDb.close();

    // Test binding & clear key
    const profile = org.saveAgentProfile({
      name: 'Hermes',
      providerAdapterId: 'mock',
    });
    await providerMgr.bindAgentToProvider({
      agentProfileId: profile.id,
      characterId: 'hermes',
      providerConfigId: saved.id,
      modelId: 'nemotron-super',
    });
    expect(db.org.getAgentProfile(profile.id)?.modelId).toBe('nemotron-super');

    const cleared = await providerMgr.clearProviderKey(saved.id);
    expect(cleared.hasSecret).toBe(false);
    expect(cleared.secretMask).toBeNull();

    await registry.shutdownAll();
    db.close();
  });

  it('loads real Godot build catalog items into StoreService, enforces wallet, and separates ownership from install', () => {
    const { db } = makeTempEnv();
    const store = new StoreService(db, process.cwd());
    const initial = store.getSnapshot();

    expect(initial.wallet.balanceCredits).toBe(2500);
    expect(initial.items.length).toBeGreaterThan(20);
    expect(initial.items.every(i => i.modelValid)).toBe(true);

    const piano = initial.items.find(i => i.assetId === 'piano_grand');
    expect(piano).toBeDefined();
    if (!piano) return;

    const beforeOwned = piano.ownedQuantity;
    const buyRes = store.purchaseItem(piano.id, 1);
    expect(buyRes.item.ownedQuantity).toBe(beforeOwned + 1);
    expect(buyRes.wallet.balanceCredits).toBe(2500 - piano.price);

    const synced = store.syncInstalledCounts({ [piano.id]: 1 });
    const updatedPiano = synced.items.find(i => i.id === piano.id);
    expect(updatedPiano?.installedCount).toBe(1);
    expect(updatedPiano?.ownedQuantity).toBe(beforeOwned + 1);

    db.close();
  });

  it('persists preferences, rejects duplicate control keybindings, and warns on active work before quit', () => {
    const { db } = makeTempEnv();
    const prefsService = new PreferencesService(db);

    const initial = prefsService.getPreferences();
    expect(initial.language).toBe('pt-BR');
    expect(initial.controls.pause_menu?.keyLabel).toBe('ESC');

    expect(() =>
      prefsService.updatePreferences({
        controls: {
          interact: {
            action: 'interact',
            category: 'interaction',
            labelKey: 'controls.interact',
            keyLabel: 'W',
            physicalCode: 'KeyW',
            godotKeycode: 87,
          },
        },
      })
    ).toThrow(/Conflito/i);

    const updated = prefsService.updatePreferences({
      language: 'en-US',
      audio: { masterVolume: 0.5 },
    });
    expect(updated.language).toBe('en-US');
    expect(updated.audio.masterVolume).toBe(0.5);

    db.createTask({ title: 'Active task', status: 'running' });
    const status = prefsService.buildShutdownStatus({ activeTurnsCount: 1 });
    expect(status.safeToQuit).toBe(false);
    expect(status.activeTurnsCount).toBe(1);
    expect(status.runningTasksCount).toBe(1);

    db.close();
  });

  it('supports unified provider catalog, multi-account DPAPI secrets, model discovery/unavailable marking, honest quota snapshots, and safe deletion preserving history', async () => {
    const { dir, dbPath, db } = makeTempEnv();
    const secrets = new SecretsManager({
      userDataPath: dir,
      safeStorage: createFakeSafeStorage(),
    });
    const registry = new AdapterRegistry();
    const bus = new EventBus();
    const tracker = new UsageTracker(bus, db);
    const pm = new ProviderManager(db, registry, secrets);

    // 1. Catalog covers priority + cloud API providers
    const catalog = pm.getProviderCatalog();
    expect(catalog.map(c => c.kind)).toEqual(
      expect.arrayContaining([
        'hermes',
        'claude',
        'antigravity',
        'codex',
        'ollama',
        'lmstudio',
        'openai',
        'anthropic',
        'google',
        'nvidia',
      ])
    );

    // 2. Multi-account creation with DPAPI secret (never in SQLite plaintext)
    const nvidiaAcc = await pm.saveProvider({
      providerKind: 'nvidia',
      name: 'NVIDIA Principal',
      accountLabel: 'Conta API Pessoal',
      authMethod: 'api_key',
      baseURL: 'https://integrate.api.nvidia.com/v1',
      defaultModel: 'nvidia/nemotron-3-nano',
      apiKey: 'nvapi-super-secret-token-9876',
    });
    expect(nvidiaAcc.hasSecret).toBe(true);
    expect(nvidiaAcc.secretMask).toBe('••••9876');
    expect(nvidiaAcc.accountLabel).toBe('Conta API Pessoal');

    const rawDb = new Database(dbPath, { readonly: true });
    const rowDump = JSON.stringify(rawDb.prepare('SELECT * FROM provider_configs').all());
    rawDb.close();
    expect(rowDump).not.toContain('nvapi-super-secret-token-9876');

    // 3. Model discovery & unavailable marking when a model disappears
    const now = Date.now();
    db.central.replaceProviderModels(nvidiaAcc.id, [
      {
        id: 'nvidia/nemotron-3-nano',
        name: 'Nemotron 3 Nano',
        providerConfigId: nvidiaAcc.id,
        providerKind: 'nvidia',
        capabilities: { text: true, streaming: true },
        available: true,
        source: 'official_api',
        discoveredAt: now,
      },
      {
        id: 'nvidia/legacy-model',
        name: 'Legacy Model',
        providerConfigId: nvidiaAcc.id,
        providerKind: 'nvidia',
        capabilities: { text: true },
        available: true,
        source: 'official_api',
        discoveredAt: now,
      },
    ]);
    db.central.replaceProviderModels(nvidiaAcc.id, [
      {
        id: 'nvidia/nemotron-3-nano',
        name: 'Nemotron 3 Nano',
        providerConfigId: nvidiaAcc.id,
        providerKind: 'nvidia',
        capabilities: { text: true, streaming: true },
        available: true,
        source: 'official_api',
        discoveredAt: now + 1000,
      },
    ]);
    const allModels = pm.listAllModels();
    expect(allModels.find(m => m.id === 'nvidia/nemotron-3-nano')?.available).toBe(true);
    expect(allModels.find(m => m.id === 'nvidia/legacy-model')?.available).toBe(false);

    // 4. Honest quota reporting: Claude CLI subscription unavailable, Ollama local telemetry
    const claudeProv = await pm.saveProvider({
      providerKind: 'claude',
      name: 'Claude Code Pessoal',
      authMethod: 'cli',
      defaultModel: 'claude-sonnet-4-6',
    });
    const claudeQuota = pm.queryProviderQuota(claudeProv.id, tracker);
    expect(claudeQuota.origin).toBe('unavailable');
    expect(claudeQuota.subscriptionSupported).toBe(false);
    expect(claudeQuota.windows.some(w => w.windowType === '5h' && w.usedPct === null)).toBe(true);
    expect(claudeQuota.windows.some(w => w.windowType === 'weekly' && w.usedPct === null)).toBe(
      true
    );

    const ollamaProv = await pm.saveProvider({
      providerKind: 'ollama',
      name: 'Ollama Host',
      authMethod: 'local',
      baseURL: 'http://127.0.0.1:11434',
    });
    const ollamaQuota = pm.queryProviderQuota(ollamaProv.id, tracker);
    expect(ollamaQuota.origin).toBe('local_telemetry');

    // 5. Binding character preserves existing session/history & safe delete checks dependents
    const ses = db.createSessionRecord({
      id: 'sess-preserve',
      characterId: 'hermes',
      agentId: 'hermes',
      modelId: 'hermes-agent',
      title: 'Conversa preservada',
    });
    db.appendConversationMessage({
      id: 'msg-1',
      sessionId: ses.id,
      characterId: 'hermes',
      role: 'user',
      content: 'Histórico importante',
      status: 'completed',
      timestamp: now,
    });

    await pm.bindAgentToProvider({
      characterId: 'hermes',
      providerConfigId: nvidiaAcc.id,
      modelId: 'nvidia/nemotron-3-nano',
    });
    const updatedHermes = db.getCharacter('hermes');
    expect(updatedHermes?.modelId).toBe('nvidia/nemotron-3-nano');
    expect(db.getConversationHistory('hermes', 50, ses.id)).toHaveLength(1);

    const deps = pm.getProviderDependents(nvidiaAcc.id);
    expect(deps.characterCount).toBe(1);
    await expect(pm.deleteProvider(nvidiaAcc.id, false)).rejects.toThrow(/dependências/i);
    expect(await pm.deleteProvider(nvidiaAcc.id, true)).toBe(true);
    expect(db.getCharacter('hermes')).toBeTruthy();
    expect(db.getConversationHistory('hermes', 50, ses.id)).toHaveLength(1);

    tracker.shutdown();
    db.close();
  });
});
