class_name LocalizationManager
extends RefCounted

## Key-based Localization Manager for Godot 4.7 UI (pt-BR default, extensible locales).
## Never translates AI-generated agent content automatically.

signal locale_changed(locale: String)

const DEFAULT_PREFS_PATH := "user://locale_settings.json"
const SUPPORTED_LOCALES := ["pt-BR", "en-US"]

var settings_path: String = DEFAULT_PREFS_PATH
var current_locale: String = "pt-BR"
var _catalog: Dictionary = {}

func _init(p_path: String = DEFAULT_PREFS_PATH) -> void:
	settings_path = p_path
	load_locale(false)
	_load_bundle(current_locale)

func load_locale(reload_bundle: bool = true) -> String:
	if FileAccess.file_exists(settings_path):
		var f := FileAccess.open(settings_path, FileAccess.READ)
		if f != null:
			var parsed = JSON.parse_string(f.get_as_text())
			f.close()
			if parsed is Dictionary:
				var loc := str((parsed as Dictionary).get("language", "pt-BR"))
				if loc in SUPPORTED_LOCALES:
					current_locale = loc
	if reload_bundle:
		_load_bundle(current_locale)
	return current_locale

func set_locale(locale: String, persist: bool = true) -> bool:
	if not (locale in SUPPORTED_LOCALES):
		return false
	current_locale = locale
	_load_bundle(locale)
	if persist:
		save_locale()
	locale_changed.emit(current_locale)
	return true

func save_locale() -> bool:
	var f := FileAccess.open(settings_path, FileAccess.WRITE)
	if f == null:
		return false
	f.store_string(JSON.stringify({"language": current_locale}, "\t"))
	f.close()
	return true

func t(key: String, vars: Dictionary = {}) -> String:
	var text := str(_catalog.get(key, key))
	for k in vars.keys():
		text = text.replace("{%s}" % str(k), str(vars[k]))
	return text

func _load_bundle(locale: String) -> void:
	var path := "res://assets/locales/%s.json" % locale
	if not FileAccess.file_exists(path):
		path = "res://assets/locales/pt-BR.json"
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		return
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if parsed is Dictionary:
		_catalog = parsed as Dictionary
