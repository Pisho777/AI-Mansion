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


func _init() -> void:
	name = "GrassField"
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
	_update_actors()


## Feeds up to MAX_ACTORS character positions to the grass shaders (global uniforms
## grass_actor_0..3): the Master first, then the characters closest to the Master.
func _update_actors() -> void:
	var tree := get_tree()
	if tree == null:
		return
	var found: Array = [] # [dist2, pos, radius]
	var focus := Vector3.ZERO
	var has_focus := false
	for g in ACTOR_GROUPS:
		for n in tree.get_nodes_in_group(g):
			var n3 := n as Node3D
			if n3 == null or not n3.is_inside_tree() or not n3.is_visible_in_tree():
				continue
			var p := n3.global_position
			if g == "master_player" and not has_focus:
				focus = p
				has_focus = true
			found.append([0.0, p, float(ACTOR_RADIUS.get(g, 0.6))])
	for f in found:
		f[0] = (f[1] as Vector3).distance_squared_to(focus) if has_focus else 0.0
	found.sort_custom(func(a, b): return a[0] < b[0])
	for i in range(MAX_ACTORS):
		var v := Vector4.ZERO
		if i < found.size():
			var p: Vector3 = found[i][1]
			v = Vector4(p.x, p.y, p.z, found[i][2])
		if v != actor_uniforms[i]:
			actor_uniforms[i] = v
			RenderingServer.global_shader_parameter_set("grass_actor_%d" % i, v)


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
	var holder := Node3D.new()
	holder.name = "GrassBlock_%d_%d" % [key.x, key.y]
	add_child(holder)
	var per_variant: Dictionary = {} # "short"/"tall"/"wild" + "_w" for wild ground -> Array[Transform3D, Color]
	var flowers: Dictionary = {} # palette -> Array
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
			# Clumps: density varies with a smooth noise field, never uniform.
			var clump := _noise(px * 0.21, pz * 0.21)
			if rng.randf() > 0.74 + clump * 0.45:
				continue
			# Irregular edge: the start distance wobbles along the border.
			var d := mask.distance_at(px, pz)
			var wobble := _noise(px * 1.3 + 17.0, pz * 1.3 - 5.0) * 0.38
			var d_eff := d - wobble
			if d_eff < EDGE_START:
				continue
			var edge_scale := lerpf(0.5, 1.0, smoothstep(EDGE_START, EDGE_FULL, d_eff))
			var tall_field := _noise(px * 0.09 - 3.0, pz * 0.09 + 11.0)
			var size := lerpf(0.75, 1.25, tall_field) * edge_scale * rng.randf_range(0.85, 1.15)
			var variant := "short"
			var roll := rng.randf()
			if wild:
				variant = "tall" if roll < 0.45 else ("wild" if roll < 0.8 else "short")
				size *= 1.15
			elif roll < 0.18 + tall_field * 0.15:
				variant = "tall"
			elif roll < 0.42:
				variant = "wild"
			# World-space random 360° yaw + subtle individual tilt and non-uniform scale,
			# completely independent of camera orientation.
			var yaw := rng.randf() * TAU
			var tilt_x := rng.randf_range(-0.14, 0.14)
			var tilt_z := rng.randf_range(-0.14, 0.14)
			var s_xz := size * rng.randf_range(0.88, 1.12)
			var s_y := size * rng.randf_range(0.85, 1.18)
			var basis := Basis.from_euler(Vector3(tilt_x, yaw, tilt_z)).scaled_local(Vector3(s_xz, s_y, s_xz))
			var xf := Transform3D(basis, Vector3(px, mask.soil_at(px, pz) - 0.01, pz))
			var custom := Color(rng.randf(), s_y, rng.randf(), 0.0)
			var vkey := variant + ("_w" if wild else "")
			if not per_variant.has(vkey):
				per_variant[vkey] = []
			(per_variant[vkey] as Array).append([xf, custom])
			positions.append(xf.origin)
			if sample_transforms.size() < 24:
				sample_transforms.append(xf)
			tufts += 1
			# Wild flowers only inside a few soft clumps, away from edges.
			var bloom := _noise(px * 0.13 + 40.0, pz * 0.13 - 23.0)
			if bloom > 0.68 and d_eff > 0.6 and rng.randf() < FLOWER_RATE * (1.0 + (bloom - 0.68) * 20.0):
				var pal := int(floor(_noise(px * 0.05 + 3.0, pz * 0.05 + 9.0) * (float(GrassTuftMesh.FLOWER_PALETTES.size()) - 0.01)))
				var fxf := Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * rng.randf_range(0.8, 1.2)), Vector3(px + rng.randf_range(-0.1, 0.1), mask.soil_at(px, pz), pz + rng.randf_range(-0.1, 0.1)))
				if not flowers.has(pal):
					flowers[pal] = []
				(flowers[pal] as Array).append([fxf, Color(0, 1, rng.randf(), 0)])
				flower_n += 1
	for vkey in per_variant.keys():
		var variant := str(vkey).trim_suffix("_w")
		var wild_ground := str(vkey).ends_with("_w")
		_add_multimesh(holder, "Tufts_%s" % vkey, GrassTuftMesh.get_tuft(variant), _wild_mat if wild_ground else _grass_mat, per_variant[vkey])
	for pal in flowers.keys():
		_add_multimesh(holder, "Flowers_%d" % int(pal), GrassTuftMesh.get_flower(int(pal)), _flower_mat, flowers[pal])
	_blocks[key] = {"node": holder, "sig": sig, "tufts": tufts, "flowers": flower_n, "positions": positions, "sample_transforms": sample_transforms}


func _add_multimesh(parent: Node3D, node_name: String, mesh: Mesh, mat: Material, items: Array) -> void:
	if items.is_empty():
		return
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = mesh
	mm.instance_count = items.size()
	for i in range(items.size()):
		mm.set_instance_transform(i, items[i][0])
		mm.set_instance_custom_data(i, items[i][1])
	var mmi := MultiMeshInstance3D.new()
	mmi.name = node_name
	mmi.multimesh = mm
	mmi.material_override = mat
	# Grass does not cast shadows (the biggest saving); it receives them.
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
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
