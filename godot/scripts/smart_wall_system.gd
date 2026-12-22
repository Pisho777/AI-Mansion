class_name SmartWallSystem
extends Node

## Level-aware visibility for AI MANSION (replaces the old zoom/side heuristics).
##
## Rules (deterministic, see docs/arte/GODOT-LEVELS-AND-VISIBILITY.md):
##  1. The focus (Master in follow mode, camera pivot in free mode, or the Builder's
##     storey) resolves to a level through WorldLevels: outside every building
##     footprint it is "ground"; inside it is a storey picked by height with hysteresis.
##  2. Level visibility:
##       ground  -> every level visible, roofs included: the house stays closed.
##       storey s >= 0 -> storeys <= s visible, storeys > s and roofs hidden.
##       basement s < 0 -> storeys > s, foundation and roofs hidden; the soil fill of the
##                         Solo level stays as a cut plane around the basement.
##  3. Walls of the active storey are lowered (walls-down stub) only when they hide the
##     floor area the focus can see: line-of-sight segments from sample points around
##     the focus toward the camera are tested against each wall piece AABB, with a wider
##     radius to release a wall (hysteresis) so nothing flickers. Walls of other storeys
##     never change.
##  4. If the focus actor is still hidden by architecture (e.g. Master behind the house
##     while in the garden) it gets an x-ray silhouette instead of opening the house.
##  5. Actors (NPCs, pets) standing on a hidden level have their visuals hidden.
##
## Modes kept from the previous system: smart (LOS cutaway, default), room (walls of
## other rooms down), cutaway (all walls down except exterior back walls), full (no
## wall cut; levels still follow rule 2).

signal visibility_mode_changed(mode_name: String)
signal active_level_changed(level_id: String, storey: int)
signal floor_mode_changed(auto_mode: bool, displayed_storey: int)

enum VisibilityMode { FULL, SMART, ROOM, CUTAWAY }

const MODE_NAMES := {
	VisibilityMode.FULL: "full",
	VisibilityMode.SMART: "smart",
	VisibilityMode.ROOM: "room",
	VisibilityMode.CUTAWAY: "cutaway",
}

const MODE_LABELS := {
	VisibilityMode.FULL: "Visão Completa",
	VisibilityMode.SMART: "Paredes Inteligentes",
	VisibilityMode.ROOM: "Cômodo Focado",
	VisibilityMode.CUTAWAY: "Corte Interno",
}

## Height (floor-relative) a lowered wall keeps, like The Sims "walls down".
const CUT_HEIGHT: float = 0.55
const GROUND := WorldLevels.GROUND_STOREY

## Pictures, clocks, air conditioning...: they hide together with the wall they hang on.
const WALL_MOUNT_GROUP := "wall_mounts"
const WALL_MOUNT_REACH := 0.45

@export var tween_duration: float = 0.18

var mode: VisibilityMode = VisibilityMode.SMART

var _levels: Dictionary = {} # level_id -> BuildingLevel
var _pieces: Array[Dictionary] = []
## PERF-001: pieces grouped by level with the union AABB of each group, rebuilt lazily
## when pieces are added or cleared; lets line-of-sight tests skip whole hidden levels
## and levels the ray never crosses.
var _level_groups: Array[Dictionary] = []
var _level_groups_dirty: bool = true
## Per storey: its pieces and its SMART runs (static after the house is built).
var _storey_cache: Dictionary = {}
## Pieces not standing at full height (cut or animating down), by piece id: only these
## need un-cutting when the active storey changes.
var _lowered_pieces: Dictionary = {}
var _occluders: Array[Dictionary] = []
## Ground cover swapped in basement view (Sims-style ground cut): entries
## {"node": Node3D, "basement": bool}. basement=false nodes (full soil fill) are
## shown above ground; basement=true nodes (soil cut at cellar level) only below.
var _ground_covers: Array[Dictionary] = []
var _actors: Array[Node3D] = []
var _camera_rig: Node3D = null
var _focus_actor: Node3D = null

var _active_storey: int = GROUND
var floor_auto_mode: bool = true
var manual_storey: int = 0
var _last_emitted_auto_mode: bool = true
var _last_emitted_storey: int = GROUND
var _override_storey: int = GROUND
var _override_active: bool = false
var _override_overview: bool = false
var _focus_occluded: bool = false

var _has_last_update: bool = false
var _last_focus_pos: Vector3 = Vector3(INF, INF, INF)
var _last_ortho_size: float = -1.0
var _last_cam_back: Vector3 = Vector3.ZERO
## Wall pieces changed since the things hanging on them (WALL_MOUNT_GROUP) were matched.
var _mounts_dirty: bool = true
var _last_key: String = ""


