# Relatório final de estabilidade — AI MANSION 1.0.0

- **Data:** 2026-12-09
- **Branch:** `release/v1.0.0` → tag `v1.0.0` (commit de origem `132b993`; código do instalador idêntico a `781435a`)
- **Artefatos:** [GitHub Release v1.0.0](https://github.com/Pisho777/AI-Mansion/releases/tag/v1.0.0) — `AI-MANSION-Setup-1.0.0.exe` (444.420.289 bytes, SHA-512 em `latest.yml`), `.blockmap`, `latest.yml`; localmente em `release/1.0.0/` (gerados por `npm run dist:win:full`)
- **Publicação:** manual via `gh release create` ([GUIA-RELEASE.md](GUIA-RELEASE.md)); automação por GitHub Actions ficou pendente porque o build exige o export do Godot 4.7 com templates e o runner Windows ainda não tem esse ambiente
- **Máquina de validação:** Windows 11 Pro, AMD Ryzen 5 5500, 32 GB RAM, NVIDIA RTX 4070 SUPER
- **Veredito:** **pronto para release como 1.0.0**, com as limitações externas listadas na seção 6.
  Tudo que depende só do AI MANSION foi validado em execução real; a integração ao vivo com
  provedores ficou limitada ao que está instalado e autenticado nesta máquina.

## 1. O que a 1.0.0 entrega

| Área | Entrega |
| ---- | ------- |
| Desktop | Instalador NSIS por usuário, atalhos, app Electron dono do processo, Godot 3D supervisionado |
| Persistência | Dados só em `%APPDATA%\ai-mansion`; migrações v1–v7 com backup prévio; desinstalação preserva dados |
| Atualização | electron-updater via GitHub Releases públicas, SHA-512, bloqueio com trabalho ativo, backup pré-atualização, journal |
| Recuperação | Backup/validação/restauração em duas fases com rollback; exportação de histórico JSON/Markdown |
| Central do Master | Abas **Permissões** (via `PermissionManager`) e **Sistema** (diagnóstico, apps externos, updates, backups) |
| Sessões | Retomada honesta (`provider_resumed` / `history_only` / `interrupted`) |
| Controle | Pausa individual por personagem; mensagem para várias personagens |
| Memória | Memória da personagem separada da memória do runtime (somente leitura) |
| Mundo 3D | Pets com navegação, colisão própria e persistência; indicador de personagem pausada |

## 2. Testes automatizados

| Suíte | Resultado |
| ----- | --------- |
| Vitest (`npm test`) | **30 arquivos, 205/205** |
| ESLint (`--max-warnings 0`), Prettier, `tsc` (shared/main/renderer) | Verdes (também no hook de pre-commit) |
| Godot `test_pets.gd` | ALL PET TESTS PASSED |
| Godot `test_builder_system.gd` | ALL BUILDER SYSTEM TESTS PASSED |
| Godot `test_environment_agent_integration.gd` (com backend real) | ALL ENVIRONMENT AGENT INTEGRATION TESTS PASSED |
| Godot `test_graphics_rendering.gd` | ALL GRAPHICS & RENDERING TESTS PASSED |
| Godot `test_godot_backend_integration.gd` | Conexão, snapshot, painel e sessão SQLite passam; as asserções de resposta/streaming do **Hermes** falham porque a API do Hermes não está rodando nesta máquina (bloqueio externo, seção 6) |

## 3. Validação do app instalado

| Verificação | Resultado |
| ----------- | --------- |
| Smoke do app instalado (`scripts/release/smoke-desktop.mjs`), 2 execuções com o mesmo perfil | Backend, bridge, Godot conectado, sessão criada, resposta persistida, reabertura com dados, saída limpa |
| Instalação silenciosa (`/S`) | OK — atalhos e registro criados |
| Desinstalação silenciosa | OK — programa, atalhos e registro removidos; `%APPDATA%\ai-mansion` preservado; nenhum processo órfão |
| Atualização real 1.0.0 → 1.0.1 (`scripts/release/update-test.mjs`) | OK — verificação, download com SHA-512, backup pré-atualização, instalação, reabertura na 1.0.1 com a sessão preservada, journal `succeeded` ([evidência](evidence/update-test-1.0.0-to-1.0.1.json)) |
| Pets no mundo 3D | [screenshot](evidence/godot-pets.png) |

## 4. Carga, concorrência e vazamentos (P3)

`scripts/release/load-test.mjs` contra o backend real com o agente simulado
([evidência](evidence/load-test-50x20.json)):

| Cenário | Resultado |
| ------- | --------- |
| 20 sessões × 5 turnos simultâneos | 100 turnos, 0 erros, p95 120 ms |
| 50 sessões × 20 turnos simultâneos (repetido 6×, 6.000 turnos no mesmo banco) | 0 erros, todas as mensagens persistidas, p95 ≈ 225 ms após a correção abaixo |
| 100 ciclos de conexão/desconexão WebSocket por rodada | 100/100, **0 clientes residuais** |
| Memória do processo principal | 85 → 180 MB após 2.000 turnos; caiu para ~100 MB após coleta, sem crescimento contínuo |
| Encerramento após carga | Processo e workers encerram; nenhum `electron.exe` residual |

Defeitos encontrados e corrigidos por esses testes:

1. **Latência crescendo com o histórico** (p50 179 → 303 ms em 3 rodadas): faltava índice por
   sessão em `conversations`. Migração **v7** (`conversations(session_id, timestamp)`); latência
   estável depois.
2. **App não encerrava depois da carga**: `server.close()` esperava conexões keep-alive ociosas.
   A bridge agora fecha conexões ociosas e força as restantes após 1,5 s; cada etapa do
   encerramento tem tempo máximo.
3. **Hermes aparecia "conectado" com a API fora do ar**: o heartbeat do worker sobrescrevia o
   health check real. Agora o status segue o último health check do provedor.
4. **Diagnóstico não achava Claude Code e LM Studio fora do PATH**: agora usa os mesmos locais que
   os adaptadores.

## 5. Provedores reais nesta máquina

| Provedor | Estado | Resultado |
| -------- | ------ | --------- |
| Antigravity 1.5.27 | Instalado e autenticado | **Validado ao vivo**: sessão pela bridge, resposta real `OK` em ~4 s, persistida |
| Claude Code | Instalado (`~/.local/bin/claude.exe`), **sem login** | Detectado; adaptador informa "não autenticado" — requer `claude auth login` |
| Hermes Agent | API em `127.0.0.1:8642` não responde (Hermes não está rodando) | Mostrado como desconectado; mensagens recusadas com `AGENT_DISCONNECTED` |
| Codex CLI | Não instalado | Não validável |
| Ollama | Não instalado | Não validável |
| LM Studio | CLI `lms` presente, servidor local desligado | Detectado como instalado com servidor desligado |

Nenhum resultado simulado foi apresentado como integração real. Validações ao vivo anteriores
(Hermes v0.23.4, LM Studio, Codex) estão registradas nos relatórios dos Blocos F e H.

## 6. Limitações e bloqueios externos

| Item | Impacto | Ação necessária |
| ---- | ------- | --------------- |
| Sem certificado de assinatura de código | SmartScreen na instalação; updater sem verificação de assinatura (SHA-512 continua) | Obter certificado e seguir [GUIA-RELEASE.md](GUIA-RELEASE.md#assinatura-de-código-futuro) |
| Hermes, Codex, Claude Code, Ollama, LM Studio não prontos nesta máquina | Sem revalidação ao vivo desses provedores na 1.0.0 | Instalar/autenticar e repetir a conversa pela Central |
| Avisos de ObjectDB no encerramento dos testes Godot headless | Só nos testes headless (12 instâncias); sem efeito no app | Investigar em versão futura |
| Updater não faz rollback automático de binário | Versão defeituosa exige reinstalar a anterior | Backup pré-atualização cobre os dados |

## 7. Limites de hardware observados

- Backend: ~85 MB em repouso, até ~180 MB sob carga sintética pesada.
- Cliente Godot: exige GPU com Vulkan/Direct3D 12; em GPU integrada fraca, reduza a qualidade
  gráfica nas configurações do jogo.
- LLM local (Ollama/LM Studio) é o maior consumidor de RAM/VRAM e não faz parte do app; 16 GB de
  RAM são recomendados para usá-los junto.

## 8. Documentação

[Instalação](GUIA-INSTALACAO.md) · [Atualização](GUIA-ATUALIZACAO.md) ·
[Backup e restauração](GUIA-BACKUP-RESTAURACAO.md) · [Agentes](GUIA-AGENTES.md) ·
[Diagnóstico](GUIA-DIAGNOSTICO.md) · [Release](GUIA-RELEASE.md) ·
[ADR-011](../arquitetura/ADR/011-desktop-release-packaging-updates.md)
