/**
 * Native Sessions Service — AI MANSION
 * Shows the conversations each agent keeps, started in the app or not, and asks the agent itself
 * whether one can be continued. Checks use throwaway copies, so no message is sent or recorded.
 */

import { existsSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type {
  NativeAgentKind,
  NativeSessionDetail,
  NativeSessionMessage,
  NativeSessionSummary,
} from '@shared/types';
import { ValidationError } from '@shared/utils';
import { AntigravityJsonRpcTransport } from '../adapters/antigravity-protocol';
import { parseClaudeAuthStatusOutput } from '../adapters/claude-code-protocol';
import { collectOutput, type AgentProcess } from './agent-process';
import { listClaudeTranscripts, readClaudeTranscript } from './claude-transcripts';
import { openCodexClient, type CodexClient } from './codex-client';

/** Starts the official program of an agent the user authorized */
export type AgentLauncher = (kind: NativeAgentKind, args: string[], cwd?: string) => AgentProcess;

const MAX_SESSIONS = 500;
const MAX_MESSAGES = 30;
const MAX_MESSAGE_CHARS = 4_000;
const CHECK_TIMEOUT_MS = 30_000;

const GONE = 'O agente não conseguiu reabrir esta conversa.';

interface CodexThread {
  id: string;
  name?: string | null;
  preview?: string;
  cwd: string;
  updatedAt: number;
  turns?: Array<{
    items: Array<{ type: string; text?: string; content?: Array<{ type: string; text?: string }> }>;
  }>;
}

/** Antigravity reports some folders as "/D:/Minha%20pasta". */
function toWindowsPath(cwd: string): string {
  if (!/^\/[A-Za-z]:/.test(cwd)) return cwd;
  let path = cwd.slice(1);
  try {
    path = decodeURIComponent(path);
  } catch {
    // A real "%" in the folder name.
  }
  return path.replaceAll('/', '\\');
}

function isFolder(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 120) || 'Conversa sem título';
}

export class NativeSessionsService {
  constructor(private readonly launch: AgentLauncher) {}

  async list(kind: NativeAgentKind): Promise<NativeSessionSummary[]> {
    const sessions =
      kind === 'codex'
        ? await this.withCodex(client => this.listCodex(client))
        : kind === 'antigravity'
          ? await this.withAntigravity(acp => this.listAntigravity(acp))
          : (await this.listClaude()).map(({ file: _file, ...session }) => session);
    return sessions.slice(0, MAX_SESSIONS).map(s => ({ ...s, title: oneLine(s.title) }));
  }

