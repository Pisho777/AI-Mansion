extends SceneTree

## VIS-B: 3D lawn, ground cover mask and wind. VIS-GRASS: painted lawn, actors, combing.
## Run: Godot_v4.7-stable_win64_console.exe --headless --path godot -s res://tests/test_vegetation.gd

var _failures: Array[String] = []
var _main: Node


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)


func _init() -> void:
	call_deferred("_run_tests")


func _wait(sec: float) -> void:
	await create_timer(sec).timeout
	await process_frame


func _run_tests() -> void:
	var scene := load("res://scenes/main.tscn") as PackedScene
	_main = scene.instantiate()
	_main.set("_persist_state_enabled", false)
	root.add_child(_main)
	await process_frame
	_main.call("load_environment", "continuous_estate", Vector3(0.0, 0.0, 11.0), false)
	await _wait(0.4)
	var grass := _main.get("grass_field") as GrassField
	_assert(grass != null, "GrassField attached to the estate")
	if grass == null:
		_finish()
		return
	var mask := grass.mask
	if OS.get_environment("VEG_DEBUG") != "":
		_debug_point(mask, Vector2(-8.5, 17.5))

	# Mask: lawns are grass, paths, plaza, terrace and the house are not.
	_assert(mask.allows_grass(-14.5, 18.0), "South lawn west grows grass")
	_assert(mask.allows_grass(10.0, 18.5), "South lawn east grows grass")
	_assert(not mask.allows_grass(0.0, 18.0), "No grass on the north-south path")
	_assert(not mask.allows_grass(-6.0, 15.5), "No grass on the east-west path (front plaza)")
	_assert(not mask.allows_grass(0.0, 12.0), "No grass on the fountain plaza")
	_assert(not mask.allows_grass(-6.0, 5.0), "No grass on the front terrace")
	_assert(not mask.allows_grass(0.0, -5.0), "No grass inside the house footprint")

	# Tufts: thousands, drawn with few MultiMesh instances, none on a blocked cell.
	var tufts := grass.get_tuft_count()
	_assert(tufts > 5000, "Lawn has thousands of tufts (%d)" % tufts)
	var mm_nodes := 0
	for b in grass.get_children():
		for c in b.get_children():
			if c is MultiMeshInstance3D:
				mm_nodes += 1
	_assert(mm_nodes < 400, "Tufts use few MultiMesh draws (%d nodes for %d tufts)" % [mm_nodes, tufts])
	var bad := 0
	for p in grass.get_tuft_positions():
		if not mask.allows_grass(p.x, p.z):
			bad += 1
	_assert(bad == 0, "No tuft stands on a path, floor or structure (%d bad)" % bad)
	var near_edge := 0
	for p in grass.get_tuft_positions():
		if mask.distance_at(p.x, p.z) < GrassField.EDGE_START:
			near_edge += 1
	_assert(near_edge == 0, "Tufts keep off the edge band (%d too close)" % near_edge)

	# Surfaces: a stone path placed with the Builder removes grass; removing it brings it back.
	var bw := _main.get("builder_world") as BuilderWorld
	var bc := _main.get("builder_controller") as BuilderController
	bw.clear_all()
	await _wait(0.3)
	var probe := Vector2(-14.5, 18.0)
	var before := _tufts_near(grass, probe, 0.9)
	for gz in range(32, 40, 2):
		bc.command_stack.execute_command(BuilderCommandStack.PlaceSurfaceTileCommand.new("stone", 0, Vector2i(-29, gz)), bw)
	await _wait(0.4)
	_assert(not mask.allows_grass(probe.x, probe.y), "Grass mask follows a placed stone surface")
	_assert(grass.last_rebuilt_blocks <= 2, "Only the touched lawn blocks were rebuilt (%d)" % grass.last_rebuilt_blocks)
	# Measured on the path itself (tile -29 spans x -14.5..-14.0): with the denser lawn
	# (VIS-GRASS) tufts may stand just outside the edge band, 0.16 m from the stones.
	var after := _tufts_near(grass, Vector2(-14.25, 18.0), 0.2)
	_assert(before > 0 and after == 0, "Tufts left the new path (%d -> %d)" % [before, after])
	bw.clear_all()
	await _wait(0.4)
	_assert(mask.allows_grass(probe.x, probe.y), "Grass comes back when the surface is removed")
	_assert(_tufts_near(grass, probe, 0.9) > 0, "Tufts regrow on the cleared ground")

	# Wind: shared global uniforms, adjustable.
	WorldWind.apply(WorldWind.strength_for("windy"), WorldWind.speed_for("fast"))
	_assert(is_equal_approx(WorldWind.strength, WorldWind.strength_for("windy")), "Wind strength preset applied")
	_assert(is_equal_approx(WorldWind.speed, WorldWind.speed_for("fast")), "Wind speed preset applied")
	_assert("wind_strength" in RenderingServer.global_shader_parameter_get_list(), "Wind is a global shader uniform shared by all vegetation")
	WorldWind.apply(1.0, 1.0)

	# Quality: density follows the graphics preset.
	grass.set_quality("low")
	await _wait(0.4)
	var low := grass.get_tuft_count()
	grass.set_quality("high")
	await _wait(0.4)
	_assert(low < grass.get_tuft_count(), "Low quality draws fewer tufts (%d < %d)" % [low, grass.get_tuft_count()])

	# VIS-GRASS: painted lawn. Ground and blades share one colour field and light model.
	var lawn := _find_named(_main, "Lawn_South") as MeshInstance3D
	var lawn_mat := (lawn.material_override if lawn != null and lawn.material_override != null else (lawn.get_active_material(0) if lawn != null else null)) as ShaderMaterial
	_assert(lawn_mat != null and lawn_mat.shader.resource_path.ends_with("lawn_ground.gdshader"), "House lawn uses the painted ground shader")
	var lot_ground := _find_prefix(_main, "Ground_") as Node
	var lot_mi: MeshInstance3D = null
	if lot_ground != null:
		for c in lot_ground.get_children():
			if c is MeshInstance3D:
				lot_mi = c
	_assert(lot_mi != null and lot_mi.material_override is ShaderMaterial, "Unlocked lot ground uses the painted ground shader")
	for g in ["grass_tuft", "lawn_ground", "meadow_flower"]:
		var code := FileAccess.get_file_as_string("res://shaders/%s.gdshader" % g)
		_assert(code.contains("painted_lawn.gdshaderinc") and code.contains("void light()"), "%s shares the painted palette and light model" % g)
	_assert(grass.density >= 17.0, "High quality lawn is dense (%.0f tufts/m2)" % grass.density)
	# Characters part the grass: the Master feeds the first actor uniform.
	await _wait(0.2)
	var master := _main.get_tree().get_first_node_in_group("master_player") as Node3D
	# (global_shader_parameter_get does not read back on the headless server, so the
	# field keeps the values it sent.)
	var a0: Vector4 = grass.actor_uniforms[0]
	_assert(master != null and a0.w > 0.0 and Vector3(a0.x, a0.y, a0.z).distance_to(master.global_position) < 0.05, "Grass bends around the Master (actor uniform %s)" % str(a0))
	for i in range(4):
		_assert(("grass_actor_%d" % i) in RenderingServer.global_shader_parameter_get_list(), "Actor uniform %d declared" % i)
	# Combed lawn: a tuft's local +X (the lean of most blades) points down the wind.
	var wind := Vector3(WorldWind.DEFAULT_DIRECTION.x, 0.0, WorldWind.DEFAULT_DIRECTION.y).normalized()
	var comb_x := Basis(Vector3.UP, grass.comb_angle).x
	_assert(comb_x.dot(wind) > 0.99, "Tufts are combed by the wind (lean . wind = %.3f)" % comb_x.dot(wind))

	# Settings round trip.
	var gs := GraphicsSettings.new("user://test_graphics_vegetation.json")
	gs.wind_strength = "calm"
	gs.wind_speed = "slow"
	gs.save_to_disk()
	var gs2 := GraphicsSettings.new("user://test_graphics_vegetation.json")
	gs2.load_from_disk()
	_assert(gs2.wind_strength == "calm" and gs2.wind_speed == "slow", "Wind settings persist")
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://test_graphics_vegetation.json"))
	_finish()


