class_name PoolStructure
extends Node3D

## One constructible pool, built from its data (ENV-POOL). See PoolShape for the data.
##
## The whole structure is regenerated from the data on every change, so it behaves as
## one integrated piece: change the outline and the walls, floor, coping, water and
## guards follow; change the depth and walls, steps and caustics adapt; remove it and
## everything goes. Geometry is merged per material (a pool is ~6 draw calls), built
## with SurfaceTool, no imported models.
##
## Children:
##   Lining     floor + inner walls + ledges + stairs (pool_tile shader)
##   Coping     stone rim around the outline (or weir + catch trough on an infinity edge)
##   Water      surface following the outline exactly, WaterBody material
##   Deck       optional paved deck carved around the pool
##   Solid      what feet, hands and swimmers touch: floor, walls, rim, ledges, treads
##   Guards     StaticBody3D on its own layer: thin invisible walls so NPCs and pets do
##              not walk into the water by accident. The Master and swimmers ignore it.
##   Markers    invisible meshes tagged for GroundCoverMask (no grass in the pool)
##   Lights     underwater night lights

const TILE_SHADER := "res://shaders/pool_tile.gdshader"
const GUARD_HEIGHT := 1.1
const GUARD_LAYER := 1 << 6 # layer 7
## Floor, walls, ledges and treads under the water: only bodies, never the navmesh.
const POOL_LAYER := 1 << 7 # layer 8
const GROUP := "pool_structures"

static var _tile_mat: ShaderMaterial

var data: Dictionary = {}
var _mats: MansionMaterials = MansionMaterials.new()
var _cells: Dictionary = {}
var _ledges: Dictionary = {}
var _stairs: Array[Dictionary] = []
var _wet_rects: Array[Rect2] = []
var _bounds: Rect2 = Rect2()


func _enter_tree() -> void:
	add_to_group(GROUP)


func setup(p_data: Dictionary) -> void:
	data = PoolShape.normalized(p_data)
	name = "Pool_%s" % str(data["id"])
	set_meta("pool_id", str(data["id"]))
	rebuild()


func rebuild() -> void:
	for c in get_children():
		remove_child(c)
		c.queue_free()
	var cells := PoolShape.cells_of(data)
	_cache_water_query(cells)
	if cells.is_empty():
		return
	var rim := float(data["rim_y"])
	var y_floor := rim - float(data["depth"])
	var y_water := rim - float(data["water_drop"])
	var ledges := PoolShape.ledge_cells(data, cells)
	var runs := PoolShape.outline_runs(cells)
	var inf_side := str(data.get("infinity_edge", ""))
	var inf_line := _infinity_line(cells, inf_side)

	_build_lining(cells, ledges, runs, rim, y_floor, y_water)
	_build_coping(cells, runs, rim, y_water, inf_side, inf_line)
	_build_water(cells, y_water, y_floor)
	_build_deck(cells)
	_build_guards(runs, rim)
	_build_colliders(cells, ledges, runs, rim, y_floor, y_water, inf_side, inf_line)
	_build_markers(cells)
	if bool(data.get("lights", true)):
		_build_lights(cells, y_water)


# ------------------------------------------------------------------ water queries (ANIM-LOCO)

func _cache_water_query(cells: Dictionary) -> void:
	_cells = cells
	_ledges = PoolShape.ledge_cells(data, cells) if not cells.is_empty() else {}
	_stairs.clear()
	for s in data.get("stairs", []):
		var sv := PoolShape.stair_cells(data, s as Dictionary, cells)
		if bool(sv["ok"]):
			_stairs.append(sv)
	_wet_rects = PoolShape.deck_cutouts(data)
	_bounds = PoolShape.bounds_of(cells) if not cells.is_empty() else Rect2()


## Pool whose water surface lies under (or over) the point, or null.
static func pool_at(tree: SceneTree, pos: Vector3) -> PoolStructure:
	if tree == null:
		return null
	for n in tree.get_nodes_in_group(GROUP):
		var p := n as PoolStructure
		if p != null and not p.is_queued_for_deletion() and p.has_cell_at(pos.x, pos.z):
			return p
	return null


func rim_y() -> float:
	return float(data["rim_y"])


func water_y() -> float:
	return rim_y() - float(data["water_drop"])


func bottom_y() -> float:
	return rim_y() - float(data["depth"])


