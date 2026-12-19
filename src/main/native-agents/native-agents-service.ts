/**
 * Native Agents Service — AI MANSION
 * Detects Claude Code, Codex and Antigravity, asks the user's permission to use each one, and
 * signs in through the agent's own official page. Passwords and tokens stay with the agent: this
 * service only starts the official program and reads what it answers.
 */

import { join } from 'node:path';
import type {
  NativeAgentKind,
  NativeAgentSource,
  NativeAgentStatus,
  NativeLoginState,
} from '@shared/types';
import { ValidationError } from '@shared/utils';
import { createAntigravityProcessEnv } from '../adapters/antigravity-protocol';
import {
  createClaudeProcessEnv,
  parseClaudeAuthStatusOutput,
} from '../adapters/claude-code-protocol';
import { createCodexProcessEnv } from '../adapters/codex-protocol';
import type { MansionDatabase } from '../persistence/database';
import { collectOutput, spawnAgent, type AgentProcess, type AgentSpawner } from './agent-process';
import { openCodexClient, type CodexClient } from './codex-client';
import { findConfiguredOrInstalled, WINGET_IDS } from './executable-discovery';

export const NATIVE_AGENT_KINDS: NativeAgentKind[] = ['claude', 'codex', 'antigravity'];

const NAMES: Record<NativeAgentKind, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
};

/** Sign-in pages the app may show or open; anything else an agent prints is ignored. */
const LOGIN_HOSTS: Record<NativeAgentKind, string[]> = {
  claude: ['claude.ai', 'claude.com', 'platform.claude.com', 'console.anthropic.com'],
  codex: ['auth.openai.com'],
  antigravity: ['accounts.google.com'],
};

const INSTALL_TIMEOUT_MS = 15 * 60_000;
const LOGIN_TIMEOUT_MS = 10 * 60_000;
/** How long to wait for the agent to print its page before showing the sign-in without a link */
const LOGIN_PAGE_WAIT_MS = 15_000;

export interface NativeAgentsDeps {
  database: MansionDatabase;
  env?: NodeJS.ProcessEnv;
  spawn?: AgentSpawner;
  openExternal(url: string): Promise<void>;
  onLogin(state: NativeLoginState): void;
  /** Configures and validates the app's accounts for this agent; returns the problem, if any */
  connect(kind: NativeAgentKind): Promise<string | null>;
  disconnect(kind: NativeAgentKind): Promise<void>;
}

interface SignIn {
  signIn: NativeAgentStatus['signIn'];
  account?: string;
  plan?: string;
}

interface ActiveLogin {
  state: NativeLoginState;
  stop: () => void;
  submitCode?: (code: string) => void;
}

function describeAccess(kind: NativeAgentKind): string[] {
  const name = NAMES[kind];
  return [
    `Executar o ${name} instalado neste computador, com a sua conta do Windows.`,
    `Perguntar ao ${name} se há login, qual é a conta e qual é o plano.`,
    `Listar as suas conversas do ${name} e abrir as que você escolher.`,
    `Enviar mensagens aos agentes da mansão usando a cota da sua assinatura.`,
    `Sua senha e seus tokens não são lidos nem copiados: o login fica com o próprio ${name}.`,
  ];
}

/** Installers need the regular Windows environment, but never the app's keys. */
function installerEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && !/key|token|secret|password/i.test(entry[0])
    )
  );
}

/** License texts as published in the packages' winget manifests. */
const PACKAGE_TERMS: Record<NativeAgentKind, string> = {
  claude: 'da Anthropic (licença proprietária)',
  codex: 'da OpenAI (licença Apache 2.0)',
  antigravity: 'do Google (licença proprietária, em antigravity.google/terms)',
};

