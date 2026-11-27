/**
 * VN Overlay Component — AI MANSION
 * Camada B: Interface Visual Novel individual por personagem
 */

import React, { useState, useEffect, useRef } from 'react';
import '../styles/vn-overlay.css';

interface VNOverlayProps {
  characterId: string;
  sessionId: string;
  onClose: () => void;
  style?: React.CSSProperties;
}

export const VNOverlay: React.FC<VNOverlayProps> = ({ characterId, sessionId, onClose, style }) => {
  const [expression, setExpression] = useState('idle');
  const [messages, setMessages] = useState<
    Array<{ id: string; role: 'user' | 'assistant'; content: string; timestamp: number }>
  >([]);
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  // Character data (mock for Fase 1)
  const characterData: Record<string, { name: string; model: string; role: string }> = {
    hermes: { name: 'Hermes', model: 'hermes-agent', role: 'Maid-Chefe / Orquestradora' },
    codex: { name: 'Codex', model: 'GPT-6.1 Sol', role: 'Engenheira de Código' },
    ollama: { name: 'Nemotron', model: 'Nemotron 3 Ultra', role: 'Pesquisadora Local' },
  };

  const character = characterData[characterId] ?? {
    name: characterId,
    model: 'Unknown',
    role: 'Agente',
  };

  useEffect(() => {
    // Focus input on open
    const input = document.getElementById('vn-input');
    input?.focus();

    // Handle escape key
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    // Auto-scroll to bottom
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim() || isTyping) return;

    const userMessage = inputValue.trim();
    setInputValue('');
    setMessages(prev => [
      ...prev,
      { id: crypto.randomUUID(), role: 'user', content: userMessage, timestamp: Date.now() },
    ]);
    setIsTyping(true);

    try {
      // Call agent via preload API
      await window.aiMansion.agents.sendMessage(sessionId, userMessage);
      // For Fase 1, simulate response
      await new Promise(resolve => setTimeout(resolve, 1000));
      const response = `Resposta simulada de ${character.name} para: "${userMessage}"`;
      setMessages(prev => [
        ...prev,
        { id: crypto.randomUUID(), role: 'assistant', content: response, timestamp: Date.now() },
      ]);
    } catch (error) {
      setMessages(prev => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: 'Erro ao conectar com o agente.',
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleExpressionChange = (expr: string) => {
    setExpression(expr);
  };

  return (
    <div
      ref={overlayRef}
      className="vn-overlay"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 1000,
        animation: 'fadeIn 0.3s ease-out',
        ...style,
      }}
    >
      <div
        className="vn-modal"
        style={{
          width: '90%',
          maxWidth: '900px',
          height: '90%',
          maxHeight: '800px',
          backgroundColor: '#16213E',
          borderRadius: '12px',
          border: '1px solid #2D2D5E',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 20px 60px rgba(0, 0, 30, 0.5)',
          animation: 'slideUp 0.3s ease-out',
        }}
      >
        {/* Header */}
        <div
          className="vn-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '16px 24px',
            borderBottom: '1px solid #2D2D5E',
            backgroundColor: '#1A1A2E',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 600, color: '#F0F0F5' }}>
              {character.name}
            </h2>
            <div
              style={{
                display: 'flex',
                gap: '12px',
                marginTop: '4px',
                fontSize: '0.75rem',
                color: '#A0A0B8',
              }}
            >
              <span>Modelo: {character.model}</span>
              <span>•</span>
              <span>{character.role}</span>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#A0A0B8',
              fontSize: '1.5rem',
              cursor: 'pointer',
              padding: '4px 8px',
              borderRadius: '4px',
              transition: 'all 0.2s',
            }}
            onMouseOver={e => (e.currentTarget.style.color = '#F0F0F5')}
            onMouseOut={e => (e.currentTarget.style.color = '#A0A0B8')}
          >
            ✕
          </button>
        </div>

        {/* Main Content */}
        <div className="vn-body" style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          {/* Character Panel */}
          <div
            className="vn-character-panel"
            style={{
              width: '35%',
              minWidth: '280px',
              borderRight: '1px solid #2D2D5E',
              backgroundColor: '#1A1A2E',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '24px',
            }}
          >
            {/* Sprite */}
            <div
              className="vn-sprite-container"
              style={{
                width: '200px',
                height: '200px',
                marginBottom: '24px',
                position: 'relative',
              }}
            >
              <img
                src={`/assets/sprites/vn/${characterId}/${expression}.png`}
                alt={character.name}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  transition: 'opacity 0.15s ease, transform 0.2s ease',
                  filter: 'drop-shadow(0 10px 30px rgba(124, 92, 255, 0.3))',
                }}
                onError={e => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            </div>

            {/* Expression Selector */}
            <div
              className="vn-expressions"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '8px',
                justifyContent: 'center',
              }}
            >
              {[
                'idle',
                'happiness',
                'sadness',
                'surprise',
                'confusion',
                'irritation',
                'embarrassment',
                'thinking',
                'concentration',
                'celebration',
                'concern',
                'sleep',
              ].map(expr => (
                <button
                  key={expr}
                  onClick={() => handleExpressionChange(expr)}
                  style={{
                    padding: '8px 12px',
                    borderRadius: '20px',
                    border: expression === expr ? '2px solid #7C5CFF' : '1px solid #2D2D5E',
                    backgroundColor: expression === expr ? 'rgba(124, 92, 255, 0.2)' : '#1A1A2E',
                    color: expression === expr ? '#7C5CFF' : '#A0A0B8',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    textTransform: 'capitalize',
                  }}
                >
                  {expr}
                </button>
              ))}
            </div>
          </div>

          {/* Chat Panel */}
          <div
            className="vn-chat-panel"
            style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}
          >
            {/* Messages */}
            <div
              className="vn-messages"
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
              }}
            >
              {messages.map(msg => (
                <div
                  key={msg.id}
                  className={`vn-message ${msg.role}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    maxWidth: '85%',
                    alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                    gap: '4px',
                  }}
                >
                  <div
                    className="vn-message-bubble"
                    style={{
                      padding: '12px 16px',
                      borderRadius:
                        msg.role === 'user' ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                      backgroundColor: msg.role === 'user' ? '#7C5CFF' : '#1A1A2E',
                      border: msg.role === 'assistant' ? '1px solid #2D2D5E' : 'none',
                      color: msg.role === 'user' ? '#FFFFFF' : '#F0F0F5',
                      boxShadow:
                        msg.role === 'user'
                          ? '0 4px 20px rgba(124, 92, 255, 0.3)'
                          : '0 2px 10px rgba(0, 0, 0, 0.3)',
                    }}
                  >
                    <p style={{ margin: 0, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                      {msg.content}
                    </p>
                  </div>
                  <span
                    className="vn-message-time"
                    style={{
                      fontSize: '0.65rem',
                      color: '#6E6E8C',
                      marginTop: '4px',
                      alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                      padding: '0 8px',
                    }}
                  >
                    {new Date(msg.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {/* Typing Indicator */}
            {isTyping && (
              <div
                className="vn-typing-indicator"
                style={{
                  padding: '12px 24px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  color: '#A0A0B8',
                  fontSize: '0.875rem',
                }}
              >
                <span
                  className="vn-typing-dots"
                  style={{
                    display: 'inline-flex',
                    gap: '4px',
                  }}
                >
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: '#7C5CFF',
                      animation: 'bounce 1.4s infinite ease-in-out',
                    }}
                  />
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: '#7C5CFF',
                      animation: 'bounce 1.4s infinite ease-in-out 0.2s',
                    }}
                  />
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: '#7C5CFF',
                      animation: 'bounce 1.4s infinite ease-in-out 0.4s',
                    }}
                  />
                </span>
                <span>Digitando...</span>
              </div>
            )}

            {/* Input */}
            <form
              onSubmit={e => {
                void handleSendMessage(e);
              }}
              style={{
                display: 'flex',
                padding: '16px 24px',
                borderTop: '1px solid #2D2D5E',
                backgroundColor: '#1A1A2E',
                gap: '12px',
              }}
            >
              <input
                id="vn-input"
                type="text"
                value={inputValue}
                onChange={e => setInputValue(e.target.value)}
                placeholder="Digite sua mensagem..."
                disabled={isTyping}
                style={{
                  flex: 1,
                  padding: '12px 16px',
                  borderRadius: '24px',
                  border: '1px solid #2D2D5E',
                  backgroundColor: '#0F0F23',
                  color: '#F0F0F5',
                  fontSize: '1rem',
                  outline: 'none',
                  transition: 'border-color 0.2s',
                }}
                onFocus={e => (e.currentTarget.style.borderColor = '#7C5CFF')}
                onBlur={e => (e.currentTarget.style.borderColor = '#2D2D5E')}
              />
              <button
                type="submit"
                disabled={!inputValue.trim() || isTyping}
                style={{
                  padding: '12px 24px',
                  borderRadius: '24px',
                  border: 'none',
                  backgroundColor: inputValue.trim() && !isTyping ? '#7C5CFF' : '#2D2D5E',
                  color: '#FFFFFF',
                  fontSize: '1rem',
                  fontWeight: 600,
                  cursor: inputValue.trim() && !isTyping ? 'pointer' : 'not-allowed',
                  transition: 'all 0.2s',
                  opacity: inputValue.trim() && !isTyping ? 1 : 0.6,
                }}
              >
                Enviar
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
