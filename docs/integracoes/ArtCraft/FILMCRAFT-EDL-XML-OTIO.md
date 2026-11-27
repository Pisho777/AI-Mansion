# FILMCRAFT — SUPORTE EDL, XML, OTIO, AAF

**Versão:** 0.20.1  
**Data:** 2026-11-24  

---

## RESUMO DE CAPACIDADES

| Formato | Export | Import | Observações |
|---------|--------|--------|-------------|
| **EDL (CMX 3600)** | ✅ `file.exportEdl` | ❌ | Export only |
| **FCP 7 XML** | ✅ `file.exportFcp7Xml` | ❌ | Legacy FCP 7 format |
| **FCPXML (Final Cut Pro X)** | ✅ `file.exportFcpxml` | ❌ | Apple FCPXML format |
| **OpenTimelineIO (OTIO)** | ✅ `file.exportOtio` | ❌ | Formato aberto, JSON-based |
| **AAF (Advanced Authoring Format)** | ✅ `file.exportAaf` | ✅ `file.importAaf` | **Bidirecional** |
| **OMF** | ✅ `file.exportOmf` | ❌ | Audio only |
| **XML genérico** | ✅ `file.exportInterchange` (format=xml) | ❌ | Genérico |

---

## DETALHAMENTO POR FORMATO

### 1. EDL (CMX 3600)
**Comando:** `file.exportEdl { "path": "string" }`
- Exporta apenas a sequence ativa
- Formato CMX 3600 padrão da indústria
- Suporta: cortes, transições (dissolve), timecodes
- **Limitação:** Apenas 1 track de vídeo, áudio simplificado

### 2. Final Cut Pro 7 XML
**Comando:** `file.exportFcp7Xml { "path": "string" }`
- Formato legado FCP 7 (XML)
- Compatível com: FCP 7, Premiere Pro (import), DaVinci Resolve (import)
- Suporta: múltiplas tracks, transições, efeitos básicos, timecodes

### 3. FCPXML (Final Cut Pro X)
**Comando:** `file.exportFcpxml { "path": "string" }`
- Formato nativo Final Cut Pro X (10.4+)
- Baseado em XML com estrutura de objetos
- Melhor suporte a: roles, auditions, compound clips, effects

### 4. OpenTimelineIO (OTIO)
**Comando:** `file.exportOtio { "path": "string" }`
- **Formato aberto** mantido pela Academy Software Foundation (ASWF)
- Baseado em JSON, schema versionado
- **Interoperabilidade máxima:** Suportado por:
  - DaVinci Resolve (via plugin)
  - Premiere Pro (via plugin/extensão)
  - Blender (via addon)
  - Nuke, Hiero, Flame, RV, etc.
  - Python API nativa (`pip install opentimelineio`)

**Exemplo de estrutura OTIO:**
```json
{
  "OTIO_SCHEMA": "Timeline.1",
  "name": "Main",
  "global_start_time": 0,
  "duration": 108000,
  "tracks": [
    { "name": "Video 1", "kind": "Video", "children": [ { "clip_name": "img1", "media_reference": {...}, "source_range": {...}, "duration": 3600 } ] }
  ]
}
```

### 5. AAF (Advanced Authoring Format)
**Comando:** 
- Export: `file.exportAaf { "path": "string", "sequence": id?, "mixdownVideo": bool?, "mixdownFormat": "mov|mxf"?, ... }`
- Import: `file.importAaf { "path": "string", "bin": binId? }`

**Único formato bidirecional nativo.**
- Padrão da indústria (AVID, Avid Media Composer, Pro Tools)
- Suporte completo: tracks, clips, transições, efeitos, metadados, audio mixdown
- **Recomendado para round-trip** com DaVinci Resolve, Premiere, Avid Media Composer

### 6. OMF (Open Media Framework)
**Comando:** `file.exportOmf { "path": "string", "sequence": id?, "title": "string?", "audio": "embedded|separate"?, ... }`
- Apenas áudio
- Compatível com Pro Tools, Nuendo, Logic

### 7. Interchange Genérico
**Comando:** `file.exportInterchange { "format": "edl|xml|fcpxml|otio|aaf|omf"=xml, "path": "string", "sequence": id? }`
- Wrapper unificado para todos os formatos acima