function describeInstall(kind: NativeAgentKind): string[] {
  return [
    `Baixar e instalar o pacote oficial ${WINGET_IDS[kind]} pelo winget, o instalador da Microsoft.`,
    ...(kind === 'codex'
      ? [
          'Instalar também o ripgrep e o Visual C++ da Microsoft, de que ele precisa. O Windows pode pedir a sua permissão.',
        ]
      : []),
    `Aceitar, em seu nome, os termos ${PACKAGE_TERMS[kind]} e os do repositório do winget.`,
    'Nenhum programa além desses será alterado. Depois você ainda autoriza o uso e entra na sua conta.',
  ];
}

function officialLoginUrl(kind: NativeAgentKind, text: string): string | undefined {
  // The trailing space proves the address arrived whole.
  for (const match of text.matchAll(/(https:\/\/\S+)\s/g)) {
    const url = match[1]!;
    if (isOfficialLoginUrl(kind, url)) return url;
  }
  return undefined;
}

function isOfficialLoginUrl(kind: NativeAgentKind, raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && LOGIN_HOSTS[kind].includes(url.hostname);
  } catch {
    return false;
  }
}

export class NativeAgentsService {
  private readonly spawn: AgentSpawner;
  private readonly logins = new Map<NativeAgentKind, ActiveLogin>();
  private readonly installs = new Map<NativeAgentKind, Promise<void>>();

  constructor(private readonly deps: NativeAgentsDeps) {
    this.spawn = deps.spawn ?? spawnAgent;
  }

  list(): Promise<NativeAgentStatus[]> {
    return Promise.all(NATIVE_AGENT_KINDS.map(kind => this.status(kind)));
  }

  async authorize(kind: NativeAgentKind): Promise<NativeAgentStatus> {
    this.deps.database.central.setNativeAgentAuthorized(kind, true);
    this.audit(kind, 'native_agent_authorized');
    const status = await this.status(kind);
    if (status.signIn !== 'signed_in') return status;
    const problem = await this.deps.connect(kind);
    return { ...(await this.status(kind)), ...(problem ? { problem } : {}) };
  }

  /** Installs the official winget package. Call it only after the user confirmed the notice. */
  async install(kind: NativeAgentKind): Promise<NativeAgentStatus> {
    if (!this.find(kind)) {
      const running = this.installs.get(kind) ?? this.runInstall(kind);
      this.installs.set(kind, running);
      await running.finally(() => this.installs.delete(kind));
    }
    return this.status(kind);
  }

