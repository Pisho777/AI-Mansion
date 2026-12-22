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
## VIS-EXT-01: 100% in the Graphics menu draws this many times the blades of the first lawn.
const DEFAULT_FULLNESS := 3.0
const WILD_DENSITY_FACTOR := 0.55
const EDGE_START := 0.12 # metres from the nearest non-grass cell where tufts begin
const EDGE_FULL := 0.60
const EDGE_WOBBLE := 0.22 # how much the start of the lawn wanders along an edge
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
## Tufts drawn by each scattered instance (see set_quality).
var fullness: int = 3
var enabled: bool = true

var _estate_root: Node
var _surface_layer: SurfaceLayer
var _blocks: Dictionary = {} # Vector2i -> {"node": Node3D, "sig": int, "tufts": int, "flowers": int}
var _edges_root: Node3D
var _grass_mat: ShaderMaterial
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
const FAR_LOD_ORIGIN_OFFICE := Vector2(102.0, -12.0)
const LOD_BLEND_START := 40.0
const LOD_BLEND_END := 50.0
const BLOCK_VISIBILITY_END := 72.0
const BLOCK_VISIBILITY_MARGIN := 6.0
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


## `amount` is the player's grass density (1.0 = 100%). It mostly changes how many blades
## each instance draws; the instance count only covers what the whole steps leave over.
func set_quality(quality: String, amount: float = 1.0) -> void:
	var wanted := maxf(0.25, amount) * DEFAULT_FULLNESS
	var f := maxi(1, roundi(wanted))
	var d := float(DENSITY_BY_QUALITY.get(quality, 17.0)) * wanted / float(f)
	if f != fullness or not is_equal_approx(d, density):
		density = d
		fullness = f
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
				var sig := mask.region_signature(rect) ^ int(density * 100.0) ^ (fullness << 20)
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
	var spacing := 1.0 / sqrt(maxf(0.5, density))
	var wx0 := int(floor(rect.position.x / spacing)) - 1
	var wx1 := int(ceil(rect.end.x / spacing)) + 1
	var wz0 := int(floor(rect.position.y / spacing)) - 1
	var wz1 := int(ceil(rect.end.y / spacing)) + 1
	var tufts := 0
	var flower_n := 0
	var positions := PackedVector3Array()
	var sample_transforms: Array[Transform3D] = []
	var m_kind: PackedByteArray = mask.kind
	var m_wild: PackedFloat32Array = mask.wild_blend
	var m_dens: PackedFloat32Array = mask.density_scale
	var m_dist: PackedFloat32Array = mask.dist
	var m_soil: PackedFloat32Array = mask.soil_y
	var m_ox: float = mask.origin.x
	var m_oz: float = mask.origin.y
	var m_w: int = mask.width
	var m_h: int = mask.height
	var inv_cell: float = 1.0 / GroundCoverMask.CELL
	var rx0: float = rect.position.x
	var rx1: float = rect.end.x
	var rz0: float = rect.position.y
	var rz1: float = rect.end.y
	for wz in range(wz0, wz1 + 1):
		for wx in range(wx0, wx1 + 1):
			# Deterministic 32-bit LCG state derived purely from global world lattice coords (wx, wz).
			var h_state: int = ((wx * 374761393) ^ (wz * 668265263)) & 0x7fffffff
			h_state = ((h_state ^ (h_state >> 13)) * 1274126177) & 0x7fffffff
			var r1: float = float(h_state & 0xffff) / 65535.0
			h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
			var r2: float = float(h_state & 0xffff) / 65535.0
			var px := (float(wx) + 0.06 + r1 * 0.88) * spacing
			var pz := (float(wz) + 0.06 + r2 * 0.88) * spacing
			if px < rx0 or px >= rx1 or pz < rz0 or pz >= rz1:
				continue
			var cx: int = int(floor((px - m_ox) * inv_cell))
			var cz: int = int(floor((pz - m_oz) * inv_cell))
			if cx < 0 or cz < 0 or cx >= m_w or cz >= m_h:
				continue
			var ci: int = cz * m_w + cx
			if m_kind[ci] == GroundCoverMask.KIND_NONE:
				continue
			var base_wild: float = m_wild[ci]
			var lot_dens: float = m_dens[ci]
			var wild_t: float = base_wild
			if base_wild > 0.001 and base_wild < 0.999:
				wild_t = clampf(base_wild + (_noise(px * 0.28 + 11.7, pz * 0.28 - 9.3) - 0.5) * 0.45 * sin(base_wild * PI), 0.0, 1.0)
			# Multi-frequency organic clumping: fine patches + broad meadow variation.
			var clump := _noise(px * 0.21, pz * 0.21)
			var macro_meadow := _noise(px * 0.065 + 7.3, pz * 0.065 - 3.1)
			var patch_density := clump * 0.65 + macro_meadow * 0.35
			var eff_dens := lot_dens * lerpf(1.0, WILD_DENSITY_FACTOR, wild_t)
			h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
			var r3: float = float(h_state & 0xffff) / 65535.0
			if r3 > clampf((0.70 + patch_density * 0.52) * minf(eff_dens, 1.0), 0.0, 1.0):
				continue
			# Irregular edge: the start distance wobbles along the border.
			var d: float = m_dist[ci]
			var wobble := _noise(px * 1.3 + 17.0, pz * 1.3 - 5.0) * EDGE_WOBBLE
			var d_eff := d - wobble
			if d_eff < EDGE_START:
				continue
			var soil: float = m_soil[ci]
			var primary_pos := _append_tuft_fast(
				h_state, px, pz, soil, d_eff, wild_t, patch_density,
				block_origin_3d, per_variant_xf, per_variant_custom, sample_transforms
			)
			h_state = (h_state * 1103515245 + 12345) & 0x7fffffff
			positions.append(primary_pos)
			tufts += 1
			if eff_dens > 1.05:
				var r_extra: float = float(h_state & 0xffff) / 65535.0
				h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
				if r_extra < clampf(eff_dens - 1.0, 0.0, 1.0):
					var rx2: float = float(h_state & 0xffff) / 65535.0
					h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
					var rz2: float = float(h_state & 0xffff) / 65535.0
					h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
					var px2 := (float(wx) + 0.06 + rx2 * 0.88) * spacing
					var pz2 := (float(wz) + 0.06 + rz2 * 0.88) * spacing
					if px2 >= rx0 and px2 < rx1 and pz2 >= rz0 and pz2 < rz1:
						var cx2: int = int(floor((px2 - m_ox) * inv_cell))
						var cz2: int = int(floor((pz2 - m_oz) * inv_cell))
						if cx2 >= 0 and cz2 >= 0 and cx2 < m_w and cz2 < m_h:
							var ci2: int = cz2 * m_w + cx2
							if m_kind[ci2] != GroundCoverMask.KIND_NONE:
								var d_eff2 := m_dist[ci2] - _noise(px2 * 1.3 + 17.0, pz2 * 1.3 - 5.0) * EDGE_WOBBLE
								if d_eff2 >= EDGE_START:
									var base_wild2: float = m_wild[ci2]
									var wild_t2: float = base_wild2
									if base_wild2 > 0.001 and base_wild2 < 0.999:
										wild_t2 = clampf(base_wild2 + (_noise(px2 * 0.28 + 11.7, pz2 * 0.28 - 9.3) - 0.5) * 0.45 * sin(base_wild2 * PI), 0.0, 1.0)
									var extra_pos := _append_tuft_fast(
										h_state ^ 0x5bd1e995, px2, pz2, m_soil[ci2], d_eff2, wild_t2, patch_density,
										block_origin_3d, per_variant_xf, per_variant_custom, sample_transforms
									)
									positions.append(extra_pos)
									tufts += 1
			# Wild flowers only inside a few soft clumps, away from edges.
			var bloom := _noise(px * 0.13 + 40.0, pz * 0.13 - 23.0)
			if bloom > 0.68 and d_eff > 0.6:
				h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
				var rf: float = float(h_state & 0xffff) / 65535.0
				if rf < FLOWER_RATE * (1.0 + (bloom - 0.68) * 20.0):
					var pal := int(floor(_noise(px * 0.05 + 3.0, pz * 0.05 + 9.0) * (float(GrassTuftMesh.FLOWER_PALETTES.size()) - 0.01)))
					h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
					var fox: float = (float(h_state & 0xffff) / 65535.0) * 0.2 - 0.1
					h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
					var foz: float = (float(h_state & 0xffff) / 65535.0) * 0.2 - 0.1
					h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
					var fyaw: float = (float(h_state & 0xffff) / 65535.0) * TAU
					h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
					var fsc: float = 0.8 + (float(h_state & 0xffff) / 65535.0) * 0.4
					h_state = (h_state * 1664525 + 1013904223) & 0x7fffffff
					var fjit: float = float(h_state & 0xffff) / 65535.0
					var fworld_pos := Vector3(px + fox, soil + 0.0, pz + foz)
					var flocal_xf := Transform3D(
						Basis(Vector3.UP, fyaw).scaled(Vector3.ONE * fsc),
						fworld_pos - block_origin_3d
					)
					if not flower_xf.has(pal):
						var farr_xf: Array[Transform3D] = []
						flower_xf[pal] = farr_xf
						flower_custom[pal] = PackedColorArray()
					(flower_xf[pal] as Array[Transform3D]).append(flocal_xf)
					var fc_arr: PackedColorArray = flower_custom[pal]
					fc_arr.append(Color(0, 1, fjit, 0))
					flower_custom[pal] = fc_arr
					flower_n += 1
	for vkey in per_variant_xf.keys():
		var key_str := str(vkey)
		var tuft_mesh := GrassTuftMesh.get_full_tuft(key_str, fullness)
		_add_multimesh(holder, "Tufts_%s" % key_str, tuft_mesh, _grass_mat, per_variant_xf[vkey], per_variant_custom[vkey])
	for pal in flower_xf.keys():
		_add_multimesh(holder, "Flowers_%d" % int(pal), GrassTuftMesh.get_flower(int(pal)), _flower_mat, flower_xf[pal], flower_custom[pal])
	_blocks[key] = {"node": holder, "sig": sig, "tufts": tufts, "flowers": flower_n, "positions": positions, "sample_transforms": sample_transforms}


