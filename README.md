# AI MANSION

> Uma mansão virtual 3D para Windows onde cada personagem é um **agente de IA real** — Hermes,
> Codex, Claude Code, Antigravity, Ollama, LM Studio — com identidade, memória, permissões e estado
> operacional verificável.

[![Versão](https://img.shields.io/badge/vers%C3%A3o-1.0.0-blue)](CHANGELOG.md)
[![Plataforma](https://img.shields.io/badge/plataforma-Windows%2010%2F11-lightgrey)]()
[![Docs](https://img.shields.io/badge/docs-docs%2FREADME.md-green)](docs/README.md)

**Princípio:** cada personagem representa um agente real, e cada atividade mostrada na mansão tem
correspondência técnica verificável. Agente fora do ar aparece como desconectado — nunca simulado.

## Download e instalação

Baixe o `AI-MANSION-Setup-<versão>.exe` em
[Releases](https://github.com/Pisho777/AI-Mansion/releases) e execute. Detalhes, requisitos e aviso
do SmartScreen (instalador ainda não assinado): [Guia de instalação](docs/Release/GUIA-INSTALACAO.md).

| Guia | Para quê |
| ---- | -------- |
| [Instalação](docs/Release/GUIA-INSTALACAO.md) | Requisitos, onde ficam os dados, desinstalação |
| [Atualização](docs/Release/GUIA-ATUALIZACAO.md) | Como o app se atualiza e protege seus dados |
| [Backup e restauração](docs/Release/GUIA-BACKUP-RESTAURACAO.md) | Backups, restauração, exportação de histórico |
| [Agentes](docs/Release/GUIA-AGENTES.md) | Conectar Hermes, Codex, Claude Code, Antigravity, Ollama, LM Studio |
| [Diagnóstico](docs/Release/GUIA-DIAGNOSTICO.md) | Solução de problemas |
| [Relatório de estabilidade 1.0.0](docs/Release/FINAL-STABILITY-REPORT.md) | O que foi validado e o que está pendente |

## O que tem na 1.0.0

- **Mundo 3D (Godot 4.7):** mansão navegável, modo construção, personagens com estados reais, pets.
- **Conversa estilo Visual Novel:** streaming, histórico por sessão, retomada honesta após reinício.
- **Central do Master (React):** agentes, tarefas, organização, aprovações, permissões, sistema.
- **Orquestração:** tarefas delegadas entre agentes, aprovações humanas, verificação de entregas.
- **Controle:** pausar personagens individualmente, mensagem para várias personagens.
- **Memória:** da personagem (editável) separada da do runtime (somente leitura).
- **Segurança:** permissões por agente (leitura, escrita, comandos, rede, ferramentas), credenciais
  criptografadas pelo Windows (DPAPI), bridge local só em loopback com token.
- **Desktop:** instalador, atualização via GitHub Releases, backups automáticos, diagnóstico.

## Arquitetura

```
┌──────────────────────── Electron (processo dono) ────────────────────────┐
│  Runtime da mansão ── Adaptadores de agentes (UtilityProcess isolados)   │
│        │                Hermes · Codex · Claude Code · Antigravity ·     │
│        │                Ollama · LM Studio · Mock                        │
│  SQLite (better-sqlite3) · PermissionManager · Backups · Updater         │
│  Bridge local HTTP + WebSocket (127.0.0.1, token por execução)           │
│        │                                         │                       │
│  Central do Master (React, IPC)          Cliente 3D Godot 4.7 (supervisionado)
└──────────────────────────────────────────────────────────────────────────┘
```

Decisões registradas em [`docs/arquitetura/ADR/`](docs/arquitetura/ADR/) — a distribuição desktop
está na [ADR-011](docs/arquitetura/ADR/011-desktop-release-packaging-updates.md).

## Desenvolvimento

Requisitos: Node 24.x, Windows 10/11, Godot 4.7.2 (para o cliente 3D e o pack do instalador).

```powershell
npm ci
npm run build
npm run dev            # Central + backend em modo desenvolvimento
npm run start:headless # só o backend (bridge local)
```

Qualidade (também roda no pre-commit):

```powershell
npm run lint
npm run typecheck
npm test
```

Instalador: `npm run dist:win:full` (veja o [guia de release](docs/Release/GUIA-RELEASE.md)).

Estrutura: `src/main/` (backend Electron), `src/renderer/` (Central React), `src/shared/` (tipos e
schemas), `godot/` (cliente 3D), `scripts/` (build e validação), `docs/` (planejamento, arquitetura,
progresso e release).

Ao contribuir, siga [`docs/seguranca/AI-MANSION-AGENT-RULES.md`](docs/seguranca/AI-MANSION-AGENT-RULES.md)
e registre o andamento em [`docs/Progress/progresso.md`](docs/Progress/progresso.md).

## Licença

**Proprietário.** O código está visível publicamente, mas não é open source: todos os direitos
reservados ao autor. Material de terceiros usado só como referência de estudo não faz parte deste
repositório.

## Autor

**Pisho** — [@Pisho777](https://github.com/Pisho777)
