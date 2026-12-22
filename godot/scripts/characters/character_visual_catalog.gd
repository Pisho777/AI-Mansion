class_name CharacterVisualCatalog
extends RefCounted

## Resolves which 3D chibi model draws a character (visual identity only).
##
## Separation kept by design (see docs/arte/AI-MANSION-3D-CHIBI-CHARACTERS.md):
##  - identity and state come from the backend (Character, ActiveSessionView);
##  - this catalog only answers "which model/scale/clips represent character X";
##  - the model never knows about agents, providers or runtimes.
## A profile with "look_preset" is drawn with that preset of the modular library; its "model"
## stays as the fallback for an installation without the modules.
## Lookup order: saved modular look (LookStore) -> exact character id -> alias -> agent kind (providerKind of a
## session) -> fallback character (drawn with a tint so it never passes for the real one).

const CATALOG_PATH := "res://assets/characters3d/catalog.json"

static var _data: Dictionary = {}
static var _loaded: bool = false
static var _scene_cache: Dictionary = {} # model path -> PackedScene (shared by every instance)


static func data() -> Dictionary:
	if _loaded:
		return _data
	_loaded = true
	if not FileAccess.file_exists(CATALOG_PATH):
		push_warning("CharacterVisualCatalog: %s not found; 3D characters disabled" % CATALOG_PATH)
		return _data
	var f := FileAccess.open(CATALOG_PATH, FileAccess.READ)
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if typeof(parsed) == TYPE_DICTIONARY:
		_data = parsed
	else:
		push_error("CharacterVisualCatalog: invalid JSON in %s" % CATALOG_PATH)
	return _data


static func reload() -> void:
	_loaded = false
	_data = {}
	_scene_cache.clear()


## `look_id` is the key of the character's own saved look when it differs from the id of the
## model it shares with others (agents of one provider).
## Returns {"id", "profile", "fallback": bool} or {} when nothing can be drawn in 3D.
static func resolve(character_id: String, agent_kind: String = "", allow_fallback: bool = true, look_id: String = "") -> Dictionary:
	var chars: Dictionary = data().get("characters", {})
	if chars.is_empty():
		return {}
	var cid := character_id.strip_edges().to_lower()
	var kind := agent_kind.strip_edges().to_lower()
	var look := LookStore.look_for(look_id) if look_id != "" else null
	if look == null and cid != "":
		look = LookStore.look_for(cid)
	if look != null and ModuleLibrary.available(look.base_id):
		return {"id": cid, "profile": {"look": look, "height_m": look.height_m}, "fallback": false}
	if cid != "" and chars.has(cid) and _model_exists(chars[cid]):
		return {"id": cid, "profile": _dressed(chars[cid]), "fallback": false}
	for key in chars.keys():
		var prof: Dictionary = chars[key]
		if cid != "" and (prof.get("aliases", []) as Array).has(cid) and _model_exists(prof):
			return {"id": key, "profile": _dressed(prof), "fallback": false}
	if kind != "":
		for key in chars.keys():
			var prof2: Dictionary = chars[key]
			if (prof2.get("agent_kinds", []) as Array).has(kind) and _model_exists(prof2):
				return {"id": key, "profile": _dressed(prof2), "fallback": false}
	if allow_fallback:
		var fb := str(data().get("fallback_character", ""))
		if fb != "" and chars.has(fb) and _model_exists(chars[fb]):
			return {"id": fb, "profile": _dressed(chars[fb]), "fallback": true}
	return {}


static func _dressed(profile: Dictionary) -> Dictionary:
	var preset := str(profile.get("look_preset", ""))
	if ModuleLibrary.entry("presets", preset).is_empty():
		return profile
	var look := CharacterLook.preset(preset)
	if not ModuleLibrary.available(look.base_id):
		return profile
	look.height_m = float(profile.get("height_m", look.height_m))
	var out := profile.duplicate()
	out["look"] = look
	return out


static func _model_exists(profile: Dictionary) -> bool:
	var p := str(profile.get("model", ""))
	return (p != "" and ResourceLoader.exists(p)) or _dressed(profile).has("look")


static func load_scene(model_path: String) -> PackedScene:
	if _scene_cache.has(model_path):
		return _scene_cache[model_path]
	var ps := load(model_path) as PackedScene
	if ps != null:
		_scene_cache[model_path] = ps
	return ps


## Logical animation id used by the game (e.g. "thinking", "walk_east", "sitting_south")
## -> clip name inside the GLB ("think", "walk", "sit"). Directional suffixes are
## stripped: a 3D model turns instead of switching sprite rows.
static func clip_for(logical: String) -> String:
	var amap: Dictionary = data().get("animation_map", {})
	var name := logical
	for dir in ["_northeast", "_northwest", "_southeast", "_southwest", "_north", "_south", "_east", "_west"]:
		if name.ends_with(dir):
			name = name.substr(0, name.length() - dir.length())
			break
	return str(amap.get(name, name))


static func clip_loops(clip: String) -> bool:
	var clips: Dictionary = data().get("clips", {})
	return bool((clips.get(clip, {}) as Dictionary).get("loop", true))


static func clip_fallback(clip: String) -> String:
	return str(((data().get("clips", {}) as Dictionary).get(clip, {}) as Dictionary).get("fallback", ""))


static func setting(key: String, default_value: Variant) -> Variant:
	return data().get(key, default_value)
