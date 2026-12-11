class_name BuilderPersistence
extends RefCounted

## JSON layout persistence for the AI MANSION Builder.
## Operates on an untyped `world: Node` via `world.call(...)` to avoid circular
## class_name dependencies on BuilderWorld.

const DEFAULT_SAVE_PATH := "user://mansion_build_layout.json"
const REQUIRED_SCHEMA_KEYS: Array[String] = [
	"version",
	"floors",
	"walls",
	"stairs",
	"void_zones",
	"objects",
]


static func save_layout(world: Node, path: String = DEFAULT_SAVE_PATH) -> Dictionary:
	if world == null or not world.has_method("export_layout_dict"):
		return {
			"ok": false,
			"path": path,
			"error": "Invalid world node: missing export_layout_dict().",
		}

	var exported: Variant = world.call("export_layout_dict")
	if not (exported is Dictionary):
		return {
			"ok": false,
			"path": path,
			"error": "export_layout_dict() did not return a Dictionary.",
		}

	var base_dir: String = path.get_base_dir()
	if not base_dir.is_empty():
		var abs_dir: String = ProjectSettings.globalize_path(base_dir)
		var dir_err: Error = DirAccess.make_dir_recursive_absolute(abs_dir)
		if dir_err != OK and dir_err != ERR_ALREADY_EXISTS:
			return {
				"ok": false,
				"path": path,
				"error": "Failed to create save directory '%s' (error %d)." % [base_dir, dir_err],
			}

	var json_text: String = JSON.stringify(exported, "\t")
	var file: FileAccess = FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		return {
			"ok": false,
			"path": path,
			"error": "Failed to open '%s' for writing (error %d)." % [path, FileAccess.get_open_error()],
		}

	file.store_string(json_text)
	file.close()
	return {
		"ok": true,
		"path": path,
		"error": "",
	}


static func load_layout(world: Node, path: String = DEFAULT_SAVE_PATH) -> Dictionary:
	if world == null or not world.has_method("import_layout_dict"):
		return _load_failure("Invalid world node: missing import_layout_dict().")

	if not FileAccess.file_exists(path):
		return _load_failure("Save file does not exist: %s" % path)

	var file: FileAccess = FileAccess.open(path, FileAccess.READ)
	if file == null:
		return _load_failure("Failed to open '%s' for reading (error %d)." % [path, FileAccess.get_open_error()])

	var raw_text: String = file.get_as_text()
	file.close()

	if raw_text.strip_edges().is_empty():
		return _load_failure("Save file is empty: %s" % path)

	var json := JSON.new()
	var parse_err: Error = json.parse(raw_text)
	if parse_err != OK:
		return _load_failure(
			"Corrupt JSON in '%s' at line %d: %s" % [path, json.get_error_line(), json.get_error_message()]
		)

	if not (json.data is Dictionary):
		return _load_failure("Invalid layout root in '%s': expected a JSON object." % path)

	var parsed: Dictionary = json.data as Dictionary
	var schema_error: String = _validate_schema(parsed)
	if not schema_error.is_empty():
		return _load_failure(schema_error)

	var import_res: Variant = world.call("import_layout_dict", parsed)
	var missing_assets: Array = []
	var warnings: Array = []
	if import_res is Dictionary:
		var res_dict: Dictionary = import_res as Dictionary
		if res_dict.get("missing_assets") is Array:
			missing_assets = (res_dict["missing_assets"] as Array).duplicate()
		if res_dict.get("warnings") is Array:
			warnings = (res_dict["warnings"] as Array).duplicate()

	return {
		"ok": true,
		"missing_assets": missing_assets,
		"warnings": warnings,
		"error": "",
	}


static func _validate_schema(data: Dictionary) -> String:
	for key in REQUIRED_SCHEMA_KEYS:
		if not data.has(key):
			return "Invalid layout schema: missing required key '%s'." % key

	var version_val: Variant = data["version"]
	if not (version_val is int or version_val is float):
		return "Invalid layout schema: 'version' must be a number."
	if int(version_val) < 1:
		return "Invalid layout schema: 'version' must be >= 1."

	if not (data["floors"] is Array or data["floors"] is Dictionary):
		return "Invalid layout schema: 'floors' must be an Array or Dictionary."
	if not (data["walls"] is Array):
		return "Invalid layout schema: 'walls' must be an Array."
	if not (data["stairs"] is Array):
		return "Invalid layout schema: 'stairs' must be an Array."
	if not (data["void_zones"] is Array or data["void_zones"] is Dictionary):
		return "Invalid layout schema: 'void_zones' must be an Array or Dictionary."
	if not (data["objects"] is Array):
		return "Invalid layout schema: 'objects' must be an Array."

	return ""


static func _load_failure(error_msg: String) -> Dictionary:
	return {
		"ok": false,
		"missing_assets": [],
		"warnings": [],
		"error": error_msg,
	}
