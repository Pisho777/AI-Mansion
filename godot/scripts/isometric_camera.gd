class_name IsometricCameraRig
extends Node3D

## True Isometric Orthographic Camera Rig for AI MANSION (Godot 4.7).
## Supports FOLLOW (smoothly tracking Master) and FREE (IJKL / right-drag + zoom),
## toggled via the Y key without restarting the scene, with locked isometric angles.

signal camera_mode_changed(mode_name: String)
signal camera_rotated(yaw_step: int, target_yaw_deg: float)

enum Mode { FOLLOW, FREE }

const ISO_PITCH_DEG := -35.264
const ISO_YAW_DEG := 45.0
const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")

@export var follow_smoothing: float = 8.0
@export var free_pan_speed: float = 8.5
@export var zoom_smoothing: float = 10.0
@export var yaw_smoothing: float = 10.0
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
var yaw_step: int = 0
var _current_yaw_deg: float = ISO_YAW_DEG
var _target_yaw_deg: float = ISO_YAW_DEG
var focus_y_override: float = NAN

## Miniature tilt-shift on wide views (VIS-UI-05): 0 = off (Low/Medium presets),
## 1 = High, 1.4 = Ultra. The top and bottom of the screen soften slightly while the
## band around the focus stays sharp; it only starts from the architectural zoom.
var tilt_shift_strength: float = 0.0
const TILT_SHIFT_START_ORTHO := 12.0
const TILT_SHIFT_FULL_ORTHO := 20.0
const CAMERA_DISTANCE := 32.0
## Set by InteriorDof (VIS-DOF-01): indoors the outdoor blur replaces the tilt-shift, so
## the whole house stays sharp.
var interior_focus: float = 0.0
var _tilt_attrs: CameraAttributesPractical = null
var _tilt_applied := Vector2(-1.0, -1.0)

## Vector2 -> Vector2: nearest point the camera may look at (a map that is not a rectangle).
var clamp_point: Callable = Callable()
## Vector3 -> float: height of the ground under the free camera, NAN = keep the height.
var ground_height: Callable = Callable()

func _ready() -> void:
	rotation_degrees = Vector3(ISO_PITCH_DEG, _current_yaw_deg, 0.0)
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
	camera.position = Vector3(0.0, 0.0, CAMERA_DISTANCE)
	camera.current = true
	_update_tilt_shift()

func get_mode_name() -> String:
	return "follow" if mode == Mode.FOLLOW else "free"

func set_mode_by_name(mode_name: String, emit: bool = true) -> void:
	mode = Mode.FREE if mode_name == "free" else Mode.FOLLOW
	if emit:
		camera_mode_changed.emit(get_mode_name())

func toggle_mode() -> void:
	mode = Mode.FREE if mode == Mode.FOLLOW else Mode.FOLLOW
	camera_mode_changed.emit(get_mode_name())

func rotate_cw() -> void:
	set_yaw_step(posmod(yaw_step + 1, 4))

func rotate_ccw() -> void:
	set_yaw_step(posmod(yaw_step - 1, 4))

func set_yaw_step(step: int, instant: bool = false) -> void:
	var next_step := posmod(step, 4)
	var changed := next_step != yaw_step
	yaw_step = next_step
	_target_yaw_deg = ISO_YAW_DEG + float(yaw_step) * 90.0
	if instant:
		_current_yaw_deg = _target_yaw_deg
		rotation_degrees = Vector3(ISO_PITCH_DEG, _current_yaw_deg, 0.0)
	if changed:
		camera_rotated.emit(yaw_step, _target_yaw_deg)

func get_yaw_step() -> int:
	return yaw_step

func get_target_yaw_deg() -> float:
	return _target_yaw_deg

