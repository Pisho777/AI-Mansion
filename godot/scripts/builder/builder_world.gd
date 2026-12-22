class_name BuilderWorld
extends Node3D

## Editable 3D construction layer for AI MANSION (Godot 4.7).
## Manages modular walls, doors/windows (splitting wall geometry & collisions),
## functional 2-floor stairs, double-height void zones, placed catalog objects,
## and full serialization for BuilderPersistence & BuilderCommandStack.

signal geometry_changed
signal structure_mutated(event_type: String, payload: Dictionary)

const SemanticZoneRegistryScript := preload("res://scripts/world/semantic_zone_registry.gd")

var catalog: RefCounted = null

var _walls: Dictionary = {}        # id -> Dictionary
var _stairs: Dictionary = {}       # id -> Dictionary
var _objects: Dictionary = {}      # id -> Dictionary
var _void_zones: Dictionary = {}   # zone_id -> Rect2
var _custom_rooms: Dictionary = {} # room_id -> Dictionary
var _auto_rooms: Dictionary = {}   # room_id -> Dictionary
var _auto_room_metadata: Dictionary = {} # room_id -> Dictionary
var _suppress_mutation_events: bool = false
var _pools: Dictionary = {}        # id -> pool data (PoolShape), ENV-POOL
var _pool_nodes: Dictionary = {}   # id -> PoolStructure
var _pools_root: Node3D
## Pools the environment starts with (the mansion pool) when no saved layout has pools.
var _default_pools: Array = []
var pools_initialized: bool = false

var _wall_nodes: Dictionary = {}   # id -> Node3D
var _stair_nodes: Dictionary = {}  # id -> Node3D
var _object_nodes: Dictionary = {} # id -> Node3D
var _void_nodes: Dictionary = {}   # zone_id -> Node3D

var _floor_0_root: Node3D
var _floor_1_root: Node3D
var _stairs_root: Node3D
var _void_root: Node3D
var surface_layer: SurfaceLayer
var surface_catalog: SurfaceCatalog

var _next_seq: int = 1
var _wall_mat: StandardMaterial3D
var _trim_mat: StandardMaterial3D
var _stair_mat: StandardMaterial3D
var _void_mat: StandardMaterial3D
var _missing_mat: StandardMaterial3D

func _init() -> void:
	surface_catalog = SurfaceCatalog.new()
	surface_catalog.scan_catalog()

func _ready() -> void:
	_ensure_roots()
	_init_materials()

func _ensure_roots() -> void:
	if _floor_0_root != null:
		return
	_floor_0_root = Node3D.new()
	_floor_0_root.name = "Floor0_Editable"
	add_child(_floor_0_root)

	_floor_1_root = Node3D.new()
	_floor_1_root.name = "Floor1_Editable"
	add_child(_floor_1_root)

	_stairs_root = Node3D.new()
	_stairs_root.name = "Stairs_Editable"
	add_child(_stairs_root)

	_void_root = Node3D.new()
	_void_root.name = "VoidZones_Editable"
	add_child(_void_root)

	_pools_root = Node3D.new()
	_pools_root.name = "Pools_Editable"
	add_child(_pools_root)

	if surface_catalog == null:
		surface_catalog = SurfaceCatalog.new()
		surface_catalog.scan_catalog()
	if surface_layer == null:
		surface_layer = SurfaceLayer.new()
		surface_layer.name = "SurfaceLayer"
		surface_layer.catalog = surface_catalog
		add_child(surface_layer)

func _init_materials() -> void:
	if _wall_mat != null:
		return
	_wall_mat = StandardMaterial3D.new()
	_wall_mat.albedo_color = Color(0.92, 0.88, 0.81)
	_wall_mat.roughness = 0.82
	if ResourceLoader.exists("res://assets/textures/wall_interior.png"):
		_wall_mat.albedo_texture = load("res://assets/textures/wall_interior.png")
		_wall_mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
		_wall_mat.uv1_scale = Vector3(2.0, 1.0, 1.0)

	_trim_mat = StandardMaterial3D.new()
	_trim_mat.albedo_color = Color(0.76, 0.62, 0.28)
	_trim_mat.roughness = 0.38
	_trim_mat.metallic = 0.65

	_stair_mat = StandardMaterial3D.new()
	_stair_mat.albedo_color = Color(0.86, 0.81, 0.72)
	_stair_mat.roughness = 0.75

	_void_mat = StandardMaterial3D.new()
	_void_mat.albedo_color = Color(0.25, 0.65, 0.95, 0.24)
	_void_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_void_mat.cull_mode = BaseMaterial3D.CULL_DISABLED

	_missing_mat = StandardMaterial3D.new()
	_missing_mat.albedo_color = Color(0.95, 0.45, 0.15, 0.85)
	_missing_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA

## Public id reservation (pool commands need the id before the pool exists).
func reserve_id(prefix: String) -> String:
	return _gen_id(prefix)

func _gen_id(prefix: String) -> String:
	var out := "%s_%d" % [prefix, _next_seq]
	_next_seq += 1
	return out

func clear_all() -> void:
	_ensure_roots()
	for n in _wall_nodes.values():
		if is_instance_valid(n):
			n.queue_free()
	for n in _stair_nodes.values():
		if is_instance_valid(n):
			n.queue_free()
	for n in _object_nodes.values():
		if is_instance_valid(n):
			n.queue_free()
	for n in _void_nodes.values():
		if is_instance_valid(n):
			n.queue_free()
	for n in _pool_nodes.values():
		if is_instance_valid(n):
			n.queue_free()
	_pools.clear()
	_pool_nodes.clear()
	_walls.clear()
	_stairs.clear()
	_objects.clear()
	_void_zones.clear()
	_custom_rooms.clear()
	_auto_rooms.clear()
	_auto_room_metadata.clear()
	_wall_nodes.clear()
	_stair_nodes.clear()
	_object_nodes.clear()
	_void_nodes.clear()
	if surface_layer != null:
		surface_layer.clear_all()
	geometry_changed.emit()
	_emit_structure_mutation("environment.context.updated", {"action": "clear_all"})

func apply_floor_visibility(view_mode: int) -> void:
	_ensure_roots()
	var show_f0 := (view_mode == BuilderConstants.FloorViewMode.FLOOR_0_ONLY or view_mode == BuilderConstants.FloorViewMode.OVERVIEW)
	var show_f1 := (view_mode == BuilderConstants.FloorViewMode.FLOOR_1_ONLY or view_mode == BuilderConstants.FloorViewMode.OVERVIEW)
	_floor_0_root.visible = show_f0
	_floor_1_root.visible = show_f1
	_stairs_root.visible = true
	_void_root.visible = show_f1
	if surface_layer != null:
		surface_layer.apply_floor_visibility(view_mode)

func place_surface_tile(family_id: String, floor_idx: int, cell: Vector2i, rot_deg: float = 0.0, forced_id: String = "") -> String:
	_ensure_roots()
	return surface_layer.place_tile(family_id, floor_idx, cell, rot_deg, forced_id)

func remove_surface_tile_by_id(tile_id: String) -> Dictionary:
	_ensure_roots()
	return surface_layer.remove_tile_by_id(tile_id)

func set_void_marker_visible(is_builder_active: bool) -> void:
	_ensure_roots()
	for n in _void_nodes.values():
		if is_instance_valid(n):
			n.visible = is_builder_active

# --- WALLS & OPENINGS ---

