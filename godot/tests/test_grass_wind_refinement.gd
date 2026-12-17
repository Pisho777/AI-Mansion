extends SceneTree

## Headless automated tests for the grass, wind, shader, and wake refinement (Agent D).
##
## Run:
## Godot_v4.7.2-stable_win64_console.exe --headless --path "D:\Github\AI MANSION\godot" -s res://tests/test_grass_wind_refinement.gd

var _failures: Array[String] = []


func _init() -> void:
	call_deferred("_run_tests")


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)


static func _has_static_method(script_obj: Script, method_name: String) -> bool:
	if script_obj == null:
		return false
	for m in script_obj.get_script_method_list():
		if str(m.get("name", "")) == method_name:
			return true
	return false


static func _triangle_count(mesh: ArrayMesh) -> int:
	if mesh == null or mesh.get_surface_count() == 0:
		return 0
	var arrays := mesh.surface_get_arrays(0)
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	if indices.size() > 0:
		return indices.size() / 3
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	return verts.size() / 3


static func _extract_glsl_function(source: String, fn_name: String) -> String:
	var idx := source.find(fn_name + "(")
	if idx < 0:
		return ""
	var brace_start := source.find("{", idx)
	if brace_start < 0:
		return ""
	var depth := 0
	for i in range(brace_start, source.length()):
		var ch := source.substr(i, 1)
		if ch == "{":
			depth += 1
		elif ch == "}":
			depth -= 1
			if depth == 0:
				return source.substr(idx, i - idx + 1)
	return ""


func _run_tests() -> void:
	await _test_level_1_2_geometry()
	_test_world_wind_evolution()
	_test_shader_correctness_and_palette()
	await _test_level_3_grass_field_and_wake()
	await _test_showcase_scene_loads()
	_finish()


func _test_level_1_2_geometry() -> void:
	print("--- Test Group 1: Level 1 & 2 Geometry (GrassTuftMesh) ---")
	var has_lod := _has_static_method(GrassTuftMesh, "get_tuft_lod")
	_assert(has_lod, "GrassTuftMesh exposes get_tuft_lod(variant)")

	for variant in ["short", "tall", "wild"]:
		var base_mesh := GrassTuftMesh.get_tuft(variant)
		_validate_tuft_mesh(base_mesh, variant)
		if has_lod:
			var lod_mesh := (GrassTuftMesh as Script).call("get_tuft_lod", variant) as ArrayMesh
			_validate_tuft_mesh(lod_mesh, variant + "_lod")
			var base_tris := _triangle_count(base_mesh)
			var lod_tris := _triangle_count(lod_mesh)
			_assert(lod_tris > 0 and lod_tris < base_tris, "%s_lod has strictly fewer triangles (%d < %d)" % [variant, lod_tris, base_tris])

	await process_frame


