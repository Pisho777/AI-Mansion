class_name TerrainProperty
extends RefCounted

## Logical model of the entire AI MANSION expandable property.
## Manages Regions, TerrainChunks, BuildableAreas, expansion connections,
## controlled auto-leveling, experimental structure placement, and serialization.

const SCHEMA_VERSION: int = 1
const CARDINAL_SIDES := {
	"north": Vector2i(0, -1),
	"south": Vector2i(0, 1),
	"east": Vector2i(1, 0),
	"west": Vector2i(-1, 0),
}

var regions: Dictionary = {}  # id -> TerrainRegion
var chunks: Dictionary = {}  # id -> TerrainChunk
var structures: Dictionary = {}  # id -> Dictionary
var _obstacles: Dictionary = {}  # id -> {"rect": Rect2, "reason": String}
var _next_structure_seq: int = 1


func setup_default_mvp_property() -> void:
	regions.clear()
	chunks.clear()
	structures.clear()
	_obstacles.clear()
	_next_structure_seq = 1

	# 1. Initial unlocked region (0, 0): X in [-8, 8], Z in [-8, 8]
	var r_center := TerrainRegion.new(
		"region_center",
		"Propriedade Inicial (Solar)",
		Vector2i(0, 0),
		Rect2(-8.0, -8.0, 16.0, 16.0),
		true,
		"estate_core",
		101
	)
	r_center.buildable_areas.append(BuildableArea.new(
		"area_center_lot",
		"region_center",
		"Lote do Jardim Leste",
		Rect2(1.5, 0.5, 5.0, 5.0)
	))
	regions[r_center.id] = r_center

	# 2. Adjacent locked region East (1, 0): X in [8, 24], Z in [-8, 8]
	var r_east := TerrainRegion.new(
		"region_east",
		"Bosque da Campina (Leste)",
		Vector2i(1, 0),
		Rect2(8.0, -8.0, 16.0, 16.0),
		false,
		"meadow_grove",
		202
	)
	r_east.buildable_areas.append(BuildableArea.new(
		"area_east_lot",
		"region_east",
		"Clareira da Campina",
		Rect2(12.0, -3.0, 6.0, 6.0)
	))
	regions[r_east.id] = r_east

	# 3. Adjacent locked region South (0, 1): X in [-8, 8], Z in [8, 24]
	var r_south := TerrainRegion.new(
		"region_south",
		"Terraço Rochoso (Sul)",
		Vector2i(0, 1),
		Rect2(-8.0, 8.0, 16.0, 16.0),
		false,
		"rocky_terrace",
		303
	)
	r_south.buildable_areas.append(BuildableArea.new(
		"area_south_lot",
		"region_south",
		"Platô do Mirante Sul",
		Rect2(-3.0, 13.0, 6.0, 5.0)
	))
	regions[r_south.id] = r_south

	for region in regions.values():
		_create_chunks_for_region(region)


## Adds the North (0, -1) and West (-1, 0) adjacent expansion regions without changing
## setup_default_mvp_property() (which test_terrain_mvp.gd expects to have 3 regions).
func add_adjacent_expansion_regions() -> void:
	var added: Array[TerrainRegion] = []
	if not regions.has("region_north"):
		var r_north := TerrainRegion.new(
			"region_north",
			"Bosque Norte (Norte)",
			Vector2i(0, -1),
			Rect2(-8.0, -24.0, 16.0, 16.0),
			false,
			"north_grove",
			404
		)
		r_north.buildable_areas.append(BuildableArea.new(
			"area_north_lot",
			"region_north",
			"Clareira do Bosque Norte",
			Rect2(-3.0, -19.0, 6.0, 6.0)
		))
		regions[r_north.id] = r_north
		added.append(r_north)
	if not regions.has("region_west"):
		var r_west := TerrainRegion.new(
			"region_west",
			"Pomar Oeste (Oeste)",
			Vector2i(-1, 0),
			Rect2(-24.0, -8.0, 16.0, 16.0),
			false,
			"west_orchard",
			505
		)
		r_west.buildable_areas.append(BuildableArea.new(
			"area_west_lot",
			"region_west",
			"Platô do Pomar Oeste",
			Rect2(-19.0, -3.0, 6.0, 6.0)
		))
		regions[r_west.id] = r_west
		added.append(r_west)
	for reg in added:
		_create_chunks_for_region(reg)


