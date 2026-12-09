class_name IsometricCameraRig
extends Node3D

## True Isometric Orthographic Camera Rig for AI MANSION (Godot 4.7).
## Supports FOLLOW (smoothly tracking Master) and FREE (IJKL / right-drag + zoom),
## toggled via the Y key without restarting the scene, with locked isometric angles.

signal camera_mode_changed(mode_name: String)

enum Mode { FOLLOW, FREE }

const ISO_PITCH_DEG := -35.264
const ISO_YAW_DEG := 45.0

@export var follow_smoothing: float = 8.0
@export var free_pan_speed: float = 8.5
@export var zoom_smoothing: float = 10.0
@export var min_ortho_size: float = 4.0
@export var max_ortho_size: float = 24.0
@export var bounds_min: Vector2 = Vector2(-20.0, -18.0)
@export var bounds_max: Vector2 = Vector2(20.0, 24.0)

var mode: Mode = Mode.FOLLOW
var input_enabled: bool = true
var target_node: Node3D = null
var camera: Camera3D
var ortho_size: float = 7.5
var _target_ortho_size: float = 7.5
var _dragging := false

func _ready() -> void:
	rotation_degrees = Vector3(ISO_PITCH_DEG, ISO_YAW_DEG, 0.0)
	if not has_node("Camera3D"):
		camera = Camera3D.new()
		camera.name = "Camera3D"
		add_child(camera)
	else:
		camera = $Camera3D

	ortho_size = clampf(ortho_size, min_ortho_size, max_ortho_size)
	_target_ortho_size = ortho_size

	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	camera.size = ortho_size
	camera.near = 0.05
	camera.far = 160.0
	camera.position = Vector3(0.0, 0.0, 32.0)
	camera.current = true

func get_mode_name() -> String:
	return "follow" if mode == Mode.FOLLOW else "free"

func set_mode_by_name(mode_name: String, emit: bool = true) -> void:
	mode = Mode.FREE if mode_name == "free" else Mode.FOLLOW
	if emit:
		camera_mode_changed.emit(get_mode_name())

func toggle_mode() -> void:
	mode = Mode.FREE if mode == Mode.FOLLOW else Mode.FOLLOW
	camera_mode_changed.emit(get_mode_name())

func set_ortho_size(new_size: float) -> void:
	ortho_size = clampf(new_size, min_ortho_size, max_ortho_size)
	_target_ortho_size = ortho_size
	if camera != null:
		camera.size = ortho_size

func get_zoom_tier() -> String:
	if ortho_size >= 16.0:
		return "estate"
	if ortho_size >= 9.0:
		return "architectural"
	return "room"

func focus_world_point(world_pos: Vector3, desired_zoom: float = -1.0) -> void:
	global_position = Vector3(
		clampf(world_pos.x, bounds_min.x, bounds_max.x),
		world_pos.y,
		clampf(world_pos.z, bounds_min.y, bounds_max.y)
	)
	if desired_zoom > 0.0:
		set_ortho_size(desired_zoom)

func snap_to_target() -> void:
	if target_node != null:
		global_position = Vector3(
			clampf(target_node.global_position.x, bounds_min.x, bounds_max.x),
			target_node.global_position.y + 0.7,
			clampf(target_node.global_position.z, bounds_min.y, bounds_max.y)
		)

func _unhandled_input(event: InputEvent) -> void:
	if not input_enabled:
		_dragging = false
		return
	if event.is_action_pressed("toggle_camera"):
		toggle_mode()
		get_viewport().set_input_as_handled()
		return

	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		var zoom_step := clampf(_target_ortho_size * 0.12, 0.5, 2.5)
		if mb.button_index == MOUSE_BUTTON_WHEEL_UP and mb.pressed:
			_target_ortho_size = clampf(_target_ortho_size - zoom_step, min_ortho_size, max_ortho_size)
		elif mb.button_index == MOUSE_BUTTON_WHEEL_DOWN and mb.pressed:
			_target_ortho_size = clampf(_target_ortho_size + zoom_step, min_ortho_size, max_ortho_size)
		elif mb.button_index == MOUSE_BUTTON_RIGHT or mb.button_index == MOUSE_BUTTON_MIDDLE:
			_dragging = mb.pressed

	if event is InputEventMouseMotion and _dragging and mode == Mode.FREE:
		var mm := event as InputEventMouseMotion
		var scale_factor := ortho_size * 0.0022
		var cam_right := global_transform.basis.x
		cam_right.y = 0.0
		cam_right = cam_right.normalized()
		var cam_back := global_transform.basis.z
		cam_back.y = 0.0
		cam_back = cam_back.normalized()
		global_position -= cam_right * mm.relative.x * scale_factor
		global_position -= cam_back * mm.relative.y * scale_factor
		_clamp_position()

func _process(delta: float) -> void:
	if not is_equal_approx(ortho_size, _target_ortho_size):
		ortho_size = lerpf(ortho_size, _target_ortho_size, clampf(zoom_smoothing * delta, 0.0, 1.0))
		if absf(ortho_size - _target_ortho_size) < 0.005:
			ortho_size = _target_ortho_size
		if camera != null:
			camera.size = ortho_size

	if mode == Mode.FOLLOW and target_node != null:
		var desired := Vector3(
			target_node.global_position.x,
			target_node.global_position.y + 0.7,
			target_node.global_position.z
		)
		global_position = global_position.lerp(desired, clampf(follow_smoothing * delta, 0.0, 1.0))
		_clamp_position()
	elif mode == Mode.FREE:
		if not input_enabled:
			return
		var pan := Vector2.ZERO
		if Input.is_action_pressed("cam_right"):
			pan.x += 1.0
		if Input.is_action_pressed("cam_left"):
			pan.x -= 1.0
		if Input.is_action_pressed("cam_down"):
			pan.y += 1.0
		if Input.is_action_pressed("cam_up"):
			pan.y -= 1.0
		if pan != Vector2.ZERO:
			pan = pan.normalized()
			var cam_right := global_transform.basis.x
			cam_right.y = 0.0
			cam_right = cam_right.normalized()
			var cam_back := global_transform.basis.z
			cam_back.y = 0.0
			cam_back = cam_back.normalized()
			global_position += (cam_right * pan.x + cam_back * pan.y) * free_pan_speed * delta
			_clamp_position()

func _clamp_position() -> void:
	global_position.x = clampf(global_position.x, bounds_min.x, bounds_max.x)
	global_position.z = clampf(global_position.z, bounds_min.y, bounds_max.y)
