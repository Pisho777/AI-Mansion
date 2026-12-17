class_name GrassField
extends Node3D

## 3D stylized lawn for the estate (VIS-B).
##
## Reads GroundCoverMask and scatters grass tufts and wild flowers with MultiMesh, one
## block per 12 x 12 m lot (a few draw calls per block, no node per tuft). Wind lives in
## the shaders (WorldWind). After a surface, Builder object or lot change the mask is
## rebuilt and only the blocks whose mask changed are scattered again.
##
## Placement is deterministic (seeded by world position): the same lawn looks the same
## after every restart, and tests can count tufts.

const BLOCK := 12.0
const BLOCK_ORIGIN := Vector2(-18.0, -18.0) # lot (0,0) corner, EstateLot grid
## Tufts per m2 by graphics quality.
## VIS-GRASS: denser lawn; the painted ground under the tufts fills the gaps.
const DENSITY_BY_QUALITY := {"low": 6.0, "medium": 11.0, "high": 17.0, "ultra": 24.0, "custom": 17.0}
const WILD_DENSITY_FACTOR := 0.55
const EDGE_START := 0.16 # metres from the nearest non-grass cell where tufts begin
const EDGE_FULL := 0.85
const FLOWER_RATE := 0.045 # flowers per tuft, only inside flower clumps
## Characters that part the grass (VIS-GRASS): groups searched, radius in metres.
const ACTOR_GROUPS := ["master_player", "ai_agents", "mansion_pets", "ambient_npcs"]
const ACTOR_RADIUS := {"master_player": 0.75, "ai_agents": 0.65, "mansion_pets": 0.45, "ambient_npcs": 0.6}
const MAX_ACTORS := 4
const LAWN_GROUND_SHADER := preload("res://shaders/lawn_ground.gdshader")

static var _ground_mats: Dictionary = {}

const GRASS_SHADER := preload("res://shaders/grass_tuft.gdshader")
const FLOWER_SHADER := preload("res://shaders/meadow_flower.gdshader")
const EDGE_SHADER := preload("res://shaders/path_edge.gdshader")

var mask := GroundCoverMask.new()
var density: float = 17.0
var enabled: bool = true

var _estate_root: Node
var _surface_layer: SurfaceLayer
var _blocks: Dictionary = {} # Vector2i -> {"node": Node3D, "sig": int, "tufts": int, "flowers": int}
var _edges_root: Node3D
var _grass_mat: ShaderMaterial
var _wild_mat: ShaderMaterial
var _flower_mat: ShaderMaterial
var _edge_mat: ShaderMaterial
var _rebuild_queued: bool = false
## Y rotation that turns a tuft's local +X into the prevailing wind direction.
var comb_angle: float = atan2(-WorldWind.DEFAULT_DIRECTION.y, WorldWind.DEFAULT_DIRECTION.x)
var last_rebuild_ms: float = 0.0
var last_rebuilt_blocks: int = 0
## Last values sent to grass_actor_0..3 (xyz feet, w radius), kept for tests and tools.
var actor_uniforms: Array[Vector4] = [Vector4.ZERO, Vector4.ZERO, Vector4.ZERO, Vector4.ZERO]
## Damped trailing character wake values sent to grass_wake_0..3 (xyz trail center, w weight).
var wake_uniforms: Array[Vector4] = [Vector4.ZERO, Vector4.ZERO, Vector4.ZERO, Vector4.ZERO]

const FAR_LOD_ORIGIN := Vector2(0.0, 12.0)
const FAR_LOD_DISTANCE := 26.0
const BLOCK_VISIBILITY_END := 56.0
const BLOCK_VISIBILITY_MARGIN := 4.0
const BLOCK_EXTRA_CULL_MARGIN := 0.5

