---
title: "Personagens modulares: um corpo, um esqueleto, peças intercambiáveis"
adr-number: 017
status: proposed
date: 2026-12-22
authors:
  - "Claude (thread de projeto, pedido do Pisho)"
tags:
  - "arquitetura"
  - "godot"
  - "personagens"
related-adrs:
  - "004-art-direction"
  - "010-godot-3d-isometric-parallel"
---

# ADR-017: Personagens modulares

## 1. Contexto e problema

Cada personagem 3D (Hermes, Master, Claude, Antigravity, Codex) é um modelo único, com roupa e cabelo fundidos na malha. Trocar um cabelo exige gerar, riggar e validar outro personagem inteiro. O Pisho pediu um corpo-base padronizado, um esqueleto compartilhado e identidade visual por módulos. O teste principal: trocar cabelos e roupas sem quebrar o rig nem as animações.

## 2. Decisão

1. **Um corpo e um esqueleto.** O corpo é o `chibi_base3.blend`, derivado da malha esculpida à mão pelo Pisho e aprovado por ele. O esqueleto é o `ai-mansion-chibi` 1.1: os mesmos 20 ossos e eixos do rig que os personagens antigos já usam, mais `toes.L/R`. O contrato fica em `rig_contract.json`.
2. **O esqueleto é fechado.** O montador compara nomes, pais e posições de repouso de cada módulo com o contrato e recusa a peça que divergir. Ossos extras só com os prefixos `hair_`, `tail_`, `ear_` e `cloth_`.
3. **Módulos são dados.** `library.json` descreve encaixe, tipo, cores, regiões do corpo que a peça esconde, versão e compatibilidade. Só módulos com `status: approved` aparecem e podem ser vestidos.
4. **Quatro tipos de peça:** `skinned` (deforma com o corpo), `attached` (presa a um encaixe), `physics` (skinned com ossos de mola) e `painted` (pintada na pele, como meia-calça).
5. **Camadas sobre o clipe.** Rosto, gesto, cabeça, roupa e molas são camadas aplicadas depois da animação. Nenhuma peça tem animação própria.
6. **Extensão do que existe.** O personagem modular é um `ChibiModelVisual` comum: o jogo, a pose sentada e o catálogo não ganharam um sistema paralelo. Os personagens antigos continuam iguais, e um personagem só usa peças quando existe um visual salvo para ele ou um `look_preset` no catálogo. O Master é o primeiro a usar esse campo (pedido do Pisho em 2026-12-22).

## 3. Alternativas consideradas

| Alternativa | Por que não |
| --- | --- |
| Gerar cada personagem inteiro por IA (fluxo atual) | Não permite trocar peças, e cada personagem repete rig e validação. |
| Uma malha por combinação | O número de combinações cresce sem limite. |
| Repouso em A (50°) em vez de T | Na medição do ombro o A de 50° ficou um pouco melhor na média ponderada. O T foi mantido porque é o repouso dos personagens e clipes que já existem, e mudar exigiria refazer todos eles. |
| Criação assistida por IA (tópico 8 do pedido) | Rejeitada pelo Pisho em 2026-12-22. Não faz parte do sistema. |

## 4. Consequências

- Uma peça nova funciona em todos os clipes sem trabalho por animação, desde que siga o guia de [produção](../../arte/AI-MANSION-MODULAR-CHARACTERS.md).
- Mudar o esqueleto exige nova versão de rig e decisão do Pisho. Agentes não alteram `rig_contract.json` à mão.
- Os GLBs não vão para o Git (regra do repositório). Quem clona precisa rodar `build_modules.sh`.
- Peças recusadas não derrubam o personagem: ele aparece sem a peça, o motivo é informado e o visual salvo guarda a referência.
