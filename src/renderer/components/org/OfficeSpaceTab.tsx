import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  BuildingFloorCapacityView,
  Channel,
  OfficeSpaceConfig,
  OrganizationMonitoringSnapshot,
  RoomZoneOverride,
} from '@shared/types';
import type { OfficePresenceSnapshot } from '../../vite-env';
import {
  AlertBanner,
  Badge,
  BarMetric,
  Button,
  EmptyState,
  FormField,
  PanelCard,
  StatusIndicator,
} from '../ui';
import {
  CANONICAL_ZONE_TYPES,
  DEFAULT_OFFICE_SPACE,
  WORLD_ACTIVITY_META,
  buildRoomCatalog,
  formatFloorLabel,
  getZoneLabel,
  removeRoomOverride,
  toggleFloorChannelAssignment,
  upsertFloorAssignment,
  upsertRoomOverride,
} from './office-space-model';

interface OfficeSpaceTabProps {
  snapshot: OrganizationMonitoringSnapshot;
  onRefresh: () => Promise<void>;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

export const OfficeSpaceTab: React.FC<OfficeSpaceTabProps> = ({
  snapshot,
  onRefresh,
  onNotification,
}) => {
  const [presence, setPresence] = useState<OfficePresenceSnapshot | null>(null);
  const [capacities, setCapacities] = useState<BuildingFloorCapacityView[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [roomSearch, setRoomSearch] = useState('');
  const [roomFilterBuilding, setRoomFilterBuilding] = useState<string>('all');

  // Optional custom floor creation (e.g. pre-allocating 2º Andar in Office HQ)
  const [newFloorBuilding, setNewFloorBuilding] = useState('office_hq');
  const [newFloorIndex, setNewFloorIndex] = useState('1');
  const [newFloorLabel, setNewFloorLabel] = useState('');

  // Optional custom room override (for Builder-created rooms)
  const [customRoomId, setCustomRoomId] = useState('');
  const [customRoomLabel, setCustomRoomLabel] = useState('');
  const [customRoomZone, setCustomRoomZone] = useState('open_office');
  const [customRoomChannelId, setCustomRoomChannelId] = useState('');

  const loadOfficeData = useCallback(async () => {
    setLoading(true);
    try {
      const [pres, caps, chans] = await Promise.all([
        window.aiMansion.org.getOfficePresence(),
        window.aiMansion.org.getOfficeCapacities(),
        window.aiMansion.farm.listChannels(false).catch(() => [] as Channel[]),
      ]);
      setPresence(pres);
      setCapacities(caps.length > 0 ? caps : pres.officeCapacities);
      setChannels(chans);
    } catch (err) {
      onNotification(
        err instanceof Error ? err.message : 'Erro ao carregar presença dos escritórios.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotification]);

  useEffect(() => {
    void loadOfficeData();
  }, [loadOfficeData]);

  const officeSpace: OfficeSpaceConfig = presence?.officeSpace ?? DEFAULT_OFFICE_SPACE;
  const activeChannels = useMemo(
    () => channels.filter(ch => ch.status !== 'archived'),
    [channels]
  );

  const channelNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const ch of channels) map.set(ch.id, ch.name);
    for (const r of presence?.officeRoster ?? []) {
      if (r.channelId && r.channelName && !map.has(r.channelId)) {
        map.set(r.channelId, r.channelName);
      }
    }
    return map;
  }, [channels, presence]);

  const saveOfficeSpace = async (
    nextConfig: OfficeSpaceConfig,
    successMessage: string,
    busyKey = 'space'
  ) => {
    setBusy(busyKey);
    try {
      await window.aiMansion.org.updateOfficeSpace(nextConfig);
      await Promise.all([loadOfficeData(), onRefresh()]);
      onNotification(successMessage, 'success');
    } catch (err) {
      onNotification(
        err instanceof Error ? err.message : 'Erro ao salvar configuração do escritório.',
        'error'
      );
    } finally {
      setBusy(null);
    }
  };

  const handleToggleFloorChannel = (
    floorView: BuildingFloorCapacityView,
    channelId: string
  ) => {
    const nextConfig = toggleFloorChannelAssignment(
      officeSpace,
      floorView.buildingId,
      floorView.floor,
      channelId,
      floorView.floorLabel
    );
    void saveOfficeSpace(
      nextConfig,
      `Alocação de canais em "${floorView.floorLabel}" atualizada.`,
      `floor-${floorView.buildingId}-${floorView.floor}`
    );
  };

  const handleAddFloorPlan = () => {
    const buildingId = newFloorBuilding.trim();
    const floorNum = Number.parseInt(newFloorIndex, 10);
    if (!buildingId || !Number.isFinite(floorNum)) {
      onNotification('Informe edifício e número do andar válidos.', 'warning');
      return;
    }
    const existing = officeSpace.floorAssignments.find(
      fa => fa.buildingId === buildingId && fa.floor === floorNum
    );
    const label = newFloorLabel.trim() || formatFloorLabel(buildingId, floorNum);
    const nextConfig = upsertFloorAssignment(officeSpace, {
      buildingId,
      floor: floorNum,
      channelIds: existing?.channelIds ?? [],
      label,
    });
    setNewFloorLabel('');
    void saveOfficeSpace(nextConfig, `Andar "${label}" adicionado à configuração.`, 'add-floor');
  };

  const handleUpdateRoom = (
    roomId: string,
    buildingId: string,
    floor: number,
    zoneType: string,
    ownerChannelId: string | null,
    customLabel?: string
  ) => {
    const override: RoomZoneOverride = {
      roomId,
      buildingId,
      floor,
      zoneType,
      ownerChannelId,
      ...(customLabel ? { customLabel } : {}),
    };
    const nextConfig = upsertRoomOverride(officeSpace, override);
    void saveOfficeSpace(
      nextConfig,
      `Sala "${customLabel ?? roomId}" atualizada.`,
      `room-${roomId}`
    );
  };

  const handleResetRoom = (roomId: string) => {
    const nextConfig = removeRoomOverride(officeSpace, roomId);
    void saveOfficeSpace(nextConfig, `Override da sala "${roomId}" removido.`, `room-${roomId}`);
  };

  const handleAddCustomRoomOverride = () => {
    const roomId = customRoomId.trim();
    if (!roomId) {
      onNotification('Informe o ID da sala do Builder ou cenário 3D.', 'warning');
      return;
    }
    const nextConfig = upsertRoomOverride(officeSpace, {
      roomId,
      buildingId: newFloorBuilding.trim() || 'office_hq',
      floor: Number.parseInt(newFloorIndex, 10) || 0,
      zoneType: customRoomZone,
      ownerChannelId: customRoomChannelId ? customRoomChannelId : null,
      ...(customRoomLabel.trim() ? { customLabel: customRoomLabel.trim() } : {}),
    });
    setCustomRoomId('');
    setCustomRoomLabel('');
    void saveOfficeSpace(nextConfig, `Override registrado para "${roomId}".`, 'add-room');
  };

  const handleAutoAssign = async () => {
    setBusy('auto-assign');
    try {
      const updated = await window.aiMansion.org.autoAssignWorkstations();
      await Promise.all([loadOfficeData(), onRefresh()]);
      onNotification(
        updated.length > 0
          ? `${updated.length} agente(s) atribuído(s) automaticamente às estações por cargo.`
          : 'Todos os agentes ativos já possuem estações válidas atribuídas.',
        'success'
      );
    } catch (err) {
      onNotification(
        err instanceof Error ? err.message : 'Falha na auto-atribuição de cadeiras.',
        'error'
      );
    } finally {
      setBusy(null);
    }
  };

  const rooms = useMemo(() => buildRoomCatalog(presence), [presence]);
  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    return rooms.filter(r => {
      if (roomFilterBuilding !== 'all' && r.buildingId !== roomFilterBuilding) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.roomId.toLowerCase().includes(q) ||
        r.zoneType.toLowerCase().includes(q) ||
        getZoneLabel(r.zoneType).toLowerCase().includes(q)
      );
    });
  }, [rooms, roomFilterBuilding, roomSearch]);

