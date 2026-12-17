class_name MansionArchitecture
extends RefCounted

## Builds the AI MANSION estate from MansionPlan (VIS-C) as a stack of structurally
## independent levels (WorldLevels contract, docs/Planejamento/Contrato-Espacial-Niveis.md):
##
##   ground      (Y  0.0)  Solo: paths, terraces, parterres, greenhouse, gate, soil fill
##   basement_1  (Y -3.5)  wine cellar under the kitchen block
##   foundation  (Y  0.0)  structural deck 0.0..0.5, stone plinth, porches and ramps
##   floor_1     (Y  0.5)  térreo: 25 rooms of Referencia/Planta da mansão.png
##   floor_2     (Y  4.5)  2nd floor approved by the Master (gallery over the hall)
##   roof                  hip roofs per wing, higher roof and lantern over the hall
##
## Walls, doors and windows are generated from the room rects: every wall segment
## between two rooms (or a room and the outside) becomes a run with real openings and
## is registered in SmartWallSystem with its level, side and rooms. Each level is a
## BuildingLevel node at its floor elevation; children use floor-relative coordinates.
## The belvedere (old 3rd storey) was removed with the Master's approval (2026-12-11).

const T := 0.26 # wall thickness
const DOOR_HEAD := 2.70
## Rooms of these categories get small high windows.
const SMALL_WINDOW_ROOMS := ["bath", "storage", "service"]

var mats: MansionMaterials
var wall_system: SmartWallSystem
var levels: Dictionary = {} # level_id -> BuildingLevel

var _soil_mat: StandardMaterial3D
var _roof_mat: Material
var _roof_glass_mat: StandardMaterial3D
var _plinth_mat: StandardMaterial3D
var _cons_glass_mat: StandardMaterial3D
var _frame_mat: StandardMaterial3D
var _hedge_mat: StandardMaterial3D


func _init(p_mats: MansionMaterials, p_wall_system: SmartWallSystem) -> void:
	mats = p_mats
	wall_system = p_wall_system
	_soil_mat = mats.get_pbr_mat("arch_soil", Color(0.24, 0.18, 0.13), 0.95)
	_roof_mat = mats.finish("slate_roof")
	_roof_glass_mat = mats.get_pbr_mat("arch_roof_glass", Color(0.52, 0.74, 0.78), 0.22, 0.15)
	_plinth_mat = mats.get_pbr_mat("arch_plinth_stone", Color(0.62, 0.58, 0.52), 0.9)
	_cons_glass_mat = StandardMaterial3D.new()
	_cons_glass_mat.albedo_color = Color(0.72, 0.90, 0.94, 0.30)
	_cons_glass_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_cons_glass_mat.roughness = 0.08
	_cons_glass_mat.rim_enabled = true
	_cons_glass_mat.rim = 0.6
	_cons_glass_mat.rim_tint = 0.3
	_frame_mat = mats.get_pbr_mat("arch_white_frame", Color(0.95, 0.94, 0.90), 0.5)
	_hedge_mat = mats.get_pbr_mat("arch_hedge", Color(0.30, 0.50, 0.25), 0.9)


static func e(storey: int) -> float:
	return WorldLevels.storey_elevation(storey)


