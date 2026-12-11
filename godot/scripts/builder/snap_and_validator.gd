class_name SnapAndValidator
extends RefCounted

const BuilderConstants = preload("res://scripts/builder/builder_constants.gd")

## Grid, modular connection-point & surface snapping, and multi-box placement
## validation engine for the AI MANSION Builder (Godot 4.7).

const WALL_SEARCH_RADIUS: float = 1.2
const MIN_WALL_LENGTH: float = 0.50
const OPENING_CORNER_MARGIN: float = 0.25
const BOX_OVERLAP_EPSILON: float = 0.005


# ------------------------------------------------------------------------------
# 1. Camera-independent World Raycast
# ------------------------------------------------------------------------------

## Intersects a camera ray from `screen_pos` with the horizontal floor plane
## for `floor_index`. Never uses screen-space approximations.
static func raycast_floor_plane(camera: Camera3D, screen_pos: Vector2, floor_index: int) -> Dictionary:
	if camera == null:
		return {"hit": false, "point": Vector3.ZERO}

	var ray_origin: Vector3 = camera.project_ray_origin(screen_pos)
	var ray_dir: Vector3 = camera.project_ray_normal(screen_pos)
	var plane := Plane(Vector3.UP, BuilderConstants.get_floor_elevation(floor_index))
	var intersection: Variant = plane.intersects_ray(ray_origin, ray_dir)
	if intersection is Vector3:
		# Storey 0 rests on the foundation inside buildings (WorldLevels contract):
		# re-intersect at that elevation when the first hit lands on a footprint.
		var elev_at := BuilderConstants.get_floor_elevation_at(floor_index, intersection)
		if not is_equal_approx(elev_at, plane.d):
			var second: Variant = Plane(Vector3.UP, elev_at).intersects_ray(ray_origin, ray_dir)
			if second is Vector3 and is_equal_approx(BuilderConstants.get_floor_elevation_at(floor_index, second), elev_at):
				return {"hit": true, "point": second}
		return {"hit": true, "point": intersection}

	return {"hit": false, "point": Vector3.ZERO}


# ------------------------------------------------------------------------------
# 2. Grid & Sub-grid Snapping
# ------------------------------------------------------------------------------

## Snaps `world_pos` to the structural grid (0.50 m) or sub-grid (0.25 m) and
## locks Y to the elevation of `floor_index`.
static func snap_position(world_pos: Vector3, floor_index: int, use_sub_grid: bool = false) -> Vector3:
	var step: float = BuilderConstants.SUB_GRID if use_sub_grid else BuilderConstants.STRUCTURAL_GRID
	return BuilderConstants.snap_vec3_to_grid(world_pos, floor_index, step)


# ------------------------------------------------------------------------------
# 3. Modular Connection-Point & Surface Snapping + Multi-box Validation
# ------------------------------------------------------------------------------

