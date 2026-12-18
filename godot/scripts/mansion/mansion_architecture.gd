class_name MansionArchitecture
extends RefCounted

## Builds the AI MANSION Grand Luxury Estate from MansionPlan as a stack of
## structurally independent levels (WorldLevels contract):
##
##   ground      (Y  0.0)  Solo: arrival court, infinity pool deck, pavilions, perimeter & 3 AutoGates
##   basement_1  (Y -3.5)  9-room Subsolo (machine room, vault, laundry, spa, hall, cellar, cinema, gym, stair)
##   foundation  (Y  0.0)  structural deck 0.0..0.5, basalt plinth, porches & porticos
##   floor_1     (Y  0.5)  1º Andar: double-height Grand Hall, wings, elevator shaft & stairs
##   floor_2     (Y  4.5)  2º Andar: mezzanine gallery, suites, balconies & upper stairwell
##   roof                  modern slate hip roofs + Grand Hall clerestory skylight
##
## Walls, doors and windows are generated from MansionPlan room rects and registered
## in SmartWallSystem with level, side and rooms.

const T := 0.26 # wall thickness
const DOOR_HEAD := 2.75
const SMALL_WINDOW_ROOMS := ["bath", "storage", "service"]
const POOL_BASIN := Rect2(-9.0, -21.5, 18.0, 6.0)

var mats: MansionMaterials
var wall_system: SmartWallSystem
var levels: Dictionary = {} # level_id -> BuildingLevel

var _soil_mat: StandardMaterial3D
var _roof_mat: Material
var _roof_glass_mat: StandardMaterial3D
var _plinth_mat: Material
var _cons_glass_mat: StandardMaterial3D
var _frame_mat: StandardMaterial3D
var _hedge_mat: StandardMaterial3D


func _init(p_mats: MansionMaterials, p_wall_system: SmartWallSystem) -> void:
	mats = p_mats
	wall_system = p_wall_system
	_soil_mat = mats.get_pbr_mat("arch_soil", Color(0.24, 0.18, 0.13), 0.95)
	_roof_mat = mats.finish("slate_roof")
	_roof_glass_mat = mats.get_pbr_mat("arch_roof_glass", Color(0.56, 0.78, 0.84), 0.18, 0.18)
	_plinth_mat = mats.finish("basalt_dark")
	_cons_glass_mat = StandardMaterial3D.new()
	_cons_glass_mat.albedo_color = Color(0.70, 0.88, 0.94, 0.28)
	_cons_glass_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_cons_glass_mat.roughness = 0.08
	_cons_glass_mat.rim_enabled = true
	_cons_glass_mat.rim = 0.55
	_cons_glass_mat.rim_tint = 0.35
	_frame_mat = mats.get_pbr_mat("arch_bronze_frame", Color(0.18, 0.17, 0.16), 0.38, 0.65)
	_hedge_mat = mats.get_pbr_mat("arch_hedge", Color(0.26, 0.46, 0.22), 0.9)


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


func _rug(parent: Node3D, node_name: String, x0: float, x1: float, z0: float, z1: float, y0: float, y1: float, mat: Material) -> MeshInstance3D:
	var mi := _slab(parent, node_name, x0, x1, z0, z1, y0, y1, mat, false)
	mi.set_instance_shader_parameter("half_size", Vector2((x1 - x0) * 0.5, (z1 - z0) * 0.5))
	return mi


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
		outer_mat = info.get("veneer_mat", null)
		outward = info.get("veneer_dir", Vector3.ZERO)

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
			var ks := Vector3(k1 - k0, 0.14, thick) if axis == "x" else Vector3(thick, 0.14, k1 - k0)
			_box(level.structure, "%s_Skirting%d" % [wall_name, ki], Vector3(kc.x, floor_y + 0.07, kc.y), ks, mats.finish("nero_marquina"), false)
			ki += 1

	var ci := 0
	for sp in solid_spans:
		var s0: float = sp[0]
		var s1: float = sp[1]
		var c := _xz(axis, fixed, (s0 + s1) * 0.5)
		var sz := Vector3(s1 - s0, height, T) if axis == "x" else Vector3(T, height, s1 - s0)
		_collider(level.structure, "%s_Col%d" % [wall_name, ci], Vector3(c.x, base + height * 0.5, c.y), sz)
		ci += 1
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


## Sleek contemporary architectural glass + champagne-metal handrail balustrade.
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
	var champagne := mats.champagne_metal()

	# Bottom basalt/champagne shoe channel
	var shoe := MeshInstance3D.new()
	var sb := BoxMesh.new()
	sb.size = Vector3(0.10, 0.08, flat_len)
	shoe.mesh = sb
	shoe.material_override = champagne
	shoe.position = Vector3(0.0, 0.04, 0.0)
	rail_root.add_child(shoe)

	# Continuous tempered glass panel
	var glass := MeshInstance3D.new()
	var gb := BoxMesh.new()
	gb.size = Vector3(0.04, 0.84, maxf(0.05, flat_len - 0.06))
	glass.mesh = gb
	glass.material_override = _cons_glass_mat
	glass.position = Vector3(0.0, 0.48, 0.0)
	rail_root.add_child(glass)

	# Top champagne gold handrail
	var top_rail := MeshInstance3D.new()
	var tb := BoxMesh.new()
	tb.size = Vector3(0.09, 0.055, flat_len)
	top_rail.mesh = tb
	top_rail.material_override = champagne
	top_rail.position = Vector3(0.0, 0.92, 0.0)
	rail_root.add_child(top_rail)

	# Slim vertical champagne stanchions
	var count := maxi(1, int(ceilf(flat_len / 1.35)))
	for i in range(count + 1):
		var t := float(i) / float(count)
		var z_off := -flat_len * 0.5 + t * flat_len
		var post := MeshInstance3D.new()
		var is_end := (i == 0 or i == count)
		var pm := BoxMesh.new()
		pm.size = Vector3(0.075 if is_end else 0.045, 0.92, 0.075 if is_end else 0.045)
		post.mesh = pm
		post.material_override = champagne
		post.position = Vector3(0.0, 0.46, z_off)
		rail_root.add_child(post)

	if with_col:
		var body := StaticBody3D.new()
		body.name = node_name + "_Col"
		if absf(rise) > 0.1:
			body.set_meta("nav_exclude", true)
		var col := CollisionShape3D.new()
		var shape := ConvexPolygonShape3D.new()
		var half_h := Vector2(diff.x, diff.z).length() * 0.5
		var pts := PackedVector3Array()
		for sx in [-0.11, 0.11]:
			for end_p in [[-half_h, -rise * 0.5], [half_h, rise * 0.5]]:
				pts.append(Vector3(sx, float(end_p[1]), float(end_p[0])))
				pts.append(Vector3(sx, float(end_p[1]) + 1.05, float(end_p[0])))
		shape.points = pts
		col.shape = shape
		body.add_child(col)
		holder.add_child(body)


