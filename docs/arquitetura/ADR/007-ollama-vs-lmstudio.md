---
title: "LLM Local: Ollama Primário e LM Studio como Provedor Alternativo"
adr-number: 007
status: approved
date: 2026-11-27
authors: ["Coordenadora Fase 0", "Master"]
tags: ["arquitetura", "integracao", "llm-local", "ollama", "lm-studio"]
related-adrs: ["001", "005", "009"]
---

# ADR-007 — LLM Local: Ollama Primário e LM Studio como Provedor Alternativo

## 1. Contexto e Problema

O AI MANSION precisa oferecer suporte a LLMs locais para alimentar personagens e waifus, reduzindo custos de inferência em nuvem e permitindo que o usuário utilize modelos executados em seu próprio hardware.

O projeto considera dois provedores principais para Windows:

- **Ollama:** distribuição e execução de modelos locais, com foco em CLI, automação e operação como serviço.
- **LM Studio:** gerenciamento e execução de modelos locais, com interface gráfica, recursos de monitoramento e alternativas de operação headless.

Ambos oferecem interfaces compatíveis com a API da OpenAI, permitindo compartilhar parte da infraestrutura de comunicação.

Entretanto, as diferenças entre os provedores não devem obrigar o AI MANSION a possuir arquiteturas independentes para cada um.

A arquitetura deve permitir selecionar, configurar e substituir o provedor local sem modificar os componentes consumidores, preservando funcionalidades específicas quando disponíveis.

Referências de requisitos:
- Planning §10.2.
- Planning §22 — RNF-09.
- ADR-001 — Electron.
- ADR-005 — Integração Hermes.
- ADR-009 — Arquitetura de adaptadores.

## 2. Critérios de Decisão

| Critério | Peso | Descrição |
|---|---:|---|
| API Stability / Versionamento | 5 | Compatibilidade, mudanças e política de depreciação |
| CLI / Headless Operation | 5 | Automação, operação sem GUI e execução como serviço |
| Model Management | 4 | Download, atualização, listagem, carregamento e remoção |
| Multi-model Loading | 4 | Capacidade de manter diferentes modelos carregados simultaneamente |
| Resource Monitoring | 4 | Observabilidade de VRAM, RAM e GPU |
| Hardware Support | 5 | Windows, CUDA, GPU e compatibilidade de hardware |
| Performance | 4 | Latência, tokens por segundo e consumo de recursos |
| License / Cost | 3 | Licenciamento do software e custos de utilização |
| Client Libraries | 3 | SDKs, bibliotecas e compatibilidade com TypeScript/JavaScript |

As notas comparativas devem ser consideradas avaliações arquiteturais, não benchmarks absolutos. Qualquer nota relacionada a desempenho precisa ser sustentada por testes reproduzíveis.

## 3. Alternativas Consideradas

### Alternativa A — Ollama como provedor padrão

**Papel:** provedor local padrão do AI MANSION.

**Referências oficiais:**
- https://docs.ollama.com/api/openai-compatibility
- https://docs.ollama.com/api/introduction
- https://github.com/ollama/ollama

**Características relevantes:**

- Operação por CLI e serviço.
- Gerenciamento de modelos por comandos.
- API nativa e compatibilidade com interfaces OpenAI.
- Suporte a streaming e ferramentas conforme as capacidades do modelo e da API.
- Configuração de carregamento, permanência e concorrência.
- Código do projeto Ollama sob licença MIT, sem que isso altere as licenças individuais dos modelos distribuídos.

| Critério | Avaliação | Observação |
|---|---:|---|
| API Stability | 4 | API documentada, mas não estritamente versionada |
| CLI / Headless | 5 | Forte suporte a automação e operação sem GUI |
| Model Management | 5 | Comandos nativos para download, listagem, criação e remoção |
| Multi-model Loading | 4 | Suporta múltiplos modelos carregados, condicionado à memória disponível |
| Resource Monitoring | 3 | Possui informações operacionais; métricas detalhadas podem exigir ferramentas externas |
| Hardware Support | 5 | Suporte a Windows e aceleração de hardware conforme configuração |
| Performance | Pendente | Exige benchmark reproduzível |
| License / Cost | 5 | Software sob licença MIT |
| Client Libraries | 4 | API compatível com OpenAI e biblioteca oficial para JavaScript |

**Carregamento de múltiplos modelos**

A afirmação de que o Ollama suporta apenas um modelo carregado por vez foi descartada.

