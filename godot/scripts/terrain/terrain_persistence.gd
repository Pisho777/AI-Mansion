class_name TerrainPersistence
extends RefCounted

## JSON persistence for the AI MANSION expandable terrain property.
## Follows the same FileAccess + schema validation pattern as BuilderPersistence.

const DEFAULT_SAVE_PATH := "user://terrain_property_state.json"
const REQUIRED_KEYS: Array[String] = [
	"version",
	"regions",
	"modified_chunks",
	"structures",
]


static func save_property(property: TerrainProperty, path: String = DEFAULT_SAVE_PATH) -> Dictionary:
	if property == null:
		return {"ok": false, "path": path, "error": "TerrainProperty nula."}

	var base_dir := path.get_base_dir()
	if not base_dir.is_empty():
		var abs_dir := ProjectSettings.globalize_path(base_dir)
		var dir_err := DirAccess.make_dir_recursive_absolute(abs_dir)
		if dir_err != OK and dir_err != ERR_ALREADY_EXISTS:
			return {"ok": false, "path": path, "error": "Falha ao criar diretório (%d)." % dir_err}

	var data := property.export_dict()
	var file := FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		return {"ok": false, "path": path, "error": "Falha ao abrir '%s' para escrita (%d)." % [path, FileAccess.get_open_error()]}

	file.store_string(JSON.stringify(data, "\t"))
	file.close()
	return {"ok": true, "path": path, "error": ""}


static func load_property(property: TerrainProperty, path: String = DEFAULT_SAVE_PATH) -> Dictionary:
	if property == null:
		return {"ok": false, "error": "TerrainProperty nula."}
	if not FileAccess.file_exists(path):
		return {"ok": false, "error": "Arquivo de terreno não encontrado: %s" % path}

	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return {"ok": false, "error": "Falha ao abrir '%s' (%d)." % [path, FileAccess.get_open_error()]}
	var raw := file.get_as_text()
	file.close()

	var json := JSON.new()
	if json.parse(raw) != OK or not (json.data is Dictionary):
		return {"ok": false, "error": "JSON inválido em '%s'." % path}

	var parsed := json.data as Dictionary
	for key in REQUIRED_KEYS:
		if not parsed.has(key):
			return {"ok": false, "error": "Chave obrigatória ausente no JSON: %s" % key}

	if not property.import_dict(parsed):
		return {"ok": false, "error": "Falha ao reconstruir TerrainProperty a partir do JSON."}

	return {"ok": true, "path": path, "error": ""}
