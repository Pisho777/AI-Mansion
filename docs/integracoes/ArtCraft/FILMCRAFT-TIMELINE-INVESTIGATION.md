# FILMCRAFT — INVESTIGAÇÃO TÉCNICA: TIMELINE ESCALÁVEL

**Data:** 2026-11-24  
**Versão FilmCraft:** 0.20.1  
**Ambiente:** Windows 11, CLI + MCP  

---

## 1. ESTRUTURA INTERNA DO ARQUIVO `.fcprj`

### Formato
- **Tipo:** JSON com schema versionado (`schema_version: 17`)
- **Estrutura principal:**
  - `format`: "filmcraft.project"
  - `schema_version`: 17
  - `generator`: "FilmCraft 0.20.1"
  - `project`: objeto contendo `name`, `settings`, `root` (árvore de bins/itens), `items` (dicionário de todos os itens)

### Estrutura do `project.items`
Cada item tem `id` (numérico), `name`, `label` (cor), `kind` (tipo):
- **Sequence**: contém `settings` (width, height, fps, etc.), `video_tracks[]`, `audio_tracks[]`, `markers[]`
- **Media** (imagem/vídeo/áudio): contém `info` (dimensões, duração, codec), `interpret`, `markers`
- **Bin**: container com `children[]` referenciando outros itens

### Tracks (video_tracks / audio_tracks)
Cada track tem:
- `id`, `kind` ("Video"/"Audio"), `name`
- `items[]`: array de clips com `id`, `item` (referência ao media), `name`, `label`, `start`, `duration`, `source_in`, `speed`, `effects[]`
- `transitions[]`, propriedades de mixer, lock, mute, solo, sync_lock

### Duração padrão de still images
- `default_still_duration`: 1270080000000 ticks = 5 segundos (a 254016000000 ticks/segundo)
- Imagens importadas recebem esta duração por padrão

---

## 2. DOCUMENTAÇÃO OFICIAL DO FORMATO

**Status:** **NÃO ENCONTRADA**

- Não há documentação pública oficial do formato `.fcprj`
- O formato é inferido pela engenharia reversa dos arquivos de projeto
- O CLI expõe comandos `project.inspect` e `sequence.inspect` que retornam a estrutura JSON
- O formato usa ticks como unidade de tempo base (254016000000 ticks = 1 segundo)

---

## 3. COMANDOS MCP/CLI PARA MANIPULAÇÃO DE TIMELINE

### Comandos disponíveis (CLI `run` / MCP)

| Comando | Função | Status |
|---------|--------|--------|
| `timeline.place` | Coloca clip(s) em track específico com tempo/duração | ✅ Parcial (bug: não persiste no track) |
| `clip.automateToSequence` | Automatiza colocação sequencial com `stillFrames` | ✅ Parcial (bug: não persiste no track) |
| `source.overwrite` / `source.insert` | Sobrescreve/insere do Source Monitor | ✅ Parcial (bug: não persiste no track) |
| `timeline.move` | Move clips entre tracks/tempos | ✅ Disponível |
| `timeline.delete` / `timeline.trim` | Remove/aparar clips | ✅ Disponível |
| `sequence.applyVideoTransition` | Aplica transição (cross_dissolve, etc.) | ✅ Disponível |
| `clip.automateToSequence` | `stillFrames` controla duração de stills | ✅ Funciona (12s = 360 frames @ 30fps) |

### Bug crítico identificado
**Clips criados via CLI `run` não persistem nas tracks:**
- `timeline.place`, `clip.automateToSequence`, `source.overwrite` retornam IDs de clips criados
- Mas `sequence.inspect` mostra `items: []` em todas as tracks
- Os clips não aparecem em `project.items` nem nos `video_tracks[].items`
- Export resulta em 1 frame (5.5 KB)

### MCP Python vs CLI `run`
- **MCP Python** (v1 test): `sequence.setPlayhead` + `source.overwrite` → **FUNCIONOU** (clips 22-28 no Video 1, export 35s)
- **CLI `run`**: `sequence.setPlayhead` **não existe**, `source.overwrite`/`timeline.place`/`automateToSequence` → **FALHA** (tracks vazias)

