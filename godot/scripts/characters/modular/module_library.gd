class_name ModuleLibrary
extends RefCounted

## Read-only access to the official library of the modular characters: the skeleton
## contract (rig_contract.json) and the modules, slots, expressions and presets
## (library.json). Everything that assembles, edits or validates a character asks here.

const LIBRARY_PATH := "res://assets/character_modules/library.json"
const CONTRACT_PATH := "res://assets/character_modules/rig_contract.json"
const KINDS := ["skinned", "attached", "physics", "painted"]

static var _lib: Dictionary = {}
static var _rig: Dictionary = {}
static var _scenes: Dictionary = {}


static func refresh() -> void:
	_lib = _read(LIBRARY_PATH)
	_rig = _read(CONTRACT_PATH)
	_scenes.clear()


static func _read(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		push_warning("ModuleLibrary: %s not found" % path)
		return {}
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(path))
	return parsed if typeof(parsed) == TYPE_DICTIONARY else {}


static func library() -> Dictionary:
	if _lib.is_empty():
		refresh()
	return _lib


static func rig() -> Dictionary:
	if _rig.is_empty():
		refresh()
	return _rig


static func section(key: String) -> Dictionary:
	var s = library().get(key, {})
	return s if typeof(s) == TYPE_DICTIONARY else {}


static func entry(key: String, id: String) -> Dictionary:
	var e = section(key).get(id, {})
	return e if typeof(e) == TYPE_DICTIONARY else {}


static func module(id: String) -> Dictionary:
	return entry("modules", id)


static func slot_ids() -> Array:
	var slots := section("slots")
	var ids := slots.keys()
	ids.sort_custom(func(a, b) -> bool: return int(slots[a].get("order", 0)) < int(slots[b].get("order", 0)))
	return ids


## Approved modules of a slot, in library order.
static func modules_in(slot: String) -> Array:
	return section("modules").keys().filter(func(id) -> bool:
		return str(module(id).get("slot", "")) == slot and str(module(id).get("status", "")) == "approved")


## "" and "any" match everything; a module may belong to several categories.
static func in_category(id: String, category: String) -> bool:
	var cats: Array = module(id).get("categories", [])
	return category == "" or category == "any" or cats.has("any") or cats.has(category)


## Two modules that cannot be worn together (a coat over a wide skirt).
static func clash(a: Dictionary, b: Dictionary) -> bool:
	return _rejects(a, b) or _rejects(b, a)


static func _rejects(a: Dictionary, b: Dictionary) -> bool:
	return (a.get("rejects", []) as Array).any(func(t) -> bool: return (b.get("tags", []) as Array).has(t))


static func presets_in(category: String = "") -> Array:
	return section("presets").keys().filter(func(id) -> bool:
		return category == "" or str(entry("presets", id).get("category", "")) == category)


static func model_of(e: Dictionary) -> String:
	return str(e.get("model", ""))


static func available(base_id: String = "chibi_f") -> bool:
	return ResourceLoader.exists(model_of(entry("bases", base_id))) and ResourceLoader.exists(str(library().get("animations", "")))


static func scene(path: String) -> PackedScene:
	if not _scenes.has(path):
		_scenes[path] = load(path) as PackedScene if ResourceLoader.exists(path) else null
	return _scenes[path]


static func region_mask(regions: Array) -> int:
	var all: Array = rig().get("body_regions", [])
	var mask := 0
	for r in regions:
		var i := all.find(r)
		if i >= 0:
			mask |= 1 << i
	return mask


static func is_universal_bone(bone: String) -> bool:
	return (rig().get("bones", {}) as Dictionary).has(bone)


static func is_extra_bone_name(bone: String) -> bool:
	for p in rig().get("extra_bone_prefixes", []):
		if bone.begins_with(str(p)):
			return true
	return false


## "1.10" > "1.9"
static func compare_versions(a: String, b: String) -> int:
	var x := a.split(".")
	var y := b.split(".")
	for i in range(maxi(x.size(), y.size())):
		var d := (int(x[i]) if i < x.size() else 0) - (int(y[i]) if i < y.size() else 0)
		if d != 0:
			return signi(d)
	return 0
