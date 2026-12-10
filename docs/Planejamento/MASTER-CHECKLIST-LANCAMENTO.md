# AI MANSION — Checklist Mestre do Ponto ZERO ao Lançamento Funcional

**Data de consolidação:** 2026-12-10  
**Branches de referência no momento da criação:**
- `claude/visual-afk-polish` (`7e1da4d`): lotes desbloqueáveis (`GODOT-LOTS-A`), andares independentes (`GODOT-LEVELS-B`), polimento visual (`VIS-AFK-01..06`), correção de paredes/níveis (`VIS-LVL-01..02`), vegetação natural (`VIS-NAT-01`), adaptadores Cloud (`ADR-012`), `bringWindowToFront`.
- `master` / `release/v1.0.0` / `main` local (`0c1f8d1`): interface Visual Novel (`VN-CONV-REFORM`), Central Unificada de Provedores (`AI-CENTRAL-PROVIDERS`), acesso direto pelo chat (`Gerenciar IAs` + seletor rápido de modelo) e empacotamento `1.0.1`.

> **Regra de evidência:** Só marcar `[x]` após implementação real e validação verificada no repositório consolidado.

---

## Etapa 1 — Planejamento, Segurança e Consolidação Git (Ponto Zero)

- [x] `01` Escopo mestre, regras de segurança (`docs/seguranca/AI-MANSION-AGENT-RULES.md`) e ADRs `001`–`012` definidos.
- [x] `02` Consolidar em uma única branch de integração (`master` / `main` local) o trabalho de `release/v1.0.0` (`0c1f8d1`: VN + Central + `1.0.1`) **com** `claude/visual-afk-polish` (`7e1da4d`: lotes, níveis, polimento visual, `ADR-012`, `bringWindowToFront`), resolvendo conflitos sem descartar entregas.
- [ ] `03` Documentar origem e licença dos modelos em `godot/assets/models/nature/` e manter scripts reproduzíveis para texturas locais (`make_grass_warm.py`). _(2026-12-10: origem provável Quaternius Stylized Nature MegaKit, CC0, em `godot/assets/models/nature/ORIGEM-LICENCA.md`; falta o Master confirmar o download.)_

---

## Etapa 2 — Funções (Backend, Multi-Agente, Contas e Sessões como Bots)

