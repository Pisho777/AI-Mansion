class_name GroundCoverMask
extends RefCounted

## Logical classification of the ground for vegetation (VIS-B).
##
## The estate ground comes from several systems: lawn slabs of the architecture,
## lot ground (EstateLotWorld), the Builder's SurfaceLayer and every object with a
## collision footprint. Instead of hiding grass object by object, this mask is built
## from those systems on a 0.25 m grid:
##
## - sources: MeshInstance3D nodes tagged with meta "ground_cover" = "grass" or
##   "grass_wild" (lawn, lot ground). Their top face is the soil height.
## - "ignore": meshes that must not count at all (pool parts; the pool adds exact
##   per-rectangle "floor" markers instead).
## - blockers: nodes tagged "path" / "floor" (paths, terraces, plazas), building
##   footprints (WorldLevels), SurfaceLayer tiles of non-grass families on the ground
##   floor, and collision shapes standing on the soil (walls, foundations, fountains,
##   benches, hedges, tree trunks, Builder objects).
##
## `dist` keeps, per cell, the distance in metres to the nearest non-grass cell so the
## grass can thin out with an irregular edge instead of a ruler-straight cut.

const CELL := 0.25
const MAX_DIST := 2.5
const KIND_NONE := 0
const KIND_GRASS := 1
const KIND_WILD := 2
const TAG := "ground_cover"

const SMOOTH_RADIUS_CELLS := 6

var origin := Vector2.ZERO
var width: int = 0
var height: int = 0
var kind := PackedByteArray()
var soil_y := PackedFloat32Array()
var dist := PackedFloat32Array()
var wild_blend := PackedFloat32Array()
var density_scale := PackedFloat32Array()
var grass_cells: int = 0
var blocked_cells: int = 0
## Path-like rectangles (paths, terraces, plazas) with their top height, for the
## worn dirt edge drawn around them.
var path_rects: Array[Dictionary] = []
## Allows isolated showcases and unit tests without a Mansion to disable WorldLevels footprints.
var include_building_footprints: bool = true


## Rebuilds the whole mask from the live estate. `root` must be inside the tree.
func build(root: Node, surface_layer: SurfaceLayer = null, extra_blockers: Array[Rect2] = []) -> void:
	var sources: Array[Dictionary] = []
	var tagged_blockers: Array[Rect2] = []
	path_rects.clear()
	_collect_tagged(root, sources, tagged_blockers)
	var bounds := Rect2()
	var first := true
	for s in sources:
		var r: Rect2 = s["rect"]
		bounds = r if first else bounds.merge(r)
		first = false
	if first:
		_allocate(Rect2(0, 0, 0, 0))
		return
	_allocate(bounds)
	# Sources: wild ground first, so the estate lawn wins where both meet.
	for pass_kind in [KIND_WILD, KIND_GRASS]:
		for s in sources:
			if int(s["kind"]) == pass_kind:
				_paint(s["rect"], pass_kind, float(s["top"]), float(s.get("density", 1.0)))
	for r in tagged_blockers:
		_block(r)
	if include_building_footprints:
		for fp: Rect2 in WorldLevels.get_building_footprints():
			_block(fp)
	if surface_layer != null:
		for t in surface_layer.get_ground_tiles():
			if str(t["family_id"]) != "grass":
				_block(t["rect"])
	for r in extra_blockers:
		_block(r)
	_block_collision_footprints(root)
	_block_standing_meshes(root)
	_smooth_continuous_fields()
	_compute_distance()
	grass_cells = 0
	blocked_cells = 0
	for i in range(kind.size()):
		if kind[i] != KIND_NONE:
			grass_cells += 1
		elif soil_y[i] > -1000.0:
			blocked_cells += 1


func has_data() -> bool:
	return width > 0 and height > 0


func get_bounds() -> Rect2:
	return Rect2(origin, Vector2(width, height) * CELL)


## Kind of ground at a world XZ point (KIND_NONE outside or blocked).
func kind_at(x: float, z: float) -> int:
	var i := _index(x, z)
	return KIND_NONE if i < 0 else kind[i]


func soil_at(x: float, z: float) -> float:
	var i := _index(x, z)
	return 0.0 if i < 0 else soil_y[i]


## Distance (m) from the point to the nearest cell without grass, 0 if blocked.
func distance_at(x: float, z: float) -> float:
	var i := _index(x, z)
	return 0.0 if i < 0 else dist[i]