func build_all(root: Node3D) -> Dictionary:
	var arch_root := Node3D.new()
	arch_root.name = "Architecture"
	root.add_child(arch_root)

	for fp: Rect2 in MansionPlan.FOOTPRINTS:
		WorldLevels.register_building_footprint(fp)

	_make_level(arch_root, WorldLevels.LEVEL_GROUND, WorldLevels.GROUND_STOREY, WorldLevels.Kind.GROUND, 0.0, [MansionPlan.ESTATE_BOUNDS])
	_make_level(arch_root, "basement_1", -1, WorldLevels.Kind.BASEMENT, e(-1), MansionPlan.storey_rects(-1))
	_make_level(arch_root, WorldLevels.LEVEL_FOUNDATION, -999, WorldLevels.Kind.FOUNDATION, 0.0, MansionPlan.FOOTPRINTS)
	_make_level(arch_root, "floor_1", 0, WorldLevels.Kind.STOREY, e(0), MansionPlan.storey_rects(0))
	_make_level(arch_root, "floor_2", 1, WorldLevels.Kind.STOREY, e(1), MansionPlan.storey_rects(1))
	_make_level(arch_root, WorldLevels.LEVEL_ROOF, 1000, WorldLevels.Kind.ROOF, 0.0, MansionPlan.FOOTPRINTS)

	levels["basement_1"].add_connection("floor_1")
	levels["floor_1"].add_connection("basement_1")
	levels["floor_1"].add_connection("floor_2")
	levels["floor_1"].add_connection(WorldLevels.LEVEL_GROUND)
	levels["floor_2"].add_connection("floor_1")

	_build_ground(levels[WorldLevels.LEVEL_GROUND])
	_build_basement(levels["basement_1"])
	_build_foundation(levels[WorldLevels.LEVEL_FOUNDATION])
	_build_storey(levels["floor_1"], 0)
	_build_storey(levels["floor_2"], 1)
	_build_grand_stairs(levels["floor_1"])
	_build_balconies(levels["floor_2"])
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
		# Interior walls: the face towards the second room gets that room's finish.
		outer_mat = info.get("veneer_mat", null)
		outward = info.get("veneer_dir", Vector3.ZERO)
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

	# Painted skirting along every solid span (both faces of interior walls).
	if bool(info.get("skirting", true)):
		var floor_y := maxf(base, 0.0)
		var ext := bool(info.get("exterior", false))
		var thick := T + (0.05 if ext else 0.12)
		var ki := 0
		for sp in solid_spans:
			var k0: float = sp[0]
			var k1: float = sp[1]
			if k1 - k0 < 0.2:
				continue
			var kc := _xz(axis, fixed, (k0 + k1) * 0.5)
			var ks := Vector3(k1 - k0, 0.16, thick) if axis == "x" else Vector3(thick, 0.16, k1 - k0)
			_box(level.structure, "%s_Skirting%d" % [wall_name, ki], Vector3(kc.x, floor_y + 0.08, kc.y), ks, mats.walnut_wood(), false)
			ki += 1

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
		# Prism with vertical ends (in the unrotated holder): a box tilted along a
		# sloped rail sticks out past the foot of the stair and, with the stair close
		# to a wall, closed the way in (STAIR-ACCESS-01).
		var body := StaticBody3D.new()
		var col := CollisionShape3D.new()
		var shape := ConvexPolygonShape3D.new()
		var half_h := Vector2(diff.x, diff.z).length() * 0.5
		var pts := PackedVector3Array()
		for sx in [-0.13, 0.13]:
			for end in [[-half_h, -rise * 0.5], [half_h, rise * 0.5]]:
				pts.append(Vector3(sx, float(end[1]), float(end[0])))
				pts.append(Vector3(sx, float(end[1]) + 1.1, float(end[0])))
		shape.points = pts
		col.shape = shape
		body.add_child(col)
		holder.add_child(body)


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
func _hip_roof(parent: Node3D, node_name: String, x0: float, x1: float, z0: float, z1: float, base_y: float, height: float, mat: Material, overhang: float = 0.45, occluder: bool = true) -> MeshInstance3D:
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
	if wall_system != null and occluder:
		wall_system.register_occluder(mi, levels[WorldLevels.LEVEL_ROOF], AABB(Vector3(ax0, base_y, az0), Vector3(w, height, d)))
	return mi


# ---------------------------------------------------------------- helpers

## Splits `rects` so that none of the pieces overlaps `hole`.
static func _subtract(rects: Array, hole: Rect2) -> Array[Rect2]:
	var out: Array[Rect2] = []
	for piece: Rect2 in rects:
		var cut := piece.intersection(hole)
		if cut.get_area() <= 0.0001:
			out.append(piece)
			continue
		if cut.position.y > piece.position.y:
			out.append(Rect2(piece.position.x, piece.position.y, piece.size.x, cut.position.y - piece.position.y))
		if cut.end.y < piece.end.y:
			out.append(Rect2(piece.position.x, cut.end.y, piece.size.x, piece.end.y - cut.end.y))
		if cut.position.x > piece.position.x:
			out.append(Rect2(piece.position.x, cut.position.y, cut.position.x - piece.position.x, cut.size.y))
		if cut.end.x < piece.end.x:
			out.append(Rect2(cut.end.x, cut.position.y, piece.end.x - cut.end.x, cut.size.y))
	return out


func _rect_slab(parent: Node3D, node_name: String, r: Rect2, y0: float, y1: float, mat: Material, with_collision: bool = true) -> MeshInstance3D:
	return _slab(parent, node_name, r.position.x, r.end.x, r.position.y, r.end.y, y0, y1, mat, with_collision)


static func _room_finish(room_id: String, idx: int) -> String:
	if room_id == "#void":
		return "plaster_ivory"
	var r := MansionPlan.get_room(room_id)
	if r.is_empty():
		return "plaster_ivory"
	return str(r[idx])


static func _room_category(room_id: String) -> String:
	var r := MansionPlan.get_room(room_id)
	return "" if r.is_empty() else str(r[3])


## Windows along an exterior segment, evenly spaced, clear of its doors.
static func _auto_windows(room_id: String, a0: float, a1: float, doors: Array, storey: int) -> Array:
	var out: Array = []
	var length := a1 - a0
	if length < 1.8:
		return out
	var small := SMALL_WINDOW_ROOMS.has(_room_category(room_id))
	var corridor := _room_category(room_id) == "corridor"
	var count := maxi(1, int((length + 0.4) / 3.4))
	if corridor and length < 4.0:
		count = 1
	var width := 0.8 if small else minf(1.5, length - 1.0)
	var sill := 1.45 if small else (0.95 if storey == 0 else 0.9)
	var head := 2.35 if small else 2.85
	for i in range(count):
		var c := a0 + length * (float(i) + 0.5) / float(count)
		var w0 := c - width * 0.5
		var w1 := c + width * 0.5
		var clash := false
		for d in doors:
			if w1 > float(d["from"]) - 0.45 and w0 < float(d["to"]) + 0.45:
				clash = true
		if not clash and w0 > a0 + 0.35 and w1 < a1 - 0.35:
			out.append({"from": w0, "to": w1, "kind": "window", "sill": sill, "head": head})
	return out