# ---------------------------------------------------------------- registration

func register_level(level: BuildingLevel) -> void:
	if level != null:
		_levels[level.level_id] = level


func register_wall_piece(pivot: Node3D, level: BuildingLevel, info: Dictionary) -> void:
	if pivot == null or level == null:
		return
	var side := str(info.get("side", ""))
	var outward := Vector3.ZERO
	match side:
		"north":
			outward = Vector3(0, 0, -1)
		"south":
			outward = Vector3(0, 0, 1)
		"west":
			outward = Vector3(-1, 0, 0)
		"east":
			outward = Vector3(1, 0, 0)
	var rooms: Array = info.get("rooms", [])
	_pieces.append({
		"node": pivot,
		"level": level,
		"level_id": level.level_id,
		"storey": level.storey,
		"side": side,
		"outward": outward,
		"exterior": bool(info.get("exterior", false)),
		"rooms": rooms,
		"base": float(info.get("base", 0.0)),
		"height": float(info.get("height", 3.7)),
		"size": info.get("size", Vector3.ONE),
		"run": str(info.get("run", "")),
		"axis": str(info.get("axis", "")),
		"fixed": float(info.get("fixed", 0.0)),
		"cut": false,
		"target_scale_y": 1.0,
		"target_visible": true,
		"tween": null,
		"aabb_cache": null,
		"pid": pivot.get_instance_id(),
		"mounts": [],
	})
	_mounts_dirty = true
	_level_groups_dirty = true
	_storey_cache.clear()


## Non-cuttable occluder (roofs): used for silhouette tests only.
func register_occluder(node: Node3D, level: BuildingLevel, world_aabb: AABB) -> void:
	_occluders.append({"node": node, "level": level, "aabb": world_aabb})


## Ground cover that swaps when the active storey is a basement.
func register_ground_cover(node: Node3D, shown_in_basement: bool) -> void:
	_ground_covers.append({"node": node, "basement": shown_in_basement})
	node.visible = not shown_in_basement


func is_basement_view() -> bool:
	if _override_active and _override_overview:
		return false
	return _active_storey != GROUND and _active_storey < 0


## Legacy API (pre-level system). Registers a wall on the storey `floor_index`.
func register_wall(node: Node3D, room_id: String, floor_index: int, wall_side: String, is_exterior: bool = false, default_height: float = 3.4) -> void:
	var lv := _find_storey_level(floor_index)
	if lv == null:
		return
	register_wall_piece(node, lv, {"rooms": [room_id], "side": wall_side, "exterior": is_exterior, "base": 0.0, "height": default_height, "size": Vector3(1, default_height, 1)})


## Legacy API: floor slabs are now part of their BuildingLevel.
func register_floor_roof(_node: Node3D, _room_id: String, _floor_index: int) -> void:
	pass


func bind_camera(cam_rig: Node3D) -> void:
	_camera_rig = cam_rig


func bind_focus_actor(actor: Node3D) -> void:
	_focus_actor = actor


func register_actor(actor: Node3D) -> void:
	if actor != null and not _actors.has(actor):
		_actors.append(actor)


func unregister_actor(actor: Node3D) -> void:
	_actors.erase(actor)


func clear() -> void:
	for entry in _pieces:
		var tw: Variant = entry.get("tween")
		if tw is Tween and is_instance_valid(tw):
			(tw as Tween).kill()
	_pieces.clear()
	_level_groups.clear()
	_level_groups_dirty = true
	_storey_cache.clear()
	_lowered_pieces.clear()
	_occluders.clear()
	_ground_covers.clear()
	_levels.clear()
	_has_last_update = false
	_last_key = ""
	_active_storey = GROUND
	floor_auto_mode = true
	manual_storey = 0
	_last_emitted_auto_mode = true
	_last_emitted_storey = GROUND


# ---------------------------------------------------------------- modes

func get_mode_name() -> String:
	return MODE_NAMES.get(mode, "smart")


func get_mode_label() -> String:
	return MODE_LABELS.get(mode, "Paredes Inteligentes")


func set_mode_by_name(mode_name: String) -> void:
	var next_mode := mode
	match mode_name.strip_edges().to_lower():
		"full":
			next_mode = VisibilityMode.FULL
		"smart":
			next_mode = VisibilityMode.SMART
		"room":
			next_mode = VisibilityMode.ROOM
		"cutaway":
			next_mode = VisibilityMode.CUTAWAY
		_:
			return
	if next_mode == mode:
		return
	mode = next_mode
	visibility_mode_changed.emit(get_mode_name())
	_refresh_last(true)


