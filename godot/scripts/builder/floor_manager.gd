class_name FloorManager
extends Node

## Manages fixed metric floor levels (Floor 0: Y=0.0m, Floor 1: Y=4.50m),
## double-height void zones, and Sims-style floor visibility transitions
## without reloading scenes or losing character positions.

signal active_floor_changed(floor_index: int)
signal floor_view_mode_changed(view_mode: int)

var active_floor: int = BuilderConstants.FLOOR_0_INDEX
var view_mode: int = BuilderConstants.FloorViewMode.FLOOR_0_ONLY

var _floor_0_nodes: Array[Node3D] = []
var _floor_1_nodes: Array[Node3D] = []
var _camera_rig: IsometricCameraRig = null
var _smart_walls: SmartWallSystem = null
var _builder_world: Node = null

func bind_systems(cam_rig: IsometricCameraRig, smart_walls: SmartWallSystem, builder_world: Node) -> void:
	_camera_rig = cam_rig
	_smart_walls = smart_walls
	_builder_world = builder_world

func register_floor_node(node: Node3D, floor_index: int) -> void:
	if node == null:
		return
	if floor_index == BuilderConstants.FLOOR_1_INDEX:
		if not _floor_1_nodes.has(node):
			_floor_1_nodes.append(node)
	else:
		if not _floor_0_nodes.has(node):
			_floor_0_nodes.append(node)

func clear_registered_nodes() -> void:
	_floor_0_nodes.clear()
	_floor_1_nodes.clear()

func set_active_floor(floor_index: int, sync_view: bool = true) -> void:
	var clamped := BuilderConstants.FLOOR_1_INDEX if floor_index >= 1 else BuilderConstants.FLOOR_0_INDEX
	active_floor = clamped
	if sync_view:
		view_mode = BuilderConstants.FloorViewMode.FLOOR_1_ONLY if clamped == 1 else BuilderConstants.FloorViewMode.FLOOR_0_ONLY
		floor_view_mode_changed.emit(view_mode)
	_apply_floor_visibility()
	_focus_camera_on_floor(clamped)
	active_floor_changed.emit(active_floor)

func set_floor_view_mode(mode: int) -> void:
	view_mode = mode
	if mode == BuilderConstants.FloorViewMode.FLOOR_1_ONLY:
		active_floor = BuilderConstants.FLOOR_1_INDEX
		active_floor_changed.emit(active_floor)
	elif mode == BuilderConstants.FloorViewMode.FLOOR_0_ONLY:
		active_floor = BuilderConstants.FLOOR_0_INDEX
		active_floor_changed.emit(active_floor)
	_apply_floor_visibility()
	_focus_camera_on_floor(active_floor)
	floor_view_mode_changed.emit(view_mode)

func cycle_floor_view_mode() -> int:
	var next_mode := (view_mode + 1) % 3
	set_floor_view_mode(next_mode)
	return view_mode

func get_view_mode_label() -> String:
	match view_mode:
		BuilderConstants.FloorViewMode.FLOOR_0_ONLY:
			return "Térreo (0.0m)"
		BuilderConstants.FloorViewMode.FLOOR_1_ONLY:
			return "2º Andar (4.5m)"
		_:
			return "Visão Geral"

func _apply_floor_visibility() -> void:
	var show_f0 := (view_mode == BuilderConstants.FloorViewMode.FLOOR_0_ONLY or view_mode == BuilderConstants.FloorViewMode.OVERVIEW)
	var show_f1 := (view_mode == BuilderConstants.FloorViewMode.FLOOR_1_ONLY or view_mode == BuilderConstants.FloorViewMode.OVERVIEW)

	for n in _floor_0_nodes:
		if is_instance_valid(n):
			n.visible = show_f0
	for n in _floor_1_nodes:
		if is_instance_valid(n):
			n.visible = show_f1

	if _builder_world != null and _builder_world.has_method("apply_floor_visibility"):
		_builder_world.call("apply_floor_visibility", view_mode)

	if _smart_walls != null and _camera_rig != null:
		var focus_pos := _camera_rig.global_position
		focus_pos.y = BuilderConstants.get_floor_elevation(active_floor)
		if view_mode == BuilderConstants.FloorViewMode.OVERVIEW:
			_smart_walls.set_mode_by_name("full")
		else:
			_smart_walls.set_mode_by_name("smart")
		_smart_walls.update_visibility(
			focus_pos,
			MansionEnvironmentBuilder.get_room_id_for_position(focus_pos),
			active_floor,
			_camera_rig.ortho_size,
			true
		)

func _focus_camera_on_floor(floor_index: int) -> void:
	if _camera_rig == null:
		return
	var target_y := BuilderConstants.get_floor_elevation(floor_index) + 0.7
	var cur := _camera_rig.global_position
	cur.y = target_y
	if _camera_rig.mode == IsometricCameraRig.Mode.FREE:
		_camera_rig.focus_world_point(Vector3(cur.x, BuilderConstants.get_floor_elevation(floor_index), cur.z), -1.0)
