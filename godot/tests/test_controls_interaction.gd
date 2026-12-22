extends SceneTree

## CTRL-01: new key map and contextual interaction indicator.
## - Q and E rotate the camera 90° in opposite directions (same camera controller)
## - F interacts, E never does
## - the prompt shows [F] and the live key after remapping
## - the indicator appears in range, hides out of range and during menus
## - hysteresis: no switching between two equidistant targets, keep margin at the edge
## - impossible targets are never chosen nor used
## - saved bindings migrate once from interact=E to interact=F
##
## Run: godot --headless --path godot -s res://tests/test_controls_interaction.gd

const InputSettingsScript := preload("res://scripts/settings/input_settings.gd")
const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")

var _passes := 0
var _fails := 0
var _backups: Dictionary = {}


class FakeTarget extends Node3D:
	var possible := true
	var label := "Utilizar computador"
	var interact_count := 0

	func _ready() -> void:
		add_to_group("interactables")

	func is_interaction_possible() -> bool:
		return possible

	func get_interact_prompt() -> String:
		return InteractionPrompt.format(label)

	func interact(_master: Node) -> void:
		interact_count += 1


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _key_event(keycode: int, ctrl: bool = false) -> InputEventKey:
	var ev := InputEventKey.new()
	ev.keycode = keycode as Key
	ev.pressed = true
	ev.ctrl_pressed = ctrl
	return ev


func _backup(path: String) -> void:
	if FileAccess.file_exists(path):
		var f := FileAccess.open(path, FileAccess.READ)
		_backups[path] = f.get_as_text()
		f.close()
		DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
	else:
		_backups[path] = null


func _restore() -> void:
	for path in _backups.keys():
		if _backups[path] == null:
			if FileAccess.file_exists(path):
				DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
		else:
			var f := FileAccess.open(path, FileAccess.WRITE)
			f.store_string(str(_backups[path]))
			f.close()


func _run() -> void:
	_test_defaults_and_migration()
	await _test_in_world()
	_restore()
	if _fails == 0:
		print("ALL CONTROLS INTERACTION TESTS PASSED (%d/%d)" % [_passes, _passes])
		quit(0)
	else:
		print("CONTROLS INTERACTION TESTS FAILED: %d (passed %d)" % [_fails, _passes])
		quit(1)


func _no_duplicate_keys(inp: InputSettingsScript) -> bool:
	var seen := {}
	for aid in inp.bindings.keys():
		var kc := int(inp.bindings[aid])
		if kc <= 0:
			continue
		if seen.has(kc):
			return false
		seen[kc] = true
	return true


func _write_json(path: String, data: Dictionary) -> void:
	var f := FileAccess.open(path, FileAccess.WRITE)
	f.store_string(JSON.stringify(data))
	f.close()


func _read_json(path: String) -> Dictionary:
	var f := FileAccess.open(path, FileAccess.READ)
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	return parsed if parsed is Dictionary else {}


