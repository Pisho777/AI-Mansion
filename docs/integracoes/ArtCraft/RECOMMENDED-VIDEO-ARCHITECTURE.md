# RECOMMENDED VIDEO ARCHITECTURE — AI MANSION

**Data:** 2026-11-24  
**Baseado em:** Investigação técnica FilmCraft 0.20.1, FFmpeg, DaVinci Resolve, Premiere Pro  

---

## RESUMO EXECUTIVO

| Componente | Papel | Justificativa |
|------------|-------|---------------|
| **FilmCraft (MCP Python)** | Automação de timeline, motion graphics, assets | API programática, motion graphics templates, round-trip AAF |
| **FFmpeg** | Finalização, entrega, contingência | Determinístico, controle total, legendas, loudness, batch |
| **DaVinci Resolve** | Color grading, audio mix, VFX | Profissional, Fairlight, GPU accelerated |
| **AAF** | Interchange formato | Único bidirecional nativo FilmCraft ↔ DaVinci/Premiere |

---

## ARQUITETURA RECOMENDADA

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         AI MANSION VIDEO PIPELINE                            │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌──────────────┐     ┌──────────────┐     ┌──────────────┐                │
│  │   INPUT      │     │  AUTOMATION  │     │  REFINEMENT  │                │
│  │              │     │              │     │              │                │
│  │ • Roteiro    │────▶│ • FilmCraft  │────▶│ • DaVinci    │                │
│  │ • Assets     │     │   (MCP Py)   │     │   Resolve    │                │
│  │ • Audio      │     │ • timeline   │     │   (Color,    │                │
│  │ • Legendas   │     │   place,     │     │    Fairlight,│                │
│  │ • Config     │     │   automate,  │     │    VFX)      │                │
│  │              │     │   graphics   │     │              │                │
│  └──────────────┘     └──────┬───────┘     └──────┬───────┘                │
│                              │                    │                        │
│                              ▼                    ▼                        │
│                     ┌─────────────────────────────────────┐               │
│                     │         EXPORT / DELIVERY            │               │
│                     │                                      │               │
│                     │  ┌─────────┐  ┌─────────┐           │               │
│                     │  │FilmCraft│  │ FFmpeg  │           │               │
│                     │  │ Export  │  │ Final   │           │               │
│                     │  │(YouTube │  │ (loud-  │           │               │
│                     │  │ preset) │  │ ness,   │           │               │
│                     │  │         │  │ legendas,│           │               │
│                     │  │         │  │ HLS/DASH)│           │               │
│                     │  └────┬────┘  └────┬────┘           │               │
│                     │       │           │                │               │
│                     │       ▼           ▼                │               │
│                     │  ┌─────────────────────────┐       │               │
│                     │  │     ENTREGA FINAL        │       │               │
│                     │  │  • MP4 1080p30 H.264     │       │               │
│                     │  │  • Loudness -14 LUFS     │       │               │
│                     │  │  • Legendas SRT/VTT      │       │               │
│                     │  │  • Thumbnails            │       │               │
│                     │  │  • HLS/DASH (opcional)   │       │               │
│                     │  └─────────────────────────┘       │               │
│                     └─────────────────────────────────────┘               │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## DETALHAMENTO POR CAMADA

### 1. CAMADA DE INPUT (Preparação)

**Responsabilidades:**
- Pesquisa e roteiro (Markdown estruturado)
- Download e organização de assets (imagens, áudio, fontes)
- Geração de arquivo de configuração JSON para automação

**Ferramentas:** Python (requests, Pillow), Markdown, JSON Schema

**Output:** `config.json` + pasta `assets/`

```json
{
  "project": { "name": "string", "width": 1920, "height": 1080, "fps": 30 },
  "assets": {
    "images": [{"path": "...", "duration": 12, "transition": "crossfade", "kenburns": true}],
    "audio": {"music": "...", "narration": "...", "sfx": [...]},
    "text": [{"time": 5, "text": "Título", "style": "lower_third", "duration": 5}],
    "subtitles": "path/to/subtitles.srt"
  },
  "export": { "preset": "YouTube 1080p Full HD", "loudness": -14 }
}
```

---

### 2. CAMADA DE AUTOMAÇÃO (FilmCraft MCP Python)