## Evaluates placement of an object described by `asset_meta` at `cursor_world`
## with `rotation_deg` on `floor_index`.
static func evaluate_object_placement(
	asset_meta: Dictionary,
	cursor_world: Vector3,
	rotation_deg: float,
	floor_index: int,
	world: Node,
	use_sub_grid: bool = false,
	ignore_object_id: String = ""
) -> Dictionary:
	var candidate_pos: Vector3 = snap_position(cursor_world, floor_index, use_sub_grid)
	var candidate_rot: float = wrapf(rotation_deg, 0.0, 360.0)
	var support_type: String = str(asset_meta.get("support_type", "floor")).to_lower()

	var result := {
		"position": candidate_pos,
		"rotation_deg": candidate_rot,
		"state": BuilderConstants.PreviewState.VALID,
		"valid": true,
		"reason": "",
		"snapped_to_id": "",
		"snap_point_id": "",
		"parent_instance_id": "",
		"connections": [],
	}

	# 1) Allowed floor check
	if not _is_floor_allowed(asset_meta, floor_index):
		result["state"] = BuilderConstants.PreviewState.INVALID_FLOOR
		result["valid"] = false
		result["reason"] = "Piso não permitido para este objeto"
		return result

	# 1b) Unlocked lots only (GODOT-LOTS-A): the XZ position must lie in the property
	if not EstateLotMap.is_point_buildable(candidate_pos.x, candidate_pos.z):
		result["state"] = BuilderConstants.PreviewState.INVALID_FLOOR
		result["valid"] = false
		result["reason"] = "Fora dos lotes desbloqueados"
		return result

	# 2) Ceiling support snaps Y to floor_elevation + floor_ceiling_height
	if support_type == "ceiling":
		candidate_pos.y = BuilderConstants.get_floor_elevation_at(floor_index, candidate_pos) + BuilderConstants.get_floor_ceiling_height(floor_index)
		result["position"] = candidate_pos

	# 3) Floor 1 double-height void check
	if world != null and world.has_method("is_point_in_void"):
		if bool(world.call("is_point_in_void", candidate_pos, floor_index)):
			result["state"] = BuilderConstants.PreviewState.INVALID_FLOOR
			result["valid"] = false
			result["reason"] = "Área de pé-direito duplo (vazio)"
			return result

	# 4) Support-specific snapping
	if support_type == "wall":
		var wall_hit: Dictionary = {}
		if world != null and world.has_method("find_nearest_wall_surface"):
			var raw_hit: Variant = world.call("find_nearest_wall_surface", cursor_world, floor_index, WALL_SEARCH_RADIUS)
			if raw_hit is Dictionary:
				wall_hit = raw_hit

		if not bool(wall_hit.get("found", false)):
			result["state"] = BuilderConstants.PreviewState.INVALID_CONNECTION
			result["valid"] = false
			result["reason"] = "Requer parede para encaixe"
			return result

		var wall_point: Vector3 = _to_vec3(wall_hit.get("point", candidate_pos), candidate_pos)
		if asset_meta.has("mount_height") and is_equal_approx(wall_point.y, BuilderConstants.get_floor_elevation_at(floor_index, wall_point)):
			wall_point.y += float(asset_meta.get("mount_height", 0.0))

		candidate_pos = wall_point
		candidate_rot = wrapf(float(wall_hit.get("wall_yaw_deg", candidate_rot)), 0.0, 360.0)
		var wall_id: String = str(wall_hit.get("wall_id", ""))

		result["position"] = candidate_pos
		result["rotation_deg"] = candidate_rot
		result["state"] = BuilderConstants.PreviewState.SNAPPED
		result["snapped_to_id"] = wall_id
		result["snap_point_id"] = "wall_surface"
		result["connections"].append({
			"target_id": wall_id,
			"target_point": "wall_surface",
			"source_point": "wall_mount",
		})

	elif support_type == "surface":
		var surface_match: Dictionary = _find_surface_snap(asset_meta, cursor_world, floor_index, world, ignore_object_id)
		if not bool(surface_match.get("found", false)):
			result["state"] = BuilderConstants.PreviewState.INVALID_CONNECTION
			result["valid"] = false
			result["reason"] = "Requer superfície ou ponto de conexão compatível"
			return result

		candidate_pos = surface_match["position"]
		result["position"] = candidate_pos
		result["state"] = BuilderConstants.PreviewState.SNAPPED
		result["snapped_to_id"] = str(surface_match["target_id"])
		result["snap_point_id"] = str(surface_match["target_point"])
		result["parent_instance_id"] = str(surface_match["target_id"])
		result["connections"].append({
			"target_id": str(surface_match["target_id"]),
			"target_point": str(surface_match["target_point"]),
			"source_point": str(surface_match.get("source_point", "base")),
		})

	elif support_type == "floor":
		var lateral_match: Dictionary = _find_lateral_snap(
			asset_meta,
			cursor_world,
			candidate_rot,
			floor_index,
			world,
			ignore_object_id
		)
		if bool(lateral_match.get("found", false)):
			candidate_pos = lateral_match["position"]
			candidate_pos.y = BuilderConstants.get_floor_elevation_at(floor_index, candidate_pos)
			candidate_rot = wrapf(float(lateral_match["rotation_deg"]), 0.0, 360.0)

			# Re-check void after snapping to a neighbor
			if world != null and world.has_method("is_point_in_void"):
				if bool(world.call("is_point_in_void", candidate_pos, floor_index)):
					result["position"] = candidate_pos
					result["rotation_deg"] = candidate_rot
					result["state"] = BuilderConstants.PreviewState.INVALID_FLOOR
					result["valid"] = false
					result["reason"] = "Área de pé-direito duplo (vazio)"
					return result

			result["position"] = candidate_pos
			result["rotation_deg"] = candidate_rot
			result["state"] = BuilderConstants.PreviewState.SNAPPED
			result["snapped_to_id"] = str(lateral_match["target_id"])
			result["snap_point_id"] = str(lateral_match["target_point"])
			result["connections"].append({
				"target_id": str(lateral_match["target_id"]),
				"target_point": str(lateral_match["target_point"]),
				"source_point": str(lateral_match["source_point"]),
			})

	# 5) Multi-box collision validation (walls & placed objects; never blocked by characters)
	var candidate_boxes: Array = _build_world_boxes(asset_meta, candidate_pos, candidate_rot)
	if not candidate_boxes.is_empty() and world != null:
		# Check walls (skip for wall-mounted or opening objects)
		if support_type != "wall" and support_type != "opening":
			if _collides_with_walls(candidate_boxes, floor_index, world):
				result["state"] = BuilderConstants.PreviewState.INVALID_COLLISION
				result["valid"] = false
				result["reason"] = "Colisão com parede existente"
				return result

		# Check other placed objects on the same floor
		var ignored_ids: Array[String] = []
		if not ignore_object_id.is_empty():
			ignored_ids.append(ignore_object_id)
		var parent_id: String = str(result.get("parent_instance_id", ""))
		if not parent_id.is_empty():
			ignored_ids.append(parent_id)

		if _collides_with_placed_objects(candidate_boxes, floor_index, world, ignored_ids):
			result["state"] = BuilderConstants.PreviewState.INVALID_COLLISION
			result["valid"] = false
			result["reason"] = "Colisão com objeto existente"
			return result

	return result


