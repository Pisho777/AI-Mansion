class_name BuildCatalog
extends RefCounted

const CATALOG_DIR := "res://assets/build_catalog/"

const VALID_SUPPORT_TYPES: PackedStringArray = [
	"floor",
	"wall",
	"ceiling",
	"surface",
	"opening",
	"stair",
]

var _items_by_id: Dictionary = {}
var _items_by_category: Dictionary = {}


func scan_catalog() -> int:
	_items_by_id.clear()
	_items_by_category.clear()

	if not DirAccess.dir_exists_absolute(CATALOG_DIR):
		push_warning("BuildCatalog: catalog directory not found: %s" % CATALOG_DIR)
		return 0

	_scan_dir_recursive(CATALOG_DIR)
	return _items_by_id.size()


func _scan_dir_recursive(dir_path: String) -> void:
	var dir := DirAccess.open(dir_path)
	if dir == null:
		push_warning("BuildCatalog: failed to open directory: %s" % dir_path)
		return

	dir.list_dir_begin()
	var entry_name := dir.get_next()
	while not entry_name.is_empty():
		if entry_name.begins_with("."):
			entry_name = dir.get_next()
			continue

		var full_path := dir_path.path_join(entry_name)
		if dir.current_is_dir():
			_scan_dir_recursive(full_path)
		elif entry_name.get_extension().to_lower() == "json":
			_load_item_file(full_path)

		entry_name = dir.get_next()
	dir.list_dir_end()


func _load_item_file(file_path: String) -> void:
	var file := FileAccess.open(file_path, FileAccess.READ)
	if file == null:
		push_warning("BuildCatalog: failed to read file: %s" % file_path)
		return

	var raw_text := file.get_as_text()
	file.close()

	var json := JSON.new()
	var parse_err := json.parse(raw_text)
	if parse_err != OK:
		push_warning(
			"BuildCatalog: JSON parse error in %s (line %d): %s"
			% [file_path, json.get_error_line(), json.get_error_message()]
		)
		return

	if not (json.data is Dictionary):
		push_warning("BuildCatalog: root JSON value must be an Object in %s" % file_path)
		return

	var data: Dictionary = json.data
	var errors := validate_item_metadata(data)
	if not errors.is_empty():
		push_warning(
			"BuildCatalog: invalid metadata in %s -> %s"
			% [file_path, "; ".join(errors)]
		)
		return

	var item := data.duplicate(true)
	item["_source_path"] = file_path

	var item_id: String = str(item["id"])
	var category: String = str(item["category"])

	if _items_by_id.has(item_id):
		push_warning(
			"BuildCatalog: duplicate item id '%s' in %s (overwriting previous entry)"
			% [item_id, file_path]
		)

	_items_by_id[item_id] = item

	if not _items_by_category.has(category):
		_items_by_category[category] = []
	var cat_list: Array = _items_by_category[category]
	cat_list.append(item)


func validate_item_metadata(data: Dictionary) -> Array[String]:
	var errors: Array[String] = []

	for req_key in ["id", "name", "category", "model_path"]:
		if not data.has(req_key):
			errors.append("missing required field '%s'" % req_key)
		elif not (data[req_key] is String) or str(data[req_key]).strip_edges().is_empty():
			errors.append("field '%s' must be a non-empty String" % req_key)

	if data.has("support_type"):
		var st: String = str(data["support_type"])
		if not (st in VALID_SUPPORT_TYPES):
			errors.append("invalid support_type '%s'" % st)

	if data.has("dimensions"):
		if not _is_vec3_dict(data["dimensions"]):
			errors.append("field 'dimensions' must be an object with numeric {x, y, z}")

	if data.has("origin_offset"):
		if not _is_vec3_dict(data["origin_offset"]):
			errors.append("field 'origin_offset' must be an object with numeric {x, y, z}")

	if data.has("footprint_cells"):
		var fp = data["footprint_cells"]
		if not (fp is Dictionary) or not fp.has("x") or not fp.has("z"):
			errors.append("field 'footprint_cells' must be an object with {x, z}")

	if data.has("snap_points") and not (data["snap_points"] is Array):
		errors.append("field 'snap_points' must be an Array")

	if data.has("collision_boxes") and not (data["collision_boxes"] is Array):
		errors.append("field 'collision_boxes' must be an Array")

	if data.has("allowed_floors") and not (data["allowed_floors"] is Array):
		errors.append("field 'allowed_floors' must be an Array")

	# Optional presentation fields (BUILD-UI): the catalog grid reads them.
	for opt_str in ["subcategory", "thumbnail_path", "description", "availability"]:
		if data.has(opt_str) and not (data[opt_str] is String):
			errors.append("field '%s' must be a String" % opt_str)

	if data.has("metadata") and not (data["metadata"] is Dictionary):
		errors.append("field 'metadata' must be an Object")

	return errors


