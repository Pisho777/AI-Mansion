# AI MANSION — Relatório da Build Candidata 1.5.1 e Plano de Publicação

**Data:** 2026-12-17  
**Branch integrada:** `claude/project-thread-5sy2sk` (merge `efd8e93` reconciliado com `origin/main` / `dbe8bda` `v1.5.0`)  
**Status:** Build candidata `1.5.1` gerada e validada localmente — **aguardando autorização do Master para publicação no GitHub Releases.**

---

## 1. Estratégia de Reconciliação Executada
1. Commit da reforma visual Mansion Noir na branch visual (`6ebbde4`), preservando integralmente o histórico sem reescrita destrutiva nem alteração da tag `v1.5.0`.
2. Merge `--no-ff` de `origin/main` (`dbe8bda`, release `1.5.0`, 42 commits incluindo `1.3.0`, `1.4.0`, Farm, Pets, Chibi 3D e `ADR-015` Native Agents), gerando o commit de reconciliação `efd8e93`.
3. Resolução manual dos 7 arquivos em conflito (`tokens.css`, `ui/index.tsx`, `ui/Icons.tsx`, `MasterCommandCenter.tsx`, `AISettingsPage.tsx`, `VNOverlay.tsx`, `mansion_ui_style.gd`, `progresso.md`) preservando 100% das funcionalidades da `1.5.0` e 100% da identidade Mansion Noir.
4. Migração pós-merge dos novos módulos nativos do Godot vindos da `origin/main` (`pet_customizer_panel.gd` e `world_nameplates.gd`).

## 2. Build Candidata `1.5.1` (`release/1.5.1/`)
- **Instalador NSIS:** `release/1.5.1/AI-MANSION-Setup-1.5.1.exe` (`466.744.372` bytes)
- **Blockmap (atualização diferencial):** `release/1.5.1/AI-MANSION-Setup-1.5.1.exe.blockmap`
- **Metadados `latest.yml`:**
  - `version: 1.5.1`
  - `sha512: 2avFMwuexOVpcX2lQvVpcu5Oernwna4pE3PjW3iT74OfEyJobEL/VtZFJ4odFxedHSjyqVH5elInXRlL44RGPw==`
  - `size: 466744372`
- **Godot 4.7 empacotado:** `win-unpacked/resources/godot/ai-mansion-godot.pck` (`320,7 MB`, `451` entradas `res://`, incluindo os 5 personagens chibi 3D em `characters3d/` e os 2 pets 3D em `pets3d/`)
- **Canal `app-update.yml`:** `provider: github`, `owner: Pisho777`, `repo: AI-Mansion`, `releaseType: release`

## 3. Preservação de `%APPDATA%\ai-mansion` e Upgrade sobre a `1.5.0`
- `electron-builder.yml` mantém `deleteAppDataOnUninstall: false` e `differentialPackage: true`.
- `build-resources/installer.nsh` encerra `ai-mansion-godot.exe` com segurança no `customInit`/`customUnInit` e preserva `%APPDATA%\ai-mansion` no `customUnInstall`.
- `UpdateService` (`update-service.test.ts` 9/9) valida comparação SemVer (`1.5.1 > 1.5.0`), verificação `sha512` via `latest.yml` e criação de backup pré-atualização antes da instalação.
- **Observação de build local:** empacotada com `CSC_IDENTITY_AUTO_DISCOVERY=false` e `--config.win.signAndEditExecutable=false` devido à restrição de privilégio de symlink do `winCodeSign` (macOS `.dylib`) no Windows sem Modo Desenvolvedor; em ambiente CI/release com certificado (`CSC_LINK`), gerar sem essa flag para assinatura Authenticode.

## 4. Plano de Publicação da `1.5.1` (Aguardando Autorização do Master)
1. Commitar o bump de versão `1.5.1` (`package.json`, `package-lock.json`, `CHANGELOG.md`) e os ajustes pós-merge.
2. Criar a tag `v1.5.1` (sem sobrescrever `v1.5.0`) após aprovação do Master.
3. Publicar `AI-MANSION-Setup-1.5.1.exe`, `AI-MANSION-Setup-1.5.1.exe.blockmap` e `latest.yml` no GitHub Releases (`Pisho777/AI-Mansion`) como release `v1.5.1` para entrega automática aos usuários da `1.5.0`.
