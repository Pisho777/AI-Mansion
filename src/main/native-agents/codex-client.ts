/**
 * Short-lived Codex App Server connection for account and conversation queries, outside any turn.
 */

import { CodexJsonRpcTransport } from '../adapters/codex-protocol';
import type { AgentProcess } from './agent-process';

export interface CodexClient {
  request<T>(method: string, params?: unknown): Promise<T>;
  close(): void;
}

export async function openCodexClient(
  child: AgentProcess,
  onNotification: (method: string, params: unknown) => void = () => undefined
): Promise<CodexClient> {
  const transport = new CodexJsonRpcTransport(child, {
    requestTimeoutMs: 20_000,
    onNotification: n => onNotification(n.method, n.params),
    // Account and history queries never need the user's approval; leave such requests unanswered.
    onServerRequest: () => undefined,
  });
  const close = (): void => {
    transport.close();
    child.kill();
  };
  child.on('error', () => transport.close('Codex não iniciou'));
  child.on('exit', () => transport.close('Codex encerrou'));
  // Writing to a program that has just exited raises EPIPE; the exit itself is handled above.
  child.stdin.on('error', () => undefined);
  try {
    await transport.request('initialize', {
      clientInfo: { name: 'ai-mansion', title: 'AI MANSION', version: '0.1.0' },
      capabilities: null,
    });
    await transport.notify('initialized');
  } catch (error) {
    close();
    throw error;
  }
  return { request: (method, params) => transport.request(method, params), close };
}