## Smooth wildness blend at world XZ (0.0 = manicured lawn, 1.0 = wild outer lot).
func wild_blend_at(x: float, z: float) -> float:
	return _sample_field(wild_blend, x, z, 0.0)


## Smooth per-region grass density multiplier at world XZ (1.0 = default density).
func density_scale_at(x: float, z: float) -> float:
	return _sample_field(density_scale, x, z, 1.0)


## Grass allowed at the point (used by tests and by other scatter systems).
func allows_grass(x: float, z: float) -> bool:
	return kind_at(x, z) != KIND_NONE


## A compact fingerprint of the mask inside `r`, used to rebuild only the grass
## blocks that actually changed after an edit.
func region_signature(r: Rect2) -> int:
	if not has_data():
		return 0
	var x0 := clampi(int(floor((r.position.x - origin.x) / CELL)), 0, width)
	var x1 := clampi(int(ceil((r.end.x - origin.x) / CELL)), 0, width)
	var z0 := clampi(int(floor((r.position.y - origin.y) / CELL)), 0, height)
	var z1 := clampi(int(ceil((r.end.y - origin.y) / CELL)), 0, height)
	var h := 17
	for z in range(z0, z1):
		var row := z * width
		for x in range(x0, x1):
			var i := row + x
			h = (h * 31 + kind[i] * 7 + int(dist[i] * 8.0) + int(round(wild_blend[i] * 16.0)) * 13 + int(round(density_scale[i] * 16.0)) * 19) & 0x3fffffff
	return h


# ------------------------------------------------------------------ internals

func _allocate(bounds: Rect2) -> void:
	origin = bounds.position
	width = int(ceil(bounds.size.x / CELL))
	height = int(ceil(bounds.size.y / CELL))
	var n := width * height
	kind = PackedByteArray()
	kind.resize(n)
	kind.fill(KIND_NONE)
	soil_y = PackedFloat32Array()
	soil_y.resize(n)
	soil_y.fill(-10000.0)
	dist = PackedFloat32Array()
	dist.resize(n)
	dist.fill(0.0)
	wild_blend = PackedFloat32Array()
	wild_blend.resize(n)
	wild_blend.fill(0.0)
	density_scale = PackedFloat32Array()
	density_scale.resize(n)
	density_scale.fill(1.0)


func _index(x: float, z: float) -> int:
	var cx := int(floor((x - origin.x) / CELL))
	var cz := int(floor((z - origin.y) / CELL))
	if cx < 0 or cz < 0 or cx >= width or cz >= height:
		return -1
	return cz * width + cx


func _collect_tagged(node: Node, sources: Array[Dictionary], blockers: Array[Rect2]) -> void:
	if node.is_queued_for_deletion() or node.has_meta(WorldMap.NO_GRASS):
		return
	if node is MeshInstance3D and node.has_meta(TAG) and (node as Node3D).is_inside_tree():
		var mi := node as MeshInstance3D
		var box := mi.global_transform * mi.get_aabb()
		var rect := Rect2(box.position.x, box.position.z, box.size.x, box.size.z)
		var top := box.end.y
		match str(mi.get_meta(TAG)):
			"grass":
				sources.append({"rect": rect, "kind": KIND_GRASS, "top": top, "density": float(mi.get_meta("grass_density", 1.0))})
			"grass_wild":
				sources.append({"rect": rect, "kind": KIND_WILD, "top": top, "density": float(mi.get_meta("grass_density", 1.0))})
			"path":
				blockers.append(rect)
				path_rects.append({"rect": rect, "top": top})
			"ignore":
				# Parts of a structure that registers its own footprint markers
				# (pools: their bounding box would also cover a notch of lawn).
				pass
			_:
				blockers.append(rect)
	for c in node.get_children():
		_collect_tagged(c, sources, blockers)


## Cells touched by `r` (any overlap) are painted. Conservative on purpose.
func _cells(r: Rect2) -> Rect2i:
	var x0 := clampi(int(floor((r.position.x - origin.x) / CELL)), 0, width)
	var x1 := clampi(int(ceil((r.end.x - origin.x) / CELL)), 0, width)
	var z0 := clampi(int(floor((r.position.y - origin.y) / CELL)), 0, height)
	var z1 := clampi(int(ceil((r.end.y - origin.y) / CELL)), 0, height)
	return Rect2i(x0, z0, x1 - x0, z1 - z0)


