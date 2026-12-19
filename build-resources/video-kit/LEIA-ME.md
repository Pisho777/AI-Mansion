# Kit de ferramentas

Usado pela aba **Ferramentas** da Central. Nenhum programa de terceiros vem aqui: o `instalar.ps1` baixa cada um do fornecedor.

- `remotion/`: mapa com rota e linha do tempo. Renderizar: `npx remotion render src/index.ts MapaRota saida.mp4`.
- `depthflow/parallax.py`: parallax 3D em imagem parada. Rode com o Python de `.venv`, `PYTHONUTF8=1` e `FFMPEG_DIR` apontando para o FFmpeg.
- `blender/cidade_de_papel.py`: cena 3D de exemplo. `blender -b -P cidade_de_papel.py -- --mapa mapa.png --out pasta`.
- `comfyui/comfy.py`: gera imagem (Z-Image) ou clipe (Wan 2.2) num ComfyUI aberto. `COMFY_URL` é o endereço e `COMFY_DIR` a pasta com `input/` e `output/`.
