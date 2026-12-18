# Relatório de Otimização de Desempenho (`PERF-001`)

| Campo | Valor |
| --- | --- |
| Data | 2026-12-18 |
| Agente | Claude — papel C (correções) |
| Branch | `claude/upbeat-faraday-786ebc` |
| Base | `a0d062b` |
| Diagnóstico | ver `performance-profiling-report.md` |

Regra seguida: nenhuma redução de qualidade visual, nenhuma remoção de vegetação, NPCs, vento ou sombras, nenhuma mudança de resolução. Cada correção mantém o mesmo resultado visível (verificado por testes de equivalência) e só remove trabalho repetido ou desnecessário.

## 1. Correções

### C1. Planejamento das Maids (`godot/scripts/bots/maid_autonomous_life.gd`)

Antes: cada escolha de atividade resolvia todos os ~35 assentos (NavMesh, caminhos de fuga, testes físicos) e fazia buscas recursivas na árvore. ~10,3 ms em um tick de física.

Depois:

- Assentos são listados de forma barata e **resolvidos só quando sorteados** (`needs_resolve`), no `_try_start_activity`. A regra de exclusão é a mesma de antes (`resolve_safe_seat_stand_point` sem ponto seguro → assento não é usado).
- No máximo 3 resoluções de assento por passada (`MAX_SEAT_RESOLVES_PER_PASS`) e no máximo 4 caminhos de fuga testados ao planejar (`MAX_ESCAPE_PATHS_WHEN_PLANNING`); ao levantar da cadeira continua sem limite, para não prender a Maid.
- Orçamento de 2,5 ms por passada (`PLAN_BUDGET_USEC`): se estourar, a Maid tenta de novo no próximo tick.
- Só um planejador por tick de física entre todas as Maids (`_plan_physics_frame`), para que duas Maids não somem picos no mesmo quadro.
- Cache estático da raiz `MansionEstate` e dos pontos de interesse (antes: `find_child` recursivo a cada passada).
- Foto das posições ocupadas tirada uma vez por passada (`_capture_occupancy_snapshot`), em vez de percorrer os grupos de atores para cada candidato.

Medido (`godot/tests/test_perf_equivalence.gd`, headless, 30 passadas): mediana 0,95–1,22 ms, p90 1,28–1,81 ms, pior 1,41–3,36 ms (antes ~10,3 ms em toda passada). As Maids continuam escolhendo atividade em 29/30 passadas, inclusive sentar (11–17 assentos por rodada).

### C2. Paredes inteligentes (`godot/scripts/smart_wall_system.gd`)

- AABB de cada peça em cache (`_piece_aabb`), invalidado em `invalidate_piece_aabbs()` / `clear()`.
- Peças agrupadas por nível com AABB da união (`_level_groups`): a linha de visão pula níveis escondidos e grupos que o segmento não cruza.
- Por andar, "corridas" de parede pré-calculadas com caixas XZ compactas (`_storey_cache`/`_build_runs`), usadas no caminho rápido dos cortes frontais.
- `_set_cut` retorna cedo quando a peça já está no estado pedido; só peças rebaixadas fora do andar ativo são restauradas.

Equivalência: 1056 combinações de andar/rotação/foco comparadas com o caminho original → 0 diferenças; linha de visão agrupada == varredura simples em 54 pontos. Durante o A/B, um erro meu nessa parte (cópia de `PackedFloat32Array` dentro de `Dictionary`, que fazia as paredes não cortarem) foi detectado pela diferença de draw calls e corrigido antes destas medições; o hash dos nomes cortados ficou idêntico ao original em 5 pontos de foco.

Medido: atualização completa 1,98 ms → 0,39 ms; linha de visão 0,57 → ~0,06 ms por chamada.

### C3. `godot/scripts/main.gd`

- Iluminação dia/noite reaplicada no máximo a cada 33 ms ou quando a hora pula mais de 0,05 h (3 min do jogo). O relógio continua avançando todo quadro; a 33 ms a variação de luz entre aplicações é imperceptível.
- `_save_state()` não regrava o arquivo se o JSON for igual ao último salvo e o arquivo existir.
- Áudio ambiente só é trocado quando o ambiente (jardim/interior) ou o "ligado" muda, ou se o player parou.

### C4. Placas de nome (`godot/scripts/ui/world_nameplates.gd`)

`Plate.apply()` retorna cedo quando recebe o mesmo dicionário (`is_same`) e o mesmo nível de detalhe; antes reaplicava textos e estilos todo quadro.