# ---------------------------------------------------------------- storeys

## Floors, walls (with doors and windows), balustrades around the open hall and a
## light in every room, all generated from MansionPlan.
func _build_storey(lv: BuildingLevel, storey: int) -> void:
	var s := lv.structure
	var fin := Node3D.new()
	fin.name = "Finishes"
	s.add_child(fin)
	var slab_b := -WorldLevels.SLAB_THICKNESS
	for r in MansionPlan.rooms_on_storey(storey):
		var rid := str(r[0])
		var floor_mat := mats.finish(str(r[5]))
		var i := 0
		for rr: Rect2 in r[4]:
			var nm := "Floor_%s%s" % [rid, "" if i == 0 else "_%d" % i]
			if storey == 0:
				# Visual finish only: the walking surface is the foundation deck.
				# Subtract CELLAR_OPENING so floor finishes (reading_room) never seal the cellar stair.
				var pieces := _subtract([rr], MansionPlan.CELLAR_OPENING)
				var largest_idx := 0
				var largest_area := -1.0
				for pi in range(pieces.size()):
					var area := pieces[pi].get_area()
					if area > largest_area:
						largest_area = area
						largest_idx = pi
				var sub_i := 1
				for pi in range(pieces.size()):
					var p_nm := nm if pi == largest_idx else "%s_part_%d" % [nm, sub_i]
					if pi != largest_idx:
						sub_i += 1
					_rect_slab(fin, p_nm, pieces[pi], 0.0, 0.02, floor_mat, false)
			else:
				_rect_slab(s, nm, rr, slab_b, 0.0, floor_mat, true)
			i += 1
	if storey == 0:
		_rug(fin, "GrandHallMedallion", -1.4, 1.4, -1.2, 1.6, 0.02, 0.035, mats.marble_medallion())
		_rug(fin, "Rug_Living", 17.4, 22.8, -4.9, -0.4, 0.02, 0.035, mats.rug_emerald())
		_rug(fin, "Rug_Dining", 7.2, 11.8, 5.0, 10.0, 0.02, 0.035, mats.rug_burgundy())
		_rug(fin, "Rug_Library", -18.6, -13.4, -4.4, -0.6, 0.02, 0.035, mats.rug_burgundy())
		_rug(fin, "Rug_Entrance", -2.4, 2.4, 5.0, 10.2, 0.02, 0.035, mats.rug_crimson())
	else:
		_rug(s, "Rug_MasterSuite", -18.8, -13.2, -4.6, -0.4, 0.0, 0.02, mats.rug_crimson())
		_rug(s, "Rug_UpperSalon", -3.6, 3.6, 5.2, 9.8, 0.0, 0.02, mats.rug_emerald())
		_rug(s, "Rug_EastSuite", 15.0, 22.0, -4.6, -0.6, 0.0, 0.02, mats.rug_burgundy())

	var facade := mats.exterior_stone()
	var base := 0.0 if storey == 0 else slab_b
	var height := WorldLevels.CLEAR_HEIGHT if storey == 0 else WorldLevels.STOREY_HEIGHT
	var prefix := "F%d" % (storey + 1)
	var seg_i := 0
	for seg in MansionPlan.wall_segments(storey):
		var a := str(seg["a"])
		var b := str(seg["b"])
		var axis := str(seg["axis"])
		var fixed := float(seg["fixed"])
		var a0 := float(seg["a0"])
		var a1 := float(seg["a1"])
		seg_i += 1
		if (a == "#void" and b == "gallery") or (b == "#void" and a == "gallery"):
			_void_rail(s, axis, fixed, a0, a1)
			continue
		var exterior := a == "" or b == ""
		var room := b if a == "" else a
		var other := "" if exterior else b
		var rooms: Array = [room] if exterior else [a, b]
		for k in range(rooms.size()):
			if rooms[k] == "#void":
				rooms[k] = "grand_hall"
		var side := ""
		if exterior:
			if axis == "x":
				side = "south" if b == "" else "north"
			else:
				side = "east" if b == "" else "west"
		else:
			side = "interior_z" if axis == "x" else "interior_x"
		var doors := MansionPlan.doors_on_segment(storey, seg)
		var openings: Array = doors.duplicate()
		if exterior:
			openings.append_array(_auto_windows(room, a0, a1, doors, storey))
		var info := _winfo(rooms, side, exterior)
		var wall_mat := mats.finish(_room_finish(room if exterior else a, 6))
		if not exterior:
			var fb := _room_finish(b, 6)
			if fb != _room_finish(a, 6):
				info["veneer_mat"] = mats.finish(fb)
				info["veneer_dir"] = Vector3(0, 0, 1) if axis == "x" else Vector3(1, 0, 0)
		var room_tag := str(rooms[0]).to_pascal_case()
		var other_tag := str(rooms[1]).to_pascal_case() if rooms.size() > 1 else side.capitalize()
		var nm := "%s_%s_%s_%d" % [prefix, room_tag, other_tag, seg_i]
		_wall_run(lv, nm, axis, fixed, a0, a1, openings, wall_mat, info, base, height, facade if exterior else null)

	# One warm ceiling light per room (lights follow the world clock, VIS-D).
	for r in MansionPlan.rooms_on_storey(storey):
		var c := MansionPlan.room_center(r)
		var area := MansionPlan.room_bounds(r).get_area()
		var energy := clampf(0.9 + area / 60.0, 1.0, 2.2)
		var light_range := clampf(sqrt(area) * 1.35, 5.0, 13.0)
		var light := OmniLight3D.new()
		light.name = "RoomLight_%s" % str(r[0])
		light.position = Vector3(c.x, 2.9, c.y)
		light.light_color = Color(1.0, 0.86, 0.64)
		light.light_energy = energy
		light.omni_range = light_range
		light.omni_attenuation = 1.4
		light.set_meta("base_energy", energy)
		light.set_meta("night_lamp", false)
		light.set_meta("room_id", str(r[0]))
		light.add_to_group("dynamic_lights")
		lv.objects.add_child(light)