func bounds() -> Rect2:
	return _bounds


func has_cell_at(x: float, z: float) -> bool:
	return _cells.has(PoolShape.cell_of(x, z))


## True when a circle of radius `r` around the point stays inside the pool.
func is_clear_at(x: float, z: float, r: float) -> bool:
	if not has_cell_at(x, z):
		return false
	var d := r * 0.7071
	for o: Vector2 in [Vector2(r, 0), Vector2(-r, 0), Vector2(0, r), Vector2(0, -r),
			Vector2(d, d), Vector2(d, -d), Vector2(-d, d), Vector2(-d, -d)]:
		if not has_cell_at(x + o.x, z + o.y):
			return false
	return true


## Outside the water and outside the coping, weir and trough, which hold nobody.
func is_dry_at(x: float, z: float, margin: float = 0.0) -> bool:
	for r in _wet_rects:
		if r.grow(margin).has_point(Vector2(x, z)):
			return false
	return true


## On the stone edge: not over the water, but past the ground that ends under the coping.
func is_on_rim(x: float, z: float) -> bool:
	return not has_cell_at(x, z) and not is_dry_at(x, z)


## Height of what one stands on under the water: floor, sun ledge or stairs.
func floor_y_at(x: float, z: float) -> float:
	var y := bottom_y()
	var c := PoolShape.cell_of(x, z)
	if _ledges.has(c):
		y = maxf(y, rim_y() - float(_ledges[c]))
	for s in _stairs:
		var rect: Rect2 = s["rect"]
		if not rect.has_point(Vector2(x, z)):
			continue
		var dir: Vector2 = s["dir"]
		var from_wall := 0.0
		if dir.y < 0.0:
			from_wall = rect.end.y - z
		elif dir.y > 0.0:
			from_wall = z - rect.position.y
		elif dir.x < 0.0:
			from_wall = rect.end.x - x
		else:
			from_wall = x - rect.position.x
		# A slope along the middle of the treads: no jerk at each step.
		y = maxf(y, water_y() - 0.10 - maxf(0.0, from_wall / PoolShape.STEP_RUN - 0.5) * PoolShape.STEP_RISE)
	return y


## Places on dry ground beside the pool from which one can jump in:
## [{"out": Vector3 (standing), "in": Vector3 (water), "dir": Vector3}].
func entry_points(spacing: float = 3.0, min_depth: float = 1.0) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for run in PoolShape.outline_runs(_cells):
		var a: Vector2 = run["a"]
		var b: Vector2 = run["b"]
		var n := Vector2(run["out"] as Vector2i)
		var count := maxi(1, int(a.distance_to(b) / spacing))
		for i in range(count):
			var e := a.lerp(b, (float(i) + 0.5) / float(count))
			var wet := e - n * 1.1
			var dry := e + n * 0.85
			if not is_clear_at(wet.x, wet.y, 0.45) or not is_dry_at(dry.x, dry.y, 0.05):
				continue
			if water_y() - floor_y_at(wet.x, wet.y) < min_depth:
				continue
			out.append({"out": Vector3(dry.x, rim_y(), dry.y), "in": Vector3(wet.x, water_y(), wet.y), "dir": Vector3(-n.x, 0.0, -n.y)})
	return out


## Straight line inside the pool with room for a swimmer, deep enough all the way.
func is_swim_lane(from: Vector3, to: Vector3, margin: float, min_depth: float) -> bool:
	var steps := maxi(1, int(ceil(Vector2(to.x - from.x, to.z - from.z).length() / 0.25)))
	for i in range(steps + 1):
		var p := from.lerp(to, float(i) / float(steps))
		if not is_clear_at(p.x, p.z, margin) or water_y() - floor_y_at(p.x, p.z) < min_depth:
			return false
	return true


# ------------------------------------------------------------------ geometry helpers

static func _quad(st: SurfaceTool, p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, n: Vector3) -> void:
	# p0..p3 are given counter-clockwise seen from the side the normal points to;
	# Godot's front faces wind clockwise, so the triangles are emitted reversed.
	for p in [p0, p2, p1, p0, p3, p2]:
		st.set_normal(n)
		st.add_vertex(p)


