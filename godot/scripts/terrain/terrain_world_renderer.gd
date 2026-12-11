class_name TerrainWorldRenderer
extends Node3D

## Visual and physics renderer for TerrainProperty in Godot 4.7.
## Manages unlocked terrain chunks + trimesh collisions, natural .glb props,
## starting mansion, preparable area markers, region expansion preview,
## experimental structures (direct & foundation), and NavigationRegion3D.

const TERRAIN_SHADER := preload("res://scripts/terrain/terrain_stylized.gdshader")

var property: TerrainProperty
var nav_region: NavigationRegion3D
var chunks_root: Node3D
var props_root: Node3D
var mansion_root: Node3D
var markers_root: Node3D
var structures_root: Node3D
var preview_root: Node3D
var placement_ghost: MeshInstance3D

var _terrain_mat: ShaderMaterial
var _preview_mat: ShaderMaterial
var _chunk_nodes: Dictionary = {}  # chunk_id -> Node3D
var _glb_cache: Dictionary = {}  # res_path -> PackedScene
var _previewed_region_id: String = ""


func _init() -> void:
	name = "TerrainWorldRenderer"


func setup(p_property: TerrainProperty) -> void:
	property = p_property

	_terrain_mat = ShaderMaterial.new()
	_terrain_mat.shader = TERRAIN_SHADER
	_terrain_mat.set_shader_parameter("preview_opacity", 1.0)
	_terrain_mat.set_shader_parameter("preview_tint", Color(1.0, 1.0, 1.0))

	_preview_mat = ShaderMaterial.new()
	_preview_mat.shader = TERRAIN_SHADER
	_preview_mat.set_shader_parameter("preview_opacity", 0.62)
	_preview_mat.set_shader_parameter("preview_tint", Color(0.68, 0.92, 1.0))

	nav_region = NavigationRegion3D.new()
	nav_region.name = "NavigationRegion3D"
	var nav_mesh := NavigationMesh.new()
	nav_mesh.geometry_parsed_geometry_type = NavigationMesh.PARSED_GEOMETRY_STATIC_COLLIDERS
	nav_mesh.cell_size = 0.25
	nav_mesh.cell_height = 0.25
	nav_mesh.agent_radius = 0.25
	nav_mesh.agent_height = 1.5
	nav_mesh.agent_max_climb = 0.50
	nav_mesh.agent_max_slope = 45.0
	nav_region.navigation_mesh = nav_mesh
	add_child(nav_region)

	chunks_root = Node3D.new()
	chunks_root.name = "TerrainChunks"
	nav_region.add_child(chunks_root)

	mansion_root = Node3D.new()
	mansion_root.name = "StartingMansion"
	nav_region.add_child(mansion_root)

	structures_root = Node3D.new()
	structures_root.name = "ExperimentalStructures"
	nav_region.add_child(structures_root)

	props_root = Node3D.new()
	props_root.name = "NaturalProps"
	add_child(props_root)

	markers_root = Node3D.new()
	markers_root.name = "BuildableAreaMarkers"
	add_child(markers_root)

	preview_root = Node3D.new()
	preview_root.name = "RegionExpansionPreview"
	add_child(preview_root)

	placement_ghost = MeshInstance3D.new()
	placement_ghost.name = "PlacementGhost"
	placement_ghost.visible = false
	add_child(placement_ghost)

	_build_starting_mansion()
	rebuild_all()


func rebuild_all() -> void:
	for cid in _chunk_nodes.keys():
		var node := _chunk_nodes[cid] as Node3D
		if is_instance_valid(node):
			node.queue_free()
	_chunk_nodes.clear()

	for region_val in property.regions.values():
		var region := region_val as TerrainRegion
		if not region.unlocked:
			continue
		for cid in region.chunk_ids:
			var chunk := property.chunks.get(cid, null) as TerrainChunk
			if chunk != null:
				_build_or_update_chunk_node(chunk)

	_rebuild_natural_props()
	_rebuild_area_markers()
	_rebuild_structures()
	show_region_preview(_previewed_region_id)
	_schedule_nav_bake()


