extends SceneTree

## Headless automated test suite for Lot Continuity & WorldWind 2.0.
##
## Run:
## Godot_v4.7.2-stable_win64_console.exe --headless --path "D:\Github\AI MANSION\godot" -s res://tests/test_grass_lot_continuity_and_wind2.gd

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


static func _rs_float(param_name: String, fallback: float = 0.0) -> float:
	var v: Variant = RenderingServer.global_shader_parameter_get(param_name)
	return float(v) if v != null else fallback


static func _rs_vec2(param_name: String, fallback: Vector2 = Vector2.ZERO) -> Vector2:
	var v: Variant = RenderingServer.global_shader_parameter_get(param_name)
	return v as Vector2 if v is Vector2 else fallback


static func _ray_hits_ground(space: PhysicsDirectSpaceState3D, x: float, z: float) -> bool:
	var q := PhysicsRayQueryParameters3D.create(Vector3(x, 5.0, z), Vector3(x, -2.0, z))
	var hit: Dictionary = space.intersect_ray(q)
	return not hit.is_empty()


static func _color_approx(a: Color, b: Color, eps: float = 0.002) -> bool:
	return absf(a.r - b.r) <= eps and absf(a.g - b.g) <= eps and absf(a.b - b.b) <= eps


func _run_tests() -> void:
	await _test_lot_terrain_surface_and_shader_fix()
	await _test_ground_cover_mask_interpolation()
	await _test_world_space_continuity_in_grass_field()
	_test_world_wind2_scheduler()
	_test_shader_ocean_foam_verification()
	_finish()


# ------------------------------------------------------------------
# Test 1: Lot Terrain Surface & Shader Fix
# ------------------------------------------------------------------
func _test_lot_terrain_surface_and_shader_fix() -> void:
	print("--- Test Group 1: Lot Terrain Surface & Shader Fix ---")
	var world_root := Node3D.new()
	world_root.name = "TestLotSurfaceRoot"
	root.add_child(world_root)

	var lot_map := EstateLotMap.new()
	lot_map.setup_default()
	var lw := EstateLotWorld.new()
	lw.persist_enabled = false
	world_root.add_child(lw)
	lw.setup(lot_map, null, null)

	await process_frame
	await physics_frame
	await physics_frame

	var ground_root: Node = lw.get_node_or_null("LotGround")
	var preview_root: Node = lw.get_node_or_null("LotPreview")
	_assert(ground_root != null and preview_root != null, "EstateLotWorld creates LotGround and LotPreview")

	var unlocked_meshes: Array[MeshInstance3D] = []
	if ground_root != null:
		for body in ground_root.get_children():
			for child in body.get_children():
				if child is MeshInstance3D and child.has_meta(GroundCoverMask.TAG):
					unlocked_meshes.append(child as MeshInstance3D)

	var wild_meshes: Array[MeshInstance3D] = []
	var wild_has_collider := false
	if preview_root != null:
		for lot_holder in preview_root.get_children():
			if not str(lot_holder.name).begins_with("Available_") and not str(lot_holder.name).begins_with("Locked_"):
				continue
			for child in lot_holder.get_children():
				if child is MeshInstance3D and child.has_meta(GroundCoverMask.TAG):
					wild_meshes.append(child as MeshInstance3D)
				elif child is StaticBody3D or child is CollisionShape3D:
					wild_has_collider = true

	_assert(unlocked_meshes.size() > 0 and wild_meshes.size() > 0, "Collected unlocked (%d) and wild (%d) lot ground meshes" % [unlocked_meshes.size(), wild_meshes.size()])
	_assert(not wild_has_collider, "Wild lot ground slabs remain non-walkable without ground StaticBody3D/CollisionShape3D")

	var space := (world_root.get_world_3d() as World3D).direct_space_state
	_assert(not _ray_hits_ground(space, 36.0, 12.0), "Physics ray at available wild lot (36, 12) has no walkable ground collision")

	var ref_top_y := 0.0
	if not unlocked_meshes.is_empty():
		var u_box: AABB = unlocked_meshes[0].global_transform * unlocked_meshes[0].get_aabb()
		ref_top_y = u_box.end.y

	var max_height_diff := 0.0
	var untinted_all := true
	var bad_tint_desc := ""
	for mi in unlocked_meshes:
		var box: AABB = mi.global_transform * mi.get_aabb()
		max_height_diff = maxf(max_height_diff, absf(box.end.y - ref_top_y))
		var sm := mi.material_override as ShaderMaterial
		if sm == null:
			untinted_all = false
			bad_tint_desc = "missing ShaderMaterial on unlocked " + str(mi.name)
		else:
			var t_val: Variant = sm.get_shader_parameter("tint")
			var tint_col: Color = t_val as Color if t_val is Color else Color.WHITE
			if not _color_approx(tint_col, Color.WHITE):
				untinted_all = false
				bad_tint_desc = "unlocked tint=%s" % str(tint_col)

	for wmi in wild_meshes:
		var wbox: AABB = wmi.global_transform * wmi.get_aabb()
		max_height_diff = maxf(max_height_diff, absf(wbox.end.y - ref_top_y))
		var wsm := wmi.material_override as ShaderMaterial
		if wsm == null:
			untinted_all = false
			bad_tint_desc = "missing ShaderMaterial on wild " + str(wmi.name)
		else:
			var wt_val: Variant = wsm.get_shader_parameter("tint")
			var wtint_col: Color = wt_val as Color if wt_val is Color else Color.WHITE
			if not _color_approx(wtint_col, Color.WHITE):
				untinted_all = false
				bad_tint_desc = "wild tint=%s" % str(wtint_col)

	_assert(max_height_diff < 0.001, "Wild and unlocked lot ground top Y are flush within 0.001 m (max diff=%.5f m)" % max_height_diff)
	_assert(untinted_all, "All lot ground slabs share unified Color.WHITE tint (%s)" % ("ok" if untinted_all else bad_tint_desc))

	var ground_shader := FileAccess.get_file_as_string("res://shaders/lawn_ground.gdshader")
	_assert(ground_shader != "", "lawn_ground.gdshader readable")
	var vert_fn := _extract_glsl_function(ground_shader, "vertex")
	var frag_fn := _extract_glsl_function(ground_shader, "fragment")
	var light_fn := _extract_glsl_function(ground_shader, "light")
	_assert(vert_fn != "" and not vert_fn.contains("pl_cloud"), "lawn_ground.gdshader does NOT evaluate pl_cloud in vertex()")
	_assert(frag_fn.contains("pl_cloud") or light_fn.contains("pl_cloud"), "lawn_ground.gdshader evaluates pl_cloud in fragment()/light()")

	world_root.queue_free()
	EstateLotMap.active = null
	await process_frame