func cycle_mode() -> String:
	mode = ((mode as int) + 1) % 4 as VisibilityMode
	visibility_mode_changed.emit(get_mode_name())
	_refresh_last(true)
	return get_mode_name()


## Builder / FloorManager: force the visible storey (overview shows every storey).
func set_view_override(storey: int, overview: bool = false) -> void:
	_override_active = true
	_override_storey = storey
	_override_overview = overview
	_refresh_last(true)


func clear_view_override() -> void:
	if not _override_active:
		return
	_override_active = false
	_override_overview = false
	_refresh_last(true)


# ---------------------------------------------------------------- floor control (Auto / Manual)

func _min_storey() -> int:
	var m: int = int(MansionPlan.STOREYS[0])
	for s in MansionPlan.STOREYS:
		m = mini(m, int(s))
	return m


func _max_storey() -> int:
	var m: int = int(MansionPlan.STOREYS[0])
	for s in MansionPlan.STOREYS:
		m = maxi(m, int(s))
	return m


func set_floor_auto_mode(enabled: bool) -> void:
	if floor_auto_mode == enabled:
		return
	floor_auto_mode = enabled
	if _has_last_update:
		_refresh_last(true)
	else:
		_last_emitted_auto_mode = floor_auto_mode
		_last_emitted_storey = _active_storey
		floor_mode_changed.emit(floor_auto_mode, _active_storey)


func set_manual_storey(storey: int) -> void:
	var clamped := clampi(storey, _min_storey(), _max_storey())
	var changed := floor_auto_mode or manual_storey != clamped or _active_storey != clamped
	floor_auto_mode = false
	manual_storey = clamped
	if _has_last_update:
		_refresh_last(true)
	elif changed:
		var storey_changed := _active_storey != manual_storey
		_active_storey = manual_storey
		_apply_level_visibility()
		_apply_actor_visibility()
		if storey_changed:
			active_level_changed.emit(get_active_level_id(), _active_storey)
		_last_emitted_auto_mode = floor_auto_mode
		_last_emitted_storey = _active_storey
		floor_mode_changed.emit(floor_auto_mode, _active_storey)


func step_manual_storey(delta: int) -> void:
	var base_storey := manual_storey
	if floor_auto_mode:
		base_storey = 0 if _active_storey == GROUND else _active_storey
	var storeys := MansionPlan.STOREYS
	var idx := storeys.find(base_storey)
	if idx == -1:
		idx = storeys.find(0)
		if idx == -1:
			idx = 0
	var next_idx := clampi(idx + delta, 0, storeys.size() - 1)
	set_manual_storey(int(storeys[next_idx]))


func get_displayed_storey() -> int:
	return _active_storey


func is_floor_auto_mode() -> bool:
	return floor_auto_mode


# ---------------------------------------------------------------- queries

func get_active_storey() -> int:
	return _active_storey


func get_active_level_id() -> String:
	return WorldLevels.LEVEL_GROUND if _active_storey == GROUND else WorldLevels.storey_level_id(_active_storey)


func is_level_visible(level_id: String) -> bool:
	var lv: BuildingLevel = _levels.get(level_id)
	return lv != null and lv.is_shown()


func is_wall_cut(pivot: Node3D) -> bool:
	for p in _pieces:
		if p["node"] == pivot:
			return bool(p["cut"])
	return false


func get_cut_wall_names() -> Array[String]:
	var out: Array[String] = []
	for p in _pieces:
		if p["cut"] and is_instance_valid(p["node"]):
			out.append((p["node"] as Node3D).name)
	return out


func get_wall_pieces_on_level(level_id: String) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for p in _pieces:
		if p["level_id"] == level_id:
			out.append(p)
	return out


func is_focus_occluded() -> bool:
	return _focus_occluded


func get_levels() -> Dictionary:
	return _levels


# ---------------------------------------------------------------- update

func _refresh_last(force: bool) -> void:
	if _has_last_update:
		update_visibility(_last_focus_pos, "", 0, _last_ortho_size, force)


