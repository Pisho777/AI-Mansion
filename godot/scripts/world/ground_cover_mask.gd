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

var origin := Vector2.ZERO
var width: int = 0
var height: int = 0
var kind := PackedByteArray()
var soil_y := PackedFloat32Array()
var dist := PackedFloat32Array()
var grass_cells: int = 0
var blocked_cells: int = 0
## Path-like rectangles (paths, terraces, plazas) with their top height, for the
## worn dirt edge drawn around them.
var path_rects: Array[Dictionary] = []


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
				_paint(s["rect"], pass_kind, float(s["top"]))
	for r in tagged_blockers:
		_block(r)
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
			h = (h * 31 + kind[i] * 7 + int(dist[i] * 8.0)) & 0x3fffffff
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


func _index(x: float, z: float) -> int:
	var cx := int(floor((x - origin.x) / CELL))
	var cz := int(floor((z - origin.y) / CELL))
	if cx < 0 or cz < 0 or cx >= width or cz >= height:
		return -1
	return cz * width + cx


func _collect_tagged(node: Node, sources: Array[Dictionary], blockers: Array[Rect2]) -> void:
	if node.is_queued_for_deletion():
		return
	if node is MeshInstance3D and node.has_meta(TAG) and (node as Node3D).is_inside_tree():
		var mi := node as MeshInstance3D
		var box := mi.global_transform * mi.get_aabb()
		var rect := Rect2(box.position.x, box.position.z, box.size.x, box.size.z)
		var top := box.end.y
		match str(mi.get_meta(TAG)):
			"grass":
				sources.append({"rect": rect, "kind": KIND_GRASS, "top": top})
			"grass_wild":
				sources.append({"rect": rect, "kind": KIND_WILD, "top": top})
			"path":
				blockers.append(rect)
				path_rects.append({"rect": rect, "top": top})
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


func _paint(r: Rect2, k: int, top: float) -> void:
	# Sources use cell centres so neighbouring lots do not bleed into each other.
	var x0 := clampi(int(round((r.position.x - origin.x) / CELL)), 0, width)
	var x1 := clampi(int(round((r.end.x - origin.x) / CELL)), 0, width)
	var z0 := clampi(int(round((r.position.y - origin.y) / CELL)), 0, height)
	var z1 := clampi(int(round((r.end.y - origin.y) / CELL)), 0, height)
	for z in range(z0, z1):
		var row := z * width
		for x in range(x0, x1):
			# Overlapping ground (estate lawn over lot ground): the higher top is the
			# visible soil.
			if kind[row + x] == KIND_NONE or top >= soil_y[row + x]:
				kind[row + x] = k
				soil_y[row + x] = maxf(top, soil_y[row + x]) if kind[row + x] == k else top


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
	if node.is_queued_for_deletion():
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
	if node.is_queued_for_deletion() or node is GrassField or node.has_meta("nature_prop"):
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