**Por que MCP Python (não CLI `run`):**
- `sequence.setPlayhead` funciona (ausente no CLI)
- `source.overwrite` + `sequence.setPlayhead` persistem clips nos tracks
- Controle programático total sem bugs do CLI `run`

**Operações principais:**

```python
# 1. Setup
mcp.call("file.newProject", {"name": "Projeto"})
mcp.call("file.newSequence", {"name": "Main", "width": 1920, "height": 1080, "fps": 30})
mcp.call("sequence.addTracks", {"video": 3, "audio": 3})
mcp.call("file.newBin", {"name": "Imagens"})
mcp.call("file.newBin", {"name": "Audio"})
mcp.call("file.newBin", {"name": "Titulos"})

# 2. Import assets
mcp.call("media_import", {"paths": image_paths, "bin": 14})

# 3. Build timeline (opção A: automateToSequence)
mcp.call("clip.automateToSequence", {
    "items": item_ids,
    "placement": "sequentially",
    "method": "overwrite",
    "stillFrames": 360,  # 12s @ 30fps
    "overlapFrames": 45,  # 1.5s crossfade
    "videoTransition": True
})

# 3b. Ou timeline.place para controle granular
for i, item_id in enumerate(item_ids):
    mcp.call("timeline.place", {
        "item": item_id,
        "track": "V1",
        "time": i * 10.5,  # 12s - 1.5s overlap
        "duration": 360,   # 12s = 360 frames @ 30fps
        "insert": False
    })

# 4. Transições
for clip_id in clip_ids[1:]:
    mcp.call("sequence.applyVideoTransition", {
        "clip": clip_id, "effect": "cross_dissolve", "frames": 45, "edge": "in", "align": "center"
    })

# 5. Textos/Graphics
mcp.call("graphics.newText", {
    "text": "Título", "position": [960, 900], "size": 80,
    "font": "Montserrat Bold", "fill_color": "#FFD700",
    "track": 2, "time": 0, "seconds": 5
})

# 5. Ken Burns (motion effect)
for clip_id in clip_ids:
    mcp.call("effects.apply", {
        "clip": clip_id, "effect": "motion",
        "params": {"scale": {"value": {"Float": 115.0}}, "position": {"value": {"Vec2": {"x": 960, "y": 540}}}}
    })
    # Keyframes para zoom animado
    mcp.call("effects.setParam", {"clip": clip_id, "effect": "motion", "param": "scale", "value": {"Float": 100.0}, "time": 0, "keyframe": True})
    mcp.call("effects.setParam", {"clip": clip_id, "effect": "motion", "param": "scale", "value": {"Float": 115.0}, "time": 3048192000000, "keyframe": True})

# 6. Save
mcp.call("file.save", {"path": "projeto.fcprj"})
```

**Output:** `projeto.fcprj` (pronto para export ou round-trip)

---

### 3. CAMADA DE REFINAMENTO (DaVinci Resolve - Opcional)

**Quando usar:**
- Color grading profissional (LUTs, curves, HDR)
- Audio mix avançado (Fairlight: ducking, EQ, compression, surround)
- VFX/Fusion (compositing, tracking, rotoscoping)
- Delivery master (ProRes, DNxHR, IMF)

**Round-trip workflow:**
```
FilmCraft (.fcprj) 
    → Export AAF (file.exportAaf) 
    → DaVinci Resolve (Import AAF)
        → Color Grade (Node graph)
        → Fairlight Mix (Ducking, EQ, Loudness -14 LUFS)
        → VFX/Fusion (se necessário)
    → Export AAF → FilmCraft (file.importAaf)
    → Final export delivery
```

**Formatos de interchange:**
| Etapa | Formato | Comando |
|-------|---------|---------|
| FilmCraft → DaVinci | AAF | `file.exportAaf` |
| DaVinci → FilmCraft | AAF | `file.importAaf` |
| FilmCraft → Premiere | AAF / FCP 7 XML | `file.exportAaf` / `file.exportFcp7Xml` |
| FilmCraft → Blender/DaVinci (one-way) | OTIO | `file.exportOtio` |

---

### 4. CAMADA DE EXPORT / DELIVERY

