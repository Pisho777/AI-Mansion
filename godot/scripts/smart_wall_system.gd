class_name SmartWallSystem
extends Node

## Sims-style intelligent wall & upper-floor visibility manager for AI MANSION.
## Caches visibility state by (mode, focus_room_id, focus_floor, zoom_tier) to avoid
## per-frame rebuilds and smoothly tweens wall scale.y anchored at Y=0 without flickering.

signal visibility_mode_changed(mode_name: String)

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

@export var tween_duration: float = 0.18

var mode: VisibilityMode = VisibilityMode.SMART

var _walls: Array[Dictionary] = []
var _floor_roofs: Array[Dictionary] = []
var _last_state_key: String = ""
var _has_last_update: bool = false
var _last_focus_pos: Vector3 = Vector3.ZERO
var _last_focus_room_id: String = ""
var _last_focus_floor: int = 0
var _last_ortho_size: float = 7.5


func register_wall(
	node: Node3D,
	room_id: String,
	floor_index: int,
	wall_side: String,
	is_exterior: bool = false,
	default_height: float = 3.4
) -> void:
	if node == null:
		return
	_walls.append({
		"node": node,
		"room_id": room_id,
		"floor_index": floor_index,
		"wall_side": wall_side,
		"is_exterior": is_exterior,
		"default_height": default_height,
		"target_scale_y": -1.0,
		"target_visible": node.visible,
		"tween": null,
	})


func register_floor_roof(node: Node3D, room_id: String, floor_index: int) -> void:
	if node == null:
		return
	_floor_roofs.append({
		"node": node,
		"room_id": room_id,
		"floor_index": floor_index,
		"target_visible": null,
	})


func clear() -> void:
	for entry in _walls:
		var tw: Variant = entry.get("tween")
		if tw is Tween and is_instance_valid(tw):
			(tw as Tween).kill()
	_walls.clear()
	_floor_roofs.clear()
	_last_state_key = ""
	_has_last_update = false


func get_mode_name() -> String:
	return MODE_NAMES.get(mode, "smart")


func get_mode_label() -> String:
	return MODE_LABELS.get(mode, "Paredes Inteligentes")


func set_mode_by_name(mode_name: String) -> void:
	var normalized := mode_name.strip_edges().to_lower()
	var next_mode := mode
	match normalized:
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
	if _has_last_update:
		update_visibility(_last_focus_pos, _last_focus_room_id, _last_focus_floor, _last_ortho_size, true)


func cycle_mode() -> String:
	mode = ((mode as int) + 1) % 4 as VisibilityMode
	var mode_name := get_mode_name()
	visibility_mode_changed.emit(mode_name)
	if _has_last_update:
		update_visibility(_last_focus_pos, _last_focus_room_id, _last_focus_floor, _last_ortho_size, true)
	return mode_name


func update_visibility(
	focus_pos: Vector3,
	focus_room_id: String,
	focus_floor: int,
	ortho_size: float,
	force: bool = false
) -> void:
	var zoom_tier := _get_zoom_tier(ortho_size)
	var hide_upper_for_ground := (focus_floor == 0 and ortho_size < 16.5)
	var state_key := "%d|%s|%d|%s|%s" % [mode, focus_room_id, focus_floor, zoom_tier, str(hide_upper_for_ground)]

	if not force and state_key == _last_state_key:
		return

	_last_state_key = state_key
	_has_last_update = true
	_last_focus_pos = focus_pos
	_last_focus_room_id = focus_room_id
	_last_focus_floor = focus_floor
	_last_ortho_size = ortho_size

	for entry in _floor_roofs:
		var node: Node3D = entry.get("node")
		if not is_instance_valid(node):
			continue
		var target_visible := _compute_floor_roof_target(entry, focus_floor, ortho_size)
		_apply_floor_roof_target(entry, target_visible)

	for entry in _walls:
		var node: Node3D = entry.get("node")
		if not is_instance_valid(node):
			continue
		var result := _compute_wall_target(entry, focus_pos, focus_room_id, focus_floor, ortho_size)
		_apply_wall_target(entry, result["scale_y"], result["visible"])


func _get_zoom_tier(ortho_size: float) -> String:
	if ortho_size >= 16.0:
		return "estate"
	if ortho_size >= 9.0:
		return "architectural"
	return "room"


func _is_camera_facing_interior(node: Node3D, wall_side: String, focus_pos: Vector3) -> bool:
	var wall_pos := node.global_position if node.is_inside_tree() else node.position
	if wall_side == "interior_z":
		return wall_pos.z > focus_pos.z + 0.3
	if wall_side == "interior_x":
		return wall_pos.x > focus_pos.x + 0.3
	return false