func create_wall_data(id: String, floor_idx: int, start_pt: Vector3, end_pt: Vector3, thickness: float = BuilderConstants.DEFAULT_WALL_THICKNESS, openings: Array = []) -> String:
	_ensure_roots()
	_init_materials()
	var wall_id := id if id != "" else _gen_id("wall")
	var elev := BuilderConstants.get_floor_elevation_at(floor_idx, (start_pt + end_pt) * 0.5)
	var s := Vector3(start_pt.x, elev, start_pt.z)
	var e := Vector3(end_pt.x, elev, end_pt.z)
	var data := {
		"id": wall_id,
		"floor": floor_idx,
		"start": [s.x, s.y, s.z],
		"end": [e.x, e.y, e.z],
		"thickness": thickness,
		"height": BuilderConstants.get_floor_ceiling_height(floor_idx),
		"openings": openings.duplicate(true),
	}
	_walls[wall_id] = data
	_rebuild_wall_node(wall_id)
	geometry_changed.emit()
	_emit_structure_mutation("environment.wall.created", {
		"wall_id": wall_id,
		"floor": floor_idx,
		"start": data["start"],
		"end": data["end"],
		"thickness": thickness,
	})
	_refresh_detected_rooms(floor_idx)
	return wall_id

func remove_wall_by_id(id: String) -> Dictionary:
	if not _walls.has(id):
		return {}
	var removed: Dictionary = (_walls[id] as Dictionary).duplicate(true)
	_walls.erase(id)
	if _wall_nodes.has(id):
		var n: Node = _wall_nodes[id]
		if is_instance_valid(n):
			n.queue_free()
		_wall_nodes.erase(id)
	geometry_changed.emit()
	var floor_idx := int(removed.get("floor", 0))
	_emit_structure_mutation("environment.wall.removed", {
		"wall_id": id,
		"floor": floor_idx,
	})
	_refresh_detected_rooms(floor_idx)
	return removed

func get_wall_data(id: String) -> Dictionary:
	if not _walls.has(id):
		return {}
	return (_walls[id] as Dictionary).duplicate(true)

func get_all_walls(floor_idx: int = -1) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for w in _walls.values():
		var wd := w as Dictionary
		if floor_idx == -1 or int(wd.get("floor", 0)) == floor_idx:
			out.append(wd.duplicate(true))
	return out

func add_opening_to_wall(wall_id: String, opening_data: Dictionary) -> String:
	if not _walls.has(wall_id):
		return ""
	var wd := _walls[wall_id] as Dictionary
	var op := opening_data.duplicate(true)
	var op_id := str(op.get("id", ""))
	if op_id == "":
		op_id = _gen_id("opening")
		op["id"] = op_id
	var openings: Array = wd.get("openings", [])
	openings.append(op)
	wd["openings"] = openings
	_rebuild_wall_node(wall_id)
	geometry_changed.emit()
	var floor_idx := int(wd.get("floor", 0))
	var kind := str(op.get("kind", "door"))
	var ev_name := "environment.window.created" if kind == "window" else "environment.door.created"
	_emit_structure_mutation(ev_name, {
		"wall_id": wall_id,
		"opening_id": op_id,
		"kind": kind,
		"floor": floor_idx,
		"offset": float(op.get("offset", op.get("offset_x", 0.0))),
		"width": float(op.get("width", 1.1)),
		"height": float(op.get("height", 2.2)),
	})
	_refresh_detected_rooms(floor_idx)
	return op_id

func remove_opening_from_wall(wall_id: String, opening_id: String) -> Dictionary:
	if not _walls.has(wall_id):
		return {}
	var wd := _walls[wall_id] as Dictionary
	var openings: Array = wd.get("openings", [])
	var removed: Dictionary = {}
	var kept: Array = []
	for item in openings:
		var d := item as Dictionary
		if str(d.get("id", "")) == opening_id:
			removed = d.duplicate(true)
		else:
			kept.append(d)
	wd["openings"] = kept
	_rebuild_wall_node(wall_id)
	geometry_changed.emit()
	if not removed.is_empty():
		var floor_idx := int(wd.get("floor", 0))
		var kind := str(removed.get("kind", "door"))
		var ev_name := "environment.window.removed" if kind == "window" else "environment.door.removed"
		_emit_structure_mutation(ev_name, {
			"wall_id": wall_id,
			"opening_id": opening_id,
			"kind": kind,
			"floor": floor_idx,
		})
		_refresh_detected_rooms(floor_idx)
	return removed

func _vec_from_arr(arr: Array) -> Vector3:
	return Vector3(float(arr[0]), float(arr[1]), float(arr[2]))

func _rebuild_wall_node(wall_id: String) -> void:
	if _wall_nodes.has(wall_id):
		var old_n: Node = _wall_nodes[wall_id]
		if is_instance_valid(old_n):
			old_n.queue_free()
		_wall_nodes.erase(wall_id)

	if not _walls.has(wall_id):
		return

	var wd := _walls[wall_id] as Dictionary
	var floor_idx := int(wd.get("floor", 0))
	var s := _vec_from_arr(wd["start"])
	var e := _vec_from_arr(wd["end"])
	var thick := float(wd.get("thickness", BuilderConstants.DEFAULT_WALL_THICKNESS))
	var wall_h := float(wd.get("height", BuilderConstants.get_floor_ceiling_height(floor_idx)))

	var diff := e - s
	var total_len := Vector2(diff.x, diff.z).length()
	if total_len < 0.05:
		return

	var holder := Node3D.new()
	holder.name = wall_id
	holder.set_meta("wall_id", wall_id)
	holder.set_meta("floor", floor_idx)
	holder.position = s
	holder.rotation.y = atan2(-diff.z, diff.x) # local +X points along wall s->e

	var parent_root := _floor_1_root if floor_idx == 1 else _floor_0_root
	parent_root.add_child(holder)
	_wall_nodes[wall_id] = holder

	# Sort openings by offset_x along wall [0 .. total_len]
	var ops: Array[Dictionary] = []
	for raw_op in wd.get("openings", []):
		ops.append((raw_op as Dictionary).duplicate(true))
	ops.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return float(a.get("offset", 0.0)) < float(b.get("offset", 0.0))
	)

	var cursor_x := 0.0
	for op in ops:
		var op_center := float(op.get("offset", total_len * 0.5))
		var op_w := float(op.get("width", 1.2))
		var op_h := float(op.get("height", 2.2))
		var op_sill := float(op.get("sill_y", 0.0))
		var x0 := clampf(op_center - op_w * 0.5, cursor_x, total_len)
		var x1 := clampf(op_center + op_w * 0.5, x0, total_len)

		# Solid wall pier before opening
		if x0 - cursor_x > 0.02:
			_add_wall_box(holder, cursor_x, x0, 0.0, wall_h, thick, wall_id)

		# Sill below window (if sill_y > 0)
		if op_sill > 0.02:
			_add_wall_box(holder, x0, x1, 0.0, op_sill, thick, wall_id)

		# Lintel header above door/window
		var top_y := op_sill + op_h
		if wall_h - top_y > 0.02:
			_add_wall_box(holder, x0, x1, top_y, wall_h, thick, wall_id)

		# Instantiate catalog opening asset if available
		_spawn_opening_visual(holder, op, op_center, op_sill, op_w, op_h, thick)
		cursor_x = x1

	# Trailing solid wall pier
	if total_len - cursor_x > 0.02:
		_add_wall_box(holder, cursor_x, total_len, 0.0, wall_h, thick, wall_id)