---

## IMPORTAÇÃO — FORMATOS SUPORTADOS

| Formato | Comando | Status |
|---------|---------|--------|
| **AAF** | `file.importAaf { "path": "string", "bin": binId? }` | ✅ **Único formato de timeline importável** |
| **EDL** | ❌ | Não suportado |
| **FCP XML / FCPXML** | ❌ | Não suportado |
| **OTIO** | ❌ | Não suportado (apenas export) |
| **EDL/XML genérico** | ❌ | Não suportado |

### Implicação crítica
**Round-trip completo só é possível via AAF.**
- FilmCraft → AAF → DaVinci/Premiere/Avid → AAF → FilmCraft ✅
- FilmCraft → OTIO/FCPXML/EDL → DaVinci/Premiere → **NÃO VOLTA** para FilmCraft ❌

---

## COMPATIBILIDADE COM EDITORES EXTERNOS

| Editor | Importa de FilmCraft | Exporta para FilmCraft | Melhor formato |
|--------|---------------------|------------------------|----------------|
| **DaVinci Resolve** | ✅ AAF, FCPXML, EDL, OTIO (plugin) | ✅ AAF, FCPXML, EDL, OTIO | **AAF** (round-trip) |
| **Premiere Pro** | ✅ AAF, FCP 7 XML, EDL | ✅ AAF, FCP 7 XML, EDL | **AAF** ou **FCP 7 XML** |
| **Avid Media Composer** | ✅ AAF, OMF | ✅ AAF, OMF | **AAF** (nativo) |
| **Final Cut Pro X** | ✅ FCPXML, OTIO | ✅ FCPXML | **FCPXML** |
| **Blender** | ✅ OTIO (addon) | ✅ OTIO (addon) | **OTIO** |
| **Nuke/Hiero** | ✅ OTIO, EDL | ✅ OTIO, EDL | **OTIO** |

### Recomendação por cenário

| Cenário | Formato recomendado |
|---------|---------------------|
| **Round-trip FilmCraft ↔ DaVinci/Premiere** | **AAF** |
| **FilmCraft → DaVinci (one-way, color grading)** | **OTIO** ou **FCPXML** |
| **FilmCraft → Premiere (editing continuado)** | **AAF** ou **FCP 7 XML** |
| **FilmCraft → Blender (VFX)** | **OTIO** |
| **FilmCraft → Avid** | **AAF** |
| **Arquivo/backup de timeline** | **OTIO** (legível, versionável, JSON) |

---

## LIMITAÇÕES CONHECIDAS

1. **Sem import de EDL/XML/FCPXML/OTIO** — apenas AAF import
2. **EDL export limitado** — 1 track vídeo, sem efeitos complexos
3. **OTIO export** — pode não preservar todos os efeitos proprietários FilmCraft
4. **AAF round-trip** — testar com projetos reais (efeitos, transições, speed changes)
5. **Sem suporte a AAF/OMF encrypted/encrypted** — apenas standard

---

## RECOMENDAÇÃO PARA AI MANSION

### Pipeline recomendado: **FilmCraft → AAF → DaVinci Resolve → AAF → FilmCraft**

```
FilmCraft (edição/automação)
    ↓ export AAF
DaVinci Resolve (color, VFX, audio mix)
    ↓ export AAF
FilmCraft (finalização, export delivery)
```

**Vantagens:**
- Round-trip completo preservando: tracks, clips, transições, timecodes
- DaVinci para color grading profissional + Fairlight audio
- FilmCraft para automação/entrega final

### Alternativa: **FilmCraft → OTIO → Blender/DaVinci/Premiere** (one-way)
- Se não precisa voltar para FilmCraft
- OTIO é legível, versionável (JSON), amplamente suportado

---

## TESTE PRÁTICO RECOMENDADO

Antes de adotar em produção:
1. Criar projeto teste no FilmCraft com: 3 tracks vídeo, 2 tracks áudio, transições, speed changes
2. Exportar AAF → Importar no DaVinci/Premiere → Verificar integridade
3. Exportar AAF do DaVinci → Importar no FilmCraft (`file.importAaf`) → Verificar integridade
4. Comparar: tracks, clips, transições, timecodes, durations, audio levels