func setup_four_way_property() -> void:
	setup_default_mvp_property()
	add_adjacent_expansion_regions()


func _create_chunks_for_region(region: TerrainRegion) -> void:
	region.chunk_ids.clear()
	var cols := int(roundf(region.world_bounds.size.x / TerrainConstants.CHUNK_SIZE_METERS))
	var rows := int(roundf(region.world_bounds.size.y / TerrainConstants.CHUNK_SIZE_METERS))
	for cz in range(rows):
		for cx in range(cols):
			var c_coords := Vector2i(region.grid_coords.x * cols + cx, region.grid_coords.y * rows + cz)
			var c_bounds := Rect2(
				region.world_bounds.position.x + float(cx) * TerrainConstants.CHUNK_SIZE_METERS,
				region.world_bounds.position.y + float(cz) * TerrainConstants.CHUNK_SIZE_METERS,
				TerrainConstants.CHUNK_SIZE_METERS,
				TerrainConstants.CHUNK_SIZE_METERS
			)
			var cid := "%s_chunk_%d_%d" % [region.id, cx, cz]
			var chunk := TerrainChunk.new(cid, region.id, c_coords, c_bounds)
			_populate_chunk_natural_data(chunk)
			chunks[cid] = chunk
			region.chunk_ids.append(cid)


func _populate_chunk_natural_data(chunk: TerrainChunk) -> void:
	var n := chunk.vertex_count_x
	for vz in range(n):
		for vx in range(n):
			var wxz := chunk.vertex_world_xz(vx, vz)
			var h := sample_natural_height(wxz.x, wxz.y)
			var w := sample_natural_surface(wxz.x, wxz.y, h)
			var idx := chunk.vertex_index(vx, vz)
			chunk.base_heights[idx] = h
			chunk.current_heights[idx] = h
			chunk.surface_weights[idx] = w
	chunk.dirty = true


static func sample_natural_height(wx: float, wz: float) -> float:
	# Gentle rolling hills continuous across all region borders
	var hills := 0.28 * sin(wx * 0.22 + 0.4) * cos(wz * 0.20 - 0.3)
	hills += 0.16 * sin((wx + wz) * 0.31)
	hills += 0.08 * cos(wx * 0.55 - wz * 0.42)

	# Slight rise in rocky south terrace & gentle undulation in east grove
	if wz > 8.0:
		var south_t := clampf((wz - 8.0) / 10.0, 0.0, 1.0)
		hills += south_t * 0.32 * (0.5 + 0.5 * sin(wx * 0.35 + 1.1))

	# Keep the small mansion pad (-6.5..0.5, -6.5..0.5) naturally flat around Y = 0.05
	var mansion_center := Vector2(-3.0, -3.0)
	var dist_mansion := Vector2(wx, wz).distance_to(mansion_center)
	var mansion_blend := smoothstep(3.2, 6.2, dist_mansion)
	return lerpf(0.04, hills + 0.14, mansion_blend)


