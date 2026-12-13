/**
 * FARM-C1 / FARM-E0: farm roles, deliverable contracts and tool probing.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  VIDEO_DELIVERABLE_CONTRACTS,
  parseVideoDeliverable,
  toReviewDecisionStatus,
} from '@shared/schemas';
import { createFarmHarness, type FarmHarness } from '../../channels/__tests__/farm-harness';
import { FARM_TOOL_CATALOG } from '../../farm-tools/tool-catalog';
import { probeFarmTools, type ProbeRunner } from '../../farm-tools/tool-probe';
import { VIDEO_ROLE_DEFINITIONS, seedVideoProductionRoles } from '../video-roles';

describe('Cargos da Video Production Farm (FARM-C1)', () => {
  let h: FarmHarness;
  beforeEach(() => {
    h = createFarmHarness();
  });
  afterEach(async () => {
    await h.dispose();
  });

  it('define os 10 cargos da especificação com prompt, contrato, critérios e ferramentas conhecidas', () => {
    expect(VIDEO_ROLE_DEFINITIONS).toHaveLength(10);
    const toolIds = new Set(FARM_TOOL_CATALOG.map(t => t.id));
    for (const def of VIDEO_ROLE_DEFINITIONS) {
      expect(def.role.systemInstructions!.length).toBeGreaterThan(200);
      expect(def.role.responsibilities!.length).toBeGreaterThanOrEqual(3);
      expect(def.role.qualityCriteria!.length).toBeGreaterThanOrEqual(1);
      expect(def.role.expectedOutputFormat).toBeTruthy();
      expect(def.role.expectedOutputFormat!.length).toBeLessThanOrEqual(4000);
      for (const t of def.role.farmTools ?? []) expect(toolIds.has(t)).toBe(true);
      if (def.output !== 'production_plan') {
        expect(Object.keys(VIDEO_DELIVERABLE_CONTRACTS)).toContain(def.output);
      }
    }
  });

  it('semeia os cargos de forma idempotente sem sobrescrever edição do Master', () => {
    const first = seedVideoProductionRoles(h.org);
    expect(first.created).toHaveLength(10);
    const edited = h.org.listRoles().find(r => r.id === 'role_vpf_researcher')!;
    h.org.saveRole({ ...edited, description: 'Editado pelo Master' });
    const second = seedVideoProductionRoles(h.org);
    expect(second.created).toHaveLength(0);
    expect(second.skipped).toHaveLength(10);
    expect(h.org.listRoles().find(r => r.id === 'role_vpf_researcher')?.description).toBe(
      'Editado pelo Master'
    );
    expect(h.org.listRoles().find(r => r.id === 'role_vpf_video_editor')?.farmTools).toContain(
      'farm.ffmpeg'
    );
  });
});

describe('Contratos de entregáveis', () => {
  it('aceita roteiro válido dentro de bloco ```json e recusa campos faltando', () => {
    const script = {
      contract: 'video_script.v1',
      title: 'Buracos negros em 5 minutos',
      targetDurationSec: 300,
      estimatedDurationSec: 290,
      hook: 'E se a luz não pudesse escapar?',
      scenes: [1, 2, 3].map(i => ({
        index: i,
        purpose: i === 1 ? 'intro' : i === 3 ? 'closing' : 'development',
        narration: `Cena ${i}`,
        visualNotes: 'card',
        estimatedSec: 96,
      })),
      sourcesUsed: ['https://science.nasa.gov/universe/black-holes/'],
    };
    const ok = parseVideoDeliverable(
      'video_script.v1',
      `Segue:\n\`\`\`json\n${JSON.stringify(script)}\n\`\`\``
    );
    expect(ok.ok).toBe(true);
    const bad = parseVideoDeliverable('video_script.v1', JSON.stringify({ ...script, scenes: [] }));
    expect(bad.ok).toBe(false);
    expect(parseVideoDeliverable('qa_report.v1', 'sem json').ok).toBe(false);
  });

  it('recusa caminhos de arquivo fora do workspace e thumbnail sem checagem de legibilidade', () => {
    const base = {
      contract: 'narration_package.v1',
      durationSec: 120,
      voice: 'Microsoft Maria Desktop',
      sampleRateHz: 22050,
      textSha256: 'a'.repeat(64),
    };
    expect(
      parseVideoDeliverable(
        'narration_package.v1',
        JSON.stringify({ ...base, audioFile: 'voice/n.wav' })
      ).ok
    ).toBe(true);
    expect(
      parseVideoDeliverable(
        'narration_package.v1',
        JSON.stringify({ ...base, audioFile: '../outro/n.wav' })
      ).ok
    ).toBe(false);
    expect(
      parseVideoDeliverable(
        'narration_package.v1',
        JSON.stringify({ ...base, audioFile: 'C:/x.wav' })
      ).ok
    ).toBe(false);
    expect(
      parseVideoDeliverable(
        'thumbnail_package.v1',
        JSON.stringify({
          contract: 'thumbnail_package.v1',
          imageFile: 'thumbnails/t.png',
          width: 1280,
          height: 720,
          conceptText: 'x',
          legibilityChecked: false,
        })
      ).ok
    ).toBe(false);
  });

  it('mapeia as decisões da farm para o vocabulário de revisão existente', () => {
    expect(toReviewDecisionStatus('APPROVED')).toBe('approved');
    expect(toReviewDecisionStatus('REJECTED')).toBe('rejected');
    expect(toReviewDecisionStatus('REVISION_REQUESTED')).toBe('revision_requested');
    expect(toReviewDecisionStatus('ESCALATE_TO_MASTER')).toBe('escalated');
  });
});

describe('Sonda de ferramentas (mock do executor)', () => {
  it('relata disponível/ausente a partir do executável e nunca marca integrações sem credencial como prontas', async () => {
    const runner: ProbeRunner = async (file, args) => {
      await Promise.resolve();
      if (file.endsWith('ffmpeg')) {
        return { code: 0, stdout: 'ffmpeg version 9.0.1 --enable-libass', stderr: '' };
      }
      if (file.endsWith('ffprobe')) return { code: 0, stdout: 'ffprobe version 9.0.1', stderr: '' };
      if (args.includes('-c')) return { code: 1, stdout: '', stderr: 'No module named PIL' };
      return { code: 1, stdout: '', stderr: '' };
    };
    // Empty dirs keep the mock independent of AI_MANSION_* variables on the machine.
    const res = await probeFarmTools({ runner, platform: 'linux', ffmpegDir: '', artcraftDir: '' });
    const by = new Map(res.map(r => [r.toolId, r]));
    expect(by.get('farm.ffmpeg')).toMatchObject({ state: 'available', version: '9.0.1' });
    expect(by.get('farm.tts.sapi')?.state).toBe('unsupported_platform');
    expect(by.get('farm.image.pillow')?.state).toBe('missing');
    expect(by.get('farm.publish.youtube')?.state).toBe('needs_credential');
    expect(by.get('farm.image.ai')?.state).toBe('not_configured');
    expect(by.get('farm.image.nanobanana.web')?.state).toBe('needs_credential');
    expect(by.get('farm.edit.filmcraft')?.state).toBe('not_configured');
    expect(
      res
        .filter(r => r.state === 'available')
        .map(r => r.toolId)
        .sort()
    ).toEqual(['farm.ffmpeg', 'farm.workspace.files']);
  });
});