## Main entry point (signature kept from the previous system). `focus_floor` is only
## used when nothing better is known; the storey comes from WorldLevels.
func update_visibility(focus_pos: Vector3, focus_room_id: String, _focus_floor: int, ortho_size: float, force: bool = false) -> void:
	var cam_back := _camera_back()
	var storey: int
	if _override_active:
		storey = _override_storey
	elif not floor_auto_mode:
		storey = manual_storey
	else:
		storey = WorldLevels.storey_for_position(focus_pos, _active_storey)
	var moved := focus_pos.distance_squared_to(_last_focus_pos) > 0.15 * 0.15
	var key := "%d|%d|%s|%s|%s|%d" % [mode, storey, str(floor_auto_mode), str(_override_overview), str(_override_active), int(ortho_size * 2.0)]
	if not force and not moved and key == _last_key and cam_back.is_equal_approx(_last_cam_back):
		return
	_has_last_update = true
	_last_key = key
	_last_focus_pos = focus_pos
	_last_ortho_size = ortho_size
	_last_cam_back = cam_back

	var storey_changed := storey != _active_storey
	_active_storey = storey
	_apply_level_visibility()

	var room_id := focus_room_id
	if room_id == "":
		room_id = MansionEnvironmentBuilder.get_room_id_for_position(focus_pos)
	_apply_wall_cuts(focus_pos, room_id, ortho_size, cam_back)
	_apply_actor_visibility()
	_update_focus_silhouette(cam_back)
	if storey_changed:
		active_level_changed.emit(get_active_level_id(), _active_storey)
	if floor_auto_mode != _last_emitted_auto_mode or _active_storey != _last_emitted_storey:
		_last_emitted_auto_mode = floor_auto_mode
		_last_emitted_storey = _active_storey
		floor_mode_changed.emit(floor_auto_mode, _active_storey)


func compute_level_visible(level: BuildingLevel) -> bool:
	if _override_active and _override_overview:
		return level.kind != WorldLevels.Kind.ROOF
	var s := _active_storey
	if s == GROUND:
		return true
	match level.kind:
		WorldLevels.Kind.ROOF:
			return false
		WorldLevels.Kind.GROUND:
			return true
		WorldLevels.Kind.FOUNDATION:
			return s >= 0
		WorldLevels.Kind.BASEMENT, WorldLevels.Kind.STOREY:
			return level.storey <= s
	return true


func _apply_level_visibility() -> void:
	for lv: BuildingLevel in _levels.values():
		if is_instance_valid(lv):
			lv.set_level_visible(compute_level_visible(lv))
	var below := is_basement_view()
	for c in _ground_covers:
		var n: Node3D = c["node"]
		if is_instance_valid(n):
			n.visible = bool(c["basement"]) == below


func _camera_back() -> Vector3:
	if _camera_rig != null and is_instance_valid(_camera_rig):
		if _camera_rig.has_method("get_target_cam_back"):
			var tb: Variant = _camera_rig.call("get_target_cam_back")
			if tb is Vector3 and (tb as Vector3).length_squared() > 0.001:
				return (tb as Vector3).normalized()
		var b := _camera_rig.global_transform.basis.z
		if b.length_squared() > 0.001:
			return b.normalized()
	return Basis.from_euler(Vector3(deg_to_rad(IsometricCameraRig.ISO_PITCH_DEG), deg_to_rad(IsometricCameraRig.ISO_YAW_DEG), 0.0)).z.normalized()


static func piece_world_aabb(p: Dictionary) -> AABB:
	var node: Node3D = p["node"]
	var lv: BuildingLevel = p["level"]
	var size: Vector3 = p["size"]
	var origin := node.position + lv.position
	if node.is_inside_tree():
		origin = node.get_parent().global_transform * node.position
	return AABB(Vector3(origin.x - size.x * 0.5, origin.y, origin.z - size.z * 0.5), size)


## PERF-001: wall pieces never move after the house is built (cuts only tween scale.y,
## which the AABB ignores), so each piece's world AABB is computed once and reused by
## every wall-cut pass and line-of-sight test (527 pieces: ~0.46 ms per full pass before).
func _piece_aabb(p: Dictionary) -> AABB:
	var cached: Variant = p.get("aabb_cache")
	if cached is AABB:
		return cached
	var bb := piece_world_aabb(p)
	if (p["node"] as Node3D).is_inside_tree():
		p["aabb_cache"] = bb
	return bb


## Drops the cached AABBs (call if wall pieces are ever moved after registration).
func invalidate_piece_aabbs() -> void:
	for p in _pieces:
		p["aabb_cache"] = null
	_level_groups_dirty = true
	_storey_cache.clear()