  const buildingChoices = useMemo(() => {
    const ids = new Set<string>(rooms.map(r => r.buildingId));
    for (const c of capacities) ids.add(c.buildingId);
    return Array.from(ids);
  }, [rooms, capacities]);

  const roster = presence?.officeRoster ?? [];
  const activeProjects = presence?.activeProjects ?? [];
  const activeRosterCount = roster.filter(r => r.worldActivity !== 'off_duty').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header & Auto-assign Action */}
      <PanelCard
        title="Escritórios, Andares & Capacidade Espacial"
        subtitle="Distribua canais por andar, personalize zonas de salas no mundo 3D e acompanhe a ocupação das estações de trabalho."
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy !== null || loading}
              onClick={() => void loadOfficeData()}
            >
              Atualizar
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={busy === 'auto-assign'}
              disabled={busy !== null}
              onClick={() => void handleAutoAssign()}
            >
              Auto-atribuir cadeiras por cargo
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <Badge tone="gold">{capacities.length} andar(es) mapeado(s)</Badge>
          <Badge tone="info">{activeRosterCount} agente(s) ativo(s) no mundo</Badge>
          <Badge tone="neutral">{activeProjects.length} projeto(s) em andamento</Badge>
          <Badge tone="neutral">
            {snapshot.agentProfiles.filter(a => a.profile.active).length} perfil(is) organizacional(is)
          </Badge>
        </div>
      </PanelCard>

      {/* Building & Floor Capacity + Multi-channel Assignment */}
      <PanelCard
        title="Capacidade por Edifício & Andar"
        subtitle="Cada andar aceita 1 canal dedicado ou 2+ canais compartilhados. Quando as estações acabam, um aviso orienta a expansão."
      >
        {capacities.length === 0 ? (
          <EmptyState
            title="Nenhum andar carregado"
            subtitle="Clique em Atualizar para sincronizar as estações do escritório."
          />
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
              gap: 12,
            }}
          >
            {capacities.map(cap => {
              const percent =
                cap.totalWorkstations > 0
                  ? Math.round((cap.occupiedWorkstations / cap.totalWorkstations) * 100)
                  : cap.overCapacity
                    ? 100
                    : 0;
              const isWarning = cap.overCapacity || cap.freeWorkstations === 0;
              const tone = cap.overCapacity
                ? 'danger'
                : cap.freeWorkstations === 0
                  ? 'warning'
                  : 'gold';

              const assignedFloorEntry = officeSpace.floorAssignments.find(
                fa => fa.buildingId === cap.buildingId && fa.floor === cap.floor
              );
              const configuredChannels = assignedFloorEntry?.channelIds ?? cap.channelIds;
              const allKnownFloorChannels = new Set<string>([
                ...activeChannels.map(c => c.id),
                ...configuredChannels,
              ]);

              return (
                <div
                  key={`${cap.buildingId}::${cap.floor}`}
                  style={{
                    background: 'var(--color-surface-secondary)',
                    border: `1px solid ${
                      cap.overCapacity
                        ? 'var(--color-status-error)'
                        : cap.freeWorkstations === 0
                          ? 'var(--color-status-warning)'
                          : 'var(--color-border-subtle)'
                    }`,
                    borderRadius: 'var(--radius-card)',
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--color-text-primary)' }}>
                        {cap.floorLabel}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                        {cap.buildingName} · {cap.buildingId} (andar {cap.floor})
                      </div>
                    </div>
                    <Badge tone={cap.overCapacity ? 'danger' : cap.freeWorkstations === 0 ? 'warning' : 'success'}>
                      {cap.occupiedWorkstations} / {cap.totalWorkstations} estações · {cap.freeWorkstations}{' '}
                      livres
                    </Badge>
                  </div>

                  <BarMetric
                    label="Ocupação do andar"
                    valueLabel={`${cap.occupiedWorkstations} / ${cap.totalWorkstations} estações (${cap.freeWorkstations} livres)`}
                    percent={percent}
                    tone={tone}
                  />

                  {isWarning && (
                    <AlertBanner tone={cap.overCapacity ? 'error' : 'warning'}>
                      <strong>
                        {cap.recommendation ??
                          'Capacidade atingida neste andar — adicione mesas ou construa o próximo andar'}
                      </strong>
                      {cap.overCapacity && cap.excessCount > 0 && (
                        <span> · Excedente atual: {cap.excessCount} agente(s) sem mesa no andar.</span>
                      )}
                    </AlertBanner>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--color-text-secondary)' }}>
                      Canais alocados neste andar ({configuredChannels.length > 0 ? configuredChannels.length : 'compartilhado'}):
                    </div>
                    {allKnownFloorChannels.size === 0 ? (
                      <div style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                        Nenhum canal ativo cadastrado. Todos os agentes usam o andar compartilhado.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {Array.from(allKnownFloorChannels).map(chId => {
                          const selected = configuredChannels.includes(chId);
                          const chName = channelNameById.get(chId) ?? chId;
                          return (
                            <label
                              key={chId}
                              className={`mansion-badge${selected ? ' mansion-badge--gold' : ''}`}
                              style={{
                                cursor: busy !== null ? 'not-allowed' : 'pointer',
                                padding: '4px 10px',
                                userSelect: 'none',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={selected}
                                disabled={busy !== null}
                                onChange={() => handleToggleFloorChannel(cap, chId)}
                                style={{ margin: 0, accentColor: 'var(--color-accent-primary)' }}
                              />
                              <span>{chName}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {configuredChannels.length > 1 && (
                      <div style={{ fontSize: 11, color: 'var(--color-accent-hover)' }}>
                        Andar compartilhado entre {configuredChannels.length} canais.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pre-allocate or register an additional floor */}
        <div
          style={{
            marginTop: 12,
            paddingTop: 12,
            borderTop: '1px solid var(--color-border-subtle)',
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            alignItems: 'flex-end',
          }}
        >
          <FormField label="Edifício (novo andar)">
            <select
              className="mansion-select"
              value={newFloorBuilding}
              onChange={e => setNewFloorBuilding(e.target.value)}
            >
              <option value="office_hq">Sede Corporativa (office_hq)</option>
              <option value="mansion">Mansão Principal (mansion)</option>
            </select>
          </FormField>
          <FormField label="Índice do andar">
            <input
              type="number"
              min={-5}
              max={20}
              className="mansion-input"
              style={{ width: 90 }}
              value={newFloorIndex}
              onChange={e => setNewFloorIndex(e.target.value)}
            />
          </FormField>
          <FormField label="Rótulo opcional">
            <input
              className="mansion-input"
              style={{ width: 200 }}
              value={newFloorLabel}
              onChange={e => setNewFloorLabel(e.target.value)}
              placeholder="Ex.: 2º Andar — Canal B"
            />
          </FormField>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy !== null}
            onClick={handleAddFloorPlan}
          >
            + Registrar andar
          </Button>
        </div>
      </PanelCard>

      {/* Rooms & Semantic Zone Overrides */}
      <PanelCard
        title="Salas & Zonas do Escritório"
        subtitle="Defina a função semântica (zoneType) de cada sala e, opcionalmente, um canal exclusivo (ex.: sala do Canal B dentro do 1º andar)."
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select
              className="mansion-select"
              aria-label="Filtrar salas por edifício"
              style={{ width: 'auto' }}
              value={roomFilterBuilding}
              onChange={e => setRoomFilterBuilding(e.target.value)}
            >
              <option value="all">Todos os edifícios</option>
              {buildingChoices.map(id => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            <input
              className="mansion-input"
              style={{ width: 200 }}
              placeholder="Filtrar sala ou zona…"
              value={roomSearch}
              onChange={e => setRoomSearch(e.target.value)}
            />
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filteredRooms.map(room => (
            <div
              key={room.roomId}
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(190px, 1.2fr) minmax(190px, 1fr) minmax(190px, 1fr) auto',
                gap: 8,
                alignItems: 'center',
                padding: '8px 10px',
                background: 'var(--color-surface-secondary)',
                border: `1px solid ${
                  room.hasOverride ? 'var(--color-accent-muted)' : 'var(--color-border-subtle)'
                }`,
                borderRadius: 'var(--radius-control)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'var(--color-text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                  }}
                >
                  <span>{room.name}</span>
                  {room.hasOverride && <Badge tone="gold">Override</Badge>}
                </div>
                <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                  <code>{room.roomId}</code> · {room.floorLabel}
                </div>
              </div>

              <select
                className="mansion-select"
                aria-label={`Zona de ${room.name}`}
                value={room.zoneType}
                disabled={busy !== null}
                onChange={e =>
                  handleUpdateRoom(
                    room.roomId,
                    room.buildingId,
                    room.floor,
                    e.target.value,
                    room.ownerChannelId,
                    room.customLabel
                  )
                }
              >
                {CANONICAL_ZONE_TYPES.map(z => (
                  <option key={z.id} value={z.id}>
                    {z.label} ({z.id})
                  </option>
                ))}
              </select>

              <select
                className="mansion-select"
                aria-label={`Canal dedicado de ${room.name}`}
                value={room.ownerChannelId ?? ''}
                disabled={busy !== null}
                onChange={e =>
                  handleUpdateRoom(
                    room.roomId,
                    room.buildingId,
                    room.floor,
                    room.zoneType,
                    e.target.value ? e.target.value : null,
                    room.customLabel
                  )
                }
              >
                <option value="">Herdar do andar (compartilhada)</option>
                {activeChannels.map(ch => (
                  <option key={ch.id} value={ch.id}>
                    Exclusiva: {ch.name}
                  </option>
                ))}
              </select>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                {room.hasOverride ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => handleResetRoom(room.roomId)}
                  >
                    Restaurar
                  </Button>
                ) : (
                  <Badge tone="neutral">Padrão</Badge>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Add override for Builder / custom room */}
        <div
          style={{
            marginTop: 12,
            paddingTop: 12,
            borderTop: '1px solid var(--color-border-subtle)',
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            alignItems: 'flex-end',
          }}
        >
          <FormField label="ID da sala customizada (Builder)">
            <input
              className="mansion-input"
              style={{ width: 175 }}
              placeholder="Ex.: builder_room_2f_1"
              value={customRoomId}
              onChange={e => setCustomRoomId(e.target.value)}
            />
          </FormField>
          <FormField label="Nome opcional">
            <input
              className="mansion-input"
              style={{ width: 165 }}
              placeholder="Ex.: Estúdio Canal B"
              value={customRoomLabel}
              onChange={e => setCustomRoomLabel(e.target.value)}
            />
          </FormField>
          <FormField label="Zona semântica">
            <select
              className="mansion-select"
              value={customRoomZone}
              onChange={e => setCustomRoomZone(e.target.value)}
            >
              {CANONICAL_ZONE_TYPES.map(z => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Canal dedicado">
            <select
              className="mansion-select"
              value={customRoomChannelId}
              onChange={e => setCustomRoomChannelId(e.target.value)}
            >
              <option value="">Herdar do andar</option>
              {activeChannels.map(ch => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>
          </FormField>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy !== null}
            onClick={handleAddCustomRoomOverride}
          >
            + Definir override de sala
          </Button>
        </div>
      </PanelCard>

      {/* Compact Live Preview: Active Projects & Current Office Activity */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: 12,
        }}
      >
        <PanelCard
          title="Equipes de Projetos Ativos"
          subtitle="Progresso em tempo real dos projetos vinculados aos escritórios."
        >
          {activeProjects.length === 0 ? (
            <EmptyState
              title="Nenhum projeto ativo no momento"
              subtitle="Inicie um projeto ou workflow para acompanhar as etapas aqui."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {activeProjects.map(proj => (
                <div
                  key={proj.projectId}
                  style={{
                    padding: 10,
                    background: 'var(--color-surface-secondary)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-control)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: 12.5, color: 'var(--color-text-primary)' }}>
                      {proj.projectName}
                    </strong>
                    {proj.channelName && <Badge tone="gold">{proj.channelName}</Badge>}
                  </div>
                  <BarMetric
                    label={proj.activeSummary}
                    valueLabel={`${proj.progressPercent}% (${proj.counts.done}/${proj.steps.length})`}
                    percent={proj.progressPercent}
                    tone={proj.counts.blocked > 0 ? 'warning' : 'gold'}
                  />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {proj.steps.slice(0, 6).map(step => (
                      <Badge
                        key={step.key}
                        tone={
                          step.status === 'done'
                            ? 'success'
                            : step.status === 'running'
                              ? 'info'
                              : step.status === 'review'
                                ? 'gold'
                                : step.status === 'blocked'
                                  ? 'danger'
                                  : 'neutral'
                        }
                      >
                        {step.name}
                        {step.assigneeName ? ` · ${step.assigneeName}` : ''}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </PanelCard>

        <PanelCard
          title="Atividade Atual no Escritório"
          subtitle="Posição operacional derivada do estado real de execução, War Room e QA."
        >
          {roster.length === 0 ? (
            <EmptyState
              title="Nenhum agente visível"
              subtitle="Cadastre perfis organizacionais ou habilite agentes ociosos nas preferências."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {roster.map(agent => {
                const activity = WORLD_ACTIVITY_META[agent.worldActivity];
                return (
                  <div
                    key={agent.profileId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      padding: '7px 10px',
                      background: 'var(--color-surface-secondary)',
                      border: '1px solid var(--color-border-subtle)',
                      borderRadius: 'var(--radius-control)',
                      fontSize: 12,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ color: 'var(--color-text-primary)' }}>
                          {agent.displayName}
                        </strong>
                        {agent.isCeo && <Badge tone="gold">CEO / Supervisor</Badge>}
                        {agent.roleName && !agent.isCeo && (
                          <Badge tone="neutral">{agent.roleName}</Badge>
                        )}
                        {agent.channelName && <Badge tone="info">{agent.channelName}</Badge>}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 2 }}>
                        Estação: <code>{agent.workstationId ?? 'sem cadeira'}</code> · Zona:{' '}
                        {getZoneLabel(agent.targetZoneType)}
                        {agent.targetRoomHint ? ` (${agent.targetRoomHint})` : ''}
                        {agent.waitingReason ? ` · ${agent.waitingReason}` : ''}
                      </div>
                    </div>
                    <StatusIndicator tone={activity.tone} label={activity.label} alwaysShowLabel />
                  </div>
                );
              })}
            </div>
          )}
        </PanelCard>
      </div>
    </div>
  );
};