## Balustrade along the edge of the open hall, leaving the tops of the stairs open.
func _void_rail(parent: Node3D, axis: String, fixed: float, a0: float, a1: float) -> void:
	var gaps: Array = []
	for st in MansionPlan.STAIRS:
		if int(st[1]) != 0:
			continue
		var start: Vector3 = st[2]
		var dir: Vector3 = st[3]
		var end := start + dir * float(st[4])
		var half := float(st[5]) * 0.5
		if axis == "x" and absf(end.z - fixed) < 0.05:
			gaps.append([end.x - half, end.x + half])
		elif axis == "z" and absf(end.x - fixed) < 0.05:
			gaps.append([end.z - half, end.z + half])
	gaps.sort_custom(func(p, q): return float(p[0]) < float(q[0]))
	var cursor := a0
	var idx := 0
	for g in gaps:
		var g0: float = g[0]
		var g1: float = g[1]
		if g1 <= a0 or g0 >= a1:
			continue
		if g0 > cursor + 0.1:
			_rail_piece(parent, axis, fixed, cursor, g0, idx)
			idx += 1
		cursor = maxf(cursor, g1)
	if a1 > cursor + 0.1:
		_rail_piece(parent, axis, fixed, cursor, a1, idx)


func _rail_piece(parent: Node3D, axis: String, fixed: float, p0: float, p1: float, idx: int) -> void:
	var s3 := Vector3(p0, 0.0, fixed) if axis == "x" else Vector3(fixed, 0.0, p0)
	var e3 := Vector3(p1, 0.0, fixed) if axis == "x" else Vector3(fixed, 0.0, p1)
	_balustrade(parent, "GalleryRail_%s_%d_%d" % [axis, int(fixed * 10.0), idx], s3, e3, true)


# ---------------------------------------------------------------- stairs

func _build_grand_stairs(lv: BuildingLevel) -> void:
	## Twin flights in the Grand Hall, from the térreo (local 0) up to the gallery of
	## the 2nd floor (local +4.0), as in the plan (escadas gêmeas no Salão).
	var st := Node3D.new()
	st.name = "ImperialStaircase"
	lv.structure.add_child(st)
	for spec in MansionPlan.STAIRS:
		if int(spec[1]) != 0:
			continue
		var start: Vector3 = spec[2]
		var dir: Vector3 = spec[3]
		var run := float(spec[4])
		var width := float(spec[5])
		var flight := _straight_stair(st, str(spec[0]), start, dir, run, WorldLevels.STOREY_HEIGHT, width, int(spec[6]))
		flight.set_meta("connects", ["floor_1", "floor_2"])
		var side := Vector3(-dir.z, 0.0, dir.x).normalized() * (width * 0.5 + 0.04)
		var top := start + dir * run + Vector3(0.0, WorldLevels.STOREY_HEIGHT, 0.0)
		_balustrade(st, str(spec[0]) + "_RailL", start + side, top + side, true)
		_balustrade(st, str(spec[0]) + "_RailR", start - side, top - side, true)
	st.set_meta("connects", ["floor_1", "floor_2"])


# ---------------------------------------------------------------- balconies

