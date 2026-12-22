extends SceneTree

## Visual evidence for the modular characters (needs a window, not headless).
## Run: Godot --path godot --position 5000,5000 -s res://tests/capture_modular_characters.gd -- --out=<dir>
##      [--only=lineup,faces,turn,anims,gestures,heads,poses] [--presets=master,maid_classica]

const VisualScript := preload("res://scripts/characters/chibi_model_visual.gd")

var out_dir := "user://modular"
var only: PackedStringArray = []
var stage: Node3D
var cam: Camera3D


func _init() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out_dir = arg.trim_prefix("--out=")
		elif arg.begins_with("--only="):
			only = arg.trim_prefix("--only=").split(",")
	_run.call_deferred()


func _setup_stage() -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	root.size = Vector2i(1600, 900)
	root.msaa_3d = Viewport.MSAA_4X
	root.scaling_3d_scale = 2.0
	stage = Node3D.new()
	root.add_child(stage)
	var we := WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("dfe3f1")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("e8e6f6")
	env.ambient_light_energy = 0.66
	env.tonemap_mode = Environment.TONE_MAPPER_LINEAR
	we.environment = env
	stage.add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-42, 28, 0)
	sun.light_energy = 0.46
	sun.shadow_enabled = true
	stage.add_child(sun)
	var floor_mesh := MeshInstance3D.new()
	floor_mesh.mesh = PlaneMesh.new()
	(floor_mesh.mesh as PlaneMesh).size = Vector2(40, 40)
	var fm := StandardMaterial3D.new()
	fm.albedo_color = Color("cfd5ea")
	floor_mesh.material_override = fm
	stage.add_child(floor_mesh)
	cam = Camera3D.new()
	cam.projection = Camera3D.PROJECTION_ORTHOGONAL
	stage.add_child(cam)
	cam.current = true


func _view(center: Vector3, height: float, yaw_deg: float = 0.0, pitch_deg: float = 4.0) -> void:
	var d := Vector3(sin(deg_to_rad(yaw_deg)) * cos(deg_to_rad(pitch_deg)), sin(deg_to_rad(pitch_deg)), cos(deg_to_rad(yaw_deg)) * cos(deg_to_rad(pitch_deg)))
	cam.size = height
	cam.look_at_from_position(center + d * 8.0, center)


func _spawn(look: CharacterLook, at: Vector3, yaw: float = 0.0, anim: String = "idle") -> ChibiModelVisual:
	var v := VisualScript.new() as ChibiModelVisual
	if not v.setup("modular", {"look": look, "height_m": look.height_m}, null):
		push_error("setup failed")
		quit(1)
	stage.add_child(v)
	v.position = at
	v._target_yaw = yaw
	v.rotation.y = yaw
	v.play(anim, true)
	v.face.auto_blink = false
	return v


func _shot(tag: String, wait: float = 0.7) -> void:
	await create_timer(wait).timeout
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(out_dir.path_join(tag + ".png"))
	print("SHOT ", tag)


func _clear(list: Array) -> void:
	for v in list:
		v.queue_free()
	await process_frame


func _want(tag: String) -> bool:
	return only.is_empty() or only.has(tag)