func _append_tuft_fast(
	seed_in: int,
	px: float,
	pz: float,
	soil: float,
	d_eff: float,
	wild_t: float,
	patch_density: float,
	block_origin_3d: Vector3,
	per_variant_xf: Dictionary,
	per_variant_custom: Dictionary,
	sample_transforms: Array[Transform3D]
) -> Vector3:
	var h: int = ((seed_in ^ (seed_in >> 13)) * 1274126177) & 0x7fffffff
	var edge_scale := lerpf(0.5, 1.0, smoothstep(EDGE_START, EDGE_FULL, d_eff))
	var tall_field := _noise(px * 0.09 - 3.0, pz * 0.09 + 11.0)
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var size := lerpf(0.76, 1.26, tall_field * 0.7 + patch_density * 0.3) * edge_scale * (0.85 + (float(h & 0xffff) / 65535.0) * 0.30)
	var tall_prob := lerpf(0.18 + tall_field * 0.15, 0.45, wild_t)
	var wild_prob := lerpf(0.42, 0.80, wild_t)
	var variant := "short"
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var roll := float(h & 0xffff) / 65535.0
	if roll < tall_prob:
		variant = "tall"
	elif roll < wild_prob:
		variant = "wild"
	size *= lerpf(1.0, 1.15, wild_t)
	var dx_lod: float = px - FAR_LOD_ORIGIN.x
	var dz_lod: float = pz - FAR_LOD_ORIGIN.y
	var dx_off: float = px - FAR_LOD_ORIGIN_OFFICE.x
	var dz_off: float = pz - FAR_LOD_ORIGIN_OFFICE.y
	var d2_lod: float = minf(dx_lod * dx_lod + dz_lod * dz_lod, dx_off * dx_off + dz_off * dz_off)
	var use_lod := false
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	if d2_lod > LOD_BLEND_START * LOD_BLEND_START:
		var lod_prob := smoothstep(LOD_BLEND_START, LOD_BLEND_END, sqrt(d2_lod))
		use_lod = (float(h & 0xffff) / 65535.0) < lod_prob
	var vkey := variant
	if use_lod:
		vkey = "tall_lod"
		if variant == "short":
			size *= 0.65
		elif variant == "wild":
			size *= 1.22
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var yaw := (float(h & 0xffff) / 65535.0) * TAU
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var tilt_x := (0.05 + (float(h & 0xffff) / 65535.0) * 0.09) * (-1.0 if ((h >> 16) & 1) == 0 else 1.0)
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var tilt_z := (0.05 + (float(h & 0xffff) / 65535.0) * 0.09) * (-1.0 if ((h >> 16) & 1) == 0 else 1.0)
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var sx := size * (0.86 + (float(h & 0xffff) / 65535.0) * 0.28)
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var sy := size * (0.82 + (float(h & 0xffff) / 65535.0) * 0.40)
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var sz := size * (0.86 + (float(h & 0xffff) / 65535.0) * 0.28)
	var basis := Basis.from_euler(Vector3(tilt_x, yaw, tilt_z)).scaled_local(Vector3(sx, sy, sz))
	var world_pos := Vector3(px, soil - 0.01, pz)
	var world_xf := Transform3D(basis, world_pos)
	var local_xf := Transform3D(basis, world_pos - block_origin_3d)
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var c0 := float(h & 0xffff) / 65535.0
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var c1 := float(h & 0xffff) / 65535.0
	h = (h * 1664525 + 1013904223) & 0x7fffffff
	var c2 := float(h & 0xffff) / 65535.0
	var custom := Color(c0, c1, c2, wild_t)
	if not per_variant_xf.has(vkey):
		var arr_xf: Array[Transform3D] = []
		per_variant_xf[vkey] = arr_xf
		per_variant_custom[vkey] = PackedColorArray()
	(per_variant_xf[vkey] as Array[Transform3D]).append(local_xf)
	var c_arr: PackedColorArray = per_variant_custom[vkey]
	c_arr.append(custom)
	per_variant_custom[vkey] = c_arr
	if sample_transforms.size() < 24:
		sample_transforms.append(world_xf)
	return world_pos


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


static func _cell_hash(wx: int, wz: int, salt: int) -> float:
	var h := (wx * 374761393 + wz * 668265263 + salt * 1442695041) & 0x7fffffff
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