func _paint(r: Rect2, k: int, top: float, dens: float = 1.0) -> void:
	# Sources use cell centres so neighbouring lots do not bleed into each other.
	var x0 := clampi(int(round((r.position.x - origin.x) / CELL)), 0, width)
	var x1 := clampi(int(round((r.end.x - origin.x) / CELL)), 0, width)
	var z0 := clampi(int(round((r.position.y - origin.y) / CELL)), 0, height)
	var z1 := clampi(int(round((r.end.y - origin.y) / CELL)), 0, height)
	var wb := 1.0 if k == KIND_WILD else 0.0
	var clamped_dens := clampf(dens, 0.05, 3.0)
	for z in range(z0, z1):
		var row := z * width
		for x in range(x0, x1):
			var idx := row + x
			# Overlapping ground (estate lawn over lot ground): the higher top is the
			# visible soil.
			if kind[idx] == KIND_NONE or top >= soil_y[idx]:
				var prev_kind := kind[idx]
				kind[idx] = k
				soil_y[idx] = maxf(top, soil_y[idx]) if prev_kind == k else top
				wild_blend[idx] = wb
				density_scale[idx] = clamped_dens


func _block(r: Rect2) -> void:
	if r.size.x <= 0.0 or r.size.y <= 0.0:
		return
	var c := _cells(r)
	for z in range(c.position.y, c.end.y):
		var row := z * width
		for x in range(c.position.x, c.end.x):
			kind[row + x] = KIND_NONE


## Collision shapes that stand on the soil (bottom near the ground, top above it)
## block the grass under their footprint. Flat ground bodies are ignored.
func _block_collision_footprints(node: Node) -> void:
	if node.is_queued_for_deletion() or node.has_meta(WorldMap.NO_GRASS):
		return
	if node is CollisionShape3D:
		var cs := node as CollisionShape3D
		# Only solid scenery: triggers (Area3D) and actors (CharacterBody3D) never block.
		var body := cs.get_parent()
		var solid := body is StaticBody3D or body is AnimatableBody3D or body is RigidBody3D
		if solid and not cs.disabled and cs.shape != null and cs.is_inside_tree():
			var box := _shape_aabb(cs)
			if box.size != Vector3.ZERO:
				var centre := box.get_center()
				var soil := soil_at(centre.x, centre.z)
				if kind_at(centre.x, centre.z) == KIND_NONE:
					soil = _nearest_soil(box)
				# Ground slabs and low steps of turf (< 8 cm) are not obstacles.
				if soil > -1000.0 and box.end.y > soil + 0.08 and box.position.y < soil + 1.2:
					_block(Rect2(box.position.x, box.position.z, box.size.x, box.size.z))
	for c in node.get_children():
		_block_collision_footprints(c)


## Decor without collision (planters, lamp posts, statues) also keeps grass away:
## any visible mesh standing on the soil blocks its footprint. Natural props
## (meta "nature_prop") are skipped, so grass grows around bushes and under trees,
## and the GrassField itself is skipped.
func _block_standing_meshes(node: Node) -> void:
	if node.is_queued_for_deletion() or node is GrassField or node.has_meta("nature_prop") or node.has_meta(WorldMap.NO_GRASS):
		return
	if node is Node3D and not (node as Node3D).visible:
		return
	if node is MeshInstance3D and not node.has_meta(TAG) and (node as MeshInstance3D).mesh != null:
		var mi := node as MeshInstance3D
		var box := mi.global_transform * mi.get_aabb()
		var centre := box.get_center()
		var soil := soil_at(centre.x, centre.z)
		if soil < -1000.0:
			soil = _nearest_soil(box)
		if soil > -1000.0 and box.position.y < soil + 0.15 and box.end.y > soil + 0.08 and box.size.x * box.size.z < 60.0:
			_block(Rect2(box.position.x, box.position.z, box.size.x, box.size.z))
	for c in node.get_children():
		_block_standing_meshes(c)


func _nearest_soil(box: AABB) -> float:
	for p in [Vector2(box.position.x, box.position.z), Vector2(box.end.x, box.end.z), Vector2(box.position.x, box.end.z), Vector2(box.end.x, box.position.z)]:
		var i := _index(p.x, p.y)
		if i >= 0 and soil_y[i] > -1000.0:
			return soil_y[i]
	return -10000.0