func _run() -> void:
	_setup_stage()
	var presets: Array = ModuleLibrary.section("presets").keys()
	for arg in OS.get_cmdline_user_args(): # --presets=master,streamer
		if arg.begins_with("--presets="):
			presets = Array(arg.trim_prefix("--presets=").split(",", false))
	if _want("base"):
		var vs: Array = []
		var yaws := [0.0, 0.7, PI * 0.5, PI]
		for i in 4:
			var v := _spawn(CharacterLook.from_dict({}), Vector3(-1.62 + i * 1.08, 0, 0), yaws[i])
			v.set_process(false)
			v.anim_player.stop()
			for sk in v.find_children("*", "Skeleton3D", true, false):
				(sk as Skeleton3D).reset_bone_poses()
			vs.append(v)
		_view(Vector3(0, 0.66, 0), 2.45, 0, 0)
		await _shot("base")
		await _clear(vs)
		# the head turned step by step: shapes that only work from the front show up here
		vs = []
		for i in 8:
			var v := _spawn(CharacterLook.from_dict({}), Vector3(-0.9 + (i % 4) * 0.6, 0, 0), -deg_to_rad([0, 15, 31, 45, 60, 75, 90, 135][i]))
			v.set_process(false)
			v.anim_player.stop()
			for sk in v.find_children("*", "Skeleton3D", true, false):
				(sk as Skeleton3D).reset_bone_poses()
			v.visible = i < 4
			vs.append(v)
		_view(Vector3(0, 1.0, 0), 1.35, 0, 0)
		await _shot("base_turn_a")
		for i in 8:
			vs[i].visible = i >= 4
		await _shot("base_turn_b", 0.2)
		await _clear(vs)
		# same scale as the reference sheet, for the side by side comparison
		vs = []
		for i in 2:
			var v := _spawn(CharacterLook.from_dict({}), Vector3(-0.6 + i * 1.05, 0, 0), [0.0, -PI * 0.5][i])
			v.set_process(false)
			v.anim_player.stop()
			for sk in v.find_children("*", "Skeleton3D", true, false):
				(sk as Skeleton3D).reset_bone_poses()
			vs.append(v)
		_view(Vector3(0, 0.64, 0), 1.44, 0, 0)
		await _shot("base_reference_scale")
		await _clear(vs)
		vs = []
		var ex: Array = ModuleLibrary.section("expressions").keys()
		for i in ex.size():
			var v := _spawn(CharacterLook.from_dict({}), Vector3(-1.2 + (i % 5) * 0.6, 0.62 * (1 - int(i / 5.0)), -0.5 * (1 - int(i / 5.0))))
			v.anim_player.pause()
			v.face.set_expression(ex[i], true)
			vs.append(v)
		_view(Vector3(0, 1.28, 0), 1.72, 0, 0)
		await _shot("base_faces")
		await _clear(vs)
	if _want("lineup"):
		for page in range(ceili(presets.size() / 5.0)):
			var vs: Array = []
			for i in range(5):
				if page * 5 + i < presets.size():
					vs.append(_spawn(CharacterLook.preset(presets[page * 5 + i]), Vector3(-2.0 + i, 0, 0), 0.35))
					vs.append(_spawn(CharacterLook.preset(presets[page * 5 + i]), Vector3(-2.0 + i, -1.5, 0), PI + 0.35))
			_view(Vector3(0, -0.10, 0), 2.95, 0, 0)
			await _shot("lineup_%d" % page)
			await _clear(vs)
	if _want("turn"):
		for id in presets:
			var vs: Array = []
			for i in 4:
				vs.append(_spawn(CharacterLook.preset(id), Vector3(-1.5 + i, 0, 0), [0.0, 0.7, PI * 0.5, PI][i]))
			_view(Vector3(0, 0.66, 0), 2.3)
			await _shot("turn_" + id)
			await _clear(vs)
	if only.has("heads"): # three heads per picture: front, side and back
		for page in range(ceili(presets.size() / 3.0)):
			var vs: Array = []
			for i in range(page * 3, mini(page * 3 + 3, presets.size())):
				for k in 3:
					vs.append(_spawn(CharacterLook.preset(presets[i]), Vector3(-1.0 + k * 0.62 + (i % 3) * 0.02, -0.62 * (i % 3), -1.2 * (i % 3)), [0.0, PI * 0.5, PI][k]))
					vs[-1].visible = false
			for r in 3:
				for j in vs.size():
					vs[j].visible = int(j / 3.0) == r
					vs[j].position = Vector3(-0.62 + (j % 3) * 0.62, 0, 0)
				_view(Vector3(0, 1.10, 0), 1.05, 0, 0)
				if r * 3 < vs.size():
					await _shot("heads_" + str(presets[page * 3 + r]), 0.3)
			await _clear(vs)
	if only.has("mix"): # the Master in feminine pieces, and a maid in his: nothing is gendered
		var vs: Array = []
		var sets := [["master", "hair_long"], ["master", "hair_twintails", "maid_classic", "maid_headband"], ["master", "hair_bob", "sundress"], ["maid_classica", "waistcoat", "office_trousers", "oxfords", "overcoat"], ["maid_classica", "hair_tousled", "butler", "office_trousers"]]
		for i in sets.size():
			var look := CharacterLook.preset(sets[i][0])
			if i in [1, 2]:
				look.unequip("outer")
			if i >= 3:
				look.unequip("head")
			for id in sets[i].slice(1):
				look.equip(id)
			vs.append(_spawn(look, Vector3(-2.0 + i, 0, 0), 0.35))
		_view(Vector3(0, 0.66, 0), 2.6, 0, 4)
		await _shot("mix")
		await _clear(vs)
	if only.has("poses"): # the given presets seated, running and waving
		for clip in ["sit", "run", "wave"]:
			for page in range(ceili(presets.size() / 4.0)):
				var vs: Array = []
				for i in range(page * 4, mini(page * 4 + 4, presets.size())):
					vs.append(_spawn(CharacterLook.preset(presets[i]), Vector3(-1.5 + (i % 4), 0, 0), 0.6, clip))
				_view(Vector3(0, 0.62, 0), 2.2, 0, 10)
				await _shot("poses_%s_%d" % [clip, page], 0.45)
				await _clear(vs)
	if _want("faces"):
		var ex: Array = ModuleLibrary.section("expressions").keys()
		var vs: Array = []
		for i in ex.size():
			var look := CharacterLook.preset("maid_classica" if i % 2 == 0 else "casual_moletom")
			look.unequip("face")
			var v := _spawn(look, Vector3(-1.2 + (i % 5) * 0.6, -0.62 * int(i / 5.0), 0))
			v.anim_player.pause()
			v.face.set_expression(ex[i], true)
			vs.append(v)
			v.visible = i < 5
		_view(Vector3(0, 0.80, 0), 1.72)
		await _shot("faces_0")
		for page in range(1, ceili(vs.size() / 5.0)):
			for i in vs.size():
				vs[i].visible = int(i / 5.0) == page
				vs[i].position.y = 0
			await _shot("faces_%d" % page, 0.2)
		await _clear(vs)
	if _want("base_anims"):
		var clips := ["idle", "walk", "run", "work", "talk", "wave", "think", "sleep", "celebrate", "sit"]
		var vs: Array = []
		for i in clips.size():
			var v := _spawn(CharacterLook.from_dict({}), Vector3(-2.2 + (i % 5) * 1.1, 0, -3.2 * int(i / 5.0)), 0.45, clips[i])
			v.anim_player.play(clips[i])
			vs.append(v)
		_view(Vector3(0, 0.62, -1.6), 3.2, 0, 28)
		await _shot("base_anims", 0.85)
		await _clear(vs)
	if _want("legs"):
		# the poses that bend the legs most, where cloth and skin could cross
		for clip in ["sit", "run"]:
			for row in 2:
				var ids: Array = [["maid_classica", "maid_governanta", "executiva", "secretaria", "inverno"], ["maid_taisho", "verao", "pos_banho", "streamer", "analista"]][row]
				var vs: Array = []
				for i in ids.size():
					vs.append(_spawn(CharacterLook.preset(ids[i]), Vector3(-1.7 + i * 0.85, 0, 0), 0.6, clip))
				_view(Vector3(0, 0.62, 0), 2.45, 0, 12)
				await _shot("legs_%s_%d" % [clip, row], 0.45)
				await _clear(vs)
	if _want("lap"):
		var vs: Array = []
		var ids := ["executiva", "maid_classica", "verao", "secretaria", "maid_governanta", "inverno"]
		for i in ids.size():
			vs.append(_spawn(CharacterLook.preset(ids[i]), Vector3(-1.0 + (i % 3) * 1.0, 0, 0), [PI * 0.5, 0.9][int(i / 3.0)], "sit"))
			vs.append(_spawn(CharacterLook.preset(ids[i]), Vector3(-0.5 + (i % 3) * 1.0, 0, 0), 0.5, "sit"))
		for page in 2:
			for i in vs.size():
				vs[i].visible = int(i / 6.0) == page
			_view(Vector3(0.25, 0.42, 0), 1.65, 0, 14)
			await _shot("lap_%d" % page, 0.4)
		await _clear(vs)
	if _want("anims"):
		var clips := ["idle", "walk", "run", "sit", "work", "type", "talk", "wave", "think", "sleep", "celebrate", "read"]
		for id in ["maid_classica", "executiva", "inverno", "maid_governanta"]:
			var vs: Array = []
			for i in clips.size():
				var v := _spawn(CharacterLook.preset(id), Vector3(-2.2 + (i % 5) * 1.1, 0, -1.6 * int(i / 5.0)), 0.45, clips[i])
				v.anim_player.play(clips[i])
				vs.append(v)
			_view(Vector3(0, 0.85, -0.8), 3.6, 0, 28)
			await _shot("anims_" + id, 0.85)
			await _clear(vs)
	if _want("gestures"):
		# a gesture on top of another clip: wave walking, type and talk seated, think standing
		var vs: Array = []
		var rows := [["walk", "wave"], ["sit", "type"], ["sit", "wave"], ["run", "celebrate"], ["idle", "think"]]
		var ids := ["maid_classica", "analista", "casual_moletom", "maid_gatinha", "inverno"]
		for i in rows.size():
			var id: String = ids[i] if presets.has(ids[i]) else str(presets[i])
			var v := _spawn(CharacterLook.preset(id), Vector3(-2.0 + i, 0, 0), 0.45, rows[i][0])
			v.gesture(rows[i][1], 5.0)
			vs.append(v)
		_view(Vector3(0, 0.66, 0), 2.6, 0, 8)
		await _shot("gestures", 0.8)
		await _clear(vs)
	quit()
