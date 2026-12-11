class_name MansionArchitecture
extends RefCounted

## Builds the AI MANSION estate as a stack of structurally independent levels
## (WorldLevels contract, docs/Planejamento/Contrato-Espacial-Niveis.md):
##
##   ground      (Y  0.0)  garden lawn, terrace, paths, soil fill under the house
##   basement_1  (Y -3.5)  wine cellar under the dining room
##   foundation  (Y  0.0)  structural deck 0.0..0.5, stone plinth, entrance ramps
##   floor_1     (Y  0.5)  hall (double height), dining, living, kitchen, conservatory
##   floor_2     (Y  4.5)  library, master suite, tech study, galleries over the hall
##   floor_3     (Y  8.5)  belvedere over the library (proves N storeys)
##   roof                  hip roofs on every block, at the ceiling of its top storey
##
## Each level is a BuildingLevel node positioned at its floor elevation; children use
## floor-relative coordinates. Walls are built as runs with real door/window openings
## (lintels, sills, glass) and every piece is registered in SmartWallSystem as an
## occluder with its level, side, rooms, base and height. Stairs belong to the level
## they start from. Mansion footprint: X in [-14, 14], Z in [-14, 4].

const T := 0.26 # wall thickness
const DOOR_HEAD := 2.70

var mats: MansionMaterials
var wall_system: SmartWallSystem
var levels: Dictionary = {} # level_id -> BuildingLevel

var _soil_mat: StandardMaterial3D
var _roof_mat: Material
var _roof_glass_mat: StandardMaterial3D
var _plinth_mat: StandardMaterial3D
var _cons_glass_mat: StandardMaterial3D


func _init(p_mats: MansionMaterials, p_wall_system: SmartWallSystem) -> void:
	mats = p_mats
	wall_system = p_wall_system
	_soil_mat = mats.get_pbr_mat("arch_soil", Color(0.24, 0.18, 0.13), 0.95)
	_roof_mat = mats.finish("slate_roof")
	_roof_glass_mat = mats.get_pbr_mat("arch_roof_glass", Color(0.52, 0.74, 0.78), 0.22, 0.15)
	_plinth_mat = mats.get_pbr_mat("arch_plinth_stone", Color(0.55, 0.52, 0.48), 0.9)
	_cons_glass_mat = StandardMaterial3D.new()
	_cons_glass_mat.albedo_color = Color(0.70, 0.88, 0.92, 0.32)
	_cons_glass_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_cons_glass_mat.roughness = 0.15


static func e(storey: int) -> float:
	return WorldLevels.storey_elevation(storey)


func build_all(root: Node3D) -> Dictionary:
	var arch_root := Node3D.new()
	arch_root.name = "Architecture"
	root.add_child(arch_root)

	var mansion_rect := Rect2(-14.0, -14.0, 28.0, 18.0)
	WorldLevels.register_building_footprint(mansion_rect)

	_make_level(arch_root, WorldLevels.LEVEL_GROUND, WorldLevels.GROUND_STOREY, WorldLevels.Kind.GROUND, 0.0, [Rect2(-17.0, -17.0, 34.0, 39.0)])
	_make_level(arch_root, "basement_1", -1, WorldLevels.Kind.BASEMENT, e(-1), [Rect2(-14.0, -14.0, 9.0, 9.0)])
	_make_level(arch_root, WorldLevels.LEVEL_FOUNDATION, -999, WorldLevels.Kind.FOUNDATION, 0.0, [mansion_rect])
	_make_level(arch_root, "floor_1", 0, WorldLevels.Kind.STOREY, e(0), [mansion_rect])
	_make_level(arch_root, "floor_2", 1, WorldLevels.Kind.STOREY, e(1), [
		Rect2(-14.0, -14.0, 9.0, 18.0), Rect2(5.0, -14.0, 9.0, 10.0), Rect2(-5.0, -11.2, 10.0, 8.2)])
	_make_level(arch_root, "floor_3", 2, WorldLevels.Kind.STOREY, e(2), [Rect2(-14.0, -14.0, 9.0, 9.5)])
	_make_level(arch_root, WorldLevels.LEVEL_ROOF, 1000, WorldLevels.Kind.ROOF, 0.0, [mansion_rect])

	levels["basement_1"].add_connection("floor_1")
	levels["floor_1"].add_connection("basement_1")
	levels["floor_1"].add_connection("floor_2")
	levels["floor_1"].add_connection(WorldLevels.LEVEL_GROUND)
	levels["floor_2"].add_connection("floor_1")
	levels["floor_2"].add_connection("floor_3")
	levels["floor_3"].add_connection("floor_2")

	_build_ground(levels[WorldLevels.LEVEL_GROUND])
	_build_basement(levels["basement_1"])
	_build_foundation(levels[WorldLevels.LEVEL_FOUNDATION])
	_build_floor_1(levels["floor_1"])
	_build_floor_2(levels["floor_2"])
	_build_floor_3(levels["floor_3"])
	_build_roofs(levels[WorldLevels.LEVEL_ROOF])

	# Legacy alias kept for tools/tests that look the staircase up by path.
	var stairs: Node = (levels["floor_1"] as BuildingLevel).structure.get_node_or_null("ImperialStaircase")
	if stairs != null:
		var alias := Node3D.new()
		alias.name = "ImperialStaircase"
		alias.set_meta("alias_of", "Level_floor_1/Structure/ImperialStaircase")
		arch_root.add_child(alias)

	if wall_system != null:
		for lv in levels.values():
			wall_system.register_level(lv)
	return levels


func _make_level(parent: Node3D, id: String, storey: int, kind: int, elevation: float, rects: Array) -> BuildingLevel:
	var lv := BuildingLevel.create(id, storey, kind, elevation)
	for r in rects:
		lv.add_footprint(r)
	parent.add_child(lv)
	levels[id] = lv
	return lv


# ---------------------------------------------------------------- primitives

