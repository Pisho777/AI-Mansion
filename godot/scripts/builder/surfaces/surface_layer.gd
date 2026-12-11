class_name SurfaceLayer
extends Node3D

## Visual modular finish layer for AI MANSION Builder (Phase 1: Surfaces).
## Renders modular floor tiles at floor_elevation + 0.015 (preventing Z-fighting
## and leaving the underlying walkable terrain/collision continuous).

signal surfaces_changed

const SURFACE_Y_OFFSET := 0.015

var catalog: SurfaceCatalog

var _tiles: Dictionary = {}        # tile_id -> Dictionary
var _occupancy: Dictionary = {}    # "floor:gx,gz" -> tile_id
var _tile_nodes: Dictionary = {}   # tile_id -> Node3D
var _floor_0_group: Node3D
var _floor_1_group: Node3D
var _next_seq: int = 1
var _trim_mat: StandardMaterial3D

func _ready() -> void:
	_ensure_groups()

func _ensure_groups() -> void:
	if _floor_0_group != null:
		return
	_floor_0_group = Node3D.new()
	_floor_0_group.name = "Surfaces_Floor0"
	add_child(_floor_0_group)

	_floor_1_group = Node3D.new()
	_floor_1_group.name = "Surfaces_Floor1"
	add_child(_floor_1_group)

	_trim_mat = StandardMaterial3D.new()
	_trim_mat.albedo_color = Color(0.86, 0.78, 0.62, 0.92)
	_trim_mat.roughness = 0.7

func clear_all() -> void:
	_ensure_groups()
	for n in _tile_nodes.values():
		if is_instance_valid(n):
			n.queue_free()
	_tiles.clear()
	_occupancy.clear()
	_tile_nodes.clear()
	surfaces_changed.emit()

func apply_floor_visibility(view_mode: int) -> void:
	_ensure_groups()
	_floor_0_group.visible = (view_mode == BuilderConstants.FloorViewMode.FLOOR_0_ONLY or view_mode == BuilderConstants.FloorViewMode.OVERVIEW)
	_floor_1_group.visible = (view_mode == BuilderConstants.FloorViewMode.FLOOR_1_ONLY or view_mode == BuilderConstants.FloorViewMode.OVERVIEW)

func _gen_id() -> String:
	var id := "surf_%d" % _next_seq
	_next_seq += 1
	return id

func can_place_at(family_id: String, floor_idx: int, world_pos: Vector3) -> Dictionary:
	if catalog == null or not catalog.has_family(family_id):
		return {"ok": false, "reason": "Família de piso desconhecida"}
	var cfg := catalog.get_family(family_id)
	if not cfg.supports_floor(floor_idx):
		return {"ok": false, "reason": "Piso não permitido neste pavimento"}
	var span := cfg.get_grid_span(SurfaceAutotiler.GRID_STEP)
	var cell := SurfaceAutotiler.world_to_grid(world_pos)
	var chk := SurfaceAutotiler.can_place(_occupancy, floor_idx, cell, span)
	chk["cell"] = cell
	chk["span"] = span
	return chk

func place_tile(family_id: String, floor_idx: int, cell: Vector2i, rotation_deg: float = 0.0, forced_id: String = "") -> String:
	_ensure_groups()
	if catalog == null or not catalog.has_family(family_id):
		return ""
	var cfg := catalog.get_family(family_id)
	var span := cfg.get_grid_span(SurfaceAutotiler.GRID_STEP)
	var chk := SurfaceAutotiler.can_place(_occupancy, floor_idx, cell, span)
	if not chk.get("ok", false):
		return ""

	var tile_id := forced_id if forced_id != "" else _gen_id()
	var td := {
		"id": tile_id,
		"family_id": family_id,
		"floor": floor_idx,
		"cell": cell,
		"span": span,
		"rotation_deg": rotation_deg,
		"variant": "center",
		"auto_rotation_deg": rotation_deg,
	}
	_tiles[tile_id] = td
	for c in SurfaceAutotiler.get_occupied_cells(cell, span):
		_occupancy["%d:%d,%d" % [floor_idx, c.x, c.y]] = tile_id

	var affected := SurfaceAutotiler.collect_affected_tile_ids(_occupancy, _tiles, floor_idx, cell, span)
	_refresh_tiles(affected)
	surfaces_changed.emit()
	return tile_id