func _tufts_near(grass: GrassField, p: Vector2, r: float) -> int:
	var n := 0
	for t in grass.get_tuft_positions():
		if Vector2(t.x, t.z).distance_to(p) < r:
			n += 1
	return n


func _find_named(n: Node, wanted: String) -> Node:
	if str(n.name) == wanted:
		return n
	for c in n.get_children():
		var f := _find_named(c, wanted)
		if f != null:
			return f
	return null


func _find_prefix(n: Node, prefix: String) -> Node:
	if str(n.name).begins_with(prefix) and n.has_meta("lot_id"):
		return n
	for c in n.get_children():
		var f := _find_prefix(c, prefix)
		if f != null:
			return f
	return null


func _debug_point(mask: GroundCoverMask, p: Vector2) -> void:
	print("DEBUG kind=%d soil=%.3f dist=%.2f bounds=%s" % [mask.kind_at(p.x, p.y), mask.soil_at(p.x, p.y), mask.distance_at(p.x, p.y), str(mask.get_bounds())])
	_debug_walk(_main.get("_active_env_node"), p)


func _debug_walk(n: Node, p: Vector2) -> void:
	if n is CollisionShape3D:
		var box := GroundCoverMask._shape_aabb(n as CollisionShape3D)
		if box.size != Vector3.ZERO and Rect2(box.position.x, box.position.z, box.size.x, box.size.z).has_point(p):
			print("DEBUG shape ", n.get_path(), " ", box)
	if n is MeshInstance3D and not n.has_meta(GroundCoverMask.TAG) and (n as MeshInstance3D).mesh != null:
		var mb := (n as MeshInstance3D).global_transform * (n as MeshInstance3D).get_aabb()
		if Rect2(mb.position.x, mb.position.z, mb.size.x, mb.size.z).has_point(p) and mb.position.y < 0.15:
			print("DEBUG mesh ", n.get_path(), " ", mb)
	if n is MeshInstance3D and n.has_meta(GroundCoverMask.TAG):
		var mi := n as MeshInstance3D
		var b := mi.global_transform * mi.get_aabb()
		if Rect2(b.position.x, b.position.z, b.size.x, b.size.z).has_point(p):
			print("DEBUG tagged ", n.get_path(), " ", n.get_meta(GroundCoverMask.TAG), " ", b)
	for c in n.get_children():
		_debug_walk(c, p)


func _finish() -> void:
	if _failures.is_empty():
		print("ALL VEGETATION TESTS PASSED!")
	else:
		print("VEGETATION TESTS FAILED: %d" % _failures.size())
	quit(0 if _failures.is_empty() else 1)