func _build_balconies(lv: BuildingLevel) -> void:
	var s := lv.structure
	for b in MansionPlan.BALCONIES:
		var r: Rect2 = b[1]
		_rect_slab(s, str(b[0]), r, -WorldLevels.SLAB_THICKNESS, 0.0, mats.finish("marble_cream"), true)
		_box(s, str(b[0]) + "_Corbel", Vector3(r.get_center().x, -0.42, r.get_center().y), Vector3(r.size.x - 0.2, 0.24, r.size.y - 0.2), mats.ivory_stone(), false)
		for side in b[2]:
			var p0: Vector3
			var p1: Vector3
			match str(side):
				"south":
					p0 = Vector3(r.position.x, 0.0, r.end.y - 0.12)
					p1 = Vector3(r.end.x, 0.0, r.end.y - 0.12)
				"north":
					p0 = Vector3(r.position.x, 0.0, r.position.y + 0.12)
					p1 = Vector3(r.end.x, 0.0, r.position.y + 0.12)
				"west":
					p0 = Vector3(r.position.x + 0.12, 0.0, r.position.y)
					p1 = Vector3(r.position.x + 0.12, 0.0, r.end.y)
				_:
					p0 = Vector3(r.end.x - 0.12, 0.0, r.position.y)
					p1 = Vector3(r.end.x - 0.12, 0.0, r.end.y)
			_balustrade(s, "%s_Rail_%s" % [str(b[0]), str(side)], p0, p1, true)


# ---------------------------------------------------------------- ground (Solo)

func _build_ground(lv: BuildingLevel) -> void:
	var g := lv.structure
	# Lawns come from EstateLotWorld (one walkable ground per unlocked lot). Here: the
	# paved paths of the plan, tagged for GroundCoverMask so grass never grows on them.
	var paving := mats.cobble()
	var paths := [
		["FrontPlaza", Rect2(-8.0, 14.0, 16.0, 3.5)],
		["Path_Main", Rect2(-1.6, 17.5, 3.2, 12.0)],
		["FountainPlaza_South", Rect2(-5.0, 19.0, 10.0, 6.0)],
		["BackTerrace", Rect2(-6.0, -10.0, 12.0, 4.0)],
		["Path_BackFountain", Rect2(-1.5, -11.0, 3.0, 1.0)],
		["FountainPlaza_North", Rect2(-4.0, -17.0, 8.0, 6.0)],
		["Ring_North", Rect2(-23.5, -9.5, 52.1, 2.0)],
		["Ring_West", Rect2(-23.5, -9.5, 2.0, 30.5)],
		["Ring_East", Rect2(26.8, -9.5, 1.8, 30.5)],
		["Ring_South", Rect2(-23.5, 19.0, 52.1, 2.0)],
		["Path_Greenhouse", Rect2(-23.0, -10.0, 2.5, 0.5)],
		["Path_Gazebo", Rect2(20.0, -11.0, 2.0, 1.5)],
		["Path_WestDoor", Rect2(-21.5, 1.5, 1.5, 1.5)],
		["Path_EastDoor", Rect2(24.0, 1.5, 2.8, 1.5)],
		["Path_ServiceWest", Rect2(6.0, 11.75, 5.0, 1.5)],
		["Path_ServiceWestLink", Rect2(6.0, 13.25, 2.0, 0.75)],
		["Path_ServiceEast", Rect2(26.0, 11.8, 0.8, 1.4)],
	]
	var pi := 0
	for pth in paths:
		var r: Rect2 = pth[1]
		var y_top := 0.012 + float(pi) * 0.0005
		var node := _rect_slab(g, str(pth[0]), r, -0.06, y_top, paving, false)
		node.set_meta(GroundCoverMask.TAG, "path")
		pi += 1

	_build_parterres(g)
	_build_greenhouse(g)
	_build_gate(g)

	# Soil fill under the house: hidden by the foundation deck, exposed as a cut plane
	# when the camera shows the basement (Sims-style ground cut).
	var cellar: Rect2 = (MansionPlan.get_room("cellar")[4] as Array)[0]
	var fill_rects := _subtract(MansionPlan.FOOTPRINTS, cellar)
	var i := 0
	for fr in fill_rects:
		var fill := _rect_slab(g, "SoilFill_%d" % i, fr, -3.6, -0.02, _soil_mat, false)
		var cut := _rect_slab(g, "SoilCut_%d" % i, fr, -3.62, -3.52, _soil_mat, false)
		if wall_system != null:
			wall_system.register_ground_cover(fill, false)
			wall_system.register_ground_cover(cut, true)
		else:
			cut.visible = false
		i += 1