# ------------------------------------------------------------------------------
# 4. Wall / Opening / Stair Validation Helpers
# ------------------------------------------------------------------------------

## Validates a wall segment between `start_pt` and `end_pt` on `floor_index`.
## Requires length >= 0.50 m and orthogonal or 45-degree diagonal alignment.
static func validate_wall_segment(start_pt: Vector3, end_pt: Vector3, floor_index: int) -> Dictionary:
	var delta := Vector2(end_pt.x - start_pt.x, end_pt.z - start_pt.z)
	var length: float = delta.length()

	if floor_index != BuilderConstants.FLOOR_0_INDEX and floor_index != BuilderConstants.FLOOR_1_INDEX:
		return {"valid": false, "reason": "Piso inválido para parede", "length": length}

	if length < MIN_WALL_LENGTH - 0.001:
		return {"valid": false, "reason": "Parede muito curta (mínimo 0.50 m)", "length": length}

	if not EstateLotMap.is_point_buildable(start_pt.x, start_pt.z) or not EstateLotMap.is_point_buildable(end_pt.x, end_pt.z):
		return {"valid": false, "reason": "Parede fora dos lotes desbloqueados", "length": length}

	var angle_deg: float = rad_to_deg(atan2(delta.y, delta.x))
	var nearest_45: float = roundf(angle_deg / 45.0) * 45.0
	if absf(angle_deg - nearest_45) > 2.0:
		return {"valid": false, "reason": "Parede deve ser ortogonal ou diagonal (45°)", "length": length}

	return {"valid": true, "reason": "", "length": length}


