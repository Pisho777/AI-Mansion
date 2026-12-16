/** Runs the official agent programs: no shell, and only the environment each one needs. */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

export type AgentProcess = ChildProcessWithoutNullStreams;

export type AgentSpawner = (
  executable: string,
  args: string[],
  env: Record<string, string>,
  cwd?: string
) => AgentProcess;

export const spawnAgent: AgentSpawner = (executable, args, env, cwd) =>
  spawn(executable, args, { env, cwd, shell: false, windowsHide: true, stdio: 'pipe' });

/** Output and exit code of a short command; a program that cannot start or finish gives null. */
export function collectOutput(
  child: AgentProcess,
  timeoutMs = 15_000
): Promise<{ stdout: string; exitCode: number | null }> {
  return new Promise(resolve => {
    let stdout = '';
    const finish = (exitCode: number | null): void => {
      clearTimeout(timer);
      resolve({ stdout, exitCode });
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(null);
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.resume();
    child.stdin.on('error', () => undefined);
    child.stdin.end();
    child.on('error', () => finish(null));
    child.on('close', code => finish(code));
  });
}