func _add_wall_box(parent: Node3D, x0: float, x1: float, y0: float, y1: float, thick: float, wall_id: String) -> void:
	var w := x1 - x0
	var h := y1 - y0
	if w <= 0.01 or h <= 0.01:
		return
	var pos := Vector3((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0.0)
	var sz := Vector3(w, h, thick)

	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = sz
	mi.mesh = bm
	mi.material_override = _wall_mat
	mi.position = pos
	parent.add_child(mi)

	var body := StaticBody3D.new()
	body.set_meta("wall_id", wall_id)
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = sz
	col.shape = shape
	body.position = pos
	body.add_child(col)
	parent.add_child(body)

func _spawn_opening_visual(parent: Node3D, op: Dictionary, center_x: float, sill_y: float, width: float, height: float, thick: float) -> void:
	var asset_id := str(op.get("asset_id", ""))
	var model_inst: Node3D = null
	if catalog != null and asset_id != "" and catalog.has_method("get_item"):
		var meta: Dictionary = catalog.call("get_item", asset_id)
		var mpath := str(meta.get("model_path", ""))
		if mpath != "" and ResourceLoader.exists(mpath):
			var packed := load(mpath) as PackedScene
			if packed != null:
				model_inst = packed.instantiate() as Node3D

	var holder := Node3D.new()
	holder.name = str(op.get("id", "opening"))
	holder.position = Vector3(center_x, sill_y, 0.0)
	parent.add_child(holder)

	if model_inst != null:
		holder.add_child(model_inst)
	else:
		# Clean minimal structural frame fallback
		var frame := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(width, 0.08, thick + 0.04)
		frame.mesh = bm
		frame.material_override = _trim_mat
		frame.position = Vector3(0.0, height - 0.04, 0.0)
		holder.add_child(frame)

func find_nearest_wall_surface(world_pos: Vector3, floor_idx: int, max_dist: float = 1.2) -> Dictionary:
	var best_dist := max_dist
	var best_res := {"found": false}
	for w in _walls.values():
		var wd := w as Dictionary
		if int(wd.get("floor", 0)) != floor_idx:
			continue
		var s := _vec_from_arr(wd["start"])
		var e := _vec_from_arr(wd["end"])
		var ab := Vector2(e.x - s.x, e.z - s.z)
		var ap := Vector2(world_pos.x - s.x, world_pos.z - s.z)
		var ab_len_sq := ab.length_squared()
		if ab_len_sq < 0.001:
			continue
		var t := clampf(ap.dot(ab) / ab_len_sq, 0.0, 1.0)
		var proj := Vector2(s.x, s.z) + ab * t
		var dist := proj.distance_to(Vector2(world_pos.x, world_pos.z))
		if dist < best_dist:
			best_dist = dist
			var tangent := ab.normalized()
			var n2 := Vector2(-tangent.y, tangent.x)
			if ap.dot(n2) < 0.0:
				n2 = -n2
			var thick := float(wd.get("thickness", BuilderConstants.DEFAULT_WALL_THICKNESS))
			var surf := Vector2(proj.x, proj.y) + n2 * (thick * 0.5 + 0.03)
			var wall_yaw := rad_to_deg(atan2(n2.x, n2.y))
			best_res = {
				"found": true,
				"wall_id": str(wd["id"]),
				"point": Vector3(surf.x, world_pos.y, surf.y),
				"normal": Vector3(n2.x, 0.0, n2.y),
				"wall_yaw_deg": wall_yaw,
				"offset": t * sqrt(ab_len_sq),
				"wall_data": wd.duplicate(true),
			}
	return best_res

func get_wall_aabbs(floor_idx: int) -> Array[AABB]:
	var out: Array[AABB] = []
	for w in _walls.values():
		var wd := w as Dictionary
		if int(wd.get("floor", 0)) != floor_idx:
			continue
		var s := _vec_from_arr(wd["start"])
		var e := _vec_from_arr(wd["end"])
		var thick := float(wd.get("thickness", BuilderConstants.DEFAULT_WALL_THICKNESS))
		var h := float(wd.get("height", BuilderConstants.get_floor_ceiling_height(floor_idx)))
		var min_x := minf(s.x, e.x) - thick * 0.5
		var max_x := maxf(s.x, e.x) + thick * 0.5
		var min_z := minf(s.z, e.z) - thick * 0.5
		var max_z := maxf(s.z, e.z) + thick * 0.5
		out.append(AABB(Vector3(min_x, s.y, min_z), Vector3(max_x - min_x, h, max_z - min_z)))
	return out

# --- STAIRS (2-FLOOR PHYSICAL CONNECTION) ---

func create_stair_data(data: Dictionary) -> String:
	_ensure_roots()
	_init_materials()
	var d := data.duplicate(true)
	var stair_id := str(d.get("id", ""))
	if stair_id == "":
		stair_id = _gen_id("stair")
		d["id"] = stair_id
	_stairs[stair_id] = d
	_rebuild_stair_node(stair_id)
	geometry_changed.emit()
	_emit_structure_mutation("environment.stair.created", {
		"stair_id": stair_id,
		"from_floor": int(d.get("from_floor", 0)),
		"to_floor": int(d.get("to_floor", 1)),
		"start": d.get("start", [0.0, 0.0, 0.0]),
		"length": float(d.get("length", 6.0)),
		"width": float(d.get("width", 1.8)),
	})
	return stair_id

func remove_stair_by_id(id: String) -> Dictionary:
	if not _stairs.has(id):
		return {}
	var removed: Dictionary = (_stairs[id] as Dictionary).duplicate(true)
	_stairs.erase(id)
	if _stair_nodes.has(id):
		var n: Node = _stair_nodes[id]
		if is_instance_valid(n):
			n.queue_free()
		_stair_nodes.erase(id)
	geometry_changed.emit()
	_emit_structure_mutation("environment.stair.removed", {
		"stair_id": id,
		"from_floor": int(removed.get("from_floor", 0)),
		"to_floor": int(removed.get("to_floor", 1)),
	})
	return removed

func _rebuild_stair_node(stair_id: String) -> void:
	if _stair_nodes.has(stair_id):
		var old_n: Node = _stair_nodes[stair_id]
		if is_instance_valid(old_n):
			old_n.queue_free()
		_stair_nodes.erase(stair_id)

	var sd := _stairs[stair_id] as Dictionary
	var start_pt := _vec_from_arr(sd.get("start", [0.0, 0.0, 0.0]))
	var dir_arr: Array = sd.get("direction", [0.0, 0.0, -1.0])
	var dir := Vector3(float(dir_arr[0]), 0.0, float(dir_arr[2])).normalized()
	if dir.length_squared() < 0.1:
		dir = Vector3(0.0, 0.0, -1.0)
	var length := float(sd.get("length", 6.0))
	var width := float(sd.get("width", 1.8))
	var from_floor := int(sd.get("from_floor", 0))
	var to_floor := int(sd.get("to_floor", from_floor + 1))
	# WorldLevels contract: base on the Solo or on the foundation, top at the target storey.
	var base_y := BuilderConstants.get_floor_elevation_at(from_floor, start_pt)
	var rise := WorldLevels.storey_elevation(to_floor) - base_y

	var holder := Node3D.new()
	holder.name = stair_id
	holder.position = Vector3(start_pt.x, base_y, start_pt.z)
	holder.rotation.y = atan2(-dir.x, -dir.z) # local -Z goes forward along dir
	_stairs_root.add_child(holder)
	_stair_nodes[stair_id] = holder

	var steps := 20
	var run_step := length / float(steps)
	var rise_step := rise / float(steps)
	for i in range(steps):
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(width, rise_step, run_step + 0.04)
		mi.mesh = bm
		mi.material_override = _stair_mat
		mi.position = Vector3(0.0, (float(i) + 0.5) * rise_step, -(float(i) + 0.5) * run_step)
		holder.add_child(mi)

	# Continuous walkable ramp collider from Y=0.0 to Y=4.50
	var p0 := holder.to_global(Vector3(0.0, 0.0, 0.0))
	var p1 := holder.to_global(Vector3(0.0, rise, -length))
	var mid := (p0 + p1) * 0.5
	var ramp_len := p0.distance_to(p1)
	var body := StaticBody3D.new()
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(width, 0.22, ramp_len)
	col.shape = shape
	body.add_child(col)
	holder.add_child(body)
	body.look_at_from_position(mid - Vector3(0.0, 0.11, 0.0), p1 - Vector3(0.0, 0.11, 0.0), Vector3.UP)

	# Landing pad at top (Y = 4.50) to guarantee continuous floor connection
	var land_mi := MeshInstance3D.new()
	var land_bm := BoxMesh.new()
	land_bm.size = Vector3(width + 0.4, 0.30, 1.2)
	land_mi.mesh = land_bm
	land_mi.material_override = _stair_mat
	land_mi.position = Vector3(0.0, rise - 0.15, -length - 0.6)
	holder.add_child(land_mi)

	var land_body := StaticBody3D.new()
	var land_col := CollisionShape3D.new()
	var land_shape := BoxShape3D.new()
	land_shape.size = Vector3(width + 0.4, 0.30, 1.2)
	land_col.shape = land_shape
	land_body.position = Vector3(0.0, rise - 0.15, -length - 0.6)
	land_body.add_child(land_col)
	holder.add_child(land_body)

# --- DOUBLE-HEIGHT VOID ZONES ---

func set_void_zone(zone_id: String, rect_xz: Rect2, enabled: bool) -> void:
	_ensure_roots()
	_init_materials()
	if not enabled:
		_void_zones.erase(zone_id)
		if _void_nodes.has(zone_id):
			var old_v: Node = _void_nodes[zone_id]
			if is_instance_valid(old_v):
				old_v.queue_free()
			_void_nodes.erase(zone_id)
		geometry_changed.emit()
		_emit_structure_mutation("environment.context.updated", {
			"action": "void_zone_removed",
			"zone_id": zone_id,
			"floor": BuilderConstants.FLOOR_1_INDEX,
		})
		return

	_void_zones[zone_id] = rect_xz
	if _void_nodes.has(zone_id):
		var old_n: Node = _void_nodes[zone_id]
		if is_instance_valid(old_n):
			old_n.queue_free()
	var mi := MeshInstance3D.new()
	mi.name = zone_id
	var bm := BoxMesh.new()
	bm.size = Vector3(rect_xz.size.x, 0.06, rect_xz.size.y)
	mi.mesh = bm
	mi.material_override = _void_mat
	mi.position = Vector3(rect_xz.position.x + rect_xz.size.x * 0.5, BuilderConstants.FLOOR_1_ELEVATION + 0.03, rect_xz.position.y + rect_xz.size.y * 0.5)
	_void_root.add_child(mi)
	_void_nodes[zone_id] = mi
	geometry_changed.emit()
	_emit_structure_mutation("environment.context.updated", {
		"action": "void_zone_set",
		"zone_id": zone_id,
		"floor": BuilderConstants.FLOOR_1_INDEX,
		"rect": [rect_xz.position.x, rect_xz.position.y, rect_xz.size.x, rect_xz.size.y],
	})

func is_point_in_void(pos: Vector3, floor_idx: int) -> bool:
	if floor_idx != BuilderConstants.FLOOR_1_INDEX:
		return false
	var p2 := Vector2(pos.x, pos.z)
	for r in _void_zones.values():
		if (r as Rect2).has_point(p2):
			return true
	return false

# --- PLACED OBJECTS ---

func place_object_data(data: Dictionary) -> String:
	_ensure_roots()
	_init_materials()
	var d := data.duplicate(true)
	var obj_id := str(d.get("id", ""))
	if obj_id == "":
		obj_id = _gen_id("obj")
		d["id"] = obj_id
	_objects[obj_id] = d
	_rebuild_object_node(obj_id)
	geometry_changed.emit()
	_emit_structure_mutation("environment.object.placed", {
		"object_id": obj_id,
		"asset_id": str(d.get("asset_id", "")),
		"floor": int(d.get("floor", 0)),
		"position": d.get("position", [0.0, 0.0, 0.0]),
	})
	return obj_id

func remove_object_by_id(id: String) -> Dictionary:
	if not _objects.has(id):
		return {}
	var removed: Dictionary = (_objects[id] as Dictionary).duplicate(true)
	_objects.erase(id)
	if _object_nodes.has(id):
		var n: Node = _object_nodes[id]
		if is_instance_valid(n):
			n.queue_free()
		_object_nodes.erase(id)
	geometry_changed.emit()
	_emit_structure_mutation("environment.object.removed", {
		"object_id": id,
		"asset_id": str(removed.get("asset_id", "")),
		"floor": int(removed.get("floor", 0)),
	})
	return removed

func update_object_transform(id: String, pos: Vector3, rot_deg: float, parent_id: String = "", connections: Array = []) -> void:
	if not _objects.has(id):
		return
	var d := _objects[id] as Dictionary
	d["position"] = [pos.x, pos.y, pos.z]
	d["rotation_deg"] = rot_deg
	d["parent_instance_id"] = parent_id
	d["connections"] = connections.duplicate(true)
	if _object_nodes.has(id):
		var n := _object_nodes[id] as Node3D
		if is_instance_valid(n):
			n.position = pos
			n.rotation_degrees.y = rot_deg
	geometry_changed.emit()
	_emit_structure_mutation("environment.object.moved", {
		"object_id": id,
		"asset_id": str(d.get("asset_id", "")),
		"floor": int(d.get("floor", 0)),
		"position": [pos.x, pos.y, pos.z],
		"rotation_deg": rot_deg,
	})

func get_object_data(id: String) -> Dictionary:
	if not _objects.has(id):
		return {}
	return (_objects[id] as Dictionary).duplicate(true)

func get_placed_objects_on_floor(floor_idx: int) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for obj in _objects.values():
		var od := obj as Dictionary
		if int(od.get("floor", 0)) == floor_idx:
			var copy := od.duplicate(true)
			if catalog != null and catalog.has_method("get_item"):
				copy["meta"] = catalog.call("get_item", str(od.get("asset_id", "")))
			out.append(copy)
	return out

func _rebuild_object_node(obj_id: String) -> void:
	if _object_nodes.has(obj_id):
		var old_n: Node = _object_nodes[obj_id]
		if is_instance_valid(old_n):
			old_n.queue_free()
		_object_nodes.erase(obj_id)

	var od := _objects[obj_id] as Dictionary
	var floor_idx := int(od.get("floor", 0))
	var pos := _vec_from_arr(od.get("position", [0.0, 0.0, 0.0]))
	var rot_deg := float(od.get("rotation_deg", 0.0))
	var asset_id := str(od.get("asset_id", ""))

	var holder := Node3D.new()
	holder.name = obj_id
	holder.set_meta("object_id", obj_id)
	holder.set_meta("asset_id", asset_id)
	holder.position = pos
	holder.rotation_degrees.y = rot_deg

	var parent_root := _floor_1_root if floor_idx == 1 else _floor_0_root
	parent_root.add_child(holder)
	_object_nodes[obj_id] = holder

	var meta: Dictionary = {}
	if catalog != null and catalog.has_method("get_item"):
		meta = catalog.call("get_item", asset_id)

	var mpath := ModelLibrary.catalog_path(str(meta.get("model_path", "")))
	var loaded := false
	if mpath != "" and ResourceLoader.exists(mpath):
		var packed := load(mpath) as PackedScene
		if packed != null:
			var inst := packed.instantiate()
			holder.add_child(inst)
			loaded = true

	if not loaded:
		# Graceful fallback marker when asset is missing from catalog
		var miss := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.6, 0.6, 0.6)
		miss.mesh = bm
		miss.material_override = _missing_mat
		miss.position = Vector3(0.0, 0.3, 0.0)
		holder.add_child(miss)

	# Build multi-box collisions from metadata
	var cboxes: Array = meta.get("collision_boxes", [])
	if not cboxes.is_empty():
		var body := StaticBody3D.new()
		body.set_meta("object_id", obj_id)
		holder.add_child(body)
		for cb in cboxes:
			var cbd := cb as Dictionary
			var off_d: Dictionary = cbd.get("offset", {"x": 0.0, "y": 0.5, "z": 0.0})
			var sz_d: Dictionary = cbd.get("size", {"x": 0.8, "y": 1.0, "z": 0.8})
			var col := CollisionShape3D.new()
			var shape := BoxShape3D.new()
			shape.size = Vector3(float(sz_d.get("x", 0.5)), float(sz_d.get("y", 0.5)), float(sz_d.get("z", 0.5)))
			col.shape = shape
			col.position = Vector3(float(off_d.get("x", 0.0)), float(off_d.get("y", 0.25)), float(off_d.get("z", 0.0)))
			body.add_child(col)

	var aid_l := asset_id.to_lower()
	var cat_l := str(meta.get("category", "")).to_lower()
	if cat_l == "assentos" or aid_l.contains("chair") or aid_l.contains("armchair") or aid_l.contains("sofa") or aid_l.contains("bench"):
		var seat_kind := "sofa" if aid_l.contains("sofa") else ("armchair" if aid_l.contains("armchair") else ("bench" if aid_l.contains("bench") else "chair"))
		holder.add_to_group("mansion_seats")
		holder.set_meta("seat_info", {
			"id": obj_id,
			"kind": seat_kind,
			"local_seat_offset": Vector3(0.0, 0.16, 0.0),
			"local_approach_offset": Vector3(0.0, 0.0, -0.85) if seat_kind == "chair" else Vector3(0.0, 0.0, 0.85),
			"local_front": Vector3(0.0, 0.0, 1.0),
			"source": "builder",
		})