func remove_tile_at(floor_idx: int, world_pos: Vector3) -> Dictionary:
	var cell := SurfaceAutotiler.world_to_grid(world_pos)
	var key := "%d:%d,%d" % [floor_idx, cell.x, cell.y]
	if not _occupancy.has(key):
		return {}
	return remove_tile_by_id(str(_occupancy[key]))

func remove_tile_by_id(tile_id: String) -> Dictionary:
	if not _tiles.has(tile_id):
		return {}
	var removed := (_tiles[tile_id] as Dictionary).duplicate(true)
	var floor_idx := int(removed["floor"])
	var cell := removed["cell"] as Vector2i
	var span := removed["span"] as Vector2i

	for c in SurfaceAutotiler.get_occupied_cells(cell, span):
		_occupancy.erase("%d:%d,%d" % [floor_idx, c.x, c.y])
	_tiles.erase(tile_id)
	if _tile_nodes.has(tile_id):
		var n: Node = _tile_nodes[tile_id]
		if is_instance_valid(n):
			n.queue_free()
		_tile_nodes.erase(tile_id)

	var affected := SurfaceAutotiler.collect_affected_tile_ids(_occupancy, _tiles, floor_idx, cell, span)
	_refresh_tiles(affected)
	surfaces_changed.emit()
	return removed

func get_tile_data(tile_id: String) -> Dictionary:
	if not _tiles.has(tile_id):
		return {}
	return (_tiles[tile_id] as Dictionary).duplicate(true)

func get_tile_count() -> int:
	return _tiles.size()

func get_surface_at(world_pos: Vector3, floor_idx: int) -> Dictionary:
	## Semantic environment query API (for future agent/world awareness).
	var cell := SurfaceAutotiler.world_to_grid(world_pos)
	var key := "%d:%d,%d" % [floor_idx, cell.x, cell.y]
	if not _occupancy.has(key):
		return {"found": false, "walkable": true}
	var tid := str(_occupancy[key])
	var td := _tiles[tid] as Dictionary
	var cfg := catalog.get_family(str(td["family_id"])) if catalog != null else null
	return {
		"found": true,
		"tile_id": tid,
		"family_id": str(td["family_id"]),
		"category": cfg.category if cfg != null else "",
		"tile_size": cfg.tile_size_meters if cfg != null else Vector2.ONE,
		"variant": str(td["variant"]),
		"cell": cell,
		"walkable": true,
	}

## Ground-floor tiles as world rectangles, for GroundCoverMask (VIS-B): grass is
## kept off every non-grass surface the player places.
func get_ground_tiles() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for tid in _tiles.keys():
		var td := _tiles[tid] as Dictionary
		if int(td["floor"]) != 0:
			continue
		var span := td["span"] as Vector2i
		var c := SurfaceAutotiler.grid_to_world(td["cell"] as Vector2i, span, 0.0)
		var size := Vector2(span) * SurfaceAutotiler.GRID_STEP
		out.append({"family_id": str(td["family_id"]), "rect": Rect2(Vector2(c.x, c.z) - size * 0.5, size)})
	return out

func _refresh_tiles(tile_ids: Array[String]) -> void:
	for tid in tile_ids:
		if not _tiles.has(tid):
			continue
		var res := SurfaceAutotiler.resolve_tile_variant(tid, _tiles, _occupancy, catalog)
		var td := _tiles[tid] as Dictionary
		td["variant"] = res["variant"]
		td["auto_rotation_deg"] = res["auto_rotation_deg"]
		_rebuild_tile_node(tid)

