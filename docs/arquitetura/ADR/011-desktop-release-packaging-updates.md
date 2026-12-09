---
title: "Distribuição desktop: instalador NSIS, dados do usuário, atualização via GitHub Releases e backups"
adr-number: 011
status: accepted
date: 2026-12-09
authors:
  - "Claude Code"
tags:
  - "release"
  - "empacotamento"
  - "atualização"
  - "persistência"
related-adrs:
  - "001-electron-vs-tauri"
  - "009-adapter-architecture"
  - "010-godot-3d-isometric-parallel"
---

# ADR-011: Distribuição desktop, atualização e preservação de dados

## 1. Contexto e Problema

Até a 1.0.0 o AI MANSION só rodava a partir do código-fonte. A primeira release precisa ser
instalável no Windows, persistente entre reinícios e versões, atualizável e recuperável — sem
trocar Electron, React, Godot ou SQLite e sem dados mutáveis na pasta de instalação.

## 2. Decisões

### 2.1 Processo e cliente

- O **Electron é o processo dono**: backend (runtime, adaptadores em `UtilityProcess`, SQLite,
  bridge local HTTP+WS em loopback com token) e a Central do Master em React.
- O **Godot 4.7** é o cliente 3D padrão no app empacotado, iniciado e supervisionado pelo Electron
  (`GodotProcessManager`: até 3 reinícios, depois para sem derrubar o app). Ele recebe o caminho do
  arquivo de descoberta da bridge e grava `user://` em `%APPDATA%\ai-mansion\godot`.

### 2.2 Instalador

- **electron-builder + NSIS por usuário** (sem administrador), `deleteAppDataOnUninstall: false`.
- Recursos somente leitura (app, `.pck` do Godot) na pasta de instalação; todo dado mutável em
  `%APPDATA%\ai-mansion` e o workspace dos agentes em `Documentos\AI MANSION Workspace`.
- Sem certificado de assinatura na 1.0.0: documentado; a configuração aceita `CSC_LINK` sem
  mudanças de código.

### 2.3 Atualização

- **electron-updater** com provedor GitHub no repositório público `Pisho777/AI-Mansion`
  (nenhum token embutido no app). `autoDownload: false`: o usuário decide baixar e instalar.
- Integridade pelo SHA-512 do `latest.yml`; `verifyUpdateCodeSignature: false` enquanto não houver
  assinatura (não é possível exigir assinatura de builds não assinados).
- Instalação bloqueada com turnos/tarefas/aprovações ativos; backup pré-atualização obrigatório;
  journal (`config/update-journal.json`) confirmado na abertura seguinte.
- Override de feed (`AI_MANSION_UPDATE_FEED`) só para HTTPS ou loopback, usado nos testes A→B.

### 2.4 Dados e recuperação

- Migrações SQLite numeradas e idempotentes, com backup automático antes de aplicar.
- Banco inválido ou de versão futura **nunca é apagado**: o app mostra diagnóstico.
- `BackupService`: manifesto SHA-256, restauração em duas fases aplicada antes de abrir o banco,
  rollback automático, retenção de 10 automáticos.
- Sessões guardam `resume_status`: só adaptadores que realmente retomam contexto (Claude Code,
  Codex) são marcados como retomados; os demais são `history_only`.

## 3. Alternativas descartadas

| Alternativa | Motivo |
| ----------- | ------ |
| Instalador por máquina (admin) | Exige elevação para instalar e atualizar; sem ganho para uso pessoal |
| Squirrel.Windows / MSIX | MSIX exige assinatura; Squirrel tem suporte pior no electron-builder |
| Repositório separado só para releases | Desnecessário com o repositório principal público |
| Download automático de atualizações | Consome rede sem pedir e pode coincidir com trabalho em andamento |
| Godot como processo dono | Perderia a supervisão e o encerramento limpo de workers e banco |

## 4. Consequências

- Atualizar nunca apaga dados; a pior falha deixa um backup pré-atualização restaurável.
- Builds não assinados disparam o SmartScreen até haver certificado.
- O instalador reaberto pelo updater não herda variáveis de ambiente de teste (relevante só para
  os scripts de validação).