# --- SERIALIZATION ---

func export_layout_dict() -> Dictionary:
	var void_out: Array = []
	for zid in _void_zones.keys():
		var r := _void_zones[zid] as Rect2
		void_out.append({
			"id": zid,
			"x": r.position.x,
			"z": r.position.y,
			"w": r.size.x,
			"d": r.size.y,
		})
	return {
		"version": 1,
		"next_seq": _next_seq,
		"floors": {
			"0": {"elevation": BuilderConstants.FLOOR_0_ELEVATION, "ceiling": BuilderConstants.FLOOR_0_CEILING_HEIGHT},
			"1": {"elevation": BuilderConstants.FLOOR_1_ELEVATION, "ceiling": BuilderConstants.FLOOR_1_CEILING_HEIGHT},
		},
		"walls": _walls.values().duplicate(true),
		"stairs": _stairs.values().duplicate(true),
		"void_zones": void_out,
		"objects": _objects.values().duplicate(true),
		"rooms": _custom_rooms.values().duplicate(true),
		"auto_room_metadata": _auto_room_metadata.duplicate(true),
		"zone_options": SemanticZoneRegistryScript.ZONE_CATALOG,
		"surfaces": surface_layer.export_surfaces() if surface_layer != null else [],
		"pools": get_all_pools(),
	}

