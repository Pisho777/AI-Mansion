/**
 * Built-in monitor wallpapers — "Mansion Noir" collection (WS-WALL-01).
 *
 * Images are git-ignored in this repository, so the default collection is a set of small
 * drawing specs the Godot client renders (godot/scripts/workstations/wallpaper_art.gd).
 * New collections can be added here with another `category`; image wallpapers come from
 * the local folder or, with consent, from the Wallpaper Engine library previews.
 */

import type { BuiltinWallpaperSpec, WallpaperEntry } from '../types/workstation';

interface BuiltinDef {
  slug: string;
  name: string;
  style: BuiltinWallpaperSpec['style'];
  colors: [string, string, string];
}

const NOIR: BuiltinDef[] = [
  {
    slug: 'noir-veludo',
    name: 'Veludo Noir',
    style: 'horizon',
    colors: ['#08090C', '#1B1C23', '#C5AA72'],
  },
  {
    slug: 'noir-arcos',
    name: 'Arcos da Mansão',
    style: 'arches',
    colors: ['#0B0C10', '#15161B', '#C5AA72'],
  },
  {
    slug: 'noir-grade',
    name: 'Grade Champagne',
    style: 'grid',
    colors: ['#08090C', '#111218', '#D5BD8B'],
  },
  {
    slug: 'noir-diagonal',
    name: 'Seda Diagonal',
    style: 'diagonal',
    colors: ['#111218', '#08090C', '#746344'],
  },
  {
    slug: 'esmeralda',
    name: 'Salão Esmeralda',
    style: 'horizon',
    colors: ['#0E2A24', '#08090C', '#C5AA72'],
  },
  {
    slug: 'bordo',
    name: 'Adega Bordô',
    style: 'arches',
    colors: ['#2A0F14', '#0B0C10', '#D5BD8B'],
  },
  {
    slug: 'aurora',
    name: 'Aurora Dourada',
    style: 'glow',
    colors: ['#08090C', '#15161B', '#C5AA72'],
  },
  {
    slug: 'meia-noite',
    name: 'Meia-noite',
    style: 'dots',
    colors: ['#0A1020', '#08090C', '#D8D2C5'],
  },
];

export const BUILTIN_WALLPAPER_PREFIX = 'builtin:';

export const BUILTIN_WALLPAPERS: WallpaperEntry[] = NOIR.map(def => {
  const id = `${BUILTIN_WALLPAPER_PREFIX}${def.slug}`;
  return {
    id,
    name: def.name,
    source: 'builtin',
    category: 'Mansion Noir',
    spec: { id, style: def.style, colors: def.colors },
  };
});

export const DEFAULT_WALLPAPER_ID = `${BUILTIN_WALLPAPER_PREFIX}noir-veludo`;
