class_name AudioSettings
extends RefCounted

## Real Godot AudioServer bus & volume controller (Master, Ambient, SFX) with JSON persistence.

signal audio_updated(snapshot: Dictionary)

const DEFAULT_SETTINGS_PATH := "user://audio_settings.json"

var settings_path: String = DEFAULT_SETTINGS_PATH
var enabled: bool = true
var master_volume: float = 0.85
var ambient_volume: float = 0.75
var sfx_volume: float = 0.85

func _init(p_path: String = DEFAULT_SETTINGS_PATH) -> void:
	settings_path = p_path

func ensure_buses() -> void:
	for bus_name in ["Ambient", "SFX"]:
		if AudioServer.get_bus_index(bus_name) == -1:
			var idx := AudioServer.bus_count
			AudioServer.add_bus(idx)
			AudioServer.set_bus_name(idx, bus_name)
			AudioServer.set_bus_send(idx, "Master")

func load_from_disk() -> bool:
	if not FileAccess.file_exists(settings_path):
		return false
	var f := FileAccess.open(settings_path, FileAccess.READ)
	if f == null:
		return false
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if not (parsed is Dictionary):
		return false
	var d := parsed as Dictionary
	enabled = bool(d.get("enabled", true))
	master_volume = clampf(float(d.get("master_volume", 0.85)), 0.0, 1.0)
	ambient_volume = clampf(float(d.get("ambient_volume", 0.75)), 0.0, 1.0)
	sfx_volume = clampf(float(d.get("sfx_volume", 0.85)), 0.0, 1.0)
	return true

func save_to_disk() -> bool:
	var f := FileAccess.open(settings_path, FileAccess.WRITE)
	if f == null:
		return false
	f.store_string(JSON.stringify(to_dict(), "\t"))
	f.close()
	return true

func to_dict() -> Dictionary:
	return {
		"enabled": enabled,
		"master_volume": master_volume,
		"ambient_volume": ambient_volume,
		"sfx_volume": sfx_volume,
	}

func apply() -> void:
	ensure_buses()
	var master_idx := AudioServer.get_bus_index("Master")
	if master_idx >= 0:
		AudioServer.set_bus_mute(master_idx, not enabled)
		AudioServer.set_bus_volume_db(master_idx, linear_to_db(maxf(0.0001, master_volume)))

	var amb_idx := AudioServer.get_bus_index("Ambient")
	if amb_idx >= 0:
		AudioServer.set_bus_mute(amb_idx, not enabled or ambient_volume <= 0.001)
		AudioServer.set_bus_volume_db(amb_idx, linear_to_db(maxf(0.0001, ambient_volume)))

	var sfx_idx := AudioServer.get_bus_index("SFX")
	if sfx_idx >= 0:
		AudioServer.set_bus_mute(sfx_idx, not enabled or sfx_volume <= 0.001)
		AudioServer.set_bus_volume_db(sfx_idx, linear_to_db(maxf(0.0001, sfx_volume)))

	audio_updated.emit(to_dict())