## Axis-aligned box; `skip` lists faces not to emit ("top", "bottom", "n", "s", "w", "e").
static func _box(st: SurfaceTool, x0: float, x1: float, y0: float, y1: float, z0: float, z1: float, skip: Array = []) -> void:
	if not skip.has("top"):
		_quad(st, Vector3(x0, y1, z1), Vector3(x1, y1, z1), Vector3(x1, y1, z0), Vector3(x0, y1, z0), Vector3.UP)
	if not skip.has("bottom"):
		_quad(st, Vector3(x0, y0, z0), Vector3(x1, y0, z0), Vector3(x1, y0, z1), Vector3(x0, y0, z1), Vector3.DOWN)
	if not skip.has("s"):
		_quad(st, Vector3(x0, y0, z1), Vector3(x1, y0, z1), Vector3(x1, y1, z1), Vector3(x0, y1, z1), Vector3.BACK)
	if not skip.has("n"):
		_quad(st, Vector3(x1, y0, z0), Vector3(x0, y0, z0), Vector3(x0, y1, z0), Vector3(x1, y1, z0), Vector3.FORWARD)
	if not skip.has("w"):
		_quad(st, Vector3(x0, y0, z0), Vector3(x0, y0, z1), Vector3(x0, y1, z1), Vector3(x0, y1, z0), Vector3.LEFT)
	if not skip.has("e"):
		_quad(st, Vector3(x1, y0, z1), Vector3(x1, y0, z0), Vector3(x1, y1, z0), Vector3(x1, y1, z1), Vector3.RIGHT)


## Vertical face on an outline edge from y0 to y1, facing back into the pool.
static func _wall_face(st: SurfaceTool, run: Dictionary, y0: float, y1: float) -> void:
	var a: Vector2 = run["a"]
	var b: Vector2 = run["b"]
	var n: Vector2i = run["out"]
	var inward := Vector3(-n.x, 0.0, -n.y)
	var pa0 := Vector3(a.x, y0, a.y)
	var pb0 := Vector3(b.x, y0, b.y)
	var pa1 := Vector3(a.x, y1, a.y)
	var pb1 := Vector3(b.x, y1, b.y)
	# Orient so the face is counter-clockwise seen from inside the pool.
	var cross := (pb0 - pa0).cross(pa1 - pa0)
	if cross.dot(inward) > 0.0:
		_quad(st, pa0, pb0, pb1, pa1, inward)
	else:
		_quad(st, pb0, pa0, pa1, pb1, inward)


func _mesh_instance(node_name: String, st: SurfaceTool, mat: Material, tag: String = "ignore") -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.name = node_name
	st.index()
	mi.mesh = st.commit()
	mi.material_override = mat
	mi.set_meta(GroundCoverMask.TAG, tag)
	add_child(mi)
	return mi


static func tile_material() -> ShaderMaterial:
	if _tile_mat == null:
		_tile_mat = ShaderMaterial.new()
		_tile_mat.resource_name = "PoolTile"
		_tile_mat.shader = load(TILE_SHADER) as Shader
	return _tile_mat


# ------------------------------------------------------------------ parts