## Pieces of one storey plus their SMART wall runs, built once per storey.
func _storey_entry(storey: int) -> Dictionary:
	if _storey_cache.has(storey):
		return _storey_cache[storey]
	var pieces: Array[Dictionary] = []
	for p in _pieces:
		if int(p["storey"]) == storey:
			pieces.append(p)
	var entry := {"pieces": pieces, "runs": []}
	var all_placed := true
	for p in pieces:
		if not is_instance_valid(p["node"]) or not (p["node"] as Node3D).is_inside_tree():
			all_placed = false
			break
	if all_placed:
		entry["runs"] = _build_runs(pieces)
		_storey_cache[storey] = entry
	return entry


## SMART wall runs of one storey with each piece's XZ box packed as
## [min_x, max_x, min_z, max_z]. Same grouping, axis and line rules as the per-update
## code in _apply_front_wall_cuts, computed once.
func _build_runs(pieces: Array[Dictionary]) -> Array:
	var runs := {}
	var order: Array = []
	for i in range(pieces.size()):
		var p := pieces[i]
		var key: String = p["run"]
		if key == "":
			key = "piece_%d" % i
		if not runs.has(key):
			runs[key] = {"pieces": [] as Array[Dictionary], "boxes": PackedFloat32Array()}
			order.append(key)
		var r: Dictionary = runs[key]
		(r["pieces"] as Array[Dictionary]).append(p)
		var bb := _piece_aabb(p)
		# Packed arrays are copied when read from a Dictionary: modify a local, store it back.
		var boxes: PackedFloat32Array = r["boxes"]
		boxes.append_array(PackedFloat32Array([bb.position.x, bb.end.x, bb.position.z, bb.end.z]))
		r["boxes"] = boxes
	var out: Array = []
	for key in order:
		var r: Dictionary = runs[key]
		var first: Dictionary = (r["pieces"] as Array[Dictionary])[0]
		var axis: String = first["axis"]
		var line: float = first["fixed"]
		if axis == "":
			var bb0 := _piece_aabb(first)
			var c := bb0.get_center()
			var ow: Vector3 = first["outward"]
			if ow.length_squared() > 0.01:
				axis = "x" if absf(ow.z) >= absf(ow.x) else "z"
			else:
				axis = "x" if bb0.size.x >= bb0.size.z else "z"
			line = c.z if axis == "x" else c.x
		r["axis_x"] = axis == "x"
		r["line"] = line
		out.append(r)
	return out


func _get_level_groups() -> Array[Dictionary]:
	if not _level_groups_dirty:
		return _level_groups
	_level_groups.clear()
	var by_level := {}
	for p in _pieces:
		if not is_instance_valid(p["node"]) or not (p["node"] as Node3D).is_inside_tree():
			# Not placed yet: keep the groups dirty so they are rebuilt once it is.
			return _ungrouped_fallback()
		var lv: Variant = p["level"]
		var key: int = (lv as Object).get_instance_id() if is_instance_valid(lv) else 0
		if not by_level.has(key):
			var g := {"level": lv, "pieces": [] as Array[Dictionary], "aabb": _piece_aabb(p)}
			by_level[key] = g
			_level_groups.append(g)
		var grp: Dictionary = by_level[key]
		(grp["pieces"] as Array[Dictionary]).append(p)
		grp["aabb"] = (grp["aabb"] as AABB).merge(_piece_aabb(p))
	_level_groups_dirty = false
	return _level_groups


func _ungrouped_fallback() -> Array[Dictionary]:
	_level_groups.clear()
	return [{"level": null, "pieces": _pieces, "aabb": AABB(Vector3(-1e6, -1e6, -1e6), Vector3(2e6, 2e6, 2e6))}]


## Floor sample points around the focus that the focus can see directly.
func _visible_samples(focus: Vector3, active: Array[Dictionary], radius: float, cam_back: Vector3) -> Array[Vector3]:
	var right := Vector3(cam_back.z, 0.0, -cam_back.x).normalized()
	var fwd := Vector3(-cam_back.x, 0.0, -cam_back.z).normalized()
	var floor_y := WorldLevels.storey_elevation(_active_storey)
	var out: Array[Vector3] = []
	for lat: float in [0.0, -0.5, 0.5, -1.0, 1.0]:
		for dep: float in [0.0, -0.6, 0.4]:
			var p := Vector3(focus.x, floor_y + 0.25, focus.z) + right * (lat * radius) + fwd * (dep * radius)
			if not (lat == 0.0 and dep == 0.0):
				var blocked := false
				var from := Vector3(focus.x, floor_y + 0.25, focus.z)
				for w in active:
					if (w["aabb"] as AABB).intersects_segment(from, p):
						blocked = true
						break
				if blocked:
					continue
			out.append(p)
	return out