## Optional explicitly registered actors (showcase / unit tests) combined with ACTOR_GROUPS.
var _registered_actors: Array[Dictionary] = []
## Pre-allocated scratch buffers for zero-allocation per-frame actor collection.
var _top_nodes: Array[Node3D] = [null, null, null, null]
var _top_pos: PackedVector3Array = PackedVector3Array()
var _top_rad: PackedFloat32Array = PackedFloat32Array()
var _top_dist2: PackedFloat32Array = PackedFloat32Array()
var _prev_actor_pos: PackedVector3Array = PackedVector3Array()
var _top_count: int = 0


func _init() -> void:
	name = "GrassField"
	_top_pos.resize(MAX_ACTORS)
	_top_rad.resize(MAX_ACTORS)
	_top_dist2.resize(MAX_ACTORS)
	_prev_actor_pos.resize(MAX_ACTORS)
	_grass_mat = ShaderMaterial.new()
	_grass_mat.shader = GRASS_SHADER
	_wild_mat = ShaderMaterial.new()
	_wild_mat.shader = GRASS_SHADER
	# Wild lots outside the estate: drier, ochre tips.
	_wild_mat.set_shader_parameter("wildness", 1.0)
	_flower_mat = ShaderMaterial.new()
	_flower_mat.shader = FLOWER_SHADER
	_edge_mat = ShaderMaterial.new()
	_edge_mat.shader = EDGE_SHADER


func setup(estate_root: Node, surface_layer: SurfaceLayer) -> void:
	_estate_root = estate_root
	_surface_layer = surface_layer
	_edges_root = Node3D.new()
	_edges_root.name = "PathEdges"
	add_child(_edges_root)


## Painted ground for lawns (VIS-GRASS): the same colour field as the blades, so tufts
## melt into the soil. Shared per tint; used by the house lawns and the lot ground.
static func ground_material(tint: Color = Color.WHITE) -> ShaderMaterial:
	var key := tint.to_html(false)
	if not _ground_mats.has(key):
		var m := ShaderMaterial.new()
		m.shader = LAWN_GROUND_SHADER
		m.set_shader_parameter("tint", tint)
		_ground_mats[key] = m
	return _ground_mats[key]


func _process(delta: float) -> void:
	WorldWind.tick(delta)
	var d := WorldWind.base_direction
	if d.length_squared() > 0.0001:
		comb_angle = atan2(-d.y, d.x)
	step_actor_interaction(delta)


## Registers a character/prop Node3D for grass parting & wake interaction (in addition
## to ACTOR_GROUPS). Useful for showcases and headless tests.
func register_actor(node: Node3D, radius: float = 0.65) -> void:
	if node == null:
		return
	for entry in _registered_actors:
		if entry["node"] == node:
			entry["radius"] = radius
			return
	_registered_actors.append({"node": node, "radius": radius})


func unregister_actor(node: Node3D) -> void:
	for i in range(_registered_actors.size() - 1, -1, -1):
		if _registered_actors[i]["node"] == node:
			_registered_actors.remove_at(i)


func clear_registered_actors() -> void:
	_registered_actors.clear()


func get_wake_uniforms() -> Array[Vector4]:
	return wake_uniforms.duplicate()