func import_layout_dict(data: Dictionary) -> Dictionary:
	_suppress_mutation_events = true
	clear_all()
	_next_seq = maxi(1, int(data.get("next_seq", 1)))
	var missing_assets: Array[String] = []
	var warnings: Array[String] = []
	var loaded_objects := 0

	for raw_r in data.get("rooms", []):
		if raw_r is Dictionary:
			var rd := raw_r as Dictionary
			var b := rd.get("bounds", {}) as Dictionary
			var rx := float(b.get("min_x", 0.0))
			var rz := float(b.get("min_z", 0.0))
			var rw := float(b.get("width_m", 2.0))
			var rd_m := float(b.get("depth_m", 2.0))
			register_room_zone(
				str(rd.get("id", "")),
				int(rd.get("floor", 0)),
				Rect2(rx, rz, rw, rd_m),
				str(rd.get("name", "Custom Room")),
				str(rd.get("category", "custom")),
				str(rd.get("zone_type", "")),
				str(rd.get("owner_channel_id", ""))
			)

	for raw_v in data.get("void_zones", []):
		var vd := raw_v as Dictionary
		var rect := Rect2(float(vd.get("x", 0.0)), float(vd.get("z", 0.0)), float(vd.get("w", 2.0)), float(vd.get("d", 2.0)))
		set_void_zone(str(vd.get("id", _gen_id("void"))), rect, true)

	for raw_w in data.get("walls", []):
		var wd := raw_w as Dictionary
		var s := _vec_from_arr(wd.get("start", [0.0, 0.0, 0.0]))
		var e := _vec_from_arr(wd.get("end", [1.0, 0.0, 0.0]))
		create_wall_data(
			str(wd.get("id", "")),
			int(wd.get("floor", 0)),
			s,
			e,
			float(wd.get("thickness", BuilderConstants.DEFAULT_WALL_THICKNESS)),
			wd.get("openings", [])
		)

	for raw_s in data.get("stairs", []):
		create_stair_data(raw_s as Dictionary)

	for raw_o in data.get("objects", []):
		var od := raw_o as Dictionary
		var aid := str(od.get("asset_id", ""))
		if catalog != null and catalog.has_method("has_item") and not catalog.call("has_item", aid):
			if not missing_assets.has(aid):
				missing_assets.append(aid)
			warnings.append("Missing catalog asset '%s' (placed placeholder)" % aid)
		place_object_data(od)
		loaded_objects += 1

	if surface_layer != null and data.has("surfaces"):
		surface_layer.import_surfaces(data.get("surfaces", []))

	# Pools: a layout saved before ENV-POOL has no "pools" key and keeps the default
	# (mansion) pool; a layout with the key, even empty, is the user's own.
	var pool_list: Array = data.get("pools", []) if data.has("pools") else _default_pools
	for raw_p in pool_list:
		if raw_p is Dictionary:
			set_pool_data(str((raw_p as Dictionary).get("id", "")), raw_p as Dictionary)
	pools_initialized = true
	if data.has("auto_room_metadata") and data["auto_room_metadata"] is Dictionary:
		_auto_room_metadata = (data["auto_room_metadata"] as Dictionary).duplicate(true)

	_refresh_detected_rooms(BuilderConstants.FLOOR_0_INDEX)
	_refresh_detected_rooms(BuilderConstants.FLOOR_1_INDEX)
	for rid in _auto_room_metadata.keys():
		if _auto_rooms.has(rid):
			var meta_d := _auto_room_metadata[rid] as Dictionary
			_apply_room_metadata_to_entry(_auto_rooms[rid] as Dictionary, str(meta_d.get("name", "")), str(meta_d.get("zone_type", "")), str(meta_d.get("owner_channel_id", "")))
	_suppress_mutation_events = false
	_emit_structure_mutation("environment.context.updated", {
		"action": "import_layout",
		"walls": _walls.size(),
		"stairs": _stairs.size(),
		"objects": loaded_objects,
	})

	return {
		"loaded_objects": loaded_objects,
		"missing_assets": missing_assets,
		"warnings": warnings,
	}