  private async runInstall(kind: NativeAgentKind): Promise<void> {
    this.audit(kind, 'native_agent_install_started');
    const { LOCALAPPDATA } = this.deps.env ?? process.env;
    const winget = join(LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps', 'winget.exe');
    const { exitCode } = await collectOutput(
      this.spawn(
        winget,
        [
          ...['install', '--id', WINGET_IDS[kind], '--exact', '--source', 'winget', '--silent'],
          ...['--accept-package-agreements', '--accept-source-agreements'],
          '--disable-interactivity',
        ],
        installerEnv()
      ),
      INSTALL_TIMEOUT_MS
    );
    const installed = this.find(kind) !== null;
    this.audit(kind, installed ? 'native_agent_installed' : 'native_agent_install_failed');
    if (installed) return;
    const name = NAMES[kind];
    if (exitCode === null) {
      throw new ValidationError(
        `Não foi possível usar o winget neste computador. Atualize o "Instalador de Aplicativo" na Microsoft Store e tente de novo.`
      );
    }
    if (exitCode !== 0) {
      const code = `0x${(exitCode >>> 0).toString(16).toUpperCase()}`;
      throw new ValidationError(`O winget não conseguiu instalar o ${name} (código ${code}).`);
    }
    throw new ValidationError(
      `O winget terminou, mas o ${name} não foi encontrado. Clique em "Procurar de novo".`
    );
  }

  async revoke(kind: NativeAgentKind): Promise<NativeAgentStatus> {
    this.deps.database.central.setNativeAgentAuthorized(kind, false);
    this.audit(kind, 'native_agent_revoked');
    await this.cancelLogin(kind);
    await this.deps.disconnect(kind);
    return this.status(kind);
  }

  /** Path of an agent the user authorized; anything that runs the program must go through here. */
  requireExecutable(kind: NativeAgentKind): string {
    if (!this.deps.database.central.isNativeAgentAuthorized(kind)) {
      throw new ValidationError(`Autorize o uso do ${NAMES[kind]} em Configurações de IA.`);
    }
    const found = this.find(kind);
    if (!found) throw new ValidationError(`O ${NAMES[kind]} não está instalado.`);
    return found.path;
  }

  async startLogin(kind: NativeAgentKind): Promise<NativeLoginState> {
    const executable = this.requireExecutable(kind);
    const current = this.logins.get(kind);
    if (current) return current.state;
    const login: ActiveLogin = {
      state: { kind, phase: 'starting', acceptsCode: kind === 'claude' },
      stop: () => undefined,
    };
    this.logins.set(kind, login);
    this.audit(kind, 'native_agent_login_started');
    this.update(login, {});
    const timer = setTimeout(() => {
      this.finish(login, 'failed', 'O tempo para entrar acabou. Tente de novo.');
    }, LOGIN_TIMEOUT_MS);
    const release = (stop: () => void) => (): void => {
      clearTimeout(timer);
      stop();
    };
    login.stop = release(() => undefined);
    try {
      if (kind === 'codex') await this.loginWithCodex(executable, login, release);
      else await this.loginWithCli(kind, executable, login, release);
    } catch {
      this.finish(login, 'failed', `O ${NAMES[kind]} não conseguiu iniciar o login.`);
    }
    return login.state;
  }

  submitLoginCode(kind: NativeAgentKind, code: string): void {
    const login = this.logins.get(kind);
    const trimmed = code.trim();
    if (!login?.submitCode || !trimmed || /[\r\n]/.test(trimmed) || trimmed.length > 4096) {
      throw new ValidationError('Nenhum login aguardando esse código.');
    }
    login.submitCode(trimmed);
    this.update(login, { message: 'Conferindo o código…' });
  }

  async reopenLoginPage(kind: NativeAgentKind): Promise<void> {
    const url = this.logins.get(kind)?.state.url;
    if (url) await this.deps.openExternal(url);
  }

  cancelLogin(kind: NativeAgentKind): Promise<void> {
    const login = this.logins.get(kind);
    if (login) this.finish(login, 'cancelled');
    return Promise.resolve();
  }

  dispose(): void {
    for (const login of this.logins.values()) login.stop();
    this.logins.clear();
  }

  // ------------------------------------------------------------------ status

  private async status(kind: NativeAgentKind): Promise<NativeAgentStatus> {
    const { central } = this.deps.database;
    const found = this.find(kind);
    const authorized = central.isNativeAgentAuthorized(kind);
    const rows = central.listProviderConfigs().filter(row => row.providerKind === kind);
    const base: NativeAgentStatus = {
      kind,
      name: NAMES[kind],
      installed: Boolean(found),
      source: found?.source,
      path: found?.path,
      authorized,
      access: describeAccess(kind),
      ...(found ? {} : { install: describeInstall(kind) }),
      signIn: 'unknown',
      ready: false,
      registrations: rows.filter(row => !row.settings.codexHome).length,
    };
    if (!found || !authorized) return base;
    const [version, signIn] = await Promise.all([
      this.readVersion(kind, found.path),
      this.readSignIn(kind, found.path).catch((): SignIn => ({ signIn: 'unknown' })),
    ]);
    const enabled = rows.filter(row => row.enabled);
    const ready = signIn.signIn === 'signed_in' && enabled.some(row => row.lastTestOk === true);
    const problem =
      signIn.signIn === 'unknown'
        ? `O ${NAMES[kind]} não respondeu.`
        : signIn.signIn === 'signed_in' && !ready
          ? (enabled.find(row => row.lastError)?.lastError ?? undefined)
          : undefined;
    return { ...base, version, ...signIn, ready, problem };
  }

  private find(kind: NativeAgentKind): { path: string; source: NativeAgentSource } | null {
    const configured = this.deps.database.central
      .listProviderConfigs()
      .filter(row => row.providerKind === kind)
      .map(row => row.binaryPath);
    return findConfiguredOrInstalled(kind, configured, this.deps.env ?? process.env);
  }

  private async readVersion(kind: NativeAgentKind, path: string): Promise<string | undefined> {
    const { stdout } = await collectOutput(this.run(kind, path, ['--version']));
    return /\d+\.\d+[^\s)]*/.exec(stdout)?.[0];
  }