func _compute_floor_roof_target(entry: Dictionary, focus_floor: int, ortho_size: float) -> bool:
	var floor_index: int = entry.get("floor_index", 0)
	match mode:
		VisibilityMode.FULL:
			return true
		VisibilityMode.SMART:
			if focus_floor == 0 and ortho_size < 16.5:
				return floor_index <= 0
			if focus_floor >= 1:
				return floor_index <= focus_floor
			return true
		VisibilityMode.ROOM, VisibilityMode.CUTAWAY:
			return floor_index <= focus_floor
	return true


func _compute_wall_target(
	entry: Dictionary,
	focus_pos: Vector3,
	focus_room_id: String,
	focus_floor: int,
	ortho_size: float
) -> Dictionary:
	var node: Node3D = entry["node"]
	var room_id: String = entry.get("room_id", "")
	var floor_index: int = entry.get("floor_index", 0)
	var wall_side: String = entry.get("wall_side", "north")
	var is_exterior: bool = entry.get("is_exterior", false)

	var is_back_wall := wall_side == "north" or wall_side == "west"
	var is_front_wall := wall_side == "south" or wall_side == "east"

	match mode:
		VisibilityMode.FULL:
			if is_front_wall:
				return {"scale_y": 0.22, "visible": true}
			return {"scale_y": 1.0, "visible": true}

		VisibilityMode.SMART:
			if floor_index > focus_floor:
				if focus_floor == 0 and ortho_size < 16.5:
					# Keep outer back shell in architectural zoom for 2-story silhouette; hide occluders.
					if is_exterior and is_back_wall and ortho_size >= 9.0:
						return {"scale_y": 1.0, "visible": true}
					return {"scale_y": 0.02, "visible": false}
				if is_front_wall:
					return {"scale_y": 0.22, "visible": true}
				return {"scale_y": 1.0, "visible": true}

			if floor_index < focus_floor:
				if is_front_wall:
					return {"scale_y": 0.22, "visible": true}
				return {"scale_y": 1.0, "visible": true}

			# Active floor
			if is_back_wall:
				return {"scale_y": 1.0, "visible": true}
			if is_front_wall:
				return {"scale_y": 0.18, "visible": true}
			# Interior wall (interior_z / interior_x)
			if _is_camera_facing_interior(node, wall_side, focus_pos):
				return {"scale_y": 0.18, "visible": true}
			if focus_room_id == "" and ortho_size >= 9.0:
				return {"scale_y": 0.18, "visible": true}
			return {"scale_y": 1.0, "visible": true}

		VisibilityMode.ROOM:
			if floor_index > focus_floor:
				return {"scale_y": 0.02, "visible": false}
			if floor_index < focus_floor:
				if is_front_wall:
					return {"scale_y": 0.22, "visible": true}
				return {"scale_y": 1.0, "visible": true}

			if room_id == focus_room_id and focus_room_id != "":
				if is_back_wall:
					return {"scale_y": 1.0, "visible": true}
				if is_front_wall:
					return {"scale_y": 0.15, "visible": true}
				if _is_camera_facing_interior(node, wall_side, focus_pos):
					return {"scale_y": 0.15, "visible": true}
				return {"scale_y": 1.0, "visible": true}

			if is_exterior and is_back_wall:
				return {"scale_y": 0.45, "visible": true}
			return {"scale_y": 0.15, "visible": true}

		VisibilityMode.CUTAWAY:
			if floor_index > focus_floor:
				return {"scale_y": 0.02, "visible": false}
			if is_back_wall:
				return {"scale_y": 1.0, "visible": true}
			return {"scale_y": 0.15, "visible": true}

	return {"scale_y": 1.0, "visible": true}


func _apply_floor_roof_target(entry: Dictionary, target_visible: bool) -> void:
	var prev_target: Variant = entry.get("target_visible")
	if prev_target != null and prev_target == target_visible:
		return
	entry["target_visible"] = target_visible
	var node: Node3D = entry["node"]
	node.visible = target_visible


func _apply_wall_target(entry: Dictionary, target_scale_y: float, target_visible: bool) -> void:
	var prev_scale: float = entry.get("target_scale_y", -1.0)
	var prev_visible: bool = entry.get("target_visible", true)
	if is_equal_approx(prev_scale, target_scale_y) and prev_visible == target_visible:
		return

	entry["target_scale_y"] = target_scale_y
	entry["target_visible"] = target_visible

	var node: Node3D = entry["node"]
	var old_tween: Variant = entry.get("tween")
	if old_tween is Tween and is_instance_valid(old_tween):
		(old_tween as Tween).kill()
		entry["tween"] = null

	if not is_inside_tree() or not node.is_inside_tree():
		node.scale.y = target_scale_y
		node.visible = target_visible
		return

	if target_visible:
		node.visible = true

	var tw := node.create_tween()
	tw.set_trans(Tween.TRANS_CUBIC)
	tw.set_ease(Tween.EASE_OUT)
	tw.tween_property(node, "scale:y", target_scale_y, tween_duration)
	if not target_visible:
		tw.finished.connect(func() -> void:
			if is_instance_valid(node) and not entry.get("target_visible", true):
				node.visible = false
		)
	entry["tween"] = tw
