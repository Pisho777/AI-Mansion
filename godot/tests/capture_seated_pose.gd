extends SceneTree

## Visual evidence for the seated pose (SEAT-POSE-01): every character on every kind of
## chair, from the side and from the game camera angle (needs a window, not headless).
## Run: Godot --path godot -s res://tests/capture_seated_pose.gd -- --out=<dir>
##      [--world]                             inside the mansion instead of the studio
##      [--glb=<absolute .glb>[@scale],...]   chairs from outside the project

const CharacterScript := preload("res://scripts/character_2d_in_3d.gd")
const IDS := ["master", "hermes", "claude", "antigravity", "codex"]
const ANIMS := ["sitting", "sitting", "working", "thinking", "using_tools"]
const FILES := ["furniture_dining_chair", "chair", "furniture_armchair_velvet", "furniture_sofa_emerald", "sofa", "bench_garden"]

var out_dir := "user://seated"
var extra: PackedStringArray = []
var world := false
var stage: Node3D
var cam: Camera3D


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
		elif arg == "--world":
			world = true
		elif arg.begins_with("--glb="):
			extra = arg.trim_prefix("--glb=").split(",", false)
	call_deferred("_run")


func _load_model(spec: String) -> Node3D:
	if not spec.contains("/"):
		return (load("res://assets/models/%s.glb" % spec) as PackedScene).instantiate() as Node3D
	var parts := spec.split("@")
	var doc := GLTFDocument.new()
	var state := GLTFState.new()
	if doc.append_from_file(parts[0], state) != OK:
		return null
	var n := doc.generate_scene(state) as Node3D
	if parts.size() > 1:
		n.scale = Vector3.ONE * float(parts[1])
	return n


func _row(spec: String) -> void:
	var tag := spec.get_file().get_slice("@", 0).get_basename()
	stage = Node3D.new()
	root.add_child(stage)
	var actors: Array = []
	for i in IDS.size():
		var seat := Node3D.new()
		seat.name = "Seat%d" % i
		seat.position = Vector3(i * 1.3, 0.0, 0.0)
		stage.add_child(seat)
		var model := _load_model(spec)
		if model == null:
			print("SKIP ", spec)
			return
		seat.add_child(model)
		seat.add_to_group("mansion_seats")
		seat.set_meta("seat_info", {"id": seat.name, "kind": "chair", "local_seat_offset": Vector3(0, 0.16, 0), "local_front": Vector3(0, 0, 1)})
		var ch = CharacterScript.new()
		ch.character_id = IDS[i]
		ch.visual_character_id = IDS[i]
		ch.visual_agent_kind = IDS[i]
		stage.add_child(ch)
		ch.global_position = seat.global_position + Vector3(0, 0.16, 0)
		ch.sit_on(seat, seat.global_position, Vector3(0, 0, 1))
		ch.play_state_animation(ANIMS[i])
		actors.append(ch)
	var fit: Dictionary = stage.get_child(0).get_meta("seat_fit")
	print("FIT %s %s" % [tag, fit])
	await create_timer(1.2).timeout
	var mid := Vector3(2.6, 0.7, 0.0)
	for view in [["side", Vector3(0, 0.3, 0)], ["iso", Vector3.ZERO]]:
		for i in IDS.size():
			var s := stage.get_child(i * 2) as Node3D
			s.rotation.y = PI * 0.5 if view[0] == "side" else 0.0
			actors[i].sit_on(s, s.global_position, Vector3(0, 0, 1))
		cam.size = 1.75 if view[0] == "side" else 3.6
		cam.position = mid + (Vector3(0, 0.6, 12) if view[0] == "side" else Vector3(9, 9, 9))
		cam.look_at(mid)
		await create_timer(0.7).timeout
		await process_frame
		root.get_texture().get_image().save_png(out_dir.path_join("%s-%s.png" % [tag, view[0]]))
	stage.queue_free()
	await process_frame


## Seats that show the pose in the real rooms: [view, seats (ids in IDS order), clip].
const SHOTS := [
	["dining", ["DiningChair_S_1", "DiningChair_N_0", "DiningChair_N_1", "DiningChair_N_2", "DiningChair_E"], "sitting", 5.0],
	["office", ["Chair_office_ws_01", "Chair_office_ws_02", "Chair_office_ws_03", "Chair_office_ws_04", "Chair_office_ws_05"], "working", 6.0],
	["living", ["SofaEmerald_Main", "LivingSofa_Side", "", "", ""], "sitting", 5.0],
]

func _run_world() -> void:
	root.size = Vector2i(1600, 1000)
	var main: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.call("load_environment", "continuous_estate", Vector3(15.0, 0.5, 9.0), false)
	main.set("day_night_cycle_enabled", false)
	main.set("time_of_day_hours", 11.0)
	main.call("_apply_day_night_lighting")
	var master = main.get("master")
	var rig = main.get("cam_rig")
	var people: Array = [master]
	for id: String in IDS.slice(1):
		var ch = CharacterScript.new()
		ch.character_id = id
		ch.visual_character_id = id
		ch.visual_agent_kind = id
		master.get_parent().add_child(ch)
		people.append(ch)
	await create_timer(3.0).timeout
	var seats := {}
	for s: Node3D in get_nodes_in_group("mansion_seats"):
		seats[str(s.name)] = s
	for shot: Array in SHOTS:
		for i in IDS.size():
			var seat: Node3D = seats.get(shot[1][i])
			if seat == null:
				if shot[1][i] != "":
					print("NO SEAT ", shot[1][i])
				people[i].global_position = Vector3(0, 0.5, 60 + i)
				continue
			var at := seat.global_transform * Vector3(0, 0.16, 0)
			if i == 0:
				master.exit_furniture_anchor()
				master.global_position = at
				master.enter_furniture_anchor(at, "south", shot[2])
			else:
				people[i].global_position = at
				people[i].sit_on(seat, seat.global_position, seat.global_basis.z)
				people[i].play_state_animation(shot[2])
		rig.set_mode_by_name("follow", false)
		rig.set_ortho_size(shot[3])
		rig.snap_to_target()
		await create_timer(2.5).timeout
		root.get_texture().get_image().save_png(out_dir.path_join("world-%s.png" % shot[0]))
	quit(0)


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	if world:
		await _run_world()
		return
	root.size = Vector2i(1800, 560)
	var env := WorldEnvironment.new()
	env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR
	env.environment.background_color = Color(0.55, 0.6, 0.66)
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.environment.ambient_light_color = Color.WHITE
	env.environment.ambient_light_energy = 0.6
	root.add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-50, 35, 0)
	root.add_child(sun)
	var ground := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(40, 40)
	ground.mesh = plane
	root.add_child(ground)
	cam = Camera3D.new()
	cam.projection = Camera3D.PROJECTION_ORTHOGONAL
	root.add_child(cam)
	cam.current = true
	for spec: String in FILES + Array(extra):
		await _row(spec)
	quit(0)
