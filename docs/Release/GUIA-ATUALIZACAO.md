# Guia de atualização — AI MANSION

## Como funciona

- O app consulta as [Releases do GitHub](https://github.com/Pisho777/AI-Mansion/releases) (repositório
  público, sem token embutido) ao iniciar e a cada 6 horas (configurável de 1 a 168 horas na aba
  **Sistema → Atualizações**). A verificação automática pode ser desligada.
- O download **nunca começa sozinho**: você clica em **Baixar**. O arquivo é validado pelo SHA-512 do
  `latest.yml`; se o hash não bater, a atualização é recusada.
- **Instalar** só é liberado quando não há turnos em andamento, tarefas rodando ou aprovações
  pendentes. A tela mostra o que está bloqueando. Forçar exige confirmação explícita.
- Antes de instalar, o app:
  1. cria um **backup pré-atualização** (banco, configurações, estado do Godot);
  2. registra a tentativa no journal `config/update-journal.json`;
  3. encerra Godot, workers e banco de forma limpa;
  4. executa o instalador em modo silencioso e reabre o app.
- Na abertura seguinte, o journal é marcado como `succeeded` (versão nova rodando) ou, se a versão
  não mudou, como falha — com aviso na aba Sistema e o backup pré-atualização disponível para
  restauração.

## Dados entre versões

As migrações do banco são numeradas e idempotentes (`v1` … `v7` na 1.0.0). Antes de qualquer
migração pendente é criado um backup automático. Se o banco estiver corrompido ou for de uma versão
mais nova, o app **não apaga nada**: mostra o diagnóstico e mantém o arquivo para recuperação.

## Validação realizada

Teste real A→B (`scripts/release/update-test.mjs`): instalação da 1.0.0, criação de sessão,
publicação de uma 1.0.1 num feed local, verificação → download (SHA-512) → instalação → reabertura
na 1.0.1 com a sessão preservada, journal `succeeded`, backup pré-atualização presente e
desinstalação preservando dados. Evidência:
[`evidence/update-test-1.0.0-to-1.0.1.json`](evidence/update-test-1.0.0-to-1.0.1.json).

## Limitações conhecidas

- Instalador sem assinatura de código: `verifyUpdateCodeSignature` está desligado; a integridade é
  garantida pelo SHA-512. Quando houver certificado, basta configurar `CSC_LINK`/`CSC_KEY_PASSWORD`
  no ambiente de release (veja [GUIA-RELEASE.md](GUIA-RELEASE.md)).
- Não há rollback automático de binário: se uma versão nova falhar, reinstale a anterior pela página
  de Releases e restaure o backup pré-atualização.