func _validate_tuft_mesh(mesh: ArrayMesh, label: String) -> void:
	_assert(mesh != null and mesh.get_surface_count() > 0, "%s mesh exists and has surface 0" % label)
	if mesh == null or mesh.get_surface_count() == 0:
		return
	var arrays := mesh.surface_get_arrays(0)
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var norms: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var cols: PackedColorArray = arrays[Mesh.ARRAY_COLOR]
	_assert(verts.size() > 0 and verts.size() == cols.size() and verts.size() == norms.size(), "%s vertex/normal/color arrays match (%d)" % [label, verts.size()])
	if verts.is_empty():
		return

	var root_count := 0
	var bad_root_y := 0
	var tip_count := 0
	var bad_tip_y := 0
	var bad_normal_y := 0
	var q_pp := false
	var q_np := false
	var q_nn := false
	var q_pn := false
	var min_x := INF
	var max_x := -INF
	var min_z := INF
	var max_z := -INF

	for i in range(verts.size()):
		var v := verts[i]
		var n := norms[i]
		var h := cols[i].r
		min_x = minf(min_x, v.x)
		max_x = maxf(max_x, v.x)
		min_z = minf(min_z, v.z)
		max_z = maxf(max_z, v.z)
		if h <= 0.001:
			root_count += 1
			if absf(v.y) >= 0.001:
				bad_root_y += 1
		if h >= 0.99:
			tip_count += 1
			if v.y <= 0.10:
				bad_tip_y += 1
		if n.y <= 0.5:
			bad_normal_y += 1
		if v.x > 0.01 and v.z > 0.01:
			q_pp = true
		elif v.x < -0.01 and v.z > 0.01:
			q_np = true
		elif v.x < -0.01 and v.z < -0.01:
			q_nn = true
		elif v.x > 0.01 and v.z < -0.01:
			q_pn = true

	var quadrant_count := int(q_pp) + int(q_np) + int(q_nn) + int(q_pn)
	var x_span := max_x - min_x
	var z_span := max_z - min_z
	_assert(root_count > 0 and bad_root_y == 0, "%s all root vertices anchored at y=0 (%d roots, %d bad)" % [label, root_count, bad_root_y])
	_assert(tip_count > 0 and bad_tip_y == 0, "%s all tip vertices above 0.10m (%d tips, %d bad)" % [label, tip_count, bad_tip_y])
	if label.ends_with("_lod"):
		_assert(quadrant_count >= 3 and x_span > 0.05 and z_span > 0.05, "%s LOD blades are non-coplanar across 3+ XZ quadrants (q=%d, span=%.3fx%.3f)" % [label, quadrant_count, x_span, z_span])
	else:
		_assert(quadrant_count == 4, "%s blades span all 4 XZ quadrants (non-coplanar, q=%d)" % [label, quadrant_count])
	_assert(bad_normal_y == 0, "%s all normals upward-blended n.y > 0.5 (%d bad)" % [label, bad_normal_y])


func _test_world_wind_evolution() -> void:
	print("--- Test Group 2: WorldWind Evolution ---")
	var globals := RenderingServer.global_shader_parameter_get_list()
	var required_globals := [
		"wind_direction", "wind_strength", "wind_speed",
		"wind_scroll", "wind_cloud_scroll", "wind_phase",
		"wind_breeze_strength", "wind_gust_strength",
		"grass_actor_0", "grass_actor_1", "grass_actor_2", "grass_actor_3",
		"grass_wake_0", "grass_wake_1", "grass_wake_2", "grass_wake_3",
	]
	for g in required_globals:
		_assert(globals.has(g), "Global shader parameter '%s' registered" % g)

	WorldWind.apply(1.0, 1.0, Vector2(1.0, 0.0))
	WorldWind.tick(0.0)
	var rs_breeze = RenderingServer.global_shader_parameter_get("wind_breeze_strength")
	var breeze_on: float = float(rs_breeze) if rs_breeze != null else WorldWind.breeze_strength
	_assert(breeze_on > 0.0, "wind_breeze_strength > 0 when strength > 0 (%.3f)" % breeze_on)

	var rs_prev_scroll = RenderingServer.global_shader_parameter_get("wind_scroll")
	var prev_scroll: Vector2 = rs_prev_scroll if rs_prev_scroll is Vector2 else WorldWind.wind_scroll
	var mono_ok := true
	var min_gust := 999.0
	var max_gust := -999.0
	var max_gust_step := 0.0
	var rs_prev_gust = RenderingServer.global_shader_parameter_get("wind_gust_strength")
	var prev_gust: float = float(rs_prev_gust) if rs_prev_gust != null else WorldWind.gust_strength

	# Step across 30 seconds (600 * 0.05s) so gusts complete full calm/crest cycles and direction drifts.
	for _i in range(600):
		WorldWind.tick(0.05)
		var rs_cur_scroll = RenderingServer.global_shader_parameter_get("wind_scroll")
		var cur_scroll: Vector2 = rs_cur_scroll if rs_cur_scroll is Vector2 else WorldWind.wind_scroll
		var step_vec := cur_scroll - prev_scroll
		if step_vec.dot(WorldWind.current_direction) <= 0.0:
			mono_ok = false
		prev_scroll = cur_scroll

		var rs_g = RenderingServer.global_shader_parameter_get("wind_gust_strength")
		var g: float = float(rs_g) if rs_g != null else WorldWind.gust_strength
		min_gust = minf(min_gust, g)
		max_gust = maxf(max_gust, g)
		max_gust_step = maxf(max_gust_step, absf(g - prev_gust))
		prev_gust = g

	_assert(mono_ok, "wind_scroll advances monotonically along current_direction without backward snaps")
	_assert(min_gust < 0.30 and max_gust > 0.60 and max_gust_step < 0.15, "wind_gust_strength cycles smoothly between calm and crest (min=%.3f, max=%.3f, max_step=%.3f)" % [min_gust, max_gust, max_gust_step])

	# Zero wind check
	WorldWind.apply(0.0, 1.0, Vector2(1.0, 0.0))
	WorldWind.tick(0.1)
	var rs_z_str = RenderingServer.global_shader_parameter_get("wind_strength")
	var rs_z_breeze = RenderingServer.global_shader_parameter_get("wind_breeze_strength")
	var rs_z_gust = RenderingServer.global_shader_parameter_get("wind_gust_strength")
	var zero_str: float = float(rs_z_str) if rs_z_str != null else WorldWind.current_strength
	var zero_breeze: float = float(rs_z_breeze) if rs_z_breeze != null else WorldWind.breeze_strength
	var zero_gust: float = float(rs_z_gust) if rs_z_gust != null else WorldWind.gust_strength
	_assert(is_zero_approx(zero_str) and is_zero_approx(zero_breeze) and is_zero_approx(zero_gust), "Zero wind zeroes strength/breeze/gust (%.3f, %.3f, %.3f)" % [zero_str, zero_breeze, zero_gust])

	# Restore default wind
	WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)