static func sample_natural_surface(wx: float, wz: float, height: float) -> Color:
	# R = grass, G = dirt/path, B = rock
	var grass := 1.0
	var dirt := 0.0
	var rock := 0.0

	# Winding dirt footpath from mansion (-1.5, 0.5) toward east & south
	var path_east_dist := absf(wz - (0.6 * sin(wx * 0.25) - 0.5))
	if wx > -2.0 and wx < 20.0 and path_east_dist < 1.35:
		dirt = maxf(dirt, smoothstep(1.35, 0.35, path_east_dist) * 0.85)

	var path_south_dist := absf(wx - (0.8 * sin(wz * 0.22) - 2.0))
	if wz > -1.0 and wz < 20.0 and path_south_dist < 1.35:
		dirt = maxf(dirt, smoothstep(1.35, 0.35, path_south_dist) * 0.85)

	# Rocky patches on higher elevation or south terrace
	if height > 0.34:
		rock = smoothstep(0.34, 0.56, height) * 0.85
	if wz > 9.5:
		var rocky_noise := 0.5 + 0.5 * sin(wx * 0.6 + wz * 0.45)
		rock = maxf(rock, rocky_noise * 0.48)

	grass = maxf(0.05, 1.0 - maxf(dirt, rock))
	var sum := grass + dirt + rock
	return Color(grass / sum, dirt / sum, rock / sum, 1.0)


func get_region(region_id: String) -> TerrainRegion:
	return regions.get(region_id, null) as TerrainRegion


func get_region_at(wx: float, wz: float) -> TerrainRegion:
	var pt := Vector2(wx, wz)
	for region in regions.values():
		var r := region as TerrainRegion
		if r.world_bounds.has_point(pt):
			return r
	return null


func get_unlocked_regions() -> Array[TerrainRegion]:
	var out: Array[TerrainRegion] = []
	for region in regions.values():
		var r := region as TerrainRegion
		if r.unlocked:
			out.append(r)
	return out


func register_obstacle(id: String, rect: Rect2, reason: String = "Obstáculo bloqueia a expansão deste lado.") -> void:
	_obstacles[id] = {"rect": rect, "reason": reason}


func unregister_obstacle(id: String) -> void:
	_obstacles.erase(id)


func clear_obstacles() -> void:
	_obstacles.clear()


func get_region_block_reason(region: TerrainRegion) -> String:
	if region == null:
		return "Região não encontrada."
	var inner := region.world_bounds.grow(-0.01)
	for obs_v in _obstacles.values():
		var obs := obs_v as Dictionary
		var obs_rect: Rect2 = obs["rect"]
		if obs_rect.intersects(inner):
			return str(obs.get("reason", "Obstáculo ocupa a região."))

	var unlocked_neighbors := 0
	var first_reason := ""
	var open_border := false
	for side_name in CARDINAL_SIDES.keys():
		var delta: Vector2i = CARDINAL_SIDES[side_name]
		var nreg := _get_region_by_coords(region.grid_coords + delta)
		if nreg == null or not nreg.unlocked:
			continue
		unlocked_neighbors += 1
		var strip := _shared_region_border_strip(region.world_bounds, delta)
		var border_reason := ""
		for obs_v in _obstacles.values():
			var obs := obs_v as Dictionary
			var obs_rect: Rect2 = obs["rect"]
			if obs_rect.intersects(strip):
				border_reason = str(obs.get("reason", "Obstáculo bloqueia a borda da região."))
				break
		if border_reason.is_empty():
			open_border = true
		elif first_reason.is_empty():
			first_reason = border_reason
	if unlocked_neighbors > 0 and not open_border and not first_reason.is_empty():
		return first_reason
	return ""


func _get_region_by_coords(coords: Vector2i) -> TerrainRegion:
	for region in regions.values():
		var r := region as TerrainRegion
		if r.grid_coords == coords:
			return r
	return null


static func _shared_region_border_strip(bounds: Rect2, neighbor_delta: Vector2i) -> Rect2:
	if neighbor_delta == Vector2i(0, -1):
		return Rect2(bounds.position.x + 0.1, bounds.position.y - 0.5, bounds.size.x - 0.2, 1.0)
	if neighbor_delta == Vector2i(0, 1):
		return Rect2(bounds.position.x + 0.1, bounds.end.y - 0.5, bounds.size.x - 0.2, 1.0)
	if neighbor_delta == Vector2i(-1, 0):
		return Rect2(bounds.position.x - 0.5, bounds.position.y + 0.1, 1.0, bounds.size.y - 0.2)
	return Rect2(bounds.end.x - 0.5, bounds.position.y + 0.1, 1.0, bounds.size.y - 0.2)