O Ollama permite manter múltiplos modelos carregados simultaneamente, condicionado à memória disponível e às configurações de execução.

Entre as configurações relevantes estão:

- `OLLAMA_MAX_LOADED_MODELS`: limite de modelos carregados simultaneamente.
- `OLLAMA_NUM_PARALLEL`: quantidade de requisições paralelas por modelo.
- `OLLAMA_KEEP_ALIVE`: política de permanência do modelo na memória.

O comportamento efetivo depende de VRAM, RAM, tamanho dos modelos, quantização, contexto e disponibilidade de recursos.

A capacidade de manter vários modelos carregados não garante que todos possam permanecer integralmente na GPU.

**Gerenciamento de modelos**

O adapter deverá utilizar os mecanismos de carregamento e permanência disponibilizados pelo Ollama.

Não será adotado como mecanismo obrigatório de troca de modelo o fluxo:

`ollama stop` → `ollama run`.

A seleção de modelo deve ocorrer por requisição, sempre que possível, e o gerenciamento de permanência e descarregamento deve seguir uma política de memória.

**Compatibilidade OpenAI**

A compatibilidade OpenAI não significa equivalência integral à API da OpenAI.

A implementação deverá validar individualmente os recursos utilizados pelo AI MANSION, incluindo:

- Chat Completions.
- Streaming.
- Tool calling.
- Model listing.
- Embeddings, quando utilizados.
- Responses API, quando utilizada.
- Recursos específicos de raciocínio, quando disponíveis.

Os recursos disponíveis podem variar conforme a versão do Ollama e o modelo utilizado.

Não se deve presumir suporte a todos os parâmetros ou comportamentos da API OpenAI.

### Alternativa B — LM Studio como provedor alternativo de primeira classe

**Papel:** provedor local alternativo, selecionável pelo usuário e com funcionalidades próprias.

**Referências oficiais:**
- https://lmstudio.ai/docs/developer/core/server
- https://github.com/lmstudio-ai/lmstudio-js

**Características relevantes:**

- Interface gráfica para gerenciamento de modelos.
- Servidor local com API compatível com OpenAI.
- CLI para operações de gerenciamento.
- Opções de execução headless por meio do `llmster`.
- Monitoramento de recursos e informações de carregamento.
- Suporte a múltiplos modelos, condicionado à memória disponível.
- Bibliotecas próprias para integração com aplicações JavaScript e TypeScript.

| Critério | Avaliação | Observação |
|---|---:|---|
| API Stability | 4 | Documentação dedicada; compatibilidade deve ser testada |
| CLI / Headless | 4 | CLI e operação headless disponíveis; validar os fluxos necessários |
| Model Management | 4 | GUI, CLI e gerenciamento de modelos |
| Multi-model Loading | 5 | Suporta múltiplos modelos carregados, condicionado à memória |
| Resource Monitoring | 5 | Recursos visuais de monitoramento e informações de execução |
| Hardware Support | 5 | Suporte a Windows e diferentes mecanismos de aceleração |
| Performance | Pendente | Exige benchmark reproduzível |
| License / Cost | 4 | Software proprietário, com disponibilidade gratuita também para uso profissional e empresarial conforme política publicada |
| Client Libraries | 4 | Bibliotecas próprias e compatibilidade com API OpenAI |

**Multi-model loading**

O LM Studio permite manter diferentes modelos carregados simultaneamente, respeitando os limites de memória do equipamento.

Esse recurso pode ser útil para cenários nos quais personagens diferentes utilizam modelos distintos.

Entretanto, não deve ser considerado uma garantia de execução simultânea irrestrita.

A disponibilidade efetiva depende de:
- VRAM disponível.
- RAM disponível.
- Quantização.
- Tamanho dos modelos.
- Contexto reservado.
- Backend de inferência.
- Configuração de carregamento.

**Operação headless**

O LM Studio não deverá ser considerado exclusivamente uma aplicação gráfica.

A existência do `llmster` e das ferramentas CLI permite avaliar sua utilização em ambientes sem interface gráfica.

A integração deverá validar os fluxos necessários sem depender da abertura da GUI.

**Licenciamento**

O LM Studio permanece proprietário e não open source.

Entretanto, sua política de disponibilização gratuita para uso pessoal, profissional e empresarial deve ser considerada na comparação.

Não será utilizada como justificativa a afirmação de que qualquer uso comercial exige automaticamente uma licença paga.

A política vigente deverá ser consultada antes de eventual distribuição ou incorporação comercial do software.