## Advances instantaneous actor uniforms (grass_actor_0..3) and damped trailing wake
## uniforms (grass_wake_0..3). Callable directly in headless unit tests.
func step_actor_interaction(delta: float) -> void:
	_update_actors()
	var dt := maxf(delta, 0.0)
	if dt <= 0.0:
		return
	var alpha_pos := 1.0 - exp(-2.8 * dt)
	var alpha_atk := 1.0 - exp(-6.0 * dt)
	var alpha_rel := 1.0 - exp(-1.6 * dt)
	var decay_mul := exp(-1.8 * dt)
	for i in range(MAX_ACTORS):
		var p_curr := actor_uniforms[i]
		var wake := wake_uniforms[i]
		var next_wake := Vector4.ZERO
		if p_curr.w > 0.01:
			var actor_pos := Vector3(p_curr.x, p_curr.y, p_curr.z)
			var wake_pos := Vector3(wake.x, wake.y, wake.z)
			if wake.w <= 0.001:
				wake_pos = actor_pos
			var move_dist := Vector3(p_curr.x - wake_pos.x, 0.0, p_curr.z - wake_pos.z).length()
			wake_pos = wake_pos.lerp(actor_pos, alpha_pos)
			var target_w := clampf(
				p_curr.w * (0.45 + minf(0.85, move_dist * 1.4)),
				p_curr.w * 0.45,
				p_curr.w * 1.25
			)
			var alpha_w := alpha_atk if target_w >= wake.w else alpha_rel
			var next_w := lerpf(wake.w, target_w, alpha_w)
			next_wake = Vector4(wake_pos.x, wake_pos.y, wake_pos.z, next_w)
			_prev_actor_pos[i] = actor_pos
		else:
			var decayed_w := maxf(0.0, wake.w * decay_mul)
			if decayed_w >= 0.01:
				next_wake = Vector4(wake.x, wake.y, wake.z, decayed_w)
			else:
				next_wake = Vector4.ZERO
				_prev_actor_pos[i] = Vector3.ZERO
		if next_wake != wake_uniforms[i]:
			wake_uniforms[i] = next_wake
			RenderingServer.global_shader_parameter_set("grass_wake_%d" % i, next_wake)


## Feeds up to MAX_ACTORS character positions to the grass shaders (global uniforms
## grass_actor_0..3): the Master first, then the characters closest to the Master.
## Uses pre-allocated scratch buffers so steady-state updates make zero heap allocations.
func _update_actors() -> void:
	var tree := get_tree() if is_inside_tree() else null
	var focus := Vector3.ZERO
	var has_focus := false
	if tree != null:
		for n in tree.get_nodes_in_group("master_player"):
			var n3 := n as Node3D
			if n3 != null and is_instance_valid(n3) and n3.is_inside_tree() and n3.is_visible_in_tree():
				focus = n3.global_position
				has_focus = true
				break
	if not has_focus:
		for entry in _registered_actors:
			var n3 := entry["node"] as Node3D
			if n3 == null or not is_instance_valid(n3):
				continue
			if n3.is_in_group("master_player"):
				var vis := n3.is_visible_in_tree() if n3.is_inside_tree() else n3.visible
				if vis:
					focus = n3.global_position if n3.is_inside_tree() else n3.position
					has_focus = true
					break
	_top_count = 0
	for i in range(_registered_actors.size() - 1, -1, -1):
		var entry := _registered_actors[i]
		var n3 := entry["node"] as Node3D
		if n3 == null or not is_instance_valid(n3):
			_registered_actors.remove_at(i)
			continue
		_consider_actor(n3, float(entry["radius"]), focus, has_focus, n3.is_in_group("master_player"))
	if tree != null:
		for g in ACTOR_GROUPS:
			var r := float(ACTOR_RADIUS.get(g, 0.6))
			var is_master: bool = (str(g) == "master_player")
			for n in tree.get_nodes_in_group(g):
				var n3 := n as Node3D
				if n3 != null:
					_consider_actor(n3, r, focus, has_focus, is_master)
	for i in range(MAX_ACTORS):
		var v := Vector4.ZERO
		if i < _top_count:
			var p := _top_pos[i]
			v = Vector4(p.x, p.y, p.z, _top_rad[i])
		_top_nodes[i] = null
		if v != actor_uniforms[i]:
			actor_uniforms[i] = v
			RenderingServer.global_shader_parameter_set("grass_actor_%d" % i, v)