# ------------------------------------------------------------------
# Test 2: GroundCoverMask Smooth Interpolation
# ------------------------------------------------------------------
func _test_ground_cover_mask_interpolation() -> void:
	print("--- Test Group 2: GroundCoverMask Smooth Interpolation ---")
	var temp_root := Node3D.new()
	temp_root.name = "TestMaskRoot"
	root.add_child(temp_root)

	var west_lot := MeshInstance3D.new()
	west_lot.name = "WestLawn"
	var wbm := BoxMesh.new()
	wbm.size = Vector3(12.0, 0.30, 12.0)
	west_lot.mesh = wbm
	west_lot.position = Vector3(-6.0, -0.15, 0.0)
	west_lot.set_meta(GroundCoverMask.TAG, "grass")
	west_lot.set_meta("grass_density", 1.0)
	temp_root.add_child(west_lot)

	var east_lot := MeshInstance3D.new()
	east_lot.name = "EastWild"
	var ebm := BoxMesh.new()
	ebm.size = Vector3(12.0, 0.30, 12.0)
	east_lot.mesh = ebm
	east_lot.position = Vector3(6.0, -0.15, 0.0)
	east_lot.set_meta(GroundCoverMask.TAG, "grass_wild")
	east_lot.set_meta("grass_density", 0.4)
	temp_root.add_child(east_lot)

	await process_frame

	var mask := GroundCoverMask.new()
	mask.include_building_footprints = false
	mask.build(temp_root)
	_assert(mask.has_data(), "GroundCoverMask built successfully for 2-lot border test")

	var has_wild_blend := mask.has_method("wild_blend_at")
	var has_density_scale := mask.has_method("density_scale_at")
	_assert(has_wild_blend, "GroundCoverMask exposes wild_blend_at(x, z)")
	_assert(has_density_scale, "GroundCoverMask exposes density_scale_at(x, z)")

	if has_wild_blend:
		var wb_deep_lawn := float(mask.call("wild_blend_at", -6.0, 0.0))
		var wb_m1 := float(mask.call("wild_blend_at", -1.0, 0.0))
		var wb_m05 := float(mask.call("wild_blend_at", -0.5, 0.0))
		var wb_0 := float(mask.call("wild_blend_at", 0.0, 0.0))
		var wb_p05 := float(mask.call("wild_blend_at", 0.5, 0.0))
		var wb_p1 := float(mask.call("wild_blend_at", 1.0, 0.0))
		var wb_deep_wild := float(mask.call("wild_blend_at", 6.0, 0.0))

		_assert(absf(wb_deep_lawn) <= 0.02, "wild_blend_at(-6, 0) deep inside lawn is ~0.0 (%.3f)" % wb_deep_lawn)
		_assert(absf(wb_deep_wild - 1.0) <= 0.02, "wild_blend_at(6, 0) deep inside wild is ~1.0 (%.3f)" % wb_deep_wild)
		var border_smooth := (wb_0 >= 0.15 and wb_0 <= 0.85) or (wb_m05 >= 0.15 and wb_m05 <= 0.85) or (wb_p05 >= 0.15 and wb_p05 <= 0.85)
		_assert(border_smooth, "wild_blend_at transitions smoothly in 0.15..0.85 near border (x=-0.5:%.3f, x=0:%.3f, x=0.5:%.3f)" % [wb_m05, wb_0, wb_p05])
		var mono_up := wb_deep_lawn <= wb_m1 and wb_m1 <= wb_m05 and wb_m05 <= wb_0 and wb_0 <= wb_p05 and wb_p05 <= wb_p1 and wb_p1 <= wb_deep_wild and wb_p1 > wb_m1 + 0.1
		_assert(mono_up, "wild_blend_at increases monotonically across border")

	if has_density_scale:
		var ds_deep_lawn := float(mask.call("density_scale_at", -6.0, 0.0))
		var ds_m1 := float(mask.call("density_scale_at", -1.0, 0.0))
		var ds_0 := float(mask.call("density_scale_at", 0.0, 0.0))
		var ds_p1 := float(mask.call("density_scale_at", 1.0, 0.0))
		var ds_deep_wild := float(mask.call("density_scale_at", 6.0, 0.0))

		_assert(absf(ds_deep_lawn - 1.0) <= 0.03, "density_scale_at(-6, 0) inside 1.0 lot is ~1.0 (%.3f)" % ds_deep_lawn)
		_assert(absf(ds_deep_wild - 0.4) <= 0.03, "density_scale_at(6, 0) inside 0.4 lot is ~0.4 (%.3f)" % ds_deep_wild)
		_assert(ds_0 > 0.45 and ds_0 < 0.95, "density_scale_at(0, 0) interpolates smoothly between 1.0 and 0.4 (%.3f)" % ds_0)
		_assert(ds_deep_lawn >= ds_m1 and ds_m1 >= ds_0 and ds_0 >= ds_p1 and ds_p1 >= ds_deep_wild and ds_m1 > ds_p1 + 0.05, "density_scale_at decreases smoothly across boundary")

	temp_root.queue_free()
	await process_frame