func _is_vec3_dict(val: Variant) -> bool:
	if not (val is Dictionary):
		return false
	var d: Dictionary = val
	return (
		d.has("x") and d.has("y") and d.has("z")
		and (d["x"] is int or d["x"] is float)
		and (d["y"] is int or d["y"] is float)
		and (d["z"] is int or d["z"] is float)
	)


func get_item(asset_id: String) -> Dictionary:
	if _items_by_id.has(asset_id):
		return (_items_by_id[asset_id] as Dictionary).duplicate(true)
	return {}


func has_item(asset_id: String) -> bool:
	return _items_by_id.has(asset_id)


func get_all_items() -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	for item_id in _items_by_id.keys():
		result.append((_items_by_id[item_id] as Dictionary).duplicate(true))
	result.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return str(a.get("name", "")) < str(b.get("name", ""))
	)
	return result


func get_items_by_category(category: String) -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	if not _items_by_category.has(category):
		return result
	var cat_list: Array = _items_by_category[category]
	for item in cat_list:
		if item is Dictionary:
			result.append((item as Dictionary).duplicate(true))
	result.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return str(a.get("name", "")) < str(b.get("name", ""))
	)
	return result


func search_items(query: String, category: String = "", subcategory: String = "") -> Array[Dictionary]:
	var q := query.strip_edges().to_lower()
	var pool: Array[Dictionary] = (
		get_all_items() if category.strip_edges().is_empty()
		else get_items_by_category(category)
	)
	var sub := subcategory.strip_edges()
	if q.is_empty() and sub.is_empty():
		return pool

	var result: Array[Dictionary] = []
	for item in pool:
		if not sub.is_empty() and str(item.get("subcategory", "")) != sub:
			continue
		var hay := "%s %s %s %s %s" % [
			str(item.get("id", "")),
			str(item.get("name", "")),
			str(item.get("category", "")),
			str(item.get("subcategory", "")),
			str(item.get("description", "")),
		]
		if q.is_empty() or hay.to_lower().contains(q):
			result.append(item)
	return result


## Categories present in the catalog: the known order first, then any new category a
## dropped-in asset brings (so it shows up without code changes).
func get_categories(known_order: Array = []) -> Array[String]:
	var out: Array[String] = []
	for c in known_order:
		if _items_by_category.has(str(c)):
			out.append(str(c))
	var extra: Array[String] = []
	for c in _items_by_category.keys():
		if not out.has(str(c)):
			extra.append(str(c))
	extra.sort()
	out.append_array(extra)
	return out


## Subcategories used by items of `category` (all items when empty), sorted.
func get_subcategories(category: String = "") -> Array[String]:
	var out: Array[String] = []
	for item_id in _items_by_id.keys():
		var item := _items_by_id[item_id] as Dictionary
		if not category.is_empty() and str(item.get("category", "")) != category:
			continue
		var sub := str(item.get("subcategory", "")).strip_edges()
		if sub != "" and not out.has(sub):
			out.append(sub)
	out.sort()
	return out


static func load_model_scene(model_path: String) -> PackedScene:
	if model_path.strip_edges().is_empty():
		return null
	if not ResourceLoader.exists(model_path):
		push_warning("BuildCatalog: model resource not found: %s" % model_path)
		return null
	var res := ResourceLoader.load(ModelLibrary.pick_path(model_path))
	if res is PackedScene:
		return res as PackedScene
	push_warning("BuildCatalog: resource is not a PackedScene: %s" % model_path)
	return null