func _rebuild_tile_node(tile_id: String) -> void:
	if _tile_nodes.has(tile_id):
		var old_n: Node = _tile_nodes[tile_id]
		if is_instance_valid(old_n):
			old_n.queue_free()
		_tile_nodes.erase(tile_id)

	var td := _tiles[tile_id] as Dictionary
	var cfg := catalog.get_family(str(td["family_id"])) if catalog != null else null
	if cfg == null:
		return

	var floor_idx := int(td["floor"])
	var cell := td["cell"] as Vector2i
	var span := td["span"] as Vector2i
	var variant := str(td["variant"])
	var holder := Node3D.new()
	holder.name = tile_id
	holder.position = SurfaceAutotiler.grid_to_world(cell, span, 0.0)
	holder.position.y = BuilderConstants.get_floor_elevation_at(floor_idx, holder.position) + SURFACE_Y_OFFSET + float(cfg.layer_index) * 0.002
	holder.rotation_degrees.y = float(td["auto_rotation_deg"])

	var parent_grp := _floor_1_group if floor_idx == 1 else _floor_0_group
	parent_grp.add_child(holder)
	_tile_nodes[tile_id] = holder

	var packed := cfg.get_variant_scene(variant)
	if packed == null:
		packed = cfg.get_variant_scene("center")

	if packed != null:
		var inst := packed.instantiate()
		holder.add_child(inst)
		return

	# Clean UV-mapped fallback mesh using external cfg.material_resource (no hardcoded textures!)
	var w := cfg.tile_size_meters.x
	var d := cfg.tile_size_meters.y
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(w, 0.012, d)
	mi.mesh = bm
	if cfg.material_resource != null:
		mi.material_override = cfg.material_resource
	holder.add_child(mi)

	# Subtle border/corner visual cue for variants awaiting custom Blender .glb
	if variant in ["edge_straight", "corner_outer", "end_cap"]:
		var rim := MeshInstance3D.new()
		var rbm := BoxMesh.new()
		rbm.size = Vector3(w, 0.016, 0.06)
		rim.mesh = rbm
		rim.material_override = _trim_mat
		rim.position = Vector3(0.0, 0.004, -d * 0.5 + 0.03)
		holder.add_child(rim)
	if variant == "corner_outer":
		var rim2 := MeshInstance3D.new()
		var rbm2 := BoxMesh.new()
		rbm2.size = Vector3(0.06, 0.016, d)
		rim2.mesh = rbm2
		rim2.material_override = _trim_mat
		rim2.position = Vector3(-w * 0.5 + 0.03, 0.004, 0.0)
		holder.add_child(rim2)

# --- PERSISTENCE ---

func export_surfaces() -> Array:
	var out: Array = []
	for td in _tiles.values():
		var d := td as Dictionary
		var c := d["cell"] as Vector2i
		out.append({
			"id": str(d["id"]),
			"family_id": str(d["family_id"]),
			"floor": int(d["floor"]),
			"gx": c.x,
			"gz": c.y,
			"rotation_deg": float(d["rotation_deg"]),
		})
	return out

func import_surfaces(arr: Array) -> Dictionary:
	clear_all()
	var loaded := 0
	var missing_families: Array[String] = []
	for raw in arr:
		var d := raw as Dictionary
		var fid := str(d.get("family_id", ""))
		if catalog == null or not catalog.has_family(fid):
			if not missing_families.has(fid):
				missing_families.append(fid)
			continue
		var cell := Vector2i(int(d.get("gx", 0)), int(d.get("gz", 0)))
		var tid := place_tile(fid, int(d.get("floor", 0)), cell, float(d.get("rotation_deg", 0.0)), str(d.get("id", "")))
		if tid != "":
			loaded += 1
	return {"loaded": loaded, "missing_families": missing_families}
