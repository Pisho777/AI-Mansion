import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '@shared/types';
import { MansionDatabase } from '../../persistence/database';
import { SecretsManager } from '../../security/secrets-manager';
import ClaudeCodeAdapter from '../claude-code-adapter';
import { AdapterRegistry } from '../index';
import { ProviderManager } from '../provider-manager';

describe('native agents need the user’s authorization', () => {
  let dir: string;
  let db: MansionDatabase;
  let registry: AdapterRegistry;
  let providers: ProviderManager;
  let calls: string[][];
  let loggedIn: boolean;

  const claude = async () =>
    (await providers.listProviders()).find(p => p.providerKind === 'claude')!;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'native-auth-'));
    db = new MansionDatabase(join(dir, 'app.db'));
    calls = [];
    loggedIn = true;
    registry = new AdapterRegistry();
    registry.registerFactory(
      'claude',
      () =>
        new ClaudeCodeAdapter({
          cliRunner: (_exe, args) => {
            calls.push(args);
            return Promise.resolve({
              stdout: args[0] === '--version' ? '2.1.340' : JSON.stringify({ loggedIn }),
              stderr: '',
              exitCode: 0,
            });
          },
        })
    );
    const secrets = new SecretsManager({
      userDataPath: dir,
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: plain => Buffer.from(plain),
        decryptString: buf => buf.toString('utf8'),
      },
    });
    providers = new ProviderManager(db, registry, secrets);
    await providers.seedFromRuntimeConfig({ agents: {} } as unknown as AppConfig);
    const seeded = await claude();
    await providers.saveProvider({
      id: seeded.id,
      providerKind: 'claude',
      name: seeded.name,
      binaryPath: process.execPath,
    });
  });

  afterEach(async () => {
    await registry.shutdownAll();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('never runs one that was not authorized', async () => {
    const result = await providers.testProvider((await claude()).id);
    expect(result.ok).toBe(false);
    expect(result.details).toMatch(/Autorize/);
    expect(
      (await providers.getEnabledAdapterConfigs()).find(c => c.providerKind === 'claude')?.enabled
    ).toBe(false);
    expect((await claude()).connectionState).toBe('not_configured');
    expect(calls).toEqual([]);
  });

  it('connects the account once authorized, and stops it when that is withdrawn', async () => {
    db.central.setNativeAgentAuthorized('claude', true);
    expect(await providers.connectNativeAgent('claude')).toBeNull();
    expect(await claude()).toMatchObject({ connectionState: 'connected', lastTestOk: true });

    db.central.setNativeAgentAuthorized('claude', false);
    await providers.disconnectNativeAgent('claude');
    calls.length = 0;
    expect(await claude()).toMatchObject({ connectionState: 'not_configured', healthy: false });
    expect(calls).toEqual([]);
  });

  it('turns the account back on when the user authorizes an agent they had disabled', async () => {
    const account = await claude();
    await providers.saveProvider({ ...account, enabled: false, apiKey: undefined });
    db.central.setNativeAgentAuthorized('claude', true);
    expect(await providers.connectNativeAgent('claude')).toBeNull();
    expect((await claude()).enabled).toBe(true);
  });

  it('says what is wrong without sending the user to a terminal', async () => {
    loggedIn = false;
    db.central.setNativeAgentAuthorized('claude', true);
    const problem = await providers.connectNativeAgent('claude');
    expect(problem).toMatch(/Configurações de IA/);
    expect(problem).not.toMatch(/terminal|Execute/);
    expect((await providers.launchProviderAuth((await claude()).id)).message).not.toMatch(
      /terminal|Execute/
    );
  });
});