### Alternativa C — Ambos os provedores

**Estratégia escolhida:**

- Ollama como provedor padrão.
- LM Studio como provedor alternativo de primeira classe.
- Interface comum de integração.
- Recursos específicos disponíveis por meio de capacidades declaradas.
- Seleção do provedor por configuração do usuário.

O LM Studio não será tratado apenas como fallback automático.

O usuário poderá selecioná-lo diretamente, aproveitando seus recursos de interface, gerenciamento e monitoramento.

Os dois provedores deverão ser integrados sem dependência obrigatória de suas interfaces gráficas.

## 4. Decisão

**Alternativa escolhida: C — Ollama como provedor padrão e LM Studio como provedor alternativo de primeira classe.**

**Status: APPROVED**

**Aprovação do Master: Pisho — 27/11/2026.**

### 4.1 Justificativa

O Ollama foi escolhido como padrão por:

- Forte integração com CLI e automação.
- Facilidade de operação headless.
- Software sob licença MIT.
- Gerenciamento de modelos por comandos.
- Boa adequação à inicialização e supervisão de serviços.
- Integração com APIs compatíveis com OpenAI.

O LM Studio foi mantido como alternativa de primeira classe por:

- Experiência visual de gerenciamento de modelos.
- Recursos de monitoramento.
- Suporte a múltiplos modelos carregados.
- CLI e operação headless.
- Ecossistema próprio de integração.

A escolha do Ollama como padrão não implica superioridade universal em desempenho ou carregamento de modelos.

A seleção entre os provedores deverá considerar hardware, memória disponível, modelos utilizados e preferências do usuário.

### 4.2 Independência do provedor

O AI MANSION deverá abstrair o provedor de inferência local.

Os componentes consumidores não devem depender diretamente de endpoints, bibliotecas ou comportamentos exclusivos do Ollama ou LM Studio.

A arquitetura deverá permitir:

1. Selecionar o provedor.
2. Configurar endpoint e parâmetros.
3. Selecionar modelos.
4. Consultar modelos disponíveis.
5. Verificar saúde e disponibilidade.
6. Enviar mensagens e receber eventos.
7. Consultar capacidades específicas.
8. Gerenciar operações de carregamento quando suportadas.

A interface comum deverá expor somente recursos efetivamente suportados.

Não será criada uma falsa equivalência entre os provedores.

## 5. Arquitetura do Adapter

### 5.1 Componentes

A arquitetura deverá separar responsabilidades:

| Componente | Responsabilidade |
|---|---|
| `LocalLLMAdapter` | Interface comum de integração com LLMs locais |
| `OllamaProvider` | Comunicação específica com Ollama |
| `LMStudioProvider` | Comunicação específica com LM Studio |
| `ModelManager` | Operações de gerenciamento de modelos |
| `ModelRegistry` | Catálogo e configurações dos modelos |
| `ResourceMonitor` | Coleta de informações sobre recursos disponíveis |
| `ProviderCapabilities` | Declaração das funcionalidades suportadas pelo provedor |

Os nomes acima representam responsabilidades arquiteturais. A organização física dos módulos deverá respeitar a estrutura e os contratos compartilhados do projeto.

### 5.2 Seleção de provedor e modelo

A seleção do provedor deverá ser configurável.

A seleção de modelo deverá ser associada à configuração da personagem, sessão ou requisição, conforme o contrato compartilhado.

Não deverá existir um `currentModel` global que provoque conflitos entre personagens ou sessões independentes.

O sistema deverá permitir que diferentes personagens utilizem modelos distintos, desde que o provedor e o hardware comportem essa configuração.

### 5.3 Exemplo conceitual de configuração

```typescript
interface LocalLLMProviderConfig {
  provider: 'ollama' | 'lm-studio';

  baseURL: string;

  defaultModel: string;

  requestTimeoutMs?: number;

  keepAlive?: string | number;

  capabilities?: {
    streaming?: boolean;
    toolCalling?: boolean;
    vision?: boolean;
    embeddings?: boolean;
  };
}
```

O exemplo é conceitual. A definição final deverá ser compatibilizada com `AdapterConfig`, os schemas Zod e os contratos compartilhados já existentes.

### 5.4 Seleção de modelo por requisição

O modelo deverá ser especificado na requisição, evitando estado global compartilhado.

Exemplo conceitual:

```typescript
interface LocalLLMRequest {
  sessionId: string;
  characterId: string;
  model: string;
  messages: MessageOptions[];
  temperature?: number;
  maxTokens?: number;
}
```

