---
title: "LLM Local Primário: Ollama vs LM Studio"
adr-number: 007
status: proposed
date: 2026-11-24
authors: ["Coordenadora Fase 0"]
tags: ["arquitetura", "integracao", "llm-local", "ollama", "lm-studio"]
related-adrs: ["001", "005", "009"]
---

## 1. Contexto e Problema

AI MANSION precisa de **LLMs locais** para waifus sem custo de nuvem (Planning §10.2, §22 RNF-09). Duas opções principais no Windows: **Ollama** e **LM Studio**. Ambas expõem API OpenAI-compatível em `localhost`.

---

## 2. Critérios de Decisão

| Critério | Peso | Descrição |
|----------|------|-----------|
| API Stability / Versionamento | 5 | Backward compatibility, deprecation policy |
| CLI / Headless Operation | 5 | Integração automatizada, CI, server mode |
| Model Management (download, update, list) | 4 | UX para usuário final + automação |
| Multi-model Loading | 4 | Vários modelos simultâneos (diferentes waifus) |
| Resource Monitoring (VRAM/RAM) | 4 | Observabilidade para usuário |
| Hardware Support (Windows, GPU) | 5 | RTX 4070 Super 12GB, CUDA, DirectML |
| Performance (tok/s, latency) | 4 | Benchmarks reais |
| Licença / Custo | 3 | Gratuito, open source vs proprietary |
| Client Libraries (TS/JS) | 3 | `ollama-js`, `lmstudio-js`, OpenAI SDK compat |

---

## 3. Alternativas Consideradas

### Alternativa A: Ollama (Recomendada como Primário)

**Versão:** v0.40.13+ (nov/2026)

**Fontes Oficiais:**
- https://docs.ollama.com/api/openai-compatibility
- https://docs.ollama.com/api/introduction
- https://github.com/ollama/ollama

**Avaliação:**

| Critério | Nota | Evidência |
|----------|------|-----------|
| API Stability | 4 | "API isn't strictly versioned, but expected to be stable and backwards compatible. Deprecations announced in release notes." |
| CLI/Headless | 5 | `ollama serve` (daemon), `ollama run/pull/list/cp/rm` — tudo CLI nativo |
| Model Management | 5 | `ollama pull`, `ollama list`, `ollama cp` (alias), `ollama create` (Modelfile) |
| Multi-model Loading | 2 | **Sequencial apenas** — um modelo por vez na VRAM (exceto multi-GPU) |
| Resource Monitoring | 2 | `ollama ps` mostra rodando; sem VRAM/RAM metrics nativas |
| Hardware Support | 5 | Windows native, CUDA, DirectML, Metal; auto-detect |
| Performance | 4 | Benchmark: qwen2.5-coder:7b ~0.23s `/v1/chat/completions` (warm) |
| Licença | 5 | MIT (open source) |
| Client Libraries | 4 | OpenAI SDK compatível + `ollama-js` (wrapper) |

**Endpoints OpenAI-Compatíveis (Confirmados v0.40.13):**
| Endpoint | Streaming | Tools | Vision | Reasoning |
|----------|-----------|-------|--------|-----------|
| `/v1/chat/completions` | ✅ | ✅ | ✅ (base64) | ✅ `reasoning_effort` |
| `/v1/completions` | ✅ | ❌ | ❌ | ❌ |
| `/v1/models` | — | — | — | — |
| `/v1/embeddings` | — | — | — | — |
| `/v1/responses` | ✅ | ✅ | — | ✅ (stateless only) |
| `/v1/audio/*` | ✅ | — | — | — |

**Gaps vs OpenAI (oficiais):**
- ❌ `tool_choice`, `logit_bias`, `user`, `n`, `logprobs`
- ❌ Image URLs (base64 only)
- ❌ `best_of`, `echo` (completions)
- ❌ Stateful Responses (`previous_response_id`, `conversation`)
- ❌ Token arrays embeddings

**Modelfile para Contexto Customizado:**
```dockerfile
FROM qwen2.5-coder:7b
PARAMETER num_ctx 32768
PARAMETER temperature 0.7
```
`ollama create meu-coder -f Modelfile`

---

### Alternativa B: LM Studio (Recomendada como Fallback/Alternativa)

**Versão:** 0.3.x+ (2026)

**Fontes Oficiais:**
- https://lmstudio.ai/docs/developer/core/server
- https://github.com/lmstudio-ai/lmstudio-js

**Avaliação:**