## Box-hedge parterres in front of the house, with gaps to walk in.
func _build_parterres(g: Node3D) -> void:
	var beds := [Rect2(-22.0, 22.5, 8.0, 5.5), Rect2(-12.0, 23.0, 7.0, 5.0), Rect2(5.0, 23.0, 7.0, 5.0), Rect2(14.0, 22.5, 8.0, 5.5)]
	var k := 0
	for r: Rect2 in beds:
		var h := 0.55
		var t := 0.45
		var gap := 1.2
		var cx := r.get_center().x
		var tag := "Parterre_%d" % k
		# North and south rows have a central gap; west and east rows are closed.
		var row_i := 0
		for row_z in [r.position.y, r.end.y - t]:
			_hedge(g, "%s_Row%dW" % [tag, row_i], Rect2(r.position.x, row_z, cx - gap * 0.5 - r.position.x, t), h)
			_hedge(g, "%s_Row%dE" % [tag, row_i], Rect2(cx + gap * 0.5, row_z, r.end.x - cx - gap * 0.5, t), h)
			row_i += 1
		_hedge(g, tag + "_Side0", Rect2(r.position.x, r.position.y + t, t, r.size.y - 2.0 * t), h)
		_hedge(g, tag + "_Side1", Rect2(r.end.x - t, r.position.y + t, t, r.size.y - 2.0 * t), h)
		_hedge(g, tag + "_Cross", Rect2(cx - 0.2, r.position.y + 1.2, 0.4, r.size.y - 2.4), 0.4)
		var soil := _rect_slab(g, tag + "_Soil", r.grow(-t), -0.05, 0.03, mats.finish("soil"), false)
		soil.set_meta(GroundCoverMask.TAG, "path")
		k += 1


func _hedge(parent: Node3D, node_name: String, r: Rect2, h: float) -> void:
	if r.size.x < 0.1 or r.size.y < 0.1:
		return
	var size := Vector3(r.size.x, h, r.size.y)
	var mi := _box(parent, node_name, Vector3(r.get_center().x, h * 0.5, r.get_center().y), size, _hedge_mat, true)
	PaintedHedge.apply(mi, size)


## Detached glass greenhouse (Estufa / Conservatório) at the north-west corner.
func _build_greenhouse(g: Node3D) -> void:
	var pv: Array = MansionPlan.PAVILIONS[0]
	var r: Rect2 = pv[3]
	var gh := Node3D.new()
	gh.name = "Greenhouse"
	g.add_child(gh)
	var floor_node := _rect_slab(gh, "Greenhouse_Floor", r, -0.05, 0.1, mats.finish("terracotta"), true)
	floor_node.set_meta(GroundCoverMask.TAG, "floor")
	var wall_h := 2.6
	var plinth := 0.5
	var door_c := r.get_center().x
	var door_w := 1.6
	# Low stone base, glass above, white frames; door gap on the south side.
	var sides := [
		["N", Vector3(r.get_center().x, 0, r.position.y), r.size.x, "x"],
		["SW", Vector3((r.position.x + door_c - door_w * 0.5) * 0.5, 0, r.end.y), door_c - door_w * 0.5 - r.position.x, "x"],
		["SE", Vector3((door_c + door_w * 0.5 + r.end.x) * 0.5, 0, r.end.y), r.end.x - door_c - door_w * 0.5, "x"],
		["W", Vector3(r.position.x, 0, r.get_center().y), r.size.y, "z"],
		["E", Vector3(r.end.x, 0, r.get_center().y), r.size.y, "z"],
	]
	for sd in sides:
		var c: Vector3 = sd[1]
		var length: float = sd[2]
		var along_x: bool = str(sd[3]) == "x"
		var base_size := Vector3(length, plinth, 0.3) if along_x else Vector3(0.3, plinth, length)
		_box(gh, "Greenhouse_Base_" + str(sd[0]), c + Vector3(0, plinth * 0.5, 0), base_size, mats.ivory_stone(), true)
		var glass_size := Vector3(length, wall_h - plinth, 0.05) if along_x else Vector3(0.05, wall_h - plinth, length)
		_box(gh, "Greenhouse_Glass_" + str(sd[0]), c + Vector3(0, plinth + (wall_h - plinth) * 0.5, 0), glass_size, _cons_glass_mat, true)
		var posts := maxi(2, int(length / 1.0) + 1)
		for i in range(posts):
			var t := -length * 0.5 + length * float(i) / float(posts - 1)
			var pp := c + (Vector3(t, 0, 0) if along_x else Vector3(0, 0, t))
			_box(gh, "Greenhouse_Mullion_%s_%d" % [str(sd[0]), i], pp + Vector3(0, plinth + (wall_h - plinth) * 0.5, 0), Vector3(0.07, wall_h - plinth, 0.07), _frame_mat, false)
		var top_size := Vector3(length, 0.08, 0.1) if along_x else Vector3(0.1, 0.08, length)
		_box(gh, "Greenhouse_Top_" + str(sd[0]), c + Vector3(0, wall_h, 0), top_size, _frame_mat, false)
	var roof := _hip_roof(gh, "Greenhouse_Roof", r.position.x, r.end.x, r.position.y, r.end.y, wall_h, 1.7, _cons_glass_mat, 0.15, false)
	roof.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	for i in range(int(r.size.x) + 1):
		var x := r.position.x + float(i)
		_box(gh, "Greenhouse_Rafter_%d" % i, Vector3(x, wall_h + 0.85, r.get_center().y), Vector3(0.06, 0.06, r.size.y), _frame_mat, false)