## Validates placing an opening (door/window) of `width`, `height`, and `sill_y`
## at `world_hit` along `wall_data`.
static func validate_opening_on_wall(
	wall_data: Dictionary,
	world_hit: Vector3,
	width: float,
	height: float,
	sill_y: float
) -> Dictionary:
	var start_pt: Vector3 = _to_vec3(wall_data.get("start", wall_data.get("start_pt", Vector3.ZERO)), Vector3.ZERO)
	var end_pt: Vector3 = _to_vec3(wall_data.get("end", wall_data.get("end_pt", Vector3.ZERO)), Vector3.ZERO)

	var start_xz := Vector2(start_pt.x, start_pt.z)
	var end_xz := Vector2(end_pt.x, end_pt.z)
	var wall_vec: Vector2 = end_xz - start_xz
	var wall_len: float = wall_vec.length()

	if wall_len < MIN_WALL_LENGTH:
		return {"valid": false, "reason": "Parede inválida", "offset": 0.0}

	var wall_dir: Vector2 = wall_vec / wall_len
	var hit_xz := Vector2(world_hit.x, world_hit.z)
	var offset: float = (hit_xz - start_xz).dot(wall_dir)

	var half_w: float = width * 0.5
	var min_center: float = OPENING_CORNER_MARGIN + half_w
	var max_center: float = wall_len - OPENING_CORNER_MARGIN - half_w

	if min_center > max_center or offset < min_center - 0.001 or offset > max_center + 0.001:
		return {
			"valid": false,
			"reason": "Abertura muito próxima do canto da parede (margem mínima 0.25 m)",
			"offset": offset,
		}

	var floor_idx: int = int(wall_data.get("floor_index", BuilderConstants.FLOOR_0_INDEX))
	var wall_height: float = float(wall_data.get("height", BuilderConstants.get_floor_ceiling_height(floor_idx)))
	if sill_y < -0.001 or (sill_y + height) > wall_height + 0.001:
		return {
			"valid": false,
			"reason": "Abertura excede a altura da parede",
			"offset": offset,
		}

	var existing_openings: Variant = wall_data.get("openings", [])
	if existing_openings is Array:
		for item in existing_openings:
			if not (item is Dictionary):
				continue
			var ex_offset: float = float(item.get("offset", 0.0))
			var ex_half_w: float = float(item.get("width", 0.0)) * 0.5
			if absf(offset - ex_offset) < (half_w + ex_half_w - BOX_OVERLAP_EPSILON):
				return {
					"valid": false,
					"reason": "Abertura colide com outra abertura existente",
					"offset": offset,
				}

	return {"valid": true, "reason": "", "offset": offset}


## Validates stair placement connecting Floor 0 (Y = 0.0) to Floor 1 (Y = 4.50).
static func validate_stair_placement(
	start_pt: Vector3,
	dir_vec: Vector3,
	length: float,
	width: float,
	world: Node
) -> Dictionary:
	if absf(start_pt.y - BuilderConstants.FLOOR_0_ELEVATION) > 0.15:
		return {"valid": false, "reason": "Escada deve iniciar no Piso 0 (Y = 0.0)"}

	var dir_xz := Vector3(dir_vec.x, 0.0, dir_vec.z)
	if dir_xz.length_squared() < 0.0001:
		return {"valid": false, "reason": "Direção da escada inválida"}
	dir_xz = dir_xz.normalized()

	if length < 0.50 or width < 0.40:
		return {"valid": false, "reason": "Dimensões da escada inválidas"}

	var arrival_pt := Vector3(
		start_pt.x + dir_xz.x * length,
		BuilderConstants.FLOOR_1_ELEVATION,
		start_pt.z + dir_xz.z * length
	)

	if not EstateLotMap.is_point_buildable(start_pt.x, start_pt.z) or not EstateLotMap.is_point_buildable(arrival_pt.x, arrival_pt.z):
		return {"valid": false, "reason": "Escada fora dos lotes desbloqueados"}

	if world != null and world.has_method("is_point_in_void"):
		if bool(world.call("is_point_in_void", arrival_pt, BuilderConstants.FLOOR_1_INDEX)):
			return {"valid": false, "reason": "Chegada da escada no Piso 1 está sobre área vazia"}

	if world != null:
		var yaw_deg: float = rad_to_deg(atan2(dir_xz.x, dir_xz.z))
		var stair_center := Vector3(
			start_pt.x + dir_xz.x * (length * 0.5),
			BuilderConstants.FLOOR_0_ELEVATION + 1.25,
			start_pt.z + dir_xz.z * (length * 0.5)
		)
		var stair_boxes: Array = [_make_obb(stair_center, Vector3(width, 2.50, length), yaw_deg)]

		var landing_center := Vector3(
			arrival_pt.x + dir_xz.x * 0.40,
			BuilderConstants.FLOOR_1_ELEVATION + 1.00,
			arrival_pt.z + dir_xz.z * 0.40
		)
		var landing_boxes: Array = [_make_obb(landing_center, Vector3(width, 2.00, 0.80), yaw_deg)]

		if _collides_with_walls(stair_boxes, BuilderConstants.FLOOR_0_INDEX, world) or \
			_collides_with_walls(landing_boxes, BuilderConstants.FLOOR_1_INDEX, world):
			return {"valid": false, "reason": "Escada ou chegada colide com parede existente"}

		if _collides_with_placed_objects(stair_boxes, BuilderConstants.FLOOR_0_INDEX, world, []) or \
			_collides_with_placed_objects(landing_boxes, BuilderConstants.FLOOR_1_INDEX, world, []):
			return {"valid": false, "reason": "Escada ou chegada colide com objeto existente"}

	return {"valid": true, "reason": "", "arrival_point": arrival_pt}


