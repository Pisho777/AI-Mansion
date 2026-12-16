/**
 * Reads the real sign-in of the agents installed on this computer. Starts no login and opens no
 * window. Run with AI_MANSION_LIVE_NATIVE=codex,antigravity,claude
 */
import { describe, expect, it } from 'vitest';
import { MansionDatabase } from '../../persistence/database';
import { NATIVE_AGENT_KINDS, NativeAgentsService } from '../native-agents-service';

const requested = (process.env.AI_MANSION_LIVE_NATIVE ?? '').split(',');

describe('installed agents answer the status check', () => {
  for (const kind of NATIVE_AGENT_KINDS) {
    it.runIf(requested.includes(kind))(
      kind,
      async () => {
        const database = new MansionDatabase(':memory:');
        const service = new NativeAgentsService({
          database,
          openExternal: () => Promise.reject(new Error('no login in this test')),
          onLogin: () => undefined,
          connect: () => Promise.resolve(null),
          disconnect: () => Promise.resolve(),
        });
        const status = await service.authorize(kind);
        expect(status.installed).toBe(true);
        expect(status.version).toMatch(/^\d/);
        expect(['signed_in', 'signed_out']).toContain(status.signIn);
        console.info(kind, status.source, status.version, status.signIn, status.plan ?? '');
        database.close();
      },
      60_000
    );
  }
});