func _consider_actor(n3: Node3D, radius: float, focus: Vector3, has_focus: bool, is_master: bool) -> void:
	if not is_instance_valid(n3):
		return
	var vis := n3.is_visible_in_tree() if n3.is_inside_tree() else n3.visible
	if not vis:
		return
	for k in range(_top_count):
		if _top_nodes[k] == n3:
			return
	var p := n3.global_position if n3.is_inside_tree() else n3.position
	var d2 := -1.0 if is_master else (p.distance_squared_to(focus) if has_focus else 0.0)
	var insert_at := -1
	if _top_count < MAX_ACTORS:
		insert_at = _top_count
		_top_count += 1
	elif d2 < _top_dist2[MAX_ACTORS - 1]:
		insert_at = MAX_ACTORS - 1
	else:
		return
	while insert_at > 0 and d2 < _top_dist2[insert_at - 1]:
		_top_nodes[insert_at] = _top_nodes[insert_at - 1]
		_top_pos[insert_at] = _top_pos[insert_at - 1]
		_top_rad[insert_at] = _top_rad[insert_at - 1]
		_top_dist2[insert_at] = _top_dist2[insert_at - 1]
		insert_at -= 1
	_top_nodes[insert_at] = n3
	_top_pos[insert_at] = p
	_top_rad[insert_at] = radius
	_top_dist2[insert_at] = d2


func set_quality(quality: String) -> void:
	var d := float(DENSITY_BY_QUALITY.get(quality, 17.0))
	if not is_equal_approx(d, density):
		density = d
		for b in _blocks.values():
			(b as Dictionary)["sig"] = -1 # force a rescatter at the new density
		queue_rebuild()


## Coalesces bursts of edits (placing a row of tiles) into one rebuild.
func queue_rebuild() -> void:
	if _rebuild_queued:
		return
	_rebuild_queued = true
	if is_inside_tree():
		get_tree().create_timer(0.12).timeout.connect(_do_queued_rebuild)
	else:
		call_deferred("_do_queued_rebuild")


func _do_queued_rebuild() -> void:
	_rebuild_queued = false
	rebuild()


func rebuild() -> void:
	if _estate_root == null or not is_inside_tree():
		return
	var t0 := Time.get_ticks_usec()
	mask.build(_estate_root, _surface_layer)
	_rebuild_edges()
	var wanted: Dictionary = {}
	last_rebuilt_blocks = 0
	if enabled and mask.has_data():
		var b := mask.get_bounds()
		var i0 := int(floor((b.position.x - BLOCK_ORIGIN.x) / BLOCK))
		var i1 := int(ceil((b.end.x - BLOCK_ORIGIN.x) / BLOCK))
		var j0 := int(floor((b.position.y - BLOCK_ORIGIN.y) / BLOCK))
		var j1 := int(ceil((b.end.y - BLOCK_ORIGIN.y) / BLOCK))
		for j in range(j0, j1):
			for i in range(i0, i1):
				var key := Vector2i(i, j)
				wanted[key] = true
				var rect := _block_rect(key)
				var sig := mask.region_signature(rect) ^ int(density * 100.0)
				if _blocks.has(key) and int(_blocks[key]["sig"]) == sig:
					continue
				_rebuild_block(key, rect, sig)
				last_rebuilt_blocks += 1
	for key in _blocks.keys():
		if not wanted.has(key):
			var n: Node = _blocks[key]["node"]
			if is_instance_valid(n):
				n.queue_free()
			_blocks.erase(key)
	last_rebuild_ms = float(Time.get_ticks_usec() - t0) / 1000.0


func get_tuft_count() -> int:
	var n := 0
	for b in _blocks.values():
		n += int((b as Dictionary)["tufts"])
	return n


func get_flower_count() -> int:
	var n := 0
	for b in _blocks.values():
		n += int((b as Dictionary)["flowers"])
	return n


func get_block_count() -> int:
	return _blocks.size()


## Every tuft position of the lawn, for tests (world XZ).
func get_tuft_positions() -> PackedVector3Array:
	# Kept on the CPU side: MultiMesh data is not readable back on every renderer
	# (headless uses a dummy server).
	var out := PackedVector3Array()
	for b in _blocks.values():
		out.append_array((b as Dictionary)["positions"])
	return out