# ------------------------------------------------------------------------------
# Internal Helpers
# ------------------------------------------------------------------------------

static func _is_floor_allowed(asset_meta: Dictionary, floor_index: int) -> bool:
	if not asset_meta.has("allowed_floors"):
		return true
	var allowed: Variant = asset_meta.get("allowed_floors")
	if not (allowed is Array) or (allowed as Array).is_empty():
		return true
	for f in (allowed as Array):
		if int(f) == floor_index:
			return true
	return false


static func _find_surface_snap(
	asset_meta: Dictionary,
	cursor_world: Vector3,
	floor_index: int,
	world: Node,
	ignore_object_id: String
) -> Dictionary:
	if world == null or not world.has_method("get_placed_objects_on_floor"):
		return {"found": false}

	var raw_objects: Variant = world.call("get_placed_objects_on_floor", floor_index)
	if not (raw_objects is Array):
		return {"found": false}

	var accepted_tags: Array[String] = _collect_asset_accepts(asset_meta)
	if accepted_tags.is_empty():
		accepted_tags = ["table_top", "surface", "counter_top"]

	var best_dist: float = BuilderConstants.SNAP_RADIUS + 0.0001
	var best := {"found": false}

	for raw_obj in (raw_objects as Array):
		var obj_info: Dictionary = _extract_placed_object_info(raw_obj)
		var obj_id: String = str(obj_info.get("id", ""))
		if not ignore_object_id.is_empty() and obj_id == ignore_object_id:
			continue

		var obj_pos: Vector3 = obj_info["position"]
		var obj_rot: float = float(obj_info["rotation_deg"])
		var snap_points: Array = obj_info["snap_points"]

		for sp in snap_points:
			if not (sp is Dictionary):
				continue
			var provides: Array[String] = _to_string_array(sp.get("provides", []))
			if not _tags_intersect(accepted_tags, provides):
				continue

			var local_pos: Vector3 = _to_vec3(sp.get("local_pos", sp.get("position", Vector3.ZERO)), Vector3.ZERO)
			var world_sp: Vector3 = obj_pos + _rotate_y(local_pos, obj_rot)
			var xz_dist: float = Vector2(world_sp.x - cursor_world.x, world_sp.z - cursor_world.z).length()
			if xz_dist <= BuilderConstants.SNAP_RADIUS and xz_dist < best_dist:
				best_dist = xz_dist
				best = {
					"found": true,
					"position": world_sp,
					"target_id": obj_id,
					"target_point": str(sp.get("id", "surface")),
					"source_point": "base",
				}

	return best