#### Opção A: FilmCraft Export Direto (Entrega Simples)
```bash
filmcraft-cli.exe --project projeto.fcprj export saida.mp4 --preset "YouTube 1080p Full HD"
```
- Presets: YouTube 1080p/4K, Vimeo, High Quality, ProRes, DNxHR
- GPU encoding (NVENC/AMD/Intel QuickSync) automático
- **Limitação:** Sem loudness normalization, sem legendas burn-in

#### Opção B: FFmpeg Finalização (Entrega Profissional)
```bash
# Pipeline completo FFmpeg
ffmpeg -i projeto_export.mp4 \
  -af "loudnorm=I=-14:TP=-1:LRA=11" \
  -vf "subtitles=legendas.srt:force_style='Fontsize=24,PrimaryColour=&HFFFFFF'" \
  -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -ar 48000 \
  -movflags +faststart \
  entrega_final.mp4
```

**Vantagens FFmpeg finalização:**
- Loudness normalization EBU R128 / ATSC A/85 (-14 LUFS YouTube)
- Legendas burn-in (SRT/VTT/ASS) com estilo customizado
- Multi-bitrate ladder (HLS/DASH) para streaming adaptativo
- Thumbnails automáticos (`-ss -vframes`)
- Multi-pass encoding (2-pass VBR) para qualidade máxima
- Controle total de bitrate, GOP, profile, level

---

### 5. CAMADA DE ENTREGA FINAL

**Checklist de entrega YouTube:**
- [ ] MP4, H.264 High Profile, Level 4.1
- [ ] 1920×1080, 30fps (ou 24fps cinematográfico)
- [ ] Loudness -14 LUFS (EBU R128)
- [ ] Legendas SRT/VTT (burn-in ou sidecar)
- [ ] Thumbnail 1280×720 (JPG, <2MB)
- [ ] Metadados: título, descrição, tags, categoria
- [ ] HLS/DASH manifest (se streaming adaptativo)

**Formatos de entrega por plataforma:**
| Plataforma | Video | Audio | Legendas | Loudness |
|------------|-------|-------|----------|----------|
| YouTube | H.264 1080p30, CRF 20 | AAC 192k | SRT sidecar + burn-in opcional | -14 LUFS |
| Instagram Reels | H.264 1080×1920, 30fps | AAC 128k | Burn-in obrigatório | -14 LUFS |
| TikTok | H.264 1080×1920, 30fps | AAC 128k | Burn-in obrigatório | -14 LUFS |
| Vimeo | H.264/ProRes 1080p | AAC 320k | SRT sidecar | -14 LUFS |
| Streaming (HLS) | H.264 multi-bitrate | AAC 128k | WebVTT | -14 LUFS |

---

## IMPLEMENTAÇÃO — CÓDIGO BASE

### Estrutura de pastas recomendada
```
ai_mansion_video/
├── config/              # configs JSON por projeto
├── assets/              # imagens, áudio, fontes, legendas
├── scripts/
│   ├── automate_filmcraft.py    # MCP Python automation
│   ├── ffmpeg_finalize.py       # FFmpeg finalização
│   ├── davinci_roundtrip.py     # AAF round-trip helper
│   └── deliver.py               # Upload YouTube, thumbnails
├── projects/            # .fcprj files por projeto
├── exports/             # MP4 finais
└── logs/                # Logs de automação
```

### Exemplo: `automate_filmcraft.py` (esqueleto)
```python
#!/usr/bin/env python3
import json, subprocess, sys
from pathlib import Path

class FilmCraftAutomation:
    def __init__(self, project_path):
        self.project_path = Path(project_path)
        self.proc = subprocess.Popen(
            ['filmcraft-cli.exe', 'mcp'],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, text=True, bufsize=1
        )
    
    def send(self, msg):
        self.proc.stdin.write(json.dumps(msg) + '\n')
        self.proc.stdin.flush()
    
    def recv(self):
        line = self.proc.stdout.readline()
        return json.loads(line) if line else None
    
    def create_project(self, config):
        # ... implementar sequência completa
        pass
    
    def build_timeline(self, assets):
        # timeline.place ou clip.automateToSequence
        pass
    
    def add_graphics(self, texts):
        # graphics.newText, graphics.setText
        pass
    
    def save_and_export(self, output_path, preset="YouTube 1080p Full HD"):
        # save → CLI export
        pass
```

