import React, { useCallback, useEffect, useState } from 'react';
import type {
  NativeAgentKind,
  NativeAgentSource,
  NativeAgentStatus,
  NativeLoginState,
  NativeQuotaWindow,
} from '@shared/types';
import { useMansionStore } from '../../store/useMansionStore';
import { Badge, Button, PanelCard } from '../ui';
import { describeQuota } from './native-usage-model';
import { NativeSessionsList } from './NativeSessionsList';

const SOURCE_LABELS: Record<NativeAgentSource, string> = {
  path: 'instalado no sistema',
  installer: 'instalador oficial',
  winget: 'winget',
  npm: 'npm',
  desktop_app: 'aplicativo de desktop',
  vscode: 'extensão do VS Code',
  configured: 'caminho definido por você',
};

type Tone = 'success' | 'warning' | 'info' | 'neutral';

export function describeNativeAgent(agent: NativeAgentStatus): { label: string; tone: Tone } {
  if (!agent.installed) return { label: 'Não instalado', tone: 'neutral' };
  if (!agent.authorized) return { label: 'Aguardando sua autorização', tone: 'info' };
  if (agent.ready) return { label: 'Pronto para usar', tone: 'success' };
  if (agent.signIn === 'signed_out') return { label: 'Falta entrar na conta', tone: 'warning' };
  return { label: 'Precisa de atenção', tone: 'warning' };
}

interface NativeAgentsPanelProps {
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const noteStyle: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)' };

