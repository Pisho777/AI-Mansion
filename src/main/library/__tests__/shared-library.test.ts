import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SharedLibrary } from '../shared-library';

describe('SharedLibrary', () => {
  let base: string;
  let library: SharedLibrary;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'aim-lib-'));
    library = new SharedLibrary(join(base, 'Biblioteca'));
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it('creates the folders and keeps a README the user edited', () => {
    expect(library.promptLayer()).toBeNull();
    library.ensure();
    const readme = join(library.root, 'LEIA-ME.md');
    writeFileSync(readme, 'minha versão');
    library.ensure();
    expect(readFileSync(readme, 'utf8')).toBe('minha versão');
    expect(existsSync(join(library.root, 'personagens'))).toBe(true);
    expect(library.promptLayer()).toContain('ainda está vazia');
  });

  it('lists a character saved by one agent in the prompt of every agent and in the index', () => {
    library.ensure();
    const dir = join(library.root, 'personagens', 'gregor-macgregor');
    mkdirSync(dir);
    writeFileSync(
      join(dir, 'ficha.md'),
      '# Gregor MacGregor\r\nResumo: oficial escocês, 36 anos, casaco vermelho.\r\n'
    );
    writeFileSync(join(dir, 'frente.png'), 'x');

    expect(library.list()).toEqual([
      {
        category: 'personagens',
        slug: 'gregor-macgregor',
        name: 'Gregor MacGregor',
        summary: 'oficial escocês, 36 anos, casaco vermelho.',
        files: 1,
      },
    ]);
    expect(library.promptLayer()).toContain(
      'personagens/gregor-macgregor: Gregor MacGregor — oficial escocês'
    );
    expect(readFileSync(join(library.root, 'INDICE.md'), 'utf8')).toContain('Gregor MacGregor');
  });

  it('still lists an item whose card is missing', () => {
    library.ensure();
    mkdirSync(join(library.root, 'vozes', 'narrador'));
    expect(library.list()[0]).toMatchObject({ slug: 'narrador', name: 'narrador', summary: '' });
  });
});
