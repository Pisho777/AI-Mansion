/**
 * Native agents — AI MANSION
 * Agents that run on the user's own subscription through their official program and sign-in.
 */

export type NativeAgentKind = 'claude' | 'codex' | 'antigravity';

/** Where the program was found */
export type NativeAgentSource =
  'path' | 'installer' | 'winget' | 'npm' | 'desktop_app' | 'vscode' | 'configured';

export interface NativeAgentStatus {
  kind: NativeAgentKind;
  name: string;
  installed: boolean;
  source?: NativeAgentSource;
  path?: string;
  version?: string;
  /** The user allowed AI MANSION to use this agent. Nothing but its presence is read before that. */
  authorized: boolean;
  /** What the integration reads and runs, shown before the user authorizes it */
  access: string[];
  /** What installing it does, shown before asking for confirmation; absent when installed */
  install?: string[];
  signIn: 'signed_in' | 'signed_out' | 'unknown';
  /** Account and plan as reported by the agent itself */
  account?: string;
  plan?: string;
  /** Installed, authorized, signed in and answering */
  ready: boolean;
  problem?: string;
  /** Accounts registered in the app that share this one sign-in of the Windows user */
  registrations: number;
}

export interface NativeLoginState {
  kind: NativeAgentKind;
  phase: 'starting' | 'waiting' | 'done' | 'failed' | 'cancelled';
  /** Official sign-in page, already opened in the default browser */
  url?: string;
  /** The page may show a code that has to be pasted back */
  acceptsCode: boolean;
  message?: string;
}

/** A conversation kept by the agent itself, started in the app or anywhere else */
export interface NativeSessionSummary {
  kind: NativeAgentKind;
  id: string;
  title: string;
  /** Folder the conversation works in */
  cwd: string;
  updatedAt: number;
}

export interface NativeSessionMessage {
  role: 'user' | 'agent';
  text: string;
}

export interface NativeSessionDetail {
  session: NativeSessionSummary;
  /** Most recent messages, oldest first */
  messages: NativeSessionMessage[];
  /** The agent itself accepted to reopen the conversation; finding its history is not enough */
  resumable: boolean;
  /** Tokens the agent reads again on the next message, when it is known before continuing */
  contextTokens?: number;
  /** Why it cannot be continued */
  reason?: string;
}

/** One limit of the subscription, as the agent reports it */
export interface NativeQuotaWindow {
  /** Models that share this limit, when the agent has more than one group */
  group?: string;
  usedPercent: number;
  windowMinutes?: number;
  resetsAt?: number;
}