func get_available_expansion_regions() -> Array[TerrainRegion]:
	var out: Array[TerrainRegion] = []
	for region in regions.values():
		var r := region as TerrainRegion
		if r.unlocked:
			continue
		if _has_unlocked_neighbor(r) and get_region_block_reason(r).is_empty():
			out.append(r)
	out.sort_custom(func(a: TerrainRegion, b: TerrainRegion) -> bool: return a.id < b.id)
	return out


func evaluate_expansion_sides(region_id: String = "region_center") -> Dictionary:
	var origin := get_region(region_id)
	if origin == null:
		return {}
	var out := {}
	for side_name in ["north", "south", "east", "west"]:
		var delta: Vector2i = CARDINAL_SIDES[side_name]
		var nc: Vector2i = origin.grid_coords + delta
		var nreg := _get_region_by_coords(nc)
		if nreg == null:
			out[side_name] = {
				"side": side_name,
				"coords": nc,
				"region_id": "",
				"exists": false,
				"unlocked": false,
				"available": false,
				"blocked": true,
				"reason": "Sem região cadastrada neste lado.",
				"connected": false,
			}
			continue
		var reason := "" if nreg.unlocked else get_region_block_reason(nreg)
		var avail := (not nreg.unlocked) and _has_unlocked_neighbor(nreg) and reason.is_empty()
		out[side_name] = {
			"side": side_name,
			"coords": nc,
			"region_id": nreg.id,
			"exists": true,
			"unlocked": nreg.unlocked,
			"available": avail,
			"blocked": (not nreg.unlocked) and (not reason.is_empty()),
			"reason": reason,
			"connected": origin.unlocked and nreg.unlocked and origin.connections.has(nreg.id),
		}
	return out


func _has_unlocked_neighbor(region: TerrainRegion) -> bool:
	for other in regions.values():
		var o := other as TerrainRegion
		if not o.unlocked or o.id == region.id:
			continue
		if _are_adjacent_coords(region.grid_coords, o.grid_coords):
			return true
	return false


static func _are_adjacent_coords(a: Vector2i, b: Vector2i) -> bool:
	var d := (a - b).abs()
	return (d.x + d.y) == 1


func unlock_region(region_id: String) -> Dictionary:
	var region := get_region(region_id)
	if region == null:
		return {"ok": false, "error": "Região não encontrada: %s" % region_id}
	if region.unlocked:
		return {"ok": false, "error": "Região já está desbloqueada: %s" % region_id}
	if not _has_unlocked_neighbor(region):
		return {"ok": false, "error": "Região não é adjacente a nenhuma região desbloqueada."}
	var block_reason := get_region_block_reason(region)
	if not block_reason.is_empty():
		return {"ok": false, "error": block_reason, "blocked": true}

	region.unlocked = true
	for other in regions.values():
		var o := other as TerrainRegion
		if o.unlocked and o.id != region.id and _are_adjacent_coords(region.grid_coords, o.grid_coords):
			region.add_connection(o.id)
			o.add_connection(region.id)

	for cid in region.chunk_ids:
		var chunk := chunks.get(cid, null) as TerrainChunk
		if chunk != null:
			chunk.dirty = true

	return {"ok": true, "region_id": region.id, "connections": region.connections.duplicate()}


func get_buildable_area(area_id: String) -> BuildableArea:
	for region in regions.values():
		for area in (region as TerrainRegion).buildable_areas:
			if area.id == area_id:
				return area
	return null


func get_all_buildable_areas(unlocked_only: bool = false) -> Array[BuildableArea]:
	var out: Array[BuildableArea] = []
	for region in regions.values():
		var r := region as TerrainRegion
		if unlocked_only and not r.unlocked:
			continue
		for area in r.buildable_areas:
			out.append(area)
	return out


