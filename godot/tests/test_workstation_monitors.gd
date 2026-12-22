extends SceneTree

## WS-MON-01: Monitor Crell model, dynamic screen and global replacement of the old computers.
##
## 1. WorkstationMonitor loads monitor_crell.glb, finds the "Screen" surface and puts the
##    screen shader on that surface only (body, stand and logo keep their materials).
## 2. The screen face has the Blender size (0.60 x 0.298 m) and faces +Z (towards the chair).
## 3. Wallpaper / last frame / live frame switching, frame texture reuse, clear_frame.
## 4. In the real world (main.tscn, continuous_estate) every computer is a Monitor Crell:
##    26 Office HQ stations + 3 mansion computers, no node left from computer.glb, every
##    monitor has a screen, a station id and an interaction volume with the
##    "Interagir com estação" prompt.
##
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_workstation_monitors.gd

var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: " + msg)
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _collect(node: Node, out: Array) -> void:
	out.append(node)
	for c in node.get_children():
		_collect(c, out)


func _run() -> void:
	# ---------------------------------------------------------------- 1. component
	var holder := Node3D.new()
	root.add_child(holder)
	var mon := WorkstationMonitor.spawn(holder, "PC_test", Vector3(1.0, 0.8, 2.0), 90.0, 0.9, "ws_test", "room_test", "Teste")
	await process_frame
	_assert(ResourceLoader.exists(WorkstationMonitor.MODEL_PATH), "monitor_crell.glb is imported")
	_assert(not mon.uses_fallback_model, "Monitor uses the Monitor Crell model, not the fallback")
	var screen := mon.get_screen_mesh()
	_assert(screen != null and str(screen.name).begins_with("Screen"), "Screen surface found in the GLB")
	var smat := screen.get_surface_override_material(0) if screen != null else null
	_assert(smat is ShaderMaterial and (smat as ShaderMaterial).shader.resource_path.ends_with("workstation_screen.gdshader"), "Screen surface uses the workstation screen shader")
	var all_nodes: Array = []
	_collect(mon, all_nodes)
	var others_with_shader := 0
	var body_meshes := 0
	for n in all_nodes:
		if n is MeshInstance3D and n != screen:
			body_meshes += 1
			var mi := n as MeshInstance3D
			for i in mi.get_surface_override_material_count():
				if mi.get_surface_override_material(i) == smat:
					others_with_shader += 1
	_assert(body_meshes >= 1 and others_with_shader == 0, "Body/logo meshes (%d) keep their own materials" % body_meshes)

	# ---------------------------------------------------------------- 2. geometry
	if screen != null:
		var aabb := screen.get_aabb()
		_assert(absf(aabb.size.x - 0.5998) < 0.01 and absf(aabb.size.y - 0.3374) < 0.01 and aabb.size.z < 0.01 and absf(aabb.size.x / aabb.size.y - 16.0 / 9.0) < 0.02, "Screen face is 0.60 x 0.337 m, 16:9 (27 in), and flat (%s)" % str(aabb.size))
		var arrays := screen.mesh.surface_get_arrays(0)
		var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
		var uvs: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
		_assert(normals.size() > 0 and normals[0].z > 0.95, "Screen normal faces +Z, towards the chair (%s)" % str(normals[0] if normals.size() > 0 else Vector3.ZERO))
		var umin := 1.0
		var umax := 0.0
		var vmin := 1.0
		var vmax := 0.0
		for uv in uvs:
			umin = minf(umin, uv.x)
			umax = maxf(umax, uv.x)
			vmin = minf(vmin, uv.y)
			vmax = maxf(vmax, uv.y)
		_assert(umin < 0.01 and umax > 0.99 and vmin < 0.01 and vmax > 0.99, "Screen UVs cover 0..1 (u %.2f..%.2f, v %.2f..%.2f)" % [umin, umax, vmin, vmax])
		# Seen from the front (looking along -Z) the viewer's right is +X and up is +Y; texture
		# u grows to the right and v grows downwards. A mirrored UV map shows pages backwards.
		var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		var du_dx := 0.0
		var dv_dy := 0.0
		for i in verts.size():
			du_dx += (uvs[i].x - 0.5) * verts[i].x
			dv_dy += (uvs[i].y - 0.5) * verts[i].y
		_assert(du_dx > 0.0, "Screen image is not mirrored: u grows to the viewer's right (%.4f)" % du_dx)
		_assert(dv_dy < 0.0, "Screen image is not upside down: v grows downwards (%.4f)" % dv_dy)
	var model_aabb := AABB()
	var first := true
	for n in all_nodes:
		if n is MeshInstance3D:
			var mi2 := n as MeshInstance3D
			var box := mon.global_transform.affine_inverse() * mi2.global_transform * mi2.get_aabb()
			model_aabb = box if first else model_aabb.merge(box)
			first = false
	_assert(absf(model_aabb.position.y) < 0.01 and absf(model_aabb.size.y - 0.517) < 0.02, "Model origin sits at the bottom of the stand, height 0.517 m (%s)" % str(model_aabb))

	# ---------------------------------------------------------------- 3. content
	var mat := smat as ShaderMaterial
	_assert(mon.get_shown_kind() == "" and float(mat.get_shader_parameter("power")) == 0.0, "No content yet: screen dark, nothing invented")
	var wall := WallpaperArt.texture_for(WallpaperArt.DEFAULT_SPEC)
	mon.set_wallpaper_texture(wall, "builtin:noir-veludo")
	_assert(mon.get_shown_kind() == "wallpaper" and mat.get_shader_parameter("screen_tex") == wall and int(mat.get_shader_parameter("content_kind")) == 0, "Wallpaper shown (cover mode)")
	var img := Image.create(320, 200, false, Image.FORMAT_RGB8)
	img.fill(Color(0.2, 0.4, 0.6))
	mon.set_frame_image(img, {"frameId": "f1", "sequence": 1}, false)
	_assert(mon.get_shown_kind() == "wallpaper", "Far mode keeps the wallpaper even when a frame exists")
	mon.set_display_mode("near")
	_assert(mon.get_shown_kind() == "frame" and int(mat.get_shader_parameter("content_kind")) == 1 and int(mat.get_shader_parameter("freshness")) == 1, "Near mode shows the last screenshot, marked as not live")
	var tex_before := mon.get_screen_texture()
	var rid_before := tex_before.get_rid()
	var img2 := Image.create(320, 200, false, Image.FORMAT_RGB8)
	img2.fill(Color(0.8, 0.1, 0.1))
	mon.set_frame_image(img2, {"frameId": "f2", "sequence": 2}, true)
	_assert(mon.get_screen_texture() == tex_before and mon.get_screen_texture().get_rid() == rid_before, "Same-size frame reuses the ImageTexture (update, no new texture)")
	_assert(int(mat.get_shader_parameter("freshness")) == 1, "A live frame is not shown as live outside interaction")
	mon.set_display_mode("interactive")
	_assert(int(mat.get_shader_parameter("freshness")) == 2, "Interactive + live capture shows the live badge")
	mon.show_click(Vector2(0.25, 0.5))
	_assert(float(mat.get_shader_parameter("cursor_alpha")) > 0.0 and float(mat.get_shader_parameter("click_age")) >= 0.0, "Real click event draws cursor and click mark")
	mon.set_frame_live(false)
	_assert(int(mat.get_shader_parameter("freshness")) == 1, "Capture stopped: frame marked as not live again")
	mon.clear_frame()
	_assert(mon.get_shown_kind() == "wallpaper" and float(mat.get_shader_parameter("cursor_alpha")) == 0.0, "clear_frame falls back to the wallpaper and hides the cursor")
	mon.set_display_mode("far")
	mon.show_click(Vector2(0.5, 0.5))
	_assert(float(mat.get_shader_parameter("cursor_alpha")) == 0.0, "No cursor is drawn over a wallpaper")
	mon.set_status_mode("review")
	_assert((mat.get_shader_parameter("status_color") as Color).a > 0.5, "Status 'review' shows the status line")
	var body := mon.get_node_or_null("StationInteract")
	_assert(body != null and body.is_in_group("interactables") and str(body.call("get_interact_prompt")).contains("Interagir com estação"), "Interaction volume in 'interactables' with the station prompt")
	holder.queue_free()
	await process_frame

	# ---------------------------------------------------------------- 4. world replacement
	var scene := load("res://scenes/main.tscn") as PackedScene
	var main_node := scene.instantiate()
	main_node.set("_persist_state_enabled", false)
	root.add_child(main_node)
	await process_frame
	main_node.call("load_environment", "continuous_estate", Vector3(102.0, 0.5, -12.0), false)
	await process_frame
	await physics_frame

	var everything: Array = []
	_collect(main_node, everything)
	var old_computers: Array[String] = []
	for n in everything:
		var sfp := str((n as Node).scene_file_path)
		if sfp.ends_with("computer.glb"):
			old_computers.append(str((n as Node).get_path()))
	_assert(old_computers.is_empty(), "No computer.glb instance left in the world (%s)" % str(old_computers.slice(0, 3)))

	var monitors := main_node.get_tree().get_nodes_in_group(WorkstationMonitor.GROUP)
	var ids := {}
	var with_screen := 0
	var with_body := 0
	for m in monitors:
		var wm := m as WorkstationMonitor
		ids[wm.workstation_id] = true
		if wm.get_screen_mesh() != null and wm.get_screen_material() != null:
			with_screen += 1
		var b := wm.get_node_or_null("StationInteract")
		if b != null and b.is_in_group("interactables"):
			with_body += 1
	_assert(monitors.size() >= 29, "At least 29 Monitor Crell stations in the world (%d)" % monitors.size())
	_assert(with_screen == monitors.size() and with_body == monitors.size(), "Every monitor has a dynamic screen and an interaction volume")
	_assert(not ids.has("") and ids.size() == monitors.size(), "Every monitor has its own station id")
	for wanted in ["mansion_vault_security", "mansion_tech_command", "mansion_master_exec", "office_ws_01", "office_qa_01", "office_ceo_desk"]:
		_assert(ids.has(wanted), "Station %s uses the new monitor" % wanted)
	var pc_screens := main_node.get_tree().get_nodes_in_group("office_pc_screens")
	var pc_on_monitor := 0
	for s in pc_screens:
		if bool((s as Node).get_meta("workstation_monitor", false)):
			pc_on_monitor += 1
	_assert(pc_screens.size() == 26 and pc_on_monitor == 26, "All 26 Office HQ screens are Monitor Crell screens (%d/%d)" % [pc_on_monitor, pc_screens.size()])

	# Monitors keep the desk-top heights of the old computers: 0.80 m on desk.glb and
	# 0.86 m on the tech desks, above the floor of their storey.
	var off_desk: Array[String] = []
	for m in monitors:
		var wm2 := m as WorkstationMonitor
		var local_y := wm2.position.y
		var ok := false
		for h in [0.80, 0.86]:
			if absf(fposmod(local_y, 1.0) - h) < 0.011 or absf(local_y - h) < 0.011:
				ok = true
		if not ok:
			off_desk.append("%s y=%.3f" % [wm2.workstation_id, local_y])
	_assert(off_desk.is_empty(), "Every monitor keeps its desk-top height (%s)" % str(off_desk.slice(0, 4)))

	print("\n=== test_workstation_monitors: %d passed, %d failed ===" % [_passes, _fails])
	quit(1 if _fails > 0 else 0)
