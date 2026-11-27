# FILMCRAFT — FORMATO DO PROJETO `.fcprj`

**Versão analisada:** 0.20.1 (schema_version 17)  
**Data:** 2026-11-24  

---

## VISÃO GERAL

O arquivo `.fcprj` é um **arquivo JSON** com estrutura versionada (`schema_version: 17`). Não é um formato binário proprietário - é JSON legível e editável diretamente.

### Estrutura de Alto Nível

```json
{
  "format": "filmcraft.project",
  "schema_version": 17,
  "generator": "FilmCraft 0.20.1",
  "project": {
    "name": "string",
    "settings": { ... },
    "root": { ... },        // Árvore de bins/itens (hierarquia visual)
    "items": { ... }        // Dicionário ID → Item (todos os objetos)
  }
}
```

---

## ESTRUTURA DETALHADA

### 1. `project.settings`
Configurações globais do projeto:

```json
{
  "renderer": "FilmCraft GPU Acceleration (wgpu)",
  "video_display": "Timecode",
  "audio_display_samples": true,
  "default_still_duration": 1270080000000,      // 5s em ticks
  "default_transition_duration_frames": 24,      // 24 frames = 1s @ 24fps
  "default_audio_transition_duration": 254016000000,
  "ingest": { "enabled": false, "action": "createProxies", ... },
  "title_safe": [20.0, 20.0],
  "action_safe": [10.0, 10.0],
  "capture_format": "DV",
  "scratch": { "captured": null, "videoPreviews": null, ... }
}
```

### 2. `project.root` — Hierarquia Visual (Project Panel)
Árvore que reflete o painel de projeto na UI:

```json
{
  "id": 0,
  "name": "Nome do Projeto",
  "children": [
    { "Item": 7 },                    // Referência à Sequence
    { "Bin": { "id": 14, "name": "Imagens", "children": [ { "Item": 18 }, ... ] } },
    { "Bin": { "id": 15, "name": "Audio", "children": [] } },
    { "Bin": { "id": 16, "name": "Titulos", "children": [] } }
  ]
}
```

- `Item`: referência a um item em `project.items`
- `Bin`: container com `id`, `name`, `children[]`

### 3. `project.items` — Dicionário Principal (ID → Objeto)
Todos os objetos do projeto indexados por ID (string numérica):

```json
{
  "7": { "id": 7, "name": "Main", "label": "Forest", "kind": { "Sequence": { ... } } },
  "14": { "id": 14, "name": "Imagens", "kind": { "Bin": { ... } } },
  "18": { "id": 18, "name": "imagem.jpg", "label": "Lavender", "kind": { "Media": { ... } } }
}
```

#### Tipos de `kind`:

**Sequence:**
```json
{
  "Sequence": {
    "settings": {
      "width": 1920,
      "height": 1080,
      "frame_rate": { "num": 30, "den": 1 },
      "par": [1, 1],
      "sample_rate": 48000,
      "drop_frame": false,
      "display": "Timecode",
      "preset": "1920x1080 30",
      "audio_master": "Stereo",
      "preview_codec": "ProRes 422",
      "max_bit_depth": false,
      "max_render_quality": false,
      "working_space": "Rec. 709",
      "color": { "working": "Rec709", "wide_gamut": false, "auto_tone_map": true }
    },
    "video_tracks": [ ... ],
    "audio_tracks": [ ... ],
    "markers": [],
    "duration": 0,
    "settings": { ... }
  }
}
```

**Media (imagem/vídeo/áudio):**
```json
{
  "Media": {
    "media": { "File": { "path": "D:/path/to/file.jpg" } },
    "info": {
      "name": "imagem.jpg",
      "kind": "Still",
      "duration": 1270080000000,
      "video": { "width": 1920, "height": 1080, "frame_rate": {"num": 30000, "den": 1001}, "par": [1,1], "codec": "JPG", ... },
      "audio_streams": [],
      "container": "Image",
      "start_timecode": null,
      "file_size": 138534
    },
    "interpret": { "frame_rate": null, "par": null, "ignore_alpha": false, "invert_alpha": false },
    "mark_in": null,
    "mark_out": null,
    "markers": [],
    "offline": false,
    "proxy": null,
    "identity": { "size": 138534, "fingerprint": "hash..." }
  }
}
```

**Bin:**
```json
{ "Bin": { "id": 14, "name": "Imagens", "children": [ { "Item": 18 }, ... ] } }
```

### 4. Tracks (video_tracks / audio_tracks)