static func _shape_aabb(cs: CollisionShape3D) -> AABB:
	var local := AABB()
	var s := cs.shape
	if s is BoxShape3D:
		var e := (s as BoxShape3D).size
		local = AABB(-e * 0.5, e)
	elif s is CylinderShape3D:
		var c := s as CylinderShape3D
		local = AABB(Vector3(-c.radius, -c.height * 0.5, -c.radius), Vector3(c.radius * 2.0, c.height, c.radius * 2.0))
	elif s is CapsuleShape3D:
		var k := s as CapsuleShape3D
		local = AABB(Vector3(-k.radius, -k.height * 0.5, -k.radius), Vector3(k.radius * 2.0, k.height, k.radius * 2.0))
	elif s is SphereShape3D:
		var r := (s as SphereShape3D).radius
		local = AABB(Vector3(-r, -r, -r), Vector3(r, r, r) * 2.0)
	elif s is ConvexPolygonShape3D or s is ConcavePolygonShape3D:
		var dm := s.get_debug_mesh()
		if dm != null:
			local = dm.get_aabb()
	else:
		return AABB()
	return cs.global_transform * local


## Two-pass chamfer distance transform (metres), capped at MAX_DIST.
func _compute_distance() -> void:
	var inf := MAX_DIST
	var n := width * height
	for i in range(n):
		dist[i] = 0.0 if kind[i] == KIND_NONE else inf
	var d1 := CELL
	var d2 := CELL * 1.41421
	for z in range(height):
		for x in range(width):
			var i := z * width + x
			var v := dist[i]
			if v == 0.0:
				continue
			if x > 0:
				v = minf(v, dist[i - 1] + d1)
			if z > 0:
				v = minf(v, dist[i - width] + d1)
				if x > 0:
					v = minf(v, dist[i - width - 1] + d2)
				if x < width - 1:
					v = minf(v, dist[i - width + 1] + d2)
			dist[i] = v
	for z in range(height - 1, -1, -1):
		for x in range(width - 1, -1, -1):
			var i := z * width + x
			var v := dist[i]
			if v == 0.0:
				continue
			if x < width - 1:
				v = minf(v, dist[i + 1] + d1)
			if z < height - 1:
				v = minf(v, dist[i + width] + d1)
				if x < width - 1:
					v = minf(v, dist[i + width + 1] + d2)
				if x > 0:
					v = minf(v, dist[i + width - 1] + d2)
			dist[i] = v
	# The mask border also counts as an edge (map limit).
	for x in range(width):
		dist[x] = minf(dist[x], CELL * 0.5)
		dist[(height - 1) * width + x] = minf(dist[(height - 1) * width + x], CELL * 0.5)
	for z in range(height):
		dist[z * width] = minf(dist[z * width], CELL * 0.5)
		dist[z * width + width - 1] = minf(dist[z * width + width - 1], CELL * 0.5)


