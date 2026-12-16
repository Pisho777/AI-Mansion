/**
 * Reads the real sign-in of the agents installed on this computer. Sends no message, starts
 * no login and opens no window. Run with AI_MANSION_LIVE_NATIVE=codex,antigravity,claude
 */
import { describe, expect, it } from 'vitest';
import { MansionDatabase } from '../../persistence/database';
import { NATIVE_AGENT_KINDS, NativeAgentsService } from '../native-agents-service';
import { NativeSessionsService } from '../native-sessions-service';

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

        const sessions = new NativeSessionsService((k, args, cwd) => service.launch(k, args, cwd));
        const list = await sessions.list(kind);
        const results = [];
        for (const session of list.slice(0, 6)) {
          const { resumable, reason, messages } = await sessions.inspect(kind, session.id);
          results.push({ resumable, reason, messages: messages.length });
        }
        console.info(kind, list.length, JSON.stringify(results));
        expect(results.some(r => r.resumable && r.messages > 0)).toBe(true);
        database.close();
      },
      180_000
    );
  }
});