func _test_shader_correctness_and_palette() -> void:
	print("--- Test Group 3: Shader Correctness & Palette Preservation ---")
	var inc_src := FileAccess.get_file_as_string("res://shaders/painted_lawn.gdshaderinc")
	_assert(inc_src != "", "painted_lawn.gdshaderinc readable")

	var streaks_fn := _extract_glsl_function(inc_src, "pl_streaks")
	_assert(streaks_fn != "" and not streaks_fn.contains("pl_wind_dir()"), "pl_streaks uses fixed brush direction (does not call pl_wind_dir())")

	var cloud_fn := _extract_glsl_function(inc_src, "pl_cloud")
	_assert(cloud_fn != "" and cloud_fn.contains("wind_cloud_scroll"), "pl_cloud uses wind_cloud_scroll")

	var gust_fn := _extract_glsl_function(inc_src, "pl_gust_wave")
	_assert(gust_fn != "" and gust_fn.contains("wind_scroll"), "pl_gust_wave exists and uses wind_scroll")

	var wakes_fn := _extract_glsl_function(inc_src, "pl_wakes_push")
	_assert(wakes_fn != "" and wakes_fn.contains("grass_wake_0"), "pl_wakes_push exists and uses grass_wake_0")

	var approved_palette := [
		"paint_deep : source_color = vec3(0.20, 0.44, 0.17)",
		"paint_mid : source_color = vec3(0.45, 0.69, 0.22)",
		"paint_light : source_color = vec3(0.68, 0.84, 0.29)",
		"paint_sun : source_color = vec3(0.90, 0.92, 0.47)",
		"paint_cool : source_color = vec3(0.22, 0.50, 0.46)",
		"shadow_tint : source_color = vec3(0.38, 0.52, 0.78)",
	]
	for p_decl in approved_palette:
		_assert(inc_src.contains(p_decl), "Approved palette uniform preserved: %s" % p_decl)

	var grass_src := FileAccess.get_file_as_string("res://shaders/grass_tuft.gdshader")
	_assert(grass_src != "", "grass_tuft.gdshader readable")
	_assert(grass_src.contains("pow(h, 2.0)"), "grass_tuft.gdshader uses root-locked pow(h, 2.0)")
	_assert(grass_src.contains("inverse(mat3(MODEL_MATRIX))"), "grass_tuft.gdshader preserves inverse(mat3(MODEL_MATRIX))")
	_assert(grass_src.contains("pl_gust_wave"), "grass_tuft.gdshader uses pl_gust_wave (wind_scroll)")
	_assert(grass_src.contains("pl_wakes_push"), "grass_tuft.gdshader uses pl_wakes_push (grass_wake_0..3)")
	_assert(grass_src.contains("void light()"), "grass_tuft.gdshader preserves void light()")