func rebuild_dirty_chunks() -> void:
	var any_updated := false
	for region_val in property.regions.values():
		var region := region_val as TerrainRegion
		if not region.unlocked:
			continue
		for cid in region.chunk_ids:
			var chunk := property.chunks.get(cid, null) as TerrainChunk
			if chunk != null and (chunk.dirty or not _chunk_nodes.has(cid)):
				_build_or_update_chunk_node(chunk)
				any_updated = true

	if any_updated:
		_rebuild_natural_props()
		_rebuild_area_markers()
		_rebuild_structures()
		_schedule_nav_bake()


func rebuild_structures_only() -> void:
	_rebuild_structures()
	_rebuild_natural_props()
	_schedule_nav_bake()


func _build_or_update_chunk_node(chunk: TerrainChunk) -> void:
	var holder := _chunk_nodes.get(chunk.id, null) as Node3D
	if holder == null or not is_instance_valid(holder):
		holder = Node3D.new()
		holder.name = chunk.id
		chunks_root.add_child(holder)
		_chunk_nodes[chunk.id] = holder
	else:
		for child in holder.get_children():
			child.queue_free()

	var mesh := TerrainMeshBuilder.build_chunk_mesh(chunk, property)
	var mesh_inst := MeshInstance3D.new()
	mesh_inst.name = "Mesh"
	mesh_inst.mesh = mesh
	mesh_inst.material_override = _terrain_mat
	holder.add_child(mesh_inst)

	var body := StaticBody3D.new()
	body.name = "Collision"
	var col := CollisionShape3D.new()
	col.shape = mesh.create_trimesh_shape()
	body.add_child(col)
	holder.add_child(body)

	chunk.dirty = false


func _schedule_nav_bake() -> void:
	if is_inside_tree() and nav_region != null and not nav_region.is_baking():
		nav_region.call_deferred("bake_navigation_mesh", true)


func _load_glb(res_path: String) -> PackedScene:
	if _glb_cache.has(res_path):
		return _glb_cache[res_path] as PackedScene
	if not ResourceLoader.exists(res_path):
		return null
	var packed := ResourceLoader.load(res_path) as PackedScene
	if packed != null:
		_glb_cache[res_path] = packed
	return packed


func _is_point_blocked_for_prop(wx: float, wz: float) -> bool:
	var pt := Vector2(wx, wz)
	if Rect2(-6.6, -6.6, 6.8, 6.8).has_point(pt):
		return true
	for area in property.get_all_buildable_areas(false):
		if area.is_prepared and area.bounds.grow(0.45).has_point(pt):
			return true
	for s_val in property.structures.values():
		var r_arr: Array = (s_val as Dictionary).get("rect", [0.0, 0.0, 1.0, 1.0])
		var s_rect := Rect2(float(r_arr[0]), float(r_arr[1]), float(r_arr[2]), float(r_arr[3])).grow(0.35)
		if s_rect.has_point(pt):
			return true
	return false


