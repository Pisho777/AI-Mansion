extends SceneTree

## Visual evidence for the pet character creator in the real game window (not headless).
## Run: Godot_v4.7.2-stable_win64_console.exe --path godot -s res://tests/capture_pets.gd -- --out=<dir>
## (set APPDATA to a temp folder so user:// does not touch real data)
## Saves: the household of pets in different looks on the lawn, a close-up, their poses,
## the customizer panel and pets inside the mansion; prints FPS / draw calls.

var out_dir := "user://pet_captures"

const LOOKS := [
	["Pipoca", {"base": "dog", "coat": "c9935a", "accent": "f6ead8", "pattern": "bicolor", "items": {"neck": {"id": "bandana", "color": "3f7fd1"}}}],
	["Biscoito", {"base": "cat", "coat": "e89e52", "accent": "fbefe0", "pattern_color": "b5601f", "pattern": "tabby", "eyes": "6aa84f", "items": {"neck": {"id": "collar", "color": "d0473f"}}}],
	["Pingo", {"base": "dog", "coat": "fbf8f2", "accent": "fbf8f2", "pattern_color": "2a2526", "pattern": "spots", "pattern_scale": 1.3, "items": {"head": {"id": "party_hat", "color": "f2c14e"}, "body": {"id": "sweater", "color": "d0473f"}}}],
	["Duquesa", {"base": "cat", "coat": "f6ead8", "accent": "f6ead8", "pattern_color": "5a3b24", "pattern": "points", "eyes": "4f8fd6", "items": {"head": {"id": "crown", "color": "f0c24f"}, "body": {"id": "cape", "color": "7a5cc4"}}}],
	["Frajola", {"base": "cat", "coat": "2a2526", "accent": "fbf8f2", "pattern": "bicolor", "eyes": "d69a2d", "items": {"face": {"id": "glasses", "color": "2e2a33"}, "neck": {"id": "bowtie", "color": "d0473f"}}}],
	["Fubá", {"base": "dog", "coat": "e0b86b", "accent": "f6ead8", "pattern": "solid", "items": {"head": {"id": "beanie", "color": "5fae6a"}, "body": {"id": "sweater", "color": "3f7fd1"}}}],
]


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
	call_deferred("_run")


func _wait(sec: float) -> void:
	await create_timer(sec).timeout


func _capture(name: String) -> void:
	await process_frame
	await process_frame
	var img := root.get_texture().get_image()
	var path := out_dir.path_join("pets-%s.png" % name)
	img.save_png(path)
	print("CAPTURE ", path)


func _stats(label: String, main: Node) -> void:
	var samples := 0.0
	for i in 20:
		await _wait(0.1)
		samples += Engine.get_frames_per_second()
	var draws := 0
	var sub := root.find_child("SubViewport", true, false) as SubViewport
	for vp in [root.get_viewport_rid(), sub.get_viewport_rid() if sub != null else RID()]:
		if vp.is_valid():
			draws += RenderingServer.viewport_get_render_info(vp, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME)
	print("STATS view=%s fps=%.1f draw_calls=%d" % [label, samples / 20.0, draws])


func _hold(pet: MansionPet, mood: String, pos: Vector3, yaw: float) -> void:
	pet.global_position = pos
	pet.home_position = pos
	pet.velocity = Vector3.ZERO
	pet.rotation.y = yaw
	pet._set_mood("greeting" if mood == "happy_hold" else mood)
	pet._dwell = 999.0
	pet._play_for_mood()


