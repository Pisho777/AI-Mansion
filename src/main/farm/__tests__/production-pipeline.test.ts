/**
 * FARM-D/E: production pipeline template and the media tool layer driven by agent requests.
 * Real SQLite and orchestrator; provider and media executables are scripted (mock).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Channel } from '@shared/types';
import {
  createFarmHarness,
  ScriptedFarmAdapter,
  waitUntil,
  type FarmHarness,
} from '../../channels/__tests__/farm-harness';
import { FarmMediaService, readWavInfo, type MediaRunner } from '../media-service';
import { VIDEO_PIPELINE_STEP_KEYS } from '../video-pipeline';
import { seedVideoProductionRoles, VIDEO_ROLE_DEFINITIONS } from '../video-roles';

/** 1 second of 16-bit mono silence at 22050 Hz. */
function silentWav(seconds = 1, rate = 22050): Buffer {
  const data = Buffer.alloc(rate * 2 * seconds);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Scripted stand-ins for powershell (SAPI), python (Pillow) and filmcraft-cli. */
const scriptedRunner: MediaRunner = async (file, args, options) => {
  await Promise.resolve();
  if (file === 'powershell.exe') {
    writeFileSync(options.env?.FARM_TTS_OUT as string, silentWav(2));
    return { code: 0, stdout: 'VOICE=Microsoft Maria Desktop\n', stderr: '' };
  }
  if (file === 'python') {
    const a = JSON.parse(readFileSync(args[3], 'utf8')) as {
      out: string;
      width: number;
      height: number;
    };
    writeFileSync(a.out, 'PNG');
    return {
      code: 0,
      stdout: JSON.stringify({ width: a.width, height: a.height, contrast: 12.6 }),
      stderr: '',
    };
  }
  if (file.endsWith('filmcraft-cli.exe')) {
    const lines = readFileSync(args[1], 'utf8')
      .split('\n')
      .map(
        l =>
          JSON.parse(l) as {
            id: string;
            params: { paths?: string[]; path?: string };
          }
      );
    const imported = lines.find(l => l.id === 'file.import')?.params.paths ?? [];
    const out = lines.find(l => l.id === 'file.exportMedia')?.params.path as string;
    writeFileSync(out, 'MP4');
    writeFileSync(out.replace(/\.mp4$/, '.srt'), '1\n00:00:00,000 --> 00:00:01,000\nOi\n');
    return {
      code: 0,
      stdout: lines
        .map(l =>
          JSON.stringify({
            id: l.id,
            ok: true,
            result: l.id === 'file.import' ? { items: imported.map((_, i) => 8 + i) } : {},
          })
        )
        .join('\n'),
      stderr: '',
    };
  }
  return { code: 1, stdout: '', stderr: `inesperado: ${file}` };
};

describe('Video Production Farm — pipeline e ferramentas de mídia (FARM-D/E)', () => {
  let h: FarmHarness;
  const artcraftDir = () => join(h.tempRoot, 'artcraft');
  let ch: Channel;

  const addAccount = () => {
    const now = Date.now();
    h.db.central.saveProviderConfig({
      id: 'acct',
      adapterId: 'hermes',
      providerKind: 'hermes',
      name: 'acct',
      enabled: true,
      defaultModel: 'm',
      settings: {},
      createdAt: now,
      updatedAt: now,
    });
  };

  const agentFor = (key: string) => {
    const def = VIDEO_ROLE_DEFINITIONS.find(r => r.key === key);
    if (!def) throw new Error(key);
    return h.channels.createAgent(ch.id, {
      name: def.role.name,
      roleId: def.roleId,
      providerAdapterId: 'hermes',
      providerConfigId: 'acct',
      modelId: 'm',
    });
  };

  const singleStep = (roleKey: string) => {
    const def = VIDEO_ROLE_DEFINITIONS.find(r => r.key === roleKey);
    const wf = h.org.saveWorkflow({
      channelId: ch.id,
      name: `só ${roleKey}`,
      steps: [
        {
          orderIndex: 0,
          key: 'etapa',
          name: 'Etapa',
          assigneeType: 'role',
          roleId: def?.roleId,
          retryPolicy: {
            maxRetries: 0,
            maxRevisions: 0,
            timeoutMs: 30_000,
            onFailure: 'fail',
            escalateToSupervisor: false,
          },
        },
      ],
    });
    const project = h.org.saveProject({
      channelId: ch.id,
      name: 'Vídeo',
      objective: 'Teste',
      workflowId: wf.id,
    });
    return h.orchestrator.startProjectWorkflow({ projectId: project.id, autoExecute: false });
  };

  const settled = (taskId: string) => {
    const s = h.db.getTask(taskId)?.status;
    return s === 'completed' || s === 'failed' || s === 'escalated' || s === 'waiting_approval';
  };

  beforeEach(async () => {
    h = createFarmHarness({
      mediaRunner: scriptedRunner,
      toolPaths: () => ({ artcraftDir: artcraftDir() }),
    });
    addAccount();
    // Placeholder executable: the scripted runner answers in its place.
    mkdirSync(join(artcraftDir(), 'FilmCraft'), { recursive: true });
    writeFileSync(join(artcraftDir(), 'FilmCraft', 'filmcraft-cli.exe'), '');
    seedVideoProductionRoles(h.org);
    ch = h.channels.saveChannel({
      name: 'Ciência em 1 Minuto',
      settings: { niche: 'ciência', brand: { language: 'pt-BR' } },
    });
    h.channels.grantAccount(ch.id, 'acct');
    h.registry.registerAdapter(
      new ScriptedFarmAdapter('hermes', () =>
        JSON.stringify({
          contract: 'narration_request.v1',
          text: 'O céu é azul por causa do espalhamento de Rayleigh.',
          outFile: 'voice/narracao.wav',
        })
      ),
      { id: 'hermes', name: 'Hermes', enabled: true }
    );
    await h.registry.checkAdapterHealth('hermes');
  });

  afterEach(async () => {
    await h.dispose();
  });

  it('1. pedido de narração vira arquivo real e pacote medido do arquivo', async () => {
    h.channels.setToolGrant(ch.id, 'farm.tts.sapi', true);
    agentFor('voice_specialist');
    const run = singleStep('voice_specialist');
    void h.orchestrator.processQueue();
    const taskId = run.tasks[0].id;
    await waitUntil(() => settled(taskId));

    const task = h.db.getTask(taskId);
    expect(task?.status).toBe('completed');
    const wav = join(ch.workspaceRoot, 'voice', 'narracao.wav');
    expect(existsSync(wav)).toBe(true);
    expect(readWavInfo(wav).durationSec).toBe(2);
    const output = task?.result?.output ?? '';
    expect(output).toContain('narration_package.v1');
    expect(output).toContain(
      createHash('sha256')
        .update('O céu é azul por causa do espalhamento de Rayleigh.', 'utf8')
        .digest('hex')
    );
    expect(
      h.db.listAuditLogs(100).some(a => a.action === 'narration_rendered' && a.channelId === ch.id)
    ).toBe(true);
  });

  it('2. ferramenta não habilitada no canal: nada é gerado e a etapa não é aprovada', async () => {
    agentFor('voice_specialist');
    const run = singleStep('voice_specialist');
    void h.orchestrator.processQueue();
    const taskId = run.tasks[0].id;
    await waitUntil(() => settled(taskId));
    expect(h.db.getTask(taskId)?.status).not.toBe('completed');
    expect(existsSync(join(ch.workspaceRoot, 'voice', 'narracao.wav'))).toBe(false);
  });

  it('3. pedidos com caminho fora do workspace são recusados pelo contrato', async () => {
    h.channels.setToolGrant(ch.id, 'farm.tts.sapi', true);
    await expect(
      h.media.synthesizeNarration(ch.id, {
        contract: 'narration_request.v1',
        text: 'x',
        rate: 0,
        outFile: '../fora.wav',
        pronunciationNotes: [],
      })
    ).rejects.toThrow();
    expect(existsSync(join(ch.workspaceRoot, '..', 'fora.wav'))).toBe(false);
  });

  it('4. edição com cartões e legendas gera o roteiro do FilmCraft e o pacote', async () => {
    h.channels.setToolGrant(ch.id, 'farm.tts.sapi', true);
    h.channels.setToolGrant(ch.id, 'farm.edit.filmcraft', true);
    h.channels.setToolGrant(ch.id, 'farm.image.pillow', true);
    h.workspaces.writeFile(ch.id, 'voice/narracao.wav', silentWav(3));
    h.workspaces.writeFile(ch.id, 'assets/cena1.png', 'PNG');
    const pkg = await h.media.renderEdit(ch.id, {
      contract: 'edit_request.v1',
      width: 1280,
      height: 720,
      fps: 30,
      narrationFile: 'voice/narracao.wav',
      scenes: [
        { image: 'assets/cena1.png', durationSec: 1.5 },
        {
          card: {
            title: 'Rayleigh',
            backgroundColor: '#101828',
            textColor: '#ffffff',
            accentColor: '#f5b301',
          },
          durationSec: 1.5,
        },
      ],
      captions: [{ text: 'O céu é azul', startSec: 0, durationSec: 1.5 }],
      burnCaptions: true,
      loudnessLufs: -14,
      outFile: 'exports/video.mp4',
    });
    expect(pkg.videoFile).toBe('exports/video.mp4');
    expect(pkg.subtitlesFile).toBe('exports/video.srt');
    expect(pkg.assetsUsed[1]).toMatch(/^editing\/cards\/scene-002-/);
    expect(existsSync(join(ch.workspaceRoot, pkg.renderLog))).toBe(true);

    const { lines } = FarmMediaService.buildFilmcraftScript(
      {
        contract: 'edit_request.v1',
        width: 1280,
        height: 720,
        fps: 30,
        narrationFile: 'voice/n.wav',
        scenes: [
          { image: 'a.png', durationSec: 2 },
          { image: 'b.png', durationSec: 3 },
        ],
        captions: [],
        burnCaptions: true,
        loudnessLufs: -14,
        outFile: 'exports/v.mp4',
      },
      { scenes: ['A', 'B'], narration: 'N', out: 'O' }
    );
    const steps = lines.map(l => JSON.parse(l) as { id: string; params: Record<string, unknown> });
    const places = steps.filter(s => s.id === 'timeline.place');
    expect(places.map(p => [p.params.item, p.params.track, p.params.seconds])).toEqual([
      [8, 'V1', 0],
      [9, 'V1', 2],
      [10, 'A1', 0],
    ]);
    expect(steps.at(-1)).toMatchObject({ id: 'file.exportMedia', params: { burnCaptions: false } });
  });

  it('5. edição sem FilmCraft habilitado é recusada', async () => {
    h.workspaces.writeFile(ch.id, 'voice/narracao.wav', silentWav(1));
    await expect(
      h.media.renderEdit(ch.id, {
        contract: 'edit_request.v1',
        width: 1280,
        height: 720,
        fps: 30,
        narrationFile: 'voice/narracao.wav',
        scenes: [
          {
            card: {
              title: 'x',
              backgroundColor: '#000000',
              textColor: '#ffffff',
              accentColor: '#ffffff',
            },
            durationSec: 1,
          },
        ],
        captions: [],
        burnCaptions: true,
        loudnessLufs: -14,
        outFile: 'exports/v.mp4',
      })
    ).rejects.toThrow(/não está habilitada/);
  });

  it('6. template do pipeline: 10 etapas por cargo, exige equipe completa e roda só no canal', () => {
    const wf = h.channels.createProductionPipeline(ch.id);
    expect(wf.channelId).toBe(ch.id);
    expect(wf.steps.map(s => s.key)).toEqual([...VIDEO_PIPELINE_STEP_KEYS]);
    expect(wf.steps.filter(s => s.stepType === 'review').map(s => s.key)).toEqual([
      'research_review',
      'script_review',
      'final_qa',
    ]);
    expect(() =>
      h.channels.createProductionProject(ch.id, {
        name: 'Piloto',
        objective: 'Por que o céu é azul',
        workflowId: wf.id,
      })
    ).toThrow(/não tem agentes/);

    for (const def of VIDEO_ROLE_DEFINITIONS) {
      if (def.key !== 'channel_orchestrator') agentFor(def.key);
    }
    expect(h.channels.missingPipelineRoles(ch.id)).toEqual([]);
    const project = h.channels.createProductionProject(ch.id, {
      name: 'Piloto',
      objective: 'Por que o céu é azul',
      workflowId: wf.id,
    });
    const run = h.orchestrator.startProjectWorkflow({ projectId: project.id, autoExecute: false });
    expect(run.tasks).toHaveLength(10);
    const tasks = run.tasks.map(t => h.db.getTask(t.id));
    expect(tasks.every(t => t?.channelId === ch.id)).toBe(true);
    const team = new Set(h.channels.listTeam(ch.id).map(p => p.id));
    expect(tasks.every(t => t?.assigneeProfileId && team.has(t.assigneeProfileId))).toBe(true);
  });
});