func _ramp(parent: Node3D, node_name: String, p_start: Vector3, p_end: Vector3, width: float) -> void:
	var dir := p_end - p_start
	var forward := dir.normalized()
	var right := forward.cross(Vector3.UP)
	var ramp_up := right.normalized().cross(forward).normalized() if right.length_squared() >= 0.0001 else Vector3.UP
	var body := StaticBody3D.new()
	body.name = node_name
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(width, 0.18, dir.length())
	col.shape = shape
	body.add_child(col)
	parent.add_child(body)
	var mid := (p_start + p_end) * 0.5
	body.look_at_from_position(mid - ramp_up * 0.065, p_end - ramp_up * 0.065, Vector3.UP)
	body.set_meta("stair_ramp", true)


func _straight_stair(parent: Node3D, node_name: String, start: Vector3, dir: Vector3, run: float, rise: float, width: float, steps: int, runner: bool = true, open_soffit: bool = true) -> Node3D:
	var holder := Node3D.new()
	holder.name = node_name
	parent.add_child(holder)
	var step_run := run / float(steps)
	var step_rise := rise / float(steps)
	var horiz := dir.normalized()
	var along_x := absf(horiz.x) > 0.5
	var tread_mat := mats.finish("calacatta_oro") if runner else mats.finish("travertine_warm")
	var runner_mat := mats.finish("nero_marquina")
	var stringer_mat := mats.champagne_metal()

	for i in range(steps):
		var top := start.y + float(i + 1) * step_rise
		var center := start + horiz * ((float(i) + 0.5) * step_run)
		var h := step_rise + 0.08 if open_soffit else (top - start.y)
		var cy := (top - h * 0.5) if open_soffit else (start.y + h * 0.5)
		var size := Vector3(step_run + 0.04, h, width) if along_x else Vector3(width, h, step_run + 0.04)
		_box(holder, "Step_%d" % i, Vector3(center.x, cy, center.z), size, tread_mat, false)
		if runner:
			var rs := Vector3(step_run + 0.02, 0.024, width * 0.54) if along_x else Vector3(width * 0.54, 0.024, step_run + 0.02)
			_box(holder, "Runner_%d" % i, Vector3(center.x, top + 0.012, center.z), rs, runner_mat, false)

	# Dual structural stringer beams underneath when open_soffit
	if open_soffit:
		var side_vec := Vector3(-horiz.z, 0.0, horiz.x).normalized() * (width * 0.36)
		var span := Vector3(run, rise, 0.0).length()
		var slope := atan2(rise, run)
		for si: float in [-1.0, 1.0]:
			var beam := MeshInstance3D.new()
			beam.name = "Stringer_%s" % ("L" if si < 0.0 else "R")
			var bm := BoxMesh.new()
			bm.size = Vector3(0.09, 0.20, span)
			beam.mesh = bm
			beam.material_override = stringer_mat
			var mid_pt: Vector3 = start + horiz * (run * 0.5) + Vector3(0.0, rise * 0.5 - 0.14, 0.0) + side_vec * si
			beam.position = mid_pt
			beam.rotation.y = atan2(horiz.x, horiz.z)
			beam.rotation.x = -slope
			holder.add_child(beam)

	var end := start + horiz * run + Vector3(0.0, rise, 0.0)
	_ramp(holder, node_name + "_Ramp", start, end, width - 0.08)
	holder.set_meta("stair_start", start)
	holder.set_meta("stair_end", end)
	return holder


func _hip_roof(parent: Node3D, node_name: String, x0: float, x1: float, z0: float, z1: float, base_y: float, height: float, mat: Material, overhang: float = 0.55, occluder: bool = true) -> MeshInstance3D:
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
	for t in tris:
		for i in range(t.size() - 1, -1, -1):
			st.add_vertex(t[i])
	st.generate_normals()
	var mi := MeshInstance3D.new()
	mi.name = node_name
	mi.mesh = st.commit()
	mi.material_override = mat
	parent.add_child(mi)
	_box(parent, node_name + "_Cornice", Vector3((x0 + x1) * 0.5, base_y + 0.09, (z0 + z1) * 0.5), Vector3(x1 - x0 + overhang * 1.4, 0.18, z1 - z0 + overhang * 1.4), mats.finish("travertine_warm"), false)
	if wall_system != null and occluder:
		wall_system.register_occluder(mi, levels[WorldLevels.LEVEL_ROOF], AABB(Vector3(ax0, base_y, az0), Vector3(w, height, d)))
	return mi


# ---------------------------------------------------------------- helpers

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


static func _subtract_many(rects: Array, holes: Array) -> Array[Rect2]:
	var cur: Array[Rect2] = []
	for r: Rect2 in rects:
		cur.append(r)
	for h: Rect2 in holes:
		cur = _subtract(cur, h)
	return cur


func _rect_slab(parent: Node3D, node_name: String, r: Rect2, y0: float, y1: float, mat: Material, with_collision: bool = true) -> MeshInstance3D:
	return _slab(parent, node_name, r.position.x, r.end.x, r.position.y, r.end.y, y0, y1, mat, with_collision)


static func _room_finish(room_id: String, idx: int) -> String:
	if room_id == "#void":
		return "plaster_ivory"
	if room_id == "#elevator":
		return "basalt_dark"
	var r := MansionPlan.get_room(room_id)
	if r.is_empty():
		return "plaster_ivory"
	return str(r[idx])


static func _room_category(room_id: String) -> String:
	var r := MansionPlan.get_room(room_id)
	return "" if r.is_empty() else str(r[3])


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
	var width := 0.9 if small else minf(1.8, length - 0.9)
	var sill := 1.45 if small else (0.70 if storey == 0 else 0.65)
	var head := 2.40 if small else 2.95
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


func _add_room_lights(lv: BuildingLevel, storey: int, y_local: float = 2.9) -> void:
	for r in MansionPlan.rooms_on_storey(storey):
		var c := MansionPlan.room_center(r)
		var area := MansionPlan.room_bounds(r).get_area()
		var energy := clampf(0.95 + area / 65.0, 1.0, 2.3)
		var light_range := clampf(sqrt(area) * 1.35, 5.5, 14.0)
		var light := OmniLight3D.new()
		light.name = "RoomLight_%s" % str(r[0])
		light.position = Vector3(c.x, y_local, c.y)
		light.light_color = Color(1.0, 0.87, 0.66)
		light.light_energy = energy
		light.omni_range = light_range
		light.omni_attenuation = 1.35
		light.set_meta("base_energy", energy)
		light.set_meta("night_lamp", false)
		light.set_meta("room_id", str(r[0]))
		light.add_to_group("dynamic_lights")
		lv.objects.add_child(light)


# ---------------------------------------------------------------- storeys