export const NativeAgentsPanel: React.FC<NativeAgentsPanelProps> = ({ onNotification }) => {
  const refreshProviders = useMansionStore(s => s.refreshProviders);
  const [agents, setAgents] = useState<NativeAgentStatus[] | null>(null);
  const [logins, setLogins] = useState<Partial<Record<NativeAgentKind, NativeLoginState>>>({});
  const [codes, setCodes] = useState<Partial<Record<NativeAgentKind, string>>>({});
  const [quotas, setQuotas] = useState<Partial<Record<NativeAgentKind, NativeQuotaWindow[]>>>({});
  const [consenting, setConsenting] = useState<NativeAgentKind | null>(null);
  const [browsing, setBrowsing] = useState<NativeAgentKind | null>(null);
  const [busy, setBusy] = useState<NativeAgentKind | null>(null);

  const refresh = useCallback(async () => {
    const found = await window.aiMansion.nativeAgents.list();
    setAgents(found);
    // Takes a few seconds and is only informative, so the panel does not wait for it.
    for (const { kind, authorized, signIn } of found) {
      if (!authorized || signIn !== 'signed_in') continue;
      window.aiMansion.nativeAgents
        .quota(kind)
        .then(quota => setQuotas(prev => ({ ...prev, [kind]: quota })))
        .catch(() => undefined);
    }
    await refreshProviders();
  }, [refreshProviders]);

  useEffect(() => {
    refresh().catch(err => onNotification(String(err), 'error'));
    return window.aiMansion.nativeAgents.onLoginState(state => {
      setLogins(prev => ({ ...prev, [state.kind]: state }));
      if (state.phase === 'starting' || state.phase === 'waiting') return;
      setCodes(prev => ({ ...prev, [state.kind]: '' }));
      if (state.phase === 'failed')
        onNotification(state.message ?? 'Login não concluído.', 'error');
      if (state.phase === 'done') {
        onNotification(
          state.message ?? 'Conta conectada. O agente está pronto.',
          state.message ? 'warning' : 'success'
        );
      }
      void refresh().catch(() => undefined);
    });
    // The subscription lives as long as the panel; onNotification changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  const act = async (kind: NativeAgentKind, action: () => Promise<unknown>): Promise<void> => {
    setBusy(kind);
    try {
      await action();
      await refresh();
    } catch (err) {
      onNotification(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const authorize = (kind: NativeAgentKind): Promise<void> =>
    act(kind, async () => {
      setConsenting(null);
      const status = await window.aiMansion.nativeAgents.authorize(kind);
      if (status.signIn === 'signed_out') await window.aiMansion.nativeAgents.login(kind);
    });

  const install = (kind: NativeAgentKind): Promise<void> =>
    act(kind, async () => {
      setConsenting(null);
      await window.aiMansion.nativeAgents.install(kind);
      onNotification('Instalado. Agora clique em Conectar.', 'success');
    });

  return (
    <PanelCard
      title="Seus agentes"
      subtitle="Use as assinaturas que você já tem. O app encontra os agentes instalados; você só autoriza e entra na sua conta."
      right={
        <Button size="sm" onClick={() => void refresh().catch(() => undefined)}>
          Procurar de novo
        </Button>
      }
    >
      {!agents ? (
        <span style={noteStyle}>Procurando agentes neste computador…</span>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {agents.map(agent => {
            const { label, tone } = describeNativeAgent(agent);
            const login = logins[agent.kind];
            const signingIn = login?.phase === 'starting' || login?.phase === 'waiting';
            const working = busy === agent.kind;
            return (
              <div
                key={agent.kind}
                data-testid={`native-agent-${agent.kind}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  padding: 12,
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong>{agent.name}</strong>
                  <Badge tone={signingIn ? 'info' : tone}>
                    {signingIn ? 'Entrando na conta…' : label}
                  </Badge>
                  <span style={{ flex: 1 }} />
                  {agent.install && consenting !== agent.kind && !working && (
                    <Button size="sm" variant="primary" onClick={() => setConsenting(agent.kind)}>
                      Instalar
                    </Button>
                  )}
                  {agent.installed && !agent.authorized && consenting !== agent.kind && (
                    <Button size="sm" variant="primary" onClick={() => setConsenting(agent.kind)}>
                      Conectar
                    </Button>
                  )}
                  {agent.authorized && agent.signIn === 'signed_out' && !signingIn && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={working}
                      onClick={() =>
                        void act(agent.kind, () => window.aiMansion.nativeAgents.login(agent.kind))
                      }
                    >
                      Entrar na conta
                    </Button>
                  )}
                  {agent.authorized && agent.signIn === 'signed_in' && !agent.ready && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={working}
                      onClick={() => void authorize(agent.kind)}
                    >
                      Tentar de novo
                    </Button>
                  )}
                  {agent.authorized && !signingIn && (
                    <Button
                      size="sm"
                      onClick={() => setBrowsing(browsing === agent.kind ? null : agent.kind)}
                    >
                      {browsing === agent.kind ? 'Fechar conversas' : 'Ver conversas'}
                    </Button>
                  )}
                  {agent.authorized && !signingIn && (
                    <Button
                      size="sm"
                      disabled={working}
                      onClick={() =>
                        void act(agent.kind, () => window.aiMansion.nativeAgents.revoke(agent.kind))
                      }
                    >
                      Parar de usar
                    </Button>
                  )}
                </div>

                {agent.installed && (
                  <span style={noteStyle}>
                    {[
                      agent.account,
                      agent.plan && `plano ${agent.plan}`,
                      agent.version && `versão ${agent.version}`,
                      agent.source && SOURCE_LABELS[agent.source],
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
                {agent.authorized &&
                  agent.signIn === 'signed_in' &&
                  quotas[agent.kind]?.map(describeQuota).map(({ text, warning }) => (
                    <span
                      key={text}
                      style={warning ? { ...noteStyle, color: 'var(--status-warning)' } : noteStyle}
                    >
                      {text}
                    </span>
                  ))}
                {agent.authorized && agent.registrations > 1 && (
                  <span style={noteStyle}>
                    {agent.registrations} cadastros do app usam este mesmo login e a mesma cota.
                  </span>
                )}
                {agent.problem && !signingIn && (
                  <span style={{ fontSize: 12, color: 'var(--status-warning)' }}>
                    {agent.problem}
                  </span>
                )}

                {agent.authorized && browsing === agent.kind && (
                  <NativeSessionsList kind={agent.kind} />
                )}

                {working && agent.install && (
                  <span style={noteStyle}>Instalando… isso pode levar alguns minutos.</span>
                )}

                {consenting === agent.kind && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span style={{ fontSize: 12.5 }}>
                      {agent.install
                        ? 'Ao confirmar, o AI MANSION vai:'
                        : 'Ao autorizar, o AI MANSION poderá:'}
                    </span>
                    <ul style={{ ...noteStyle, margin: 0, paddingLeft: 18 }}>
                      {(agent.install ?? agent.access).map(item => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={working}
                        onClick={() =>
                          void (agent.install ? install(agent.kind) : authorize(agent.kind))
                        }
                      >
                        {agent.install ? 'Confirmar instalação' : 'Autorizar'}
                      </Button>
                      <Button size="sm" onClick={() => setConsenting(null)}>
                        Agora não
                      </Button>
                    </div>
                  </div>
                )}

                {signingIn && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span style={{ fontSize: 12.5 }}>
                      Termine o login na página que abriu no seu navegador.
                      {login.acceptsCode && ' Se ela mostrar um código, cole-o aqui.'}
                    </span>
                    {login.message && <span style={noteStyle}>{login.message}</span>}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {login.acceptsCode && (
                        <>
                          <input
                            className="mansion-input"
                            style={{ flex: 1, minWidth: 180 }}
                            aria-label="Código de login"
                            placeholder="Código mostrado na página"
                            value={codes[agent.kind] ?? ''}
                            onChange={e =>
                              setCodes(prev => ({ ...prev, [agent.kind]: e.target.value }))
                            }
                          />
                          <Button
                            size="sm"
                            disabled={!codes[agent.kind]?.trim()}
                            onClick={() =>
                              void window.aiMansion.nativeAgents
                                .submitLoginCode(agent.kind, codes[agent.kind] ?? '')
                                .catch(err => onNotification(String(err), 'error'))
                            }
                          >
                            Enviar código
                          </Button>
                        </>
                      )}
                      {login.url && (
                        <Button
                          size="sm"
                          onClick={() =>
                            void window.aiMansion.nativeAgents.openLoginPage(agent.kind)
                          }
                        >
                          Abrir a página de novo
                        </Button>
                      )}
                      <Button
                        size="sm"
                        onClick={() => void window.aiMansion.nativeAgents.cancelLogin(agent.kind)}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </PanelCard>
  );
};