## Sample tuft transforms kept on the CPU side for headless inspection/tests.
func get_sample_tuft_transforms() -> Array[Transform3D]:
	var out: Array[Transform3D] = []
	for b in _blocks.values():
		var arr: Array[Transform3D] = (b as Dictionary).get("sample_transforms", [] as Array[Transform3D])
		out.append_array(arr)
	return out


func _block_rect(key: Vector2i) -> Rect2:
	return Rect2(BLOCK_ORIGIN + Vector2(key) * BLOCK, Vector2(BLOCK, BLOCK))


func _rebuild_block(key: Vector2i, rect: Rect2, sig: int) -> void:
	if _blocks.has(key):
		var old: Node = _blocks[key]["node"]
		if is_instance_valid(old):
			old.queue_free()
	var block_center := rect.get_center()
	var block_origin_3d := Vector3(block_center.x, 0.0, block_center.y)
	var is_far_lod := block_center.distance_to(FAR_LOD_ORIGIN) > FAR_LOD_DISTANCE
	var holder := Node3D.new()
	holder.name = "GrassBlock_%d_%d" % [key.x, key.y]
	# Anchor each block at its world XZ center so visibility_range_end culls relative to
	# the camera while MultiMesh instances stay tightly bounded around the block origin.
	holder.position = block_origin_3d
	add_child(holder)
	var per_variant_xf: Dictionary = {} # vkey -> Array[Transform3D]
	var per_variant_custom: Dictionary = {} # vkey -> PackedColorArray
	var flower_xf: Dictionary = {} # palette -> Array[Transform3D]
	var flower_custom: Dictionary = {} # palette -> PackedColorArray
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(key) & 0x7fffffff
	var spacing := 1.0 / sqrt(maxf(0.5, density))
	var nx := int(ceil(rect.size.x / spacing))
	var nz := int(ceil(rect.size.y / spacing))
	var tufts := 0
	var flower_n := 0
	var positions := PackedVector3Array()
	var sample_transforms: Array[Transform3D] = []
	for gz in range(nz):
		for gx in range(nx):
			var px := rect.position.x + (float(gx) + rng.randf_range(0.05, 0.95)) * spacing
			var pz := rect.position.y + (float(gz) + rng.randf_range(0.05, 0.95)) * spacing
			var k := mask.kind_at(px, pz)
			if k == GroundCoverMask.KIND_NONE:
				continue
			var wild := k == GroundCoverMask.KIND_WILD
			if wild and rng.randf() > WILD_DENSITY_FACTOR:
				continue
			# Multi-frequency organic clumping: fine patches + broad meadow variation.
			var clump := _noise(px * 0.21, pz * 0.21)
			var macro_meadow := _noise(px * 0.065 + 7.3, pz * 0.065 - 3.1)
			var patch_density := clampf(clump * 0.65 + macro_meadow * 0.35, 0.0, 1.0)
			if rng.randf() > 0.70 + patch_density * 0.52:
				continue
			# Irregular edge: the start distance wobbles along the border.
			var d := mask.distance_at(px, pz)
			var wobble := _noise(px * 1.3 + 17.0, pz * 1.3 - 5.0) * 0.38
			var d_eff := d - wobble
			if d_eff < EDGE_START:
				continue
			var edge_scale := lerpf(0.5, 1.0, smoothstep(EDGE_START, EDGE_FULL, d_eff))
			var tall_field := _noise(px * 0.09 - 3.0, pz * 0.09 + 11.0)
			var size := lerpf(0.76, 1.26, tall_field * 0.7 + patch_density * 0.3) * edge_scale * rng.randf_range(0.85, 1.15)
			var variant := "short"
			var roll := rng.randf()
			if wild:
				variant = "tall" if roll < 0.45 else ("wild" if roll < 0.8 else "short")
				size *= 1.15
			elif roll < 0.18 + tall_field * 0.15:
				variant = "tall"
			elif roll < 0.42:
				variant = "wild"
			# World-space random 360° yaw + subtle individual tilt (0.05..0.14 rad) and
			# non-uniform (sx, sy, sz) scale, completely independent of camera orientation.
			var yaw := rng.randf_range(0.0, TAU)
			var tilt_x := rng.randf_range(0.05, 0.14) * (-1.0 if rng.randf() < 0.5 else 1.0)
			var tilt_z := rng.randf_range(0.05, 0.14) * (-1.0 if rng.randf() < 0.5 else 1.0)
			var sx := size * rng.randf_range(0.86, 1.14)
			var sy := size * rng.randf_range(0.82, 1.22)
			var sz := size * rng.randf_range(0.86, 1.14)
			var basis := Basis.from_euler(Vector3(tilt_x, yaw, tilt_z)).scaled_local(Vector3(sx, sy, sz))
			var soil := mask.soil_at(px, pz)
			var world_pos := Vector3(px, soil - 0.01, pz)
			var world_xf := Transform3D(basis, world_pos)
			var local_xf := Transform3D(basis, world_pos - block_origin_3d)
			# INSTANCE_CUSTOM = Color(phase_0_1, freq_jitter_0_1, color_jitter_0_1, density_weight_0_1)
			var custom := Color(
				rng.randf(),
				rng.randf(),
				rng.randf(),
				clampf(patch_density * edge_scale, 0.0, 1.0)
			)
			var vkey := variant + ("_w" if wild else "")
			if not per_variant_xf.has(vkey):
				var arr_xf: Array[Transform3D] = []
				per_variant_xf[vkey] = arr_xf
				per_variant_custom[vkey] = PackedColorArray()
			(per_variant_xf[vkey] as Array[Transform3D]).append(local_xf)
			var c_arr: PackedColorArray = per_variant_custom[vkey]
			c_arr.append(custom)
			per_variant_custom[vkey] = c_arr
			positions.append(world_pos)
			if sample_transforms.size() < 24:
				sample_transforms.append(world_xf)
			tufts += 1
			# Wild flowers only inside a few soft clumps, away from edges.
			var bloom := _noise(px * 0.13 + 40.0, pz * 0.13 - 23.0)
			if bloom > 0.68 and d_eff > 0.6 and rng.randf() < FLOWER_RATE * (1.0 + (bloom - 0.68) * 20.0):
				var pal := int(floor(_noise(px * 0.05 + 3.0, pz * 0.05 + 9.0) * (float(GrassTuftMesh.FLOWER_PALETTES.size()) - 0.01)))
				var fworld_pos := Vector3(px + rng.randf_range(-0.1, 0.1), soil, pz + rng.randf_range(-0.1, 0.1))
				var flocal_xf := Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * rng.randf_range(0.8, 1.2)), fworld_pos - block_origin_3d)
				if not flower_xf.has(pal):
					var farr_xf: Array[Transform3D] = []
					flower_xf[pal] = farr_xf
					flower_custom[pal] = PackedColorArray()
				(flower_xf[pal] as Array[Transform3D]).append(flocal_xf)
				var fc_arr: PackedColorArray = flower_custom[pal]
				fc_arr.append(Color(0, 1, rng.randf(), 0))
				flower_custom[pal] = fc_arr
				flower_n += 1
	for vkey in per_variant_xf.keys():
		var variant := str(vkey).trim_suffix("_w")
		var wild_ground := str(vkey).ends_with("_w")
		var tuft_mesh: ArrayMesh = GrassTuftMesh.get_tuft_lod(variant) if is_far_lod else GrassTuftMesh.get_tuft(variant)
		_add_multimesh(holder, "Tufts_%s" % vkey, tuft_mesh, _wild_mat if wild_ground else _grass_mat, per_variant_xf[vkey], per_variant_custom[vkey])
	for pal in flower_xf.keys():
		_add_multimesh(holder, "Flowers_%d" % int(pal), GrassTuftMesh.get_flower(int(pal)), _flower_mat, flower_xf[pal], flower_custom[pal])
	_blocks[key] = {"node": holder, "sig": sig, "tufts": tufts, "flowers": flower_n, "positions": positions, "sample_transforms": sample_transforms}