```json
"video_tracks": [
  {
    "id": 1,
    "kind": "Video",
    "name": "Video 1",
    "items": [
      { "id": 22, "item": 15, "name": "img.jpg", "label": "Lavender", "start": 0, "duration": 1270080000000, "source_in": 0, "speed": 1.0, "reverse": false, "enabled": true, "link": null, "group": null, "effects": [...] }
    ],
    "transitions": [],
    "locked": false, "sync_lock": true, "enabled": true, "muted": false, "solo": false,
    "channels": "Stereo", "volume_db": 0.0, "pan": 0.0,
    "effects": [], "mixer": { ... }
  }
]
```

**Clip item na track:**
```json
{
  "id": 22,                          // ID único do clip na timeline
  "item": 15,                        // Referência ao item Media no project.items
  "name": "imagem.jpg",
  "label": "Lavender",
  "start": 0,                        // Ticks absolutos na timeline
  "duration": 1270080000000,         // Duração em ticks
  "source_in": 0,                    // In-point no source
  "speed": 1.0,
  "reverse": false,
  "enabled": true,
  "link": null,
  "group": null,
  "effects": [ { "effect": "motion", "enabled": true, "params": { ... } } ]
}
```

---

## UNIDADES DE TEMPO

- **Base:** 254.016.000.000 ticks = 1 segundo
- **Default still duration:** 1.270.080.000.000 ticks = 5 segundos
- **Frame rate:** 30 fps = 8.467.200.000 ticks/frame
- **Exemplo:** 12 segundos = 360 frames = 3.048.192.000.000 ticks

---

## EDIÇÃO DIRETA DO JSON (WORKFLOW RECOMENDADO)

Como o CLI `run` tem bugs na persistência de clips nos tracks, a **edição direta do JSON `.fcprj`** é o método mais confiável para automação.

### Workflow recomendado:
1. Criar projeto base via CLI (`file.newProject`, `file.newSequence`, `sequence.addTracks`, `file.newBin`, `file.import`)
2. Ler `.fcprj` → modificar `project.items` e `video_tracks[].items` diretamente
3. Salvar JSON → Exportar via CLI `export`

### Exemplo: Adicionar clip ao track Video 1

```python
import json

with open("projeto.fcprj", "r") as f:
    data = json.load(f)

# 1. Adicionar clip ao video_tracks[0].items
clip_id = max(int(k) for k in data["project"]["items"].keys()) + 1
clip = {
    "id": clip_id,
    "item": 18,  # ID do media item
    "name": "imagem.jpg",
    "label": "Lavender",
    "start": 0,
    "duration": 3048192000000,  # 12s = 360 frames * 8467200000 ticks
    "source_in": 0,
    "speed": 1.0,
    "reverse": False,
    "enabled": True,
    "link": None,
    "group": None,
    "effects": [{"effect": "motion", "enabled": True, "params": {...}}]
}
data["project"]["items"][str(clip_id)] = {"id": clip_id, "name": "...", "label": "...", "kind": {"Clip": {...}}}
data["project"]["items"]["7"]["kind"]["Sequence"]["video_tracks"][0]["items"].append({
    "id": clip_id, "item": 18, "name": "...", "label": "Lavender",
    "start": 0, "duration": 3048192000000, "source_in": 0, "speed": 1.0,
    "reverse": False, "enabled": True, "link": None, "group": None, "effects": [...]
})

with open("projeto.fcprj", "w") as f:
    json.dump(data, f, indent=2)
```

---

## COMPATIBILIDADE E LIMITAÇÕES

| Aspecto | Status |
|---------|--------|
| Leitura/escrita JSON | ✅ Total |
| Schema versioning | `schema_version: 17` |
| Backward compatibility | Desconhecido (sem docs) |
| Extensibilidade | Via campos extras no JSON |
| Validação | FilmCraft valida ao abrir |

---

## EXEMPLO MÍNIMO VÁLIDO

```json
{
  "format": "filmcraft.project",
  "schema_version": 17,
  "generator": "FilmCraft 0.20.1",
  "project": {
    "name": "Teste",
    "settings": { "default_still_duration": 1270080000000 },
    "root": { "id": 0, "name": "Teste", "children": [ { "Item": 1 } ] },
    "items": {
      "1": { "id": 1, "name": "Main", "label": "Forest", "kind": { "Sequence": { "settings": { "width": 1920, "height": 1080, "frame_rate": {"num": 30, "den": 1}, "sample_rate": 48000 }, "video_tracks": [{ "id": 1, "kind": "Video", "name": "V1", "items": [], "transitions": [] }], "audio_tracks": [{ "id": 2, "kind": "Audio", "name": "A1", "items": [] }] } } }
    }
  }
}
```