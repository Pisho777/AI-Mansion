import React, { useEffect, useMemo, useState } from 'react';
import type {
  AgentPersonalityInput,
  Character,
  CharacterAccessoryId,
  CharacterOutfitId,
  PersonalityFormality,
  ProviderTestResult,
} from '@shared/types';
import { useTranslation } from '../../i18n/useTranslation';
import { useMansionStore, type AgentDetailSubtabId } from '../../store/useMansionStore';
import { PALETTE_PRESETS } from '../../visual/character-visuals';
import { CharacterPortrait } from '../CharacterPortrait';
import { VNOverlay } from '../VNOverlay';
import { AgentActivityPanel } from './AgentActivityPanel';
import { Badge, Button, EmptyState, FormField, PanelCard, StatusChip, TabsBar } from '../ui';

interface AgentDetailPageProps {
  character: Character;
  onNotification: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
}

const WORKSTATION_OPTIONS = [
  'office_desk_1',
  'lab_desk_1',
  'study_desk_1',
  'bookshelf_1',
  'lounge_sofa_1',
];

export const AgentDetailPage: React.FC<AgentDetailPageProps> = ({ character, onNotification }) => {
  const { t } = useTranslation();
  const agentDetailSubtab = useMansionStore(s => s.agentDetailSubtab);
  const setAgentDetailSubtab = useMansionStore(s => s.setAgentDetailSubtab);
  const agents = useMansionStore(s => s.agents);
  const agentStatuses = useMansionStore(s => s.agentStatuses);
  const organization = useMansionStore(s => s.organization);
  const personalities = useMansionStore(s => s.personalities);
  const personalityTemplates = useMansionStore(s => s.personalityTemplates);
  const providers = useMansionStore(s => s.providers);
  const usageSummary = useMansionStore(s => s.usageSummary);
  const tasks = useMansionStore(s => s.tasks);
  const orchestrationExecutions = useMansionStore(s => s.orchestrationExecutions);
  const logs = useMansionStore(s => s.logs);
  const activeCharacterSessions = useMansionStore(s => s.activeCharacterSessions);

  const updateCharacter = useMansionStore(s => s.updateCharacter);
  const deleteCharacter = useMansionStore(s => s.deleteCharacter);
  const savePersonality = useMansionStore(s => s.savePersonality);
  const savePersonalityTemplate = useMansionStore(s => s.savePersonalityTemplate);
  const bindAgentProvider = useMansionStore(s => s.bindAgentProvider);
  const testProvider = useMansionStore(s => s.testProvider);
  const refreshOrganization = useMansionStore(s => s.refreshOrganization);
  const runTask = useMansionStore(s => s.runTask);
  const cancelTask = useMansionStore(s => s.cancelTask);
  const openCentral = useMansionStore(s => s.openCentral);
  const selectCentralAgent = useMansionStore(s => s.selectCentralAgent);

  const orgEntry = useMemo(() => {
    if (!organization) return null;
    if (character.organizationalAgentId) {
      const explicitById = organization.agentProfiles.find(
        ap => ap.profile.id === character.organizationalAgentId
      );
      if (explicitById) return explicitById;
    }
    const explicitByChar = organization.agentProfiles.find(
      ap => ap.profile.characterId === character.id
    );
    if (explicitByChar) return explicitByChar;
    const unlinkedByAdapter = organization.agentProfiles.filter(
      ap => !ap.profile.characterId && ap.profile.providerAdapterId === character.agentId
    );
    return unlinkedByAdapter.length === 1 ? unlinkedByAdapter[0]! : null;
  }, [organization, character]);

  const orgProfile = orgEntry?.profile ?? null;
  const linkedAdapter = agents.find(a => a.id === character.agentId) ?? null;
  const liveStatus = agentStatuses[character.agentId] ?? linkedAdapter?.status ?? 'offline';

  // Ensure persistent chat session when Conversation subtab is shown
  const [ensuredSessionId, setEnsuredSessionId] = useState<string | null>(
    activeCharacterSessions[character.id]?.sessionId ?? null
  );

  useEffect(() => {
    const existing = activeCharacterSessions[character.id]?.sessionId;
    if (existing) {
      setEnsuredSessionId(existing);
      return;
    }
    if (agentDetailSubtab !== 'conversation') return;
    let active = true;
    void window.aiMansion.sessions
      .create({
        characterId: character.id,
        adapterId: character.agentId,
        model: character.modelId,
      })
      .then(sid => {
        if (active) setEnsuredSessionId(sid);
      })
      .catch(() => {
        if (active) setEnsuredSessionId(window.aiMansion.utils.generateUUID());
      });
    return () => {
      active = false;
    };
  }, [
    activeCharacterSessions,
    agentDetailSubtab,
    character.agentId,
    character.id,
    character.modelId,
  ]);

  // 2) Profile State
  const [profName, setProfName] = useState(character.name);
  const [profFunction, setProfFunction] = useState(character.function);
  const [profDept, setProfDept] = useState(character.department);
  const [profWorkstation, setProfWorkstation] = useState(character.workstation);
  const [profOutfit, setProfOutfit] = useState<CharacterOutfitId>(
    character.appearance.outfit ?? 'tech_lab'
  );
  const [profAccessory, setProfAccessory] = useState<CharacterAccessoryId>(
    character.appearance.accessories?.[0] ?? 'none'
  );
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 3) Social Personality State (Strictly decoupled from Role!)
  const matchedPersonality = useMemo(
    () =>
      personalities.find(
        p => p.characterId === character.id || (orgProfile && p.agentProfileId === orgProfile.id)
      ) ?? null,
    [personalities, character.id, orgProfile]
  );

  const [socialName, setSocialName] = useState(character.name);
  const [formOfAddress, setFormOfAddress] = useState('Master');
  const [tone, setTone] = useState('cordial');
  const [formality, setFormality] = useState<PersonalityFormality>('balanced');
  const [humor, setHumor] = useState('sutil');
  const [narrativeStyle, setNarrativeStyle] = useState('natural');
  const [responseStyle, setResponseStyle] = useState('claro e objetivo');
  const [traitsText, setTraitsText] = useState('');
  const [commPrefsText, setCommPrefsText] = useState('');
  const [convInstructions, setConvInstructions] = useState('');
  const [templateNameInput, setTemplateNameInput] = useState('');

  // 4) Organizational Role State (Strictly decoupled from Personality!)
  const [roleId, setRoleId] = useState(orgProfile?.roleId ?? '');
  const [departmentId, setDepartmentId] = useState(orgProfile?.departmentId ?? '');
  const [supervisorProfileId, setSupervisorProfileId] = useState(
    orgProfile?.supervisorProfileId ?? ''
  );
  const [maxConcurrency, setMaxConcurrency] = useState(
    String(orgProfile?.executionLimits.maxConcurrentTasks ?? 1)
  );
  const [toolsText, setToolsText] = useState((orgProfile?.tools ?? []).join(', '));
  const [skillsText, setSkillsText] = useState((orgProfile?.skills ?? []).join(', '));

  // 5) Provider & Model Binding State
  const matchedProvider =
    providers.find(p => p.adapterId === character.agentId) ?? providers[0] ?? null;
  const [selectedProviderConfigId, setSelectedProviderConfigId] = useState(
    matchedProvider?.id ?? ''
  );
  const [selectedModelId, setSelectedModelId] = useState(
    character.modelId ?? orgProfile?.modelId ?? matchedProvider?.defaultModel ?? ''
  );
  const [testingResult, setTestingResult] = useState<ProviderTestResult | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setProfName(character.name);
    setProfFunction(character.function);
    setProfDept(character.department);
    setProfWorkstation(character.workstation);
    setProfOutfit(character.appearance.outfit ?? 'tech_lab');
    setProfAccessory(character.appearance.accessories?.[0] ?? 'none');
    setConfirmDelete(false);
  }, [character]);

  useEffect(() => {
    if (matchedPersonality) {
      setSocialName(matchedPersonality.socialName);
      setFormOfAddress(matchedPersonality.formOfAddress);
      setTone(matchedPersonality.tone);
      setFormality(matchedPersonality.formality);
      setHumor(matchedPersonality.humor);
      setNarrativeStyle(matchedPersonality.narrativeStyle);
      setResponseStyle(matchedPersonality.responseStyle);
      setTraitsText(matchedPersonality.behavioralTraits.join(', '));
      setCommPrefsText(matchedPersonality.communicationPreferences.join(', '));
      setConvInstructions(matchedPersonality.conversationInstructions);
    } else {
      setSocialName(character.name);
      setFormOfAddress('Master');
      setTone('cordial');
      setFormality('balanced');
      setHumor('sutil');
      setNarrativeStyle('natural');
      setResponseStyle('claro e objetivo');
      setTraitsText('');
      setCommPrefsText('');
      setConvInstructions(character.personality || '');
    }
  }, [matchedPersonality, character.name, character.personality]);

  useEffect(() => {
    setRoleId(orgProfile?.roleId ?? '');
    setDepartmentId(orgProfile?.departmentId ?? '');
    setSupervisorProfileId(orgProfile?.supervisorProfileId ?? '');
    setMaxConcurrency(String(orgProfile?.executionLimits.maxConcurrentTasks ?? 1));
    setToolsText((orgProfile?.tools ?? []).join(', '));
    setSkillsText((orgProfile?.skills ?? []).join(', '));
  }, [orgProfile]);

  useEffect(() => {
    const prov = providers.find(p => p.adapterId === character.agentId) ?? providers[0];
    if (prov) {
      setSelectedProviderConfigId(prov.id);
    }
    setSelectedModelId(character.modelId ?? orgProfile?.modelId ?? prov?.defaultModel ?? '');
    setTestingResult(null);
  }, [character.agentId, character.modelId, orgProfile?.modelId, providers]);

  const currentProvider = providers.find(p => p.id === selectedProviderConfigId) ?? matchedProvider;

  const agentUsageRecords = useMemo(() => {
    if (!usageSummary) return [];
    return usageSummary.records.filter(
      r => r.adapterId === character.agentId || (orgProfile && r.agentProfileId === orgProfile.id)
    );
  }, [usageSummary, character.agentId, orgProfile]);

  const agentTasks = useMemo(
    () =>
      tasks.filter(
        tk =>
          tk.assignee === character.agentId ||
          tk.assignee === character.id ||
          (orgProfile && tk.assigneeProfileId === orgProfile.id)
      ),
    [tasks, character.agentId, character.id, orgProfile]
  );

  const agentLogs = useMemo(
    () => logs.filter(l => l.agentId === character.agentId || l.agentId === character.id),
    [logs, character.agentId, character.id]
  );

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      await updateCharacter(character.id, {
        name: profName.trim() || character.name,
        function: profFunction.trim() || character.function,
        department: profDept.trim() || character.department,
        workstation: profWorkstation,
        appearance: {
          ...character.appearance,
          outfit: profOutfit,
          accessories: profAccessory === 'none' ? [] : [profAccessory],
        },
      });
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyTemplate = (templateId: string) => {
    const tpl = personalityTemplates.find(item => item.id === templateId);
    if (!tpl) return;
    setFormOfAddress(tpl.formOfAddress);
    setTone(tpl.tone);
    setFormality(tpl.formality);
    setHumor(tpl.humor);
    setNarrativeStyle(tpl.narrativeStyle);
    setResponseStyle(tpl.responseStyle);
    setTraitsText(tpl.behavioralTraits.join(', '));
    setCommPrefsText(tpl.communicationPreferences.join(', '));
    setConvInstructions(tpl.conversationInstructions);
  };

  const handleSavePersonality = async () => {
    setSaving(true);
    try {
      const payload: AgentPersonalityInput = {
        id: matchedPersonality?.id,
        characterId: character.id,
        agentProfileId: orgProfile?.id,
        socialName: socialName.trim() || character.name,
        formOfAddress: formOfAddress.trim() || 'Master',
        tone: tone.trim() || 'cordial',
        formality,
        humor: humor.trim() || 'sutil',
        narrativeStyle: narrativeStyle.trim() || 'natural',
        responseStyle: responseStyle.trim() || 'objetivo',
        behavioralTraits: traitsText
          .split(',')
          .map(s => s.trim())
          .filter(Boolean),
        communicationPreferences: commPrefsText
          .split(',')
          .map(s => s.trim())
          .filter(Boolean),
        conversationInstructions: convInstructions.trim(),
      };
      await savePersonality(payload);
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTemplate = async () => {
    const name = templateNameInput.trim();
    if (!name) return;
    setSaving(true);
    try {
      await savePersonalityTemplate({
        name,
        description: `Template criado a partir de ${socialName}`,
        formOfAddress,
        tone,
        formality,
        humor,
        narrativeStyle,
        responseStyle,
        behavioralTraits: traitsText
          .split(',')
          .map(s => s.trim())
          .filter(Boolean),
        communicationPreferences: commPrefsText
          .split(',')
          .map(s => s.trim())
          .filter(Boolean),
        conversationInstructions: convInstructions,
      });
      setTemplateNameInput('');
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRole = async () => {
    setSaving(true);
    try {
      await window.aiMansion.org.saveAgent({
        id: orgProfile?.id,
        name: orgProfile?.name ?? character.name,
        description: orgProfile?.description ?? character.description,
        providerAdapterId: character.agentId,
        characterId: character.id,
        roleId: roleId || undefined,
        departmentId: departmentId || undefined,
        supervisorProfileId: supervisorProfileId || undefined,
        tools: toolsText
          .split(',')
          .map(s => s.trim())
          .filter(Boolean),
        skills: skillsText
          .split(',')
          .map(s => s.trim())
          .filter(Boolean),
        executionLimits: {
          maxConcurrentTasks: Math.max(1, Number(maxConcurrency) || 1),
          timeoutMs: orgProfile?.executionLimits.timeoutMs ?? 120000,
          maxRetries: orgProfile?.executionLimits.maxRetries ?? 1,
        },
        active: true,
      });
      await refreshOrganization();
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleBindModel = async () => {
    if (!selectedProviderConfigId || !selectedModelId.trim()) return;
    setSaving(true);
    try {
      await bindAgentProvider({
        characterId: character.id,
        agentProfileId: orgProfile?.id,
        providerConfigId: selectedProviderConfigId,
        modelId: selectedModelId.trim(),
      });
      onNotification(t.common.saved, 'success');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestProvider = async () => {
    if (!selectedProviderConfigId) return;
    setSaving(true);
    try {
      const res = await testProvider(selectedProviderConfigId);
      setTestingResult(res);
      onNotification(res.details, res.ok ? 'success' : 'warning');
    } catch (err) {
      onNotification(String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const subtabs: Array<{ id: AgentDetailSubtabId; label: string }> = [
    { id: 'conversation', label: t.central.agents.subtabs.conversation },
    { id: 'activity', label: 'Atividade' },
    { id: 'profile', label: t.central.agents.subtabs.profile },
    { id: 'personality', label: t.central.agents.subtabs.personality },
    { id: 'role', label: t.central.agents.subtabs.role },
    { id: 'model', label: t.central.agents.subtabs.model },
    { id: 'usage', label: t.central.agents.subtabs.usage },
    { id: 'tasks', label: t.central.agents.subtabs.tasks },
    { id: 'history', label: t.central.agents.subtabs.history },
  ];

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 12, height: '100%', minHeight: 0 }}
    >
      {/* Agent Header */}
      <PanelCard style={{ padding: '10px 14px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 16 }}>{character.name}</strong>
                <StatusChip status={liveStatus} connected={linkedAdapter?.healthy ?? false} />
                <Badge tone="gold">{character.agentId}</Badge>
                {character.modelId && <Badge tone="info">{character.modelId}</Badge>}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                {character.function} • {character.department}
              </div>
            </div>
          </div>
          <TabsBar
            compact
            active={agentDetailSubtab}
            onChange={setAgentDetailSubtab}
            tabs={subtabs}
          />
        </div>
      </PanelCard>

      {/* Subtab Body */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {agentDetailSubtab === 'conversation' && (
          <div style={{ height: '100%', minHeight: 460 }}>
            <VNOverlay embedded characterId={character.id} sessionId={ensuredSessionId} />
          </div>
        )}

        {agentDetailSubtab === 'activity' && (
          <AgentActivityPanel
            profileId={orgEntry?.profile.id ?? null}
            characterId={character.id}
            agentName={character.name}
          />
        )}

        {agentDetailSubtab === 'profile' && (
          <PanelCard title={t.central.agents.subtabs.profile}>
            <div
              style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 220px) 1fr', gap: 16 }}
            >
              <div
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}
              >
                <CharacterPortrait character={character} size={185} />
                <div
                  style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}
                >
                  {Object.entries(PALETTE_PRESETS).map(([key, pal]) => (
                    <button
                      key={key}
                      type="button"
                      title={key}
                      onClick={() =>
                        void updateCharacter(character.id, {
                          appearance: { ...character.appearance, palette: pal },
                        })
                      }
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        border: '2px solid var(--border-gold)',
                        background: pal.primary,
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: 12,
                }}
              >
                <FormField label={t.common.name}>
                  <input
                    className="mansion-input"
                    value={profName}
                    onChange={e => setProfName(e.target.value)}
                  />
                </FormField>
                <FormField label="Função / Título">
                  <input
                    className="mansion-input"
                    value={profFunction}
                    onChange={e => setProfFunction(e.target.value)}
                  />
                </FormField>
                <FormField label={t.central.agents.department}>
                  <input
                    className="mansion-input"
                    value={profDept}
                    onChange={e => setProfDept(e.target.value)}
                  />
                </FormField>
                <FormField label="Estação de Trabalho">
                  <select
                    className="mansion-select"
                    value={profWorkstation}
                    onChange={e => setProfWorkstation(e.target.value)}
                  >
                    {WORKSTATION_OPTIONS.map(ws => (
                      <option key={ws} value={ws}>
                        {ws}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Traje Visual">
                  <select
                    className="mansion-select"
                    value={profOutfit}
                    onChange={e => setProfOutfit(e.target.value as CharacterOutfitId)}
                  >
                    <option value="tech_lab">Tech Lab</option>
                    <option value="maid_classic">Clássico Mansão</option>
                    <option value="scholar_robe">Erudito</option>
                    <option value="casual_lounge">Casual</option>
                  </select>
                </FormField>
                <FormField label="Acessório">
                  <select
                    className="mansion-select"
                    value={profAccessory}
                    onChange={e => setProfAccessory(e.target.value as CharacterAccessoryId)}
                  >
                    <option value="none">Nenhum</option>
                    <option value="glasses">Óculos</option>
                    <option value="headphones">Fones</option>
                    <option value="headband">Tiara</option>
                    <option value="ribbon">Laço</option>
                  </select>
                </FormField>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16 }}>
              {character.id !== 'hermes' ? (
                confirmDelete ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() =>
                        void deleteCharacter(character.id).then(ok => {
                          if (ok) selectCentralAgent(null);
                        })
                      }
                    >
                      Confirmar Exclusão
                    </Button>
                    <Button size="sm" onClick={() => setConfirmDelete(false)}>
                      {t.common.cancel}
                    </Button>
                  </div>
                ) : (
                  <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>
                    {t.common.delete}
                  </Button>
                )
              ) : (
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Personagem principal Hermes protegido
                </span>
              )}
              <Button variant="primary" disabled={saving} onClick={() => void handleSaveProfile()}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </div>
          </PanelCard>
        )}

        {agentDetailSubtab === 'personality' && (
          <PanelCard
            title={t.central.agents.subtabs.personality}
            subtitle={t.central.agents.personalityDecoupledNote}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 12,
                marginBottom: 12,
              }}
            >
              <FormField label={t.central.agents.templateSelect}>
                <select
                  className="mansion-select"
                  defaultValue=""
                  onChange={e => handleApplyTemplate(e.target.value)}
                >
                  <option value="" disabled>
                    Aplicar modelo reutilizável...
                  </option>
                  {personalityTemplates.map(tpl => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label={t.central.agents.socialName}>
                <input
                  className="mansion-input"
                  value={socialName}
                  onChange={e => setSocialName(e.target.value)}
                />
              </FormField>
              <FormField label={t.central.agents.formOfAddress}>
                <input
                  className="mansion-input"
                  value={formOfAddress}
                  onChange={e => setFormOfAddress(e.target.value)}
                />
              </FormField>
              <FormField label={t.central.agents.tone}>
                <input
                  className="mansion-input"
                  value={tone}
                  onChange={e => setTone(e.target.value)}
                />
              </FormField>
              <FormField label={t.central.agents.formality}>
                <select
                  className="mansion-select"
                  value={formality}
                  onChange={e => setFormality(e.target.value as PersonalityFormality)}
                >
                  <option value="casual">Casual</option>
                  <option value="balanced">Equilibrado</option>
                  <option value="formal">Formal</option>
                  <option value="noble">Nobre / Cortês</option>
                </select>
              </FormField>
              <FormField label={t.central.agents.humor}>
                <input
                  className="mansion-input"
                  value={humor}
                  onChange={e => setHumor(e.target.value)}
                />
              </FormField>
              <FormField label={t.central.agents.narrativeStyle}>
                <input
                  className="mansion-input"
                  value={narrativeStyle}
                  onChange={e => setNarrativeStyle(e.target.value)}
                />
              </FormField>
              <FormField label={t.central.agents.responseStyle}>
                <input
                  className="mansion-input"
                  value={responseStyle}
                  onChange={e => setResponseStyle(e.target.value)}
                />
              </FormField>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <FormField label={t.central.agents.traits}>
                <input
                  className="mansion-input"
                  value={traitsText}
                  onChange={e => setTraitsText(e.target.value)}
                />
              </FormField>
              <FormField label={t.central.agents.commPrefs}>
                <input
                  className="mansion-input"
                  value={commPrefsText}
                  onChange={e => setCommPrefsText(e.target.value)}
                />
              </FormField>
              <FormField label={t.central.agents.conversationInstructions}>
                <textarea
                  className="mansion-textarea"
                  rows={4}
                  value={convInstructions}
                  onChange={e => setConvInstructions(e.target.value)}
                />
              </FormField>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
                marginTop: 14,
              }}
            >
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  className="mansion-input"
                  style={{ width: 230 }}
                  placeholder={t.central.agents.templateNamePlaceholder}
                  value={templateNameInput}
                  onChange={e => setTemplateNameInput(e.target.value)}
                />
                <Button
                  size="sm"
                  disabled={!templateNameInput.trim() || saving}
                  onClick={() => void handleSaveTemplate()}
                >
                  {t.central.agents.saveAsTemplate}
                </Button>
              </div>
              <Button
                variant="primary"
                disabled={saving}
                onClick={() => void handleSavePersonality()}
              >
                {saving ? t.common.saving : t.common.save}
              </Button>
            </div>
          </PanelCard>
        )}

        {agentDetailSubtab === 'role' && (
          <PanelCard
            title={t.central.agents.subtabs.role}
            subtitle={t.central.agents.roleDecoupledNote}
            right={
              <Button size="sm" onClick={() => openCentral('organization')}>
                Gerenciar Cargos na Organização
              </Button>
            }
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 12,
              }}
            >
              <FormField label={t.central.agents.department}>
                <select
                  className="mansion-select"
                  value={departmentId}
                  onChange={e => setDepartmentId(e.target.value)}
                >
                  <option value="">{t.common.none}</option>
                  {(organization?.departments ?? []).map(dept => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label={t.central.agents.assignedRole}>
                <select
                  className="mansion-select"
                  value={roleId}
                  onChange={e => setRoleId(e.target.value)}
                >
                  <option value="">{t.common.none}</option>
                  {(organization?.roles ?? []).map(role => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label={t.central.agents.supervisor}>
                <select
                  className="mansion-select"
                  value={supervisorProfileId}
                  onChange={e => setSupervisorProfileId(e.target.value)}
                >
                  <option value="">{t.common.none}</option>
                  {(organization?.agentProfiles ?? [])
                    .filter(ap => ap.profile.id !== orgProfile?.id)
                    .map(ap => (
                      <option key={ap.profile.id} value={ap.profile.id}>
                        {ap.profile.name}
                      </option>
                    ))}
                </select>
              </FormField>

              <FormField label={t.central.agents.maxConcurrency}>
                <input
                  type="number"
                  min={1}
                  max={8}
                  className="mansion-input"
                  value={maxConcurrency}
                  onChange={e => setMaxConcurrency(e.target.value)}
                />
              </FormField>
            </div>

            <div
              style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}
            >
              <FormField label="Ferramentas Autorizadas (vírgula)">
                <input
                  className="mansion-input"
                  value={toolsText}
                  onChange={e => setToolsText(e.target.value)}
                />
              </FormField>
              <FormField label="Competências / Skills (vírgula)">
                <input
                  className="mansion-input"
                  value={skillsText}
                  onChange={e => setSkillsText(e.target.value)}
                />
              </FormField>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
              <Button variant="primary" disabled={saving} onClick={() => void handleSaveRole()}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </div>
          </PanelCard>
        )}

        {agentDetailSubtab === 'model' && (
          <PanelCard title={t.central.agents.subtabs.model}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: 12,
              }}
            >
              <FormField label={t.central.agents.linkedProvider}>
                <select
                  className="mansion-select"
                  value={selectedProviderConfigId}
                  onChange={e => {
                    const nextId = e.target.value;
                    setSelectedProviderConfigId(nextId);
                    const p = providers.find(item => item.id === nextId);
                    if (p?.defaultModel) setSelectedModelId(p.defaultModel);
                  }}
                >
                  {providers.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.providerKind})
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label={t.central.agents.linkedModel}>
                <input
                  className="mansion-input"
                  value={selectedModelId}
                  onChange={e => setSelectedModelId(e.target.value)}
                  placeholder={
                    currentProvider?.defaultModel && currentProvider.defaultModel.length > 0
                      ? currentProvider.defaultModel
                      : 'model-id'
                  }
                />
              </FormField>
            </div>

            {currentProvider && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                  {t.central.agents.capabilitiesTitle}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <Badge tone={currentProvider.capabilities.streaming ? 'success' : 'neutral'}>
                    Streaming: {currentProvider.capabilities.streaming ? 'Sim' : 'Não'}
                  </Badge>
                  <Badge tone={currentProvider.capabilities.tools ? 'success' : 'neutral'}>
                    Tools: {currentProvider.capabilities.tools ? 'Sim' : 'Não'}
                  </Badge>
                  <Badge tone={currentProvider.capabilities.cancellation ? 'success' : 'neutral'}>
                    Cancelamento: {currentProvider.capabilities.cancellation ? 'Sim' : 'Não'}
                  </Badge>
                  <Badge tone="info">Uso: {currentProvider.capabilities.usageReporting}</Badge>
                </div>
              </div>
            )}

            {testingResult?.models && testingResult.models.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  {t.central.ai.discoveredModels}:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {testingResult.models.map(m => (
                    <Button
                      key={m.id}
                      size="sm"
                      variant={selectedModelId === m.id ? 'primary' : 'default'}
                      onClick={() => setSelectedModelId(m.id)}
                    >
                      {m.id}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16 }}>
              <Button
                disabled={saving || !selectedProviderConfigId}
                onClick={() => void handleTestProvider()}
              >
                {t.central.agents.testProvider}
              </Button>
              <Button
                variant="primary"
                disabled={saving || !selectedProviderConfigId || !selectedModelId.trim()}
                onClick={() => void handleBindModel()}
              >
                {t.central.agents.bindModel}
              </Button>
            </div>
          </PanelCard>
        )}

        {agentDetailSubtab === 'usage' && (
          <PanelCard title={t.central.agents.subtabs.usage}>
            {agentUsageRecords.length === 0 ? (
              <EmptyState
                icon="chart"
                title="Sem consumo registrado para este agente"
                subtitle="As chamadas de IA feitas por este agente aparecem aqui com tokens e custo."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {agentUsageRecords.slice(0, 25).map(rec => (
                  <div
                    key={rec.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'var(--surface-input-background)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <strong>{rec.modelId}</strong> •{' '}
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {t.central.ai.usageSources[rec.usageSource]}
                      </span>
                    </div>
                    <div style={{ fontFamily: 'var(--font-mono)' }}>
                      {rec.totalTokens.toLocaleString()} tok •{' '}
                      {rec.isLocal
                        ? '$0 local'
                        : rec.costUsd !== null
                          ? `$${rec.costUsd.toFixed(4)}`
                          : '—'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </PanelCard>
        )}

        {agentDetailSubtab === 'tasks' && (
          <PanelCard title={t.central.agents.subtabs.tasks}>
            {agentTasks.length === 0 ? (
              <EmptyState
                icon="tasks"
                title="Nenhuma tarefa atribuída"
                subtitle="Crie uma tarefa direta ou um objetivo na aba Tarefas e escolha este agente."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {agentTasks.map(tk => (
                  <div
                    key={tk.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'var(--surface-input-background)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{tk.title}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {tk.status} • Prioridade: {tk.priority}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {tk.status === 'pending' || tk.status === 'assigned' ? (
                        <Button size="sm" variant="primary" onClick={() => void runTask(tk.id)}>
                          Executar
                        </Button>
                      ) : tk.status === 'running' ? (
                        <Button size="sm" variant="danger" onClick={() => void cancelTask(tk.id)}>
                          {t.common.cancel}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </PanelCard>
        )}

        {agentDetailSubtab === 'history' && (
          <PanelCard title={t.central.agents.subtabs.history}>
            {orchestrationExecutions.filter(ex => ex.agentId === character.agentId).length === 0 &&
            agentLogs.length === 0 ? (
              <EmptyState
                icon="conversations"
                title="Histórico vazio"
                subtitle="Execuções e registros deste agente aparecem aqui depois da primeira conversa ou tarefa."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {orchestrationExecutions
                  .filter(ex => ex.agentId === character.agentId)
                  .slice(0, 15)
                  .map(ex => (
                    <div
                      key={ex.executionId}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: 'var(--surface-input-background)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: 12,
                      }}
                    >
                      <strong>Execução #{ex.attempt}</strong> • {ex.status} • Tarefa{' '}
                      {ex.taskId.slice(0, 8)}
                    </div>
                  ))}
                {agentLogs.slice(0, 20).map(log => (
                  <div
                    key={log.id}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 6,
                      background: 'rgba(255,255,255,0.03)',
                      fontSize: 11.5,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    [{new Date(log.timestamp).toLocaleTimeString()}] {log.component} — {log.action}
                  </div>
                ))}
              </div>
            )}
          </PanelCard>
        )}
      </div>
    </div>
  );
};
