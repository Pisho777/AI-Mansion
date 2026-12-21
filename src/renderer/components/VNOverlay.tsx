/**
 * Visual Novel Overlay — AI MANSION (Bloco F: F-ANT-001..F-ANT-008)
 * Interactive character dialogue with Camada B anime portrait (ADR-004),
 * session-isolated streaming, configurable typewriter, honest cancellation,
 * searchable/starred SQLite history, quick config, and safe attachment preview.
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { CharacterMemoryPanel } from './CharacterMemoryPanel';
import type {
  AdapterPublicInfo,
  ConversationAttachmentRef,
  ConversationEntry,
  ConversationMessageStatus,
  TypedAgentEvent,
  VNAttachmentPreview,
  VNCancelResult,
  VNExpression,
  VNPose,
} from '@shared/types';
import { useMansionStore } from '../store/useMansionStore';
import { mapAgentStatusToBehavior } from '../game/mansion-world-sim';
import {
  mapBehavioralStateToVNExpression,
  resolveCharacterIdentity,
} from '../visual/character-visuals';
import { CharacterPortrait } from './CharacterPortrait';
import { agentStatusLabel } from './ui/agent-status';
import { ATTACHMENT_STATUS_META, VNInspectorModal } from './VNInspectorModal';
import '../styles/vn-overlay.css';

export interface VNOverlayProps {
  characterId?: string | null;
  sessionId?: string | null;
  onClose?: () => void;
  embedded?: boolean;
  style?: React.CSSProperties;
  /** Name shown for the agent when the chat is about a work profile, not the host character. */
  displayName?: string;
  /** Hide the portrait column (agents without a character of their own). */
  hidePortrait?: boolean;
  /** Opens a fresh conversation when the parent owns the session (sessionId prop). */
  onNewSession?: () => void | Promise<void>;
}

interface UIMessage extends ConversationEntry {
  isTyping?: boolean;
  toolsUsed?: string[];
}

const VN_EXPRESSION_OPTIONS: ReadonlyArray<{ id: VNExpression; label: string }> = [
  { id: 'idle', label: 'Neutro' },
  { id: 'thinking', label: 'Pensando' },
  { id: 'concentration', label: 'Focado' },
  { id: 'happiness', label: 'Satisfeito' },
  { id: 'celebration', label: 'Concluído' },
  { id: 'concern', label: 'Atenção' },
  { id: 'irritation', label: 'Erro / Alerta' },
  { id: 'confusion', label: 'Incerto' },
  { id: 'embarrassment', label: 'Pausado' },
  { id: 'surprise', label: 'Evento' },
  { id: 'sadness', label: 'Indisponível' },
  { id: 'sleep', label: 'Em repouso' },
];

const VN_POSE_OPTIONS: ReadonlyArray<{ id: VNPose; label: string }> = [
  { id: 'neutral', label: 'Padrão' },
  { id: 'thinking', label: 'Reflexivo' },
  { id: 'working', label: 'Operando' },
  { id: 'celebrating', label: 'Entrega OK' },
  { id: 'greeting', label: 'Saudação' },
  { id: 'resting', label: 'Repouso' },
];

const TYPING_SPEED_OPTIONS: ReadonlyArray<{ ms: number; label: string }> = [
  { ms: 0, label: 'Instantâneo' },
  { ms: 20, label: 'Rápido (20ms)' },
  { ms: 40, label: 'Normal (40ms)' },
  { ms: 75, label: 'Pausado (75ms)' },
];

function getStatusBadgeInfo(status?: ConversationMessageStatus): {
  label: string;
  color: string;
  bg: string;
} | null {
  switch (status) {
    case 'streaming':
      return {
        label: 'Gerando...',
        color: 'var(--color-status-info)',
        bg: 'rgba(96, 165, 250, 0.16)',
      };
    case 'interrupted':
      return {
        label: '[interrompido]',
        color: 'var(--color-status-warning)',
        bg: 'rgba(251, 191, 36, 0.16)',
      };
    case 'error':
      return {
        label: '[erro]',
        color: 'var(--color-status-error)',
        bg: 'rgba(248, 113, 113, 0.16)',
      };
    default:
      return null;
  }
}

