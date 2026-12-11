extends SceneTree

## Evidence for STAIR-ACCESS-01: the Master walks from the Hall de Entrada to the foot of
## the west flight of the Salão and up to the gallery, captured in a real window.
## Run: Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_grand_stair.gd -- --out=<dir>

var out_dir := "user://grand_stair_captures"
var _main: Node
var _master: MasterPlayer


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
	call_deferred("_run")


func _capture(name: String) -> void:
	await create_timer(0.5).timeout
	await process_frame
	var img := root.get_texture().get_image()
	var path := out_dir.path_join("%s.png" % name)
	img.save_png(path)
	print("CAPTURE ", path, " master=", _master.global_position)


## Walks like the player (steering at walking speed) through XZ waypoints.
func _walk(waypoints: Array, max_frames: int = 400) -> void:
	var idx := 0
	for _i in range(max_frames):
		if idx >= waypoints.size():
			return
		var target: Vector2 = waypoints[idx]
		var here := Vector2(_master.position.x, _master.position.z)
		if here.distance_to(target) < 0.15:
			idx += 1
			continue
		var d := (target - here).normalized() * _master.move_speed
		_master.velocity = Vector3(d.x, 0.0 if _master.is_on_floor() else -4.0, d.y)
		_master.move_and_slide()
		_main.call("_update_smart_walls", false)
		await physics_frame


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	_main.set("_persist_state_enabled", false)
	root.add_child(_main)
	await process_frame
	_main.call("load_environment", "continuous_estate", Vector3(0.0, 0.0, 20.0), false)
	await process_frame
	_main.set("day_night_cycle_enabled", false)
	_main.set("time_of_day_hours", 15.0)
	_main.call("_apply_day_night_lighting")
	_master = _main.get_node("SubViewportContainer/SubViewport/World3D/MasterPlayer") as MasterPlayer
	_master.input_enabled = false
	var rig := _main.get("cam_rig") as IsometricCameraRig
	rig.set_mode_by_name("follow", false)
	rig.set_ortho_size(6.5)

	_master.position = Vector3(0.0, 0.55, 7.5)
	_master.velocity = Vector3.ZERO
	rig.snap_to_target()
	await physics_frame
	_main.call("_update_smart_walls", true)
	await _capture("01-hall-de-entrada")

	await _walk([Vector2(0.0, 3.4), Vector2(-2.6, 3.2)])
	rig.snap_to_target()
	_main.call("_update_smart_walls", true)
	await _capture("02-patamar-ao-pe-da-escada")

	await _walk([Vector2(-2.6, 0.0)])
	rig.snap_to_target()
	_main.call("_update_smart_walls", true)
	await _capture("03-subindo")

	await _walk([Vector2(-2.6, -4.5)])
	rig.snap_to_target()
	_main.call("_update_smart_walls", true)
	await _capture("04-galeria-2o-andar")
	quit(0)