func _build_lining(cells: Dictionary, ledges: Dictionary, runs: Array[Dictionary], rim: float,
		y_floor: float, y_water: float) -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	# Floor: greedy rectangles of the deep cells (ledges have their own top).
	var deep := {}
	for k in cells.keys():
		if not ledges.has(k):
			deep[k] = true
	for gr in PoolShape.greedy_rects(deep):
		var r := Rect2(Vector2(gr.position) * PoolShape.CELL, Vector2(gr.size) * PoolShape.CELL)
		_quad(st, Vector3(r.position.x, y_floor, r.end.y), Vector3(r.end.x, y_floor, r.end.y),
			Vector3(r.end.x, y_floor, r.position.y), Vector3(r.position.x, y_floor, r.position.y), Vector3.UP)
	# Inner walls: rim down to the floor on every outline edge.
	for run in runs:
		_wall_face(st, run, y_floor, rim)
	# Ledges: top surface at their depth and a riser where they meet deeper water.
	for k in ledges.keys():
		var c := k as Vector2i
		var top := rim - float(ledges[c])
		var r := PoolShape.cell_rect(c)
		_quad(st, Vector3(r.position.x, top, r.end.y), Vector3(r.end.x, top, r.end.y),
			Vector3(r.end.x, top, r.position.y), Vector3(r.position.x, top, r.position.y), Vector3.UP)
		for side in PoolShape.SIDES.keys():
			var n: Vector2i = PoolShape.SIDES[side]
			var nb := c + n
			if not cells.has(nb):
				continue
			var nb_top := rim - float(ledges[nb]) if ledges.has(nb) else y_floor
			if nb_top >= top - 0.001:
				continue
			var face := _cell_edge_run(c, n)
			# The riser faces the deeper neighbour: flip `out` so _wall_face points there.
			face["out"] = -n
			_wall_face(st, face, nb_top, top)
	# Stairs: one box per step, the first tread just under the water.
	for s in data.get("stairs", []):
		var sv := PoolShape.stair_cells(data, s as Dictionary, cells)
		if not bool(sv["ok"]):
			continue
		var rect: Rect2 = sv["rect"]
		var dir: Vector2 = sv["dir"]
		var steps := int(sv["steps"])
		for i in range(steps):
			var top := y_water - 0.10 - float(i) * PoolShape.STEP_RISE
			if top <= y_floor + 0.04:
				break
			var depth_from_wall := float(i + 1) * PoolShape.STEP_RUN
			var x0 := rect.position.x
			var x1 := rect.end.x
			var z0 := rect.position.y
			var z1 := rect.end.y
			if dir.y < 0.0:
				z0 = rect.end.y - depth_from_wall
			elif dir.y > 0.0:
				z1 = rect.position.y + depth_from_wall
			elif dir.x < 0.0:
				x0 = rect.end.x - depth_from_wall
			else:
				x1 = rect.position.x + depth_from_wall
			_box(st, x0, x1, y_floor, top, z0, z1, ["bottom"])
	var mi := _mesh_instance("Lining", st, tile_material())
	mi.set_instance_shader_parameter("band_top", rim)
	mi.set_instance_shader_parameter("band_height", 0.30)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON


static func _cell_edge_run(c: Vector2i, n: Vector2i) -> Dictionary:
	var r := PoolShape.cell_rect(c)
	var a: Vector2
	var b: Vector2
	if n == Vector2i(0, -1):
		a = Vector2(r.position.x, r.position.y)
		b = Vector2(r.end.x, r.position.y)
	elif n == Vector2i(0, 1):
		a = Vector2(r.position.x, r.end.y)
		b = Vector2(r.end.x, r.end.y)
	elif n == Vector2i(-1, 0):
		a = Vector2(r.position.x, r.position.y)
		b = Vector2(r.position.x, r.end.y)
	else:
		a = Vector2(r.end.x, r.position.y)
		b = Vector2(r.end.x, r.end.y)
	return {"a": a, "b": b, "out": n}


## World line (x or z) of the infinity edge, or NAN: the outermost edge on that side.
static func _infinity_line(cells: Dictionary, side: String) -> float:
	if side == "" or not PoolShape.SIDES.has(side) or cells.is_empty():
		return NAN
	var b := PoolShape.bounds_of(cells)
	match side:
		"north":
			return b.position.y
		"south":
			return b.end.y
		"west":
			return b.position.x
		_:
			return b.end.x


static func _on_infinity_line(run: Dictionary, side: String, line: float) -> bool:
	if is_nan(line) or str(run["side"]) != side:
		return false
	var a: Vector2 = run["a"]
	return absf((a.y if side in ["north", "south"] else a.x) - line) < 0.01


