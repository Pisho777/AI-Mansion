# Guia de configuração dos agentes

Cada personagem da mansão é ligada a um agente real. O AI MANSION **não instala nem autentica**
esses agentes: ele os encontra, conversa com eles e mostra o estado verdadeiro de cada um. Um agente
fora do ar aparece como **desconectado**, nunca como conectado.

A aba **Sistema → Aplicativos externos** mostra o que foi encontrado e permite abrir cada um.

| Agente | Como o AI MANSION conversa | O que você precisa fazer |
| ------ | -------------------------- | ------------------------ |
| **Hermes Agent** | API HTTP local (`http://127.0.0.1:8642` por padrão) | Iniciar o Hermes com o servidor de API ativo; informar URL e chave em **Configurações → Agentes → Hermes** |
| **Codex CLI** | `codex app-server` (JSON-RPC por stdio) | Instalar o Codex (`npm i -g @openai/codex`) e fazer login (`codex login`) |
| **Claude Code** | `claude -p --output-format stream-json` | Instalar o Claude Code e autenticar (`claude auth login`) ou cadastrar uma chave de API |
| **Antigravity** | CLI do Antigravity | Instalar o Antigravity e entrar com a conta Google |
| **Ollama** | API local `http://127.0.0.1:11434` | Instalar o Ollama e baixar um modelo (`ollama pull <modelo>`) |
| **LM Studio** | API compatível com OpenAI `http://127.0.0.1:1234/v1` | Abrir o LM Studio, carregar um modelo e ligar o **servidor local** |

## Segurança

- Endereços de agentes locais só são aceitos em loopback (`127.0.0.1`/`localhost`); endpoints remotos
  são recusados no diagnóstico e na abertura.
- Chaves e tokens ficam em `%APPDATA%\ai-mansion\secrets\`, criptografados pelo DPAPI do Windows.
  Nunca são gravados em `settings.json`, em logs ou em backups sem a sua escolha.
- O que cada agente pode ler, escrever, executar e acessar na rede é definido na aba **Permissões**
  e aplicado pelo `PermissionManager`.

## Variáveis de ambiente (opcional)

| Variável | Efeito |
| -------- | ------ |
| `AI_MANSION_HERMES_BASE_URL` / `AI_MANSION_HERMES_API_KEY` | Configura o Hermes sem passar pela UI |
| `AI_MANSION_WORKSPACE` | Troca a pasta de trabalho dos agentes |
| `AI_MANSION_USER_DATA` | Usa outra pasta de dados (testes) |

## Retomada de sessão após reiniciar

| Agente | Comportamento |
| ------ | ------------- |
| Claude Code | Retoma a sessão do provedor (`--resume`) |
| Codex | Retoma a thread (`thread/resume`) |
| Demais | Recarregam o histórico do banco; a sessão aparece como **"só histórico"** — o provedor não guarda o contexto, e o app não finge que guarda |

Uma resposta interrompida por fechamento inesperado fica marcada como **interrompida**.