  /** Only conversations the agent lists can be opened, never an id that merely arrived here. */
  async inspect(kind: NativeAgentKind, id: string): Promise<NativeSessionDetail> {
    const pick = <T extends NativeSessionSummary>(sessions: T[]): T => {
      const session = sessions.find(s => s.id === id);
      if (!session) throw new ValidationError('Conversa não encontrada neste agente.');
      return session;
    };
    if (kind === 'codex') {
      return this.withCodex(async client => {
        const session = pick(await this.listCodex(client));
        const { thread } = await client.request<{ thread: CodexThread }>('thread/read', {
          threadId: id,
          includeTurns: true,
        });
        return this.detail(session, codexMessages(thread), () =>
          client
            .request('thread/fork', { threadId: id, ephemeral: true, excludeTurns: true })
            .then(() => true)
        );
      });
    }
    if (kind === 'antigravity') {
      return this.withAntigravity(async (acp, updates) => {
        const session = pick(await this.listAntigravity(acp));
        // Opening a conversation replays it, so one request proves it and brings its messages.
        const loaded = await acp
          .request('session/load', { sessionId: id, cwd: session.cwd, mcpServers: [] })
          .then(() => true)
          .catch(() => false);
        // The size comes shortly after the answer, and some conversations never report it.
        const size = () => updates.filter(u => u.sessionUpdate === 'usage_update').at(-1)?.used;
        for (let i = 0; loaded && size() === undefined && i < 20; i++) {
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        return this.detail(session, acpMessages(updates), () => Promise.resolve(loaded), size());
      });
    }
    const transcript = pick(await this.listClaude());
    const { file, ...session } = transcript;
    const { messages, contextTokens } = await readClaudeTranscript(file);
    return this.detail(session, messages, () => this.claudeCanResume(session), contextTokens);
  }

  /**
   * Copies a conversation inside the agent, so the original can stay open in another program.
   * Claude Code only makes the copy together with the first message, so it is not offered there.
   */
  async copy(kind: NativeAgentKind, id: string): Promise<NativeSessionDetail> {
    if (kind === 'claude') throw new ValidationError('O Claude Code não oferece cópia pelo app.');
    const original = await this.inspect(kind, id);
    if (!original.resumable) throw new ValidationError(original.reason ?? GONE);
    const { cwd, title } = original.session;
    const copyId =
      kind === 'codex'
        ? await this.withCodex(async client => {
            const { thread } = await client.request<{ thread: CodexThread }>('thread/fork', {
              threadId: id,
              excludeTurns: true,
            });
            return thread.id;
          })
        : await this.withAntigravity(async acp => {
            const copy = await acp.request<{ sessionId: string }>('session/fork', {
              sessionId: id,
              cwd,
              mcpServers: [],
            });
            return copy.sessionId;
          });
    return {
      ...original,
      session: {
        ...original.session,
        id: copyId,
        title: oneLine(`Cópia de ${title}`),
        updatedAt: Date.now(),
      },
    };
  }

  private async detail(
    session: NativeSessionSummary,
    messages: NativeSessionMessage[],
    canResume: () => Promise<boolean>,
    contextTokens?: number
  ): Promise<NativeSessionDetail> {
    const base = {
      session: { ...session, title: oneLine(session.title) },
      ...(contextTokens ? { contextTokens } : {}),
      messages: messages
        .slice(-MAX_MESSAGES)
        .map(m => ({ ...m, text: m.text.slice(0, MAX_MESSAGE_CHARS) })),
    };
    if (!isFolder(session.cwd)) {
      return { ...base, resumable: false, reason: 'A pasta desta conversa não existe mais.' };
    }
    const resumable = await canResume().catch(() => false);
    return resumable ? { ...base, resumable } : { ...base, resumable, reason: GONE };
  }

  // ------------------------------------------------------------------- Codex

  private async withCodex<T>(use: (client: CodexClient) => Promise<T>): Promise<T> {
    const client = await openCodexClient(this.launch('codex', ['app-server']));
    try {
      return await use(client);
    } finally {
      client.close();
    }
  }

  private async listCodex(client: CodexClient): Promise<NativeSessionSummary[]> {
    const threads: CodexThread[] = [];
    let cursor: string | null = null;
    do {
      const page: { data: CodexThread[]; nextCursor: string | null } = await client.request(
        'thread/list',
        {
          cursor,
          limit: 100,
          sortKey: 'updated_at',
          sourceKinds: ['cli', 'vscode', 'exec', 'appServer'],
        }
      );
      threads.push(...page.data);
      cursor = page.nextCursor;
    } while (cursor && threads.length < MAX_SESSIONS);
    return threads.map(thread => ({
      kind: 'codex',
      id: thread.id,
      title: thread.name ?? thread.preview ?? '',
      cwd: thread.cwd,
      updatedAt: thread.updatedAt * 1000,
    }));
  }

  // ------------------------------------------------------------- Antigravity

  private async withAntigravity<T>(
    use: (acp: AntigravityJsonRpcTransport, updates: AcpUpdate[]) => Promise<T>
  ): Promise<T> {
    const child = this.launch('antigravity', ['acp']);
    const updates: AcpUpdate[] = [];
    const acp = new AntigravityJsonRpcTransport(child, {
      requestTimeoutMs: CHECK_TIMEOUT_MS,
      onNotification: n => {
        if (n.method === 'session/update') updates.push(n.params?.update as AcpUpdate);
      },
      onServerRequest: () => undefined,
    });
    const closed = (): void => acp.close();
    child.on('error', closed);
    child.on('exit', closed);
    child.stdin.on('error', () => undefined);
    try {
      await acp.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
      return await use(acp, updates);
    } finally {
      acp.close();
      child.kill();
    }
  }

  private async listAntigravity(acp: AntigravityJsonRpcTransport): Promise<NativeSessionSummary[]> {
    const { sessions } = await acp.request<{
      sessions: Array<{ sessionId: string; title?: string; cwd: string; updatedAt?: string }>;
    }>('session/list', {});
    return sessions
      .map((s): NativeSessionSummary => ({
        kind: 'antigravity',
        id: s.sessionId,
        title: s.title ?? '',
        cwd: toWindowsPath(s.cwd),
        updatedAt: Date.parse(s.updatedAt ?? '') || 0,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  // ------------------------------------------------------------- Claude Code

  private async listClaude() {
    const { stdout } = await collectOutput(this.launch('claude', ['auth', 'status']));
    const projects = parseClaudeAuthStatusOutput(stdout)?.projectsDirectory;
    if (!projects) throw new Error('O Claude Code não informou onde guarda as conversas.');
    return isFolder(projects) ? listClaudeTranscripts(projects) : [];
  }

  /**
   * Claude Code opens the conversation before the first message and fails right away when it
   * cannot. The copy is never saved, and --bare keeps the folder's own hooks from running.
   */
  private claudeCanResume(session: NativeSessionSummary): Promise<boolean> {
    const child = this.launch(
      'claude',
      [
        ...['-p', '--resume', session.id, '--fork-session', '--no-session-persistence', '--bare'],
        ...['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
      ],
      session.cwd
    );
    return new Promise(resolve => {
      const finish = (resumable: boolean): void => {
        clearTimeout(timer);
        resolve(resumable);
        child.kill();
      };
      const timer = setTimeout(() => finish(false), CHECK_TIMEOUT_MS);
      createInterface({ input: child.stdout }).on('line', line => {
        if (line.includes('"type":"control_response"')) finish(true);
      });
      child.stderr.resume();
      child.stdin.on('error', () => undefined);
      child.on('error', () => finish(false));
      child.on('exit', () => finish(false));
      child.stdin.write(
        `${JSON.stringify({
          type: 'control_request',
          request_id: 'check',
          request: { subtype: 'initialize' },
        })}\n`
      );
    });
  }
}

function codexMessages(thread: CodexThread): NativeSessionMessage[] {
  return (thread.turns ?? [])
    .flatMap(turn => turn.items)
    .flatMap((item): NativeSessionMessage[] => {
      if (item.type === 'agentMessage') return [{ role: 'agent', text: item.text ?? '' }];
      if (item.type !== 'userMessage') return [];
      const text = (item.content ?? []).map(part => part.text ?? '').join('\n');
      return [{ role: 'user', text }];
    })
    .filter(message => message.text.trim());
}

interface AcpUpdate {
  sessionUpdate?: string;
  messageId?: string;
  /** Tokens in context, on usage_update */
  used?: number;
  content?: { type?: string; text?: string };
}

/** Messages may arrive in pieces; pieces of one message share its id. */
function acpMessages(updates: AcpUpdate[]): NativeSessionMessage[] {
  const messages: Array<NativeSessionMessage & { id?: string }> = [];
  for (const { sessionUpdate, messageId, content } of updates) {
    const role =
      sessionUpdate === 'user_message_chunk'
        ? 'user'
        : sessionUpdate === 'agent_message_chunk'
          ? 'agent'
          : null;
    if (!role || !content?.text) continue;
    const last = messages.at(-1);
    if (last?.role === role && last.id === messageId) last.text += content.text;
    else messages.push({ role, text: content.text, id: messageId });
  }
  return messages.map(({ role, text }) => ({ role, text }));
}