func _walls_hiding(samples: Array[Vector3], active: Array[Dictionary], cam_back: Vector3) -> Dictionary:
	var hit := {}
	for sp in samples:
		for hgt: float in [0.0, 1.25]:
			var a := sp + Vector3(0.0, hgt, 0.0)
			var b := a + cam_back * 40.0
			for i in range(active.size()):
				if hit.has(i):
					continue
				if (active[i]["aabb"] as AABB).intersects_segment(a, b):
					hit[i] = true
	return hit


func _apply_wall_cuts(focus: Vector3, room_id: String, ortho_size: float, cam_back: Vector3) -> void:
	var active: Array[Dictionary] = []
	var active_pieces: Array[Dictionary] = []
	var storey_cuts := _active_storey != GROUND and not (_override_active and _override_overview)
	# Pieces off the active storey stand up. Only lowered ones need it (_set_cut(p, false)
	# on a standing piece changes nothing), so this no longer walks all 527 pieces.
	for p in _lowered_pieces.values():
		if not (storey_cuts and int(p["storey"]) == _active_storey):
			if is_instance_valid(p["node"]):
				_set_cut(p, false)
			else:
				_lowered_pieces.erase(p["pid"])
	if not storey_cuts:
		return
	var entry := _storey_entry(_active_storey)
	var back_xz := Vector3(cam_back.x, 0.0, cam_back.z).normalized()
	# SMART fast path: cached runs, no per-update piece arrays.
	if mode == VisibilityMode.SMART and not (entry["runs"] as Array).is_empty():
		_apply_front_wall_cuts_cached(focus, entry["runs"], back_xz, maxf(6.0, ortho_size * 0.9))
		return
	for p in entry["pieces"]:
		if not is_instance_valid(p["node"]):
			continue
		active.append({"aabb": _piece_aabb(p)})
		active_pieces.append(p)

	if active_pieces.is_empty():
		return

	match mode:
		VisibilityMode.FULL:
			for p in active_pieces:
				_set_cut(p, false)
		VisibilityMode.CUTAWAY:
			for p in active_pieces:
				var keep: bool = p["exterior"] and (p["outward"] as Vector3).dot(back_xz) < -0.1
				_set_cut(p, not keep)
		VisibilityMode.ROOM:
			for i in range(active_pieces.size()):
				var p := active_pieces[i]
				var c: Vector3 = (active[i]["aabb"] as AABB).get_center()
				var behind := (c - focus).dot(back_xz) < 0.0
				var back_ext: bool = p["exterior"] and (p["outward"] as Vector3).dot(back_xz) < -0.1
				var own_room: bool = (p["rooms"] as Array).has(room_id)
				_set_cut(p, not (back_ext or (own_room and behind)))
		_:
			_apply_front_wall_cuts(focus, active_pieces, active, back_xz, maxf(6.0, ortho_size * 0.9))


## SMART mode (VIS-LVL-02): Sims-style "walls down" decided per wall run, not per
## piece. A run on the active storey that stands between the camera and the focus
## line (south/east of the focus for the default view) is lowered as a whole, piers,
## sills, glass and lintels together, so no lone window or pier is left standing.
## Runs behind the focus (the back walls of the room) stay up. A run that is already
## down stays down until the focus is clearly past it (hysteresis), so walking along a
## wall line never flickers. Pieces without a run fall back to the same test on their
## own center line.
const RUN_CUT_MARGIN: float = 0.25
const RUN_RELEASE_MARGIN: float = 0.9

