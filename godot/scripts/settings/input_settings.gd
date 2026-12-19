class_name InputSettings
extends RefCounted

## Real InputMap & shortcut keybinding controller with conflict detection and persistence.
## Only registers actions actually implemented in AI MANSION Godot 4.7.

signal bindings_updated(bindings: Dictionary)

const DEFAULT_SETTINGS_PATH := "user://controls_settings.json"

const ACTION_DEFINITIONS := [
	{"id": "move_up", "label_key": "controls.move_up", "is_input_map": true, "default_keycode": KEY_W},
	{"id": "move_down", "label_key": "controls.move_down", "is_input_map": true, "default_keycode": KEY_S},
	{"id": "move_left", "label_key": "controls.move_left", "is_input_map": true, "default_keycode": KEY_A},
	{"id": "move_right", "label_key": "controls.move_right", "is_input_map": true, "default_keycode": KEY_D},
	{"id": "run", "label_key": "controls.run", "is_input_map": true, "default_keycode": KEY_SHIFT},
	{"id": "slow_walk", "label_key": "controls.slow_walk", "is_input_map": true, "default_keycode": KEY_ALT},
	{"id": "jump", "label_key": "controls.jump", "is_input_map": true, "default_keycode": KEY_SPACE},
	{"id": "interact", "label_key": "controls.interact", "is_input_map": true, "default_keycode": KEY_E},
	{"id": "toggle_camera", "label_key": "controls.toggle_camera", "is_input_map": true, "default_keycode": KEY_Y},
	{"id": "pause_menu", "label_key": "controls.pause_menu", "is_input_map": false, "default_keycode": KEY_ESCAPE},
	{"id": "master_central", "label_key": "controls.master_central", "is_input_map": false, "default_keycode": KEY_TAB},
	{"id": "toggle_builder", "label_key": "controls.toggle_builder", "is_input_map": false, "default_keycode": KEY_B},
	{"id": "smart_walls", "label_key": "controls.smart_walls", "is_input_map": false, "default_keycode": KEY_V},
	{"id": "builder_rotate", "label_key": "controls.builder_rotate", "is_input_map": false, "default_keycode": KEY_R},
]

var settings_path: String = DEFAULT_SETTINGS_PATH
var bindings: Dictionary = {} # action_id -> int keycode

func _init(p_path: String = DEFAULT_SETTINGS_PATH) -> void:
	settings_path = p_path
	reset_defaults(false)

func reset_defaults(apply_now: bool = true) -> void:
	bindings.clear()
	for def in ACTION_DEFINITIONS:
		bindings[def["id"]] = int(def["default_keycode"])
	if apply_now:
		apply_to_input_map()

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
	var saved_map := d.get("bindings", {}) as Dictionary
	for def in ACTION_DEFINITIONS:
		var aid := str(def["id"])
		if saved_map.has(aid):
			var kc := int(saved_map[aid])
			if kc > 0:
				bindings[aid] = kc
	apply_to_input_map()
	return true

func save_to_disk() -> bool:
	var f := FileAccess.open(settings_path, FileAccess.WRITE)
	if f == null:
		return false
	f.store_string(JSON.stringify({"version": 1, "bindings": bindings}, "\t"))
	f.close()
	return true

func get_keycode(action_id: String) -> int:
	return int(bindings.get(action_id, 0))

func get_key_label(action_id: String) -> String:
	var kc := get_keycode(action_id)
	if kc <= 0:
		return "?"
	return OS.get_keycode_string(kc)

func find_conflict(target_action: String, keycode: int) -> String:
	for aid in bindings.keys():
		if str(aid) != target_action and int(bindings[aid]) == keycode:
			return str(aid)
	return ""

func set_binding(action_id: String, keycode: int) -> Dictionary:
	if keycode <= 0 or not bindings.has(action_id):
		return {"ok": false, "conflict": ""}
	var conflict := find_conflict(action_id, keycode)
	if conflict != "":
		return {"ok": false, "conflict": conflict}
	bindings[action_id] = keycode
	apply_to_input_map()
	return {"ok": true, "conflict": ""}

func matches_key(action_id: String, key_event: InputEventKey) -> bool:
	if key_event == null:
		return false
	var bound := get_keycode(action_id)
	if bound <= 0:
		return false
	return key_event.keycode == bound or key_event.physical_keycode == bound

func apply_to_input_map() -> void:
	for def in ACTION_DEFINITIONS:
		var aid := str(def["id"])
		if not bool(def["is_input_map"]):
			continue
		if not InputMap.has_action(aid):
			InputMap.add_action(aid)
		# Keep the secondary arrow keys intact where originally present, replacing primary first key
		var existing := InputMap.action_get_events(aid)
		var preserved: Array[InputEvent] = []
		for ev in existing:
			if ev is InputEventKey:
				var kev := ev as InputEventKey
				var code := kev.physical_keycode if kev.physical_keycode != 0 else kev.keycode
				if code in [KEY_UP, KEY_DOWN, KEY_LEFT, KEY_RIGHT]:
					preserved.append(kev)
		InputMap.action_erase_events(aid)
		var primary := InputEventKey.new()
		primary.keycode = get_keycode(aid) as Key
		primary.physical_keycode = get_keycode(aid) as Key
		InputMap.action_add_event(aid, primary)
		for keep_ev in preserved:
			InputMap.action_add_event(aid, keep_ev)
	bindings_updated.emit(bindings.duplicate())