static func _find_lateral_snap(
	asset_meta: Dictionary,
	cursor_world: Vector3,
	candidate_rot: float,
	floor_index: int,
	world: Node,
	ignore_object_id: String
) -> Dictionary:
	if world == null or not world.has_method("get_placed_objects_on_floor"):
		return {"found": false}

	var src_snap_points: Variant = asset_meta.get("snap_points", [])
	if not (src_snap_points is Array) or (src_snap_points as Array).is_empty():
		return {"found": false}

	var raw_objects: Variant = world.call("get_placed_objects_on_floor", floor_index)
	if not (raw_objects is Array):
		return {"found": false}

	var best_dist: float = BuilderConstants.SNAP_RADIUS + 0.0001
	var best := {"found": false}

	for raw_obj in (raw_objects as Array):
		var obj_info: Dictionary = _extract_placed_object_info(raw_obj)
		var obj_id: String = str(obj_info.get("id", ""))
		if not ignore_object_id.is_empty() and obj_id == ignore_object_id:
			continue

		var tgt_pos: Vector3 = obj_info["position"]
		var tgt_rot: float = float(obj_info["rotation_deg"])
		var tgt_snap_points: Array = obj_info["snap_points"]

		for tgt_sp in tgt_snap_points:
			if not (tgt_sp is Dictionary):
				continue
			var tgt_provides: Array[String] = _to_string_array(tgt_sp.get("provides", []))
			var tgt_accepts: Array[String] = _to_string_array(tgt_sp.get("accepts", []))
			var tgt_local_pos: Vector3 = _to_vec3(tgt_sp.get("local_pos", tgt_sp.get("position", Vector3.ZERO)), Vector3.ZERO)
			var tgt_world_pos: Vector3 = tgt_pos + _rotate_y(tgt_local_pos, tgt_rot)

			for src_sp in (src_snap_points as Array):
				if not (src_sp is Dictionary):
					continue
				var src_accepts: Array[String] = _to_string_array(src_sp.get("accepts", []))
				var src_provides: Array[String] = _to_string_array(src_sp.get("provides", []))

				var compatible: bool = _tags_intersect(src_accepts, tgt_provides) or _tags_intersect(tgt_accepts, src_provides)
				if not compatible:
					continue

				var snapped_rot: float = tgt_rot if bool(tgt_sp.get("align_rotation", true)) else candidate_rot
				var src_local_pos: Vector3 = _to_vec3(src_sp.get("local_pos", src_sp.get("position", Vector3.ZERO)), Vector3.ZERO)
				var snapped_origin: Vector3 = tgt_world_pos - _rotate_y(src_local_pos, snapped_rot)

				var xz_dist: float = Vector2(snapped_origin.x - cursor_world.x, snapped_origin.z - cursor_world.z).length()
				if xz_dist <= BuilderConstants.SNAP_RADIUS and xz_dist < best_dist:
					best_dist = xz_dist
					best = {
						"found": true,
						"position": snapped_origin,
						"rotation_deg": snapped_rot,
						"target_id": obj_id,
						"target_point": str(tgt_sp.get("id", "")),
						"source_point": str(src_sp.get("id", "")),
					}

	return best


static func _collect_asset_accepts(asset_meta: Dictionary) -> Array[String]:
	var tags: Array[String] = _to_string_array(asset_meta.get("accepts", []))
	var snap_points: Variant = asset_meta.get("snap_points", [])
	if snap_points is Array:
		for sp in (snap_points as Array):
			if sp is Dictionary:
				for t in _to_string_array(sp.get("accepts", [])):
					if not (t in tags):
						tags.append(t)
	return tags


static func _extract_placed_object_info(raw_obj: Variant) -> Dictionary:
	if raw_obj is Dictionary:
		var d: Dictionary = raw_obj
		var meta: Dictionary = d.get("asset_meta", d.get("meta", {})) if (d.get("asset_meta", d.get("meta", {})) is Dictionary) else {}
		var sp: Variant = d.get("snap_points", meta.get("snap_points", []))
		var boxes: Variant = d.get("collision_boxes", meta.get("collision_boxes", []))
		return {
			"id": str(d.get("instance_id", d.get("id", ""))),
			"position": _to_vec3(d.get("position", Vector3.ZERO), Vector3.ZERO),
			"rotation_deg": float(d.get("rotation_deg", 0.0)),
			"snap_points": sp if sp is Array else [],
			"collision_boxes": boxes if boxes is Array else [],
			"meta": meta,
		}
	elif raw_obj is Object:
		var obj: Object = raw_obj
		var id_val: Variant = obj.get("instance_id") if obj.get("instance_id") != null else obj.get("name")
		var pos_val: Variant = obj.get("global_position") if obj.get("global_position") != null else obj.get("position")
		var rot_val: Variant = obj.get("rotation_deg")
		if rot_val == null and obj is Node3D:
			rot_val = (obj as Node3D).rotation_degrees.y
		var meta_val: Variant = obj.get("asset_meta")
		if not (meta_val is Dictionary):
			meta_val = obj.get("meta")
		var meta_dict: Dictionary = meta_val if meta_val is Dictionary else {}
		var sp_val: Variant = obj.get("snap_points")
		if not (sp_val is Array):
			sp_val = meta_dict.get("snap_points", [])
		var boxes_val: Variant = obj.get("collision_boxes")
		if not (boxes_val is Array):
			boxes_val = meta_dict.get("collision_boxes", [])
		return {
			"id": str(id_val if id_val != null else ""),
			"position": _to_vec3(pos_val, Vector3.ZERO),
			"rotation_deg": float(rot_val if rot_val != null else 0.0),
			"snap_points": sp_val if sp_val is Array else [],
			"collision_boxes": boxes_val if boxes_val is Array else [],
			"meta": meta_dict,
		}
	return {
		"id": "",
		"position": Vector3.ZERO,
		"rotation_deg": 0.0,
		"snap_points": [],
		"collision_boxes": [],
		"meta": {},
	}


