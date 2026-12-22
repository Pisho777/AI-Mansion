class_name LookStore
extends RefCounted

## Saved appearances (user://character_looks.json, next to the other game saves and in the
## same backup): the user's own presets and which look each character wears. Keyed by the
## character id only (an agent of the organisation: "agent:<profile id>"); agents, providers and sessions never read or write it.
## A character without an entry keeps the look_preset of assets/characters3d/catalog.json.

const DEFAULT_PATH := "user://character_looks.json"
const VERSION := 1

static var path: String = DEFAULT_PATH
## Grows whenever a character may look different: whoever caches a drawing compares it.
static var revision: int = 0
static var _data: Dictionary = {}
static var _loaded: bool = false


static func _all() -> Dictionary:
	if not _loaded:
		refresh()
	return _data


## Reads the file again. Not called reload(): LookStore.reload() would be Script.reload(),
## which throws the static state away.
static func refresh() -> void:
	_loaded = true
	revision += 1
	_data = {"version": VERSION, "presets": {}, "characters": {}}
	if not FileAccess.file_exists(path):
		return
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(path))
	if typeof(parsed) != TYPE_DICTIONARY:
		# keep the damaged file for recovery instead of overwriting it on the next save
		DirAccess.rename_absolute(ProjectSettings.globalize_path(path), ProjectSettings.globalize_path(path + ".corrupt"))
		push_warning("LookStore: %s is not valid JSON; kept as .corrupt" % path)
		return
	if int(parsed.get("version", 1)) > VERSION:
		# written by a newer app: keep it untouched and work on a copy
		DirAccess.copy_absolute(ProjectSettings.globalize_path(path), ProjectSettings.globalize_path(path + ".v%d" % int(parsed["version"])))
		push_warning("LookStore: file from a newer version; a copy was kept")
	for key in ["presets", "characters"]:
		if typeof(parsed.get(key)) == TYPE_DICTIONARY:
			_data[key] = parsed[key]


static func _save() -> bool:
	var tmp := path + ".tmp"
	var f := FileAccess.open(tmp, FileAccess.WRITE)
	if f == null:
		push_error("LookStore: cannot write %s" % tmp)
		return false
	f.store_string(JSON.stringify(_data, "  "))
	f.close()
	return DirAccess.rename_absolute(ProjectSettings.globalize_path(tmp), ProjectSettings.globalize_path(path)) == OK


static func _get_look(section: String, id: String) -> CharacterLook:
	var d = (_all()[section] as Dictionary).get(id)
	return CharacterLook.from_dict(d) if typeof(d) == TYPE_DICTIONARY else null


static func _put(section: String, id: String, look: CharacterLook) -> bool:
	if id.strip_edges() == "":
		return false
	if look == null:
		(_all()[section] as Dictionary).erase(id)
	else:
		_all()[section][id] = look.to_dict()
	return _save()


static func look_for(character_id: String) -> CharacterLook:
	return _get_look("characters", character_id)


## null gives the character its catalog model back.
static func assign(character_id: String, look: CharacterLook) -> bool:
	revision += 1
	return _put("characters", character_id, look)


static func user_preset_ids() -> Array:
	return (_all()["presets"] as Dictionary).keys()


static func user_preset(id: String) -> CharacterLook:
	return _get_look("presets", id)


static func save_preset(id: String, look: CharacterLook) -> bool:
	return _put("presets", id, look)


## One look as text, to back up or carry to another computer.
static func export_text(look: CharacterLook) -> String:
	return JSON.stringify(look.to_dict(), "  ")


## null when the text is not a look of a known format.
static func import_text(text: String) -> CharacterLook:
	var json := JSON.new()
	if json.parse(text) != OK or typeof(json.data) != TYPE_DICTIONARY:
		return null
	var d: Dictionary = json.data
	if int(d.get("format", 0)) < 1 or int(d.get("format", 0)) > CharacterLook.FORMAT or typeof(d.get("modules")) != TYPE_DICTIONARY:
		return null
	return CharacterLook.from_dict(d)
