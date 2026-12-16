import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import type { AgentProcess } from '../agent-process';
import { readNativeQuota } from '../native-quota';

/** Answers copied from codex 0.162 and agy 1.5.32. */
const CODEX_LIMITS = {
  rateLimits: {
    primary: { usedPercent: 80, windowDurationMins: 1440, resetsAt: 1797529783 },
    secondary: { usedPercent: 4, windowDurationMins: 10080, resetsAt: 1798064743 },
    planType: 'free',
  },
};
const AGY_USAGE = {
  status: 'SUCCESS',
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { window: 'weekly', remaining_fraction: 0.7977, reset_time: '2026-12-20T00:19:49Z' },
            { window: '5h', remaining_fraction: 0.05, reset_time: '2026-12-16T22:45:54Z' },
          ],
        },
      ],
    },
  },
};

function fake(args: string[], output: string): AgentProcess {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: () => true,
  });
  if (args[0] === 'app-server') {
    createInterface({ input: child.stdin }).on('line', line => {
      const { id, method } = JSON.parse(line) as { id?: number; method: string };
      if (method === 'initialize') child.stdout.write(`${JSON.stringify({ id, result: {} })}\n`);
      if (method === 'account/rateLimits/read')
        child.stdout.write(`${JSON.stringify({ id, result: JSON.parse(output) })}\n`);
    });
  } else {
    setImmediate(() => {
      child.stdout.end(output);
      child.stderr.end();
      setImmediate(() => {
        child.emit('exit', 0, null);
        child.emit('close', 0, null);
      });
    });
  }
  return child as unknown as AgentProcess;
}

describe('quota of the native agents', () => {
  it('reads both Codex windows', async () => {
    const quota = await readNativeQuota('codex', (_k, args) =>
      fake(args, JSON.stringify(CODEX_LIMITS))
    );
    expect(quota).toEqual([
      { windowMinutes: 1440, usedPercent: 80, resetsAt: 1797529783000 },
      { windowMinutes: 10080, usedPercent: 4, resetsAt: 1798064743000 },
    ]);
  });

  it('reads each Antigravity model group', async () => {
    const quota = await readNativeQuota('antigravity', (_k, args) =>
      fake(args, JSON.stringify(AGY_USAGE))
    );
    expect(quota).toEqual([
      {
        group: 'Gemini Models',
        windowMinutes: 10080,
        usedPercent: 20,
        resetsAt: Date.parse('2026-12-20T00:19:49Z'),
      },
      {
        group: 'Gemini Models',
        windowMinutes: 300,
        usedPercent: 95,
        resetsAt: Date.parse('2026-12-16T22:45:54Z'),
      },
    ]);
  });

  it('says nothing when the agent does not report a quota', async () => {
    expect(await readNativeQuota('antigravity', (_k, args) => fake(args, 'not json'))).toEqual([]);
    const launch = () => {
      throw new Error('Claude Code has no command for this and must not be started');
    };
    expect(await readNativeQuota('claude', launch)).toEqual([]);
  });
});
