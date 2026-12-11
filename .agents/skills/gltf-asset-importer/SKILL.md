---
name: gltf-asset-importer
description: >-
  Importa pacotes de assets 3D em formato glTF 2.0 (.gltf + .bin + .png) para o
  Godot 4.7 no AI MANSION, classificando cada arquivo por função em subpastas,
  empacotando em .glb autocontido e validando a reimportação no Godot.
---

# glTF Asset Importer (AI MANSION / Godot 4.7)

Use esta skill sempre que o usuário pedir para importar novos packs ou pastas de modelos 3D externos para o projeto Godot do AI MANSION.

## Regras Principais

1. **Formato preferencial**: Se a pasta de origem oferecer múltiplos formatos (`FBX`, `FBX (Unity)`, `OBJ`, `glTF`), **importe exclusivamente da pasta `glTF`**.
2. **Empacotamento limpo (`.glb`)**: Converta cada `.gltf` + seu `.bin` + apenas as `.png` referenciadas por ele em um único `.glb` autocontido (`--mode glb`), evitando texturas duplicadas, links relativos quebrados ou arquivos soltos. Use `--mode copy` somente se o usuário pedir explicitamente `.gltf` descompactado.
3. **Classificação por função**: Organize o destino por função em `godot/assets/models/<dominio>/<categoria>/<nome_snake_case>.glb` (ex.: `trees`, `bushes`, `flowers`, `foliage`, `rocks`, `furniture`, `lighting`, `architecture`, `decor`).
4. **Validação obrigatória no Godot 4.7**: Sempre rode a reimportação headless após importar novos assets e verifique se não houve erros de importação.

## Passo a Passo

### 1. Pré-visualizar a classificação (`--dry-run`)
Execute o script [import_gltf_assets.py](file:///D:/Github/AI%20MANSION/scripts/art/import_gltf_assets.py) com `--dry-run` para conferir como cada `.gltf` será classificado pelo nome:

```powershell
python "D:\Github\AI MANSION\scripts\art\import_gltf_assets.py" `
  --source "D:\Github\Import\glTF" `
  --dest "D:\Github\AI MANSION\godot\assets\models\nature" `
  --dry-run
```

Se houver algum asset novo que caiu em `misc`, adicione as palavras-chave correspondentes em `CATEGORY_RULES` dentro de `scripts/art/import_gltf_assets.py`.

### 2. Executar a importação em `.glb`
```powershell
python "D:\Github\AI MANSION\scripts\art\import_gltf_assets.py" `
  --source "D:\Github\Import\glTF" `
  --dest "D:\Github\AI MANSION\godot\assets\models\nature" `
  --mode glb
```

O script gera automaticamente `<dest>/import_manifest.json` listando cada asset, categoria, papel funcional, caminho `.glb` final e texturas embutidas.

### 3. Reimportar no Godot 4.7 e validar
```powershell
$godot = "D:\Godot_v4.7-stable_win64.exe\Godot_v4.7-stable_win64_console.exe"
& $godot --headless --path godot --import --quit
& $godot --headless --path godot -s res://tests/test_godot_mvp.gd
```

Confirme que todos os `.glb.import` foram gerados e que a suíte `test_godot_mvp.gd` encerra com `ALL GODOT RECONSTRUCTION TESTS PASSED!`.