# ------------------------------------------------------------------
# Test 3: World-Space Continuity in GrassField
# ------------------------------------------------------------------
func _test_world_space_continuity_in_grass_field() -> void:
	print("--- Test Group 3: World-Space Continuity in GrassField ---")
	var ps := load("res://scenes/grass_lot_continuity_showcase.tscn") as PackedScene
	_assert(ps != null, "grass_lot_continuity_showcase.tscn loads cleanly")
	if ps == null:
		return

	var showcase := ps.instantiate() as Node3D
	_assert(showcase != null and showcase.get_script() != null, "GrassLotContinuityShowcase instantiates")
	if showcase == null:
		return
	root.add_child(showcase)
	await process_frame
	showcase.call("set_auto_tick_wind", false)
	showcase.call("configure_lots", "identical")
	await process_frame

	var gf: GrassField = showcase.call("get_grass_field") as GrassField
	_assert(gf != null, "Showcase owns a GrassField instance")
	if gf == null:
		showcase.queue_free()
		return

	var positions: PackedVector3Array = gf.get_tuft_positions()
	_assert(positions.size() > 500, "Identical 4-lot showcase scatters tufts (%d)" % positions.size())

	# Spatial hash check (0.05 m cells) for duplicate tufts < 0.02 m apart.
	var dup_count := _count_close_tufts(positions, 0.02)
	_assert(dup_count == 0, "Zero duplicate tufts (< 0.02 m) across 4-lot seams (found %d)" % dup_count)

	# Seam density inside 2 m center cross band ([-10..10] core) vs interior density.
	var density_stats := _measure_seam_vs_interior_density(positions)
	var seam_dens := float(density_stats["seam_density"])
	var int_dens := float(density_stats["interior_density"])
	var rel_diff := absf(seam_dens - int_dens) / maxf(int_dens, 0.001)
	_assert(int_dens > 1.0 and rel_diff <= 0.15, "Identical center 2m seam density matches interior within +/-15%% (seam=%.2f/m2, int=%.2f/m2, diff=%.1f%%)" % [seam_dens, int_dens, rel_diff * 100.0])

	# Different seeds mode must also preserve continuity with zero seams.
	showcase.call("configure_lots", "different_seeds")
	await process_frame
	var seed_positions: PackedVector3Array = gf.get_tuft_positions()
	var seed_dups := _count_close_tufts(seed_positions, 0.02)
	var seed_stats := _measure_seam_vs_interior_density(seed_positions)
	var seed_rel := absf(float(seed_stats["seam_density"]) - float(seed_stats["interior_density"])) / maxf(float(seed_stats["interior_density"]), 0.001)
	_assert(seed_dups == 0 and seed_rel <= 0.15, "Different seeds mode maintains world-space continuity (dups=%d, diff=%.1f%%)" % [seed_dups, seed_rel * 100.0])

	# Runtime reconfiguration of SE lot only.
	showcase.call("configure_lots", "identical")
	await process_frame
	var counts_before: Dictionary = showcase.call("get_quadrant_tuft_counts", 1.0) as Dictionary
	var nw_before: int = int(counts_before["NW"])
	var se_before: int = int(counts_before["SE"])

	showcase.call("configure_lots", "runtime_change")
	await process_frame
	var counts_after: Dictionary = showcase.call("get_quadrant_tuft_counts", 1.0) as Dictionary
	var nw_after: int = int(counts_after["NW"])
	var se_after: int = int(counts_after["SE"])

	_assert(nw_after == nw_before, "Runtime SE change preserves distant NW quadrant tuft count (%d == %d)" % [nw_after, nw_before])
	_assert(se_after > 0 and se_after < int(float(se_before) * 0.75), "Runtime SE change reduces SE tuft count smoothly (%d -> %d)" % [se_before, se_after])

	showcase.queue_free()
	await process_frame


