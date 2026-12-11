class_name AppearanceCatalog
extends RefCounted

## Read-only access to the character creator catalog (godot/assets/appearance/catalog.json).
## The catalog is data: base models per species, colour channels, patterns, palettes,
## presets and wardrobe items with the bases they fit. Everything that draws or edits an
## appearance asks this class, so a new species or item is a data change.

const PATH := "res://assets/appearance/catalog.json"

static var _data: Dictionary = {}
static var _loaded: bool = false


static func data() -> Dictionary:
	if not _loaded:
		reload()
	return _data


static func reload(path: String = PATH) -> void:
	_loaded = true
	_data = {}
	if not FileAccess.file_exists(path):
		push_warning("AppearanceCatalog: %s not found" % path)
		return
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(path))
	if typeof(parsed) == TYPE_DICTIONARY:
		_data = parsed
	else:
		push_warning("AppearanceCatalog: %s is not valid JSON" % path)


static func _section(name: String) -> Dictionary:
	var s = data().get(name, {})
	return s if typeof(s) == TYPE_DICTIONARY else {}


# ----------------------------------------------------------------------------- bases
static func base_ids() -> Array:
	return _section("bases").keys()


static func has_base(base_id: String) -> bool:
	return _section("bases").has(base_id)


static func base(base_id: String) -> Dictionary:
	var b = _section("bases").get(base_id, {})
	return b if typeof(b) == TYPE_DICTIONARY else {}


static func base_label(base_id: String) -> String:
	return str(base(base_id).get("label", base_id))


static func base_defaults(base_id: String) -> Dictionary:
	var d = base(base_id).get("defaults", {})
	return d if typeof(d) == TYPE_DICTIONARY else {}


static func model_path(base_id: String) -> String:
	return str(base(base_id).get("model", ""))


## True when the base's GLB is in the project (it is a build output, not in Git).
static func model_available(base_id: String) -> bool:
	var p := model_path(base_id)
	return p != "" and ResourceLoader.exists(p)


static func clip_loops(clip: String) -> bool:
	var c = _section("clips").get(clip, {})
	return typeof(c) == TYPE_DICTIONARY and bool(c.get("loop", true))


# ----------------------------------------------------------------------------- colours and patterns
static func color_channel_ids() -> Array:
	return _section("color_channels").keys()


static func color_channel(channel: String) -> Dictionary:
	var c = _section("color_channels").get(channel, {})
	return c if typeof(c) == TYPE_DICTIONARY else {}


static func pattern_ids() -> Array:
	return _section("patterns").keys()


static func has_pattern(pattern_id: String) -> bool:
	return _section("patterns").has(pattern_id)


static func pattern(pattern_id: String) -> Dictionary:
	var p = _section("patterns").get(pattern_id, {})
	return p if typeof(p) == TYPE_DICTIONARY else {}


static func pattern_shader_id(pattern_id: String) -> int:
	return int(pattern(pattern_id).get("shader_id", 0))


static func palette(name: String) -> Array:
	var p = _section("palettes").get(name, [])
	return p if typeof(p) == TYPE_ARRAY else []


static func presets(base_id: String) -> Array:
	var p = _section("presets").get(base_id, [])
	return p if typeof(p) == TYPE_ARRAY else []


# ----------------------------------------------------------------------------- wardrobe
## Slot ids in display order.
static func slot_ids() -> Array:
	var slots := _section("slots")
	var ids: Array = slots.keys()
	ids.sort_custom(func(a, b) -> bool:
		return int((slots[a] as Dictionary).get("order", 0)) < int((slots[b] as Dictionary).get("order", 0)))
	return ids


static func slot_label(slot: String) -> String:
	var s = _section("slots").get(slot, {})
	return str((s as Dictionary).get("label", slot)) if typeof(s) == TYPE_DICTIONARY else slot


static func has_item(item_id: String) -> bool:
	return _section("items").has(item_id)


static func item(item_id: String) -> Dictionary:
	var i = _section("items").get(item_id, {})
	return i if typeof(i) == TYPE_DICTIONARY else {}


static func item_fits(item_id: String, base_id: String) -> bool:
	var fits = item(item_id).get("fits", [])
	return typeof(fits) == TYPE_ARRAY and (fits as Array).has(base_id)


## Items of a slot that fit a base, in catalog order.
static func items_for(base_id: String, slot: String) -> Array:
	var out: Array = []
	for iid in _section("items").keys():
		var it := item(iid)
		if str(it.get("slot", "")) == slot and item_fits(iid, base_id):
			out.append(iid)
	return out


static func all_item_ids() -> Array:
	return _section("items").keys()