# --- POOLS (ENV-POOL) ---
# A pool is one integrated structure (PoolStructure) rebuilt from its data (PoolShape).
# Every change goes through set_pool_data(), which the undo commands also use.

## Registers the pools an environment starts with. Applied at once unless the
## Builder already has its pools (saved layout or an earlier environment load).
func seed_default_pools(pools: Array) -> void:
	_default_pools = pools.duplicate(true)
	if pools_initialized:
		return
	for p in _default_pools:
		set_pool_data(str((p as Dictionary).get("id", "")), p as Dictionary)
	pools_initialized = true

func create_pool_data(data: Dictionary) -> String:
	var d := data.duplicate(true)
	if str(d.get("id", "")) == "":
		d["id"] = _gen_id("pool")
	return set_pool_data(str(d["id"]), d)

## Creates, replaces or (empty data) removes a pool. Returns the pool id ("" removed).
func set_pool_data(id: String, data: Dictionary) -> String:
	_ensure_roots()
	var pool_id := id if id != "" else str(data.get("id", ""))
	if pool_id == "":
		pool_id = _gen_id("pool")
	if _pool_nodes.has(pool_id) and is_instance_valid(_pool_nodes[pool_id]):
		var old: Node = _pool_nodes[pool_id]
		old.get_parent().remove_child(old)
		old.queue_free()
	_pool_nodes.erase(pool_id)
	if data.is_empty() or PoolShape.cells_of(data).is_empty():
		var existed := _pools.has(pool_id)
		_pools.erase(pool_id)
		if existed:
			geometry_changed.emit()
			_emit_structure_mutation("environment.pool.removed", {"pool_id": pool_id})
		return ""
	var d := PoolShape.normalized(data)
	d["id"] = pool_id
	d["rects"] = PoolShape.rects_from_cells(PoolShape.cells_of(d))
	_pools[pool_id] = d
	var node := PoolStructure.new()
	_pools_root.add_child(node)
	node.setup(d)
	_pool_nodes[pool_id] = node
	_bump_seq_past(pool_id)
	geometry_changed.emit()
	_emit_structure_mutation("environment.pool.updated", {
		"pool_id": pool_id,
		"cells": PoolShape.cells_of(d).size(),
		"depth": float(d["depth"]),
		"stairs": (d["stairs"] as Array).size(),
	})
	return pool_id

func _bump_seq_past(id: String) -> void:
	var parts := id.split("_")
	if parts.size() >= 2 and parts[parts.size() - 1].is_valid_int():
		_next_seq = maxi(_next_seq, int(parts[parts.size() - 1]) + 1)

func remove_pool_by_id(id: String) -> Dictionary:
	if not _pools.has(id):
		return {}
	var removed: Dictionary = (_pools[id] as Dictionary).duplicate(true)
	set_pool_data(id, {})
	return removed

func get_pool_data(id: String) -> Dictionary:
	return (_pools[id] as Dictionary).duplicate(true) if _pools.has(id) else {}

func get_all_pools() -> Array:
	var out: Array = []
	var ids := _pools.keys()
	ids.sort()
	for id in ids:
		out.append((_pools[id] as Dictionary).duplicate(true))
	return out

func get_pool_node(id: String) -> PoolStructure:
	return _pool_nodes.get(id, null) as PoolStructure

## Pool whose cells (or coping, with `margin`) contain the point, or "".
func find_pool_at(world_pos: Vector3, margin: float = 0.0) -> String:
	var c := PoolShape.cell_of(world_pos.x, world_pos.z)
	for id in _pools.keys():
		var cells := PoolShape.cells_of(_pools[id])
		if cells.has(c):
			return str(id)
		if margin > 0.0:
			for k in cells.keys():
				if PoolShape.cell_rect(k as Vector2i).grow(margin).has_point(Vector2(world_pos.x, world_pos.z)):
					return str(id)
	return ""

## Holes the pools dig in the lot ground (EstateLotWorld asks for them).
func get_ground_cutouts() -> Array[Rect2]:
	var out: Array[Rect2] = []
	for d in _pools.values():
		out.append_array(PoolShape.ground_cutouts(d as Dictionary))
	return out

## What a pool may not overlap: buildings, Builder walls and objects on the ground,
## and other pools (except `ignore_pool_id`).
func get_pool_blockers(ignore_pool_id: String = "") -> Array:
	var out: Array = []
	for fp in WorldLevels.get_building_footprints():
		out.append(fp)
	for ab in get_wall_aabbs(0):
		out.append(Rect2(ab.position.x, ab.position.z, ab.size.x, ab.size.z))
	for o in get_placed_objects_on_floor(0):
		var od := o as Dictionary
		var pa: Array = od.get("position", [0.0, 0.0, 0.0])
		out.append(Rect2(float(pa[0]) - 0.4, float(pa[2]) - 0.4, 0.8, 0.8))
	for id in _pools.keys():
		if str(id) == ignore_pool_id:
			continue
		for r in PoolShape.ground_cutouts(_pools[id]):
			out.append(r)
	return out

## Validation for a pool edit: shape rules, obstacles and unlocked ground.
func validate_pool(data: Dictionary, ignore_pool_id: String = "") -> Dictionary:
	var res := PoolShape.validate(data, get_pool_blockers(ignore_pool_id))
	if not bool(res["ok"]):
		return res
	for r in PoolShape.ground_cutouts(data):
		if not EstateLotMap.is_rect_buildable(r):
			return {"ok": false, "reason": "A piscina precisa ficar em lotes desbloqueados."}
	return res

# --- SEMANTIC ROOMS & QUERY HELPERS ---

func get_all_stairs() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for s in _stairs.values():
		out.append((s as Dictionary).duplicate(true))
	return out

func get_all_objects() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for obj in _objects.values():
		var od := obj as Dictionary
		var copy := od.duplicate(true)
		if catalog != null and catalog.has_method("get_item"):
			copy["meta"] = catalog.call("get_item", str(od.get("asset_id", "")))
		out.append(copy)
	return out

func get_void_zones_array() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for zid in _void_zones.keys():
		var r := _void_zones[zid] as Rect2
		out.append({
			"id": str(zid),
			"x": r.position.x,
			"z": r.position.y,
			"width": r.size.x,
			"depth": r.size.y,
		})
	return out

static func get_zone_options() -> Array[Dictionary]:
	return SemanticZoneRegistryScript.ZONE_CATALOG.duplicate(true)


func get_custom_and_detected_rooms() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for r in _custom_rooms.values():
		out.append((r as Dictionary).duplicate(true))
	for ar in _auto_rooms.values():
		out.append((ar as Dictionary).duplicate(true))
	return out

## Ground area (XZ) of every room closed by walls the player built (VIS-DOF-01).
func get_detected_room_rects() -> Array[Rect2]:
	var out: Array[Rect2] = []
	for ar in _auto_rooms.values():
		var b: Dictionary = (ar as Dictionary).get("bounds", {})
		out.append(Rect2(float(b.get("min_x", 0.0)), float(b.get("min_z", 0.0)), float(b.get("width_m", 0.0)), float(b.get("depth_m", 0.0))))
	return out