func _get_region_prop_specs(region: TerrainRegion) -> Array[Dictionary]:
	var rng := RandomNumberGenerator.new()
	rng.seed = region.props_seed
	var specs: Array[Dictionary] = []

	var tree_paths: Array[String] = []
	var bush_paths: Array[String] = [
		"res://assets/models/nature/bushes/bush_common.glb",
		"res://assets/models/nature/bushes/bush_common_flowers.glb",
	]
	var rock_paths: Array[String] = [
		"res://assets/models/nature/rocks/rock_medium_1.glb",
		"res://assets/models/nature/rocks/rock_medium_2.glb",
		"res://assets/models/nature/rocks/rock_medium_3.glb",
	]
	var detail_paths: Array[String] = [
		"res://assets/models/nature/flowers/flower_3_group.glb",
		"res://assets/models/nature/flowers/flower_4_group.glb",
		"res://assets/models/nature/foliage/grass_common_tall.glb",
		"res://assets/models/nature/foliage/fern_1.glb",
	]

	var tree_count := 5
	var rock_count := 4
	var bush_count := 5
	var detail_count := 10

	if region.environment_type == "estate_core":
		tree_paths = [
			"res://assets/models/nature/trees/common_tree_1.glb",
			"res://assets/models/nature/trees/common_tree_2.glb",
		]
		tree_count = 4
		rock_count = 3
		bush_count = 5
		detail_count = 9
	elif region.environment_type == "meadow_grove":
		tree_paths = [
			"res://assets/models/nature/trees/common_tree_3.glb",
			"res://assets/models/nature/trees/common_tree_4.glb",
			"res://assets/models/nature/trees/common_tree_5.glb",
		]
		tree_count = 7
		rock_count = 3
		bush_count = 7
		detail_count = 14
	else:  # rocky_terrace
		tree_paths = [
			"res://assets/models/nature/trees/pine_1.glb",
			"res://assets/models/nature/trees/pine_2.glb",
			"res://assets/models/nature/trees/pine_3.glb",
		]
		tree_count = 5
		rock_count = 8
		bush_count = 4
		detail_count = 10

	var b := region.world_bounds.grow(-1.1)
	var all_groups := [
		{"paths": tree_paths, "count": tree_count, "scale_min": 0.9, "scale_max": 1.2},
		{"paths": bush_paths, "count": bush_count, "scale_min": 0.85, "scale_max": 1.15},
		{"paths": rock_paths, "count": rock_count, "scale_min": 0.8, "scale_max": 1.25},
		{"paths": detail_paths, "count": detail_count, "scale_min": 0.85, "scale_max": 1.2},
	]

	for grp in all_groups:
		var paths: Array = grp["paths"]
		for _i in range(int(grp["count"])):
			var wx := rng.randf_range(b.position.x, b.end.x)
			var wz := rng.randf_range(b.position.y, b.end.y)
			# Keep out of buildable areas even before preparation so trees don't block the lot center
			var in_lot := false
			for area in region.buildable_areas:
				if area.bounds.grow(0.3).has_point(Vector2(wx, wz)):
					in_lot = true
					break
			if in_lot:
				continue
			specs.append({
				"path": paths[rng.randi() % paths.size()],
				"pos": Vector2(wx, wz),
				"rot_y": rng.randf_range(0.0, TAU),
				"scale": rng.randf_range(float(grp["scale_min"]), float(grp["scale_max"])),
			})
	return specs


func _spawn_props_for_region(region: TerrainRegion, parent: Node3D, is_preview: bool) -> void:
	for spec in _get_region_prop_specs(region):
		var pos2: Vector2 = spec["pos"]
		if _is_point_blocked_for_prop(pos2.x, pos2.y):
			continue
		var packed := _load_glb(str(spec["path"]))
		if packed == null:
			continue
		var inst := packed.instantiate() as Node3D
		if inst == null:
			continue
		var y := property.get_height_at(pos2.x, pos2.y) - 0.03
		inst.position = Vector3(pos2.x, y, pos2.y)
		inst.rotation.y = float(spec["rot_y"])
		var sc := float(spec["scale"])
		inst.scale = Vector3(sc, sc, sc)
		if is_preview:
			_apply_preview_tint_recursive(inst)
		parent.add_child(inst)


func _apply_preview_tint_recursive(node: Node) -> void:
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color(0.55, 0.85, 1.0, 0.50)
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mi.material_override = mat
	for child in node.get_children():
		_apply_preview_tint_recursive(child)


func _rebuild_natural_props() -> void:
	for child in props_root.get_children():
		child.queue_free()
	for region_val in property.regions.values():
		var region := region_val as TerrainRegion
		if region.unlocked:
			_spawn_props_for_region(region, props_root, false)