func _test_defaults_and_migration() -> void:
	var path := "user://test_ctrl01_controls.json"
	var inp := InputSettingsScript.new(path)
	_assert(inp.get_keycode("interact") == KEY_F, "Default interact key is F")
	_assert(inp.get_keycode("camera_rotate_left") == KEY_Q and inp.get_keycode("camera_rotate_right") == KEY_E, "Default camera rotation keys are Q / E")
	_assert(inp.get_keycode("open_pets") == KEY_P and inp.get_keycode("open_wardrobe") == KEY_L and inp.get_keycode("controls_help") == KEY_F1, "P pets, L wardrobe and F1 help are listed")
	_assert(inp.get_keycode("master_central") == KEY_TAB and inp.get_keycode("pause_menu") == KEY_ESCAPE and inp.get_keycode("toggle_builder") == KEY_B, "TAB / ESC / B unchanged")
	_assert(_no_duplicate_keys(inp), "Default map has no duplicated key")
	_assert(inp.find_conflict("interact", KEY_E) == "camera_rotate_right", "E belongs to camera rotation")

	# v1 file written by the old build: interact on E, no rotation actions.
	_write_json(path, {"version": 1, "bindings": {"move_up": KEY_W, "interact": KEY_E, "toggle_camera": KEY_Y, "builder_rotate": KEY_R}})
	var mig := InputSettingsScript.new(path)
	_assert(mig.load_from_disk(), "v1 controls file loads")
	_assert(mig.get_keycode("interact") == KEY_F, "Migration moves interact from E to F")
	_assert(mig.get_keycode("camera_rotate_right") == KEY_E, "Migration keeps E for camera rotation")
	_assert(_no_duplicate_keys(mig), "Migrated map has no two actions on one key")
	var saved := _read_json(path)
	_assert(int(saved.get("version", 0)) == InputSettingsScript.SETTINGS_VERSION, "Migration records settings version %d" % InputSettingsScript.SETTINGS_VERSION)
	_assert(int((saved.get("bindings", {}) as Dictionary).get("interact", 0)) == KEY_F, "Migrated binding is written back to disk")

	# Runs once: a v2 file where the Master chose E for interaction on purpose is kept.
	_write_json(path, {"version": 2, "bindings": {"interact": KEY_E, "camera_rotate_right": KEY_PERIOD}})
	var again := InputSettingsScript.new(path)
	again.load_from_disk()
	_assert(again.get_keycode("interact") == KEY_E and again.get_keycode("camera_rotate_right") == KEY_PERIOD, "Migration does not run again on a v2 file")

	# v1 file where interaction had been remapped to Q: Q stays, new left rotation is not shared.
	_write_json(path, {"version": 1, "bindings": {"interact": KEY_Q}})
	var custom := InputSettingsScript.new(path)
	custom.load_from_disk()
	_assert(custom.get_keycode("interact") == KEY_Q, "A custom interaction key survives the migration")
	_assert(custom.get_keycode("camera_rotate_left") == 0 and _no_duplicate_keys(custom), "New default colliding with a saved key stays unbound (no duplicate)")

	# v1 file with E for interaction and F already taken by another action.
	_write_json(path, {"version": 1, "bindings": {"interact": KEY_E, "smart_walls": KEY_F}})
	var taken := InputSettingsScript.new(path)
	taken.load_from_disk()
	_assert(taken.get_keycode("interact") == KEY_E and taken.get_keycode("camera_rotate_right") == 0 and _no_duplicate_keys(taken), "F taken: interaction keeps E and E is not shared with rotation")

	if FileAccess.file_exists(path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
	# load_from_disk() applied those maps to the global InputMap: back to defaults.
	InputSettingsScript.new(path).reset_defaults(true)


func _test_in_world() -> void:
	for p in ["user://controls_settings.json", "user://godot_state.json", "user://ui_hints.json"]:
		_backup(p)
	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(main)
	await process_frame
	await process_frame

	var master: MasterPlayer = main.master
	var cam: IsometricCameraRig = main.cam_rig
	master.set_physics_process(false)

	# --- Camera: Q and E rotate in opposite directions ---------------------------
	cam.input_enabled = true
	cam.set_yaw_step(0, true)
	cam._unhandled_input(_key_event(KEY_E))
	_assert(cam.get_yaw_step() == 1, "E rotates the camera one step clockwise")
	cam._unhandled_input(_key_event(KEY_Q))
	_assert(cam.get_yaw_step() == 0, "Q rotates it back (opposite direction)")
	cam._unhandled_input(_key_event(KEY_Q))
	_assert(cam.get_yaw_step() == 3, "Q again goes counter-clockwise to step 3")
	cam.set_yaw_step(0, true)

	# --- Proximity indicator ------------------------------------------------------
	var base := Vector3(40.0, 0.0, -40.0)
	master.global_position = base
	master.facing_world_dir = Vector3.ZERO
	master._nearby_target = null
	master.call("_update_proximity")
	_assert(master.get_nearby_target() == null, "Precondition: no interactable around the test spot")
	_assert(not main.prompt_label.visible, "No target: indicator hidden")

	var pc := FakeTarget.new()
	pc.name = "FakeComputer"
	main.env_root.add_child(pc)
	pc.global_position = base + Vector3(1.0, 0.0, 0.0)
	master.call("_update_proximity")
	_assert(master.get_nearby_target() == pc, "Target in range is detected")
	_assert(master._last_prompt == "[F] Utilizar computador", "Prompt shows [F] (%s)" % master._last_prompt)
	_assert(main.prompt_label.visible and main._prompt_keycap.visible and main._prompt_keycap.text == "F" and main.prompt_label.text == "Utilizar computador", "Indicator: keycap F + short text")

	# F interacts, E does not.
	var emitted: Array = []
	var cb := func(t: Node) -> void: emitted.append(t)
	master.interact_requested.connect(cb)
	master.input_enabled = true
	master._unhandled_input(_key_event(KEY_E))
	_assert(emitted.is_empty() and pc.interact_count == 0, "E does not interact")
	master._unhandled_input(_key_event(KEY_F))
	_assert(emitted.size() == 1 and emitted[0] == pc and pc.interact_count == 1, "F interacts with the target")

	# Menus hide the indicator.
	main.pause_menu.open_menu("main")
	main._refresh_prompt_visibility()
	_assert(not main.prompt_label.visible, "Indicator hidden while the pause menu is open")
	main.pause_menu.close_menu()
	main._sync_master_input_state()
	main._refresh_prompt_visibility()
	_assert(main.prompt_label.visible, "Indicator back after the menu closes")

	# Impossible target: never used, never chosen.
	pc.possible = false
	master.input_enabled = true
	master._unhandled_input(_key_event(KEY_F))
	_assert(emitted.size() == 1, "F does nothing on a target that became impossible")
	master.call("_update_proximity")
	_assert(master.get_nearby_target() == null and not main.prompt_label.visible, "Impossible target is dropped and the indicator hides")
	var blocker := FakeTarget.new()
	blocker.possible = false
	blocker.label = "Bloqueado"
	main.env_root.add_child(blocker)
	blocker.global_position = base + Vector3(0.2, 0.0, 0.0)
	pc.possible = true
	master.call("_update_proximity")
	_assert(master.get_nearby_target() == pc, "Closer impossible target is skipped for the valid one")
	blocker.queue_free()

	# Edge hysteresis: kept just past the radius, dropped beyond radius + margin.
	pc.global_position = base + Vector3(master.interact_radius + master.target_keep_margin * 0.5, 0.0, 0.0)
	master.call("_update_proximity")
	_assert(master.get_nearby_target() == pc, "Current target kept just outside the radius (no flicker at the edge)")
	pc.global_position = base + Vector3(master.interact_radius + master.target_keep_margin + 0.2, 0.0, 0.0)
	master.call("_update_proximity")
	_assert(master.get_nearby_target() == null and not main.prompt_label.visible, "Out of range: indicator disappears")
	pc.global_position = base + Vector3(master.interact_radius + 0.1, 0.0, 0.0)
	master.call("_update_proximity")
	_assert(master.get_nearby_target() == null, "A new target only enters inside the radius")

	# Two equidistant targets: no switching frame after frame.
	var lamp := FakeTarget.new()
	lamp.name = "FakeLamp"
	lamp.label = "Alternar luminária"
	main.env_root.add_child(lamp)
	pc.global_position = base + Vector3(1.0, 0.0, 0.0)
	lamp.global_position = base + Vector3(-1.0, 0.0, 0.0)
	master.call("_update_proximity")
	var first := master.get_nearby_target()
	_assert(first == pc or first == lamp, "One of the two equidistant targets is chosen")
	var switches := 0
	var prev := first
	for i in range(30):
		# Tiny jitter around the midpoint, as walking in place would cause.
		master.global_position = base + Vector3(0.04 * (1.0 if i % 2 == 0 else -1.0), 0.0, 0.0)
		master.call("_update_proximity")
		if master.get_nearby_target() != prev:
			switches += 1
			prev = master.get_nearby_target()
	_assert(switches == 0, "Hysteresis: no switching between two equidistant targets (%d switches)" % switches)
	var other: Node3D = lamp if first == pc else pc
	master.global_position = other.global_position.lerp(base, 0.3)
	master.call("_update_proximity")
	_assert(master.get_nearby_target() == other, "Clearly closer target takes over")

	# Facing bonus: from scratch, equidistant targets, the one in front wins.
	master.global_position = base
	master._nearby_target = null
	master.facing_world_dir = Vector3(-1.0, 0.0, 0.0)
	master.call("_update_proximity")
	_assert(master.get_nearby_target() == lamp, "Facing bonus picks the target in front of the Master")
	master.facing_world_dir = Vector3.ZERO

	# Only one indicator at a time.
	var keycaps := 0
	for ch in main.get_node("HUD").find_children("Keycap", "Label", true, false):
		if (ch as Label).is_visible_in_tree():
			keycaps += 1
	_assert(keycaps == 1, "Only one interaction indicator on screen (%d)" % keycaps)

	# Remapping updates the prompt key live.
	var inp: InputSettingsScript = main.input_settings
	_assert(bool(inp.set_binding("interact", KEY_N).get("ok", false)), "interact remaps to N")
	master._last_prompt = ""
	master.call("_update_proximity")
	_assert(master._last_prompt.begins_with("[N] "), "Prompt follows the remapped key (%s)" % master._last_prompt)
	inp.reset_defaults(true)
	master.call("_update_proximity")
	_assert(master._last_prompt.begins_with("[F] "), "Prompt back to [F] after reset")

	# Seated: the stand-up prompt uses F too.
	master.enter_furniture_anchor(base, "south", "sitting")
	master.call("_update_proximity")
	_assert(master._last_prompt == "[F] / WASD: Levantar", "Seated prompt: [F] / WASD: Levantar (%s)" % master._last_prompt)
	master._unhandled_input(_key_event(KEY_F))
	_assert(not master.is_using_anchor, "F stands the Master up")

	master.interact_requested.disconnect(cb)
	pc.queue_free()
	lamp.queue_free()
	main.queue_free()
	await process_frame