static func _count_close_tufts(positions: PackedVector3Array, min_dist: float) -> int:
	var cell_size := maxf(min_dist * 2.5, 0.05)
	var grid: Dictionary = {} # Vector2i -> Array[Vector2]
	var min_d2 := min_dist * min_dist
	var dups := 0
	for p in positions:
		var xz := Vector2(p.x, p.z)
		var cx := int(floor(xz.x / cell_size))
		var cz := int(floor(xz.y / cell_size))
		var found_dup := false
		for dz in range(-1, 2):
			for dx in range(-1, 2):
				var key := Vector2i(cx + dx, cz + dz)
				if not grid.has(key):
					continue
				var bucket: Array = grid[key] as Array
				for q_v in bucket:
					var q: Vector2 = q_v as Vector2
					if xz.distance_squared_to(q) < min_d2:
						dups += 1
						found_dup = true
						break
				if found_dup:
					break
			if found_dup:
				break
		var own_key := Vector2i(cx, cz)
		if not grid.has(own_key):
			grid[own_key] = []
		(grid[own_key] as Array).append(xz)
	return dups


static func _measure_seam_vs_interior_density(positions: PackedVector3Array) -> Dictionary:
	var seam_count := 0
	var interior_count := 0
	for p in positions:
		var ax := absf(p.x)
		var az := absf(p.z)
		if ax > 10.0 or az > 10.0:
			continue
		if ax < 1.0 or az < 1.0:
			seam_count += 1
		elif ax >= 2.0 and az >= 2.0:
			interior_count += 1
	# Inside [-10..10]x[-10..10]: seam cross = 2*20 + 2*20 - 2*2 = 76 m^2; interior 4*(8*8) = 256 m^2.
	return {
		"seam_count": seam_count,
		"interior_count": interior_count,
		"seam_density": float(seam_count) / 76.0,
		"interior_density": float(interior_count) / 256.0,
	}