## Iron gate between two stone pillars at the south entrance of the property.
func _build_gate(g: Node3D) -> void:
	var z := 29.2
	for sx in [-1.0, 1.0]:
		var tag := "W" if sx < 0.0 else "E"
		_box(g, "GatePillar_" + tag, Vector3(sx * 2.3, 1.2, z), Vector3(0.8, 2.4, 0.8), mats.ivory_stone(), true)
		_box(g, "GatePillarCap_" + tag, Vector3(sx * 2.3, 2.5, z), Vector3(1.0, 0.2, 1.0), mats.ivory_stone(), false)
	var iron := mats.get_pbr_mat("arch_iron", Color(0.12, 0.13, 0.16), 0.45, 0.6)
	for i in range(19):
		var x := -1.8 + float(i) * 0.2
		var h := 1.9 + 0.35 * cos(x / 1.9 * PI * 0.5)
		_box(g, "GateBar_%d" % i, Vector3(x, h * 0.5, z), Vector3(0.04, h, 0.04), iron, false)
	_box(g, "GateRail_Low", Vector3(0.0, 0.35, z), Vector3(3.8, 0.06, 0.05), iron, false)
	_box(g, "GateRail_Mid", Vector3(0.0, 1.6, z), Vector3(3.8, 0.06, 0.05), iron, false)


# ---------------------------------------------------------------- basement_1

func _build_basement(lv: BuildingLevel) -> void:
	var s := lv.structure
	var h := 3.5 # up to the underside of the foundation deck (Y = 0.0)
	var cellar: Rect2 = (MansionPlan.get_room("cellar")[4] as Array)[0]
	_rect_slab(s, "Floor_Cellar", cellar, -0.30, 0.0, mats.finish("flagstone"))
	var stone := mats.exterior_stone()
	var seg_i := 0
	for seg in MansionPlan.wall_segments(-1):
		var axis := str(seg["axis"])
		var side := ""
		if axis == "x":
			side = "south" if str(seg["b"]) == "" else "north"
		else:
			side = "east" if str(seg["b"]) == "" else "west"
		_wall_run(lv, "Cellar_%s_%d" % [side.capitalize(), seg_i], axis, float(seg["fixed"]), float(seg["a0"]), float(seg["a1"]), [], stone, _winfo(["cellar"], side, true), 0.0, h)
		seg_i += 1
	# Stair térreo -> cellar belongs to the lower level: from the cellar floor up to
	# the térreo (+4.0 m), inside the Adega room above.
	for spec in MansionPlan.STAIRS:
		if int(spec[1]) != -1:
			continue
		var start: Vector3 = spec[2]
		var dir: Vector3 = spec[3]
		var stair := _straight_stair(s, str(spec[0]), start, dir, float(spec[4]), WorldLevels.STOREY_HEIGHT, float(spec[5]), int(spec[6]), false)
		stair.set_meta("connects", ["basement_1", "floor_1"])
		var side_v := Vector3(-dir.z, 0.0, dir.x).normalized() * (float(spec[5]) * 0.5 + 0.05)
		var top := start + dir * float(spec[4]) + Vector3(0.0, WorldLevels.STOREY_HEIGHT, 0.0)
		_balustrade(s, "CellarStairRail", start - side_v, top - side_v, true)


# ---------------------------------------------------------------- foundation

func _build_foundation(lv: BuildingLevel) -> void:
	var s := lv.structure
	var top := WorldLevels.FOUNDATION_HEIGHT
	var deck := mats.exterior_stone()
	# Structural deck (Y 0.0..0.5) over every footprint, open over the cellar stair.
	var deck_rects := _subtract(MansionPlan.FOOTPRINTS, MansionPlan.CELLAR_OPENING)
	for i in range(deck_rects.size()):
		_rect_slab(s, "Deck_%d" % i, deck_rects[i], 0.0, top, deck)
	# Stone plinth proud of the façade, along the outline of the house.
	var p := 0.14
	var k := 0
	for seg in MansionPlan.outline_segments(MansionPlan.FOOTPRINTS):
		var axis := str(seg["axis"])
		var f := float(seg["fixed"])
		var a0 := float(seg["a0"]) - p
		var a1 := float(seg["a1"]) + p
		var out_sign := 1.0 if str(seg["b"]) == "" else -1.0
		var mid := f + out_sign * p * 0.5
		if axis == "x":
			_slab(s, "Plinth_%d" % k, a0, a1, mid - p * 0.5, mid + p * 0.5, -0.05, top + 0.06, _plinth_mat, false)
		else:
			_slab(s, "Plinth_%d" % k, mid - p * 0.5, mid + p * 0.5, a0, a1, -0.05, top + 0.06, _plinth_mat, false)
		k += 1
	# Guard rail along the open east side of the cellar-stair opening (the west and north
	# sides sit against the reading room walls), open at the south end so it can be entered.
	var o := MansionPlan.CELLAR_OPENING
	_balustrade(s, "CellarOpeningRail_E", Vector3(o.end.x + 0.06, top, o.position.y), Vector3(o.end.x + 0.06, top, o.end.y - 1.4), true)
	# Subtle stone curb slabs along the north (z = -5.87) and west (x = -11.9) edges of the opening.
	_slab(s, "CellarOpeningCurb_N", o.position.x, o.end.x + 0.14, o.position.y, o.position.y + 0.12, top, top + 0.08, mats.ivory_stone(), true)
	_slab(s, "CellarOpeningCurb_W", o.position.x - 0.05, o.position.x + 0.06, o.position.y, o.end.y, top, top + 0.08, mats.ivory_stone(), false)

	# Porches: front (Hall de Entrada), back (Salão to the terrace), side and service
	# doors. Each has a deck at the térreo level, painted steps and a walkable ramp.
	_porch(s, "Front", Rect2(-4.5, 11.0, 9.0, 1.6), "south", 3)
	_porch(s, "Back", Rect2(-3.0, -7.2, 6.0, 1.2), "north", 3)
	_porch(s, "WestDoor", Rect2(-21.0, 1.25, 1.0, 2.0), "west", 2)
	_porch(s, "EastDoor", Rect2(24.0, 1.25, 1.0, 2.0), "east", 2)
	_porch(s, "ServiceWest", Rect2(10.0, 11.8, 1.0, 1.4), "west", 2)
	_porch(s, "ServiceEast", Rect2(26.0, 11.8, 0.6, 1.4), "east", 2)
	# Columns under the south balcony (porch roof).
	for cx in [-3.6, 3.6]:
		_box(s, "PorchColumn_%s" % ("W" if cx < 0.0 else "E"), Vector3(cx, top + 1.85, 12.35), Vector3(0.42, 3.7, 0.42), mats.ivory_stone(), true)