func _run() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	if FileAccess.file_exists("user://pets.json"):
		DirAccess.remove_absolute(ProjectSettings.globalize_path("user://pets.json"))
	var main := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.load_environment("continuous_estate", Vector3(0.0, 0.0, -0.5), false)
	await process_frame
	main.set("day_night_cycle_enabled", false)
	main.set("time_of_day_hours", 10.5)
	if main.has_method("_apply_day_night_lighting"):
		main.call("_apply_day_night_lighting")
	await _wait(1.0)
	var master: Node3D = main.get("master")
	var cam_rig = main.get("cam_rig")
	var pm: PetManager = main.get("pet_manager")
	pm.persist_enabled = false
	while pm.pets.size() < LOOKS.size():
		pm.adopt("dog")
	for i in LOOKS.size():
		var p: MansionPet = pm.pets[i]
		p.set_pet_name(LOOKS[i][0])
		p.set_appearance(CharacterAppearance.from_dict(LOOKS[i][1]))

	var base := Vector3(4.2, 0.02, 20.4)
	master.global_position = base + Vector3(-0.2, 0.0, -0.2)
	var moods := ["idle", "sitting", "happy_hold", "sitting", "idle", "idle"]
	var center := base + Vector3(-0.2, 0.0, -0.2)
	for i in pm.pets.size():
		var ang := deg_to_rad(-55.0 + i * 36.0)
		var pos := center + Vector3(cos(ang), 0.0, sin(ang)) * 1.45
		_hold(pm.pets[i], moods[i], pos, deg_to_rad(45.0) + (0.4 if i % 2 == 0 else -0.4))
	cam_rig.set_mode_by_name("follow", false)
	cam_rig.set_ortho_size(2.9)
	cam_rig.snap_to_target()
	await _wait(1.6)
	print("DEBUG master ", master.global_position, " pet0 ", pm.pets[0].global_position)
	for i in pm.pets.size():
		_hold(pm.pets[i], moods[i], pm.pets[i].global_position, pm.pets[i].rotation.y)
	await _capture("01-familia-jardim")
	await _stats("garden-6-pets", main)

	# close-up and poses: a row across the screen in front of the Master
	master.global_position = base + Vector3(-1.4, 0.0, -1.4)
	cam_rig.set_ortho_size(1.9)
	cam_rig.snap_to_target()
	var row_c := master.global_position + Vector3(0.75, 0.0, 0.75)
	var poses := ["sleeping", "sitting", "greeting", "idle", "sitting", "idle"]
	for i in pm.pets.size():
		var off := (i - 2.5) * 0.5
		_hold(pm.pets[i], poses[i], row_c + Vector3(off, 0.0, -off), deg_to_rad(45.0))
	await _wait(1.2)
	await _capture("02-close-poses")

	# walking and running across the lawn, Master out of greeting range
	master.global_position = base + Vector3(-3.0, 0.0, -3.0)
	cam_rig.set_ortho_size(2.6)
	for i in pm.pets.size():
		var p: MansionPet = pm.pets[i]
		if i in [1, 3, 5]:
			p._dwell = 0.0
			p.mood = "wandering"
			p._nav.target_position = p.global_position + Vector3(3.0, 0.0, 3.0)
	pm.pets[5].walk_speed = pm.pets[5].run_speed
	await _wait(0.8)
	master.global_position = pm.pets[3].global_position + Vector3(-1.5, 0.0, -1.5)
	cam_rig.snap_to_target()
	await _wait(0.15)
	await _capture("03-andando-correndo")

	# customizer panel
	var panel: PetCustomizerPanel = main.get("pet_panel")
	panel.open_panel(pm.pets[3])
	await _wait(1.2)
	await _capture("04-editor-duquesa")
	panel.set_slot_item("face", "glasses")
	panel.set_pattern("tabby")
	panel.set_channel_color("pattern_color", Color.html("6f7f96"))
	await _wait(0.8)
	await _capture("05-editor-edicao")
	panel.set_species("dog")
	panel._play_preview("sit")
	await _wait(1.2)
	await _capture("06-editor-especie-cao")
	panel.undo_changes()
	panel.close_panel()

	# indoors
	master.global_position = Vector3(-4.8, 0.55, 5.2)
	cam_rig.set_ortho_size(4.4)
	cam_rig.snap_to_target()
	await process_frame
	var mp: Vector3 = master.global_position
	for i in pm.pets.size():
		_hold(pm.pets[i], ["idle", "sleeping", "sitting", "idle", "greeting", "sitting"][i],
			mp + Vector3(-1.3 + (i % 3) * 1.2, 0.02, 0.9 + int(i / 3) * 1.0), 0.3 * i)
	await _wait(1.5)
	await _capture("07-dentro-da-mansao")
	await _stats("indoor-6-pets", main)
	quit(0)