func _build_storey(lv: BuildingLevel, storey: int) -> void:
	var s := lv.structure
	var fin := Node3D.new()
	fin.name = "Finishes"
	s.add_child(fin)
	var slab_b := -WorldLevels.SLAB_THICKNESS

	var cellar_cut := MansionPlan.CELLAR_OPENING
	var upper_cut := MansionPlan.UPPER_STAIR_OPENING
	var floor_holes: Array = [cellar_cut if storey == 0 else upper_cut, MansionPlan.ELEVATOR_SHAFT]

	for r in MansionPlan.rooms_on_storey(storey):
		var rid := str(r[0])
		var floor_mat := mats.finish(str(r[5]))
		var i := 0
		for rr: Rect2 in r[4]:
			var nm := "Floor_%s%s" % [rid, "" if i == 0 else "_%d" % i]
			var pieces := _subtract_many([rr], floor_holes)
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
				if storey == 0:
					_rect_slab(fin, p_nm, pieces[pi], 0.0, 0.02, floor_mat, false)
				else:
					_rect_slab(s, p_nm, pieces[pi], slab_b, 0.0, floor_mat, true)
			i += 1

	if storey == 0:
		_rug(fin, "GrandHallMedallion", -2.4, 2.4, -1.4, 3.4, 0.02, 0.035, mats.marble_medallion())
		_rug(fin, "Rug_Entrance", -2.6, 2.6, 5.8, 10.6, 0.02, 0.035, mats.rug_burgundy())
		_rug(fin, "Rug_Living", -17.8, -10.2, 4.8, 10.2, 0.02, 0.035, mats.rug_emerald())
		_rug(fin, "Rug_Library", -17.6, -11.0, -9.6, -4.4, 0.02, 0.035, mats.rug_burgundy())
		_rug(fin, "Rug_Dining", 12.0, 18.0, 6.2, 10.4, 0.02, 0.035, mats.rug_crimson())
	else:
		_rug(s, "Rug_MasterSuite", -17.8, -11.2, -9.6, -4.4, 0.0, 0.02, mats.rug_crimson())
		_rug(s, "Rug_UpperSalon", -3.8, 3.8, 6.2, 10.6, 0.0, 0.02, mats.rug_emerald())
		_rug(s, "Rug_GuestVIP1", 10.5, 17.5, -10.5, -6.8, 0.0, 0.02, mats.rug_burgundy())
		# Protective balustrade around UPPER_STAIR_OPENING on 2º Andar (open at North Z <= upper_cut.position.y landing)
		_balustrade(s, "UpperStairRail_W", Vector3(upper_cut.position.x, 0.0, upper_cut.position.y), Vector3(upper_cut.position.x, 0.0, upper_cut.end.y), true)
		_balustrade(s, "UpperStairRail_S", Vector3(upper_cut.position.x, 0.0, upper_cut.end.y), Vector3(upper_cut.end.x, 0.0, upper_cut.end.y), true)

	var facade := mats.finish("travertine_warm")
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
		var is_shaft := (a == "#elevator" or b == "#elevator")
		var exterior := (not is_shaft) and (a == "" or b == "")
		var room := b if (a == "" or a == "#elevator") else a
		var rooms: Array = [room] if (exterior or is_shaft) else [a, b]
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
		var fa := _room_finish(room if exterior else a, 6)
		var wall_mat := mats.finish(fa)
		if not exterior:
			var fb := _room_finish(b, 6)
			if fb != fa:
				info["veneer_mat"] = mats.finish(fb)
				info["veneer_dir"] = Vector3(0, 0, 1) if axis == "x" else Vector3(1, 0, 0)
		var room_tag := str(rooms[0]).to_pascal_case()
		var other_tag := "ElevatorShaft" if is_shaft else (str(rooms[1]).to_pascal_case() if rooms.size() > 1 else side.capitalize())
		var nm := "%s_%s_%s_%d" % [prefix, room_tag, other_tag, seg_i]
		_wall_run(lv, nm, axis, fixed, a0, a1, openings, wall_mat, info, base, height, facade if exterior else null)

	_add_room_lights(lv, storey, 2.95)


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
	var st := Node3D.new()
	st.name = "ImperialStaircase"
	lv.structure.add_child(st)
	for spec in MansionPlan.STAIRS:
		if int(spec[1]) != 0:
			continue
		var sname := str(spec[0])
		var start: Vector3 = spec[2]
		var dir: Vector3 = spec[3]
		var run := float(spec[4])
		var width := float(spec[5])
		var flight := _straight_stair(st, sname, start, dir, run, WorldLevels.STOREY_HEIGHT, width, int(spec[6]), true, true)
		flight.set_meta("connects", ["floor_1", "floor_2"])
		var side := Vector3(-dir.z, 0.0, dir.x).normalized() * (width * 0.5 + 0.04)
		var top := start + dir * run + Vector3(0.0, WorldLevels.STOREY_HEIGHT, 0.0)
		_balustrade(st, sname + "_RailL", start + side, top + side, true)
		_balustrade(st, sname + "_RailR", start - side, top - side, true)
	st.set_meta("connects", ["floor_1", "floor_2"])


# ---------------------------------------------------------------- balconies

func _build_balconies(lv: BuildingLevel) -> void:
	var s := lv.structure
	var deck_mat := mats.finish("travertine_warm")
	var trim_mat := mats.champagne_metal()
	for b in MansionPlan.BALCONIES:
		var r: Rect2 = b[1]
		_rect_slab(s, str(b[0]), r, -WorldLevels.SLAB_THICKNESS, 0.0, deck_mat, true)
		_box(s, str(b[0]) + "_Corbel", Vector3(r.get_center().x, -0.36, r.get_center().y), Vector3(r.size.x - 0.16, 0.12, r.size.y - 0.16), trim_mat, false)
		for side in b[2]:
			var p0: Vector3
			var p1: Vector3
			match str(side):
				"south":
					p0 = Vector3(r.position.x, 0.0, r.end.y - 0.10)
					p1 = Vector3(r.end.x, 0.0, r.end.y - 0.10)
				"north":
					p0 = Vector3(r.position.x, 0.0, r.position.y + 0.10)
					p1 = Vector3(r.end.x, 0.0, r.position.y + 0.10)
				"west":
					p0 = Vector3(r.position.x + 0.10, 0.0, r.position.y)
					p1 = Vector3(r.position.x + 0.10, 0.0, r.end.y)
				_:
					p0 = Vector3(r.end.x - 0.10, 0.0, r.position.y)
					p1 = Vector3(r.end.x - 0.10, 0.0, r.end.y)
			_balustrade(s, "%s_Rail_%s" % [str(b[0]), str(side)], p0, p1, true)


# ---------------------------------------------------------------- ground (Solo)