func _build_coping(cells: Dictionary, runs: Array[Dictionary], rim: float, y_water: float,
		inf_side: String, inf_line: float) -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var weir := SurfaceTool.new()
	weir.begin(Mesh.PRIMITIVE_TRIANGLES)
	var trough := SurfaceTool.new()
	trough.begin(Mesh.PRIMITIVE_TRIANGLES)
	var has_weir := false
	var w := PoolShape.COPING_WIDTH
	for run in runs:
		var a: Vector2 = run["a"]
		var b: Vector2 = run["b"]
		var n: Vector2i = run["out"]
		var lo := Vector2(minf(a.x, b.x), minf(a.y, b.y))
		var hi := Vector2(maxf(a.x, b.x), maxf(a.y, b.y))
		var ext_a := w if PoolShape.is_convex_end(cells, run, false) else 0.0
		var ext_b := w if PoolShape.is_convex_end(cells, run, true) else 0.0
		# Extend along the run at convex corners so the rim turns the corner cleanly.
		var along_x := n.x == 0
		var a_is_lo := (a.x <= b.x) if along_x else (a.y <= b.y)
		var lo_ext := ext_a if a_is_lo else ext_b
		var hi_ext := ext_b if a_is_lo else ext_a
		var x0: float
		var x1: float
		var z0: float
		var z1: float
		if along_x:
			x0 = lo.x - lo_ext
			x1 = hi.x + hi_ext
			z0 = a.y if n.y > 0 else a.y - w
			z1 = a.y + w if n.y > 0 else a.y
		else:
			z0 = lo.y - lo_ext
			z1 = hi.y + hi_ext
			x0 = a.x if n.x > 0 else a.x - w
			x1 = a.x + w if n.x > 0 else a.x
		if _on_infinity_line(run, inf_side, inf_line):
			has_weir = true
			# Weir lip: dark stone just under the water line, water spills over it.
			var lip := PoolShape.WEIR_LIP
			var lx0 := x0 if along_x else (a.x if n.x > 0 else a.x - lip)
			var lx1 := x1 if along_x else (a.x + lip if n.x > 0 else a.x)
			var lz0 := (a.y if n.y > 0 else a.y - lip) if along_x else z0
			var lz1 := (a.y + lip if n.y > 0 else a.y) if along_x else z1
			_box(weir, lx0, lx1, rim - 0.30, y_water - 0.004, lz0, lz1, ["bottom"])
			# Catch trough beyond the lip, a step lower.
			var tw := PoolShape.TROUGH_WIDTH
			var tx0 := x0 if along_x else (lx1 if n.x > 0 else lx0 - tw)
			var tx1 := x1 if along_x else (lx1 + tw if n.x > 0 else lx0)
			var tz0 := (lz1 if n.y > 0 else lz0 - tw) if along_x else z0
			var tz1 := (lz1 + tw if n.y > 0 else lz0) if along_x else z1
			_box(trough, tx0, tx1, rim - 0.30, rim - 0.16, tz0, tz1, ["bottom"])
			continue
		_box(st, x0, x1, rim - 0.10, rim + 0.03, z0, z1, ["bottom"])
	var coping_mat: Material = _mats.finish(str(data.get("coping", "travertine_warm")))
	_mesh_instance("Coping", st, coping_mat)
	if has_weir:
		_mesh_instance("InfinityWeir", weir, _mats.finish("nero_marquina"))
		_mesh_instance("CatchTrough", trough, tile_material())


func _build_water(cells: Dictionary, y_water: float, y_floor: float) -> void:
	# One quad per cell (0.5 m): enough vertices for the swell, exact outline, never
	# outside the inner walls.
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for k in cells.keys():
		var r := PoolShape.cell_rect(k as Vector2i)
		_quad(st, Vector3(r.position.x, y_water, r.end.y), Vector3(r.end.x, y_water, r.end.y),
			Vector3(r.end.x, y_water, r.position.y), Vector3(r.position.x, y_water, r.position.y), Vector3.UP)
	var mi := _mesh_instance("Water", st, WaterBody.material("pool"))
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.set_instance_shader_parameter("water_depth", y_water - y_floor)
	mi.add_to_group("water_body")


func _build_deck(_cells: Dictionary) -> void:
	var deck: Dictionary = data.get("deck", {})
	if deck.is_empty() or not deck.has("rect"):
		return
	var dr := PoolShape.to_rect(deck["rect"])
	var top := float(deck.get("top", data["rim_y"]))
	var pieces := PoolShape.subtract_rects([dr] as Array[Rect2], PoolShape.deck_cutouts(data))
	var body := StaticBody3D.new()
	body.name = "Deck"
	add_child(body)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for r in pieces:
		if r.size.x < 0.02 or r.size.y < 0.02:
			continue
		_box(st, r.position.x, r.end.x, 0.0, top, r.position.y, r.end.y, ["bottom"])
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = Vector3(r.size.x, top + 0.06, r.size.y)
		cs.shape = shape
		cs.position = Vector3(r.get_center().x, (top - 0.06) * 0.5, r.get_center().y)
		body.add_child(cs)
		# The deck is paving: no grass on it (and the lawn draws its worn edge).
		_marker(body, "DeckCover", r, top, "path")
	var mi := MeshInstance3D.new()
	mi.name = "DeckMesh"
	st.index()
	mi.mesh = st.commit()
	mi.material_override = _mats.finish(str(deck.get("finish", "travertine_warm")))
	mi.set_meta(GroundCoverMask.TAG, "ignore")
	body.add_child(mi)