static func _collides_with_walls(candidate_boxes: Array, floor_index: int, world: Node) -> bool:
	if world == null or not world.has_method("get_wall_aabbs"):
		return false
	var raw_walls: Variant = world.call("get_wall_aabbs", floor_index)
	if not (raw_walls is Array):
		return false

	for wall_entry in (raw_walls as Array):
		var wall_obb: Dictionary = _wall_entry_to_obb(wall_entry)
		if wall_obb.is_empty():
			continue
		for box in candidate_boxes:
			if _obbs_overlap(box, wall_obb):
				return true
	return false


static func _collides_with_placed_objects(
	candidate_boxes: Array,
	floor_index: int,
	world: Node,
	ignored_ids: Array[String]
) -> bool:
	if world == null or not world.has_method("get_placed_objects_on_floor"):
		return false
	var raw_objects: Variant = world.call("get_placed_objects_on_floor", floor_index)
	if not (raw_objects is Array):
		return false

	for raw_obj in (raw_objects as Array):
		var obj_info: Dictionary = _extract_placed_object_info(raw_obj)
		var obj_id: String = str(obj_info.get("id", ""))
		if obj_id in ignored_ids:
			continue

		var meta: Dictionary = obj_info.get("meta", {})
		if meta.is_empty() and not (obj_info.get("collision_boxes", []) as Array).is_empty():
			meta = {"collision_boxes": obj_info["collision_boxes"]}
		var other_boxes: Array = _build_world_boxes(meta, obj_info["position"], float(obj_info["rotation_deg"]))
		for box_a in candidate_boxes:
			for box_b in other_boxes:
				if _obbs_overlap(box_a, box_b):
					return true
	return false


static func _build_world_boxes(asset_meta: Dictionary, origin: Vector3, yaw_deg: float) -> Array:
	var result: Array = []
	var raw_boxes: Variant = asset_meta.get("collision_boxes", [])
	if raw_boxes is Array and not (raw_boxes as Array).is_empty():
		for b in (raw_boxes as Array):
			if not (b is Dictionary):
				continue
			var local_center: Vector3 = Vector3.ZERO
			var size: Vector3 = Vector3.ZERO
			if b.has("min") and b.has("max"):
				var b_min: Vector3 = _to_vec3(b["min"], Vector3.ZERO)
				var b_max: Vector3 = _to_vec3(b["max"], Vector3.ZERO)
				local_center = (b_min + b_max) * 0.5
				size = (b_max - b_min).abs()
			else:
				local_center = _to_vec3(b.get("center", b.get("position", Vector3.ZERO)), Vector3.ZERO)
				size = _to_vec3(b.get("size", b.get("extents", Vector3.ZERO)), Vector3.ZERO)

			if size.x <= 0.0 or size.y <= 0.0 or size.z <= 0.0:
				continue
			var world_center: Vector3 = origin + _rotate_y(local_center, yaw_deg)
			result.append(_make_obb(world_center, size, yaw_deg))
	elif asset_meta.has("bounds_size") or asset_meta.has("size"):
		var fallback_size: Vector3 = _to_vec3(asset_meta.get("bounds_size", asset_meta.get("size", Vector3.ZERO)), Vector3.ZERO)
		if fallback_size.x > 0.0 and fallback_size.y > 0.0 and fallback_size.z > 0.0:
			var center := origin + Vector3(0.0, fallback_size.y * 0.5, 0.0)
			result.append(_make_obb(center, fallback_size, yaw_deg))
	return result


