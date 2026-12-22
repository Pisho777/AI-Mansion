extends SceneTree

## VIS-E: wind on trees, bushes and flowers, living fountain water, and the garden's
## leaves, pollen and fireflies.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_ambient_life.gd

var _failed := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("PASS: " + msg)
	else:
		_failed += 1
		push_error("FAIL: " + msg)


func _init() -> void:
	call_deferred("_run")


func _wind_surfaces(root: Node) -> Array:
	var leafy := 0
	var bark := 0
	for n in root.find_children("*", "MeshInstance3D", true, false):
		var mi := n as MeshInstance3D
		for i in mi.mesh.get_surface_count():
			# Pack models carry the wind as an override; our own (OwnFoliage) in the mesh itself.
			var m := mi.get_active_material(i) as ShaderMaterial
			if m != null and m.shader != null and (m.shader.resource_path.ends_with("foliage_wind.gdshader") or m.shader.resource_path.ends_with("own_foliage.gdshader") or m.shader.resource_path.ends_with("own_tree.gdshader")):
				if float(m.get_shader_parameter("leafy")) > 0.5:
					leafy += 1
				else:
					bark += 1
	return [leafy, bark]


func _run() -> void:
	var scene := load("res://scenes/main.tscn") as PackedScene
	var main := scene.instantiate()
	main.set("_persist_state_enabled", false)
	root.add_child(main)
	await process_frame
	main.call("load_environment", "continuous_estate", Vector3(0.0, 0.0, 19.0), false)
	await process_frame
	await physics_frame
	var estate := main.get("_active_env_node") as Node3D

	# Wind on the nature models.
	var trees := 0
	var trees_wind := 0
	var bushes_wind := 0
	var flowers_wind := 0
	var bark_still := true
	for n in estate.find_children("*", "Node3D", true, false):
		var rel := str(n.get_meta("nature_prop", ""))
		if rel == "":
			continue
		var c := _wind_surfaces(n)
		if rel.begins_with("trees/"):
			trees += 1
			if int(c[0]) > 0:
				trees_wind += 1
			if int(c[1]) == 0:
				bark_still = false
		elif rel.begins_with("bushes/") and int(c[0]) > 0:
			bushes_wind += 1
		elif rel.begins_with("flowers/") and int(c[0]) > 0:
			flowers_wind += 1
	_assert(trees > 5 and trees_wind == trees, "Every garden tree sways with the wind (%d of %d)" % [trees_wind, trees])
	_assert(bark_still, "Tree bark keeps a separate, stiffer material (no leaf flutter)")
	_assert(bushes_wind > 0 and flowers_wind > 0, "Bushes and flowers sway too (%d bushes, %d flowers)" % [bushes_wind, flowers_wind])
	var probe := OwnFoliage._mats.values() # no pack models in the garden any more
	var shared := probe.size() > 0 and probe.size() < 20
	_assert(shared, "Wind materials are shared per model (%d materials for the whole garden)" % probe.size())
	var leaf_mat: ShaderMaterial = null
	for m in probe:
		if float((m as ShaderMaterial).get_shader_parameter("leafy")) > 0.5:
			leaf_mat = m
			break
	_assert(leaf_mat != null, "Leaves have a material of their own")
	var wind_src := FileAccess.get_file_as_string("res://shaders/foliage_wind.gdshader")
	_assert(ProjectSettings.has_setting("shader_globals/wind_strength") and (wind_src.contains("global uniform float wind_strength") or (wind_src.contains("res://shaders/wind_field.gdshaderinc") and FileAccess.get_file_as_string("res://shaders/wind_field.gdshaderinc").contains("global uniform float wind_strength"))), "Foliage reads the same global wind as the grass")

	# Fountains.
	var grand := estate.find_child("GrandGardenFountain", true, false) as Node3D
	var basin := estate.find_child("SouthFountain_Water", true, false) as MeshInstance3D
	_assert(grand != null and basin != null, "The grand fountain and its outer basin are present")
	_assert(basin != null and basin.material_override != null and basin.material_override.resource_name == "WaterSurface", "The outer basin has the stirred water")
	var surf := 0
	var jets := 0
	for f in [grand]:
		for n in (f as Node3D).find_children("*", "MeshInstance3D", true, false):
			var mi := n as MeshInstance3D
			for i in mi.mesh.get_surface_count():
				var m := mi.get_surface_override_material(i)
				if m != null and m.resource_name == "WaterSurface":
					surf += 1
				elif m != null and m.resource_name == "WaterJet":
					jets += 1
	_assert(surf >= 3, "Fountain basins have living water surfaces (%d)" % surf)
	_assert(jets >= 4, "Fountain jets flow (%d)" % jets)
	_assert(grand.find_child("WaterSpray", true, false) is GPUParticles3D, "The grand fountain sprays droplets")
	_assert(grand.find_child("Col", true, false) != null, "Fountain collision kept")

	# Leaves, pollen and fireflies.
	var amb := main.get("garden_ambience") as GardenAmbience
	_assert(amb != null and amb.is_inside_tree(), "Garden ambience attached to the estate")
	_assert(amb.leaf_emitters.size() > 5 and amb.leaf_emitters.size() <= GardenAmbience.MAX_LEAF_EMITTERS, "Leaves fall from the trees (%d emitters)" % amb.leaf_emitters.size())
	main.set("time_of_day_hours", 12.0)
	main.call("_apply_day_night_lighting")
	_assert(amb.pollen.emitting and not amb.fireflies.emitting, "By day pollen floats, no fireflies")
	main.set("time_of_day_hours", 23.0)
	main.call("_apply_day_night_lighting")
	_assert(amb.fireflies.emitting and amb.fireflies.amount_ratio > 0.9 and not amb.pollen.emitting, "At night fireflies glow, pollen rests")
	WorldWind.apply(2.0, 1.0)
	amb.call("_refresh_wind")
	var g2 := (amb.leaf_emitters[0].process_material as ParticleProcessMaterial).gravity
	WorldWind.apply(0.35, 1.0)
	amb.call("_refresh_wind")
	var g1 := (amb.leaf_emitters[0].process_material as ParticleProcessMaterial).gravity
	_assert(Vector2(g2.x, g2.z).length() > Vector2(g1.x, g1.z).length() * 2.0, "Stronger wind carries the leaves further")
	WorldWind.apply(1.0, 1.0)
	amb.set_quality("low")
	_assert(not amb.is_active() and not amb.fireflies.emitting and not amb.leaf_emitters[0].emitting, "Low quality turns the particles off")
	amb.set_quality("high")
	_assert(amb.is_active() and amb.fireflies.emitting, "High quality turns them back on")

	# VIS-PERF-01: furniture made of many sub-meshes is drawn as one mesh per material.
	var shelf := estate.find_child("LibShelf*", true, false) as Node3D
	var shelf_meshes := shelf.find_children("*", "MeshInstance3D", true, false) if shelf != null else []
	_assert(shelf != null and shelf_meshes.size() == 1 and str(shelf_meshes[0].name) == "Merged", "A library bookshelf is one merged mesh (was 177 meshes)")
	_assert(MeshMerge.surfaces_saved > 3000, "Merging furniture saves thousands of draw calls (%d)" % MeshMerge.surfaces_saved)
	var mm := (shelf_meshes[0] as MeshInstance3D).mesh if not shelf_meshes.is_empty() else null
	var all_mat := mm != null
	if mm != null:
		for i in mm.get_surface_count():
			if mm.surface_get_material(i) == null:
				all_mat = false
	_assert(all_mat, "Merged surfaces keep their original materials")
	_assert(grand.find_child("WaterSpray", true, false) != null and surf >= 3, "Fountains (water) are never merged")

	if _failed == 0:
		print("ALL AMBIENT LIFE TESTS PASSED!")
	else:
		print("AMBIENT LIFE TESTS FAILED: %d" % _failed)
	quit(_failed)