func _test_level_3_grass_field_and_wake() -> void:
	print("--- Test Group 4: Level 3 GrassField & Damped Wake ---")
	var grass := GrassField.new()
	grass.enabled = false
	root.add_child(grass)
	await process_frame

	var has_step := grass.has_method("step_actor_interaction")
	_assert(has_step, "GrassField exposes step_actor_interaction(delta)")
	if not has_step:
		grass.queue_free()
		return

	var actor := Node3D.new()
	actor.name = "TestMasterActor"
	actor.position = Vector3(2.0, 0.0, 2.0)
	actor.add_to_group("master_player")
	root.add_child(actor)
	await process_frame

	for _i in range(4):
		grass.call("step_actor_interaction", 0.05)

	var actor_u: Array = grass.actor_uniforms
	var wake_u = grass.get("wake_uniforms")
	_assert(actor_u.size() > 0 and (actor_u[0] as Vector4).w > 0.0, "actor_uniforms[0] activates with actor present (w=%.3f)" % (actor_u[0] as Vector4).w)
	_assert(wake_u != null and (wake_u as Array).size() > 0 and (wake_u[0] as Vector4).w > 0.0, "wake_uniforms[0] activates with actor present")

	# Move actor > 10m away and remove from group so wake decays independently
	actor.position = Vector3(20.0, 0.0, 20.0)
	actor.remove_from_group("master_player")
	for _i in range(4):
		grass.call("step_actor_interaction", 0.05) # 0.2s decay
	var wake_02 := ((grass.get("wake_uniforms") as Array)[0] as Vector4).w
	_assert(wake_02 > 0.05, "wake_uniforms[0].w retains depression after 0.2s (%.3f > 0.05)" % wake_02)

	for _i in range(60):
		grass.call("step_actor_interaction", 0.05) # +3.0s decay
	var wake_32 := ((grass.get("wake_uniforms") as Array)[0] as Vector4).w
	_assert(wake_32 < 0.05, "wake_uniforms[0].w decays cleanly toward 0.0 after 3.0s (%.4f)" % wake_32)

	actor.queue_free()
	grass.queue_free()
	await process_frame


func _test_showcase_scene_loads() -> void:
	print("--- Test Group 5: Showcase Scene Smoke Check ---")
	var ps := load("res://scenes/grass_wind_showcase.tscn") as PackedScene
	_assert(ps != null, "grass_wind_showcase.tscn loads cleanly")
	if ps == null:
		return
	var showcase := ps.instantiate() as Node3D
	_assert(showcase != null and showcase.get_script() != null, "grass_wind_showcase.tscn instantiates showcase root")
	if showcase == null:
		return
	root.add_child(showcase)
	await process_frame
	_assert(showcase.get("camera") != null and showcase.get("sun") != null and showcase.get("world_env") != null, "Showcase builds Camera3D, DirectionalLight3D, and WorldEnvironment")
	showcase.call("set_camera_preset", "wide")
	showcase.call("set_lighting_preset", "dusk")
	showcase.call("set_wind_preset", "north")
	showcase.call("set_wind_preset", "breeze")
	showcase.queue_free()
	await process_frame


func _finish() -> void:
	if _failures.is_empty():
		print("ALL GRASS WIND REFINEMENT TESTS PASSED")
		quit(0)
	else:
		push_error("FAILED TESTS (%d): %s" % [_failures.size(), ", ".join(_failures)])
		quit(1)