func prepare_buildable_area(area_id: String) -> Dictionary:
	var area := get_buildable_area(area_id)
	if area == null:
		return {"ok": false, "error": "Área preparável não encontrada: %s" % area_id}

	var region := get_region(area.region_id)
	if region == null or not region.unlocked:
		return {"ok": false, "error": "A região da área '%s' ainda está bloqueada." % area_id}

	# 1. Sample existing heights inside area.bounds to determine reference_height & max delta
	var samples: Array[float] = []
	var x := area.bounds.position.x
	while x <= area.bounds.end.x + 0.001:
		var z := area.bounds.position.y
		while z <= area.bounds.end.y + 0.001:
			samples.append(get_height_at(x, z))
			z += TerrainConstants.VERTEX_SPACING
		x += TerrainConstants.VERTEX_SPACING

	if samples.is_empty():
		return {"ok": false, "error": "Área sem amostras de terreno válidas."}

	var min_h := samples[0]
	var max_h := samples[0]
	var sum_h := 0.0
	for h in samples:
		min_h = minf(min_h, h)
		max_h = maxf(max_h, h)
		sum_h += h

	var ref_h := snappedf(sum_h / float(samples.size()), 0.05)
	area.reference_height = ref_h
	area.original_max_delta = max_h - min_h
	area.is_prepared = true

	# 2. Apply controlled auto-leveling with smooth cosine skirt outside area.bounds
	var margin := TerrainConstants.LEVEL_BLEND_MARGIN
	var expanded := area.bounds.grow(margin)
	var affected_chunks: Array[String] = []

	for chunk_val in chunks.values():
		var chunk := chunk_val as TerrainChunk
		if not chunk.bounds.intersects(expanded):
			continue
		var modified := false
		var n := chunk.vertex_count_x
		for vz in range(n):
			for vx in range(n):
				var wxz := chunk.vertex_world_xz(vx, vz)
				if not expanded.has_point(wxz):
					continue
				var dist := _distance_to_rect(wxz, area.bounds)
				if dist <= margin:
					var idx := chunk.vertex_index(vx, vz)
					var t := 1.0 if dist <= 0.0001 else 0.5 * (1.0 + cos(PI * (dist / margin)))
					var cur := chunk.current_heights[idx]
					chunk.current_heights[idx] = lerpf(cur, ref_h, t)
					# Subtle manicured earth/turf blend inside prepared pad
					if dist <= 0.25:
						var w := chunk.surface_weights[idx]
						chunk.surface_weights[idx] = Color(
							lerpf(w.r, 0.72, 0.65),
							lerpf(w.g, 0.25, 0.65),
							lerpf(w.b, 0.03, 0.65),
							1.0
						)
					modified = true
		if modified:
			chunk.dirty = true
			affected_chunks.append(chunk.id)

	return {
		"ok": true,
		"area_id": area.id,
		"reference_height": ref_h,
		"original_max_delta": area.original_max_delta,
		"affected_chunks": affected_chunks,
	}


static func _distance_to_rect(pt: Vector2, rect: Rect2) -> float:
	var dx := maxf(rect.position.x - pt.x, maxf(0.0, pt.x - rect.end.x))
	var dy := maxf(rect.position.y - pt.y, maxf(0.0, pt.y - rect.end.y))
	return sqrt(dx * dx + dy * dy)


func get_height_at(wx: float, wz: float) -> float:
	for chunk_val in chunks.values():
		var chunk := chunk_val as TerrainChunk
		if (
			wx >= chunk.bounds.position.x - 0.001
			and wx <= chunk.bounds.end.x + 0.001
			and wz >= chunk.bounds.position.y - 0.001
			and wz <= chunk.bounds.end.y + 0.001
		):
			return chunk.get_height_at_local(wx - chunk.bounds.position.x, wz - chunk.bounds.position.y)
	return sample_natural_height(wx, wz)