A implementação deverá preservar isolamento entre sessões e personagens.

### 5.5 Gerenciamento de modelos

O gerenciamento deverá distinguir operações independentes:

- Listar modelos.
- Consultar informações do modelo.
- Baixar modelo.
- Carregar modelo.
- Descarregar modelo.
- Criar configuração customizada, quando suportado.
- Remover modelo.

Não deverá ocorrer download ou remoção automática sem autorização apropriada.

O carregamento poderá ser automático somente quando a política de configuração e as permissões permitirem.

### 5.6 Gerenciamento de memória

O sistema deverá considerar:

- VRAM disponível.
- RAM disponível.
- Tamanho estimado do modelo.
- Quantização.
- Contexto configurado.
- Modelos atualmente carregados.
- Concorrência de requisições.

O `ResourceMonitor` deverá distinguir informações medidas diretamente pelo provedor de estimativas obtidas por ferramentas externas.

Não deverá apresentar estimativas como medições exatas.

A implementação deverá prever falhas de alocação, indisponibilidade de memória e carregamento recusado.

## 6. Hardware de Referência

O hardware de referência inicialmente considerado para desenvolvimento e testes é:

- GPU: NVIDIA RTX 4070 Super.
- VRAM: 12 GB.
- Sistema operacional: Windows.
- Aceleração: CUDA, quando disponível.

Essa configuração é uma referência de validação, não uma exigência mínima universal do AI MANSION.

A aplicação deverá adaptar suas recomendações à configuração real do equipamento.

Não deverá presumir que todos os modelos ou combinações de modelos caberão simultaneamente na VRAM.

Quando necessário, deverá recomendar:
- Quantização menor.
- Contexto reduzido.
- Descarregamento de modelos ociosos.
- Uso de RAM quando suportado.
- Execução sequencial de inferências.
- Seleção de modelos menores.

## 7. Segurança e Permissões

A integração deverá respeitar ADR-001 e ADR-009, além de `AI-MANSION-AGENT-RULES.md`.

### 7.1 Endpoints locais

O padrão deverá utilizar endpoints restritos ao loopback:

- Ollama: `127.0.0.1:11434`.
- LM Studio: endpoint local configurado pelo usuário.

A exposição do serviço à rede deverá exigir configuração explícita.

Não se deverá presumir que uma API local é protegida por autenticação.

A chave fictícia frequentemente utilizada em exemplos de compatibilidade OpenAI, como `ollama`, não deverá ser considerada um mecanismo real de autenticação.

### 7.2 Operações e permissões

As operações deverão ser separadas:

- Consultar modelos.
- Baixar modelos.
- Carregar modelos.
- Descarregar modelos.
- Criar modelos customizados.
- Remover modelos.
- Alterar configurações do provedor.

Cada operação deverá respeitar o SecurityManager e o sistema de permissões.

Downloads deverão depender de autorização explícita, pois envolvem acesso à rede, armazenamento e consumo de recursos.

Remoções deverão possuir proteção contra exclusão acidental.

### 7.3 Processo e isolamento

Os provedores deverão ser integrados por meio da arquitetura de adaptadores aprovada na ADR-009.

O uso de UtilityProcess, quando aplicável, não deverá ser considerado isolamento de segurança suficiente por si só.

A validação de IPC, controle de permissões e restrições de acesso deverá ocorrer independentemente do processo de integração.

## 8. Compatibilidade e Versionamento

A aplicação deverá registrar:

- Provedor.
- Versão detectada.
- Endpoint configurado.
- Modelos disponíveis.
- Capacidades identificadas.
- Resultado do health check.

A versão mínima suportada deverá ser estabelecida após testes reais.

Não deverá ser adotada uma versão arbitrária ou presumida como requisito permanente.

A compatibilidade deverá ser validada por testes de integração contra as versões efetivamente suportadas.

As APIs compatíveis com OpenAI deverão ser tratadas como contratos parciais, não como equivalência completa.

## 9. Benchmarks e Validação

As notas de desempenho permanecerão pendentes até a execução de benchmarks reproduzíveis.

### 9.1 Cenários mínimos

Os testes deverão utilizar:

- Mesmo modelo.
- Mesma quantização.
- Mesmo contexto.
- Mesmo prompt.
- Mesmo limite de geração.
- Mesmo hardware.
- Configurações equivalentes de aceleração.
- Mesmo número de execuções.

### 9.2 Métricas