func _build_ground(lv: BuildingLevel) -> void:
	var g := lv.structure
	var paving := mats.finish("travertine_warm")
	var drive_mat := mats.finish("basalt_dark")
	var walkway_mat := mats.cobble()

	# 1. Continuous Arrival Court, South Driveway & Estate Walkways
	var paths := [
		["FrontPlaza", Rect2(-11.0, 13.8, 22.0, 4.2), paving, 0.014],
		["FountainCourt_South", Rect2(-5.5, 18.0, 11.0, 11.4), drive_mat, 0.012],
		["SouthCourt_GateApron", Rect2(-5.5, 29.4, 11.0, 0.8), drive_mat, 0.012],
		["Walk_SW", Rect2(-24.5, 13.8, 13.5, 3.2), walkway_mat, 0.013],
		["Walk_SE", Rect2(11.0, 13.8, 14.2, 3.2), walkway_mat, 0.013],
		["Walk_West", Rect2(-24.5, -12.0, 3.3, 25.8), walkway_mat, 0.013],
		["Path_WestGate", Rect2(-29.4, -1.6, 5.0, 3.2), walkway_mat, 0.014],
		["Walk_East", Rect2(21.2, -11.0, 4.0, 24.8), walkway_mat, 0.013],
		["Path_EastGate", Rect2(21.2, 0.0, 8.2, 3.5), walkway_mat, 0.015],
		["Walk_PoolToCons", Rect2(-24.5, -16.5, 6.5, 4.5), walkway_mat, 0.014],
		["Walk_PoolToGazebo", Rect2(18.0, -19.5, 3.2, 4.5), walkway_mat, 0.014],
		["Walk_EastToPergola", Rect2(20.0, -14.5, 2.0, 4.0), walkway_mat, 0.014],
	]
	var pi := 0
	for pth in paths:
		var r: Rect2 = pth[1]
		var y_top := float(pth[3]) + float(pi) * 0.0003
		var node := _rect_slab(g, str(pth[0]), r, -0.06, y_top, pth[2], false)
		node.set_meta(GroundCoverMask.TAG, "path")
		_collider(g, str(pth[0]) + "_Col", Vector3(r.get_center().x, -0.13, r.get_center().y), Vector3(r.size.x, 0.14, r.size.y))
		pi += 1

	# 2. North Resort Pool Deck & Infinity Pool Basin
	_build_pool_resort(g, lv.objects)

	# 3. South Arrival Grand Oval Fountain Pool
	_build_south_fountain_pool(g, lv.objects)

	# 4. Parterres & Modern Pavilions
	_build_parterres(g)
	_build_greenhouse(g)
	_build_gourmet_pergola(g)
	_build_fire_pit_patio(g, lv.objects)

	# 5. Complete Luxury Perimeter Wall + Wrought Iron Fence + 3 AutoGates
	_build_perimeter_and_gates(g)

	# 6. Soil fill / cut under footprints outside BASEMENT_RECT so Subsolo opens cleanly
	var fill_rects := _subtract(MansionPlan.FOOTPRINTS, MansionPlan.BASEMENT_RECT)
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


func _build_pool_resort(g: Node3D, obj_parent: Node3D) -> void:
	var deck_rect := Rect2(-18.0, -23.5, 36.0, 11.5)
	var deck_mat := mats.finish("travertine_warm")
	var mosaic_mat := mats.get_pbr_mat("pool_mosaic", Color(0.11, 0.42, 0.56), 0.24, 0.08)
	var champagne := mats.champagne_metal()

	# Travertine Pool Deck slabs leaving a clean carved hole for POOL_BASIN
	var deck_pieces := _subtract([deck_rect], POOL_BASIN)
	for di in range(deck_pieces.size()):
		var dn := _rect_slab(g, "PoolDeck_%d" % di, deck_pieces[di], 0.0, 0.16, deck_mat, true)
		dn.set_meta(GroundCoverMask.TAG, "path")

	# Low entry ramps along West, East, and South edges of the Pool Deck
	_ramp(g, "PoolDeck_RampW", Vector3(-18.0, 0.16, -15.0), Vector3(-18.4, 0.0, -15.0), 4.0)
	_ramp(g, "PoolDeck_RampE", Vector3(18.0, 0.16, -17.0), Vector3(18.4, 0.0, -17.0), 4.0)

	# Underwater mosaic floor ABOVE y=0.0 so EstateLotWorld grass never pokes through
	var basin_floor := _rect_slab(g, "PoolBasin_Floor", POOL_BASIN, 0.005, 0.03, mosaic_mat, false)
	basin_floor.set_meta(GroundCoverMask.TAG, "path")

	# Shallow Prainha lounger shelf on West side (X: -9.0..-6.5)
	var prainha := _rect_slab(g, "PoolBasin_Prainha", Rect2(-9.0, -21.5, 2.5, 6.0), 0.03, 0.10, deck_mat, true)
	prainha.set_meta(GroundCoverMask.TAG, "path")

	# Inner pool coping rims (South, West, East) + North infinity glass/stone weir lip
	_slab(g, "PoolCoping_S", -9.2, 9.2, -15.5, -15.25, 0.0, 0.175, deck_mat, false)
	_slab(g, "PoolCoping_W", -9.2, -8.95, -21.6, -15.25, 0.0, 0.175, deck_mat, false)
	_slab(g, "PoolCoping_E", 8.95, 9.2, -21.6, -15.25, 0.0, 0.175, deck_mat, false)
	_slab(g, "PoolWeir_North", -9.1, 9.1, -21.62, -21.48, 0.0, 0.145, mats.finish("nero_marquina"), true)
	_slab(g, "PoolWeir_Trim", -9.1, 9.1, -21.62, -21.48, 0.145, 0.155, champagne, false)
	var catch := _slab(g, "PoolCatchTrough", -9.1, 9.1, -22.05, -21.62, 0.005, 0.05, mosaic_mat, false)
	catch.set_meta(GroundCoverMask.TAG, "path")

	# Animated water surface plane using water_surface.gdshader
	var water_mat := ShaderMaterial.new()
	var surf_shader := load(WaterFX.SURFACE_SHADER) as Shader
	if surf_shader != null:
		water_mat.shader = surf_shader
		water_mat.set_shader_parameter("shallow_color", Vector3(0.32, 0.84, 0.92))
		water_mat.set_shader_parameter("deep_color", Vector3(0.08, 0.44, 0.62))
		water_mat.set_shader_parameter("foam_color", Vector3(0.94, 0.99, 1.0))
		water_mat.set_shader_parameter("alpha", 0.84)
		water_mat.set_shader_parameter("basin_radius", 9.0)
		water_mat.set_shader_parameter("ring_radius", 4.5)
		water_mat.set_shader_parameter("ripple_speed", 0.75)

	var water := MeshInstance3D.new()
	water.name = "InfinityPool_Water"
	var pm := PlaneMesh.new()
	pm.size = Vector2(POOL_BASIN.size.x - 0.08, POOL_BASIN.size.y - 0.08)
	water.mesh = pm
	water.material_override = water_mat if surf_shader != null else mats.water_glow()
	water.position = Vector3(POOL_BASIN.get_center().x, 0.142, POOL_BASIN.get_center().y)
	water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	water.set_meta(GroundCoverMask.TAG, "path")
	g.add_child(water)

	# Underwater turquoise pool glow lights at night
	for lx in [-5.0, 0.0, 5.0]:
		var pl := OmniLight3D.new()
		pl.name = "PoolGlow_%d" % int(lx)
		pl.position = Vector3(lx, 0.45, -18.5)
		pl.light_color = Color(0.28, 0.86, 1.0)
		pl.light_energy = 1.4
		pl.omni_range = 7.0
		pl.omni_attenuation = 1.4
		pl.set_meta("base_energy", 1.4)
		pl.set_meta("night_lamp", true)
		pl.add_to_group("dynamic_lights")
		obj_parent.add_child(pl)