func _build_guards(runs: Array[Dictionary], rim: float) -> void:
	var body := StaticBody3D.new()
	body.name = "Guards"
	body.set_meta("pool_guard", true)
	body.collision_layer = GUARD_LAYER
	body.collision_mask = 0
	add_child(body)
	for run in runs:
		var a: Vector2 = run["a"]
		var b: Vector2 = run["b"]
		var n: Vector2i = run["out"]
		var mid := (a + b) * 0.5 + Vector2(n) * 0.06
		var length := a.distance_to(b)
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = Vector3(length if n.x == 0 else 0.12, GUARD_HEIGHT, 0.12 if n.x == 0 else length)
		cs.shape = shape
		cs.position = Vector3(mid.x, rim + GUARD_HEIGHT * 0.5, mid.y)
		body.add_child(cs)


static func _solid_box(body: StaticBody3D, lo: Vector3, hi: Vector3) -> void:
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = hi - lo
	cs.shape = shape
	cs.position = (lo + hi) * 0.5
	body.add_child(cs)


## The pool as something one can stand in (LOCO-01): same cells, depths and treads as the
## drawn lining, on their own layer, so the navmesh and the mouse do not see them.
func _build_colliders(cells: Dictionary, ledges: Dictionary, runs: Array[Dictionary], rim: float,
		y_floor: float, y_water: float, inf_side: String, inf_line: float) -> void:
	var body := StaticBody3D.new()
	body.name = "Solid"
	body.collision_layer = POOL_LAYER
	body.collision_mask = 0
	add_child(body)
	for gr in PoolShape.greedy_rects(cells):
		var r := Rect2(Vector2(gr.position) * PoolShape.CELL, Vector2(gr.size) * PoolShape.CELL)
		_solid_box(body, Vector3(r.position.x, y_floor - 0.3, r.position.y), Vector3(r.end.x, y_floor, r.end.y))
	var by_depth := {}
	for k in ledges.keys():
		var d := snappedf(float(ledges[k]), 0.001)
		if not by_depth.has(d):
			by_depth[d] = {}
		(by_depth[d] as Dictionary)[k] = true
	for d in by_depth.keys():
		for gr in PoolShape.greedy_rects(by_depth[d]):
			var r := Rect2(Vector2(gr.position) * PoolShape.CELL, Vector2(gr.size) * PoolShape.CELL)
			_solid_box(body, Vector3(r.position.x, y_floor, r.position.y), Vector3(r.end.x, rim - float(d), r.end.y))
	for run in runs:
		var a: Vector2 = run["a"]
		var b: Vector2 = run["b"]
		var n := Vector2(run["out"] as Vector2i)
		var t := (b - a).normalized()
		var w := PoolShape.COPING_WIDTH
		var p0 := a - t * (w if PoolShape.is_convex_end(cells, run, false) else 0.0)
		var p1 := b + t * (w if PoolShape.is_convex_end(cells, run, true) else 0.0)
		if _on_infinity_line(run, inf_side, inf_line):
			# The water spills over a low lip into the trough, which is a shallow floor.
			_solid_strip(body, p0, p1, n, 0.0, PoolShape.WEIR_LIP, y_floor, y_water)
			_solid_strip(body, p0, p1, n, PoolShape.WEIR_LIP, PoolShape.WEIR_LIP + PoolShape.TROUGH_WIDTH, y_floor, rim - 0.16)
		else:
			_solid_strip(body, p0, p1, n, 0.0, w, y_floor, rim + 0.03)
	for s in _stairs:
		for tread in stair_treads(s):
			var r: Rect2 = tread["rect"]
			_solid_box(body, Vector3(r.position.x, y_floor, r.position.y), Vector3(r.end.x, float(tread["top"]), r.end.y))


static func _solid_strip(body: StaticBody3D, a: Vector2, b: Vector2, n: Vector2, d0: float, d1: float, y0: float, y1: float) -> void:
	var r := Rect2(a + n * d0, Vector2.ZERO).expand(b + n * d1)
	_solid_box(body, Vector3(r.position.x, y0, r.position.y), Vector3(r.end.x, y1, r.end.y))


