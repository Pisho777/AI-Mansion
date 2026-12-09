# Guia de release (mantenedor)

## Pré-requisitos

- Node 24.x, dependências instaladas (`npm ci`).
- Godot 4.7.2 com os export templates (para `npm run build:godot`).
- `gh` autenticado com permissão de escrita em `Pisho777/AI-Mansion`, **ou** `GH_TOKEN` só no
  ambiente do terminal de release. Nunca grave token em arquivo do repositório.

## Passos

1. Atualize a versão em `package.json` (SemVer) e o `CHANGELOG.md`.
2. Verifique tudo:

   ```powershell
   npm run lint
   npm run typecheck
   npm test
   ```

3. Gere o instalador completo (pack Godot + app + NSIS):

   ```powershell
   npm run dist:win:full
   ```

   Saída em `release/<versão>/`: `AI-MANSION-Setup-<versão>.exe`, `.blockmap` e `latest.yml`.
4. Valide o instalador: `node scripts/release/smoke-desktop.mjs` e, para mudanças de dados ou de
   atualização, `node scripts/release/update-test.mjs`.
5. Revise o diff e os arquivos staged. **Nunca** inclua `Referencia/` (código de terceiros), `.env`,
   bancos, logs ou dados locais.
6. Commit, tag e push:

   ```powershell
   git tag -a v<versão> -m "AI MANSION <versão>"
   git push origin v<versão>
   ```

7. Publique a Release com os três arquivos (o `latest.yml` é o que o app consulta):

   ```powershell
   gh release create v<versão> release/<versão>/AI-MANSION-Setup-<versão>.exe release/<versão>/AI-MANSION-Setup-<versão>.exe.blockmap release/<versão>/latest.yml --title "AI MANSION <versão>" --notes-file <notas.md>
   ```

## Assinatura de código (futuro)

O `electron-builder.yml` já está preparado. Com um certificado:

1. Defina `CSC_LINK` (caminho/URL do `.pfx`) e `CSC_KEY_PASSWORD` **apenas no ambiente** de release.
2. Troque `verifyUpdateCodeSignature` para `true` em `electron-builder.yml` para que o updater exija
   a mesma assinatura nas próximas versões.
3. Gere e publique normalmente.