func _build_south_fountain_pool(g: Node3D, obj_parent: Node3D) -> void:
	var center := Vector3(0.0, 0.0, 21.5)
	var trav := mats.finish("travertine_warm")
	var champagne := mats.champagne_metal()

	# Octagonal/circular stone curb ring around (0, 21.5)
	var ring := Node3D.new()
	ring.name = "SouthFountain_Basin"
	ring.position = center
	g.add_child(ring)

	var segs := 12
	var radius := 2.95
	var seg_len := 2.0 * radius * sin(PI / float(segs)) + 0.14
	for i in range(segs):
		var ang := float(i) * TAU / float(segs)
		var seg := Node3D.new()
		seg.name = "Curb_%d" % i
		seg.position = Vector3(sin(ang) * radius, 0.15, cos(ang) * radius)
		seg.rotation.y = ang
		ring.add_child(seg)
		_box(seg, "Stone", Vector3.ZERO, Vector3(seg_len, 0.30, 0.28), trav, true)
		_box(seg, "Trim", Vector3(0.0, 0.16, 0.0), Vector3(seg_len, 0.03, 0.30), champagne, false)

	var water_mat := ShaderMaterial.new()
	var surf_shader := load(WaterFX.SURFACE_SHADER) as Shader
	if surf_shader != null:
		water_mat.shader = surf_shader
		water_mat.set_shader_parameter("basin_radius", 2.8)
		water_mat.set_shader_parameter("ring_radius", 1.6)
		water_mat.set_shader_parameter("ripple_speed", 1.0)

	var pool := MeshInstance3D.new()
	pool.name = "SouthFountain_Water"
	var cm := CylinderMesh.new()
	cm.top_radius = 2.82
	cm.bottom_radius = 2.82
	cm.height = 0.04
	pool.mesh = cm
	pool.material_override = water_mat if surf_shader != null else mats.water_glow()
	pool.position = center + Vector3(0.0, 0.18, 0.0)
	pool.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	pool.set_meta(GroundCoverMask.TAG, "path")
	g.add_child(pool)

	var fl := OmniLight3D.new()
	fl.name = "SouthFountain_NightGlow"
	fl.position = center + Vector3(0.0, 1.2, 0.0)
	fl.light_color = Color(0.46, 0.86, 1.0)
	fl.light_energy = 1.6
	fl.omni_range = 8.0
	fl.set_meta("base_energy", 1.6)
	fl.set_meta("night_lamp", true)
	fl.add_to_group("dynamic_lights")
	obj_parent.add_child(fl)


func _build_parterres(g: Node3D) -> void:
	var beds := [
		Rect2(-22.0, 20.5, 11.0, 6.0),
		Rect2(11.0, 20.5, 11.0, 6.0),
	]
	var k := 0
	for r: Rect2 in beds:
		var h := 0.52
		var t := 0.45
		var gap := 1.4
		var cx := r.get_center().x
		var tag := "Parterre_%d" % k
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


## Modern Glass Conservatory at MansionPlan.PAVILIONS[0].
func _build_greenhouse(g: Node3D) -> void:
	var pv: Array = MansionPlan.PAVILIONS[0]
	var r: Rect2 = pv[3]
	var gh := Node3D.new()
	gh.name = "Greenhouse"
	g.add_child(gh)
	var floor_node := _rect_slab(gh, "Greenhouse_Floor", r, -0.05, 0.10, mats.finish("travertine_warm"), true)
	floor_node.set_meta(GroundCoverMask.TAG, "floor")
	var wall_h := 2.85
	var plinth := 0.42
	var door_c := r.get_center().x
	var door_w := 2.0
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
		var base_size := Vector3(length, plinth, 0.28) if along_x else Vector3(0.28, plinth, length)
		_box(gh, "Greenhouse_Base_" + str(sd[0]), c + Vector3(0, plinth * 0.5, 0), base_size, mats.finish("basalt_dark"), true)
		var glass_size := Vector3(length, wall_h - plinth, 0.05) if along_x else Vector3(0.05, wall_h - plinth, length)
		_box(gh, "Greenhouse_Glass_" + str(sd[0]), c + Vector3(0, plinth + (wall_h - plinth) * 0.5, 0), glass_size, _cons_glass_mat, true)
		var posts := maxi(2, int(length / 1.1) + 1)
		for i in range(posts):
			var t := -length * 0.5 + length * float(i) / float(posts - 1)
			var pp := c + (Vector3(t, 0, 0) if along_x else Vector3(0, 0, t))
			_box(gh, "Greenhouse_Mullion_%s_%d" % [str(sd[0]), i], pp + Vector3(0, plinth + (wall_h - plinth) * 0.5, 0), Vector3(0.07, wall_h - plinth, 0.07), _frame_mat, false)
		var top_size := Vector3(length, 0.09, 0.12) if along_x else Vector3(0.12, 0.09, length)
		_box(gh, "Greenhouse_Top_" + str(sd[0]), c + Vector3(0, wall_h, 0), top_size, _frame_mat, false)
	var roof := _hip_roof(gh, "Greenhouse_Roof", r.position.x, r.end.x, r.position.y, r.end.y, wall_h, 1.5, _cons_glass_mat, 0.15, false)
	roof.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	for i in range(int(r.size.x) + 1):
		var x := r.position.x + float(i)
		_box(gh, "Greenhouse_Rafter_%d" % i, Vector3(x, wall_h + 0.75, r.get_center().y), Vector3(0.06, 0.06, r.size.y), _frame_mat, false)


