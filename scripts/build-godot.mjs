#!/usr/bin/env node
/**
 * Exports the Godot 4.7 client and stages it for electron-builder.
 *
 * Output (build-resources/godot/):
 *   ai-mansion-godot.exe   Godot 4.7.2 runtime (official binary, MIT license)
 *   ai-mansion-godot.pck   exported project pack ("Windows Desktop" preset)
 *   res-manifest.json      res:// files shipped in the pack (used by StoreService)
 *   res/assets/build_catalog/**.json   catalog read by the Electron backend
 *   GODOT-LICENSE.txt
 *
 * Godot binary: env GODOT_BIN, or the WinGet install of Godot 4.7.2.
 * Export templates are NOT required: --export-pack only writes the pack and the
 * official runtime binary loads it with --main-pack.
 */
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const godotProject = join(root, 'godot');
const godotBuild = join(godotProject, 'build');
const stage = join(root, 'build-resources', 'godot');

const EXE = 'ai-mansion-godot.exe';
const PCK = 'ai-mansion-godot.pck';

function findGodot() {
  const candidates = [
    process.env.GODOT_BIN,
    process.env.LOCALAPPDATA &&
      join(
        process.env.LOCALAPPDATA,
        'Microsoft',
        'WinGet',
        'Packages',
        'GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe',
        'Godot_v4.7.2-stable_win64.exe'
      ),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(
    'Godot 4.7.2 binary not found. Set GODOT_BIN to Godot_v4.7.2-stable_win64.exe (non-console).'
  );
}

function run(exe, args) {
  console.log(`[build-godot] ${exe} ${args.join(' ')}`);
  const r = spawnSync(exe, args, { cwd: godotProject, stdio: 'inherit', windowsHide: true });
  if (r.status !== 0) {
    throw new Error(`Godot exited with code ${r.status}`);
  }
}

const EXCLUDE_DIRS = new Set(['.godot', 'build', 'tests', 'kry']);
const RESOURCE_EXT = new Set([
  'tscn',
  'tres',
  'gd',
  'glb',
  'gltf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'svg',
  'wav',
  'ogg',
  'mp3',
  'json',
  'gdshader',
  'material',
  'res',
  'ttf',
  'otf',
]);

function walk(dir, out) {
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.')) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry)) continue;
      walk(full, out);
    } else {
      const ext = entry.split('.').pop()?.toLowerCase() ?? '';
      if (RESOURCE_EXT.has(ext)) {
        out.push('res://' + relative(godotProject, full).split(sep).join('/'));
      }
    }
  }
  return out;
}

const GODOT_MIT = `Godot Engine (https://godotengine.org)

Copyright (c) 2014-present Godot Engine contributors.
Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

function main() {
  const godot = findGodot();
  mkdirSync(godotBuild, { recursive: true });

  if (process.argv.includes('--import') || !existsSync(join(godotProject, '.godot'))) {
    run(godot, ['--headless', '--path', godotProject, '--import']);
  }
  run(godot, ['--headless', '--path', godotProject, '--export-pack', 'Windows Desktop', join(godotBuild, PCK)]);
  copyFileSync(godot, join(godotBuild, EXE));

  const files = walk(godotProject, []).sort();
  const manifest = { generatedAt: new Date().toISOString(), godotVersion: '4.7.2', files };
  writeFileSync(join(godotBuild, 'res-manifest.json'), JSON.stringify(manifest, null, 2));

  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  copyFileSync(join(godotBuild, EXE), join(stage, EXE));
  copyFileSync(join(godotBuild, PCK), join(stage, PCK));
  copyFileSync(join(godotBuild, 'res-manifest.json'), join(stage, 'res-manifest.json'));
  cpSync(
    join(godotProject, 'assets', 'build_catalog'),
    join(stage, 'res', 'assets', 'build_catalog'),
    { recursive: true, filter: src => statSync(src).isDirectory() || src.endsWith('.json') }
  );
  writeFileSync(join(stage, 'GODOT-LICENSE.txt'), GODOT_MIT);

  const pckSize = statSync(join(stage, PCK)).size;
  console.log(
    `[build-godot] staged ${files.length} res:// entries, pck ${(pckSize / 1e6).toFixed(1)} MB -> ${stage}`
  );
}

main();