static func _wall_entry_to_obb(entry: Variant) -> Dictionary:
	if entry is AABB:
		var aabb: AABB = entry
		return _make_obb(aabb.position + aabb.size * 0.5, aabb.size, 0.0)
	elif entry is Dictionary:
		var d: Dictionary = entry
		if d.has("aabb") and d["aabb"] is AABB:
			var aabb2: AABB = d["aabb"]
			return _make_obb(aabb2.position + aabb2.size * 0.5, aabb2.size, float(d.get("rotation_deg", 0.0)))
		if d.has("min") and d.has("max"):
			var b_min: Vector3 = _to_vec3(d["min"], Vector3.ZERO)
			var b_max: Vector3 = _to_vec3(d["max"], Vector3.ZERO)
			return _make_obb((b_min + b_max) * 0.5, (b_max - b_min).abs(), float(d.get("rotation_deg", 0.0)))
		if d.has("center") and d.has("size"):
			return _make_obb(_to_vec3(d["center"], Vector3.ZERO), _to_vec3(d["size"], Vector3.ZERO), float(d.get("rotation_deg", 0.0)))
		if d.has("position") and d.has("size"):
			var p: Vector3 = _to_vec3(d["position"], Vector3.ZERO)
			var s: Vector3 = _to_vec3(d["size"], Vector3.ZERO)
			return _make_obb(p + s * 0.5, s, float(d.get("rotation_deg", 0.0)))
	return {}


static func _make_obb(center: Vector3, size: Vector3, yaw_deg: float) -> Dictionary:
	var basis := Basis(Vector3.UP, deg_to_rad(yaw_deg))
	var ax := Vector2(basis.x.x, basis.x.z).normalized()
	var az := Vector2(basis.z.x, basis.z.z).normalized()
	var half := Vector3(
		maxf(0.001, size.x * 0.5 - BOX_OVERLAP_EPSILON),
		maxf(0.001, size.y * 0.5 - BOX_OVERLAP_EPSILON),
		maxf(0.001, size.z * 0.5 - BOX_OVERLAP_EPSILON)
	)
	return {
		"center": center,
		"half": half,
		"ax": ax,
		"az": az,
	}


static func _obbs_overlap(a: Dictionary, b: Dictionary) -> bool:
	var ca: Vector3 = a["center"]
	var cb: Vector3 = b["center"]
	var ha: Vector3 = a["half"]
	var hb: Vector3 = b["half"]

	# 1) Vertical Y interval overlap
	if absf(ca.y - cb.y) >= (ha.y + hb.y):
		return false

	# 2) 2D SAT in XZ plane
	var d := Vector2(cb.x - ca.x, cb.z - ca.z)
	var axes: Array[Vector2] = [a["ax"], a["az"], b["ax"], b["az"]]
	for axis in axes:
		var dist: float = absf(d.dot(axis))
		var proj_a: float = ha.x * absf((a["ax"] as Vector2).dot(axis)) + ha.z * absf((a["az"] as Vector2).dot(axis))
		var proj_b: float = hb.x * absf((b["ax"] as Vector2).dot(axis)) + hb.z * absf((b["az"] as Vector2).dot(axis))
		if dist >= (proj_a + proj_b):
			return false

	return true


static func _rotate_y(v: Vector3, yaw_deg: float) -> Vector3:
	if is_zero_approx(yaw_deg):
		return v
	return Basis(Vector3.UP, deg_to_rad(yaw_deg)) * v


static func _to_vec3(val: Variant, fallback: Vector3) -> Vector3:
	if val is Vector3:
		return val
	if val is Array and (val as Array).size() >= 3:
		var arr: Array = val
		return Vector3(float(arr[0]), float(arr[1]), float(arr[2]))
	if val is Dictionary:
		var d: Dictionary = val
		return Vector3(float(d.get("x", fallback.x)), float(d.get("y", fallback.y)), float(d.get("z", fallback.z)))
	return fallback


static func _to_string_array(val: Variant) -> Array[String]:
	var out: Array[String] = []
	if val is String:
		if not (val as String).is_empty():
			out.append(val)
	elif val is Array:
		for item in (val as Array):
			var s: String = str(item)
			if not s.is_empty():
				out.append(s)
	return out


static func _tags_intersect(a: Array[String], b: Array[String]) -> bool:
	for tag in a:
		if tag in b:
			return true
	return false