## Outdoor Gourmet Pergola at MansionPlan.PAVILIONS[2].
func _build_gourmet_pergola(g: Node3D) -> void:
	var r: Rect2 = MansionPlan.PAVILIONS[2][3]
	var pg := Node3D.new()
	pg.name = "GourmetPergola"
	g.add_child(pg)

	var patio := _rect_slab(pg, "GourmetPergola_Patio", r, -0.02, 0.16, mats.finish("travertine_warm"), true)
	patio.set_meta(GroundCoverMask.TAG, "path")

	var gz_r: Rect2 = MansionPlan.PAVILIONS[1][3]
	var gz_patio := _rect_slab(pg, "Gazebo_Patio", gz_r, -0.04, 0.04, mats.finish("travertine_warm"), true)
	gz_patio.set_meta(GroundCoverMask.TAG, "path")

	var col_h := 2.95
	var inset := 0.25
	var corners := [
		Vector2(r.position.x + inset, r.position.y + inset),
		Vector2(r.end.x - inset, r.position.y + inset),
		Vector2(r.position.x + inset, r.end.y - inset),
		Vector2(r.end.x - inset, r.end.y - inset),
	]
	for ci in range(corners.size()):
		var cp: Vector2 = corners[ci]
		_box(pg, "PergolaPost_%d" % ci, Vector3(cp.x, col_h * 0.5 + 0.16, cp.y), Vector3(0.24, col_h, 0.24), _frame_mat, true)
		_box(pg, "PergolaPostBase_%d" % ci, Vector3(cp.x, 0.22, cp.y), Vector3(0.32, 0.12, 0.32), mats.champagne_metal(), false)

	# Perimeter steel/bronze fascia beams
	var c := r.get_center()
	var y_beam := col_h + 0.16
	_box(pg, "PergolaBeam_N", Vector3(c.x, y_beam, r.position.y + inset), Vector3(r.size.x, 0.18, 0.20), _frame_mat, false)
	_box(pg, "PergolaBeam_S", Vector3(c.x, y_beam, r.end.y - inset), Vector3(r.size.x, 0.18, 0.20), _frame_mat, false)
	_box(pg, "PergolaBeam_W", Vector3(r.position.x + inset, y_beam, c.y), Vector3(0.20, 0.18, r.size.y), _frame_mat, false)
	_box(pg, "PergolaBeam_E", Vector3(r.end.x - inset, y_beam, c.y), Vector3(0.20, 0.18, r.size.y), _frame_mat, false)

	# Warm cedar/walnut overhead louvre slats
	var slat_count := 11
	for i in range(slat_count):
		var sx := r.position.x + 0.4 + (r.size.x - 0.8) * float(i) / float(slat_count - 1)
		_box(pg, "PergolaSlat_%d" % i, Vector3(sx, y_beam + 0.12, c.y), Vector3(0.08, 0.12, r.size.y - 0.1), mats.finish("cedar_sauna"), false)

	# Outdoor BBQ & bar counter plinth
	_box(pg, "GourmetCounter", Vector3(c.x + 1.1, 0.62, r.position.y + 0.9), Vector3(2.8, 0.92, 0.85), mats.finish("nero_marquina"), true)
	_box(pg, "GourmetCounterTop", Vector3(c.x + 1.1, 1.10, r.position.y + 0.9), Vector3(2.9, 0.06, 0.92), mats.finish("calacatta_oro"), false)


## Sunken Fire Pit Lounge Patio at MansionPlan.PAVILIONS[3].
func _build_fire_pit_patio(g: Node3D, obj_parent: Node3D) -> void:
	var r: Rect2 = MansionPlan.PAVILIONS[3][3]
	var fp := Node3D.new()
	fp.name = "FirePitPatio"
	g.add_child(fp)

	var base := _rect_slab(fp, "FirePit_Deck", r, -0.05, 0.04, mats.finish("travertine_warm"), true)
	base.set_meta(GroundCoverMask.TAG, "path")
	var inset := _rect_slab(fp, "FirePit_HearthPad", r.grow(-0.9), -0.03, 0.05, mats.finish("basalt_dark"), false)
	inset.set_meta(GroundCoverMask.TAG, "path")

	var c := r.get_center()
	# Built-in L-shaped stone lounge benches
	_box(fp, "FireBench_N", Vector3(c.x, 0.28, r.position.y + 0.65), Vector3(r.size.x - 1.4, 0.48, 0.72), mats.finish("travertine_warm"), true)
	_box(fp, "FireBench_E", Vector3(r.end.x - 0.65, 0.28, c.y + 0.3), Vector3(0.72, 0.48, r.size.y - 1.8), mats.finish("travertine_warm"), true)

	# Central basalt fire bowl + warm glowing embers
	var bowl := MeshInstance3D.new()
	bowl.name = "FirePit_Bowl"
	var bm := CylinderMesh.new()
	bm.top_radius = 0.85
	bm.bottom_radius = 0.95
	bm.height = 0.38
	bowl.mesh = bm
	bowl.material_override = mats.finish("basalt_dark")
	bowl.position = Vector3(c.x - 0.3, 0.22, c.y + 0.2)
	fp.add_child(bowl)
	_collider(fp, "FirePit_Bowl_Col", Vector3(c.x - 0.3, 0.22, c.y + 0.2), Vector3(1.8, 0.4, 1.8))

	var embers := MeshInstance3D.new()
	embers.name = "FirePit_Embers"
	var em := CylinderMesh.new()
	em.top_radius = 0.62
	em.bottom_radius = 0.62
	em.height = 0.06
	embers.mesh = em
	embers.material_override = mats.get_pbr_mat("fire_embers", Color(1.0, 0.48, 0.14), 0.4, 0.0, Color(1.0, 0.42, 0.10), 2.4)
	embers.position = Vector3(c.x - 0.3, 0.40, c.y + 0.2)
	fp.add_child(embers)

	var fl := OmniLight3D.new()
	fl.name = "FirePit_WarmLight"
	fl.position = Vector3(c.x - 0.3, 1.0, c.y + 0.2)
	fl.light_color = Color(1.0, 0.56, 0.24)
	fl.light_energy = 1.8
	fl.omni_range = 7.5
	fl.set_meta("base_energy", 1.8)
	fl.set_meta("night_lamp", true)
	fl.add_to_group("dynamic_lights")
	obj_parent.add_child(fl)