## 2. Resultado medido

A comparação entre sessões diferentes é ruidosa (até 70% de variação no render CPU sem mudança de código). Por isso a evidência é **A/B intercalado**: código original (A, `HEAD`) e corrigido (B) alternados na mesma sessão, mesmos cenários, mediana das rodadas. Draw calls e primitivas iguais em A e B (mesma imagem).

### 2.1 VSync ligado, monitor 240 Hz (condição do usuário) — 2 rodadas × 10 s

| Cenário | FPS médio A → B | 1% low A → B | 0,1% low A → B | Pior quadro (ms) A → B | p99 (ms) A → B | Scripts (ms) A → B |
| --- | --- | --- | --- | --- | --- | --- |
| s1 vazio | 239,8 → 240,0 | 155 → 158 | 142 → 144 | 7,8 → 7,2 | 6,1 → 6,1 | 0,67 → 0,41 |
| s2 mansão | 231,8 → 236,9 | 130 → 136 | 114 → 127 | 9,5 → 8,2 | 7,1 → 7,1 | 0,64 → 0,56 |
| s3 mansão + NPCs | 206,1 → 230,8 | 88 → 131 | 49 → 117 | **23,3 → 8,9** | 9,0 → 7,2 | 0,94 → 0,76 |
| s4 gramado + vento | 205,6 → 220,0 | 81 → 130 | 48 → 117 | **23,6 → 9,0** | 8,6 → 7,1 | 0,93 → 0,81 |
| s5 câmera em movimento | 172,3 → 203,1 | 61 → 95 | 43 → 73 | 24,4 → 14,5 | 12,5 → 9,1 | 1,79 → 0,98 |
| s6 rotação + andares | 187,6 → 206,4 | 66 → 99 | 53 → 67 | 19,2 → 16,1 | 10,8 → 8,2 | 0,98 → 0,76 |
| s7 completo | 144,2 → 161,4 | 55 → 81 | 43 → 60 | 23,7 → 18,6 | 13,9 → 10,4 | 1,48 → 0,92 |

Física por quadro caiu 31–42% (s3–s7). Render CPU e GPU ficaram iguais ou menores.

### 2.2 VSync desligado — 3 rodadas × 8 s

| Cenário | FPS médio A → B | 1% low A → B | 0,1% low A → B | Pior quadro (ms) A → B |
| --- | --- | --- | --- | --- |
| s2 mansão | 274 → 282 | 162 → 164 | 123 → 142 | 8,8 → 7,5 |
| s3 mansão + NPCs | 208 → 226 | 85 → 135 | 53 → 126 | **20,0 → 8,0** |
| s4 gramado + vento | 213 → 191 (ruído, ver nota) | 85 → 121 | 47 → 107 | **24,1 → 9,4** |
| s5 câmera em movimento | 198 → 224 | 78 → 109 | 50 → 93 | 20,3 → 11,1 |
| s6 rotação + andares | 214 → 183 (ruído, ver nota) | 74 → 89 | 53 → 67 | 19,4 → 15,3 |
| s7 completo | 138 → 134 (ruído) | 55 → 70 | 46 → 56 | 23,0 → 18,3 |

Nota: sem VSync o FPS médio varia muito entre rodadas do mesmo código (ex.: s6 B = 174, 183 e 221). Os percentis baixos e o pior quadro melhoraram em todas as rodadas; a média em s4/s6/s7 está dentro do ruído. Com VSync ligado (2.1), a média melhorou em todos os cenários.

### 2.3 Resumo

- **Causa real das quedas:** picos de CPU na thread principal, principalmente o planejamento das Maids (~10 ms em um tick) e a atualização completa das paredes inteligentes (~2 ms a cada movimento de câmera). A GPU nunca passou de ~3,3 ms.
- **Ganho:** pior quadro −40% a −62% nos cenários com NPCs, gramado e câmera; 0,1% low 1,7× a 2,4×; 1% low +46% a +61%; scripts por quadro −12% a −45%. Com VSync a 240 Hz, o cenário completo foi de 144 para 161 FPS médios e de 43 para 60 FPS no 0,1% low.
- O jogo ainda não segura 240 FPS cravados com câmera em movimento: o custo restante é o render CPU (1,6–3,2 ms, com as sombras do sol como maior parcela) mais animações. Reduzir isso exigiria mexer em qualidade (sombras) ou trocar o modelo de threads de render, o que ficou fora do escopo.

## 3. Commits

Ver `docs/Progress/progresso.md` §84 (integrado na release 1.5.4).
