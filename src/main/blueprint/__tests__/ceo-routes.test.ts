/** CEO routes: the CEO reads the organization and acts through the same services as the Master. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFarmHarness, type FarmHarness } from '../../channels/__tests__/farm-harness';
import { AgendaService } from '../../orchestration/agenda-service';
import { BlueprintService } from '../blueprint-service';
import { createCeoRoutes } from '../ceo-routes';

async function call(
  routes: ReturnType<typeof createCeoRoutes>,
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; data: Record<string, unknown> }> {
  let out = { status: 0, data: {} as Record<string, unknown> };
  const url = new URL(path, 'http://127.0.0.1');
  await routes({
    method,
    pathname: url.pathname,
    url,
    readJson: () => Promise.resolve(body ?? {}),
    sendJson: (status, data) => {
      out = { status, data: data as Record<string, unknown> };
    },
    sendBytes: () => undefined,
  });
  return out;
}

describe('CEO routes', () => {
  let h: FarmHarness;
  let bp: BlueprintService;
  let routes: ReturnType<typeof createCeoRoutes>;
  let ceo: string;
  let changes: string[];

  beforeEach(() => {
    h = createFarmHarness();
    const now = Date.now();
    h.db.central.saveProviderConfig({
      id: 'acct_h',
      adapterId: 'acct_h',
      providerKind: 'hermes',
      name: 'Hermes',
      enabled: true,
      defaultModel: 'm',
      settings: {},
      createdAt: now,
      updatedAt: now,
    });
    bp = new BlueprintService({ database: h.db, organization: h.org });
    const made = bp.applyOperations({
      scopeId: 'global',
      operations: [
        {
          op: 'create',
          entity: 'agent',
          data: { name: 'Dark', providerAdapterId: 'acct_h', providerConfigId: 'acct_h' },
        },
      ],
    });
    ceo = made.createdIds[0]!.id;
    bp.savePolicy({ scopeId: 'global', orchestratorProfileId: ceo });
    changes = [];
    const agenda = new AgendaService({
      database: h.db,
      orchestrator: h.orchestrator,
      organization: h.org,
    });
    routes = createCeoRoutes({
      database: h.db,
      blueprint: bp,
      agenda: () => agenda,
      orchestrator: h.orchestrator,
      onChanged: m => changes.push(m),
    });
  });

  afterEach(async () => {
    await h.dispose();
  });

  it('mostra o CEO e a organização, e só altera o que a política permite', async () => {
    const visao = await call(routes, 'GET', '/v1/ceo/visao');
    expect(visao.status).toBe(200);
    expect(visao.data.ceo).toMatchObject({ id: ceo, nome: 'Dark' });

    const criar = {
      operations: [{ op: 'create', entity: 'department', data: { name: 'Canal D' } }],
      justification: 'Novo canal pedido pelo Master',
    };
    bp.savePolicy({ scopeId: 'global', autonomyMode: 'advanced', permissions: {} });
    const negado = await call(routes, 'POST', '/v1/ceo/blueprint', criar);
    expect(negado.status).toBe(403);
    expect(String((negado.data.motivos as string[])[0])).toMatch(/criar departamentos/);

    bp.savePolicy({ scopeId: 'global', permissions: { create_departments: true } });
    const ok = await call(routes, 'POST', '/v1/ceo/blueprint', criar);
    expect(ok.status).toBe(200);
    const canais = (await call(routes, 'GET', '/v1/ceo/visao')).data.canais as Array<{
      nome: string;
    }>;
    expect(canais.map(c => c.nome)).toContain('Canal D');
    expect(bp.listChanges('global', { actorType: 'ai' })[0]).toMatchObject({ actorId: ceo });
  });

  it('recusa pedido malformado sem derrubar a rota', async () => {
    const r = await call(routes, 'POST', '/v1/ceo/agenda', { workflowId: 'x', items: [] });
    expect(r.status).toBe(400);
    expect(String(r.data.erro)).toMatch(/Pedido inválido/);
    expect((await call(routes, 'GET', '/v1/outra')).status).toBe(0);
  });
});