---

## 4. ALTERAÇÃO DE DURAÇÃO DE IMAGENS ESTÁTICAS

### Métodos disponíveis
1. **`clip.automateToSequence`** com `stillFrames: n` (frames)
   - Ex: `stillFrames: 360` = 12s @ 30fps
   - Funcionou no teste MCP mas clips não persistem no track

2. **`timeline.place`** com parâmetro `duration`
   - Permite `duration` em ticks/frames/segundos
   - Erro: "no `sourceIn` or `duration` with `items`" (só funciona com `item` único)

3. **`clip.speedDuration`** 
   - Altera velocidade/duração de clips já no timeline
   - Requer clip já no track

4. **`graphics.resetDuration`** 
   - Para graphics/textos: `seconds` padrão 5s

### Configuração global
- `project.settings.default_still_duration`: 1270080000000 ticks (5s)
- Não há comando CLI para alterar esta configuração global

---

## 5. IMPORTAÇÃO/EXPORTAÇÃO EDL, XML, OTIO

### Formatos suportados (CLI)
| Formato | Comando | Status |
|---------|---------|--------|
| **EDL** | `file.exportEdl` / `file.importAaf` (AAF≠EDL) | ✅ Export EDL |
| **XML** | `file.exportFcp7Xml` / `file.exportFcpxml` / `file.exportOtio` | ✅ Export FCP XML, FCPXML, OTIO |
| **AAF** | `file.exportAaf` / `file.importAaf` | ✅ Bidirecional |
| **OMF** | `file.exportOmf` | ✅ Export |
| **OpenTimelineIO** | `file.exportOtio` | ✅ Export |

### Importação
- **AAF**: `file.importAaf` (com `binId?`)
- **EDL/XML/OTIO**: **NÃO HÁ IMPORTAÇÃO** nativa (apenas export)
- **Media Browser**: `mediaBrowser.import` para arquivos de mídia

### OTIO (OpenTimelineIO)
- Export: `file.exportOtio` → gera `.otio` (JSON)
- Import: **Não suportado** nativamente

---

## 6. OPERAÇÕES DE INSERÇÃO, MOVIMENTAÇÃO, EXCLUSÃO, REPOSICIONAMENTO

| Operação | Comando | Parâmetros chave |
|----------|---------|------------------|
| **Inserir clip** | `timeline.place` | `item/items`, `track`, `time`, `duration`, `insert` |
| **Mover clip** | `timeline.move` | `moves: [{clip, track, time}]`, `insert`, `linked` |
| **Excluir clip** | `timeline.delete` | `clips[]`, `ripple` |
| **Aparar (trim)** | `timeline.trim` | `clip`, `edge` (in/out), `mode` (regular/ripple), `delta` |
| **Ripple delete** | `edit.rippleDelete` | `clips[]`, `ripple` |
| **Ripple trim** | `trim.ripplePrevious/Next` | Playhead-based |
| **Rolling edit** | `timeline.roll` | `left`, `right`, `delta` |
| **Slip/Slide** | `timeline.slip` / `timeline.slide` | `clip`, `delta` |
| **Rate stretch** | `timeline.rateStretch` | `clip`, `edge`, `delta` |
| **Razor (cortar)** | `timeline.razor` | `time`, `track`, `clip` |
| **Aplicar transição** | `sequence.applyVideoTransition` | `clip`, `effect` (cross_dissolve), `frames`, `edge`, `align` |
| **Ripple gap** | `sequence.closeGap` | `track`, `time` |

### Observações
- `timeline.place` com `items[]` (array) **não aceita** `duration`/`sourceIn` - só funciona com `item` único
- `clip.automateToSequence` com `placement: "sequentially"` e `stillFrames` funciona para automação em lote
- `overlapFrames: 30` padrão (1s @ 30fps) para transições automáticas

---

## 7. CONSTRUÇÃO DE TIMELINE: ARQUIVOS, API, MEIOS OFICIAIS

