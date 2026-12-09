# Guia de diagnóstico e solução de problemas

## Onde olhar primeiro

**Central do Master → Sistema** mostra num só lugar: versão, caminho dos dados, estado do banco e das
migrações, bridge local, cliente Godot, agentes, aplicativos externos, atualização e backups.

Logs: `%APPDATA%\ai-mansion\logs\ai-mansion.jsonl` (JSON por linha, com `traceId`). Segredos são
removidos antes de gravar.

## Problemas comuns

| Sintoma | Causa provável | O que fazer |
| ------- | -------------- | ----------- |
| Janela 3D não abre, Central abre | Godot falhou (GPU/driver) | Veja o estado do Godot na aba Sistema; atualize o driver de vídeo. O app reinicia o Godot até 3 vezes e depois para, sem travar |
| Agente "desconectado" | O agente não está rodando ou não está autenticado | Veja o detalhe na aba Sistema e o [GUIA-AGENTES.md](GUIA-AGENTES.md) |
| "Banco de dados com problema" | Arquivo corrompido ou de versão mais nova | O app **não apaga** o banco. Restaure um backup (aba Sistema) ou guarde o arquivo e reporte |
| Configurações voltaram ao padrão | `settings.json` ilegível | O arquivo original foi preservado como `settings.json.corrupt-<data>` |
| Atualização não instala | Há trabalho em andamento | A aba Sistema lista o que bloqueia; espere terminar ou cancele |
| Aviso do SmartScreen | Instalador sem assinatura | **Mais informações → Executar assim mesmo** |
| Pets sumiram | `pets.json` corrompido | Ele foi guardado como `pets.json.corrupt-<data>` e os pets padrão foram recriados |

## Bridge local

O backend expõe HTTP + WebSocket só em `127.0.0.1`, com token aleatório por execução. O arquivo
`%APPDATA%\ai-mansion\bridge-connection.json` (porta + token) é apagado ao sair. Não compartilhe
esse arquivo.

## Modo sem interface (diagnóstico avançado)

A partir do código-fonte:

```powershell
npm run build
npm run start:headless
```

Scripts de verificação em `scripts/release/`:

- `smoke-desktop.mjs` — sobe o app instalado e confere backend, Godot, sessão e saída limpa.
- `update-test.mjs` — teste completo de atualização A→B.
- `load-test.mjs` — carga e concorrência com o agente simulado.