  private async readSignIn(kind: NativeAgentKind, path: string): Promise<SignIn> {
    if (kind === 'codex') {
      const client = await openCodexClient(this.run(kind, path, ['app-server']));
      try {
        const { account } = await client.request<{
          account: { type: string; email?: string | null; planType?: string } | null;
        }>('account/read', { refreshToken: false });
        return account
          ? {
              signIn: 'signed_in',
              account: account.email ?? undefined,
              plan: account.planType,
            }
          : { signIn: 'signed_out' };
      } finally {
        client.close();
      }
    }
    if (kind === 'claude') {
      const { stdout } = await collectOutput(this.run(kind, path, ['auth', 'status']));
      const auth = parseClaudeAuthStatusOutput(stdout);
      if (!auth) return { signIn: 'unknown' };
      return auth.loggedIn
        ? { signIn: 'signed_in', account: auth.email, plan: auth.subscriptionType }
        : { signIn: 'signed_out' };
    }
    const { stdout, exitCode } = await collectOutput(this.run(kind, path, ['login', '--status']));
    if (exitCode === null) return { signIn: 'unknown' };
    return exitCode === 0
      ? { signIn: 'signed_in', account: /Signed in as (\S+@\S+)/.exec(stdout)?.[1] }
      : { signIn: 'signed_out' };
  }

  /**
   * Starts an authorized agent's official program, for the services that talk to it.
   * codexHome selects another Codex sign-in kept in its own folder (an app account's setting).
   */
  launch(
    kind: NativeAgentKind,
    args: string[],
    cwd?: string,
    options: { codexHome?: string } = {}
  ): AgentProcess {
    return this.run(kind, this.requireExecutable(kind), args, cwd, options.codexHome);
  }

  private run(
    kind: NativeAgentKind,
    path: string,
    args: string[],
    cwd?: string,
    codexHome?: string
  ): AgentProcess {
    const env =
      kind === 'codex'
        ? createCodexProcessEnv(codexHome)
        : kind === 'claude'
          ? createClaudeProcessEnv()
          : createAntigravityProcessEnv();
    return this.spawn(path, args, env, cwd);
  }

  // ------------------------------------------------------------------- login

  private async loginWithCodex(
    executable: string,
    login: ActiveLogin,
    release: (stop: () => void) => () => void
  ): Promise<void> {
    const child = this.run('codex', executable, ['app-server']);
    const session: { client?: CodexClient; loginId?: string } = {};
    login.stop = release(() => {
      const { client, loginId } = session;
      if (client && loginId) {
        // Frees the local callback port even if the process takes a moment to end.
        void client
          .request('account/login/cancel', { loginId })
          .catch(() => undefined)
          .finally(() => client.close());
      } else {
        child.kill();
      }
    });
    child.on('exit', () => this.finish(login, 'failed', 'O Codex encerrou antes do fim do login.'));
    const client = await openCodexClient(child, (method, params) => {
      if (method !== 'account/login/completed') return;
      const { success } = params as { success?: boolean };
      session.loginId = undefined;
      if (success) void this.complete(login);
      else this.finish(login, 'failed', 'O login não foi concluído na página da OpenAI.');
    });
    session.client = client;
    const started = await client.request<{ loginId: string; authUrl: string }>(
      'account/login/start',
      { type: 'chatgpt' }
    );
    if (!this.isActive(login)) {
      client.close();
      return;
    }
    session.loginId = started.loginId;
    if (!isOfficialLoginUrl('codex', started.authUrl)) {
      this.finish(login, 'failed', 'O Codex indicou uma página de login desconhecida.');
      return;
    }
    this.update(login, { phase: 'waiting', url: started.authUrl });
    await this.deps.openExternal(started.authUrl);
  }