export const VNOverlay: React.FC<VNOverlayProps> = ({
  characterId,
  sessionId,
  displayName,
  hidePortrait,
  onClose,
  embedded = false,
  style,
  onNewSession,
}) => {
  const {
    vnOpen,
    vnCharacterId,
    vnSessionId,
    characters,
    agents,
    tasks,
    openVN,
    closeVN,
    updateCharacter,
    refreshAgents,
  } = useMansionStore();

  const activeCharId = characterId ?? vnCharacterId;
  const activeSessionId = sessionId ?? vnSessionId;
  const handleClose = useCallback(() => {
    if (onClose) onClose();
    else closeVN();
  }, [onClose, closeVN]);

  const character = useMemo(
    () => characters.find(c => c.id === activeCharId) ?? null,
    [characters, activeCharId]
  );

  const speakerName = displayName ?? character?.name ?? '';

  const agentInfo: AdapterPublicInfo | null = useMemo(
    () => (character ? (agents.find(a => a.id === character.agentId) ?? null) : null),
    [agents, character]
  );

  const liveBehavior = useMemo(
    () => mapAgentStatusToBehavior(agentInfo?.status ?? 'offline'),
    [agentInfo?.status]
  );

  const identity = useMemo(
    () => (character ? resolveCharacterIdentity(character) : null),
    [character]
  );

  const [allMessages, setAllMessages] = useState<UIMessage[]>([]);
  const [selectedSessionFilter, setSelectedSessionFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyStarred, setOnlyStarred] = useState(false);

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ConversationAttachmentRef[]>([]);
  const [attachmentPathInput, setAttachmentPathInput] = useState('');
  const [showAttachInput, setShowAttachInput] = useState(false);

  const [isSending, setIsSending] = useState(false);
  const [isWaitingApproval, setIsWaitingApproval] = useState(false);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [isNonStreamingRun, setIsNonStreamingRun] = useState(false);
  const [streamingStatusNotice, setStreamingStatusNotice] = useState<string | null>(null);

  const [expression, setExpression] = useState<VNExpression>('idle');
  const [pose, setPose] = useState<VNPose>('neutral');

  const [reconnecting, setReconnecting] = useState(false);
  const [cancelBanner, setCancelBanner] = useState<{
    kind: 'info' | 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const [typingSpeedMs, setTypingSpeedMs] = useState<number>(40);
  const [revealedCount, setRevealedCount] = useState<number>(0);

  const [showInspectorSidebar, setShowInspectorSidebar] = useState(false);
  const [draftPersonality, setDraftPersonality] = useState('');
  const [draftModel, setDraftModel] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  const [previewData, setPreviewData] = useState<VNAttachmentPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Refs for session-isolated streaming & typewriter engine
  const targetTextRef = useRef('');
  const displayedCountRef = useRef(0);
  const activeAssistantMsgIdRef = useRef<string | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const lastSeqRef = useRef<number>(0);
  const activeToolsRef = useRef<string[]>([]);

  const isVisible = Boolean(character && (vnOpen || characterId));

  const lastLoadedKeyRef = useRef<string | null>(null);

  // Load persisted history + character visual preferences when opening/switching character or session
  useEffect(() => {
    if (!isVisible || !character) {
      lastLoadedKeyRef.current = null;
      return;
    }
    const loadKey = `${character.id}:${activeSessionId ?? ''}`;
    if (lastLoadedKeyRef.current === loadKey) {
      return;
    }
    lastLoadedKeyRef.current = loadKey;

    setTypingSpeedMs(character.visualPreferences.typingSpeedMs ?? 40);
    setExpression(
      character.appearance.defaultExpression ?? mapBehavioralStateToVNExpression(liveBehavior)
    );
    setPose(character.appearance.defaultPose ?? 'neutral');
    setDraftPersonality(character.personality);
    setDraftModel(character.modelId ?? '');
    setCancelBanner(null);
    setStreamingStatusNotice(null);
    setSelectedSessionFilter(activeSessionId ?? 'all');

    let mounted = true;
    void window.aiMansion.conversations.list(character.id, 300).then(rawList => {
      if (!mounted) return;
      const entries = (Array.isArray(rawList) ? rawList : []) as ConversationEntry[];
      setAllMessages(
        entries.map(item => ({
          ...item,
          toolsUsed: Array.isArray(item.metadata?.toolsUsed)
            ? (item.metadata.toolsUsed as string[])
            : undefined,
        }))
      );
    });

    const timer = window.setTimeout(() => inputRef.current?.focus(), 100);
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, [isVisible, character, activeSessionId, liveBehavior]);

  // Distinct session IDs available in SQLite + current active session
  const sessionOptions = useMemo(() => {
    const ids = new Set<string>();
    if (activeSessionId) ids.add(activeSessionId);
    for (const msg of allMessages) {
      if (msg.sessionId) ids.add(msg.sessionId);
    }
    return Array.from(ids);
  }, [allMessages, activeSessionId]);

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allMessages.filter(msg => {
      if (selectedSessionFilter !== 'all' && msg.sessionId !== selectedSessionFilter) {
        return false;
      }
      if (onlyStarred && !msg.starred) {
        return false;
      }
      if (q) {
        const contentMatch = msg.content.toLowerCase().includes(q);
        const attachMatch =
          msg.attachments?.some(
            a => a.name.toLowerCase().includes(q) || (a.path ?? '').toLowerCase().includes(q)
          ) ?? false;
        if (!contentMatch && !attachMatch) return false;
      }
      return true;
    });
  }, [allMessages, selectedSessionFilter, onlyStarred, searchQuery]);

  // Independent Typewriter reveal loop
  useEffect(() => {
    if (!activeAssistantMsgIdRef.current) return;
    if (typingSpeedMs <= 0) {
      const fullLen = targetTextRef.current.length;
      if (displayedCountRef.current !== fullLen) {
        displayedCountRef.current = fullLen;
        setRevealedCount(fullLen);
      }
      return;
    }

    const timer = window.setInterval(
      () => {
        const targetLen = targetTextRef.current.length;
        const msgId = activeAssistantMsgIdRef.current;
        if (!msgId) return;

        if (displayedCountRef.current < targetLen) {
          const remaining = targetLen - displayedCountRef.current;
          const step = remaining > 60 ? 4 : remaining > 20 ? 2 : 1;
          displayedCountRef.current = Math.min(targetLen, displayedCountRef.current + step);
          setRevealedCount(displayedCountRef.current);
        }
      },
      Math.max(12, typingSpeedMs)
    );

    return () => window.clearInterval(timer);
  }, [typingSpeedMs, isSending, revealedCount]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages, revealedCount]);

  const persistAssistantMessage = useCallback(
    (
      charId: string,
      sid: string,
      msgId: string,
      content: string,
      status: ConversationMessageStatus,
      toolsUsed: string[],
      errorDetail?: string
    ) => {
      const entry: ConversationEntry & { characterId: string; sessionId: string } = {
        id: msgId,
        characterId: charId,
        sessionId: sid,
        timestamp: Date.now(),
        role: 'assistant',
        content,
        status,
        errorDetail,
        metadata: toolsUsed.length > 0 ? { toolsUsed } : undefined,
      };
      void window.aiMansion.conversations.append(entry);
    },
    []
  );

  // Strictly session-isolated event listener
  useEffect(() => {
    if (!isVisible || !character || !activeSessionId) return;
    const charId = character.id;
    const charAgentId = character.agentId;
    const boundSessionId = activeSessionId;

    const unsubscribe = window.aiMansion.agents.onEvent((rawEvent: unknown) => {
      const event = rawEvent as TypedAgentEvent;

      // Cross-character isolation guard: non-session messages MUST NOT touch another character's dialogue
      if (event.sessionId) {
        if (event.sessionId !== boundSessionId) {
          return;
        }
      } else if (event.source !== charAgentId || event.type !== 'status_change') {
        return;
      }

      if (typeof event.sequence === 'number' && event.runId) {
        if (activeRunIdRef.current && event.runId === activeRunIdRef.current) {
          if (event.sequence <= lastSeqRef.current) {
            return;
          }
          lastSeqRef.current = event.sequence;
        } else if (!activeRunIdRef.current) {
          activeRunIdRef.current = event.runId;
          lastSeqRef.current = event.sequence;
        }
      }

      switch (event.type) {
        case 'status_change': {
          const st = event.payload.status;
          if (st === 'thinking') {
            setExpression('thinking');
            setPose('thinking');
            setIsWaitingApproval(false);
          } else if (st === 'working' || st === 'researching') {
            setExpression('concentration');
            setPose('working');
            setIsWaitingApproval(false);
          } else if (st === 'waiting_approval') {
            setExpression('concern');
            setPose('neutral');
            setIsWaitingApproval(true);
          } else if (st === 'error' || st === 'disconnected' || st === 'offline') {
            setExpression('irritation');
            setPose('neutral');
            setIsWaitingApproval(false);
          } else if (st === 'idle' || st === 'finalizing') {
            setIsWaitingApproval(false);
          }
          break;
        }

        case 'message_delta': {
          const msgId = activeAssistantMsgIdRef.current;
          if (!msgId) break;
          targetTextRef.current += event.payload.text;
          setAllMessages(prev =>
            prev.map(m =>
              m.id === msgId ? { ...m, content: targetTextRef.current, status: 'streaming' } : m
            )
          );
          break;
        }

        case 'tool_start': {
          setActiveTool(event.payload.tool);
          setExpression('concentration');
          setPose('working');
          if (!activeToolsRef.current.includes(event.payload.tool)) {
            activeToolsRef.current = [...activeToolsRef.current, event.payload.tool];
          }
          break;
        }

        case 'tool_complete': {
          setActiveTool(null);
          break;
        }

        case 'approval_request': {
          setIsWaitingApproval(true);
          setExpression('concern');
          break;
        }

        case 'message_complete': {
          const msgId = activeAssistantMsgIdRef.current;
          if (!msgId) break;
          if (event.payload.text && event.payload.text.length >= targetTextRef.current.length) {
            targetTextRef.current = event.payload.text;
          }
          if (typingSpeedMs <= 0) {
            displayedCountRef.current = targetTextRef.current.length;
            setRevealedCount(displayedCountRef.current);
          }
          setAllMessages(prev =>
            prev.map(m =>
              m.id === msgId
                ? {
                    ...m,
                    content: targetTextRef.current,
                    toolsUsed:
                      activeToolsRef.current.length > 0 ? [...activeToolsRef.current] : m.toolsUsed,
                  }
                : m
            )
          );
          break;
        }

        case 'turn_complete': {
          const msgId = activeAssistantMsgIdRef.current;
          const finalStatus: ConversationMessageStatus =
            event.payload.status === 'cancelled'
              ? 'interrupted'
              : event.payload.status === 'failed'
                ? 'error'
                : 'completed';
          const finalContent =
            targetTextRef.current ||
            (finalStatus === 'interrupted' ? '[Resposta interrompida antes da conclusão]' : '');

          setIsSending(false);
          setActiveTool(null);
          setIsWaitingApproval(false);
          setExpression(
            finalStatus === 'completed'
              ? 'celebration'
              : finalStatus === 'interrupted'
                ? 'concern'
                : 'irritation'
          );
          setPose(finalStatus === 'completed' ? 'celebrating' : 'neutral');

          if (msgId) {
            displayedCountRef.current = finalContent.length;
            setRevealedCount(finalContent.length);
            const toolsSnapshot = [...activeToolsRef.current];
            setAllMessages(prev =>
              prev.map(m =>
                m.id === msgId
                  ? {
                      ...m,
                      content: finalContent,
                      status: finalStatus,
                      isTyping: false,
                      toolsUsed: toolsSnapshot.length > 0 ? toolsSnapshot : undefined,
                    }
                  : m
              )
            );
            persistAssistantMessage(
              charId,
              boundSessionId,
              msgId,
              finalContent,
              finalStatus,
              toolsSnapshot
            );
            activeAssistantMsgIdRef.current = null;
          }
          activeRunIdRef.current = null;
          lastSeqRef.current = 0;
          activeToolsRef.current = [];
          break;
        }

        case 'error': {
          const msgId = activeAssistantMsgIdRef.current;
          const errText = event.payload.message;
          const partial = targetTextRef.current;
          const full = partial ? `${partial}\n\n[Erro]: ${errText}` : `[Erro]: ${errText}`;

          setIsSending(false);
          setActiveTool(null);
          setIsWaitingApproval(false);
          setExpression('irritation');
          setPose('neutral');

          if (msgId) {
            targetTextRef.current = full;
            displayedCountRef.current = full.length;
            setRevealedCount(full.length);
            const toolsSnapshot = [...activeToolsRef.current];
            setAllMessages(prev =>
              prev.map(m =>
                m.id === msgId
                  ? {
                      ...m,
                      content: full,
                      status: 'error',
                      errorDetail: errText,
                      isTyping: false,
                    }
                  : m
              )
            );
            persistAssistantMessage(
              charId,
              boundSessionId,
              msgId,
              full,
              'error',
              toolsSnapshot,
              errText
            );
            activeAssistantMsgIdRef.current = null;
          }
          break;
        }
      }
    });

    return () => unsubscribe();
  }, [isVisible, character, activeSessionId, typingSpeedMs, persistAssistantMessage]);

  const handleRevealAll = () => {
    const len = targetTextRef.current.length;
    displayedCountRef.current = len;
    setRevealedCount(len);
  };

  const handleSpeedChange = async (speedMs: number) => {
    setTypingSpeedMs(speedMs);
    if (!character) return;
    await updateCharacter(character.id, {
      visualPreferences: {
        ...character.visualPreferences,
        typingSpeedMs: speedMs,
      },
    });
  };

  const handleAddAttachmentPath = () => {
    const trimmed = attachmentPathInput.trim();
    if (!trimmed) return;
    const name = trimmed.split(/[/\\]/).pop() ?? trimmed;
    const ref: ConversationAttachmentRef = {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      path: trimmed,
      status: 'received',
    };
    setPendingAttachments(prev => [...prev, ref]);
    setAttachmentPathInput('');
    setShowAttachInput(false);
  };

  const handleInspectAttachment = async (att: ConversationAttachmentRef) => {
    const targetPath = att.path ?? att.name;
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      const res = (await window.aiMansion.vn.readAttachmentPreview({
        path: targetPath,
        expectedStatus: att.status,
      })) as VNAttachmentPreview;
      setPreviewData(res);
    } catch (err) {
      setPreviewData({
        safe: false,
        status: 'unavailable',
        path: targetPath,
        name: att.name,
        mimeType: 'application/octet-stream',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleToggleStar = async (msg: UIMessage) => {
    if (!character) return;
    const nextStar = !msg.starred;
    setAllMessages(prev => prev.map(m => (m.id === msg.id ? { ...m, starred: nextStar } : m)));
    await window.aiMansion.conversations.update(character.id, msg.id, { starred: nextStar });
  };

  const handleCopyMessage = async (msg: UIMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId(prev => (prev === msg.id ? null : prev)), 1500);
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  };

  const sendPayloadMessage = async (
    textToSend: string,
    attachmentsToSend: ConversationAttachmentRef[]
  ) => {
    if (!character || !activeSessionId || isSending) return;
    const charId = character.id;
    const boundSessionId = activeSessionId;
    const trimmed = textToSend.trim();
    if (!trimmed && attachmentsToSend.length === 0) return;

    const msgContent = trimmed || `[Anexo(s): ${attachmentsToSend.map(a => a.name).join(', ')}]`;
    const userMsgId = `msg-u-${Date.now()}`;
    const userMsg: UIMessage = {
      id: userMsgId,
      timestamp: Date.now(),
      role: 'user',
      content: msgContent,
      sessionId: boundSessionId,
      status: 'completed',
      attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
    };

    const assistantMsgId = `msg-a-${Date.now()}`;
    const assistantPlaceholder: UIMessage = {
      id: assistantMsgId,
      timestamp: Date.now() + 1,
      role: 'assistant',
      content: '',
      sessionId: boundSessionId,
      status: 'streaming',
      isTyping: true,
    };

    targetTextRef.current = '';
    displayedCountRef.current = 0;
    setRevealedCount(0);
    activeAssistantMsgIdRef.current = assistantMsgId;
    activeRunIdRef.current = null;
    lastSeqRef.current = 0;
    activeToolsRef.current = [];

    setAllMessages(prev => [...prev, userMsg, assistantPlaceholder]);
    setIsSending(true);
    setCancelBanner(null);
    setExpression('thinking');
    setPose('thinking');

    const nonStream = agentInfo ? !agentInfo.capabilities.streaming : false;
    setIsNonStreamingRun(nonStream);
    setStreamingStatusNotice(
      nonStream ? 'Adaptador em modo resposta completa (sem streaming em tempo real).' : null
    );

    void window.aiMansion.conversations.append({
      ...userMsg,
      characterId: charId,
      sessionId: boundSessionId,
    });

    const wireText =
      attachmentsToSend.length > 0
        ? `${msgContent}\n\n[Anexos referenciados]\n${attachmentsToSend.map(a => `- ${a.path ?? a.name}`).join('\n')}`
        : msgContent;

    try {
      const response = await window.aiMansion.agents.sendMessage(
        boundSessionId,
        wireText,
        character.modelId ? { model: character.modelId } : undefined,
        character.agentId
      );

      if (response.streamingSupported === false) {
        setIsNonStreamingRun(true);
        setStreamingStatusNotice(
          'Adaptador em modo resposta completa (sem streaming em tempo real).'
        );
      }

      if (
        !response.success &&
        response.error &&
        activeAssistantMsgIdRef.current === assistantMsgId
      ) {
        const errMsg = `[Erro]: ${response.error}`;
        targetTextRef.current = errMsg;
        displayedCountRef.current = errMsg.length;
        setRevealedCount(errMsg.length);
        setIsSending(false);
        setExpression('irritation');
        setAllMessages(prev =>
          prev.map(m =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: errMsg,
                  status: 'error',
                  errorDetail: response.error,
                  isTyping: false,
                }
              : m
          )
        );
        persistAssistantMessage(
          charId,
          boundSessionId,
          assistantMsgId,
          errMsg,
          'error',
          [],
          response.error
        );
        activeAssistantMsgIdRef.current = null;
      } else if (activeAssistantMsgIdRef.current === assistantMsgId) {
        // Allow queued turn_complete IPC event a brief tick to finalize cleanly;
        // fallback only if the adapter returned without emitting turn_complete.
        window.setTimeout(() => {
          if (activeAssistantMsgIdRef.current === assistantMsgId) {
            const finalText = targetTextRef.current;
            displayedCountRef.current = finalText.length;
            setRevealedCount(finalText.length);
            setIsSending(false);
            setAllMessages(prev =>
              prev.map(m =>
                m.id === assistantMsgId
                  ? { ...m, content: finalText, status: 'completed', isTyping: false }
                  : m
              )
            );
            persistAssistantMessage(
              charId,
              boundSessionId,
              assistantMsgId,
              finalText,
              'completed',
              [...activeToolsRef.current]
            );
            activeAssistantMsgIdRef.current = null;
          }
        }, 250);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (activeAssistantMsgIdRef.current === assistantMsgId) {
        const errText = `[Erro]: ${msg}`;
        targetTextRef.current = errText;
        displayedCountRef.current = errText.length;
        setRevealedCount(errText.length);
        setIsSending(false);
        setExpression('irritation');
        setAllMessages(prev =>
          prev.map(m =>
            m.id === assistantMsgId
              ? { ...m, content: errText, status: 'error', errorDetail: msg, isTyping: false }
              : m
          )
        );
        persistAssistantMessage(charId, boundSessionId, assistantMsgId, errText, 'error', [], msg);
        activeAssistantMsgIdRef.current = null;
      }
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText;
    const atts = [...pendingAttachments];
    if (!text.trim() && atts.length === 0) return;
    setInputText('');
    setPendingAttachments([]);
    await sendPayloadMessage(text, atts);
  };

  const handleCancel = async () => {
    if (!activeSessionId || !character) return;
    const charId = character.id;
    const boundSessionId = activeSessionId;
    setCancelBanner({ kind: 'info', text: 'Cancelamento solicitado ao adaptador...' });

    try {
      const res: VNCancelResult = await window.aiMansion.agents.cancelTurn(boundSessionId);
      if (res.status === 'cancelled') {
        setCancelBanner({ kind: 'success', text: res.message });
        const msgId = activeAssistantMsgIdRef.current;
        if (msgId) {
          const partial = targetTextRef.current || '[Resposta interrompida pelo usuário]';
          targetTextRef.current = partial;
          displayedCountRef.current = partial.length;
          setRevealedCount(partial.length);
          setIsSending(false);
          setActiveTool(null);
          setExpression('concern');
          setAllMessages(prev =>
            prev.map(m =>
              m.id === msgId
                ? { ...m, content: partial, status: 'interrupted', isTyping: false }
                : m
            )
          );
          persistAssistantMessage(charId, boundSessionId, msgId, partial, 'interrupted', [
            ...activeToolsRef.current,
          ]);
          activeAssistantMsgIdRef.current = null;
        }
      } else if (res.status === 'unsupported') {
        setCancelBanner({ kind: 'warning', text: res.message });
      } else if (res.status === 'already_completed') {
        setCancelBanner({ kind: 'info', text: res.message });
      } else {
        setCancelBanner({
          kind: 'error',
          text: res.message ? res.message : (res.error ?? 'Falha ao cancelar.'),
        });
      }
    } catch (err) {
      setCancelBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleReconnect = async () => {
    if (!character) return;
    setReconnecting(true);
    try {
      const result = await window.aiMansion.agents.reconnect(character.agentId);
      await refreshAgents();
      setCancelBanner(
        result.success
          ? {
              kind: 'success',
              text: result.healthy
                ? `Adaptador ${character.agentId} reconectado e saudável.`
                : 'Reconexão concluída, porém saúde reportada como indisponível.',
            }
          : {
              kind: 'error',
              text: result.error ?? `Falha ao reconectar ${character.agentId}.`,
            }
      );
    } finally {
      setReconnecting(false);
    }
  };

  const handleSaveQuickConfig = async () => {
    if (!character) return;
    setSavingConfig(true);
    try {
      await updateCharacter(character.id, {
        personality: draftPersonality.trim() || character.personality,
        modelId: draftModel.trim() || undefined,
      });
      setCancelBanner({
        kind: 'success',
        text: 'Personalidade e modelo preferencial atualizados.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const characterTasks = useMemo(() => {
    if (!character) return [];
    return tasks
      .filter(t => t.assignee === character.agentId || t.assignee === character.id)
      .slice(0, 8);
  }, [tasks, character]);

  if (!isVisible || !character || !identity) return null;

  const isOnline =
    agentInfo &&
    agentInfo.status !== 'offline' &&
    agentInfo.status !== 'error' &&
    agentInfo.status !== 'disconnected';

  const activeTypingIncomplete =
    Boolean(activeAssistantMsgIdRef.current) && revealedCount < targetTextRef.current.length;

  return (
    <div
      className={embedded ? 'vn-overlay vn-overlay--embedded' : 'vn-overlay'}
      style={
        embedded
          ? {
              width: '100%',
              height: '100%',
              minHeight: 460,
              display: 'flex',
              flexDirection: 'column',
              fontFamily: "'Inter', sans-serif",
              ...style,
            }
          : {
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(10, 10, 22, 0.78)',

              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
              padding: 20,
              fontFamily: "'Inter', sans-serif",
              ...style,
            }
      }
      onClick={e => {
        if (!embedded && e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className="vn-modal"
        style={{
          width: '100%',
          maxWidth: embedded ? 'none' : showInspectorSidebar ? 1120 : 940,
          height: embedded ? '100%' : '86vh',
          backgroundColor: 'var(--color-surface-secondary)',
          borderRadius: embedded ? 12 : 18,
          border: `1px solid ${identity.palette.primary}44`,
          boxShadow: embedded ? 'none' : '0 24px 70px rgba(0,0,0,0.6)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: 'var(--color-text-primary)',
        }}
      >
        {/* Top Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 16px',
            borderBottom: '1px solid rgba(255,255,255,0.1)',
            background: `linear-gradient(90deg, ${identity.palette.primary}22 0%, rgba(255,255,255,0.02) 100%)`,
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 10,
                height: 10,
                borderRadius: '50%',
                backgroundColor: isOnline
                  ? 'var(--color-status-success)'
                  : 'var(--color-status-error)',
                boxShadow: `0 0 8px ${isOnline ? 'var(--color-status-success)' : 'var(--color-status-error)'}`,
              }}
            />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>{speakerName}</span>
                <span
                  style={{
                    fontSize: 11,
                    padding: '2px 7px',
                    borderRadius: 99,
                    background: `${identity.palette.primary}28`,
                    color: identity.palette.primary,
                    fontWeight: 600,
                  }}
                >
                  {character.agentId}
                  {character.modelId ? ` • ${character.modelId}` : ''}
                </span>
                <span style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>
                  ({agentInfo?.status ? agentStatusLabel(agentInfo.status) : 'desconhecido'})
                </span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                {character.function} • Sessão: {activeSessionId?.slice(0, 12) ?? '—'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <select
              aria-label="Velocidade da animação de digitação"
              value={typingSpeedMs}
              onChange={e => void handleSpeedChange(Number(e.target.value))}
              style={{
                background: 'rgba(255,255,255,0.06)',
                color: 'var(--color-text-primary)',
                border: '1px solid rgba(255,255,255,0.12)',
                borderRadius: 7,
                padding: '4px 8px',
                fontSize: 11.5,
              }}
            >
              {TYPING_SPEED_OPTIONS.map(opt => (
                <option
                  key={opt.ms}
                  value={opt.ms}
                  style={{ background: 'var(--color-surface-secondary)' }}
                >
                  Digitação: {opt.label}
                </option>
              ))}
            </select>

            <button
              onClick={() =>
                void (onNewSession ? onNewSession() : openVN(character.id, undefined, true))
              }
              style={{
                padding: '5px 9px',
                borderRadius: 7,
                border: '1px solid rgba(255,255,255,0.14)',
                background: 'rgba(255,255,255,0.06)',
                color: 'var(--color-text-primary)',
                fontSize: 11.5,
                cursor: 'pointer',
              }}
            >
              + Nova Sessão
            </button>

            <button
              onClick={() => void handleReconnect()}
              disabled={reconnecting}
              style={{
                padding: '5px 9px',
                borderRadius: 7,
                border: '1px solid rgba(96, 165, 250, 0.35)',
                background: 'rgba(96, 165, 250, 0.14)',
                color: 'var(--color-accent-hover)',
                fontSize: 11.5,
                cursor: reconnecting ? 'wait' : 'pointer',
              }}
            >
              {reconnecting ? 'Reconectando...' : 'Reconectar'}
            </button>

            <button
              onClick={() => setShowInspectorSidebar(v => !v)}
              style={{
                padding: '5px 9px',
                borderRadius: 7,
                border: '1px solid rgba(255,255,255,0.14)',
                background: showInspectorSidebar
                  ? `${identity.palette.primary}33`
                  : 'rgba(255,255,255,0.06)',
                color: 'var(--color-text-primary)',
                fontSize: 11.5,
                cursor: 'pointer',
              }}
            >
              {showInspectorSidebar ? 'Ocultar Fatos' : 'Perfil & Fatos'}
            </button>

            {!embedded && (
              <button
                onClick={handleClose}
                aria-label="Fechar conversa"
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  border: 'none',
                  borderRadius: 8,
                  color: 'var(--color-text-primary)',
                  padding: '5px 10px',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Main Body */}
        <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
          {/* Left Portrait Stage (Camada B — 6.5 Heads) */}
          {!hidePortrait && (
            <div
              style={{
                width: 245,
                flexShrink: 0,
                borderRight: '1px solid rgba(255,255,255,0.08)',
                background: `radial-gradient(circle at 50% 35%, ${identity.palette.primary}22 0%, #101020 80%)`,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: 12,
              }}
            >
              <div
                className="vn-portrait-stage"
                style={{ display: 'flex', justifyContent: 'center' }}
              >
                <CharacterPortrait
                  character={character}
                  expression={expression}
                  pose={pose}
                  size={218}
                />
              </div>

              <div style={{ width: '100%', display: 'grid', gap: 6 }}>
                <div
                  style={{
                    fontSize: 10.5,
                    color: 'var(--color-text-secondary)',
                    textAlign: 'center',
                    background: 'rgba(255,255,255,0.04)',
                    borderRadius: 6,
                    padding: '4px 6px',
                  }}
                >
                  {activeTool
                    ? `Executando ferramenta: ${activeTool}`
                    : isWaitingApproval
                      ? 'Aguardando aprovação do usuário'
                      : isSending
                        ? 'Processando resposta real do agente'
                        : `Estado: ${agentStatusLabel(agentInfo?.status ?? 'offline')}`}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                  <select
                    aria-label="Expressão visual"
                    value={expression}
                    onChange={e => setExpression(e.target.value as VNExpression)}
                    style={{
                      background: 'rgba(0,0,0,0.35)',
                      color: 'var(--color-text-primary)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      borderRadius: 6,
                      padding: '4px 5px',
                      fontSize: 10.5,
                    }}
                  >
                    {VN_EXPRESSION_OPTIONS.map(opt => (
                      <option
                        key={opt.id}
                        value={opt.id}
                        style={{ background: 'var(--color-surface-secondary)' }}
                      >
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Pose do retrato"
                    value={pose}
                    onChange={e => setPose(e.target.value as VNPose)}
                    style={{
                      background: 'rgba(0,0,0,0.35)',
                      color: 'var(--color-text-primary)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      borderRadius: 6,
                      padding: '4px 5px',
                      fontSize: 10.5,
                    }}
                  >
                    {VN_POSE_OPTIONS.map(opt => (
                      <option
                        key={opt.id}
                        value={opt.id}
                        style={{ background: 'var(--color-surface-secondary)' }}
                      >
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div
                  style={{ fontSize: 9.5, color: 'var(--color-text-muted)', textAlign: 'center' }}
                >
                  Expressões refletem estado operacional (sem simular emoções).
                </div>
              </div>
            </div>
          )}

          {/* Center Chat & Search/Session Controls */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            {/* Search & Session Filter Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 14px',
                borderBottom: '1px solid rgba(255,255,255,0.06)',
                background: 'rgba(255,255,255,0.015)',
                flexWrap: 'wrap',
              }}
            >
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar no histórico ou anexos..."
                style={{
                  flex: 1,
                  minWidth: 150,
                  padding: '5px 10px',
                  borderRadius: 7,
                  border: '1px solid rgba(255,255,255,0.1)',
                  background: 'rgba(0,0,0,0.28)',
                  color: 'var(--color-text-primary)',
                  fontSize: 12,
                  outline: 'none',
                }}
              />
              <select
                aria-label="Filtrar sessão"
                value={selectedSessionFilter}
                onChange={e => setSelectedSessionFilter(e.target.value)}
                style={{
                  padding: '5px 8px',
                  borderRadius: 7,
                  border: '1px solid rgba(255,255,255,0.1)',
                  background: 'rgba(0,0,0,0.28)',
                  color: 'var(--color-text-primary)',
                  fontSize: 11.5,
                }}
              >
                <option value="all" style={{ background: 'var(--color-surface-secondary)' }}>
                  Todas as sessões ({allMessages.length})
                </option>
                {sessionOptions.map(sid => (
                  <option
                    key={sid}
                    value={sid}
                    style={{ background: 'var(--color-surface-secondary)' }}
                  >
                    {sid === activeSessionId
                      ? `Sessão atual (${sid.slice(0, 10)})`
                      : `Sessão ${sid.slice(0, 10)}`}
                  </option>
                ))}
              </select>
              <button
                onClick={() => setOnlyStarred(v => !v)}
                style={{
                  padding: '5px 9px',
                  borderRadius: 7,
                  border: `1px solid ${onlyStarred ? 'var(--color-status-warning)' : 'rgba(255,255,255,0.1)'}`,
                  background: onlyStarred ? 'rgba(251, 191, 36, 0.16)' : 'transparent',
                  color: onlyStarred ? '#FDE68A' : 'var(--color-text-secondary)',
                  fontSize: 11.5,
                  cursor: 'pointer',
                }}
              >
                ★ Favoritas
              </button>
              <button
                onClick={() => {
                  void window.aiMansion.conversations
                    .clear(character.id)
                    .then(() => setAllMessages([]));
                }}
                style={{
                  padding: '5px 8px',
                  borderRadius: 7,
                  border: '1px solid rgba(255,255,255,0.08)',
                  background: 'transparent',
                  color: 'var(--color-text-muted)',
                  fontSize: 11.5,
                  cursor: 'pointer',
                }}
              >
                Limpar
              </button>
            </div>

            {/* Notices */}
            {(streamingStatusNotice !== null || cancelBanner !== null) && (
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 14px 0' }}
              >
                {streamingStatusNotice && isNonStreamingRun && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--color-accent-hover)',
                      background: 'rgba(124, 92, 255, 0.14)',
                      border: '1px solid rgba(124, 92, 255, 0.3)',
                      borderRadius: 7,
                      padding: '5px 10px',
                    }}
                  >
                    {streamingStatusNotice}
                  </div>
                )}
                {cancelBanner && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color:
                        cancelBanner.kind === 'error'
                          ? 'var(--color-status-error)'
                          : cancelBanner.kind === 'warning'
                            ? '#FDE68A'
                            : cancelBanner.kind === 'success'
                              ? 'var(--color-status-success)'
                              : 'var(--color-accent-hover)',
                      background: 'rgba(255,255,255,0.05)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: 7,
                      padding: '5px 10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span>{cancelBanner.text}</span>
                    <button
                      onClick={() => setCancelBanner(null)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'inherit',
                        cursor: 'pointer',
                        fontSize: 11,
                      }}
                    >
                      ✕
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Message Feed */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              {visibleMessages.length === 0 ? (
                <div
                  style={{
                    textAlign: 'center',
                    color: 'var(--color-text-muted)',
                    marginTop: 44,
                    fontSize: 13,
                  }}
                >
                  {allMessages.length === 0
                    ? `Inicie uma conversa com ${speakerName}. As mensagens usam a sessão ${activeSessionId?.slice(0, 12) ?? ''}.`
                    : 'Nenhuma mensagem encontrada para este filtro.'}
                </div>
              ) : (
                visibleMessages.map(msg => {
                  const isActiveTarget = msg.id === activeAssistantMsgIdRef.current;
                  const displayedContent = isActiveTarget
                    ? msg.content.slice(0, revealedCount)
                    : msg.content;
                  const badge = getStatusBadgeInfo(msg.status);

                  return (
                    <div
                      key={msg.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start',
                        gap: 4,
                      }}
                    >
                      <div
                        style={{
                          maxWidth: '84%',
                          padding: '10px 14px',
                          borderRadius:
                            msg.role === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                          backgroundColor:
                            msg.role === 'user'
                              ? identity.palette.primary
                              : 'rgba(255,255,255,0.065)',
                          border:
                            msg.role === 'assistant'
                              ? `1px solid ${msg.status === 'error' ? 'rgba(248,113,113,0.4)' : 'rgba(255,255,255,0.09)'}`
                              : 'none',
                          color:
                            msg.role === 'user'
                              ? 'var(--color-surface-primary)'
                              : 'var(--color-text-primary)',
                          fontSize: 13.5,
                          lineHeight: 1.5,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            marginBottom: 4,
                            fontSize: 10.5,
                            opacity: 0.85,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ fontWeight: 700 }}>
                            {msg.role === 'user' ? 'Você' : speakerName}
                          </span>
                          <span>{new Date(msg.timestamp).toLocaleTimeString()}</span>
                          {badge && (
                            <span
                              style={{
                                color: badge.color,
                                background: badge.bg,
                                padding: '1px 6px',
                                borderRadius: 4,
                                fontWeight: 600,
                              }}
                            >
                              {badge.label}
                            </span>
                          )}
                        </div>

                        {displayedContent ? (
                          <div>
                            {displayedContent}
                            {isActiveTarget && activeTypingIncomplete && (
                              <span className="vn-typing-cursor" />
                            )}
                          </div>
                        ) : isActiveTarget ? (
                          <div
                            style={{ color: 'var(--color-text-secondary)', fontStyle: 'italic' }}
                          >
                            Aguardando resposta...
                          </div>
                        ) : null}

                        {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                            {msg.toolsUsed.map(tool => (
                              <span
                                key={tool}
                                style={{
                                  fontSize: 10,
                                  padding: '2px 6px',
                                  borderRadius: 4,
                                  background: 'rgba(78, 205, 196, 0.16)',
                                  color: 'var(--color-accent-primary)',
                                }}
                              >
                                tool: {tool}
                              </span>
                            ))}
                          </div>
                        )}

                        {msg.attachments && msg.attachments.length > 0 && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                            {msg.attachments.map(att => {
                              const stMeta = ATTACHMENT_STATUS_META[att.status];
                              return (
                                <button
                                  key={att.id}
                                  type="button"
                                  onClick={() => void handleInspectAttachment(att)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    padding: '4px 8px',
                                    borderRadius: 6,
                                    border: '1px solid rgba(255,255,255,0.18)',
                                    background: 'rgba(0,0,0,0.28)',
                                    color: '#F1F5F9',
                                    fontSize: 11,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <span>📎 {att.name}</span>
                                  <span style={{ color: stMeta.color, fontSize: 10 }}>
                                    {stMeta.label}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Message Action Bar */}
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 4px' }}
                      >
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color:
                              copiedId === msg.id
                                ? 'var(--color-status-success)'
                                : 'var(--color-text-muted)',
                            fontSize: 11,
                            cursor: 'pointer',
                          }}
                        >
                          {copiedId === msg.id ? '✓ Copiado' : 'Copiar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStar(msg)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: msg.starred
                              ? 'var(--color-status-warning)'
                              : 'var(--color-text-muted)',
                            fontSize: 11,
                            cursor: 'pointer',
                          }}
                        >
                          {msg.starred ? '★ Favorita' : '☆ Favoritar'}
                        </button>
                        {(msg.status === 'error' || msg.status === 'interrupted') &&
                          msg.role === 'assistant' &&
                          !isSending && (
                            <button
                              type="button"
                              onClick={() => {
                                const lastUser = [...allMessages]
                                  .reverse()
                                  .find(m => m.role === 'user' && m.timestamp < msg.timestamp);
                                if (lastUser) {
                                  void sendPayloadMessage(
                                    lastUser.content,
                                    lastUser.attachments ?? []
                                  );
                                }
                              }}
                              style={{
                                background: 'none',
                                border: 'none',
                                color: 'var(--color-accent-hover)',
                                fontSize: 11,
                                cursor: 'pointer',
                              }}
                            >
                              ↻ Reenviar último prompt
                            </button>
                          )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer & Attachment Area */}
            <form
              onSubmit={e => void handleSend(e)}
              style={{
                padding: '10px 14px',
                borderTop: '1px solid rgba(255,255,255,0.08)',
                background: 'rgba(255,255,255,0.02)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              {(pendingAttachments.length > 0 || showAttachInput) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {pendingAttachments.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {pendingAttachments.map(att => (
                        <span
                          key={att.id}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 11,
                            padding: '3px 8px',
                            borderRadius: 6,
                            background: 'rgba(96, 165, 250, 0.16)',
                            color: 'var(--color-accent-hover)',
                          }}
                        >
                          📎 {att.name}
                          <button
                            type="button"
                            onClick={() =>
                              setPendingAttachments(prev => prev.filter(p => p.id !== att.id))
                            }
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--color-status-error)',
                              cursor: 'pointer',
                              fontSize: 11,
                            }}
                          >
                            ✕
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {showAttachInput && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="text"
                        value={attachmentPathInput}
                        onChange={e => setAttachmentPathInput(e.target.value)}
                        placeholder="Caminho no workspace (ex: docs/Progress/progresso.md)"
                        style={{
                          flex: 1,
                          padding: '6px 10px',
                          borderRadius: 7,
                          border: '1px solid rgba(255,255,255,0.14)',
                          background: 'rgba(0,0,0,0.3)',
                          color: 'var(--color-text-primary)',
                          fontSize: 12,
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleAddAttachmentPath}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 7,
                          border: 'none',
                          background: 'var(--color-accent-primary)',
                          color: 'var(--color-surface-primary)',
                          fontWeight: 600,
                          fontSize: 12,
                          cursor: 'pointer',
                        }}
                      >
                        Anexar
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  type="button"
                  title="Anexar arquivo do workspace"
                  onClick={() => setShowAttachInput(v => !v)}
                  style={{
                    padding: '9px 11px',
                    borderRadius: 9,
                    border: '1px solid rgba(255,255,255,0.12)',
                    background: 'rgba(255,255,255,0.06)',
                    color: 'var(--color-text-primary)',
                    cursor: 'pointer',
                    fontSize: 13,
                  }}
                >
                  📎
                </button>

                <input
                  ref={inputRef}
                  type="text"
                  value={inputText}
                  onChange={e => setInputText(e.target.value)}
                  placeholder={`Conversar com ${speakerName}...`}
                  disabled={isSending}
                  style={{
                    flex: 1,
                    padding: '10px 14px',
                    backgroundColor: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: 10,
                    color: 'var(--color-text-primary)',
                    fontSize: 13.5,
                    outline: 'none',
                  }}
                />

                {activeTypingIncomplete && (
                  <button
                    type="button"
                    onClick={handleRevealAll}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: '1px solid rgba(255,255,255,0.16)',
                      background: 'rgba(255,255,255,0.08)',
                      color: 'var(--color-text-primary)',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Pular
                  </button>
                )}

                {isSending ? (
                  <button
                    type="button"
                    onClick={() => void handleCancel()}
                    style={{
                      padding: '10px 16px',
                      backgroundColor: '#EF4444',
                      border: 'none',
                      borderRadius: 10,
                      color: 'var(--color-text-primary)',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Cancelar
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!inputText.trim() && pendingAttachments.length === 0}
                    style={{
                      padding: '10px 18px',
                      backgroundColor:
                        inputText.trim() || pendingAttachments.length > 0
                          ? identity.palette.primary
                          : 'rgba(255,255,255,0.08)',
                      border: 'none',
                      borderRadius: 10,
                      color:
                        inputText.trim() || pendingAttachments.length > 0
                          ? 'var(--color-surface-primary)'
                          : 'var(--color-text-muted)',
                      fontSize: 13,
                      fontWeight: 700,
                      cursor:
                        inputText.trim() || pendingAttachments.length > 0
                          ? 'pointer'
                          : 'not-allowed',
                    }}
                  >
                    Enviar
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Right Quick Config, Facts & Tasks Inspector */}
          {showInspectorSidebar && (
            <div
              style={{
                width: 280,
                flexShrink: 0,
                borderLeft: '1px solid rgba(255,255,255,0.08)',
                background: 'rgba(0,0,0,0.2)',
                padding: 12,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--color-text-primary)',
                    marginBottom: 6,
                  }}
                >
                  Configuração Rápida
                </div>
                <label
                  style={{
                    fontSize: 11,
                    color: 'var(--color-text-secondary)',
                    display: 'block',
                    marginBottom: 3,
                  }}
                >
                  Modelo preferencial
                </label>
                <input
                  type="text"
                  value={draftModel}
                  onChange={e => setDraftModel(e.target.value)}
                  placeholder={character.modelId ?? 'padrão do adaptador'}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: '1px solid rgba(255,255,255,0.12)',
                    background: 'rgba(255,255,255,0.05)',
                    color: 'var(--color-text-primary)',
                    fontSize: 11.5,
                    marginBottom: 8,
                  }}
                />
                <label
                  style={{
                    fontSize: 11,
                    color: 'var(--color-text-secondary)',
                    display: 'block',
                    marginBottom: 3,
                  }}
                >
                  Personalidade / Diretriz
                </label>
                <textarea
                  rows={3}
                  value={draftPersonality}
                  onChange={e => setDraftPersonality(e.target.value)}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: '1px solid rgba(255,255,255,0.12)',
                    background: 'rgba(255,255,255,0.05)',
                    color: 'var(--color-text-primary)',
                    fontSize: 11.5,
                    resize: 'vertical',
                    marginBottom: 6,
                  }}
                />
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void handleSaveQuickConfig()}
                  style={{
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: 6,
                    border: 'none',
                    background: identity.palette.primary,
                    color: 'var(--color-surface-primary)',
                    fontWeight: 700,
                    fontSize: 11.5,
                    cursor: savingConfig ? 'wait' : 'pointer',
                  }}
                >
                  {savingConfig ? 'Salvando...' : 'Aplicar Ajustes'}
                </button>
              </div>

              <CharacterMemoryPanel
                characterId={character.id}
                legacyFacts={character.memory.facts}
              />

              <div>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--color-text-primary)',
                    marginBottom: 6,
                  }}
                >
                  Tarefas & Entregáveis ({characterTasks.length})
                </div>
                {characterTasks.length === 0 ? (
                  <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                    Sem tarefas atribuídas a {character.name} / {character.agentId}.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {characterTasks.map(task => {
                      const expected = Array.isArray(task.metadata.expectedDeliverables)
                        ? (task.metadata.expectedDeliverables as unknown[])
                        : [];
                      return (
                        <div
                          key={task.id}
                          style={{
                            padding: 7,
                            borderRadius: 7,
                            background: 'rgba(255,255,255,0.04)',
                            border: '1px solid rgba(255,255,255,0.08)',
                            fontSize: 11,
                          }}
                        >
                          <div style={{ fontWeight: 600, color: '#F1F5F9' }}>{task.title}</div>
                          <div style={{ color: 'var(--color-text-secondary)', fontSize: 10 }}>
                            Status: {task.status}
                          </div>
                          {expected.map((item, i) => {
                            const p =
                              typeof item === 'string'
                                ? item
                                : item && typeof item === 'object' && 'path' in item
                                  ? String((item as { path: unknown }).path)
                                  : null;
                            if (!p) return null;
                            const att: ConversationAttachmentRef = {
                              id: `task-${task.id}-${i}`,
                              name: p.split(/[/\\]/).pop() ?? p,
                              path: p,
                              status: task.status === 'completed' ? 'verified' : 'produced',
                            };
                            return (
                              <button
                                key={att.id}
                                type="button"
                                onClick={() => void handleInspectAttachment(att)}
                                style={{
                                  marginTop: 4,
                                  display: 'block',
                                  width: '100%',
                                  textAlign: 'left',
                                  padding: '3px 6px',
                                  borderRadius: 5,
                                  border: '1px solid rgba(74, 222, 128, 0.25)',
                                  background: 'rgba(74, 222, 128, 0.08)',
                                  color: 'var(--color-status-success)',
                                  fontSize: 10.5,
                                  cursor: 'pointer',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                📄 {att.name}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <VNInspectorModal
        preview={previewData}
        loading={previewLoading}
        onClose={() => {
          setPreviewData(null);
          setPreviewLoading(false);
        }}
      />
    </div>
  );
};