func _apply_front_wall_cuts(focus: Vector3, active_pieces: Array[Dictionary], active: Array[Dictionary], back_xz: Vector3, view_radius: float) -> void:
	var entry := _storey_entry(_active_storey)
	var cached_runs: Array = entry["runs"]
	if not cached_runs.is_empty() and (entry["pieces"] as Array).size() == active_pieces.size():
		_apply_front_wall_cuts_cached(focus, cached_runs, back_xz, view_radius)
		return
	var runs := {}
	for i in range(active_pieces.size()):
		var p := active_pieces[i]
		var key: String = p["run"]
		if key == "":
			key = "piece_%d" % i
		if not runs.has(key):
			runs[key] = []
		(runs[key] as Array).append(i)
	for key in runs.keys():
		var idxs: Array = runs[key]
		var first := active_pieces[int(idxs[0])]
		var axis: String = first["axis"]
		var line: float = first["fixed"]
		if axis == "":
			var bb0 := active[int(idxs[0])]["aabb"] as AABB
			var c := bb0.get_center()
			var ow: Vector3 = first["outward"]
			if ow.length_squared() > 0.01:
				axis = "x" if absf(ow.z) >= absf(ow.x) else "z"
			else:
				axis = "x" if bb0.size.x >= bb0.size.z else "z"
			line = c.z if axis == "x" else c.x
		var ahead: float
		if axis == "x":
			ahead = (line - focus.z) * signf(back_xz.z if absf(back_xz.z) > 0.01 else 1.0)
		else:
			ahead = (line - focus.x) * signf(back_xz.x if absf(back_xz.x) > 0.01 else 1.0)
		var was_cut := false
		for i in idxs:
			if bool(active_pieces[int(i)]["cut"]):
				was_cut = true
				break
		# Only runs that reach the area on screen around the focus; far walls stay up
		# (they are off screen, and the house keeps its shape around the player).
		var near_dist := INF
		for i in idxs:
			var bb := active[int(i)]["aabb"] as AABB
			var dx := maxf(0.0, maxf(bb.position.x - focus.x, focus.x - bb.end.x))
			var dz := maxf(0.0, maxf(bb.position.z - focus.z, focus.z - bb.end.z))
			near_dist = minf(near_dist, sqrt(dx * dx + dz * dz))
		var in_view := near_dist <= view_radius or (was_cut and near_dist <= view_radius + 1.5)
		var cut := in_view and (ahead > -RUN_CUT_MARGIN or (was_cut and ahead > -RUN_RELEASE_MARGIN))
		for i in idxs:
			_set_cut(active_pieces[int(i)], cut)


## Fast path of _apply_front_wall_cuts over the cached runs (identical decisions).
func _apply_front_wall_cuts_cached(focus: Vector3, runs: Array, back_xz: Vector3, view_radius: float) -> void:
	var sz := signf(back_xz.z if absf(back_xz.z) > 0.01 else 1.0)
	var sx := signf(back_xz.x if absf(back_xz.x) > 0.01 else 1.0)
	var fx := focus.x
	var fz := focus.z
	for r in runs:
		var pieces: Array[Dictionary] = r["pieces"]
		var line: float = r["line"]
		var ahead: float = (line - fz) * sz if r["axis_x"] else (line - fx) * sx
		var was_cut := false
		for p in pieces:
			if p["cut"]:
				was_cut = true
				break
		var boxes: PackedFloat32Array = r["boxes"]
		var near_sq := INF
		var k := 0
		while k < boxes.size():
			var dx := maxf(0.0, maxf(boxes[k] - fx, fx - boxes[k + 1]))
			var dz := maxf(0.0, maxf(boxes[k + 2] - fz, fz - boxes[k + 3]))
			near_sq = minf(near_sq, dx * dx + dz * dz)
			k += 4
		var near_dist := sqrt(near_sq)
		var in_view := near_dist <= view_radius or (was_cut and near_dist <= view_radius + 1.5)
		var cut := in_view and (ahead > -RUN_CUT_MARGIN or (was_cut and ahead > -RUN_RELEASE_MARGIN))
		for p in pieces:
			if bool(p["cut"]) != cut:
				_set_cut(p, cut)


## Gives each thing hanging on a wall to the nearest wall piece of its storey.
func _attach_wall_mounts() -> void:
	_mounts_dirty = false
	if not is_inside_tree():
		return
	for p in _pieces:
		(p["mounts"] as Array).clear()
	for m: Node3D in get_tree().get_nodes_in_group(WALL_MOUNT_GROUP):
		var best: Dictionary = {}
		var best_dist := WALL_MOUNT_REACH
		for p in _pieces:
			if not is_instance_valid(p["node"]):
				continue
			var box := _piece_aabb(p)
			var at := m.global_position
			var dist := at.distance_to(at.clamp(box.position, box.end))
			if dist < best_dist:
				best = p
				best_dist = dist
		if not best.is_empty():
			(best["mounts"] as Array).append(m)


