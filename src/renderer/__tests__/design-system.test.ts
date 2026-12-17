import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mansionNoirTokens } from '../styles/tokens';

const RENDERER_DIR = path.resolve(__dirname, '..');

describe('Mansion Noir Design System (ADR-014)', () => {
  it('defines canonical semantic color, status, and surface tokens', () => {
    expect(mansionNoirTokens.color.canvas).toBe('#08090C');
    expect(mansionNoirTokens.color.surface.primary).toBe('#111218');
    expect(mansionNoirTokens.color.surface.secondary).toBe('#15161B');
    expect(mansionNoirTokens.color.surface.elevated).toBe('#1B1C23');
    expect(mansionNoirTokens.color.accent.primary).toBe('#C5AA72');
    expect(mansionNoirTokens.color.accent.hover).toBe('#D5BD8B');
    expect(mansionNoirTokens.color.accent.muted).toBe('#746344');
    expect(mansionNoirTokens.color.text.primary).toBe('#D8D2C5');
    expect(mansionNoirTokens.color.status.success).toBe('#55B99A');
    expect(mansionNoirTokens.color.status.warning).toBe('#D9A441');
    expect(mansionNoirTokens.color.status.error).toBe('#D76D70');
    expect(mansionNoirTokens.color.status.neutral).toBe('#85858F');
    expect(mansionNoirTokens.color.status.info).toBe('#83A9D4');
    expect(mansionNoirTokens.surface.mainBackground).toBe('rgba(8, 9, 12, 0.78)');
    expect(mansionNoirTokens.surface.sidebarBackground).toBe('rgba(8, 9, 12, 0.84)');
    expect(mansionNoirTokens.surface.cardBackground).toBe('rgba(21, 22, 27, 0.82)');
    expect(mansionNoirTokens.surface.centralBlur).toBe('14px');
  });

  it('applies legible frosted blur on central panel & sidebar while preserving reduced motion in tokens.css', () => {
    const css = fs.readFileSync(path.join(RENDERER_DIR, 'styles/tokens.css'), 'utf8');
    expect(css).toContain('--surface-main-background: rgba(8, 9, 12, 0.78);');
    expect(css).toContain('--surface-sidebar-background: rgba(8, 9, 12, 0.84);');
    expect(css).toContain('--central-blur: 14px;');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');

    const backdropMatch = css.match(/\.mansion-central-backdrop\s*\{[^}]*\}/);
    expect(backdropMatch?.[0] ?? '').toContain('backdrop-filter: blur(');

    const shellMatch = css.match(/\.mansion-central-shell\s*\{[^}]*\}/);
    expect(shellMatch?.[0] ?? '').toContain('backdrop-filter: blur(var(--central-blur))');

    const sidebarMatch = css.match(/\.mansion-sidebar\s*\{[^}]*\}/);
    expect(sidebarMatch?.[0] ?? '').toContain('backdrop-filter: blur(');
  });

  it('maintains parity between tokens.ts, tokens.css, and Godot MansionNoirTheme', () => {
    const css = fs.readFileSync(path.join(RENDERER_DIR, 'styles/tokens.css'), 'utf8');
    const gd = fs.readFileSync(
      path.resolve(RENDERER_DIR, '../../godot/scripts/ui/mansion_noir_theme.gd'),
      'utf8'
    );
    const sharedHexes = [
      mansionNoirTokens.color.canvas,
      mansionNoirTokens.color.surface.primary,
      mansionNoirTokens.color.surface.secondary,
      mansionNoirTokens.color.surface.elevated,
      mansionNoirTokens.color.accent.primary,
      mansionNoirTokens.color.accent.hover,
      mansionNoirTokens.color.accent.muted,
      mansionNoirTokens.color.text.primary,
      mansionNoirTokens.color.status.success,
      mansionNoirTokens.color.status.warning,
      mansionNoirTokens.color.status.error,
      mansionNoirTokens.color.status.neutral,
      mansionNoirTokens.color.status.info,
    ];
    for (const hex of sharedHexes) {
      expect(css.toUpperCase()).toContain(hex.toUpperCase());
      expect(gd.toUpperCase()).toContain(hex.toUpperCase());
    }
  });

  it('eliminates purple (#7C5CFF) and Tailwind blue (#2563EB) across migrated styles and pages', () => {
    const filesToCheck = [
      'styles/tokens.css',
      'styles/main.css',
      'components/org/OrgSharedStyles.ts',
      'components/central/MasterCommandCenter.tsx',
      'components/central/AISettingsPage.tsx',
      'components/central/StorePage.tsx',
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(RENDERER_DIR, rel), 'utf8');
      expect(content).not.toMatch(/#7c5cff/i);
      expect(content).not.toMatch(/#2563eb/i);
      expect(content).not.toContain('variant="indigo"');
    }
  });

  it('removes redundant Master Central header noise and uses SidebarNav + PageHeader', () => {
    const mcc = fs.readFileSync(
      path.join(RENDERER_DIR, 'components/central/MasterCommandCenter.tsx'),
      'utf8'
    );
    expect(mcc).toContain('<SidebarNav');
    expect(mcc).toContain('<PageHeader');
    expect(mcc).not.toContain('<Breadcrumbs');
    expect(mcc).not.toContain('companionBadge');
  });
});