func show_region_preview(region_id: String) -> void:
	_previewed_region_id = region_id
	for child in preview_root.get_children():
		child.queue_free()

	if region_id.is_empty():
		return
	var region := property.get_region(region_id)
	if region == null or region.unlocked:
		_previewed_region_id = ""
		return

	# 1. Translucent preview terrain chunks
	for cid in region.chunk_ids:
		var chunk := property.chunks.get(cid, null) as TerrainChunk
		if chunk == null:
			continue
		var mesh := TerrainMeshBuilder.build_chunk_mesh(chunk, property)
		var mi := MeshInstance3D.new()
		mi.mesh = mesh
		mi.material_override = _preview_mat
		preview_root.add_child(mi)

	# 2. Environmental props preview
	_spawn_props_for_region(region, preview_root, true)

	# 3. Contour outline & dimension label
	_add_rect_border(preview_root, region.world_bounds, 0.14, Color(0.32, 0.86, 1.0, 0.92), 0.18)

	var center := region.world_bounds.get_center()
	var lbl := Label3D.new()
	lbl.text = "%s\n%.0fm × %.0fm (Prévia)" % [region.display_name, region.world_bounds.size.x, region.world_bounds.size.y]
	lbl.position = Vector3(center.x, property.get_height_at(center.x, center.y) + 3.2, center.y)
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 42
	lbl.modulate = Color(0.85, 0.97, 1.0)
	lbl.outline_modulate = Color(0.06, 0.12, 0.18)
	lbl.outline_size = 8
	preview_root.add_child(lbl)


func _rebuild_area_markers() -> void:
	for child in markers_root.get_children():
		child.queue_free()

	for area in property.get_all_buildable_areas(true):
		var col := Color(0.35, 0.90, 0.45, 0.85) if area.is_prepared else Color(0.95, 0.74, 0.28, 0.85)
		_add_rect_border(markers_root, area.bounds, 0.06, col, 0.06)

		var corners := [
			area.bounds.position,
			Vector2(area.bounds.end.x, area.bounds.position.y),
			Vector2(area.bounds.position.x, area.bounds.end.y),
			area.bounds.end,
		]
		var post_mat := StandardMaterial3D.new()
		post_mat.albedo_color = Color(0.38, 0.78, 0.42) if area.is_prepared else Color(0.76, 0.56, 0.25)
		for c in corners:
			var post := MeshInstance3D.new()
			var cyl := CylinderMesh.new()
			cyl.top_radius = 0.06
			cyl.bottom_radius = 0.08
			cyl.height = 0.42
			post.mesh = cyl
			post.material_override = post_mat
			var y := property.get_height_at(c.x, c.y)
			post.position = Vector3(c.x, y + 0.18, c.y)
			markers_root.add_child(post)


func _add_rect_border(parent: Node3D, rect: Rect2, thickness: float, color: Color, y_offset: float) -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 0.7
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA

	var segments := [
		{"pos": Vector2(rect.get_center().x, rect.position.y), "size": Vector2(rect.size.x, thickness)},
		{"pos": Vector2(rect.get_center().x, rect.end.y), "size": Vector2(rect.size.x, thickness)},
		{"pos": Vector2(rect.position.x, rect.get_center().y), "size": Vector2(thickness, rect.size.y)},
		{"pos": Vector2(rect.end.x, rect.get_center().y), "size": Vector2(thickness, rect.size.y)},
	]
	for seg in segments:
		var p2: Vector2 = seg["pos"]
		var s2: Vector2 = seg["size"]
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(s2.x, 0.08, s2.y)
		mi.mesh = bm
		mi.material_override = mat
		mi.position = Vector3(p2.x, property.get_height_at(p2.x, p2.y) + y_offset, p2.y)
		parent.add_child(mi)