# ------------------------------------------------------------------
# Test 4: WorldWind 2.0 3-Period Scheduler
# ------------------------------------------------------------------
func _test_world_wind2_scheduler() -> void:
	print("--- Test Group 4: WorldWind 2.0 3-Period Scheduler ---")
	var globals := RenderingServer.global_shader_parameter_get_list()
	for g in ["wind_strong_strength", "wind_gust_scroll", "wind_strong_scroll", "wind_gust_offset"]:
		_assert(globals.has(g), "Global shader parameter '%s' registered" % g)

	var has_seed := _has_static_method(WorldWind, "set_seed")
	var has_mod := _has_static_method(WorldWind, "trigger_moderate_gust")
	var has_strong := _has_static_method(WorldWind, "trigger_strong_wind")
	var has_reset := _has_static_method(WorldWind, "reset_to_breeze")
	_assert(has_seed and has_mod and has_strong and has_reset, "WorldWind exposes set_seed, trigger_moderate_gust, trigger_strong_wind, reset_to_breeze")
	if not (has_seed and has_mod and has_strong and has_reset):
		return

	(WorldWind as Script).call("set_seed", 42)
	WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
	WorldWind.tick(0.0)

	var dt := 0.25
	var min_breeze := INF
	var gust_events: Array[Dictionary] = []
	var strong_events: Array[Dictionary] = []
	var gust_active := false
	var gust_start := 0.0
	var gust_offset_at_start := Vector2.ZERO
	var strong_active := false
	var strong_start := 0.0

	# Step 150s for periods 1-2; period 3 (WorldWind 3: first front at 70-150 s, 14-24 s
	# long) needs the run to reach 150 + 24 s plus a tail.
	for step in range(780):
		var t := float(step) * dt
		WorldWind.tick(dt)
		var breeze := WorldWind.breeze_strength
		var gust := WorldWind.gust_strength
		var strong := WorldWind.strong_strength
		var g_offset := WorldWind.gust_offset

		if t <= 150.0:
			min_breeze = minf(min_breeze, breeze)

		if not gust_active and gust > 0.05 and t <= 150.0:
			gust_active = true
			gust_start = t
			gust_offset_at_start = g_offset
		elif gust_active and gust <= 0.02:
			gust_active = false
			gust_events.append({"start": gust_start, "end": t, "dur": t - gust_start, "offset": gust_offset_at_start})

		if not strong_active and strong > 0.05 and t <= 151.0:
			strong_active = true
			strong_start = t
		elif strong_active and strong <= 0.02:
			strong_active = false
			strong_events.append({"start": strong_start, "end": t, "dur": t - strong_start})

	_assert(min_breeze > 0.0, "Period 1 breeze_strength remains strictly > 0.0 across 150s (min=%.3f)" % min_breeze)
	_assert(gust_events.size() >= 3, "Period 2 moderate gust activates multiple times in 150s (count=%d)" % gust_events.size())

	var gust_dur_ok := not gust_events.is_empty()
	var gust_int_ok := gust_events.size() >= 2
	var unique_offsets: Array[Vector2] = []
	for i in range(gust_events.size()):
		var ev: Dictionary = gust_events[i] as Dictionary
		var dur := float(ev["dur"])
		if dur < 2.5 or dur > 7.5:
			gust_dur_ok = false
		var off: Vector2 = ev["offset"] as Vector2
		var seen := false
		for u in unique_offsets:
			if u.distance_to(off) < 0.01:
				seen = true
				break
		if not seen:
			unique_offsets.append(off)
		if i > 0:
			var prev: Dictionary = gust_events[i - 1] as Dictionary
			var start_delta := float(ev["start"]) - float(prev["start"])
			var gap := float(ev["start"]) - float(prev["end"])
			var in_window := (start_delta >= 7.5 and start_delta <= 25.5) or (gap >= 7.5 and gap <= 25.5)
			if not in_window:
				gust_int_ok = false
	_assert(gust_dur_ok, "Period 2 gust durations lie inside [3.0, 7.0] s window (+/-0.5s ramp tolerance)")
	_assert(gust_int_ok, "Period 2 gust intervals lie inside [8.0, 25.0] s window")
	_assert(unique_offsets.size() >= 2, "Period 2 gust_offset varies across events (%d distinct offsets)" % unique_offsets.size())

	_assert(strong_events.size() >= 1, "Period 3 strong global wind activates within [70, 150] s window (count=%d)" % strong_events.size())
	if not strong_events.is_empty():
		var sev0: Dictionary = strong_events[0] as Dictionary
		var s_start := float(sev0["start"])
		var s_dur := float(sev0["dur"])
		_assert(s_start >= 69.5 and s_start <= 150.5, "Period 3 first activation in [70.0, 150.0] s (t=%.2f s)" % s_start)
		_assert(s_dur >= 12.5 and s_dur <= 24.5, "Period 3 duration in [14.0, 24.0] s, ramps included (dur=%.2f s)" % s_dur)

	# Overlap test: moderate gust + strong global wind composed without spikes.
	WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
	(WorldWind as Script).call("trigger_moderate_gust", 1.0)
	(WorldWind as Script).call("trigger_strong_wind", 1.0)
	var max_gust_ov := 0.0
	var max_strong_ov := 0.0
	var max_total_ov := 0.0
	var finite_ok := true
	for _i in range(12):
		WorldWind.tick(0.25)
		var g_ov := WorldWind.gust_strength
		var s_ov := WorldWind.strong_strength
		var tot_ov := WorldWind.current_strength
		if is_nan(g_ov) or is_nan(s_ov) or is_nan(tot_ov) or is_inf(tot_ov):
			finite_ok = false
		max_gust_ov = maxf(max_gust_ov, g_ov)
		max_strong_ov = maxf(max_strong_ov, s_ov)
		max_total_ov = maxf(max_total_ov, tot_ov)
	_assert(finite_ok and max_gust_ov > 0.1 and max_strong_ov > 0.1 and max_total_ov <= 2.6, "Moderate + strong wind overlap composes cleanly and stays bounded (gust=%.2f, strong=%.2f, total=%.2f)" % [max_gust_ov, max_strong_ov, max_total_ov])

	# Reset to breeze.
	(WorldWind as Script).call("reset_to_breeze")
	for _i in range(24):
		WorldWind.tick(0.25)
	var rb_breeze := WorldWind.breeze_strength
	var rb_gust := WorldWind.gust_strength
	var rb_strong := WorldWind.strong_strength
	_assert(rb_breeze > 0.0 and rb_gust <= 0.05 and rb_strong <= 0.05, "reset_to_breeze() returns smoothly to Period 1 breeze (breeze=%.2f, gust=%.2f, strong=%.2f)" % [rb_breeze, rb_gust, rb_strong])

	# Zero wind clears all 3 periods.
	WorldWind.apply(0.0, 1.0, WorldWind.DEFAULT_DIRECTION)
	WorldWind.tick(0.25)
	var z_str := WorldWind.current_strength
	var z_breeze := WorldWind.breeze_strength
	var z_gust := WorldWind.gust_strength
	var z_strong := WorldWind.strong_strength
	_assert(is_zero_approx(z_str) and is_zero_approx(z_breeze) and is_zero_approx(z_gust) and is_zero_approx(z_strong), "Zero wind clears all periods (str=%.3f, breeze=%.3f, gust=%.3f, strong=%.3f)" % [z_str, z_breeze, z_gust, z_strong])

	WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)


