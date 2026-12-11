# Guia de backup, restauração e exportação

Tudo fica na aba **Sistema → Backup e restauração** da Central do Master.

## O que entra num backup

- Banco SQLite, copiado pela API de backup do SQLite (consistente mesmo com o app aberto).
- `config/settings.json`.
- Estado da mansão 3D (`godot/`: construções, pets, posições).
- Opcionalmente, as credenciais (`secrets/`) — só se você marcar a opção. Elas continuam
  criptografadas pelo DPAPI e **só funcionam no mesmo usuário do Windows**.

Cada backup é uma pasta em `%APPDATA%\ai-mansion\backups\` com um `manifest.json` que lista cada
arquivo com tamanho e SHA-256.

## Backups automáticos

- Diário (no primeiro uso do dia).
- Antes de cada migração de banco.
- Antes de cada atualização.

São mantidos os 10 automáticos mais recentes. Backups manuais nunca são apagados automaticamente.

## Restaurar

1. Escolha o backup e clique em **Validar** (confere todos os hashes; um arquivo alterado reprova).
2. Clique em **Restaurar** e digite `RESTAURAR` para confirmar. A restauração é em duas fases:
   - agora: o backup é validado e é criado um backup de segurança **"pre-restore"** do estado atual
     (com credenciais); nada é sobrescrito com o banco aberto;
   - no próximo início, **antes de abrir o banco**: os arquivos atuais vão para
     `restore-rollback-<data>`, os do backup são aplicados e conferidos.
3. Se algo falhar, a restauração é **desfeita automaticamente** e os dados anteriores voltam (a
   pasta de rollback fica para recuperação manual se até isso falhar).
4. Reinicie o app quando solicitado.

## Exportar histórico

Em **Sistema → Exportar histórico**, gere um arquivo JSON (completo, para máquinas) ou Markdown
(legível) de todas as conversas ou de uma personagem. O arquivo vai para a pasta que você escolher.

## Mover para outro computador

1. Faça um backup **sem** credenciais.
2. Instale o AI MANSION no outro computador e copie a pasta do backup para
   `%APPDATA%\ai-mansion\backups\`.
3. Restaure pela aba Sistema e cadastre as credenciais de novo.
