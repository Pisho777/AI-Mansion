#!/usr/bin/env node
// Pre-commit Prettier check limited to the files being committed.
//
// It reads the staged blob (`git show :<path>`), not the working copy: on Windows with
// core.autocrlf=true the working copy is CRLF while the repository stores LF, so checking the
// files on disk would report every file as unformatted. Files that are not part of the commit
// are not checked, so older unformatted files do not block unrelated commits; run
// `npm run format:check` to see the whole tree.
import { execFileSync } from 'node:child_process';
import prettier from 'prettier';

const PATTERN = /^src\/.*\.(ts|tsx|json|md)$/;

const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'])
  .split('\0')
  .filter(f => PATTERN.test(f));

const failed = [];
for (const file of staged) {
  const source = git(['show', `:${file}`]);
  const options = (await prettier.resolveConfig(file)) ?? {};
  if (!(await prettier.check(source, { ...options, filepath: file }))) failed.push(file);
}

if (failed.length > 0) {
  console.error('Prettier: staged files are not formatted:');
  for (const f of failed) console.error(`  ${f}`);
  console.error("Run 'npx prettier --write <file>' on them and stage again.");
  process.exit(1);
}
console.log(`Prettier: ${staged.length} staged file(s) formatted.`);