# ------------------------------------------------------------------
# Test 5: Shader Ocean-Foam Verification
# ------------------------------------------------------------------
func _test_shader_ocean_foam_verification() -> void:
	print("--- Test Group 5: Shader Ocean-Foam Verification ---")
	var inc_src := FileAccess.get_file_as_string("res://shaders/painted_lawn.gdshaderinc")
	_assert(inc_src != "", "painted_lawn.gdshaderinc readable")
	_assert(inc_src.contains("pl_foam_front"), "painted_lawn.gdshaderinc defines pl_foam_front")
	_assert(inc_src.contains("pl_wind_field"), "painted_lawn.gdshaderinc defines pl_wind_field")
	_assert(not inc_src.contains("sin((along + warp)"), "painted_lawn.gdshaderinc removes periodic sin((along + warp) wave bands")

	for shader_path in [
		"res://shaders/grass_tuft.gdshader",
		"res://shaders/meadow_flower.gdshader",
		"res://shaders/foliage_wind.gdshader",
	]:
		var src := FileAccess.get_file_as_string(shader_path)
		_assert(src != "", "%s readable" % shader_path)
		_assert(src.contains("pl_wind_field") or src.contains("wind_strong_strength"), "%s references pl_wind_field or wind_strong_strength" % shader_path)


func _finish() -> void:
	if _failures.is_empty():
		print("ALL LOT CONTINUITY AND WORLDWIND 2.0 TESTS PASSED")
		quit(0)
	else:
		push_error("FAILED TESTS (%d): %s" % [_failures.size(), ", ".join(_failures)])
		quit(1)