func get_target_cam_back() -> Vector3:
	return Basis.from_euler(Vector3(deg_to_rad(ISO_PITCH_DEG), deg_to_rad(_target_yaw_deg), 0.0)).z.normalized()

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
		var desired_y: float = (focus_y_override + 0.7) if not is_nan(focus_y_override) else (target_node.global_position.y + 0.7)
		global_position = Vector3(
			clampf(target_node.global_position.x, bounds_min.x, bounds_max.x),
			desired_y,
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
	if event is InputEventKey:
		var ke := event as InputEventKey
		if ke.pressed and not ke.echo and not (ke.ctrl_pressed or ke.alt_pressed or ke.meta_pressed):
			var kc := ke.keycode if ke.keycode != KEY_NONE else ke.physical_keycode
			# Q / E (remappable: camera_rotate_left / camera_rotate_right) turn the view
			# 90° in opposite directions; , . [ ] stay as fixed aliases (CTRL-01).
			if kc == KEY_COMMA or kc == KEY_BRACKETLEFT or InteractionPrompt.event_matches("camera_rotate_left", ke):
				rotate_ccw()
				get_viewport().set_input_as_handled()
				return
			if kc == KEY_PERIOD or kc == KEY_BRACKETRIGHT or InteractionPrompt.event_matches("camera_rotate_right", ke):
				rotate_cw()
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

func set_tilt_shift_strength(strength: float) -> void:
	tilt_shift_strength = maxf(0.0, strength)
	_update_tilt_shift()

## How much tilt-shift blur applies at an orthographic size (0..strength).
static func tilt_shift_amount(ortho: float, strength: float) -> float:
	if strength <= 0.0:
		return 0.0
	return strength * smoothstep(TILT_SHIFT_START_ORTHO, TILT_SHIFT_FULL_ORTHO, ortho)

func _update_tilt_shift() -> void:
	if camera == null:
		return
	var amount := tilt_shift_amount(ortho_size, tilt_shift_strength) * (1.0 - interior_focus)
	var key := Vector2(snappedf(amount, 0.01), snappedf(ortho_size, 0.25))
	if key == _tilt_applied:
		return
	_tilt_applied = key
	if amount <= 0.0:
		if _tilt_attrs != null:
			_tilt_attrs.dof_blur_far_enabled = false
			_tilt_attrs.dof_blur_near_enabled = false
		return
	if _tilt_attrs == null:
		_tilt_attrs = CameraAttributesPractical.new()
		camera.attributes = _tilt_attrs
	# Depth along the view axis: the focus point is CAMERA_DISTANCE away; in the
	# isometric view farther means higher on screen, nearer means lower.
	var band := ortho_size * 0.55
	_tilt_attrs.dof_blur_far_enabled = true
	_tilt_attrs.dof_blur_far_distance = CAMERA_DISTANCE + band
	_tilt_attrs.dof_blur_far_transition = ortho_size * 0.9
	_tilt_attrs.dof_blur_near_enabled = true
	_tilt_attrs.dof_blur_near_distance = CAMERA_DISTANCE - band
	_tilt_attrs.dof_blur_near_transition = ortho_size * 0.6
	_tilt_attrs.dof_blur_amount = 0.06 * amount

func _process(delta: float) -> void:
	if absf(wrapf(_current_yaw_deg - _target_yaw_deg, -180.0, 180.0)) > 0.01:
		_current_yaw_deg = rad_to_deg(lerp_angle(deg_to_rad(_current_yaw_deg), deg_to_rad(_target_yaw_deg), clampf(yaw_smoothing * delta, 0.0, 1.0)))
		if absf(wrapf(_current_yaw_deg - _target_yaw_deg, -180.0, 180.0)) < 0.05:
			_current_yaw_deg = _target_yaw_deg
		rotation_degrees = Vector3(ISO_PITCH_DEG, _current_yaw_deg, 0.0)

	_update_tilt_shift()
	if not is_equal_approx(ortho_size, _target_ortho_size):
		ortho_size = lerpf(ortho_size, _target_ortho_size, clampf(zoom_smoothing * delta, 0.0, 1.0))
		if absf(ortho_size - _target_ortho_size) < 0.005:
			ortho_size = _target_ortho_size
		if camera != null:
			camera.size = ortho_size

	if mode == Mode.FOLLOW and target_node != null:
		var desired_y: float = (focus_y_override + 0.7) if not is_nan(focus_y_override) else (target_node.global_position.y + 0.7)
		var desired := Vector3(
			target_node.global_position.x,
			desired_y,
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
		if ground_height.is_valid():
			var y: float = ground_height.call(global_position)
			if not is_nan(y):
				global_position.y = lerpf(global_position.y, y + 0.7, clampf(4.0 * delta, 0.0, 1.0))

func _clamp_position() -> void:
	global_position.x = clampf(global_position.x, bounds_min.x, bounds_max.x)
	global_position.z = clampf(global_position.z, bounds_min.y, bounds_max.y)
	if clamp_point.is_valid():
		var p: Vector2 = clamp_point.call(Vector2(global_position.x, global_position.z))
		global_position.x = p.x
		global_position.z = p.y