func _box(parent: Node3D, node_name: String, pos: Vector3, size: Vector3, mat: Material, with_collision: bool = true) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.name = node_name
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	if with_collision:
		var body := StaticBody3D.new()
		body.name = node_name + "_Col"
		var col := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = size
		col.shape = shape
		body.position = pos
		body.add_child(col)
		parent.add_child(body)
	return mi


## A painted rug: a thin slab whose shader needs its half size (VIS-C).
func _rug(parent: Node3D, node_name: String, x0: float, x1: float, z0: float, z1: float, y0: float, y1: float, mat: Material) -> MeshInstance3D:
	var mi := _slab(parent, node_name, x0, x1, z0, z1, y0, y1, mat, false)
	mi.set_instance_shader_parameter("half_size", Vector2((x1 - x0) * 0.5, (z1 - z0) * 0.5))
	return mi


## Box defined by XZ bounds and a vertical span (floor-relative).
func _slab(parent: Node3D, node_name: String, x0: float, x1: float, z0: float, z1: float, y0: float, y1: float, mat: Material, with_collision: bool = true) -> MeshInstance3D:
	return _box(parent, node_name, Vector3((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5), Vector3(x1 - x0, y1 - y0, z1 - z0), mat, with_collision)


func _collider(parent: Node3D, node_name: String, center: Vector3, size: Vector3) -> void:
	var body := StaticBody3D.new()
	body.name = node_name
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	body.position = center
	body.add_child(col)
	parent.add_child(body)


## One registered wall piece: a pivot at its base so SmartWallSystem can lower it
## (Sims-style walls-down) without moving its collision.
func _wall_piece(level: BuildingLevel, node_name: String, center_xz: Vector2, base: float, height: float, length: float, axis: String, mat: Material, info: Dictionary, outer_mat: Material = null, outward: Vector3 = Vector3.ZERO, is_glass: bool = false) -> Node3D:
	var size := Vector3(length, height, T) if axis == "x" else Vector3(T, height, length)
	var pivot := Node3D.new()
	pivot.name = node_name
	pivot.position = Vector3(center_xz.x, base, center_xz.y)
	level.structure.add_child(pivot)

	var mi := MeshInstance3D.new()
	mi.name = "Mesh"
	var bm := BoxMesh.new()
	if is_glass:
		bm.size = Vector3(length, height, 0.06) if axis == "x" else Vector3(0.06, height, length)
	else:
		bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = Vector3(0.0, height * 0.5, 0.0)
	pivot.add_child(mi)

	if outer_mat != null and outward != Vector3.ZERO and not is_glass:
		var veneer := MeshInstance3D.new()
		veneer.name = "Facade"
		var vm := BoxMesh.new()
		vm.size = Vector3(length, height, 0.05) if axis == "x" else Vector3(0.05, height, length)
		veneer.mesh = vm
		veneer.material_override = outer_mat
		veneer.position = Vector3(0.0, height * 0.5, 0.0) + outward * (T * 0.5 + 0.02)
		pivot.add_child(veneer)

	var d := info.duplicate()
	d["base"] = base
	d["height"] = height
	d["size"] = size
	d["axis"] = axis
	d["is_glass"] = is_glass
	if wall_system != null:
		wall_system.register_wall_piece(pivot, level, d)
	return pivot


## Builds a straight wall with openings. `openings` entries:
##   {"from": a, "to": b, "kind": "door"|"window"|"glass", "sill": s, "head": h}
## Doors leave a walkable gap (no collision); windows/glass keep full collision.
func _wall_run(level: BuildingLevel, wall_name: String, axis: String, fixed: float, a0: float, a1: float, openings: Array, mat: Material, info: Dictionary, base: float = 0.0, height: float = WorldLevels.CLEAR_HEIGHT, outer_mat: Material = null) -> void:
	var outward := Vector3.ZERO
	match str(info.get("side", "")):
		"north":
			outward = Vector3(0, 0, -1)
		"south":
			outward = Vector3(0, 0, 1)
		"west":
			outward = Vector3(-1, 0, 0)
		"east":
			outward = Vector3(1, 0, 0)
	if not bool(info.get("exterior", false)):
		outer_mat = null
	# Every piece of this run shares the run id and line, so the visibility system
	# can lower the whole wall at once instead of leaving piers and windows standing.
	info = info.duplicate()
	info["run"] = "%s/%s" % [level.level_id, wall_name]
	info["axis"] = axis
	info["fixed"] = fixed

	var sorted := openings.duplicate()
	sorted.sort_custom(func(p, q): return float(p["from"]) < float(q["from"]))
	var top := base + height
	var cursor := a0
	var idx := 0
	var solid_spans: Array = []
	var span_start := a0
	for op in sorted:
		var o0: float = op["from"]
		var o1: float = op["to"]
		var kind: String = op.get("kind", "door")
		if o0 > cursor + 0.01:
			_wall_piece(level, "%s_%d" % [wall_name, idx], _xz(axis, fixed, (cursor + o0) * 0.5), base, height, o0 - cursor, axis, mat, info, outer_mat, outward)
			idx += 1
		var sill: float = op.get("sill", base)
		var head: float = minf(op.get("head", DOOR_HEAD), top)
		var mid := (o0 + o1) * 0.5
		var w := o1 - o0
		if kind != "door" and sill > base + 0.01:
			_wall_piece(level, "%s_%d_sill" % [wall_name, idx], _xz(axis, fixed, mid), base, sill - base, w, axis, mat, info, outer_mat, outward)
		if kind != "door":
			var glass_mat: Material = _cons_glass_mat if kind == "glass" else mats.window_warm_glass()
			_wall_piece(level, "%s_%d_glass" % [wall_name, idx], _xz(axis, fixed, mid), sill, head - sill, w, axis, glass_mat, info, null, outward, true)
		if head < top - 0.01:
			_wall_piece(level, "%s_%d_lintel" % [wall_name, idx], _xz(axis, fixed, mid), head, top - head, w, axis, mat, info, outer_mat, outward)
		if kind == "door":
			if o0 > span_start + 0.01:
				solid_spans.append([span_start, o0])
			span_start = o1
		idx += 1
		cursor = o1
	if a1 > cursor + 0.01:
		_wall_piece(level, "%s_%d" % [wall_name, idx], _xz(axis, fixed, (cursor + a1) * 0.5), base, height, a1 - cursor, axis, mat, info, outer_mat, outward)
	if a1 > span_start + 0.01:
		solid_spans.append([span_start, a1])

	# Full-height collision for every non-door span (windows are not passable).
	var ci := 0
	for sp in solid_spans:
		var s0: float = sp[0]
		var s1: float = sp[1]
		var c := _xz(axis, fixed, (s0 + s1) * 0.5)
		var sz := Vector3(s1 - s0, height, T) if axis == "x" else Vector3(T, height, s1 - s0)
		_collider(level.structure, "%s_Col%d" % [wall_name, ci], Vector3(c.x, base + height * 0.5, c.y), sz)
		ci += 1
	# Door lintels still need collision above the opening (keeps heads solid).
	for op in sorted:
		if str(op.get("kind", "door")) != "door":
			continue
		var head2: float = minf(op.get("head", DOOR_HEAD), top)
		if head2 < top - 0.01:
			var o0b: float = op["from"]
			var o1b: float = op["to"]
			var cc := _xz(axis, fixed, (o0b + o1b) * 0.5)
			var lsz := Vector3(o1b - o0b, top - head2, T) if axis == "x" else Vector3(T, top - head2, o1b - o0b)
			_collider(level.structure, "%s_LintelCol%d" % [wall_name, sorted.find(op)], Vector3(cc.x, head2 + (top - head2) * 0.5, cc.y), lsz)


static func _xz(axis: String, fixed: float, along: float) -> Vector2:
	return Vector2(along, fixed) if axis == "x" else Vector2(fixed, along)


static func _win(center: float, width: float, sill: float = 0.9, head: float = 2.8, kind: String = "window") -> Dictionary:
	return {"from": center - width * 0.5, "to": center + width * 0.5, "kind": kind, "sill": sill, "head": head}


static func _door(a: float, b: float, head: float = DOOR_HEAD) -> Dictionary:
	return {"from": a, "to": b, "kind": "door", "head": head}


static func _winfo(rooms: Array, side: String, exterior: bool) -> Dictionary:
	return {"rooms": rooms, "room_id": rooms[0] if not rooms.is_empty() else "", "side": side, "exterior": exterior}


func _balustrade(parent: Node3D, node_name: String, start_pt: Vector3, end_pt: Vector3, with_col: bool = true) -> void:
	var diff := end_pt - start_pt
	var length := diff.length()
	if length < 0.2:
		return
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = (start_pt + end_pt) * 0.5
	holder.rotation.y = atan2(diff.x, diff.z)
	parent.add_child(holder)
	var rise := end_pt.y - start_pt.y
	var tilt := -atan2(rise, Vector2(diff.x, diff.z).length())

	var rail_root := Node3D.new()
	rail_root.rotation.x = tilt
	holder.add_child(rail_root)
	var flat_len := length
	for spec in [[0.14, 0.07, 0.22], [0.12, 0.88, 0.24]]:
		var m := MeshInstance3D.new()
		var b := BoxMesh.new()
		b.size = Vector3(spec[2], spec[0], flat_len)
		m.mesh = b
		m.material_override = mats.ivory_stone()
		m.position = Vector3(0.0, spec[1], 0.0)
		rail_root.add_child(m)
	var count := maxi(2, int(length / 0.45))
	for i in range(count + 1):
		var t := float(i) / float(count)
		var z_off := -flat_len * 0.5 + t * flat_len
		var post := MeshInstance3D.new()
		var is_end := (i == 0 or i == count)
		var pm := BoxMesh.new()
		pm.size = Vector3(0.22 if is_end else 0.10, 0.82, 0.22 if is_end else 0.10)
		post.mesh = pm
		post.material_override = mats.ivory_stone()
		post.position = Vector3(0.0, 0.48, z_off)
		rail_root.add_child(post)
	if with_col:
		var body := StaticBody3D.new()
		var col := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = Vector3(0.26, 1.1, flat_len)
		col.shape = shape
		body.position = Vector3(0.0, 0.55, 0.0)
		body.add_child(col)
		rail_root.add_child(body)


## Walkable ramp collider from p_start to p_end (floor-relative points on the stair surface).
func _ramp(parent: Node3D, node_name: String, p_start: Vector3, p_end: Vector3, width: float) -> void:
	var dir := p_end - p_start
	var body := StaticBody3D.new()
	body.name = node_name
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(width, 0.18, dir.length())
	col.shape = shape
	body.add_child(col)
	parent.add_child(body)
	var mid := (p_start + p_end) * 0.5
	body.look_at_from_position(mid - Vector3(0.0, 0.09, 0.0), p_end - Vector3(0.0, 0.09, 0.0), Vector3.UP)
	body.set_meta("stair_ramp", true)


## Straight stair with visual steps + ramp collider. Rises `rise` from `start` along `dir`.
func _straight_stair(parent: Node3D, node_name: String, start: Vector3, dir: Vector3, run: float, rise: float, width: float, steps: int, runner: bool = true) -> Node3D:
	var holder := Node3D.new()
	holder.name = node_name
	parent.add_child(holder)
	var step_run := run / float(steps)
	var step_rise := rise / float(steps)
	var horiz := dir.normalized()
	var along_x := absf(horiz.x) > 0.5
	for i in range(steps):
		var top := start.y + float(i + 1) * step_rise
		var center := start + horiz * ((float(i) + 0.5) * step_run)
		var h := top - start.y
		var size := Vector3(step_run + 0.03, h, width) if along_x else Vector3(width, h, step_run + 0.03)
		_box(holder, "Step_%d" % i, Vector3(center.x, start.y + h * 0.5, center.z), size, mats.ivory_stone(), false)
		if runner:
			var rs := Vector3(step_run + 0.02, 0.024, width * 0.62) if along_x else Vector3(width * 0.62, 0.024, step_run + 0.02)
			_box(holder, "Runner_%d" % i, Vector3(center.x, top + 0.012, center.z), rs, mats.crimson_velvet(), false)
	var end := start + horiz * run + Vector3(0.0, rise, 0.0)
	_ramp(holder, node_name + "_Ramp", start, end, width - 0.1)
	holder.set_meta("stair_start", start)
	holder.set_meta("stair_end", end)
	return holder


## Hip roof (four slopes) over an XZ rectangle starting at absolute `base_y`.
func _hip_roof(parent: Node3D, node_name: String, x0: float, x1: float, z0: float, z1: float, base_y: float, height: float, mat: Material, overhang: float = 0.45) -> MeshInstance3D:
	var ax0 := x0 - overhang
	var ax1 := x1 + overhang
	var az0 := z0 - overhang
	var az1 := z1 + overhang
	var w := ax1 - ax0
	var d := az1 - az0
	var top := base_y + height
	var r0: Vector3
	var r1: Vector3
	if w >= d:
		r0 = Vector3(ax0 + d * 0.5, top, (az0 + az1) * 0.5)
		r1 = Vector3(ax1 - d * 0.5, top, (az0 + az1) * 0.5)
	else:
		r0 = Vector3((ax0 + ax1) * 0.5, top, az0 + w * 0.5)
		r1 = Vector3((ax0 + ax1) * 0.5, top, az1 - w * 0.5)
	var c00 := Vector3(ax0, base_y, az0)
	var c10 := Vector3(ax1, base_y, az0)
	var c11 := Vector3(ax1, base_y, az1)
	var c01 := Vector3(ax0, base_y, az1)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var tris: Array = []
	if w >= d:
		tris = [[c01, c11, r1], [c01, r1, r0], [c10, c00, r0], [c10, r0, r1], [c00, c01, r0], [c11, c10, r1]]
	else:
		tris = [[c00, c01, r1], [c00, r1, r0], [c11, c10, r0], [c11, r0, r1], [c10, c00, r0], [c01, c11, r1]]
	# Godot treats clockwise triangles as front faces; the lists above are
	# counter-clockwise seen from outside, so emit them reversed. Before this the
	# slopes were back-face culled and only the flat cornice showed (VIS-AFK-01).
	for t in tris:
		for i in range(t.size() - 1, -1, -1):
			st.add_vertex(t[i])
	st.generate_normals()
	var mi := MeshInstance3D.new()
	mi.name = node_name
	mi.mesh = st.commit()
	mi.material_override = mat
	parent.add_child(mi)
	# Cornice slab closing the top of the walls under the roof.
	_box(parent, node_name + "_Cornice", Vector3((x0 + x1) * 0.5, base_y + 0.09, (z0 + z1) * 0.5), Vector3(x1 - x0 + overhang * 1.4, 0.18, z1 - z0 + overhang * 1.4), mats.ivory_stone(), false)
	if wall_system != null:
		wall_system.register_occluder(mi, levels[WorldLevels.LEVEL_ROOF], AABB(Vector3(ax0, base_y, az0), Vector3(w, height, d)))
	return mi


# ---------------------------------------------------------------- ground (Solo)

func _build_ground(lv: BuildingLevel) -> void:
	var g := lv.structure
	# Lawn around the house (top at Y = 0). The area under the house is soil fill.
	# ground_cover meta feeds GroundCoverMask: grass grows on lawns, never on paths.
	for lawn in [
		_slab(g, "Lawn_South", -17.0, 17.0, 4.0, 22.0, -0.30, 0.0, mats.grass(Vector2(17.0, 9.0))),
		_slab(g, "Lawn_West", -17.0, -14.0, -17.0, 4.0, -0.30, 0.0, mats.grass(Vector2(1.5, 10.5))),
		_slab(g, "Lawn_East", 14.0, 17.0, -17.0, 4.0, -0.30, 0.0, mats.grass(Vector2(1.5, 10.5))),
		_slab(g, "Lawn_North", -14.0, 14.0, -17.0, -14.0, -0.30, 0.0, mats.grass(Vector2(14.0, 1.5))),
	]:
		(lawn as Node).set_meta(GroundCoverMask.TAG, "grass")
	for path in [
		_slab(g, "FrontTerrace", -14.5, 14.5, 4.0, 6.6, -0.20, 0.005, mats.cobble(Vector2(12.0, 1.0))),
		_slab(g, "Path_NorthSouth", -1.4, 1.4, 6.6, 21.0, -0.06, 0.012, mats.cobble(Vector2(1.5, 8.0)), false),
		_slab(g, "Path_EastWest", -12.0, 12.0, 11.3, 13.7, -0.06, 0.013, mats.cobble(Vector2(12.0, 1.2)), false),
		_slab(g, "FountainPlaza", -3.5, 3.5, 9.0, 16.0, -0.06, 0.014, mats.cobble(Vector2(3.5, 3.5)), false),
	]:
		(path as Node).set_meta(GroundCoverMask.TAG, "path")
	# Soil fill under the house: hidden from view by the foundation deck, exposed as a
	# cut plane when the camera shows the basement (Sims-style ground cut).
	var fills := [
		_slab(g, "SoilFill_East", -5.0, 14.0, -14.0, 4.0, -3.6, -0.02, _soil_mat, false),
		_slab(g, "SoilFill_SouthWest", -14.0, -5.0, -5.0, 4.0, -3.6, -0.02, _soil_mat, false),
	]
	# Basement view: the soil fill drops to a cut plane just under the cellar floor so
	# it no longer covers the cellar from the camera.
	var cuts := [
		_slab(g, "SoilCut_East", -5.0, 14.0, -14.0, 4.0, -3.62, -3.52, _soil_mat, false),
		_slab(g, "SoilCut_SouthWest", -14.0, -5.0, -5.0, 4.0, -3.62, -3.52, _soil_mat, false),
	]
	if wall_system != null:
		for f: Node3D in fills:
			wall_system.register_ground_cover(f, false)
		for c: Node3D in cuts:
			wall_system.register_ground_cover(c, true)
	else:
		for c: Node3D in cuts:
			c.visible = false


# ---------------------------------------------------------------- basement_1

func _build_basement(lv: BuildingLevel) -> void:
	var s := lv.structure
	var h := 3.5 # up to the underside of the foundation deck (Y = 0.0)
	_slab(s, "Floor_Cellar", -14.0, -5.0, -14.0, -5.0, -0.30, 0.0, mats.cobble(Vector2(4.5, 4.5)))
	var stone := mats.exterior_stone(Vector2(4.0, 1.5))
	_wall_run(lv, "Cellar_North", "x", -14.0, -14.0, -5.0, [], stone, _winfo(["cellar"], "north", true), 0.0, h)
	_wall_run(lv, "Cellar_West", "z", -14.0, -14.0, -5.0, [], stone, _winfo(["cellar"], "west", true), 0.0, h)
	_wall_run(lv, "Cellar_South", "x", -5.0, -14.0, -5.0, [], stone, _winfo(["cellar"], "south", true), 0.0, h)
	_wall_run(lv, "Cellar_East", "z", -5.0, -14.0, -5.0, [], stone, _winfo(["cellar"], "east", true), 0.0, h)
	# Stair floor_1 -> basement belongs to the lower level: from (x=-13.05, z=-11.3) at
	# the cellar floor up to (z=-5.6) at the first-floor elevation (+4.0 m).
	_straight_stair(s, "CellarStair", Vector3(-13.05, 0.0, -11.3), Vector3(0, 0, 1), 5.7, WorldLevels.STOREY_HEIGHT, 1.5, 16, false)
	_balustrade(s, "CellarStairRail", Vector3(-12.25, 0.0, -11.3), Vector3(-12.25, 2.4, -7.9), true)


# ---------------------------------------------------------------- foundation

func _build_foundation(lv: BuildingLevel) -> void:
	var s := lv.structure
	var top := WorldLevels.FOUNDATION_HEIGHT
	var deck := mats.exterior_stone(Vector2(6.0, 0.4))
	# Structural deck (Y 0.0..0.5) with the cellar-stair opening x[-13.87,-12.2] z[-11.4,-5.4].
	_slab(s, "Deck_Main", -12.2, 14.0, -14.0, 4.0, 0.0, top, deck)
	_slab(s, "Deck_WestNorth", -14.0, -12.2, -14.0, -11.4, 0.0, top, deck)
	_slab(s, "Deck_WestSouth", -14.0, -12.2, -5.4, 4.0, 0.0, top, deck)
	# Stone plinth proud of the façade, all around the footprint.
	var p := 0.14
	_slab(s, "Plinth_North", -14.0 - p, 14.0 + p, -14.0 - p, -14.0 + 0.02, -0.05, top + 0.06, _plinth_mat, false)
	_slab(s, "Plinth_South", -14.0 - p, 14.0 + p, 4.0 - 0.02, 4.0 + p, -0.05, top + 0.06, _plinth_mat, false)
	_slab(s, "Plinth_West", -14.0 - p, -14.0 + 0.02, -14.0, 4.0, -0.05, top + 0.06, _plinth_mat, false)
	_slab(s, "Plinth_East", 14.0 - 0.02, 14.0 + p, -14.0, 4.0, -0.05, top + 0.06, _plinth_mat, false)
	# Grand entrance: porch + three visual steps + walkable ramp down to the Solo.
	_slab(s, "Porch_Main", -3.2, 3.2, 4.0, 5.0, 0.0, top, deck)
	for i in range(3):
		var z0 := 5.0 + float(i) * 0.5
		_slab(s, "PorchStep_%d" % i, -2.4, 2.4, z0, z0 + 0.5, 0.0, top - float(i + 1) * (top / 3.0) + 0.001, mats.ivory_stone(), false)
	_ramp(s, "Porch_Ramp", Vector3(0.0, top, 5.0), Vector3(0.0, 0.0, 6.5), 4.7)
	_balustrade(s, "Porch_Rail_W", Vector3(-3.2, top, 4.1), Vector3(-3.2, top, 5.0), true)
	_balustrade(s, "Porch_Rail_E", Vector3(3.2, top, 4.1), Vector3(3.2, top, 5.0), true)
	# Conservatory garden door: small porch + ramp.
	_slab(s, "Porch_Conservatory", 8.4, 10.6, 4.0, 4.6, 0.0, top, deck)
	_slab(s, "ConsStep", 8.6, 10.4, 4.6, 5.3, 0.0, top * 0.5, mats.ivory_stone(), false)
	_ramp(s, "Conservatory_Ramp", Vector3(9.5, top, 4.6), Vector3(9.5, 0.0, 6.0), 2.0)


# ---------------------------------------------------------------- floor_1

func _build_floor_1(lv: BuildingLevel) -> void:
	var s := lv.structure
	var fin := Node3D.new()
	fin.name = "Finishes"
	s.add_child(fin)
	# Floor finishes (visual only: the walking surface is the foundation deck).
	_slab(fin, "Finish_GrandHall", -5.0, 5.0, -14.0, 4.0, 0.0, 0.02, mats.cream_marble(Vector2(5.0, 9.0)), false)
	_rug(fin, "GrandHallMedallion", -2.3, 2.3, -4.8, -0.2, 0.02, 0.035, mats.marble_medallion())
	_slab(fin, "Finish_Dining", -12.2, -5.0, -14.0, -5.0, 0.0, 0.02, mats.walnut_parquet(Vector2(3.5, 4.5)), false)
	_slab(fin, "Finish_DiningWest", -14.0, -12.2, -14.0, -11.4, 0.0, 0.02, mats.walnut_parquet(Vector2(1.0, 1.4)), false)
	_rug(fin, "Rug_Dining", -12.0, -7.0, -12.2, -6.8, 0.02, 0.035, mats.rug_burgundy())
	_slab(fin, "Finish_Living", -14.0, -5.0, -5.0, 4.0, 0.0, 0.02, mats.wood_floor(Vector2(4.0, 4.0)), false)
	_rug(fin, "Rug_Living", -12.3, -6.7, -3.1, 2.1, 0.02, 0.035, mats.rug_emerald())
	_slab(fin, "Finish_Kitchen", 5.0, 14.0, -14.0, -4.0, 0.0, 0.02, mats.marble_checker(Vector2(4.5, 5.0)), false)
	_slab(fin, "Finish_Conservatory", 5.0, 14.0, -4.0, 4.0, 0.0, 0.02, mats.cream_marble(Vector2(4.5, 4.0)), false)

	var wall := mats.ivory_wall(Vector2(3.0, 1.2))
	var facade := mats.exterior_stone(Vector2(3.0, 1.5))

	# Exterior — north (back)
	_wall_run(lv, "F1_North_Dining", "x", -14.0, -14.0, -5.0, [_win(-9.5, 1.6)], wall, _winfo(["dining_room"], "north", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)
	_wall_run(lv, "F1_North_Hall", "x", -14.0, -5.0, 5.0, [_win(0.0, 2.0, 1.0, 3.2)], wall, _winfo(["grand_hall"], "north", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)
	_wall_run(lv, "F1_North_Kitchen", "x", -14.0, 5.0, 14.0, [_win(9.5, 1.6)], wall, _winfo(["kitchen"], "north", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)
	# Exterior — west
	_wall_run(lv, "F1_West_Dining", "z", -14.0, -14.0, -5.0, [_win(-9.5, 1.4)], wall, _winfo(["dining_room"], "west", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)
	_wall_run(lv, "F1_West_Living", "z", -14.0, -5.0, 4.0, [_win(-3.2, 1.4)], wall, _winfo(["living_room"], "west", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)
	# Exterior — south (front façade, faces the camera)
	_wall_run(lv, "F1_South_Living", "x", 4.0, -14.0, -5.0, [_win(-11.5, 1.4), _win(-7.5, 1.4)], wall, _winfo(["living_room"], "south", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)
	_wall_run(lv, "F1_South_Hall", "x", 4.0, -5.0, 5.0, [_win(-3.6, 1.1), _door(-1.8, 1.8, 3.0), _win(3.6, 1.1)], wall, _winfo(["grand_hall"], "south", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)
	_wall_run(lv, "F1_South_Cons", "x", 4.0, 5.0, 14.0, [
		{"from": 5.4, "to": 8.3, "kind": "glass", "sill": 0.9, "head": 3.3},
		_door(8.6, 10.4),
		{"from": 10.7, "to": 13.6, "kind": "glass", "sill": 0.9, "head": 3.3}], wall, _winfo(["conservatory"], "south", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)
	# Exterior — east
	_wall_run(lv, "F1_East_Kitchen", "z", 14.0, -14.0, -4.0, [_win(-9.0, 1.6)], wall, _winfo(["kitchen"], "east", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)
	_wall_run(lv, "F1_East_Cons", "z", 14.0, -4.0, 4.0, [{"from": -3.6, "to": 3.6, "kind": "glass", "sill": 0.9, "head": 3.3}], wall, _winfo(["conservatory"], "east", true), 0.0, WorldLevels.CLEAR_HEIGHT, facade)

	# Interior partitions (doors with real lintels)
	_wall_run(lv, "F1_Dining_Living", "x", -5.0, -14.0, -5.0, [_door(-10.5, -8.5)], wall, _winfo(["dining_room", "living_room"], "interior_z", false))
	_wall_run(lv, "F1_Dining_Hall", "z", -5.0, -14.0, -5.0, [_door(-10.5, -8.5)], wall, _winfo(["dining_room", "grand_hall"], "interior_x", false))
	_wall_run(lv, "F1_Living_Hall", "z", -5.0, -5.0, 4.0, [_door(-1.5, 0.8)], wall, _winfo(["living_room", "grand_hall"], "interior_x", false))
	_wall_run(lv, "F1_Kitchen_Hall", "z", 5.0, -14.0, -4.0, [_door(-10.0, -7.8)], wall, _winfo(["kitchen", "grand_hall"], "interior_x", false))
	_wall_run(lv, "F1_Cons_Hall", "z", 5.0, -4.0, 4.0, [_door(-2.5, 2.5, 3.0)], wall, _winfo(["conservatory", "grand_hall"], "interior_x", false))
	_wall_run(lv, "F1_Kitchen_Cons", "x", -4.0, 5.0, 14.0, [_door(8.0, 11.0)], wall, _winfo(["kitchen", "conservatory"], "interior_z", false))

	# Guard rail around the cellar-stair opening.
	_balustrade(s, "CellarOpeningRail_E", Vector3(-12.2, 0.0, -11.4), Vector3(-12.2, 0.0, -6.7), true)
	_balustrade(s, "CellarOpeningRail_N", Vector3(-13.85, 0.0, -11.4), Vector3(-12.2, 0.0, -11.4), true)

	_build_imperial_staircase(lv)


func _build_imperial_staircase(lv: BuildingLevel) -> void:
	## Two-flight imperial staircase from floor_1 (local 0) to floor_2 (local +4.0):
	## lower central flight to a mid landing (+2.0), then twin flights to X = ±5.
	var st := Node3D.new()
	st.name = "ImperialStaircase"
	lv.structure.add_child(st)
	var mid_h := WorldLevels.STOREY_HEIGHT * 0.5
	var full_h := WorldLevels.STOREY_HEIGHT
	_straight_stair(st, "LowerFlight", Vector3(0.0, 0.0, -6.4), Vector3(0, 0, -1), 4.4, mid_h, 2.6, 11)
	_balustrade(st, "LowerBalustrade_W", Vector3(-1.32, 0.0, -6.4), Vector3(-1.32, mid_h, -10.8), true)
	_balustrade(st, "LowerBalustrade_E", Vector3(1.32, 0.0, -6.4), Vector3(1.32, mid_h, -10.8), true)
	_box(st, "MidLanding", Vector3(0.0, mid_h - 0.12, -12.2), Vector3(4.0, 0.24, 2.8), mats.cream_marble(Vector2(2.0, 1.5)), true)
	_box(st, "MidLandingRunner", Vector3(0.0, mid_h + 0.01, -12.2), Vector3(3.2, 0.02, 1.8), mats.crimson_velvet(), false)
	_balustrade(st, "MidLandingBalustrade_N", Vector3(-2.0, mid_h, -13.5), Vector3(2.0, mid_h, -13.5), true)
	for side_sign: float in [-1.0, 1.0]:
		var tag := "W" if side_sign < 0.0 else "E"
		var flight := _straight_stair(st, "UpperFlight_%s" % tag, Vector3(side_sign * 2.0, mid_h, -12.3), Vector3(side_sign, 0, 0), 3.0, full_h - mid_h, 2.2, 11)
		flight.set_meta("connects", ["floor_1", "floor_2"])
		_balustrade(st, "UpperBalustrade_%s_N" % tag, Vector3(side_sign * 2.0, mid_h, -13.38), Vector3(side_sign * 5.0, full_h, -13.38), true)
		_balustrade(st, "UpperBalustrade_%s_S" % tag, Vector3(side_sign * 2.0, mid_h, -11.22), Vector3(side_sign * 5.0, full_h, -11.22), true)
	st.set_meta("connects", ["floor_1", "floor_2"])


# ---------------------------------------------------------------- floor_2

func _build_floor_2(lv: BuildingLevel) -> void:
	var s := lv.structure
	var slab_b := -WorldLevels.SLAB_THICKNESS
	# Structural slabs (belong to this level: hidden together with it).
	_slab(s, "Slab_Library", -14.0, -5.0, -14.0, -4.5, slab_b, 0.0, mats.walnut_parquet(Vector2(4.5, 4.5)))
	_slab(s, "Slab_MasterSuite", -14.0, -5.0, -4.5, 4.0, slab_b, 0.0, mats.wood_floor(Vector2(4.0, 4.0)))
	_slab(s, "Slab_TechStudy", 5.0, 14.0, -14.0, -4.0, slab_b, 0.0, mats.walnut_parquet(Vector2(4.5, 5.0)))
	_slab(s, "Gallery_West", -5.0, -3.4, -11.2, -3.0, slab_b, 0.0, mats.cream_marble(Vector2(1.0, 4.0)))
	_slab(s, "Gallery_East", 3.4, 5.0, -11.2, -3.0, slab_b, 0.0, mats.cream_marble(Vector2(1.0, 4.0)))
	_rug(s, "Rug_Library", -12.1, -6.9, -11.9, -6.7, 0.0, 0.02, mats.rug_burgundy())
	_rug(s, "Rug_MasterSuite", -12.4, -6.6, -2.95, 2.45, 0.0, 0.02, mats.rug_crimson())
	_slab(s, "Inlay_TechStudy", 6.6, 12.4, -11.8, -6.2, 0.0, 0.015, mats.cream_marble(Vector2(2.0, 2.0)), false)
	_balustrade(s, "Balustrade_WestGal", Vector3(-3.45, 0.0, -11.2), Vector3(-3.45, 0.0, -3.0))
	_balustrade(s, "Balustrade_WestGalSouth", Vector3(-5.0, 0.0, -3.05), Vector3(-3.45, 0.0, -3.05))
	_balustrade(s, "Balustrade_EastGal", Vector3(3.45, 0.0, -11.2), Vector3(3.45, 0.0, -3.0))
	_balustrade(s, "Balustrade_EastGalSouth", Vector3(3.45, 0.0, -3.05), Vector3(5.0, 0.0, -3.05))

	var wall := mats.ivory_wall(Vector2(3.0, 1.2))
	var lib := mats.library_wood_wall(Vector2(3.0, 1.2))
	var facade := mats.exterior_stone(Vector2(3.0, 1.5))
	# Exterior walls start at the slab underside so the façade is continuous.
	var b := slab_b
	var hh := WorldLevels.STOREY_HEIGHT
	var head := 2.8
	_wall_run(lv, "F2_North_Library", "x", -14.0, -14.0, -5.0, [_win(-9.5, 1.6, 0.9, head)], lib, _winfo(["library"], "north", true), b, hh, facade)
	_wall_run(lv, "F2_North_Hall", "x", -14.0, -5.0, 5.0, [_win(0.0, 2.4, 0.7, 3.1)], wall, _winfo(["grand_hall"], "north", true), b, hh, facade)
	_wall_run(lv, "F2_North_Tech", "x", -14.0, 5.0, 14.0, [_win(9.5, 1.6, 0.9, head)], wall, _winfo(["tech_study"], "north", true), b, hh, facade)
	_wall_run(lv, "F2_West_Library", "z", -14.0, -14.0, -4.5, [], lib, _winfo(["library"], "west", true), b, hh, facade)
	_wall_run(lv, "F2_West_Suite", "z", -14.0, -4.5, 4.0, [_win(1.8, 1.4, 0.9, head)], wall, _winfo(["master_suite"], "west", true), b, hh, facade)
	_wall_run(lv, "F2_South_Suite", "x", 4.0, -14.0, -5.0, [_win(-11.5, 1.4, 0.9, head), _win(-7.5, 1.4, 0.9, head)], wall, _winfo(["master_suite"], "south", true), b, hh, facade)
	_wall_run(lv, "F2_South_Hall", "x", 4.0, -5.0, 5.0, [_win(-3.0, 1.2, 0.9, head), _win(0.0, 1.6, 0.6, 3.1), _win(3.0, 1.2, 0.9, head)], wall, _winfo(["grand_hall"], "south", true), b, hh, facade)
	_wall_run(lv, "F2_East_HallOverCons", "z", 5.0, -4.0, 4.0, [_win(0.0, 1.8, 0.9, head)], wall, _winfo(["grand_hall"], "east", true), b, hh, facade)
	_wall_run(lv, "F2_East_Tech", "z", 14.0, -14.0, -4.0, [_win(-9.0, 1.6, 0.9, head)], wall, _winfo(["tech_study"], "east", true), b, hh, facade)
	_wall_run(lv, "F2_South_Tech", "x", -4.0, 5.0, 14.0, [_win(9.5, 1.6, 0.9, head)], wall, _winfo(["tech_study"], "south", true), b, hh, facade)
	# Interior walls (floor-relative 0..3.7)
	_wall_run(lv, "F2_Library_Suite", "x", -4.5, -14.0, -5.0, [_door(-10.5, -8.5)], lib, _winfo(["library", "master_suite"], "interior_z", false))
	_wall_run(lv, "F2_Library_Gallery", "z", -5.0, -11.2, -4.5, [_door(-10.2, -8.6)], lib, _winfo(["library", "grand_hall"], "interior_x", false))
	_wall_run(lv, "F2_Suite_Hall", "z", -5.0, -4.5, 4.0, [], wall, _winfo(["master_suite", "grand_hall"], "interior_x", false))
	_wall_run(lv, "F2_Tech_Gallery", "z", 5.0, -11.2, -4.0, [_door(-10.2, -8.6)], wall, _winfo(["tech_study", "grand_hall"], "interior_x", false))

	# Library stair to the belvedere (floor_2 -> floor_3), along the library west wall.
	var bst := _straight_stair(s, "BelvedereStair", Vector3(-13.1, 0.0, -5.4), Vector3(0, 0, -1), 5.6, WorldLevels.STOREY_HEIGHT, 1.4, 16)
	bst.set_meta("connects", ["floor_2", "floor_3"])
	_balustrade(s, "BelvedereStairRail", Vector3(-12.35, 0.6, -6.25), Vector3(-12.35, 4.0, -11.0), true)


# ---------------------------------------------------------------- floor_3 (belvedere)

func _build_floor_3(lv: BuildingLevel) -> void:
	var s := lv.structure
	var b := -WorldLevels.SLAB_THICKNESS
	var parquet := mats.walnut_parquet(Vector2(4.0, 4.0))
	# Slab with the stair opening x[-14.0,-12.3] z[-11.0,-5.2].
	_slab(s, "Slab_Belvedere_E", -12.3, -5.0, -14.0, -4.5, b, 0.0, parquet)
	_slab(s, "Slab_Belvedere_N", -14.0, -12.3, -14.0, -11.0, b, 0.0, parquet)
	_slab(s, "Slab_Belvedere_S", -14.0, -12.3, -5.2, -4.5, b, 0.0, parquet)
	_balustrade(s, "StairOpeningRail_E", Vector3(-12.3, 0.0, -10.0), Vector3(-12.3, 0.0, -5.2), true)
	_balustrade(s, "StairOpeningRail_S", Vector3(-13.85, 0.0, -5.2), Vector3(-12.3, 0.0, -5.2), true)
	var wall := mats.ivory_wall(Vector2(3.0, 1.2))
	var facade := mats.exterior_stone(Vector2(3.0, 1.5))
	var hh := WorldLevels.STOREY_HEIGHT
	var sill := 0.9
	var head := 2.9
	_wall_run(lv, "F3_North", "x", -14.0, -14.0, -5.0, [_win(-11.5, 1.4, sill, head), _win(-7.5, 1.4, sill, head)], wall, _winfo(["belvedere"], "north", true), b, hh, facade)
	_wall_run(lv, "F3_West", "z", -14.0, -14.0, -4.5, [_win(-9.2, 1.6, sill, head)], wall, _winfo(["belvedere"], "west", true), b, hh, facade)
	_wall_run(lv, "F3_South", "x", -4.5, -14.0, -5.0, [_win(-11.5, 1.4, sill, head), _win(-8.5, 1.4, sill, head)], wall, _winfo(["belvedere"], "south", true), b, hh, facade)
	_wall_run(lv, "F3_East", "z", -5.0, -14.0, -4.5, [_win(-12.6, 1.2, sill, head)], wall, _winfo(["belvedere"], "east", true), b, hh, facade)


# ---------------------------------------------------------------- roof

func _build_roofs(lv: BuildingLevel) -> void:
	var s := lv.structure
	var c1 := WorldLevels.storey_ceiling(0)
	var c2 := WorldLevels.storey_ceiling(1)
	var c3 := WorldLevels.storey_ceiling(2)
	_hip_roof(s, "Roof_WestFront", -14.0, -5.0, -4.5, 4.0, c2, 2.0, _roof_mat)
	_hip_roof(s, "Roof_Hall", -5.0, 5.0, -14.0, 4.0, c2, 2.6, _roof_mat)
	_hip_roof(s, "Roof_Tech", 5.0, 14.0, -14.0, -4.0, c2, 2.0, _roof_mat)
	_hip_roof(s, "Roof_Conservatory", 5.0, 14.0, -4.0, 4.0, c1, 1.6, _roof_glass_mat)
	_hip_roof(s, "Roof_Belvedere", -14.0, -5.0, -14.0, -4.5, c3, 2.4, _roof_mat)