---

## DECISÕES DE ARQUITETURA — RESUMO

| Decisão | Escolha | Rationale |
|---------|---------|-----------|
| **Automação primária** | FilmCraft MCP Python | API completa, sem bugs do CLI `run` |
| **Formato de projeto** | `.fcprj` JSON editável | Legível, versionável, contornável bugs CLI |
| **Interchange** | AAF (bidirecional) | Único formato round-trip nativo |
| **Refinamento** | DaVinci Resolve (AAF) | Color/Fairlight/VFX profissionais |
| **Finalização** | FFmpeg | Determinístico, loudness, legendas, HLS |
| **Entrega** | FFmpeg + YouTube API | Controle total de entrega |

---

## PRÓXIMOS PASSOS (Roadmap)

| Fase | Atividade | Estimativa |
|------|-----------|------------|
| **Fase 1** | Implementar `automate_filmcraft.py` completo | 1 semana |
| **Fase 2** | Testar round-trip AAF FilmCraft ↔ DaVinci | 3 dias |
| **Fase 3** | Implementar `ffmpeg_finalize.py` (loudness, legendas, HLS) | 3 dias |
| **Fase 4** | Pipeline end-to-end teste (roteiro → entrega) | 2 dias |
| **Fase 5** | Documentação + templates de projeto | 2 dias |
| **Fase 6** | Produção piloto (Turma da Mônica Jovem v2) | 1 semana |

---

## RISCOS E MITIGAÇÕES

| Risco | Probabilidade | Impacto | Mitigação |
|-------|---------------|---------|-----------|
| Bugs FilmCraft MCP não corrigidos | Alta | Alto | Fallback: edição direta JSON `.fcprj` |
| AAF round-trip perde efeitos | Média | Médio | Validar com projeto teste antes de produção |
| FFmpeg complexidade filtergraph | Baixa | Baixo | Templates de filtergraph pré-testados |
| Mudança schema `.fcprj` | Baixa | Alto | Versionar schema, testes de regressão |
| DaVinci licença (Studio) | Média | Médio | Free version cobre 95% necessidades |

---

## APÊNDICE — COMANDOS CHAVE REFERÊNCIA

### FilmCraft MCP (Python)
```python
# Timeline build
mcp.call("clip.automateToSequence", {"items": ids, "placement": "sequentially", "stillFrames": 360, "overlapFrames": 45})
mcp.call("timeline.place", {"item": id, "track": "V1", "time": 0, "duration": 360})
mcp.call("sequence.applyVideoTransition", {"clip": id, "effect": "cross_dissolve", "frames": 45})

# Graphics
mcp.call("graphics.newText", {"text": "...", "position": [x,y], "size": 80, "track": 2})
mcp.call("graphics.set", {"clip": id, "props": {"fill_color": "#FFD700"}})

# Effects
mcp.call("effects.apply", {"clip": id, "effect": "motion"})
mcp.call("effects.setParam", {"clip": id, "effect": "motion", "param": "scale", "value": {"Float": 115}, "keyframe": True})

# Export
mcp.call("file.save", {"path": "projeto.fcprj"})
```

### FFmpeg Finalização
```bash
# Loudness + Legendas + Thumbnail
ffmpeg -i in.mp4 -af loudnorm=I=-14:TP=-1:LRA=11 \
  -vf "subtitles=leg.srt:force_style='Fontsize=24'" \
  -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -movflags +faststart out.mp4

# Thumbnail
ffmpeg -ss 5 -i in.mp4 -vframes 1 -q:v 2 thumb.jpg

# HLS ladder
ffmpeg -i in.mp4 -filter_complex "[v:0]split=3[v1][v2][v3];[v1]scale=1920:1080[v1o];[v2]scale=1280:720[v2o];[v3]scale=854:480[v3o]" \
  -map "[v1o]" -c:v:0 libx264 -b:v:0 5M -map "[v2o]" -c:v:1 libx264 -b:v:1 2.5M -map "[v3o]" -c:v:2 libx264 -b:v:2 1M \
  -map a:0 -c:a aac -b:a 128k -f hls -hls_time 10 -hls_playlist_type vod -master_pl_name master.m3u8 out_%v.m3u8
```

---

**Fim do documento — Arquitetura aprovada para implementação.**