func sample_footprint_heights(rect: Rect2) -> Dictionary:
	var min_h := INF
	var max_h := -INF
	var sum_h := 0.0
	var count := 0
	var x := rect.position.x
	while x <= rect.end.x + 0.001:
		var z := rect.position.y
		while z <= rect.end.y + 0.001:
			var h := get_height_at(x, z)
			min_h = minf(min_h, h)
			max_h = maxf(max_h, h)
			sum_h += h
			count += 1
			z += TerrainConstants.STRUCTURAL_GRID
		x += TerrainConstants.STRUCTURAL_GRID
	if count == 0:
		return {"min": 0.0, "max": 0.0, "avg": 0.0, "delta": 0.0}
	return {"min": min_h, "max": max_h, "avg": sum_h / float(count), "delta": max_h - min_h}


func can_place_structure(world_rect: Rect2, use_foundation: bool) -> Dictionary:
	# 1. Check all 4 corners lie in unlocked regions
	var corners := [
		world_rect.position,
		Vector2(world_rect.end.x - 0.01, world_rect.position.y),
		Vector2(world_rect.position.x, world_rect.end.y - 0.01),
		Vector2(world_rect.end.x - 0.01, world_rect.end.y - 0.01),
	]
	var owner_region_id := ""
	for c in corners:
		var reg := get_region_at(c.x, c.y)
		if reg == null or not reg.unlocked:
			return {"ok": false, "reason": "Fora das regiões desbloqueadas."}
		if owner_region_id.is_empty():
			owner_region_id = reg.id

	# 2. Prevent overlap with starting mansion pad in region_center (-6.4..-0.2, -6.4..-0.2)
	var mansion_footprint := Rect2(-6.4, -6.4, 6.2, 6.2)
	if world_rect.intersects(mansion_footprint):
		return {"ok": false, "reason": "Sobrepõe a mansão inicial."}

	# 3. Prevent overlap with existing experimental structures
	for s_val in structures.values():
		var s := s_val as Dictionary
		var r_arr: Array = s.get("rect", [0.0, 0.0, 1.0, 1.0])
		var existing_rect := Rect2(float(r_arr[0]), float(r_arr[1]), float(r_arr[2]), float(r_arr[3]))
		if world_rect.intersects(existing_rect):
			return {"ok": false, "reason": "Espaço já ocupado por outra estrutura."}

	var stats := sample_footprint_heights(world_rect)
	var min_h: float = stats["min"]
	var max_h: float = stats["max"]
	var delta: float = stats["delta"]

	if not use_foundation:
		var containing_area: BuildableArea = null
		for area in get_all_buildable_areas(true):
			if area.is_prepared and area.contains_rect(world_rect):
				containing_area = area
				break
		if containing_area == null:
			return {"ok": false, "reason": "Construção direta no solo exige área preparável nivelada."}
		return {
			"ok": true,
			"region_id": owner_region_id,
			"base_y": containing_area.reference_height,
			"min_terrain_y": min_h,
			"max_terrain_y": max_h,
			"foundation_height": 0.0,
		}
	else:
		if delta > 1.6:
			return {"ok": false, "reason": "Desnível excessivo mesmo para fundação."}
		var deck_y := max_h + TerrainConstants.FOUNDATION_CLEARANCE
		return {
			"ok": true,
			"region_id": owner_region_id,
			"base_y": deck_y,
			"min_terrain_y": min_h,
			"max_terrain_y": max_h,
			"foundation_height": deck_y - min_h,
		}


func place_structure(
	structure_type: String,
	pos_xz: Vector2,
	size_meters: Vector2,
	use_foundation: bool,
	forced_id: String = ""
) -> Dictionary:
	var snapped_pos := TerrainConstants.snap_vec2(pos_xz)
	var snapped_size := TerrainConstants.snap_vec2(size_meters)
	var rect := Rect2(snapped_pos, snapped_size)
	var check := can_place_structure(rect, use_foundation)
	if not bool(check.get("ok", false)):
		return check

	var sid := forced_id
	if sid.is_empty():
		sid = "struct_%03d" % _next_structure_seq
		_next_structure_seq += 1

	var record := {
		"id": sid,
		"type": structure_type,
		"region_id": check["region_id"],
		"use_foundation": use_foundation,
		"rect": [rect.position.x, rect.position.y, rect.size.x, rect.size.y],
		"base_y": float(check["base_y"]),
		"min_terrain_y": float(check["min_terrain_y"]),
		"foundation_height": float(check["foundation_height"]),
	}
	structures[sid] = record
	var reg := get_region(str(check["region_id"]))
	if reg != null and not reg.occupied_structure_ids.has(sid):
		reg.occupied_structure_ids.append(sid)

	return {"ok": true, "structure": record}


