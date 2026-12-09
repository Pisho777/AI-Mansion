class_name SurfaceAutotiler
extends RefCounted

## Grid occupancy and 8-direction neighborhood autotiler for modular surfaces.
## Logical base grid: 0.50 m x 0.50 m. Supports arbitrary multi-cell tile sizes
## (e.g. 1x1 m = 2x2 cells, 2x2 m = 4x4 cells) and localized dirty updates.

const GRID_STEP := 0.50

enum NeighborBit {
	N  = 1,
	E  = 2,
	S  = 4,
	W  = 8,
	NE = 16,
	SE = 32,
	SW = 64,
	NW = 128,
}

static func world_to_grid(world_pos: Vector3) -> Vector2i:
	return Vector2i(
		int(round(world_pos.x / GRID_STEP)),
		int(round(world_pos.z / GRID_STEP))
	)

static func grid_to_world(cell: Vector2i, span: Vector2i, floor_elev: float) -> Vector3:
	# Center the tile cleanly on its occupied grid cells
	var cx := (float(cell.x) + float(span.x - 1) * 0.5) * GRID_STEP
	var cz := (float(cell.y) + float(span.y - 1) * 0.5) * GRID_STEP
	return Vector3(cx, floor_elev, cz)

static func get_occupied_cells(origin_cell: Vector2i, span: Vector2i) -> Array[Vector2i]:
	var cells: Array[Vector2i] = []
	for dx in range(span.x):
		for dz in range(span.y):
			cells.append(Vector2i(origin_cell.x + dx, origin_cell.y + dz))
	return cells

static func can_place(
	occupancy: Dictionary,
	floor_idx: int,
	origin_cell: Vector2i,
	span: Vector2i,
	ignore_tile_id: String = ""
) -> Dictionary:
	for c in get_occupied_cells(origin_cell, span):
		var key := _cell_key(floor_idx, c)
		if occupancy.has(key):
			var existing_id := str(occupancy[key])
			if existing_id != ignore_tile_id:
				return {"ok": false, "reason": "Célula já ocupada por outro piso", "conflict_id": existing_id}
	return {"ok": true, "reason": "Posição válida"}

static func _cell_key(floor_idx: int, cell: Vector2i) -> String:
	return "%d:%d,%d" % [floor_idx, cell.x, cell.y]

static func collect_affected_tile_ids(
	occupancy: Dictionary,
	tiles: Dictionary,
	floor_idx: int,
	origin_cell: Vector2i,
	span: Vector2i
) -> Array[String]:
	## Returns ONLY the tile(s) at origin_cell and their immediate 8-direction neighbors,
	## ensuring distant tiles are never unnecessarily rebuilt.
	var affected: Array[String] = []
	for dx in range(-1, span.x + 1):
		for dz in range(-1, span.y + 1):
			var k := _cell_key(floor_idx, Vector2i(origin_cell.x + dx, origin_cell.y + dz))
			if occupancy.has(k):
				var tid := str(occupancy[k])
				if tiles.has(tid) and not affected.has(tid):
					affected.append(tid)
	return affected

static func resolve_tile_variant(
	tile_id: String,
	tiles: Dictionary,
	occupancy: Dictionary,
	catalog: SurfaceCatalog
) -> Dictionary:
	## Computes 8-direction neighborhood mask (same family + compatible transitions)
	## and selects the appropriate visual variant & Y rotation.
	var td := tiles[tile_id] as Dictionary
	var floor_idx := int(td.get("floor", 0))
	var cell := td["cell"] as Vector2i
	var span := td["span"] as Vector2i
	var family_id := str(td["family_id"])
	var cfg := catalog.get_family(family_id)
	var manual_rot := float(td.get("rotation_deg", 0.0))

	var same_mask := 0
	var has_transition := false

	# Check 4 cardinal edges just outside this tile's span
	var checks := {
		NeighborBit.N:  Vector2i(cell.x, cell.y - 1),
		NeighborBit.S:  Vector2i(cell.x, cell.y + span.y),
		NeighborBit.W:  Vector2i(cell.x - 1, cell.y),
		NeighborBit.E:  Vector2i(cell.x + span.x, cell.y),
		NeighborBit.NE: Vector2i(cell.x + span.x, cell.y - 1),
		NeighborBit.SE: Vector2i(cell.x + span.x, cell.y + span.y),
		NeighborBit.SW: Vector2i(cell.x - 1, cell.y + span.y),
		NeighborBit.NW: Vector2i(cell.x - 1, cell.y - 1),
	}

	for bit in checks.keys():
		var nc: Vector2i = checks[bit]
		var nk := _cell_key(floor_idx, nc)
		if not occupancy.has(nk):
			continue
		var nid := str(occupancy[nk])
		if nid == tile_id or not tiles.has(nid):
			continue
		var other_fid := str((tiles[nid] as Dictionary)["family_id"])
		if other_fid == family_id:
			same_mask |= int(bit)
		elif cfg != null and cfg.is_compatible_with(other_fid):
			same_mask |= int(bit)
			if int(bit) in [NeighborBit.N, NeighborBit.E, NeighborBit.S, NeighborBit.W]:
				has_transition = true

	var n := (same_mask & NeighborBit.N) != 0
	var e := (same_mask & NeighborBit.E) != 0
	var s := (same_mask & NeighborBit.S) != 0
	var w := (same_mask & NeighborBit.W) != 0
	var ne := (same_mask & NeighborBit.NE) != 0
	var se := (same_mask & NeighborBit.SE) != 0
	var sw := (same_mask & NeighborBit.SW) != 0
	var nw := (same_mask & NeighborBit.NW) != 0

	var card_count := int(n) + int(e) + int(s) + int(w)
	var variant := "center"
	var auto_rot := 0.0

	if card_count == 0:
		variant = "end_cap"
		auto_rot = manual_rot
	elif card_count == 1:
		variant = "end_cap"
		if n: auto_rot = 0.0
		elif e: auto_rot = -90.0
		elif s: auto_rot = 180.0
		else: auto_rot = 90.0
	elif card_count == 2:
		if (n and s) or (e and w):
			variant = "edge_straight"
			auto_rot = 0.0 if (n and s) else 90.0
		else:
			variant = "corner_outer"
			if s and e: auto_rot = 0.0
			elif s and w: auto_rot = -90.0
			elif n and w: auto_rot = 180.0
			else: auto_rot = 90.0 # n and e
	elif card_count == 3:
		variant = "edge_straight"
		if not n: auto_rot = 0.0
		elif not e: auto_rot = -90.0
		elif not s: auto_rot = 180.0
		else: auto_rot = 90.0
	else:
		# All 4 cardinals connected -> check diagonals for inner corner
		if not ne:
			variant = "corner_inner"; auto_rot = 0.0
		elif not se:
			variant = "corner_inner"; auto_rot = -90.0
		elif not sw:
			variant = "corner_inner"; auto_rot = 180.0
		elif not nw:
			variant = "corner_inner"; auto_rot = 90.0
		else:
			variant = "transition" if has_transition else "center"
			auto_rot = manual_rot

	return {
		"variant": variant,
		"auto_rotation_deg": auto_rot,
		"mask": same_mask,
		"has_transition": has_transition,
	}