func _add_multimesh(parent: Node3D, node_name: String, mesh: Mesh, mat: Material, transforms: Array[Transform3D], customs: PackedColorArray) -> void:
	if transforms.is_empty():
		return
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = mesh
	mm.instance_count = transforms.size()
	for i in range(transforms.size()):
		mm.set_instance_transform(i, transforms[i])
		mm.set_instance_custom_data(i, customs[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.name = node_name
	mmi.multimesh = mm
	mmi.material_override = mat
	# Grass does not cast shadows (the biggest saving); it receives them.
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.extra_cull_margin = BLOCK_EXTRA_CULL_MARGIN
	mmi.visibility_range_end = BLOCK_VISIBILITY_END
	mmi.visibility_range_end_margin = BLOCK_VISIBILITY_MARGIN
	parent.add_child(mmi)


## Worn soil band around paths, terraces and plazas so the lawn meets them with a
## soft, irregular edge instead of a hard line.
func _rebuild_edges() -> void:
	if _edges_root == null:
		return
	for c in _edges_root.get_children():
		c.queue_free()
	for pr in mask.path_rects:
		var r: Rect2 = pr["rect"]
		if r.size.x < 0.5 or r.size.y < 0.5:
			continue
		var margin := 0.55
		var mi := MeshInstance3D.new()
		mi.name = "PathEdge"
		mi.mesh = _ring_mesh(r, margin)
		mi.material_override = _edge_mat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi.set_instance_shader_parameter("rect", Vector4(r.get_center().x, r.get_center().y, r.size.x * 0.5, r.size.y * 0.5))
		mi.set_instance_shader_parameter("margin", margin)
		mi.position.y = minf(float(pr["top"]), 0.012) - 0.004
		_edges_root.add_child(mi)


## A flat frame around `r` (outside only), so it never draws over the path itself.
static func _ring_mesh(r: Rect2, m: float) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var a := r.position
	var b := r.end
	var quads := [
		[Vector2(a.x - m, a.y - m), Vector2(b.x + m, a.y)], # north band
		[Vector2(a.x - m, b.y), Vector2(b.x + m, b.y + m)], # south band
		[Vector2(a.x - m, a.y), Vector2(a.x, b.y)], # west band
		[Vector2(b.x, a.y), Vector2(b.x + m, b.y)], # east band
	]
	for q in quads:
		var p0: Vector2 = q[0]
		var p1: Vector2 = q[1]
		var v := [Vector3(p0.x, 0, p0.y), Vector3(p1.x, 0, p0.y), Vector3(p1.x, 0, p1.y), Vector3(p0.x, 0, p1.y)]
		for idx in [0, 1, 2, 0, 2, 3]:
			st.set_normal(Vector3.UP)
			st.add_vertex(v[idx])
	return st.commit()


static func _hash(x: int, y: int) -> float:
	var h := (x * 374761393 + y * 668265263) & 0x7fffffff
	h = ((h ^ (h >> 13)) * 1274126177) & 0x7fffffff
	return float(h & 0xffff) / 65535.0


## Smooth value noise in [0, 1] (CPU twin of the shader noise).
static func _noise(x: float, y: float) -> float:
	var ix := int(floor(x))
	var iy := int(floor(y))
	var fx := x - float(ix)
	var fy := y - float(iy)
	var ux := fx * fx * (3.0 - 2.0 * fx)
	var uy := fy * fy * (3.0 - 2.0 * fy)
	var a := _hash(ix, iy)
	var b := _hash(ix + 1, iy)
	var c := _hash(ix, iy + 1)
	var d := _hash(ix + 1, iy + 1)
	return lerpf(lerpf(a, b, ux), lerpf(c, d, ux), uy)