func register_room_zone(
	room_id: String,
	floor_idx: int,
	rect_xz: Rect2,
	label: String = "",
	category: String = "custom",
	zone_type: String = "",
	owner_channel_id: String = ""
) -> String:
	var rid := room_id if room_id != "" else _gen_id("room")
	var elev := BuilderConstants.get_floor_elevation_at(floor_idx, Vector3(rect_xz.get_center().x, 0.0, rect_xz.get_center().y))
	var min_x := minf(rect_xz.position.x, rect_xz.position.x + rect_xz.size.x)
	var max_x := maxf(rect_xz.position.x, rect_xz.position.x + rect_xz.size.x)
	var min_z := minf(rect_xz.position.y, rect_xz.position.y + rect_xz.size.y)
	var max_z := maxf(rect_xz.position.y, rect_xz.position.y + rect_xz.size.y)
	var norm_rect := Rect2(min_x, min_z, max_x - min_x, max_z - min_z)
	var resolved_name := label if label != "" else rid
	var has_explicit_zt := SemanticZoneRegistryScript.is_valid_zone_type(zone_type)
	var resolved_zt := zone_type if has_explicit_zt else SemanticZoneRegistryScript.classify_zone_name(resolved_name, category)
	var resolved_ch := owner_channel_id if owner_channel_id != "" else SemanticZoneRegistryScript.extract_channel_hint(resolved_name)
	var building_id := SemanticZoneRegistryScript.detect_building_id(norm_rect, "builder", floor_idx)
	var entry := {
		"id": rid,
		"name": resolved_name,
		"floor": floor_idx,
		"category": category,
		"source": "builder",
		"building_id": building_id,
		"zone_type": resolved_zt,
		"zone_type_explicit": has_explicit_zt,
		"owner_channel_id": resolved_ch,
		"accessible": true,
		"bounds": {
			"min_x": min_x,
			"max_x": max_x,
			"min_z": min_z,
			"max_z": max_z,
			"width_m": max_x - min_x,
			"depth_m": max_z - min_z,
			"center": {"x": (min_x + max_x) * 0.5, "y": elev, "z": (min_z + max_z) * 0.5},
		},
	}
	_custom_rooms[rid] = entry
	geometry_changed.emit()
	_emit_structure_mutation("environment.room.created", {
		"room_id": rid,
		"name": entry["name"],
		"floor": floor_idx,
		"source": "builder",
		"zone_type": resolved_zt,
		"owner_channel_id": resolved_ch,
		"building_id": building_id,
		"bounds": entry["bounds"],
	})
	return rid


func set_room_zone_metadata(room_id: String, label: String = "", zone_type: String = "", owner_channel_id: String = "") -> bool:
	var target_entry: Dictionary = {}
	var is_auto := false
	if _custom_rooms.has(room_id):
		target_entry = _custom_rooms[room_id] as Dictionary
	elif _auto_rooms.has(room_id):
		target_entry = _auto_rooms[room_id] as Dictionary
		is_auto = true
	else:
		return false

	_apply_room_metadata_to_entry(target_entry, label, zone_type, owner_channel_id)
	if is_auto:
		_auto_room_metadata[room_id] = {
			"name": str(target_entry.get("name", "")),
			"zone_type": str(target_entry.get("zone_type", "")),
			"owner_channel_id": str(target_entry.get("owner_channel_id", "")),
			"zone_type_explicit": bool(target_entry.get("zone_type_explicit", false)),
		}
	geometry_changed.emit()
	_emit_structure_mutation("environment.room.updated", {
		"room_id": room_id,
		"name": str(target_entry.get("name", room_id)),
		"floor": int(target_entry.get("floor", 0)),
		"zone_type": str(target_entry.get("zone_type", "")),
		"owner_channel_id": str(target_entry.get("owner_channel_id", "")),
		"source": "builder",
	})
	return true


func _apply_room_metadata_to_entry(entry: Dictionary, label: String, zone_type: String, owner_channel_id: String) -> void:
	if label != "":
		entry["name"] = label
	if zone_type != "" and SemanticZoneRegistryScript.is_valid_zone_type(zone_type):
		entry["zone_type"] = zone_type
		entry["zone_type_explicit"] = true
	elif label != "" and not bool(entry.get("zone_type_explicit", false)):
		entry["zone_type"] = SemanticZoneRegistryScript.classify_zone_name(label, str(entry.get("category", "custom")))

	if owner_channel_id != "":
		entry["owner_channel_id"] = owner_channel_id
	elif label != "" and str(entry.get("owner_channel_id", "")) == "":
		var hint := SemanticZoneRegistryScript.extract_channel_hint(label)
		if hint != "":
			entry["owner_channel_id"] = hint

func remove_room_zone(room_id: String) -> Dictionary:
	if not _custom_rooms.has(room_id):
		return {}
	var removed := (_custom_rooms[room_id] as Dictionary).duplicate(true)
	_custom_rooms.erase(room_id)
	geometry_changed.emit()
	_emit_structure_mutation("environment.room.removed", {
		"room_id": room_id,
		"name": removed.get("name", room_id),
		"floor": int(removed.get("floor", 0)),
		"source": "builder",
	})
	return removed

func _emit_structure_mutation(event_type: String, payload: Dictionary) -> void:
	if _suppress_mutation_events:
		return
	structure_mutated.emit(event_type, payload)

func _refresh_detected_rooms(floor_idx: int) -> void:
	var floor_walls := get_all_walls(floor_idx)
	var prev_ids: Array[String] = []
	for k in _auto_rooms.keys():
		var rd := _auto_rooms[k] as Dictionary
		if int(rd.get("floor", -1)) == floor_idx:
			prev_ids.append(str(k))

	var next_rooms := _detect_enclosed_rooms_on_floor(floor_idx, floor_walls)
	var next_map: Dictionary = {}
	for r in next_rooms:
		next_map[str(r["id"])] = r

	for old_id in prev_ids:
		if not next_map.has(old_id):
			var removed := _auto_rooms[old_id] as Dictionary
			_auto_rooms.erase(old_id)
			_emit_structure_mutation("environment.room.removed", {
				"room_id": old_id,
				"name": removed.get("name", old_id),
				"floor": floor_idx,
				"source": "builder",
			})

	for new_id in next_map.keys():
		var next_entry := next_map[new_id] as Dictionary
		if _auto_room_metadata.has(new_id):
			var meta_d := _auto_room_metadata[new_id] as Dictionary
			_apply_room_metadata_to_entry(
				next_entry,
				str(meta_d.get("name", "")),
				str(meta_d.get("zone_type", "")) if bool(meta_d.get("zone_type_explicit", false)) else "",
				str(meta_d.get("owner_channel_id", ""))
			)
			next_entry["zone_type_explicit"] = bool(meta_d.get("zone_type_explicit", false))
		if not _auto_rooms.has(new_id):
			_auto_rooms[new_id] = next_entry
			_emit_structure_mutation("environment.room.created", {
				"room_id": str(new_id),
				"name": next_entry.get("name", str(new_id)),
				"floor": floor_idx,
				"source": "builder",
				"zone_type": str(next_entry.get("zone_type", "")),
				"owner_channel_id": str(next_entry.get("owner_channel_id", "")),
				"building_id": str(next_entry.get("building_id", "")),
				"bounds": next_entry["bounds"],
			})
		else:
			_auto_rooms[new_id] = next_entry