| Critério | Nota | Evidência |
|----------|------|-----------|
| API Stability | 4 | Versionada, docs dedicadas |
| CLI/Headless | 3 | GUI primary; server via aba Developer; CLI limitado |
| Model Management | 4 | GUI visual (search, download, update); `lms` CLI emergente |
| Multi-model Loading | 5 | **Simultâneo** — múltiplos modelos na VRAM/RAM (se couber) |
| Resource Monitoring | 5 | GUI mostra VRAM/RAM/GPU usage por modelo; API `/v1/models` inclui metadata |
| Hardware Support | 5 | Windows, CUDA, DirectML, Metal, AVX2 |
| Performance | 4 | Comparável Ollama (mesmo llama.cpp backend) |
| Licença | 2 | **Proprietária** (free for personal use; commercial license needed) |
| Client Libraries | 4 | `lmstudio-js`, `lmstudio-python`, OpenAI SDK compatível |

**Vantagens Únicas:**
- **Multi-model loading simultâneo** — waifu A usa qwen2.5-coder:7b, waifu B usa llama3.2:3b ao mesmo tempo (se VRAM permitir)
- **GUI nativa** — usuário gerencia modelos visualmente
- **Resource monitoring built-in** — VRAM/RAM/GPU % por modelo
- **Native client libs** — `lmstudio-js` com TypeScript types, reactive state

**Desvantagens:**
- Licença proprietária (commercial use requer licença)
- Menos "headless-friendly" que Ollama (embora server mode funcione)
- API menos documentada publicamente vs Ollama

---

### Alternativa C: Ambos (Ollama Primário + LM Studio Fallback)

**Estratégia:** Ollama como default (open source, CLI-first, MIT); LM Studio como opção para usuário que quer GUI + multi-model simultâneo.

---

## 4. Decisão

**Alternativa escolhida: Ollama como primário; LM Studio como fallback opcional**

**Justificativa:**
- **Ollama vence em:** CLI/headless (automação), licença MIT, open source, model management via CLI, ecossistema community
- **LM Studio vence em:** Multi-model simultâneo, GUI, resource monitoring
- **Para AI MANSION MVP:** Ollama atende 100% (uma waifu = um modelo por vez; troca via `ollama run` ou adapter gerencia)
- **Futuro:** Se usuário quiser multi-waifu simultâneo com modelos diferentes, LM Studio é upgrade path

---

## 5. Consequências

### Positivas
- Adapter `local-llm` usa OpenAI SDK pointing to `http://localhost:11434/v1`
- `ollama serve` roda como serviço Windows (NSSM) ou systemd (Linux)
- `ollama pull` automatizado no setup do adapter
- Modelfile para `num_ctx` customizado por waifu
- Zero custo licença

### Negativas / Trade-offs
- **Um modelo por vez na VRAM** — troca de modelo = `ollama stop` + `ollama run` (latência ~2-5s)
- Sem VRAM monitoring nativo — inferir via `ollama ps` + `nvidia-smi` se necessário
- API "not strictly versioned" — pin version no docs; testar compatibilidade

### Riscos Residuais
| Risco | Mitigação |
|-------|-----------|
| Troca de modelo lenta | Pre-carregar modelos frequentes; cache último usado; LM Studio fallback |
| VRAM OOM (modelo grande) | Validar VRAM no startup; sugerir quantização menor (Q3_K_M vs Q4_K_M) |
| API breaking change | Test suite contra endpoints críticos; version pin Ollama no lockfile |

---

## 6. Especificação do Adapter (Trecho)

```typescript
// adapters/local-llm-adapter.ts
class LocalLLMAdapter implements AgentAdapter {
  private client: OpenAI;
  private currentModel: string;
  
  async initialize(config: AdapterConfig) {
    this.client = new OpenAI({
      baseURL: config.baseURL || 'http://localhost:11434/v1',
      apiKey: 'ollama', // ignored
    });
    
    // Verificar saúde
    const models = await this.client.models.list();
    if (!models.data.find(m => m.id === config.defaultModel)) {
      // Auto-pull se configurado
      await this.pullModel(config.defaultModel);
    }
    this.currentModel = config.defaultModel;
  }
  
  async sendMessage(sessionId: string, message: string): Promise<AsyncIterable<AgentEvent>> {
    const stream = await this.client.chat.completions.create({
      model: this.currentModel,
      messages: [{ role: 'user', content: message }],
      stream: true,
      temperature: 0.7,
    });
    
    // Map OpenAI stream chunks → AgentEvent
    return this.mapStream(stream);
  }
  
  async switchModel(model: string): Promise<void> {
    // ollama stop current; ollama run new (via child_process)
    // Atualizar this.currentModel
  }
}
```

---

## 6. Referências

- [Ollama OpenAI Compatibility](https://docs.ollama.com/api/openai-compatibility) (v0.40.13, consultado 2026-11-24)
- [Ollama API Introduction](https://docs.ollama.com/api/introduction)
- [LM Studio Developer Server](https://lmstudio.ai/docs/developer/core/server) (consultado 2026-11-24)
- [Ollama GitHub](https://github.com/ollama/ollama)

---

## 7. Aprovação

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Master |  |  | ☐ Aprova / ☐ Rejeita / ☐ Solicita revisão |