- [x] `04` Persistência SQLite com migrações `v1`–`v8` (`provider_configs`, `provider_models`, `provider_quota_snapshots`, sessões, tarefas, organização, memórias).
- [x] `05` Cofre de credenciais via Windows DPAPI (`SecretsManager`), sem segredos em texto puro no SQLite, logs ou Renderer.
- [x] `06` Motor de orquestração (`OrchestratorEngine`), workflows DAG, handoffs idempotentes e revisões.
- [x] `07` Adaptadores locais/CLI (`Hermes`, `Antigravity`, `Claude Code`, `Codex`, `Ollama`, `LM Studio`) e Cloud APIs (`OpenAI`, `NVIDIA`, `Anthropic`, `Google` via `ADR-012`).
- [x] `08` Corrigir [AgentsPage.tsx](file:///D:/Github/AI%20MANSION/src/renderer/components/central/AgentsPage.tsx) (`+ Adicionar`) para listar **todos os provedores/contas** do `ProviderManager`, permitindo criar agentes vinculados a Cloud, Antigravity, Codex, Claude, Ollama e LM Studio mesmo antes do primeiro turno.
- [x] `09` Garantir seed padrão de `codex` em `ProviderManager.seedFromRuntimeConfig()` (junto a `hermes`, `antigravity` e `claude`).
- [x] `10` **Cada conversa vira um bot no app (Backend):** expor no `MansionRuntime` / `LocalBridgeServer` (snapshot + WebSocket) a lista de **sessões/instâncias ativas** com estado operacional isolado por `session_id` (`sessionId`, `characterId`, `agentId`, `providerId`, `modelId`, `title`, `operationalStatus`, `activeTool`, `connected`), sem poluir com sessões antigas arquivadas.
- [ ] `11` *(Opcional pós-MVP)* Habilitar loop de `tools` nas Cloud APIs (`OpenAI`, `Anthropic`, `Google`, `NVIDIA`) quando houver necessidade de execução de ferramentas locais fora de Hermes/CLIs.

---

## Etapa 3 — Conexões (Godot ↔ Electron ↔ Provedores Reais)

- [x] `12` Ponte HTTP + WebSocket autenticada (`LocalBridgeServer` ↔ `MansionBackendClient`), incluindo `POST /v1/providers/bind-agent` e `/v1/ui/central/open`.
- [x] `13` Validar no aplicativo empacotado que **`TAB`** e **`Gerenciar IAs`** abrem a janela `centralWindow` **à frente do Godot** (`bringWindowToFront`) diretamente na aba `ai_settings`.
- [ ] `14` Validar fluxo completo como usuário real: abrir chat → `Gerenciar IAs` → cadastrar API Key ou autenticar CLI → testar conexão → listar modelos → criar/vincular agente → trocar modelo pelo seletor rápido do chat → conversar preservando histórico → reiniciar e confirmar persistência.
- [ ] `15` Validar conexão ao vivo com cada runtime disponível no ambiente do Master: `Hermes` (`v0.23.4`), `Antigravity` (`agy`), `Claude Code` (após `claude auth login` ou `ANTHROPIC_API_KEY`), `Codex` (quando instalado/com cota), `LM Studio`/`Ollama` (quando ativos) e Cloud APIs (`OpenAI`, `NVIDIA`, `Anthropic`, `Google`).

---

## Etapa 4 — Parte Visual (Godot 4.7, Visual Novel e Central)

- [x] `16` Mundo 3D isométrico (2 pavimentos + subsolo, escadaria, lotes desbloqueáveis, andares com fade, paredes inteligentes, atmosfera por hora do dia, vegetação natural, pets e HUD estilo livro de histórias).
- [x] `17` Palco Visual Novel responsivo (`1270×655` até `1920×1080` e `900×540`) com retrato, seletor de personagem, `Gerenciar IAs` e seletor rápido de modelo.
- [x] `18` **Cada conversa vira um bot no app (Godot 4.7):** substituir a dependência de um único nó fixo `HermesAgent` por um gerenciador dinâmico de bots por sessão ativa (`BotNPCManager`), alocando estações disponíveis na mansão, exibindo etiqueta com instância/modelo/estado real (`idle`, `thinking`, `working`, `waiting_approval`, `error`) e abrindo a conversa exata (`session_id`) ao interagir com `[E]`.
- [x] `19` Disponibilizar spritesheets/retratos padrão ou variação visual por paleta para novos agentes/bots criados pelo usuário (evitando depender apenas de monograma/cópia visual única).
- [x] `20` Ajustar origem do anel de interação `[E]` para móveis com pivô elevado e validar visualmente a Central React (`VIS-AFK-05`) dentro do Electron empacotado.

---

## Etapa 5 — Testes, Build e Lançamento Final Funcional

- [ ] `21` Executar suíte completa após consolidação e implementações: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` (Vitest completo) e todas as suítes Godot (`test_ui_experience_flows`, `test_godot_mvp`, `test_world_levels`, `test_estate_lots`, `test_visual_polish`, `test_pets`, `test_builder_system`, `test_surface_system`, `test_graphics_rendering`, `test_environment_agent_integration`). _(2026-12-10: tudo verde exceto `test_environment_agent_integration`, que conecta ao backend mas precisa do Hermes rodando para as ações de mundo.)_
- [x] `22` Gerar build completo (`npm run build:godot` + `electron-builder` NSIS) a partir da branch consolidada.
- [x] `23` Validar o instalador com `scripts/release/smoke-desktop.mjs` e `scripts/release/update-test.mjs` (garantindo preservação de banco SQLite, credenciais DPAPI e histórico na atualização).
- [ ] `24` Publicar tag e release final no GitHub (`AI-MANSION-Setup-*.exe`, `.blockmap`, `latest.yml`) e atualizar `CHANGELOG.md` e `docs/Progress/progresso.md`.