func _build_starting_mansion() -> void:
	for child in mansion_root.get_children():
		child.queue_free()

	var center := Vector3(-3.3, 0.04, -3.3)
	var stone_mat := StandardMaterial3D.new()
	stone_mat.albedo_color = Color(0.55, 0.53, 0.50)
	stone_mat.roughness = 0.9

	var wall_mat := StandardMaterial3D.new()
	wall_mat.albedo_color = Color(0.91, 0.87, 0.78)
	wall_mat.roughness = 0.85

	var timber_mat := StandardMaterial3D.new()
	timber_mat.albedo_color = Color(0.32, 0.21, 0.14)
	timber_mat.roughness = 0.82

	var roof_mat := StandardMaterial3D.new()
	roof_mat.albedo_color = Color(0.62, 0.27, 0.21)
	roof_mat.roughness = 0.78

	var glass_mat := StandardMaterial3D.new()
	glass_mat.albedo_color = Color(0.95, 0.84, 0.55)
	glass_mat.emission_enabled = true
	glass_mat.emission = Color(0.95, 0.76, 0.38)
	glass_mat.emission_energy_multiplier = 0.9

	# Stone plinth
	_add_static_box(mansion_root, "Plinth", center + Vector3(0.0, 0.15, 0.0), Vector3(5.2, 0.40, 4.8), stone_mat)
	# Main body
	_add_static_box(mansion_root, "Body", center + Vector3(0.0, 1.55, 0.0), Vector3(4.8, 2.40, 4.4), wall_mat)
	# Timber corner pillars
	for sx in [-2.35, 2.35]:
		for sz in [-2.15, 2.15]:
			_add_static_box(mansion_root, "Beam", center + Vector3(sx, 1.55, sz), Vector3(0.22, 2.45, 0.22), timber_mat)

	# Pitched stylized roof (2 angled slabs + ridge)
	var roof_l := MeshInstance3D.new()
	var rl_mesh := BoxMesh.new()
	rl_mesh.size = Vector3(5.4, 0.22, 3.0)
	roof_l.mesh = rl_mesh
	roof_l.material_override = roof_mat
	roof_l.position = center + Vector3(0.0, 3.25, -1.15)
	roof_l.rotation_degrees.x = 32.0
	mansion_root.add_child(roof_l)

	var roof_r := MeshInstance3D.new()
	var rr_mesh := BoxMesh.new()
	rr_mesh.size = Vector3(5.4, 0.22, 3.0)
	roof_r.mesh = rr_mesh
	roof_r.material_override = roof_mat
	roof_r.position = center + Vector3(0.0, 3.25, 1.15)
	roof_r.rotation_degrees.x = -32.0
	mansion_root.add_child(roof_r)

	# Front door & warm windows facing South/East
	_add_static_box(mansion_root, "Door", center + Vector3(0.0, 1.1, 2.22), Vector3(0.95, 1.6, 0.12), timber_mat)
	_add_static_box(mansion_root, "Porch", center + Vector3(0.0, 0.18, 2.75), Vector3(1.8, 0.34, 1.1), stone_mat)
	_add_static_box(mansion_root, "WinSouthW", center + Vector3(-1.35, 1.45, 2.22), Vector3(0.75, 0.75, 0.08), glass_mat)
	_add_static_box(mansion_root, "WinSouthE", center + Vector3(1.35, 1.45, 2.22), Vector3(0.75, 0.75, 0.08), glass_mat)
	_add_static_box(mansion_root, "WinEast", center + Vector3(2.42, 1.45, 0.0), Vector3(0.08, 0.75, 0.85), glass_mat)


