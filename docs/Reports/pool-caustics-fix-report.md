# Relatório — Efeito "chicote" nos reflexos da piscina (`WATER-CAUSTICS-01`)

Data: 2026-12-19 · Agente: Claude, a pedido do Bruno · Branch local: `claude/exciting-hawking-3e1f33` (base `98ce7da`, 1.5.5) · Sem push

## Problema original
Com o tempo de jogo, os reflexos (cáusticas) passavam a chicotear, cada vez mais forte.

## Causa
O shader calculava `tempo_total * velocidade(vento)`. Quando o vento mudava um pouco, a fase inteira mudava na proporção do tempo já jogado. As ondulações tinham o mesmo erro: `direção_do_vento * tempo`.

## Solução
- `WorldWind` soma a fase quadro a quadro (`fase += ritmo_de_agora * dt`) e o shader só lê a soma (`water_phase`, `water_drift`).
- O vento altera o ritmo de 0,90 até no máximo 1,45, com entrada e saída graduais.
- A distorção das linhas tem um teto (`WB_MAX_WARP`, 0,30).
- Os relógios voltam ao início sem emenda visível, porque todas as frequências completam voltas inteiras no período. A precisão não se perde em sessões longas.

## Arquivos alterados
`godot/shaders/water_common.gdshaderinc`, `water_body.gdshader`, `water_body_lite.gdshader`, `godot/scripts/world/world_wind.gd`, `godot/project.godot` (dois parâmetros globais).

## Testes e evidências
Maior avanço da fase em um único quadro (`test_ambient_audio_water_clock.gd`):

| Tempo de jogo | Antes, brisa | Antes, vento forte | Agora, brisa | Agora, vento forte |
| --- | --- | --- | --- | --- |
| 30 s | 0,034 | 0,59 | 0,016 | 0,023 |
| 30 min | 0,77 | 33,2 | 0,017 | 0,024 |
| 4 h | 6,2 | 265 | 0,016 | 0,023 |

Na imagem real (`capture_movement_pool.gd --only=water`), a mudança média entre quadros próximos subia de 0,0010 para 0,0038 entre 30 s e 30 min na versão anterior. Agora fica em 0,0008 nos dois casos. Os tempos longos foram simulados avançando o relógio do vento, não com 30 minutos reais de espera.

## Problemas remanescentes
Nenhum conhecido.

## Desempenho
GPU na piscina, 1600x900: 2,6 ms antes e 2,5 a 2,7 ms agora (dentro da variação).