func _detect_enclosed_rooms_on_floor(floor_idx: int, floor_walls: Array[Dictionary]) -> Array[Dictionary]:
	if floor_walls.size() < 4:
		return []
	# Compact 0.5m grid spanning [-24, 24] -> 96x96 cells
	const GRID_N := 96
	const CELL_M := 0.5
	const ORIGIN := -24.0
	var h_block: Dictionary = {} # Vector2i(gx, gz) blocks movement between gz-1 and gz
	var v_block: Dictionary = {} # Vector2i(gx, gz) blocks movement between gx-1 and gx
	var door_segments: Array[Dictionary] = []

	for wd in floor_walls:
		var s := _vec_from_arr(wd["start"])
		var e := _vec_from_arr(wd["end"])
		var openings: Array = wd.get("openings", [])
		var has_door := false
		for op in openings:
			var od := op as Dictionary
			if str(od.get("kind", "door")) != "window":
				has_door = true
				break
		if absf(s.z - e.z) <= 0.15:
			var gz := clampi(roundi((s.z - ORIGIN) / CELL_M), 0, GRID_N)
			var gx0 := clampi(roundi((minf(s.x, e.x) - ORIGIN) / CELL_M), 0, GRID_N - 1)
			var gx1 := clampi(roundi((maxf(s.x, e.x) - ORIGIN) / CELL_M) - 1, 0, GRID_N - 1)
			for gx in range(gx0, gx1 + 1):
				h_block[Vector2i(gx, gz)] = true
			if has_door:
				door_segments.append({"min_x": minf(s.x, e.x), "max_x": maxf(s.x, e.x), "min_z": s.z - 0.6, "max_z": s.z + 0.6})
		elif absf(s.x - e.x) <= 0.15:
			var gx := clampi(roundi((s.x - ORIGIN) / CELL_M), 0, GRID_N)
			var gz0 := clampi(roundi((minf(s.z, e.z) - ORIGIN) / CELL_M), 0, GRID_N - 1)
			var gz1 := clampi(roundi((maxf(s.z, e.z) - ORIGIN) / CELL_M) - 1, 0, GRID_N - 1)
			for gz in range(gz0, gz1 + 1):
				v_block[Vector2i(gx, gz)] = true
			if has_door:
				door_segments.append({"min_x": s.x - 0.6, "max_x": s.x + 0.6, "min_z": minf(s.z, e.z), "max_z": maxf(s.z, e.z)})

	# Flood fill exterior from all border cells
	var visited := PackedByteArray()
	visited.resize(GRID_N * GRID_N)
	var queue: Array[int] = []
	for i in range(GRID_N):
		for border_cell in [i, (GRID_N - 1) * GRID_N + i, i * GRID_N, i * GRID_N + (GRID_N - 1)]:
			if visited[border_cell] == 0:
				visited[border_cell] = 1
				queue.append(border_cell)

	var head := 0
	while head < queue.size():
		var idx := queue[head]
		head += 1
		var gx := idx % GRID_N
		var gz := idx / GRID_N
		if gx + 1 < GRID_N and not v_block.has(Vector2i(gx + 1, gz)):
			var n := gz * GRID_N + (gx + 1)
			if visited[n] == 0:
				visited[n] = 1
				queue.append(n)
		if gx - 1 >= 0 and not v_block.has(Vector2i(gx, gz)):
			var n := gz * GRID_N + (gx - 1)
			if visited[n] == 0:
				visited[n] = 1
				queue.append(n)
		if gz + 1 < GRID_N and not h_block.has(Vector2i(gx, gz + 1)):
			var n := (gz + 1) * GRID_N + gx
			if visited[n] == 0:
				visited[n] = 1
				queue.append(n)
		if gz - 1 >= 0 and not h_block.has(Vector2i(gx, gz)):
			var n := (gz - 1) * GRID_N + gx
			if visited[n] == 0:
				visited[n] = 1
				queue.append(n)

	var out: Array[Dictionary] = []
	var elev := BuilderConstants.get_floor_elevation(floor_idx)
	for gz_start in range(1, GRID_N - 1):
		for gx_start in range(1, GRID_N - 1):
			var start_idx := gz_start * GRID_N + gx_start
			if visited[start_idx] != 0:
				continue
			visited[start_idx] = 2
			var comp_q: Array[int] = [start_idx]
			var c_head := 0
			var min_gx := gx_start
			var max_gx := gx_start
			var min_gz := gz_start
			var max_gz := gz_start
			var cell_count := 0
			while c_head < comp_q.size():
				var cur := comp_q[c_head]
				c_head += 1
				cell_count += 1
				var cgx := cur % GRID_N
				var cgz := cur / GRID_N
				min_gx = mini(min_gx, cgx)
				max_gx = maxi(max_gx, cgx)
				min_gz = mini(min_gz, cgz)
				max_gz = maxi(max_gz, cgz)
				if cgx + 1 < GRID_N and not v_block.has(Vector2i(cgx + 1, cgz)):
					var cn := cgz * GRID_N + (cgx + 1)
					if visited[cn] == 0:
						visited[cn] = 2
						comp_q.append(cn)
				if cgx - 1 >= 0 and not v_block.has(Vector2i(cgx, cgz)):
					var cn := cgz * GRID_N + (cgx - 1)
					if visited[cn] == 0:
						visited[cn] = 2
						comp_q.append(cn)
				if cgz + 1 < GRID_N and not h_block.has(Vector2i(cgx, cgz + 1)):
					var cn := (cgz + 1) * GRID_N + cgx
					if visited[cn] == 0:
						visited[cn] = 2
						comp_q.append(cn)
				if cgz - 1 >= 0 and not h_block.has(Vector2i(cgx, cgz)):
					var cn := (cgz - 1) * GRID_N + cgx
					if visited[cn] == 0:
						visited[cn] = 2
						comp_q.append(cn)

			if cell_count < 8:
				continue
			var min_x := ORIGIN + float(min_gx) * CELL_M
			var max_x := ORIGIN + float(max_gx + 1) * CELL_M
			var min_z := ORIGIN + float(min_gz) * CELL_M
			var max_z := ORIGIN + float(max_gz + 1) * CELL_M
			var has_access := false
			for ds in door_segments:
				if float(ds["max_x"]) >= min_x - 0.1 and float(ds["min_x"]) <= max_x + 0.1 and float(ds["max_z"]) >= min_z - 0.1 and float(ds["min_z"]) <= max_z + 0.1:
					has_access = true
					break
			var rid := "builder_room_p%d_%d_%d_%d_%d" % [floor_idx, roundi(min_x * 2.0), roundi(min_z * 2.0), roundi(max_x * 2.0), roundi(max_z * 2.0)]
			var rname := "Sala Construída (%d)" % (out.size() + 1)
			var rect_xz := Rect2(min_x, min_z, max_x - min_x, max_z - min_z)
			out.append({
				"id": rid,
				"name": rname,
				"floor": floor_idx,
				"category": "builder",
				"source": "builder",
				"building_id": SemanticZoneRegistryScript.detect_building_id(rect_xz, "builder", floor_idx),
				"zone_type": SemanticZoneRegistryScript.classify_zone_name(rname, "builder"),
				"zone_type_explicit": false,
				"owner_channel_id": SemanticZoneRegistryScript.extract_channel_hint(rname),
				"accessible": has_access,
				"bounds": {
					"min_x": min_x,
					"max_x": max_x,
					"min_z": min_z,
					"max_z": max_z,
					"width_m": max_x - min_x,
					"depth_m": max_z - min_z,
					"center": {"x": (min_x + max_x) * 0.5, "y": elev, "z": (min_z + max_z) * 0.5},
				},
			})
	return out
