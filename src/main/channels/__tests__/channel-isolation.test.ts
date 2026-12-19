/**
 * FARM-B: channel isolation and cross-channel access attempts (ADR-013).
 * Real SQLite file, real orchestrator; the provider is a scripted adapter (mock).
 */
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OrganizationService } from '../../orchestration/organization-service';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Channel, OrganizationalAgentProfile } from '@shared/types';
import { CHANNEL_WORKSPACE_FOLDERS } from '@shared/types';
import { ChannelScopeError, isPathInside } from '../channel-scope';
import {
  createFarmHarness,
  ScriptedFarmAdapter,
  waitUntil,
  type FarmHarness,
} from './farm-harness';

function addAccount(h: FarmHarness, id: string, adapterId: string): void {
  const now = Date.now();
  h.db.central.saveProviderConfig({
    id,
    adapterId,
    providerKind: 'hermes',
    name: id,
    enabled: true,
    defaultModel: 'model-default',
    settings: {},
    createdAt: now,
    updatedAt: now,
  });
}

describe('Video Production Farm — isolamento por canal (FARM-B)', () => {
  let h: FarmHarness;
  let chA: Channel;
  let chB: Channel;
  let roleWriter: string;
  let agentA: OrganizationalAgentProfile;
  let agentB: OrganizationalAgentProfile;

  beforeEach(() => {
    h = createFarmHarness();
    addAccount(h, 'acct_shared', 'hermes');
    chA = h.channels.saveChannel({
      name: 'Astronomia Fácil',
      settings: { niche: 'astronomia', brand: { voiceAndTone: 'didático' } },
    });
    chB = h.channels.saveChannel({
      name: 'Receitas Rápidas',
      settings: { niche: 'culinária', brand: { voiceAndTone: 'descontraído' } },
    });
    h.channels.grantAccount(chA.id, 'acct_shared');
    h.channels.grantAccount(chB.id, 'acct_shared');
    roleWriter = h.org.saveRole({
      name: 'Redator',
      responsibilities: ['Escrever'],
      systemInstructions: 'Escreva com clareza.',
    }).id;
    // Same provider account, different agents and models per channel (spec test 4).
    agentA = h.channels.createAgent(chA.id, {
      name: 'Redatora A',
      roleId: roleWriter,
      providerAdapterId: 'hermes',
      providerConfigId: 'acct_shared',
      modelId: 'model-a',
    });
    agentB = h.channels.createAgent(chB.id, {
      name: 'Redatora B',
      roleId: roleWriter,
      providerAdapterId: 'hermes',
      providerConfigId: 'acct_shared',
      modelId: 'model-b',
    });
  });

  afterEach(async () => {
    await h.dispose();
  });

  it('1. cria canais com id permanente, workspace próprio e migração v10', () => {
    expect(h.db.getAppliedMigrations().map(m => m.name)).toContain('v10_video_farm_channels');
    expect(chA.id).toMatch(/^ch_[0-9a-f]{32}$/);
    expect(chA.slug).toBe('astronomia-facil');
    expect(chA.workspaceRoot).not.toBe(chB.workspaceRoot);
    for (const folder of CHANNEL_WORKSPACE_FOLDERS) {
      expect(existsSync(join(chA.workspaceRoot, folder))).toBe(true);
      expect(existsSync(join(chB.workspaceRoot, folder))).toBe(true);
    }
    expect(chA.settings.publishing.requireHumanApproval).toBe(true);
    expect(() =>
      h.channels.saveChannel({ id: chA.id, name: chA.name, slug: 'outro-slug' })
    ).toThrow(/permanente/);
  });

  it('2. publicação automática exige autorização explícita do Master', () => {
    expect(() =>
      h.channels.saveChannel({
        name: 'Canal Auto',
        settings: { publishing: { requireHumanApproval: false } },
      })
    ).toThrow(/autorização explícita/);
  });

  it('3. workspace recusa "..", caminho absoluto, pasta de outro canal e junção para fora', () => {
    const ws = h.workspaces;
    const written = ws.writeFile(chA.id, 'scripts/roteiro.md', '# A');
    expect(written.startsWith(chA.workspaceRoot)).toBe(true);
    expect(ws.listFiles(chA.id).map(f => f.relativePath)).toEqual(['scripts/roteiro.md']);
    expect(ws.listFiles(chB.id)).toEqual([]);

    expect(() => ws.resolveInside(chA.id, `../${chB.id}/scripts/x.md`)).toThrow(ChannelScopeError);
    expect(() => ws.resolveInside(chA.id, join(chB.workspaceRoot, 'x.md'))).toThrow(/absoluto/);
    expect(() => ws.resolveInside(chA.id, 'C:/Windows/system32/x')).toThrow(/absoluto/);
    expect(() => ws.resolveInside(chA.id, 'scripts/CON')).toThrow(/reservado/);
    expect(() => ws.assertAbsoluteInside(chA.id, join(chB.workspaceRoot, 'scripts'))).toThrow(
      ChannelScopeError
    );

    // A junction inside channel A that points at channel B must not be usable.
    const link = join(chA.workspaceRoot, 'assets', 'atalho');
    symlinkSync(join(chB.workspaceRoot, 'scripts'), link, 'junction');
    writeFileSync(join(chB.workspaceRoot, 'scripts', 'segredo.md'), 'B');
    expect(() => ws.readFile(chA.id, 'assets/atalho/segredo.md')).toThrow(/junção/);
    expect(() => ws.writeFile(chA.id, 'assets/atalho/novo.md', 'x')).toThrow(/junção/);
    expect(ws.listFiles(chA.id).some(f => f.relativePath.includes('segredo'))).toBe(false);
  });

  it('4. memória do canal não vaza: leitura, escrita e composição de prompt', () => {
    const memA = h.channels.saveKnowledge(chA.id, {
      kind: 'style_guide',
      title: 'Tom',
      content: 'SEGREDO-A: sempre citar a NASA',
      pinned: true,
    });
    h.channels.saveKnowledge(chB.id, {
      kind: 'style_guide',
      title: 'Tom',
      content: 'SEGREDO-B: sempre citar a vovó',
      pinned: true,
    });

    expect(h.db.channels.getKnowledge(chB.id, memA.id)).toBeNull();
    expect(h.db.channels.listKnowledge(chB.id).map(k => k.content)).toEqual([
      'SEGREDO-B: sempre citar a vovó',
    ]);
    expect(() =>
      h.db.channels.saveKnowledge(chB.id, { id: memA.id, kind: 'memory', title: 'x', content: 'y' })
    ).toThrow(ChannelScopeError);
    expect(h.db.channels.deleteKnowledge(chB.id, memA.id)).toBe(false);

    const snapA = h.org.prompts.composeSnapshot({ agentProfileId: agentA.id, channelId: chA.id });
    expect(snapA.channelId).toBe(chA.id);
    expect(snapA.composedSystemPrompt).toContain('SEGREDO-A');
    expect(snapA.composedSystemPrompt).not.toContain('SEGREDO-B');
    expect(snapA.composedSystemPrompt).not.toContain('Receitas Rápidas');
    expect(() =>
      h.org.prompts.composeSnapshot({ agentProfileId: agentA.id, channelId: chB.id })
    ).toThrow(ChannelScopeError);
  });

  it('5. credenciais: agente só usa conta autorizada no canal', () => {
    addAccount(h, 'acct_only_b', 'hermes');
    h.channels.grantAccount(chB.id, 'acct_only_b');
    expect(() =>
      h.channels.createAgent(chA.id, {
        name: 'Intrusa',
        providerAdapterId: 'hermes',
        providerConfigId: 'acct_only_b',
      })
    ).toThrow(/não está autorizada/);
    expect(() => h.channels.revokeAccount(chA.id, 'acct_shared')).toThrow(/agentes ativos/);
  });

  it('6. referências cruzadas no repositório são bloqueadas', () => {
    expect(() =>
      h.channels.createAgent(chA.id, {
        name: 'Supervisionada',
        providerAdapterId: 'hermes',
        providerConfigId: 'acct_shared',
        supervisorProfileId: agentB.id,
      })
    ).toThrow(ChannelScopeError);
    expect(() =>
      h.org.saveProject({
        channelId: chA.id,
        name: 'P',
        objective: 'x',
        memberProfileIds: [agentB.id],
      })
    ).toThrow(ChannelScopeError);
    expect(() =>
      h.org.saveWorkflow({
        channelId: chA.id,
        name: 'W',
        steps: [
          {
            orderIndex: 0,
            key: 's1',
            name: 'Etapa',
            assigneeType: 'agent_profile',
            assigneeProfileId: agentB.id,
            instructions: 'x',
          },
        ],
      })
    ).toThrow(ChannelScopeError);
    // Moving an agent to another channel is refused (duplicate instead).
    expect(() => h.org.saveAgentProfile({ ...agentA, channelId: chB.id })).toThrow(
      ChannelScopeError
    );
    // Project folder outside the channel workspace is refused.
    expect(() =>
      h.org.saveProject({
        channelId: chA.id,
        name: 'P2',
        objective: 'x',
        workspaceRoot: chB.workspaceRoot,
      })
    ).toThrow(/workspace do canal|rejeitado/);
  });

  it('7. duplicar agente copia configuração, não memória nem personagem', () => {
    const copy = h.channels.duplicateAgent(chA.id, agentA.id, { name: 'Redatora A2' });
    expect(copy.id).not.toBe(agentA.id);
    expect(copy.channelId).toBe(chA.id);
    expect(copy.modelId).toBe('model-a');
    expect(copy.characterId).toBeUndefined();
    expect(copy.sessionConfig).toEqual({ isolateSession: true, memoryScope: 'isolated' });
    const crossed = h.channels.duplicateAgent(chA.id, agentA.id, {
      name: 'Redatora em B',
      targetChannelId: chB.id,
    });
    expect(crossed.channelId).toBe(chB.id);
    expect(() => h.channels.duplicateAgent(chB.id, agentA.id, { name: 'errado' })).toThrow(
      ChannelScopeError
    );
  });

  it('8. produção paralela em dois canais com o mesmo provedor: equipes e contexto separados', async () => {
    const adapter = new ScriptedFarmAdapter('hermes', call => {
      const channel = call.sessionConfig.instructions?.includes('Astronomia') ? 'A' : 'B';
      return `ENTREGA-${channel} modelo=${call.sessionConfig.model}`;
    });
    h.registry.registerAdapter(adapter, { id: 'hermes', name: 'Hermes', enabled: true });
    await h.registry.checkAdapterHealth('hermes');

    const mkWorkflow = (channelId: string) =>
      h.org.saveWorkflow({
        channelId,
        name: 'Pesquisa → Roteiro',
        steps: [
          {
            orderIndex: 0,
            key: 'pesquisa',
            name: 'Pesquisa',
            assigneeType: 'role',
            roleId: roleWriter,
            instructions: 'Pesquise.',
          },
          {
            orderIndex: 1,
            key: 'roteiro',
            name: 'Roteiro',
            assigneeType: 'role',
            roleId: roleWriter,
            dependsOnStepKeys: ['pesquisa'],
            instructions: 'Escreva o roteiro.',
          },
        ],
      });
    const wfA = mkWorkflow(chA.id);
    const wfB = mkWorkflow(chB.id);
    const pA = h.org.saveProject({
      channelId: chA.id,
      name: 'Vídeo A',
      objective: 'Buracos negros',
      workflowId: wfA.id,
    });
    const pB = h.org.saveProject({
      channelId: chB.id,
      name: 'Vídeo B',
      objective: 'Bolo de caneca',
      workflowId: wfB.id,
    });
    expect(pA.workspaceRoot).toBe(chA.workspaceRoot);

    // A workflow of channel B cannot run in a project of channel A.
    expect(() =>
      h.orchestrator.startProjectWorkflow({ projectId: pA.id, workflowId: wfB.id })
    ).toThrow(ChannelScopeError);

    const runA = h.orchestrator.startProjectWorkflow({ projectId: pA.id, autoExecute: false });
    const runB = h.orchestrator.startProjectWorkflow({ projectId: pB.id, autoExecute: false });
    expect(runA.tasks.every(t => t.assigneeProfileId === agentA.id)).toBe(true);
    expect(runB.tasks.every(t => t.assigneeProfileId === agentB.id)).toBe(true);

    void h.orchestrator.processQueue();
    const done = (ids: string[]) => ids.every(id => h.db.getTask(id)?.status === 'completed');
    await waitUntil(() => done([...runA.tasks, ...runB.tasks].map(t => t.id)));

    for (const call of adapter.calls) {
      const isA = call.sessionConfig.model === 'model-a';
      const own = isA ? 'Astronomia Fácil' : 'Receitas Rápidas';
      const other = isA ? 'Receitas Rápidas' : 'Astronomia Fácil';
      expect(call.sessionConfig.instructions).toContain(own);
      expect(call.sessionConfig.instructions).not.toContain(other);
      expect(call.message).not.toContain(isA ? 'ENTREGA-B' : 'ENTREGA-A');
    }
    // The second step of each channel received its own upstream output.
    const roteiroA = adapter.calls.find(
      c => c.sessionConfig.model === 'model-a' && c.message.includes('Roteiro')
    );
    expect(roteiroA?.message).toContain('ENTREGA-A');

    for (const t of runA.tasks) expect(h.db.getTask(t.id)?.channelId).toBe(chA.id);
    for (const t of runB.tasks) expect(h.db.getTask(t.id)?.channelId).toBe(chB.id);
    const delivA = h.db.org.listDeliverableVersions({ channelId: chA.id });
    const delivB = h.db.org.listDeliverableVersions({ channelId: chB.id });
    expect(delivA.every(d => d.output.includes('ENTREGA-A'))).toBe(true);
    expect(delivB.every(d => d.output.includes('ENTREGA-B'))).toBe(true);
    const handoffsA = h.db.org.listHandoffs({ workflowRunId: runA.workflowRunId });
    expect(handoffsA.length).toBeGreaterThan(0);
    expect(handoffsA.every(x => x.channelId === chA.id)).toBe(true);

    // Cross-channel attempts on finished work.
    const taskA = runA.tasks[0]!.id;
    const taskB = runB.tasks[0]!.id;
    expect(() =>
      h.db.org.createHandoffIdempotent({
        idempotencyKey: 'cross',
        fromTaskId: taskB,
        toTaskId: taskA,
        status: 'pending',
      } as never)
    ).toThrow(ChannelScopeError);
    expect(() => h.db.updateTask(taskA, { channelId: chB.id })).toThrow(ChannelScopeError);
    expect(() => h.orchestrator.reassignTaskProfile(taskA, agentB.id)).toThrow(ChannelScopeError);
  });

  it('9. orquestrador global vê só metadados; conteúdo exige concessão do Master', async () => {
    const adapter = new ScriptedFarmAdapter('hermes', () => 'CONTEUDO-PRIVADO-A');
    h.registry.registerAdapter(adapter, { id: 'hermes', name: 'Hermes', enabled: true });
    await h.registry.checkAdapterHealth('hermes');
    h.channels.saveKnowledge(chA.id, { kind: 'memory', title: 'm', content: 'MEMORIA-PRIVADA-A' });
    const wf = h.org.saveWorkflow({
      channelId: chA.id,
      name: 'Uma etapa',
      steps: [
        {
          orderIndex: 0,
          key: 's',
          name: 'Etapa',
          assigneeType: 'role',
          roleId: roleWriter,
          instructions: 'Faça.',
        },
      ],
    });
    const p = h.org.saveProject({
      channelId: chA.id,
      name: 'Vídeo',
      objective: 'x',
      workflowId: wf.id,
    });
    const run = h.orchestrator.startProjectWorkflow({ projectId: p.id, autoExecute: true });
    await waitUntil(() => h.db.getTask(run.tasks[0]!.id)?.status === 'completed');

    const overview = h.channels.getFarmOverview();
    const serialized = JSON.stringify(overview);
    expect(overview.totals.channels).toBe(2);
    expect(overview.channels.find(c => c.channelId === chA.id)?.tasks.completed).toBe(1);
    expect(serialized).not.toContain('CONTEUDO-PRIVADO-A');
    expect(serialized).not.toContain('MEMORIA-PRIVADA-A');

    expect(() =>
      h.channels.getChannelContent({
        channelId: chA.id,
        requester: 'global_orchestrator',
        reason: '',
        grantedBy: 'master',
      })
    ).toThrow(ChannelScopeError);
    const content = h.channels.getChannelContent({
      channelId: chA.id,
      requester: 'global_orchestrator',
      reason: 'auditoria do Master',
      grantedBy: 'master',
    });
    expect(content.tasks.every(t => t.channelId === chA.id)).toBe(true);
    const audit = h.db.listAuditLogsByActions(['channel_content_accessed']);
    expect(
      audit[0]?.channelId ?? (audit[0]?.payload as { requester?: string })?.requester
    ).toBeTruthy();
  });

  it('10. raiz de arquivos falha fechada e canal pausado não executa', async () => {
    const adapter = new ScriptedFarmAdapter('hermes', () => 'ok');
    h.registry.registerAdapter(adapter, { id: 'hermes', name: 'Hermes', enabled: true });
    await h.registry.checkAdapterHealth('hermes');
    const wf = h.org.saveWorkflow({
      channelId: chA.id,
      name: 'W',
      steps: [
        {
          orderIndex: 0,
          key: 's',
          name: 'Etapa',
          assigneeType: 'role',
          roleId: roleWriter,
          instructions: 'x',
          retryPolicy: {
            maxRetries: 0,
            maxRevisions: 0,
            timeoutMs: 60_000,
            onFailure: 'fail',
            escalateToSupervisor: false,
          },
        },
      ],
    });
    const p = h.org.saveProject({
      channelId: chA.id,
      name: 'V',
      objective: 'x',
      workflowId: wf.id,
    });
    const run = h.orchestrator.startProjectWorkflow({ projectId: p.id, autoExecute: false });
    const taskId = run.tasks[0]!.id;
    const task = h.db.getTask(taskId)!;
    // Simulate a tampered task pointing at channel B's folder.
    h.db.updateTask(taskId, { metadata: { ...task.metadata, allowedRoots: [chB.workspaceRoot] } });
    await h.orchestrator.executeTask(taskId);
    expect(h.db.getTask(taskId)?.status).toBe('failed');
    expect(adapter.calls).toHaveLength(0);

    h.channels.setChannelStatus(chA.id, 'paused');
    expect(() => h.orchestrator.startProjectWorkflow({ projectId: p.id })).toThrow(
      /não está ativo/
    );
  });

  it('11. cancelamento real de tarefa de canal chama cancelTurn no runtime', async () => {
    const adapter = new ScriptedFarmAdapter('hermes', () => 'demorado', 1500);
    h.registry.registerAdapter(adapter, { id: 'hermes', name: 'Hermes', enabled: true });
    await h.registry.checkAdapterHealth('hermes');
    const wf = h.org.saveWorkflow({
      channelId: chA.id,
      name: 'W',
      steps: [
        {
          orderIndex: 0,
          key: 's',
          name: 'Etapa',
          assigneeType: 'role',
          roleId: roleWriter,
          instructions: 'x',
          retryPolicy: {
            maxRetries: 0,
            maxRevisions: 0,
            timeoutMs: 60_000,
            onFailure: 'fail',
            escalateToSupervisor: false,
          },
        },
      ],
    });
    const p = h.org.saveProject({
      channelId: chA.id,
      name: 'V',
      objective: 'x',
      workflowId: wf.id,
    });
    const run = h.orchestrator.startProjectWorkflow({ projectId: p.id, autoExecute: false });
    const taskId = run.tasks[0]!.id;
    const exec = h.orchestrator.executeTask(taskId);
    await waitUntil(() => adapter.calls.length === 1);
    expect(await h.orchestrator.cancelTask(taskId)).toBe(true);
    await exec;
    expect(adapter.cancelled).toHaveLength(1);
    expect(h.db.getTask(taskId)?.status).toBe('cancelled');
  });

  it('12. conversas: histórico consultado só dentro do canal', () => {
    h.db.createSessionRecord({
      id: 's-a',
      characterId: 'hermes',
      agentId: 'hermes',
      channelId: chA.id,
    });
    h.db.createSessionRecord({
      id: 's-b',
      characterId: 'hermes',
      agentId: 'hermes',
      channelId: chB.id,
    });
    h.db.appendConversationMessage({
      id: 'm1',
      characterId: 'hermes',
      sessionId: 's-b',
      role: 'user',
      content: 'conversa do canal B',
      timestamp: Date.now(),
    } as never);
    expect(h.db.getSessionRecord('s-a')?.channelId).toBe(chA.id);
    expect(h.db.listChannelSessionIds(chA.id)).toEqual(['s-a']);
    expect(() => h.db.getChannelConversationHistory(chA.id, 's-b')).toThrow(ChannelScopeError);
    expect(h.db.getChannelConversationHistory(chB.id, 's-b').map(m => m.content)).toEqual([
      'conversa do canal B',
    ]);
  });

  it('13. canais, equipes, memória e escopos sobrevivem ao reinício', () => {
    h.channels.saveKnowledge(chA.id, { kind: 'lesson', title: 'L', content: 'persistida' });
    h.reopen();
    expect(
      h.channels
        .listChannels()
        .map(c => c.name)
        .sort()
    ).toEqual(['Astronomia Fácil', 'Receitas Rápidas']);
    expect(h.channels.listTeam(chA.id).map(a => a.id)).toEqual([agentA.id]);
    expect(h.channels.listKnowledge(chA.id).map(k => k.content)).toEqual(['persistida']);
    expect(h.db.channels.isAccountGranted(chB.id, 'acct_shared')).toBe(true);
  });

  it('14. ferramentas: agente recebe só a interseção cargo × canal (default deny)', () => {
    const role = h.org.saveRole({
      name: 'Editor',
      responsibilities: ['Editar'],
      farmTools: ['farm.ffmpeg', 'farm.tts.sapi'],
    });
    const editor = h.channels.createAgent(chA.id, {
      name: 'Editor A',
      roleId: role.id,
      providerAdapterId: 'hermes',
      providerConfigId: 'acct_shared',
    });
    expect(h.channels.resolveAgentFarmTools(chA.id, editor.id)).toEqual([]);
    h.channels.setToolGrant(chA.id, 'farm.ffmpeg', true, { crf: 20 });
    h.channels.setToolGrant(chB.id, 'farm.tts.sapi', true);
    expect(h.channels.resolveAgentFarmTools(chA.id, editor.id)).toEqual(['farm.ffmpeg']);
    expect(() => h.channels.resolveAgentFarmTools(chB.id, editor.id)).toThrow(ChannelScopeError);
    expect(() => h.channels.setToolGrant(chA.id, 'farm.ffmpeg', true, { senha: 'x' })).toThrow(
      /não aceita/
    );
    expect(() => h.channels.setToolGrant(chA.id, 'farm.inexistente', true)).toThrow(/desconhecida/);
  });

  it('15. arquivar canal bloqueia novas alterações', () => {
    mkdirSync(join(chB.workspaceRoot, 'published'), { recursive: true });
    h.channels.setChannelStatus(chB.id, 'archived');
    expect(() =>
      h.channels.createAgent(chB.id, { name: 'Nova', providerAdapterId: 'hermes' })
    ).toThrow(/arquivado/);
    expect(() =>
      h.channels.saveKnowledge(chB.id, { kind: 'memory', title: 't', content: 'c' })
    ).toThrow(/arquivado/);
  });

  it('16. permissões efetivas: agente de canal fica no seu workspace; agente global não alcança canais', () => {
    const channelPerms = h.org.computeEffectivePermissions(agentA.id);
    expect(channelPerms.allowRead.length).toBeGreaterThan(0);
    for (const root of channelPerms.allowRead) {
      expect(isPathInside(chA.workspaceRoot, root)).toBe(true);
      expect(isPathInside(chB.workspaceRoot, root)).toBe(false);
    }
    for (const root of channelPerms.allowWrite ?? []) {
      expect(isPathInside(chA.workspaceRoot, root)).toBe(true);
    }

    // The shared library is the only folder outside the channel, and it reaches every agent.
    const library = join(h.workspaces.root, '..', 'Biblioteca');
    const withLibrary = new OrganizationService({
      database: h.db,
      registry: h.registry,
      channelWorkspacesRoot: h.workspaces.root,
      sharedLibrary: { root: library, promptLayer: () => `Pasta: ${library}` },
    });
    const shared = withLibrary.computeEffectivePermissions(agentA.id).allowRead;
    expect(shared.filter(r => !isPathInside(chA.workspaceRoot, r))).toEqual([library]);
    expect(
      withLibrary.prompts.composeSnapshot({ agentProfileId: agentA.id, channelId: chA.id })
        .composedSystemPrompt
    ).toContain(`### Biblioteca compartilhada\nPasta: ${library}`);

    const global = h.org.saveAgentProfile({ name: 'Global', providerAdapterId: 'hermes' });
    const globalPerms = h.org.computeEffectivePermissions(global.id);
    // The base policy root contains the channel workspaces, so they must be explicitly denied.
    expect(globalPerms.denyPaths).toContain(h.workspaces.root);
    expect(globalPerms.allowRead.some(r => isPathInside(h.workspaces.root, r))).toBe(false);

    // A global project cannot point into a channel workspace.
    expect(() =>
      h.org.saveProject({ name: 'Intruso', objective: 'x', workspaceRoot: chA.workspaceRoot })
    ).toThrow(/workspace de um canal/);
  });
});
