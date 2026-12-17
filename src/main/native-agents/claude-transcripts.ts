/**
 * Claude Code conversations on this computer. Claude Code has no command to list them, and the
 * format of these files belongs to it and may change: everything unknown is skipped, nothing is
 * ever written, and whether a conversation can be continued is always asked to Claude Code.
 */

import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { NativeSessionMessage, NativeSessionSummary } from '@shared/types';
import { toTokenUsage, type ClaudeUsage } from '../adapters/claude-code-protocol';

export interface ClaudeTranscript extends NativeSessionSummary {
  file: string;
}

interface TranscriptLine {
  type?: string;
  cwd?: string;
  timestamp?: string;
  isMeta?: boolean;
  isSidechain?: boolean;
  customTitle?: string;
  aiTitle?: string;
  message?: { content?: string | Array<{ type?: string; text?: string }>; usage?: ClaudeUsage };
}

/** Titles are repeated along the file, so its two ends are enough for the list. */
const HEAD_BYTES = 256 * 1024;
const TAIL_BYTES = 128 * 1024;
/** Tool output between messages can be long: enough to hold the most recent ones. */
const MESSAGES_BYTES = 4 * 1024 * 1024;

function parseLines(text: string): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  for (const raw of text.split('\n')) {
    try {
      const parsed = JSON.parse(raw) as TranscriptLine | null;
      if (parsed && typeof parsed === 'object') lines.push(parsed);
    } catch {
      // A line cut by the read window, or one still being written.
    }
  }
  return lines;
}

/** The file's two ends, so one with tens of megabytes does not freeze the app. */
async function readEnds(path: string, headBytes: number, tailBytes: number): Promise<string> {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    const read = async (start: number, length: number): Promise<string> => {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, start);
      return buffer.toString('utf8', 0, bytesRead);
    };
    if (size <= headBytes + tailBytes) return await read(0, size);
    return `${await read(0, headBytes)}\n${await read(size - tailBytes, tailBytes)}`;
  } finally {
    await file.close();
  }
}

/** Programs that drive Claude Code wrap what the person wrote in tags, along with their notes. */
function unwrap(text: string): string {
  if (!text.startsWith('<')) return text;
  return text
    .replace(/<(system-reminder|system-note)>[\s\S]*?<\/\1>/g, '')
    .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?>/gi, '')
    .trim();
}

function toMessage(line: TranscriptLine): NativeSessionMessage | null {
  if (
    (line.type !== 'user' && line.type !== 'assistant') ||
    line.isMeta === true ||
    line.isSidechain === true
  ) {
    return null;
  }
  const content = line.message?.content;
  const raw = (
    typeof content === 'string'
      ? content
      : (content ?? [])
          .filter(block => block.type === 'text')
          .map(block => block.text ?? '')
          .join('\n')
  ).trim();
  const text = line.type === 'user' ? unwrap(raw) : raw;
  if (!text) return null;
  return { role: line.type === 'user' ? 'user' : 'agent', text };
}

async function summarize(id: string, file: string): Promise<ClaudeTranscript | null> {
  const lines = parseLines(await readEnds(file, HEAD_BYTES, TAIL_BYTES));
  const cwd = lines.find(line => line.cwd)?.cwd;
  const messages = lines
    .map(toMessage)
    .filter((message): message is NativeSessionMessage => message !== null);
  const opening = (messages.find(message => message.role === 'user') ?? messages[0])?.text;
  const last = (pick: (line: TranscriptLine) => string | undefined): string | undefined =>
    lines.map(pick).filter(Boolean).at(-1);
  const title = last(line => line.customTitle) ?? last(line => line.aiTitle) ?? opening;
  if (!cwd || !title) return null;
  const timestamp = last(line => line.timestamp);
  const updatedAt = timestamp ? Date.parse(timestamp) : 0;
  return { kind: 'claude', id, title, cwd, updatedAt, file };
}

export async function listClaudeTranscripts(
  projectsDirectory: string
): Promise<ClaudeTranscript[]> {
  const found: ClaudeTranscript[] = [];
  for (const project of await readdir(projectsDirectory, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    const dir = join(projectsDirectory, project.name);
    for (const name of await readdir(dir)) {
      const id = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/i.exec(name)?.[1];
      if (!id) continue;
      try {
        const summary = await summarize(id, join(dir, name));
        if (summary) found.push(summary);
      } catch {
        // Removed or locked while listing.
      }
    }
  }
  return found.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function readClaudeTranscript(
  file: string
): Promise<{ messages: NativeSessionMessage[]; contextTokens?: number }> {
  const lines = parseLines(await readEnds(file, 0, MESSAGES_BYTES));
  const usage = lines
    .filter(line => line.type === 'assistant' && line.isSidechain !== true)
    .map(line => line.message?.usage)
    .filter(Boolean)
    .at(-1);
  return {
    messages: lines
      .map(toMessage)
      .filter((message): message is NativeSessionMessage => message !== null),
    contextTokens: usage ? toTokenUsage(usage).totalTokens : undefined,
  };
}