Registrar:

1. Tempo de inicialização.
2. Tempo de carregamento do modelo.
3. Time to First Token (TTFT).
4. Tokens por segundo.
5. Latência total.
6. VRAM utilizada.
7. RAM utilizada.
8. Comportamento em execução fria.
9. Comportamento em execução aquecida.
10. Comportamento sob concorrência.
11. Comportamento com múltiplos modelos carregados.
12. Falhas por falta de memória.

Os resultados deverão incluir versões dos provedores, modelo, quantização, parâmetros e ambiente de teste.

### 9.3 Comparação

O benchmark deverá distinguir:

- Inferência de modelo já carregado.
- Inferência após carregamento.
- Troca entre modelos.
- Execução concorrente.
- Carregamento simultâneo.

Não se deverá utilizar um único valor de latência como prova de superioridade de um provedor.

## 10. Consequências

### 10.1 Positivas

- Ollama como integração padrão.
- LM Studio disponível como alternativa completa.
- Menor dependência de serviços externos.
- Possibilidade de executar diferentes modelos localmente.
- Arquitetura independente do provedor.
- Gerenciamento centralizado de modelos.
- Melhor capacidade de adaptação ao hardware do usuário.
- Possibilidade de aproveitar interfaces gráficas sem torná-las obrigatórias.

### 10.2 Negativas e Trade-offs

- Manutenção de dois provedores.
- Diferenças entre APIs e recursos.
- Necessidade de testes de compatibilidade.
- Complexidade de gerenciamento de memória.
- Limitações físicas de VRAM e RAM.
- Necessidade de monitoramento e tratamento de falhas específicos por provedor.

### 10.3 Riscos Residuais

| Risco | Mitigação |
|---|---|
| VRAM insuficiente | Monitoramento, validação prévia e recomendações de quantização |
| Incompatibilidade de API | Testes de integração por provedor |
| Mudanças de versão | Registro de versões e testes de regressão |
| Troca de modelo demorada | Política de permanência, cache e gerenciamento de carregamento |
| Falha de carregamento | Tratamento de erros e recuperação controlada |
| Exposição da API local | Loopback por padrão e configuração explícita |
| Download não autorizado | Permissões específicas no SecurityManager |
| Concorrência excessiva | Limites de requisições e gerenciamento de recursos |
| Licença incompatível de modelo | Verificação da licença individual de cada modelo |

## 11. Critérios de Aceitação

A integração será considerada validada quando:

- [ ] Ollama puder ser detectado e inicializado.
- [ ] LM Studio puder ser detectado e inicializado.
- [ ] Ambos puderem utilizar o contrato comum do adapter.
- [ ] O usuário puder selecionar o provedor.
- [ ] O usuário puder selecionar modelos disponíveis.
- [ ] O sistema identificar capacidades suportadas.
- [ ] Streaming funcionar nos provedores suportados.
- [ ] Sessões e personagens mantiverem configurações independentes.
- [ ] O sistema detectar indisponibilidade do provedor.
- [ ] O gerenciamento de memória tratar falhas de carregamento.
- [ ] Downloads dependerem de autorização.
- [ ] Operações destrutivas possuírem proteção.
- [ ] Os endpoints locais utilizarem loopback por padrão.
- [ ] Testes de compatibilidade forem executados.
- [ ] Benchmarks reproduzíveis forem documentados.
- [ ] A implementação passar pelos testes, typecheck, lint e build do projeto.

## 12. Referências

### Ollama
- https://docs.ollama.com/api/openai-compatibility
- https://docs.ollama.com/api/introduction
- https://github.com/ollama/ollama

### LM Studio
- https://lmstudio.ai/docs/developer/core/server
- https://github.com/lmstudio-ai/lmstudio-js

### Documentação interna
- ADR-001 — Electron.
- ADR-005 — Integração Hermes.
- ADR-009 — Arquitetura de adaptadores.
- `AI-MANSION-AGENT-RULES.md`.
- `Phase 01-Planning.md`.

## 13. Aprovação

| Papel | Nome | Data | Decisão |
|---|---|---|---|
| Master | Pisho | 2026-11-27 | APPROVED — Aprovar com todas as revisões recomendadas |

**Observações do Master:**

Manter Ollama como provedor padrão e LM Studio como provedor alternativo de primeira classe. Incorporar todas as correções técnicas apontadas, revisar as notas comparativas e validar versões e benchmarks com testes reproduzíveis.

**Decisão final:** Alternativa C aprovada.