func _rebuild_structures() -> void:
	for child in structures_root.get_children():
		child.queue_free()

	var wood_mat := StandardMaterial3D.new()
	wood_mat.albedo_color = Color(0.54, 0.37, 0.22)
	wood_mat.roughness = 0.82

	var trim_mat := StandardMaterial3D.new()
	trim_mat.albedo_color = Color(0.32, 0.22, 0.14)
	trim_mat.roughness = 0.85

	var stone_mat := StandardMaterial3D.new()
	stone_mat.albedo_color = Color(0.50, 0.51, 0.54)
	stone_mat.roughness = 0.90

	for s_val in property.structures.values():
		var rec := s_val as Dictionary
		var sid := str(rec.get("id", "struct"))
		var r_arr: Array = rec.get("rect", [0.0, 0.0, 2.0, 2.0])
		var rect := Rect2(float(r_arr[0]), float(r_arr[1]), float(r_arr[2]), float(r_arr[3]))
		var base_y := float(rec.get("base_y", 0.0))
		var min_y := float(rec.get("min_terrain_y", base_y))
		var use_foundation := bool(rec.get("use_foundation", false))

		var holder := Node3D.new()
		holder.name = sid
		structures_root.add_child(holder)

		var cx := rect.get_center().x
		var cz := rect.get_center().y
		var sx := rect.size.x
		var sz := rect.size.y

		if use_foundation:
			# Independent stone foundation plinth & deep corner piers reaching below min_terrain_y
			var plinth_bottom := min_y - 0.35
			var plinth_h := maxf(0.45, base_y - plinth_bottom)
			var plinth_cy := plinth_bottom + plinth_h * 0.5
			_add_static_box(holder, "FoundationPlinth", Vector3(cx, plinth_cy, cz), Vector3(sx - 0.12, plinth_h, sz - 0.12), stone_mat)
			for px in [rect.position.x + 0.18, rect.end.x - 0.18]:
				for pz in [rect.position.y + 0.18, rect.end.y - 0.18]:
					_add_static_box(holder, "Pier", Vector3(px, plinth_cy, pz), Vector3(0.26, plinth_h + 0.08, 0.26), stone_mat)
			# Elevated timber deck
			_add_static_box(holder, "Deck", Vector3(cx, base_y + 0.07, cz), Vector3(sx, 0.14, sz), wood_mat)
		else:
			# Direct on prepared ground: low timber/stone pad flush at base_y
			_add_static_box(holder, "DirectPad", Vector3(cx, base_y + 0.06, cz), Vector3(sx, 0.12, sz), wood_mat)

		# Corner posts & low perimeter framing (experimental structure silhouette, not full Builder walls)
		var deck_top := base_y + (0.14 if use_foundation else 0.12)
		for px in [rect.position.x + 0.14, rect.end.x - 0.14]:
			for pz in [rect.position.y + 0.14, rect.end.y - 0.14]:
				_add_static_box(holder, "Post", Vector3(px, deck_top + 0.65, pz), Vector3(0.16, 1.30, 0.16), trim_mat)


func _add_static_box(parent: Node3D, node_name: String, pos: Vector3, size: Vector3, mat: Material) -> void:
	var mi := MeshInstance3D.new()
	mi.name = node_name
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)

	var sb := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = size
	cs.shape = bs
	sb.add_child(cs)
	mi.add_child(sb)


func update_placement_preview(rect: Rect2, use_foundation: bool, check_result: Dictionary) -> void:
	placement_ghost.visible = true
	var valid := bool(check_result.get("ok", false))
	var base_y := float(check_result.get("base_y", property.get_height_at(rect.get_center().x, rect.get_center().y)))
	var h := 0.55 if use_foundation else 0.22
	var bm := BoxMesh.new()
	bm.size = Vector3(rect.size.x, h, rect.size.y)
	placement_ghost.mesh = bm

	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.25, 0.90, 0.42, 0.52) if valid else Color(0.92, 0.25, 0.25, 0.52)
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	placement_ghost.material_override = mat
	placement_ghost.position = Vector3(rect.get_center().x, base_y + h * 0.5, rect.get_center().y)


func hide_placement_preview() -> void:
	placement_ghost.visible = false