## Complete Luxury Perimeter Wall + Wrought Iron Fence + 3 AutoGates around ESTATE_BOUNDS.
func _build_perimeter_and_gates(g: Node3D) -> void:
	# Perimeter line inset 0.6 m inside ESTATE_BOUNDS (X = -30..30, Z = -24..30)
	var x_w := -29.4
	var x_e := 29.4
	var z_n := -23.4
	var z_s := 29.4

	# South wall with 5.0 m AutoGate_South at (0, 0, 29.4) -> gap [-3.34 .. +3.34]
	_build_perimeter_run(g, "MansionPerimeter_SW", "x", z_s, x_w, -3.34)
	_build_perimeter_run(g, "MansionPerimeter_SE", "x", z_s, 3.34, x_e)

	# North wall (continuous luxury perimeter behind the Infinity Pool)
	_build_perimeter_run(g, "MansionPerimeter_N", "x", z_n, x_w, x_e)

	# West wall with 3.2 m AutoGate_West at (-29.4, 0, 0.0) -> gap [-2.44 .. +2.44]
	_build_perimeter_run(g, "MansionPerimeter_WN", "z", x_w, z_n, -2.44)
	_build_perimeter_run(g, "MansionPerimeter_WS", "z", x_w, 2.44, z_s)

	# East wall with 3.4 m AutoGate_East at (29.4, 0, 2.5) -> gap [-0.04 .. +5.04]
	_build_perimeter_run(g, "MansionPerimeter_EN", "z", x_e, z_n, -0.04)
	_build_perimeter_run(g, "MansionPerimeter_ES", "z", x_e, 5.04, z_s)

	# 3 Automated Sliding Gates (AnimatableBody3D leaves stay transparent to NavMesh)
	var gate_s := AutoGate.new()
	gate_s.setup("AutoGate_South", Vector3(0.0, 0.0, z_s), "x", 5.0, mats, "Portão Principal (Avenida)")
	g.add_child(gate_s)

	var gate_e := AutoGate.new()
	gate_e.setup("AutoGate_East", Vector3(x_e, 0.0, 2.5), "z", 3.4, mats, "Portão Leste (Alameda HQ)")
	g.add_child(gate_e)

	var gate_w := AutoGate.new()
	gate_w.setup("AutoGate_West", Vector3(x_w, 0.0, 0.0), "z", 3.2, mats, "Portão Oeste (Pomar)")
	g.add_child(gate_w)


func _build_perimeter_run(g: Node3D, tag: String, axis: String, fixed: float, a0: float, a1: float) -> void:
	var length := a1 - a0
	if length < 0.25:
		return
	var holder := Node3D.new()
	holder.name = tag
	g.add_child(holder)

	var trav := mats.finish("travertine_warm")
	var basalt := mats.finish("basalt_dark")
	var champagne := mats.champagne_metal()
	var iron := mats.get_pbr_mat("gate_wrought_iron", Color(0.10, 0.11, 0.13), 0.36, 0.76)

	var along_x := axis == "x"
	var mid := (a0 + a1) * 0.5
	var center_xz := Vector3(mid, 0.0, fixed) if along_x else Vector3(fixed, 0.0, mid)

	# Carved stone masonry base wall (0.78 m tall) + continuous 2.1 m StaticBody3D collision
	var base_h := 0.78
	var wall_t := 0.32
	var base_sz := Vector3(length, base_h, wall_t) if along_x else Vector3(wall_t, base_h, length)
	_box(holder, tag + "_Base", center_xz + Vector3(0.0, base_h * 0.5, 0.0), base_sz, trav, false)
	var cap_sz := Vector3(length, 0.08, wall_t + 0.08) if along_x else Vector3(wall_t + 0.08, 0.08, length)
	_box(holder, tag + "_Coping", center_xz + Vector3(0.0, base_h + 0.04, 0.0), cap_sz, basalt, false)

	var col_sz := Vector3(length, 2.1, wall_t + 0.04) if along_x else Vector3(wall_t + 0.04, 2.1, length)
	_collider(holder, tag + "_Col", center_xz + Vector3(0.0, 1.05, 0.0), col_sz)

	# Champagne & wrought-iron horizontal rails above the masonry wall
	for ry in [0.96, 1.98]:
		var rsz := Vector3(length, 0.055, 0.06) if along_x else Vector3(0.06, 0.055, length)
		_box(holder, "%s_Rail_%d" % [tag, int(ry * 100.0)], center_xz + Vector3(0.0, ry, 0.0), rsz, champagne, false)

	# Periodic stone piers every ~5.2 m
	var pier_spans := maxi(1, int(round(length / 5.2)))
	for pi in range(pier_spans + 1):
		var pa := a0 + length * float(pi) / float(pier_spans)
		var pp := Vector3(pa, 0.0, fixed) if along_x else Vector3(fixed, 0.0, pa)
		_box(holder, "%s_Pier_%d" % [tag, pi], pp + Vector3(0.0, 1.08, 0.0), Vector3(0.48, 2.16, 0.48), trav, false)
		_box(holder, "%s_PierCap_%d" % [tag, pi], pp + Vector3(0.0, 2.20, 0.0), Vector3(0.56, 0.10, 0.56), basalt, false)

	# Vertical wrought-iron pickets
	var picket_count := maxi(2, int(length / 0.28))
	for ki in range(1, picket_count):
		var ka := a0 + length * float(ki) / float(picket_count)
		var kp := Vector3(ka, 1.44, fixed) if along_x else Vector3(fixed, 1.44, ka)
		_box(holder, "%s_Picket_%d" % [tag, ki], kp, Vector3(0.032, 1.24, 0.032), iron, false)


# ---------------------------------------------------------------- basement_1

func _build_basement(lv: BuildingLevel) -> void:
	var s := lv.structure
	var h := 3.5 # up to the underside of the foundation deck (Y = 0.0 world)
	for r in MansionPlan.rooms_on_storey(-1):
		var rid := str(r[0])
		var fmat := mats.finish(str(r[5]))
		var ri := 0
		for rr: Rect2 in r[4]:
			var nm := "Floor_%s%s" % [rid, "" if ri == 0 else "_%d" % ri]
			_rect_slab(s, nm, rr, -0.30, 0.0, fmat, true)
			ri += 1

	# Elevator pit floor inside ELEVATOR_SHAFT
	_rect_slab(s, "Floor_ElevatorPit", MansionPlan.ELEVATOR_SHAFT, -0.30, 0.0, mats.finish("basalt_dark"), true)

	var seg_i := 0
	for seg in MansionPlan.wall_segments(-1):
		var a := str(seg["a"])
		var b := str(seg["b"])
		var axis := str(seg["axis"])
		var fixed := float(seg["fixed"])
		var a0 := float(seg["a0"])
		var a1 := float(seg["a1"])
		seg_i += 1
		var is_shaft := (a == "#elevator" or b == "#elevator")
		var exterior := (not is_shaft) and (a == "" or b == "")
		var room := b if (a == "" or a == "#elevator") else a
		var rooms: Array = [room] if (exterior or is_shaft) else [a, b]
		var side := ""
		if exterior:
			if axis == "x":
				side = "south" if b == "" else "north"
			else:
				side = "east" if b == "" else "west"
		else:
			side = "interior_z" if axis == "x" else "interior_x"
		var doors := MansionPlan.doors_on_segment(-1, seg)
		var info := _winfo(rooms, side, exterior)
		var fa := _room_finish(room if exterior else a, 6)
		var wall_mat := mats.finish(fa)
		if not exterior:
			var fb := _room_finish(b, 6)
			if fb != fa:
				info["veneer_mat"] = mats.finish(fb)
				info["veneer_dir"] = Vector3(0, 0, 1) if axis == "x" else Vector3(1, 0, 0)
		var room_tag := str(rooms[0]).to_pascal_case()
		var other_tag := "ElevatorShaft" if is_shaft else (str(rooms[1]).to_pascal_case() if rooms.size() > 1 else side.capitalize())
		_wall_run(lv, "B1_%s_%s_%d" % [room_tag, other_tag, seg_i], axis, fixed, a0, a1, doors, wall_mat, info, 0.0, h)

	for spec in MansionPlan.STAIRS:
		if int(spec[1]) != -1:
			continue
		var start: Vector3 = spec[2]
		var dir: Vector3 = spec[3]
		var stair := _straight_stair(s, str(spec[0]), start, dir, float(spec[4]), WorldLevels.STOREY_HEIGHT, float(spec[5]), int(spec[6]), false, true)
		stair.set_meta("connects", ["basement_1", "floor_1"])
		var side_v := Vector3(-dir.z, 0.0, dir.x).normalized() * (float(spec[5]) * 0.5 + 0.05)
		var top := start + dir * float(spec[4]) + Vector3(0.0, WorldLevels.STOREY_HEIGHT, 0.0)
		_balustrade(s, "CellarStairRail_L", start + side_v, top + side_v, true)
		_balustrade(s, "CellarStairRail_R", start - side_v, top - side_v, true)

	_add_room_lights(lv, -1, 2.75)


