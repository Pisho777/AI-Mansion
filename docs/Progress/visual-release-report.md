# AI MANSION — Relatório de Análise da Release 1.5.0 (Etapa I)

**Data:** 2026-12-16  
**Status:** Análise técnica concluída — **aguardando deliberação do Master antes de qualquer alteração de tag/release.**

---

## 1. Estado Real do Git e dos Metadados de Versão
1. **Tag `v1.5.0`:** aponta para o commit `dbe8bda` (`chore(release): prepare 1.5.0`) na branch `origin/main` / `claude/project-thread-map53d`.
2. **Branch atual (`claude/project-thread-5sy2sk`):** baseada em `v1.2.0` (`package.json` com `"version": "1.2.0"`), contendo as melhorias visuais 3D do Godot (`Etapas B–E`, `VIS-PERF-01`) e agora a Reforma Visual completa do Design System Mansion Noir.
3. **Empacotamento e Auto-Updater (`electron-builder.yml` + `src/main/update/update-service.ts`):**
   - Usa `electron-updater` com provider `github` (`Pisho777/AI-Mansion`), instalador NSIS (`AI-MANSION-Setup-${version}.exe`) e verificação de integridade `sha512` via `latest.yml`.
   - `allowDowngrade` é `false` por padrão e a comparação de versão segue SemVer estrito (`latest.yml.version > currentVersion`).
   - Dados do usuário ficam preservados em `%APPDATA%\ai-mansion` (`deleteAppDataOnUninstall: false`) e o `UpdateService` cria backup pré-atualização antes de instalar.

## 2. Impacto da Substituição Direta da 1.5.0 vs. Versão Corretiva 1.5.1
- **Risco crítico identificado:** Se os artefatos da tag `v1.5.0` forem simplesmente substituídos mantendo `"version": "1.5.0"` no `latest.yml`, instalações existentes que já rodam a `1.5.0` **não receberão atualização automática** via `electron-updater`, pois `1.5.0` não é maior que `1.5.0` (além de gerar divergência de `sha512` / cache em clientes que já baixaram o `1.5.0`).
- **Recomendação técnica segura ao Master:**
  1. Reconciliar/integrar esta branch (`claude/project-thread-5sy2sk`) com `origin/main` (`v1.5.0`) após autorização explícita do Master (sem force push nem reescrita destrutiva de histórico).
  2. Publicar uma versão corretiva **`1.5.1`** (`"version": "1.5.1"` em `package.json`, `CHANGELOG.md` atualizado e novo `latest.yml`), garantindo que **todos os usuários atualmente na `1.5.0` recebam a atualização automática** com segurança e preservação total de `%APPDATA%\ai-mansion`.
  3. Caso o Master deseje apenas substituir os binários da `1.5.0` para **novos downloads** no GitHub Releases, documentar explicitamente nas notas da release que usuários já na `1.5.0` precisarão baixar o instalador manualmente ou aguardar a `1.5.1`.
