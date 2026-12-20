/**
 * Mansion Noir — React ↔ Godot token correspondence (ADR-014 §11, GAME-EXP-NOIR).
 * The Godot client cannot read CSS, so `godot/scripts/ui/mansion_noir_theme.gd` mirrors the
 * palette. This test fails when one side changes a colour without the other.
 * Surface alphas differ on purpose: in-world Godot overlays (0.70) keep the 3D scene
 * visible; the Central window (0.78+, blurred) sits over the desktop.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mansionNoirTokens as t } from '../styles/tokens';

const GODOT_UI = path.resolve(__dirname, '../../../godot/scripts/ui');

function godotHex(file: string, name: string): string | null {
  const src = fs.readFileSync(path.join(GODOT_UI, file), 'utf8');
  const m = new RegExp(`const ${name}\\s*:?=\\s*Color\\("(#[0-9A-Fa-f]{6})"\\)`).exec(src);
  return m ? m[1]!.toUpperCase() : null;
}

describe('Mansion Noir tokens are the same in React and Godot', () => {
  const pairs: Array<[string, string]> = [
    ['COLOR_CANVAS', t.color.canvas],
    ['COLOR_SURFACE_PRIMARY', t.color.surface.primary],
    ['COLOR_SURFACE_SECONDARY', t.color.surface.secondary],
    ['COLOR_SURFACE_ELEVATED', t.color.surface.elevated],
    ['COLOR_BORDER_SUBTLE', t.color.border.subtle],
    ['COLOR_BORDER_STRONG', t.color.border.strong],
    ['COLOR_ACCENT_PRIMARY', t.color.accent.primary],
    ['COLOR_ACCENT_HOVER', t.color.accent.hover],
    ['COLOR_ACCENT_MUTED', t.color.accent.muted],
    ['COLOR_TEXT_PRIMARY', t.color.text.primary],
    ['COLOR_TEXT_SECONDARY', t.color.text.secondary],
    ['COLOR_TEXT_MUTED', t.color.text.muted],
    ['STATUS_SUCCESS', t.color.status.success],
    ['STATUS_WARNING', t.color.status.warning],
    ['STATUS_ERROR', t.color.status.error],
    ['STATUS_NEUTRAL', t.color.status.neutral],
    ['STATUS_INFO', t.color.status.info],
  ];
  it.each(pairs)('%s', (name, hex) => {
    expect(godotHex('mansion_noir_theme.gd', name)).toBe(hex.toUpperCase());
  });

  it('keeps the older MansionUIStyle helpers on the same gold and ink', () => {
    expect(godotHex('mansion_ui_style.gd', 'GOLD')).toBe(t.color.accent.primary.toUpperCase());
    expect(godotHex('mansion_ui_style.gd', 'INK')).toBe(t.color.surface.primary.toUpperCase());
  });
});
