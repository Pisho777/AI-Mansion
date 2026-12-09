# Guia de instalação — AI MANSION 1.0.0

## Requisitos

| Item | Mínimo | Testado |
| ---- | ------ | ------- |
| Sistema | Windows 10 64-bit (22H2) ou Windows 11 | Windows 11 Pro |
| CPU | 4 núcleos x64 | AMD Ryzen 5 5500 |
| Memória | 8 GB (16 GB com LLM local) | 32 GB |
| GPU | Compatível com Vulkan 1.1 / Direct3D 12 (cliente 3D Godot) | NVIDIA RTX 4070 SUPER |
| Disco | ~600 MB para o app + espaço para dados e backups | — |

Os agentes (Hermes, Codex, Claude Code, Antigravity, Ollama, LM Studio) são programas
**separados**, instalados e autenticados por você. Veja [GUIA-AGENTES.md](GUIA-AGENTES.md).

## Instalar

1. Baixe `AI-MANSION-Setup-1.0.0.exe` na página de
   [Releases](https://github.com/Pisho777/AI-Mansion/releases).
2. Execute o instalador. Ele instala **só para o seu usuário** (sem administrador), por padrão em
   `%LOCALAPPDATA%\Programs\AI MANSION`, e cria atalhos na área de trabalho e no menu Iniciar.
3. Ao final, o AI MANSION abre sozinho: o backend sobe, o cliente 3D (Godot) é iniciado e se conecta.

### Aviso do SmartScreen

O instalador 1.0.0 **não tem assinatura de código** (ainda não há certificado). O Windows pode
mostrar "O Windows protegeu o computador". Para continuar: **Mais informações → Executar assim
mesmo**. A integridade das atualizações continua verificada pelo hash SHA-512 publicado em
`latest.yml` (veja [GUIA-ATUALIZACAO.md](GUIA-ATUALIZACAO.md)).

Instalação silenciosa (para testes/automação):

```powershell
.\AI-MANSION-Setup-1.0.0.exe /S
```

## Onde ficam os dados

Nada mutável fica na pasta de instalação. Tudo é seu e fica em:

| Caminho | Conteúdo |
| ------- | -------- |
| `%APPDATA%\ai-mansion\config\settings.json` | Configurações |
| `%APPDATA%\ai-mansion\data\ai-mansion.sqlite` | Banco (personagens, sessões, histórico, memórias, tarefas) |
| `%APPDATA%\ai-mansion\secrets\` | Credenciais criptografadas pelo Windows (DPAPI) |
| `%APPDATA%\ai-mansion\godot\` | Estado da mansão 3D (construções, pets, posições) |
| `%APPDATA%\ai-mansion\backups\` | Backups manuais e automáticos |
| `%APPDATA%\ai-mansion\logs\` | Logs estruturados (`ai-mansion.jsonl`) |
| `Documentos\AI MANSION Workspace` | Área de trabalho dos agentes (arquivos que eles criam) |

## Desinstalar

Configurações do Windows → Aplicativos → AI MANSION → Desinstalar (ou `Uninstall AI MANSION.exe /S`).

A desinstalação remove o programa e os atalhos, **mas não apaga seus dados** em
`%APPDATA%\ai-mansion` nem o Workspace. Reinstalar depois reaproveita tudo. Para apagar os dados de
vez, faça um backup se quiser guardá-lo e então remova a pasta `%APPDATA%\ai-mansion` manualmente.