func _porch(s: Node3D, tag: String, r: Rect2, toward: String, steps: int) -> void:
	var top := WorldLevels.FOUNDATION_HEIGHT
	var deck := mats.exterior_stone()
	_rect_slab(s, "Porch_" + tag, r, 0.0, top, deck)
	var dir := Vector3.ZERO
	match toward:
		"south":
			dir = Vector3(0, 0, 1)
		"north":
			dir = Vector3(0, 0, -1)
		"west":
			dir = Vector3(-1, 0, 0)
		_:
			dir = Vector3(1, 0, 0)
	var run := 0.5 * float(steps)
	var width := r.size.x if absf(dir.z) > 0.5 else r.size.y
	var edge := Vector3(r.get_center().x, 0.0, r.get_center().y) + Vector3(dir.x * r.size.x * 0.5, 0.0, dir.z * r.size.y * 0.5)
	for i in range(steps):
		var c := edge + dir * (0.25 + 0.5 * float(i))
		var h := top - float(i + 1) * (top / float(steps + 1))
		var size := Vector3(width - 0.2, h, 0.5) if absf(dir.z) > 0.5 else Vector3(0.5, h, width - 0.2)
		_box(s, "PorchStep_%s_%d" % [tag, i], Vector3(c.x, h * 0.5, c.z), size, mats.ivory_stone(), false)
	_ramp(s, "Porch_%s_Ramp" % tag, edge + Vector3(0.0, top, 0.0), edge + dir * (run + 0.4), width - 0.3)


# ---------------------------------------------------------------- roof

func _build_roofs(lv: BuildingLevel) -> void:
	var s := lv.structure
	var c1 := WorldLevels.storey_ceiling(0)
	var c2 := WorldLevels.storey_ceiling(1)
	_hip_roof(s, "Roof_WestWing", -20.0, -6.0, -6.0, 11.0, c2, 2.6, _roof_mat)
	_hip_roof(s, "Roof_WestAnnex", -20.0, -14.0, 11.0, 14.0, c2, 1.4, _roof_mat)
	_hip_roof(s, "Roof_Hall", -6.0, 6.0, -6.0, 4.0, c2, 3.4, _roof_mat)
	_hip_roof(s, "Roof_UpperSalon", -6.0, 6.0, 4.0, 11.0, c2, 2.4, _roof_mat)
	_hip_roof(s, "Roof_EastWing", 6.0, 24.0, -6.0, 8.5, c2, 2.6, _roof_mat)
	_hip_roof(s, "Roof_FamilyLounge", 6.0, 13.0, 8.5, 11.5, c2, 1.6, _roof_mat)
	_hip_roof(s, "Roof_WineRow", 13.0, 24.0, 8.5, 11.5, c1, 1.2, _roof_mat)
	_hip_roof(s, "Roof_Service", 11.0, 26.0, 11.5, 17.5, c1, 1.6, _roof_mat)
	# Lantern (clerestory) over the double-height hall.
	var lant_y := c2 + 3.4
	_box(s, "Roof_Lantern_Base", Vector3(0.0, lant_y - 0.6, -1.0), Vector3(3.2, 1.2, 3.2), mats.ivory_stone(), false)
	_box(s, "Roof_Lantern_Glass", Vector3(0.0, lant_y + 0.45, -1.0), Vector3(2.6, 0.9, 2.6), mats.window_warm_glass(), false)
	_hip_roof(s, "Roof_Lantern", -1.6, 1.6, -2.6, 0.6, lant_y + 0.9, 0.9, _roof_mat, 0.2)
