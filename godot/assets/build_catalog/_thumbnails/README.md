# Miniaturas do catálogo de construção

O catálogo do Builder (modo construção) mostra uma miniatura para cada item.
A busca é feita por `godot/scripts/builder/catalog_thumbnails.gd`, nesta ordem:

1. O campo `thumbnail_path` do JSON do item, se o arquivo existir
   (`res://`, `user://` ou caminho absoluto).
2. A convenção: `res://assets/build_catalog/_thumbnails/<id>.png`, onde `<id>` é o
   campo `id` do JSON. Para pisos (famílias de superfície) o nome é
   `surface_<id da família>.png`.
3. Uma miniatura provisória gerada pelo jogo (bloco grafite com moldura champanhe e
   um símbolo da categoria). Pisos sem miniatura usam a cor ou textura do material.

Para adicionar a miniatura de um item basta colocar o PNG nesta pasta com o id do
item. Não é preciso alterar código nem o JSON. Tamanho recomendado: 128 × 128 px,
fundo transparente ou escuro.

Campos opcionais de apresentação aceitos no JSON do item: `subcategory` (texto),
`thumbnail_path` (texto), `description` (texto), `availability` (texto) e
`metadata` (objeto).