## Treads of a stair from the top down: {"rect": Rect2 (from the wall), "top": float}.
func stair_treads(s: Dictionary) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	var rect: Rect2 = s["rect"]
	var dir: Vector2 = s["dir"]
	for i in range(int(s["steps"])):
		var top := water_y() - 0.10 - float(i) * PoolShape.STEP_RISE
		if top <= bottom_y() + 0.04:
			break
		var depth := float(i + 1) * PoolShape.STEP_RUN
		var r := rect
		if dir.y < 0.0:
			r = Rect2(rect.position.x, rect.end.y - depth, rect.size.x, depth)
		elif dir.y > 0.0:
			r = Rect2(rect.position.x, rect.position.y, rect.size.x, depth)
		elif dir.x < 0.0:
			r = Rect2(rect.end.x - depth, rect.position.y, depth, rect.size.y)
		else:
			r = Rect2(rect.position.x, rect.position.y, depth, rect.size.y)
		out.append({"rect": r, "top": top})
	return out


## Way in and out on foot, one for each stair: {"dry": on the deck in front of the first
## tread, "edge": over the rim, "bottom": past the last tread, "dir": into the water}.
func stair_ways() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for s in _stairs:
		var rect: Rect2 = s["rect"]
		var d2: Vector2 = s["dir"]
		var c := rect.get_center()
		var half := (rect.size.y if d2.x == 0.0 else rect.size.x) * 0.5
		var wall := c - d2 * half
		var dry := wall - d2 * 0.95
		var deep := wall + d2 * (half * 2.0 + 0.5)
		out.append({
			"dry": Vector3(dry.x, rim_y(), dry.y), "edge": Vector3(wall.x, rim_y(), wall.y),
			"bottom": Vector3(deep.x, water_y(), deep.y), "dir": Vector3(d2.x, 0.0, d2.y),
			"width": rect.size.x if d2.x == 0.0 else rect.size.y,
		})
	return out


func _marker(parent: Node, node_name: String, r: Rect2, y: float, tag: String) -> void:
	var m := MeshInstance3D.new()
	m.name = node_name
	var bm := BoxMesh.new()
	bm.size = Vector3(r.size.x, 0.02, r.size.y)
	m.mesh = bm
	m.position = Vector3(r.get_center().x, y, r.get_center().y)
	m.visible = false
	m.set_meta(GroundCoverMask.TAG, tag)
	parent.add_child(m)


func _build_markers(cells: Dictionary) -> void:
	var root := Node3D.new()
	root.name = "GroundCover"
	add_child(root)
	for gr in PoolShape.greedy_rects(cells):
		var r := Rect2(Vector2(gr.position) * PoolShape.CELL, Vector2(gr.size) * PoolShape.CELL)
		_marker(root, "PoolCover", r.grow(PoolShape.COPING_WIDTH), float(data["rim_y"]), "floor")


func _build_lights(cells: Dictionary, y_water: float) -> void:
	var rects := PoolShape.greedy_rects(cells)
	rects.sort_custom(func(a: Rect2i, b: Rect2i) -> bool: return a.get_area() > b.get_area())
	var placed := 0
	for gr in rects:
		if placed >= 4:
			break
		var r := Rect2(Vector2(gr.position) * PoolShape.CELL, Vector2(gr.size) * PoolShape.CELL)
		if r.get_area() < 4.0:
			continue
		var long_x := r.size.x >= r.size.y
		var length := r.size.x if long_x else r.size.y
		var count := clampi(int(round(length / 6.0)), 1, 4 - placed)
		for i in range(count):
			var f := (float(i) + 0.5) / float(count)
			var p := Vector2(r.position.x + r.size.x * f, r.get_center().y) if long_x else Vector2(r.get_center().x, r.position.y + r.size.y * f)
			var pl := OmniLight3D.new()
			pl.name = "PoolGlow_%d" % placed
			pl.position = Vector3(p.x, y_water - 0.30, p.y)
			pl.light_color = Color(0.30, 0.86, 1.0)
			pl.light_energy = 1.3
			pl.omni_range = 6.5
			pl.omni_attenuation = 1.4
			pl.shadow_enabled = false
			pl.set_meta("base_energy", 1.3)
			pl.set_meta("night_lamp", true)
			pl.add_to_group("dynamic_lights")
			add_child(pl)
			placed += 1


## Rectangles of ground this pool removes (lot ground, lawn).
func get_ground_cutouts() -> Array[Rect2]:
	return PoolShape.ground_cutouts(data)