func _set_cut(p: Dictionary, cut: bool) -> void:
	# Targets depend only on `cut` and the piece's static base/height, and are always set
	# together with "cut", so an unchanged flag means nothing to do.
	if bool(p["cut"]) == cut:
		return
	var base: float = p["base"]
	var height: float = maxf(0.01, p["height"])
	var target_scale := 1.0
	var target_visible := true
	if cut:
		if base >= CUT_HEIGHT - 0.01:
			target_scale = 0.02
			target_visible = false
		else:
			target_scale = clampf((CUT_HEIGHT - base) / height, 0.02, 1.0)
	p["cut"] = cut
	if _mounts_dirty:
		_attach_wall_mounts()
	for m: Variant in p["mounts"]:
		if is_instance_valid(m):
			(m as Node3D).visible = not cut
	if cut or target_scale != 1.0 or not target_visible:
		_lowered_pieces[p["pid"]] = p
	else:
		_lowered_pieces.erase(p["pid"])
	if is_equal_approx(float(p["target_scale_y"]), target_scale) and bool(p["target_visible"]) == target_visible:
		return
	p["target_scale_y"] = target_scale
	p["target_visible"] = target_visible
	var node: Node3D = p["node"]
	var old: Variant = p.get("tween")
	if old is Tween and is_instance_valid(old):
		(old as Tween).kill()
		p["tween"] = null
	if not is_inside_tree() or not node.is_inside_tree():
		node.scale.y = target_scale
		node.visible = target_visible
		return
	if target_visible:
		node.visible = true
	var tw := node.create_tween()
	tw.set_trans(Tween.TRANS_CUBIC)
	tw.set_ease(Tween.EASE_OUT)
	tw.tween_property(node, "scale:y", target_scale, tween_duration)
	if not target_visible:
		tw.finished.connect(func() -> void:
			if is_instance_valid(node) and not bool(p.get("target_visible", true)):
				node.visible = false
		)
	p["tween"] = tw


func _actor_level_visible(actor: Node3D) -> bool:
	var pos := actor.global_position if actor.is_inside_tree() else actor.position
	var s := WorldLevels.storey_for_position(pos)
	if s == GROUND:
		return true
	var lv := _find_storey_level(s)
	return lv == null or lv.is_shown()


func _apply_actor_visibility() -> void:
	for a in _actors:
		if not is_instance_valid(a):
			continue
		var show := _actor_level_visible(a)
		if a.has_method("set_level_visible"):
			a.call("set_level_visible", show)
		else:
			for c in a.get_children():
				if c is Node3D and not (c is CollisionShape3D):
					(c as Node3D).visible = show
			a.set_meta("level_visible", show)


func _update_focus_silhouette(cam_back: Vector3) -> void:
	var occluded := false
	if _focus_actor != null and is_instance_valid(_focus_actor) and not _override_active:
		occluded = _line_of_sight_blocked(_focus_actor.global_position + Vector3(0.0, 0.9, 0.0), cam_back)
	_focus_occluded = occluded
	if _focus_actor != null and is_instance_valid(_focus_actor) and _focus_actor.has_method("set_xray"):
		_focus_actor.call("set_xray", occluded)


## True when a visible (uncut) wall piece or a shown roof stands between `point` and
## the camera.
func _line_of_sight_blocked(point: Vector3, cam_back: Vector3) -> bool:
	var b := point + cam_back * 60.0
	for g in _get_level_groups():
		var glv: Variant = g["level"]
		if glv != null and is_instance_valid(glv) and not (glv as BuildingLevel).is_shown():
			continue
		if not (g["aabb"] as AABB).intersects_segment(point, b):
			continue
		for p in g["pieces"]:
			var node: Node3D = p["node"]
			if not is_instance_valid(node) or p["cut"]:
				continue
			# Cheap geometric test first; the tree-walking visibility checks only run on hits.
			if not _piece_aabb(p).intersects_segment(point, b):
				continue
			if not node.is_visible_in_tree():
				continue
			return true
	for o in _occluders:
		var lv: BuildingLevel = o["level"]
		if lv != null and lv.is_shown() and (o["aabb"] as AABB).intersects_segment(point, b):
			return true
	return false


## Whether the camera can actually see `actor` (its level is shown and no wall or
## roof hides it). Used to hide floating name tags of agents that are inside the
## house when the Master looks at it from the garden (VIS-AFK-03).
func is_actor_seen(actor: Node3D) -> bool:
	if actor == null or not is_instance_valid(actor) or not actor.is_inside_tree():
		return false
	if not _actor_level_visible(actor):
		return false
	return not _line_of_sight_blocked(actor.global_position + Vector3(0.0, 0.9, 0.0), _camera_back())


func _find_storey_level(storey: int) -> BuildingLevel:
	for lv: BuildingLevel in _levels.values():
		if is_instance_valid(lv) and (lv.kind == WorldLevels.Kind.STOREY or lv.kind == WorldLevels.Kind.BASEMENT) and lv.storey == storey:
			return lv
	return null