  /** Claude Code and Antigravity open the browser themselves and end when the sign-in is done. */
  private loginWithCli(
    kind: 'claude' | 'antigravity',
    executable: string,
    login: ActiveLogin,
    release: (stop: () => void) => () => void
  ): Promise<void> {
    const child = this.run(kind, executable, kind === 'claude' ? ['auth', 'login'] : ['login']);
    login.stop = release(() => child.kill());
    child.stdin.on('error', () => undefined);
    let codeSent = false;
    if (kind === 'claude') {
      login.submitCode = code => {
        codeSent = true;
        child.stdin.write(`${code}\n`);
      };
    }
    return new Promise(resolve => {
      let output = '';
      const showPage = (url?: string): void => {
        if (login.state.phase === 'starting' && this.isActive(login)) {
          this.update(login, { phase: 'waiting', url });
        }
        clearTimeout(wait);
        resolve();
      };
      const wait = setTimeout(() => showPage(), LOGIN_PAGE_WAIT_MS);
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        output = (output + chunk).slice(-16_384);
        const url = officialLoginUrl(kind, output);
        if (url) showPage(url);
      });
      child.stderr.on('data', () => {
        if (codeSent && this.isActive(login)) {
          this.update(login, {
            message: 'O código não foi aceito. Copie o código inteiro da página e tente de novo.',
          });
        }
      });
      const ended = (success: boolean): void => {
        clearTimeout(wait);
        resolve();
        if (success) void this.complete(login);
        else this.finish(login, 'failed', `O login no ${NAMES[kind]} não foi concluído.`);
      };
      child.on('error', () => ended(false));
      child.on('exit', code => ended(code === 0));
    });
  }

  /** The agent says it is done: confirm the account is really there, then set the app up. */
  private async complete(login: ActiveLogin): Promise<void> {
    if (!this.isActive(login)) return;
    const { kind } = login.state;
    this.update(login, { message: 'Conferindo a conta…' });
    const signIn = await this.readSignIn(kind, this.requireExecutable(kind)).catch(() => null);
    if (signIn?.signIn !== 'signed_in') {
      this.finish(login, 'failed', `O ${NAMES[kind]} não confirmou o login. Tente de novo.`);
      return;
    }
    if (!this.isActive(login)) return;
    const problem = await this.deps.connect(kind).catch((error: unknown) => String(error));
    this.finish(login, 'done', problem ?? undefined);
  }

  private isActive(login: ActiveLogin): boolean {
    return this.logins.get(login.state.kind) === login;
  }

  private update(login: ActiveLogin, patch: Partial<NativeLoginState>): void {
    login.state = { ...login.state, message: undefined, ...patch };
    this.deps.onLogin(login.state);
  }

  private finish(
    login: ActiveLogin,
    phase: 'done' | 'failed' | 'cancelled',
    message?: string
  ): void {
    if (!this.isActive(login)) return;
    this.logins.delete(login.state.kind);
    login.stop();
    this.audit(login.state.kind, `native_agent_login_${phase}`);
    this.update(login, { phase, message, url: undefined });
  }

  private audit(kind: NativeAgentKind, action: string): void {
    this.deps.database.appendAuditLog({
      component: 'native-agents',
      action,
      agentId: kind,
      payload: {},
    });
  }
}