func remove_structure(structure_id: String) -> bool:
	if not structures.has(structure_id):
		return false
	var rec: Dictionary = structures[structure_id]
	var reg := get_region(str(rec.get("region_id", "")))
	if reg != null:
		reg.occupied_structure_ids.erase(structure_id)
	structures.erase(structure_id)
	return true


func export_dict() -> Dictionary:
	var reg_arr: Array[Dictionary] = []
	var sorted_reg_ids := regions.keys()
	sorted_reg_ids.sort()
	for rid in sorted_reg_ids:
		reg_arr.append((regions[rid] as TerrainRegion).to_dict())

	var chunk_arr: Array[Dictionary] = []
	var sorted_chunk_ids := chunks.keys()
	sorted_chunk_ids.sort()
	for cid in sorted_chunk_ids:
		var chunk := chunks[cid] as TerrainChunk
		if chunk.has_modified_heights():
			chunk_arr.append(chunk.to_dict())

	var struct_arr: Array[Dictionary] = []
	var sorted_struct_ids := structures.keys()
	sorted_struct_ids.sort()
	for sid in sorted_struct_ids:
		struct_arr.append((structures[sid] as Dictionary).duplicate(true))

	return {
		"version": SCHEMA_VERSION,
		"next_structure_seq": _next_structure_seq,
		"regions": reg_arr,
		"modified_chunks": chunk_arr,
		"structures": struct_arr,
	}


func import_dict(data: Dictionary) -> bool:
	if not data.has("regions") or not data.has("modified_chunks") or not data.has("structures"):
		return false

	regions.clear()
	chunks.clear()
	structures.clear()
	_next_structure_seq = int(data.get("next_structure_seq", 1))

	for r_raw in data.get("regions", []):
		if r_raw is Dictionary:
			var region := TerrainRegion.from_dict(r_raw as Dictionary)
			regions[region.id] = region
			_create_chunks_for_region(region)

	for c_raw in data.get("modified_chunks", []):
		if c_raw is Dictionary:
			var cid := str((c_raw as Dictionary).get("id", ""))
			var chunk := chunks.get(cid, null) as TerrainChunk
			if chunk != null:
				chunk.apply_saved_deltas((c_raw as Dictionary).get("deltas", {}))

	# Re-apply prepared area tint cleanly on chunks without altering saved heights
	for area in get_all_buildable_areas(true):
		if area.is_prepared:
			for chunk_val in chunks.values():
				var chunk := chunk_val as TerrainChunk
				if not chunk.bounds.intersects(area.bounds):
					continue
				for vz in range(chunk.vertex_count_x):
					for vx in range(chunk.vertex_count_x):
						var wxz := chunk.vertex_world_xz(vx, vz)
						if area.bounds.has_point(wxz):
							var idx := chunk.vertex_index(vx, vz)
							var w := chunk.surface_weights[idx]
							chunk.surface_weights[idx] = Color(
								lerpf(w.r, 0.72, 0.65),
								lerpf(w.g, 0.25, 0.65),
								lerpf(w.b, 0.03, 0.65),
								1.0
							)

	for s_raw in data.get("structures", []):
		if s_raw is Dictionary:
			var rec := (s_raw as Dictionary).duplicate(true)
			var sid := str(rec.get("id", ""))
			if not sid.is_empty():
				structures[sid] = rec

	return true
