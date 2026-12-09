/**
 * Semi-Realistic Anime Character Portrait — AI MANSION (Camada B: Visual Novel / ADR-004)
 * Uses 6.5-head proportions, 12 expressions, 6 poses, outfit & accessories shared directly
 * with Camada A (MansionScene) via ResolvedCharacterIdentity, plus optional PNG asset override.
 */

import React, { useState, useEffect } from 'react';
import type { Character, VNExpression } from '@shared/types';
import { resolveCharacterIdentity } from '../visual/character-visuals';

interface CharacterPortraitProps {
  character: Pick<Character, 'id' | 'name'> &
    Partial<Pick<Character, 'agentId' | 'appearance' | 'animationConfig'>>;
  expression?: string;
  pose?: string;
  size?: number;
}

export const CharacterPortrait: React.FC<CharacterPortraitProps> = ({
  character,
  expression = 'idle',
  pose = 'neutral',
  size = 240,
}) => {
  const [customAssetFailed, setCustomAssetFailed] = useState(false);
  const identity = resolveCharacterIdentity(character);
  const { palette, outfit, accessories } = identity;

  const normalizedExpr = (
    expression === 'happy'
      ? 'happiness'
      : expression === 'worried'
        ? 'concern'
        : expression === 'concentrating'
          ? 'concentration'
          : expression
  ) as VNExpression;

  const defaultOfficialPortrait =
    character.id === 'hermes' && normalizedExpr === 'idle'
      ? './assets/characters/portraits/hermes/idle.png'
      : undefined;
  const customAssetUrl = character.appearance?.vnSprites[normalizedExpr] ?? defaultOfficialPortrait;

  useEffect(() => {
    setCustomAssetFailed(false);
  }, [character.id, normalizedExpr, customAssetUrl]);

  const poseTransform =
    pose === 'thinking'
      ? 'translate(-4px, 2px) rotate(-1.5deg)'
      : pose === 'working'
        ? 'translate(0px, 6px) scale(0.98)'
        : pose === 'celebrating'
          ? 'translate(0px, -6px) scale(1.03)'
          : pose === 'greeting'
            ? 'translate(4px, 0px) rotate(1.5deg)'
            : pose === 'resting'
              ? 'translate(0px, 8px)'
              : 'translate(0px, 0px)';

  const renderEyes = () => {
    if (normalizedExpr === 'sleep') {
      return (
        <g stroke="#2A223A" strokeWidth="2.8" fill="none" strokeLinecap="round">
          <path d="M 78 96 Q 88 103 98 96" />
          <path d="M 122 96 Q 132 103 142 96" />
        </g>
      );
    }

    if (normalizedExpr === 'happiness' || normalizedExpr === 'celebration') {
      return (
        <g stroke="#2A223A" strokeWidth="3" fill="none" strokeLinecap="round">
          <path d="M 76 96 Q 88 84 100 96" />
          <path d="M 120 96 Q 132 84 144 96" />
        </g>
      );
    }

    const pupilScale = normalizedExpr === 'surprise' ? 0.72 : 1;
    const eyeHeight = normalizedExpr === 'irritation' ? 11 : 15;
    const lookOffsetY = normalizedExpr === 'thinking' ? -2 : normalizedExpr === 'sadness' ? 2 : 0;

    return (
      <g>
        {/* Sclera */}
        <ellipse cx="88" cy="95" rx="11" ry={eyeHeight / 2 + 2} fill="#FFFFFF" />
        <ellipse cx="132" cy="95" rx="11" ry={eyeHeight / 2 + 2} fill="#FFFFFF" />
        {/* Iris */}
        <ellipse
          cx="88"
          cy={95 + lookOffsetY}
          rx={7.2 * pupilScale}
          ry={(eyeHeight / 2) * pupilScale}
          fill={palette.eyes}
        />
        <ellipse
          cx="132"
          cy={95 + lookOffsetY}
          rx={7.2 * pupilScale}
          ry={(eyeHeight / 2) * pupilScale}
          fill={palette.eyes}
        />
        {/* Pupil & anime highlight */}
        <circle cx="88" cy={96 + lookOffsetY} r={3.4 * pupilScale} fill="#121226" />
        <circle cx="132" cy={96 + lookOffsetY} r={3.4 * pupilScale} fill="#121226" />
        <circle cx="84.5" cy={91 + lookOffsetY} r="2.4" fill="#FFFFFF" />
        <circle cx="128.5" cy={91 + lookOffsetY} r="2.4" fill="#FFFFFF" />
        <circle cx="91.5" cy={99 + lookOffsetY} r="1.2" fill="#FFFFFF" opacity="0.8" />
        <circle cx="135.5" cy={99 + lookOffsetY} r="1.2" fill="#FFFFFF" opacity="0.8" />
        {/* Upper eyelashes */}
        <path
          d="M 74 91 Q 88 82 101 91"
          stroke="#1B1830"
          strokeWidth="3.2"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M 119 91 Q 132 82 146 91"
          stroke="#1B1830"
          strokeWidth="3.2"
          fill="none"
          strokeLinecap="round"
        />
      </g>
    );
  };

  const renderBrows = () => {
    switch (normalizedExpr) {
      case 'irritation':
        return (
          <g stroke="#2A223A" strokeWidth="2.4" strokeLinecap="round">
            <line x1="76" y1="77" x2="99" y2="83" />
            <line x1="144" y1="77" x2="121" y2="83" />
          </g>
        );
      case 'sadness':
      case 'concern':
      case 'embarrassment':
        return (
          <g stroke="#2A223A" strokeWidth="2.2" fill="none" strokeLinecap="round">
            <path d="M 76 82 Q 88 79 99 76" />
            <path d="M 121 76 Q 132 79 144 82" />
          </g>
        );
      case 'surprise':
        return (
          <g stroke="#2A223A" strokeWidth="2.2" fill="none" strokeLinecap="round">
            <path d="M 76 74 Q 88 68 99 74" />
            <path d="M 121 74 Q 132 68 144 74" />
          </g>
        );
      case 'confusion':
        return (
          <g stroke="#2A223A" strokeWidth="2.2" fill="none" strokeLinecap="round">
            <path d="M 76 76 Q 88 70 99 77" />
            <path d="M 121 81 Q 132 81 144 79" />
          </g>
        );
      default:
        return (
          <g stroke="#2A223A" strokeWidth="2.1" fill="none" strokeLinecap="round">
            <path d="M 77 79 Q 88 75 99 79" />
            <path d="M 121 79 Q 132 75 143 79" />
          </g>
        );
    }
  };

  const renderMouth = () => {
    switch (normalizedExpr) {
      case 'happiness':
      case 'celebration':
        return (
          <path
            d="M 101 116 Q 110 126 119 116"
            stroke="#C95972"
            strokeWidth="2.4"
            fill="#F48FB1"
            strokeLinecap="round"
          />
        );
      case 'surprise':
        return <ellipse cx="110" cy="119" rx="4.5" ry="5.5" fill="#C95972" />;
      case 'sadness':
      case 'concern':
      case 'irritation':
        return (
          <path
            d="M 102 121 Q 110 115 118 121"
            stroke="#9B4D5E"
            strokeWidth="2.2"
            fill="none"
            strokeLinecap="round"
          />
        );
      case 'thinking':
      case 'concentration':
        return (
          <line
            x1="104"
            y1="118"
            x2="115"
            y2="117"
            stroke="#9B4D5E"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        );
      case 'confusion':
        return (
          <path
            d="M 102 119 Q 106 116 110 119 Q 114 122 118 118"
            stroke="#9B4D5E"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
          />
        );
      default:
        return (
          <path
            d="M 103 117 Q 110 121 117 117"
            stroke="#B45F71"
            strokeWidth="2.1"
            fill="none"
            strokeLinecap="round"
          />
        );
    }
  };

  return (
    <div
      style={{
        width: `${size}px`,
        height: `${size}px`,
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '14px',
        background: `radial-gradient(circle at 50% 35%, ${palette.secondary}33, #0F0F23 80%)`,
        border: `1px solid ${palette.primary}55`,
        overflow: 'hidden',
      }}
    >
      {Boolean(customAssetUrl) && !customAssetFailed && (
        <img
          src={customAssetUrl}
          alt={character.name}
          onError={() => setCustomAssetFailed(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            zIndex: 2,
            transition: 'opacity 150ms ease-out, transform 300ms ease-in-out',
            transform: poseTransform,
          }}
        />
      )}

      {/* Modular SVG Semi-Realistic Anime Fallback synced directly to character palette/outfit */}
      {(!customAssetUrl || customAssetFailed) && (
        <svg
          viewBox="0 0 220 240"
          width={size}
          height={size}
          aria-label={`${character.name} (${normalizedExpr}, ${pose})`}
          style={{
            transition: 'transform 300ms ease-in-out, opacity 150ms ease-out',
            transform: poseTransform,
            filter: `drop-shadow(0 8px 22px ${palette.primary}44)`,
          }}
        >
          {/* Ambient rim aura */}
          <circle cx="110" cy="110" r="88" fill={palette.primary} opacity="0.1" />

          {/* Back hair */}
          <path
            d="M 52 98 C 48 148, 56 198, 66 226 L 154 226 C 164 198, 172 148, 168 98 C 165 44, 142 26, 110 26 C 78 26, 55 44, 52 98 Z"
            fill={palette.hair}
            stroke="#0D0D1A"
            strokeWidth="2.5"
          />

          {/* Shoulders & Outfit (6.5 head torso framing) */}
          <path
            d="M 46 238 C 48 186, 70 162, 110 162 C 150 162, 172 186, 174 238 Z"
            fill={palette.outfit}
            stroke="#0D0D1A"
            strokeWidth="2.5"
          />

          {outfit === 'maid_classic' && (
            <g>
              <path
                d="M 80 164 L 140 164 L 148 238 L 72 238 Z"
                fill="#F5F5FA"
                stroke="#2D2D5E"
                strokeWidth="1.5"
              />
              <path d="M 96 168 L 110 184 L 124 168 L 110 174 Z" fill={palette.primary} />
            </g>
          )}
          {outfit === 'tech_lab' && (
            <g>
              <path d="M 60 168 L 86 164 L 82 238 L 54 238 Z" fill="#E8EEF5" />
              <path d="M 160 168 L 134 164 L 138 238 L 166 238 Z" fill="#E8EEF5" />
              <circle cx="145" cy="195" r="5" fill={palette.accent} />
            </g>
          )}
          {outfit === 'scholar_robe' && (
            <g>
              <path
                d="M 84 164 L 110 202 L 136 164"
                fill="none"
                stroke={palette.primary}
                strokeWidth="6"
              />
              <circle cx="110" cy="200" r="5" fill={palette.accent} />
            </g>
          )}
          {outfit === 'casual_lounge' && (
            <path
              d="M 78 164 Q 110 184 142 164"
              fill="none"
              stroke={palette.primary}
              strokeWidth="7"
              strokeLinecap="round"
            />
          )}

          {/* Neck & chin shadow */}
          <rect x="98" y="138" width="24" height="28" rx="10" fill={palette.skin} />
          <path d="M 98 142 Q 110 154 122 142 Z" fill="#000000" opacity="0.12" />

          {/* Anime Face */}
          <path
            d="M 68 84 C 66 122, 82 146, 110 150 C 138 146, 154 122, 152 84 C 150 52, 134 40, 110 40 C 86 40, 70 52, 68 84 Z"
            fill={palette.skin}
            stroke="#1B1830"
            strokeWidth="2"
          />

          {/* Cheek blush on emotional expressions */}
          {(normalizedExpr === 'embarrassment' ||
            normalizedExpr === 'happiness' ||
            normalizedExpr === 'celebration') && (
            <g fill="#FF7999" opacity={normalizedExpr === 'embarrassment' ? '0.55' : '0.3'}>
              <ellipse cx="80" cy="111" rx="8" ry="4" />
              <ellipse cx="140" cy="111" rx="8" ry="4" />
            </g>
          )}

          {renderBrows()}
          {renderEyes()}
          {/* Nose highlight */}
          <path d="M 109 104 L 107 109 L 111 110" stroke="#C48F7E" strokeWidth="1.5" fill="none" />
          {renderMouth()}

          {/* Front bangs */}
          <path
            d="M 60 88 C 62 46, 86 30, 110 30 C 134 30, 158 46, 160 88 C 150 70, 140 62, 130 78 C 122 60, 112 58, 106 78 C 98 62, 84 62, 74 82 C 68 72, 64 78, 60 88 Z"
            fill={palette.hair}
            stroke="#0D0D1A"
            strokeWidth="2"
          />

          {/* Accessories */}
          {accessories.includes('headband') && (
            <g>
              <path
                d="M 64 56 Q 110 36 156 56"
                fill="none"
                stroke="#F5F5FA"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <circle cx="110" cy="44" r="5" fill={palette.primary} />
            </g>
          )}
          {accessories.includes('glasses') && (
            <g stroke="#1E293B" strokeWidth="2.2" fill="#B8E8FF" fillOpacity="0.22">
              <rect x="72" y="85" width="32" height="20" rx="5" />
              <rect x="116" y="85" width="32" height="20" rx="5" />
              <line x1="104" y1="94" x2="116" y2="94" />
            </g>
          )}
          {accessories.includes('headphones') && (
            <g>
              <path
                d="M 58 92 C 56 36, 164 36, 162 92"
                fill="none"
                stroke={palette.primary}
                strokeWidth="5"
              />
              <rect x="52" y="84" width="12" height="28" rx="6" fill={palette.secondary} />
              <rect x="156" y="84" width="12" height="28" rx="6" fill={palette.secondary} />
            </g>
          )}
          {accessories.includes('ribbon') && (
            <g transform="translate(142, 48)">
              <polygon points="0,8 14,0 14,16" fill={palette.accent} />
              <polygon points="0,8 -12,2 -12,14" fill={palette.accent} />
              <circle cx="0" cy="8" r="3" fill="#FFFFFF" />
            </g>
          )}

          {/* Expression indicators */}
          {normalizedExpr === 'thinking' && (
            <text x="166" y="54" fill={palette.accent} fontSize="22" fontWeight="bold">
              ?
            </text>
          )}
          {normalizedExpr === 'sleep' && (
            <text x="158" y="52" fill="#A78BFF" fontSize="18" fontWeight="bold">
              Zzz
            </text>
          )}
          {normalizedExpr === 'celebration' && (
            <text x="164" y="52" fill="#FFD93D" fontSize="20">
              ✦
            </text>
          )}
        </svg>
      )}
    </div>
  );
};
