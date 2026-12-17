/**
 * Adapter Host resume state — AI MANSION
 * The native session id lives in the worker process. The host must expose it, otherwise every
 * utility-process agent falls back to "history only" after an app restart.
 */

import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import type { AgentAdapter, SessionConfig, TypedAgentEvent } from '@shared/types';
import { AdapterHost, type UtilityProcessLike } from '../../adapter-host';
import { createWorkerMessageHandler } from '../../adapter-worker';
import MockAdapter from '../mock-adapter';

class ResumableAdapter extends MockAdapter {
  private readonly native = new Map<string, string>();

  override async createSession(config: SessionConfig): Promise<string> {
    const id = await super.createSession(config);
    this.native.set(id, 'native-created');
    return id;
  }

  override async sendMessage(
    ...args: Parameters<AgentAdapter['sendMessage']>
  ): Promise<AsyncIterable<TypedAgentEvent>> {
    const stream = await super.sendMessage(...args);
    const native = this.native;
    return (async function* (): AsyncGenerator<TypedAgentEvent> {
      native.set(args[0], 'native-after-turn');
      yield* stream;
    })();
  }

  getResumeState(sessionId: string): Record<string, string> | null {
    const threadId = this.native.get(sessionId);
    return threadId ? { threadId } : null;
  }
}

class InProcessWorker extends EventEmitter implements UtilityProcessLike {
  pid = 1;
  private readonly handler: (raw: unknown) => Promise<void>;

  constructor(adapter: AgentAdapter) {
    super();
    this.handler = createWorkerMessageHandler(adapter, msg => this.emit('message', msg));
  }

  postMessage(message: unknown): void {
    void this.handler(message);
  }

  kill(): boolean {
    return true;
  }
}

async function startHost(adapter: AgentAdapter): Promise<AdapterHost> {
  const host = new AdapterHost({
    adapterId: 'mock',
    name: 'Mock',
    capabilities: adapter.capabilities,
    forker: () => new InProcessWorker(adapter),
  });
  await host.initialize({ id: 'mock', name: 'Mock', enabled: true });
  return host;
}

describe('AdapterHost resume state', () => {
  it('exposes the native session id of the worker adapter once the session exists', async () => {
    const host = await startHost(new ResumableAdapter());

    await host.createSession({ sessionId: 's1', characterId: 'c1' });

    expect(host.getResumeState('s1')).toEqual({ threadId: 'native-created' });
    expect(host.getResumeState('unknown')).toBeNull();
    await host.shutdown();
  });

  it('has the id produced by a turn available when the turn_complete event is delivered', async () => {
    const host = await startHost(new ResumableAdapter());
    await host.createSession({ sessionId: 's1', characterId: 'c1' });

    let seenAtCompletion: Record<string, string> | null = null;
    host.onEvent(event => {
      if (event.type === 'turn_complete') seenAtCompletion = host.getResumeState('s1');
    });

    for await (const _event of await host.sendMessage('s1', 'oi')) {
      // drain
    }

    expect(seenAtCompletion).toEqual({ threadId: 'native-after-turn' });
    await host.shutdown();
  });

  it('reports no resume state for adapters that cannot resume', async () => {
    const host = await startHost(new MockAdapter());
    await host.createSession({ sessionId: 's1', characterId: 'c1' });
    expect(host.getResumeState('s1')).toBeNull();
    await host.shutdown();
  });
});

describe('AdapterHost session tracking', () => {
  it('knows its sessions until the worker process exits', async () => {
    const workers: InProcessWorker[] = [];
    const host = new AdapterHost({
      adapterId: 'mock',
      name: 'Mock',
      capabilities: new MockAdapter().capabilities,
      autoRestart: false,
      forker: () => {
        const worker = new InProcessWorker(new ResumableAdapter());
        workers.push(worker);
        return worker;
      },
    });
    await host.initialize({ id: 'mock', name: 'Mock', enabled: true });
    await host.createSession({ sessionId: 's1', characterId: 'c1' });
    expect(host.hasSession('s1')).toBe(true);
    expect(host.hasSession('other')).toBe(false);

    workers[0]!.emit('exit', 1);

    expect(host.hasSession('s1')).toBe(false);
    // Still needed to settle and store the turn that the crash interrupted.
    expect(host.getResumeState('s1')).toEqual({ threadId: 'native-created' });
  });
});