## Fast O(width * height) 2-pass separable box blur (radius = SMOOTH_RADIUS_CELLS)
## restricted to active grass cells (kind != KIND_NONE) so paths and structures
## never dilute surrounding lawn values.
func _smooth_continuous_fields() -> void:
	if width <= 0 or height <= 0:
		return
	var n := width * height
	var tmp_wild := PackedFloat32Array()
	tmp_wild.resize(n)
	var tmp_dens := PackedFloat32Array()
	tmp_dens.resize(n)
	var r := SMOOTH_RADIUS_CELLS
	var h_init := mini(width, r + 1)
	var v_init := mini(height, r + 1)

	for _pass in range(2):
		# Horizontal pass: wild_blend / density_scale -> tmp_wild / tmp_dens
		for z in range(height):
			var row := z * width
			var sum_w := 0.0
			var sum_d := 0.0
			var cnt := 0
			for j in range(h_init):
				var idx := row + j
				if kind[idx] != KIND_NONE:
					sum_w += wild_blend[idx]
					sum_d += density_scale[idx]
					cnt += 1
			for x in range(width):
				var idx := row + x
				if kind[idx] != KIND_NONE and cnt > 0:
					var inv := 1.0 / float(cnt)
					tmp_wild[idx] = sum_w * inv
					tmp_dens[idx] = sum_d * inv
				else:
					tmp_wild[idx] = wild_blend[idx]
					tmp_dens[idx] = density_scale[idx]
				var rem_x := x - r
				if rem_x >= 0:
					var r_idx := row + rem_x
					if kind[r_idx] != KIND_NONE:
						sum_w -= wild_blend[r_idx]
						sum_d -= density_scale[r_idx]
						cnt -= 1
				var add_x := x + r + 1
				if add_x < width:
					var a_idx := row + add_x
					if kind[a_idx] != KIND_NONE:
						sum_w += wild_blend[a_idx]
						sum_d += density_scale[a_idx]
						cnt += 1
				if cnt == 0:
					sum_w = 0.0
					sum_d = 0.0

		# Vertical pass: tmp_wild / tmp_dens -> wild_blend / density_scale
		for x in range(width):
			var sum_w := 0.0
			var sum_d := 0.0
			var cnt := 0
			for j in range(v_init):
				var idx := j * width + x
				if kind[idx] != KIND_NONE:
					sum_w += tmp_wild[idx]
					sum_d += tmp_dens[idx]
					cnt += 1
			for z in range(height):
				var idx := z * width + x
				if kind[idx] != KIND_NONE and cnt > 0:
					var inv := 1.0 / float(cnt)
					wild_blend[idx] = sum_w * inv
					density_scale[idx] = sum_d * inv
				var rem_z := z - r
				if rem_z >= 0:
					var r_idx := rem_z * width + x
					if kind[r_idx] != KIND_NONE:
						sum_w -= tmp_wild[r_idx]
						sum_d -= tmp_dens[r_idx]
						cnt -= 1
				var add_z := z + r + 1
				if add_z < height:
					var a_idx := add_z * width + x
					if kind[a_idx] != KIND_NONE:
						sum_w += tmp_wild[a_idx]
						sum_d += tmp_dens[a_idx]
						cnt += 1
				if cnt == 0:
					sum_w = 0.0
					sum_d = 0.0


func _sample_field(field: PackedFloat32Array, x: float, z: float, fallback: float) -> float:
	if not has_data() or field.size() != width * height:
		return fallback
	if x < origin.x or z < origin.y or x >= origin.x + float(width) * CELL or z >= origin.y + float(height) * CELL:
		return fallback
	var fx := (x - origin.x) / CELL - 0.5
	var fz := (z - origin.y) / CELL - 0.5
	var ix := int(floor(fx))
	var iz := int(floor(fz))
	var x0 := clampi(ix, 0, width - 1)
	var x1 := clampi(ix + 1, 0, width - 1)
	var z0 := clampi(iz, 0, height - 1)
	var z1 := clampi(iz + 1, 0, height - 1)
	var wx := clampf(fx - float(ix), 0.0, 1.0)
	var wz := clampf(fz - float(iz), 0.0, 1.0)
	var w00 := (1.0 - wx) * (1.0 - wz)
	var w10 := wx * (1.0 - wz)
	var w01 := (1.0 - wx) * wz
	var w11 := wx * wz
	var sum := 0.0
	var wsum := 0.0
	var i00 := z0 * width + x0
	if kind[i00] != KIND_NONE:
		sum += field[i00] * w00
		wsum += w00
	var i10 := z0 * width + x1
	if kind[i10] != KIND_NONE:
		sum += field[i10] * w10
		wsum += w10
	var i01 := z1 * width + x0
	if kind[i01] != KIND_NONE:
		sum += field[i01] * w01
		wsum += w01
	var i11 := z1 * width + x1
	if kind[i11] != KIND_NONE:
		sum += field[i11] * w11
		wsum += w11
	if wsum > 0.0001:
		return sum / wsum
	var cx := clampi(int(round(fx)), 0, width - 1)
	var cz := clampi(int(round(fz)), 0, height - 1)
	var best_d2 := 999999
	var best_val := fallback
	var found := false
	for dz in range(-2, 3):
		var nz := cz + dz
		if nz < 0 or nz >= height:
			continue
		var row := nz * width
		for dx in range(-2, 3):
			var nx := cx + dx
			if nx < 0 or nx >= width:
				continue
			var ni := row + nx
			if kind[ni] != KIND_NONE:
				var d2 := dx * dx + dz * dz
				if not found or d2 < best_d2:
					best_d2 = d2
					best_val = field[ni]
					found = true
	return best_val