### Métodos funcionais
| Método | Funciona? | Observação |
|--------|-----------|------------|
| **MCP Python** (`sequence.setPlayhead` + `source.overwrite`) | ✅ **SIM** | Clips persistem nos tracks, export funciona |
| **CLI `run`** (`source.overwrite`, `timeline.place`, `automateToSequence`) | ❌ **NÃO** | Clips criados mas não persistem nos tracks |
| **Edição direta do `.fcprj` (JSON)** | ✅ Viável | Edição manual do JSON funciona (testado) |
| **Import AAF/EDL/XML** | Parcial | Apenas AAF import; EDL/XML/OTIO só export |

### Recomendação
- **Para automação**: Use **MCP Python** diretamente (não CLI `run`)
- **Para integração externa**: Edite o `.fcprj` JSON diretamente ou use AAF/OTIO export para round-trip com DaVinci/Premiere
- **CLI `run`**: Útil apenas para operações simples (import, export, inspect, create project)

---

## 8. BUGS ENCONTRADOS: LIMITAÇÕES VS ERROS DE OPERAÇÃO

| Item | Classificação | Evidência |
|------|---------------|-----------|
| Clips não persistem nos tracks (CLI `run`) | **BUG** | `timeline.place`/`automateToSequence`/`source.overwrite` criam clips mas `sequence.inspect` mostra `items: []` |
| `sequence.setPlayhead` ausente no CLI | **LIMITAÇÃO** | Existe no MCP Python, não no CLI `run` |
| `timeline.place` com `items[]` não aceita `duration` | **LIMITAÇÃO** | Erro: "no `sourceIn` or `duration` with `items`" |
| `clip.automateToSequence` não persiste clips | **BUG** | Retorna `placed: 6` mas tracks vazias |
| `source.overwrite` não persiste no track | **BUG** | Mesmo comportamento do v2/v3 |
| Still image duração fixa 5s default | **LIMITAÇÃO** | `stillFrames` funciona mas clips não persistem |
| EDL/XML/OTIO import ausente | **LIMITAÇÃO** | Apenas export disponível |

### Conclusão
Os bugs impedem construção de timeline escalável via CLI `run`. O MCP Python funciona mas não expõe `sequence.setPlayhead` no CLI. A edição direta do JSON `.fcprj` é a alternativa mais confiável para automação.

---

## EXPERIMENTOS CONTROLADOS

### Teste 1: 6 clips (MCP Python - v1)
- **Método:** MCP Python `source.overwrite` + `sequence.setPlayhead`
- **Resultado:** ✅ **SUCESSO** - 7 clips no Video 1, export 35s (7.68 MB)

### Teste 2: 15 clips (CLI `run` - `source.overwrite`)
- **Método:** CLI `run` com `source.open` + `source.overwrite`
- **Resultado:** ❌ **FALHA** - 15 clips criados (IDs 33-47), tracks vazias, export 1 frame

### Teste 3: 15 clips (CLI `run` - `clip.automateToSequence`)
- **Método:** CLI `run` com `automateToSequence` + `stillFrames: 360`
- **Resultado:** ❌ **FALHA** - 6 clips criados, tracks vazias, export 1 frame

### Teste 4: 1 clip (CLI `run` - `timeline.place` single)
- **Método:** CLI `run` com `timeline.place` item único + `duration: 360`
- **Resultado:** ❌ **FALHA** - Clip criado (ID 33), track vazia, export 1 frame

---

## RESUMO TÉCNICO

| Capacidade | MCP Python | CLI `run` | Edição JSON |
|------------|------------|-----------|-------------|
| Criar projeto/sequence | ✅ | ✅ | ✅ |
| Importar mídia | ✅ | ✅ | ✅ |
| Colocar clips em tracks | ✅ | ❌ | ✅ (manual) |
| Controlar duração stills | ✅ (`stillFrames`) | ✅ (`stillFrames` mas não persiste) | ✅ |
| Transições | ✅ | ✅ (se clips no track) | ✅ |
| Export MP4 | ✅ | ✅ | ✅ |
| Export EDL/XML/OTIO/AAF | ✅ | ✅ | ✅ |
| Import AAF | ✅ | ✅ | N/A |

**Veredito:** Use **MCP Python** para automação de timeline. **CLI `run` tem bugs críticos** que impedem timeline escalável. Edição direta do JSON `.fcprj` é alternativa confiável.