# ---------------------------------------------------------------- foundation

func _build_foundation(lv: BuildingLevel) -> void:
	var s := lv.structure
	var top := WorldLevels.FOUNDATION_HEIGHT
	var deck := mats.finish("travertine_warm")
	var cellar_cut := MansionPlan.CELLAR_OPENING
	var deck_rects := _subtract_many(MansionPlan.FOOTPRINTS, [cellar_cut, MansionPlan.ELEVATOR_SHAFT])
	for i in range(deck_rects.size()):
		_rect_slab(s, "Deck_%d" % i, deck_rects[i], 0.0, top, deck)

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

	# Curbs around CELLAR_OPENING (East edge borders WestStair_Up rail)
	var o := MansionPlan.CELLAR_OPENING
	_slab(s, "CellarOpeningCurb_N", o.position.x, o.end.x + 0.06, o.position.y, o.position.y + 0.10, top, top + 0.08, mats.finish("nero_marquina"), true)
	_slab(s, "CellarOpeningCurb_W", o.position.x - 0.05, o.position.x + 0.05, o.position.y, o.end.y, top, top + 0.08, mats.finish("nero_marquina"), false)

	# Porches & Entrance Ramps
	_porch(s, "Front", Rect2(-4.5, 12.0, 9.0, 1.8), "south", 3)
	_porch(s, "North", Rect2(-4.5, -13.6, 9.0, 1.6), "north", 3)
	_porch(s, "KitchenNorth", Rect2(16.0, -13.5, 4.0, 1.5), "north", 3)
	_porch(s, "WestDoor", Rect2(-21.2, -1.0, 1.2, 2.0), "west", 2)
	_porch(s, "EastDoor", Rect2(20.0, 0.0, 1.2, 2.0), "east", 2)
	_porch(s, "PoolChangingN", Rect2(-11.2, -16.2, 2.4, 1.2), "north", 2)
	_porch(s, "PoolChangingE", Rect2(-8.0, -14.5, 1.2, 2.0), "east", 2)

	# Grand Double Entrance Portico Columns & Canopies (South & North)
	var col_mat := mats.finish("travertine_warm")
	var trim_mat := mats.champagne_metal()
	for cx in [-4.0, 4.0]:
		var tag := "W" if cx < 0.0 else "E"
		_box(s, "SouthPorticoCol_" + tag, Vector3(cx, top + 1.85, 13.50), Vector3(0.46, 3.7, 0.46), col_mat, true)
		_box(s, "SouthPorticoTrim_" + tag, Vector3(cx, top + 3.65, 13.50), Vector3(0.54, 0.12, 0.54), trim_mat, false)
		_box(s, "NorthPorticoCol_" + tag, Vector3(cx, top + 1.85, -13.30), Vector3(0.46, 3.7, 0.46), col_mat, true)
		_box(s, "NorthPorticoTrim_" + tag, Vector3(cx, top + 3.65, -13.30), Vector3(0.54, 0.12, 0.54), trim_mat, false)
	_box(s, "SouthPorticoCanopy", Vector3(0.0, top + 3.82, 12.90), Vector3(9.2, 0.24, 1.9), col_mat, false)
	_box(s, "NorthPorticoCanopy", Vector3(0.0, top + 3.82, -12.80), Vector3(9.2, 0.24, 1.7), col_mat, false)


func _porch(s: Node3D, tag: String, r: Rect2, toward: String, steps: int) -> void:
	var top := WorldLevels.FOUNDATION_HEIGHT
	var deck := mats.finish("travertine_warm")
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
		_box(s, "PorchStep_%s_%d" % [tag, i], Vector3(c.x, h * 0.5, c.z), size, deck, false)
	_ramp(s, "Porch_%s_Ramp" % tag, edge + Vector3(0.0, top, 0.0), edge + dir * (run + 0.55) + Vector3(0.0, -0.10, 0.0), width - 0.3)


# ---------------------------------------------------------------- roof

func _build_roofs(lv: BuildingLevel) -> void:
	var s := lv.structure
	var c1 := WorldLevels.storey_ceiling(0)
	var c2 := WorldLevels.storey_ceiling(1)
	_hip_roof(s, "Roof_WestWing", -20.0, -8.0, -12.0, 12.0, c2, 2.4, _roof_mat)
	_hip_roof(s, "Roof_EastWing", 8.0, 20.0, -12.0, 12.0, c2, 2.4, _roof_mat)
	_hip_roof(s, "Roof_CenterNorth", -8.0, 8.0, -12.0, -7.5, c2, 2.0, _roof_mat)
	_hip_roof(s, "Roof_GalleryW", -8.0, -5.5, -7.5, 2.0, c2, 1.5, _roof_mat)
	_hip_roof(s, "Roof_GalleryE", 5.5, 8.0, -7.5, 2.0, c2, 1.5, _roof_mat)
	_hip_roof(s, "Roof_UpperSalon", -8.0, 8.0, 2.0, 12.0, c2, 2.3, _roof_mat)
	_hip_roof(s, "Roof_PoolChanging", -12.0, -8.0, -15.0, -12.0, c1, 1.1, _roof_mat)

	# Contemporary Grand Hall Clerestory Glass Atrium Skylight over VOIDS[1] (-5.5..5.5, -7.5..2.0)
	var sky := _box(s, "Roof_GrandHall_Skylight", Vector3(0.0, c2 + 0.55, -2.75), Vector3(11.2, 0.16, 9.7), _roof_glass_mat, false)
	_box(s, "Roof_GrandHall_SkylightFrame", Vector3(0.0, c2 + 0.25, -2.75), Vector3(11.4, 0.45, 9.9), _frame_mat, false)
	if wall_system != null:
		wall_system.register_occluder(sky, lv, AABB(Vector3(-5.7, c2, -7.7), Vector3(11.4, 0.9, 9.9)))
