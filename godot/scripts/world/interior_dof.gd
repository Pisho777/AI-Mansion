class_name InteriorDof
extends Node

## Indoor depth of field (VIS-DOF-01): while the camera AND the Master are inside a
## building, everything outside that building is blurred. The CAMERA decides what is
## sharp, never the Master: a free camera that leaves the house gets a sharp garden even
## with the Master still indoors, and one that enters another building keeps that one
## sharp. Drawing is in InteriorDofEffect; this node only answers "which building".

const EffectScript := preload("res://scripts/world/interior_dof_effect.gd")

## Seconds to fade the blur in or out.
const FADE_SEC := 0.45
## Distance past the wall before the state changes, so a doorway does not flicker.
const EDGE := 0.25
## Parts of one building may touch without overlapping.
const JOIN_GAP := 0.3
## Rooms built by the player are read again this often.
const ROOMS_REFRESH_SEC := 1.0

var effect: InteriorDofEffect = null
var strength: float = 0.0
## 0 = everything sharp, 1 = outdoors fully blurred.
var focus_amount: float = 0.0

var _cam_rig: IsometricCameraRig = null
var _master: Node3D = null
var _builder_world: Node = null
var _rooms: Array[Rect2] = []
var _rooms_age: float = INF
var _active: bool = false
var _building: Array[Rect2] = []


func setup(cam_rig: IsometricCameraRig, master: Node3D) -> void:
	_cam_rig = cam_rig
	_master = master
	effect = EffectScript.new()
	var compositor := cam_rig.camera.compositor
	if compositor == null:
		compositor = Compositor.new()
	var effects := compositor.compositor_effects
	effects.append(effect)
	compositor.compositor_effects = effects
	cam_rig.camera.compositor = compositor


func bind_builder_world(builder_world: Node) -> void:
	_builder_world = builder_world
	_rooms_age = INF


func set_quality(p_strength: float, samples: int) -> void:
	strength = clampf(p_strength, 0.0, 1.0)
	if effect != null:
		effect.samples = samples


## `suppressed`: the Builder is open and needs to see the whole lot.
func update(delta: float, suppressed: bool = false) -> void:
	if _cam_rig == null or _master == null:
		return
	_rooms_age += delta
	if _rooms_age >= ROOMS_REFRESH_SEC:
		_rooms_age = 0.0
		_rooms.clear()
		if _builder_world != null and is_instance_valid(_builder_world):
			_rooms.assign(_builder_world.call("get_detected_room_rects"))
	var parts := WorldLevels.get_building_footprints()
	parts.append_array(_rooms)

	var found := building_in_focus(parts, _cam_rig.global_position, _master.global_position, _active)
	_active = not found.is_empty()
	if _active:
		# Kept after leaving, so the blur fades out around the same building.
		_building = found
	var target := 1.0 if _active and not suppressed and strength > 0.0 else 0.0
	focus_amount = move_toward(focus_amount, target, delta / FADE_SEC)
	_cam_rig.interior_focus = focus_amount
	_push_to_effect()


func _push_to_effect() -> void:
	if effect == null:
		return
	var amount := smoothstep(0.0, 1.0, focus_amount) * strength
	effect.amount = amount
	var on := amount > 0.001
	if on:
		var packed := PackedVector4Array()
		for r in _building:
			packed.append(Vector4(r.position.x, r.position.y, r.end.x, r.end.y))
		effect.rects = packed
	if effect.enabled != on:
		effect.enabled = on


## Every part of the building the camera is in, or empty when the camera or the Master is
## outdoors. `was_active` widens the limits (hysteresis).
static func building_in_focus(parts: Array[Rect2], camera_pos: Vector3, master_pos: Vector3, was_active: bool) -> Array[Rect2]:
	var margin := EDGE if was_active else -EDGE
	var none: Array[Rect2] = []
	if _part_at(parts, master_pos, margin) < 0:
		return none
	var start := _part_at(parts, camera_pos, margin)
	if start < 0:
		return none
	return connected_parts(parts, start)


static func _part_at(parts: Array[Rect2], pos: Vector3, margin: float) -> int:
	var p := Vector2(pos.x, pos.z)
	for i in parts.size():
		if parts[i].grow(margin).has_point(p):
			return i
	return -1


## The part `start` plus every part that touches it, directly or through others.
static func connected_parts(parts: Array[Rect2], start: int) -> Array[Rect2]:
	var pending: Array[int] = [start]
	var seen := {start: true}
	var out: Array[Rect2] = []
	while not pending.is_empty():
		var current := parts[pending.pop_back()]
		out.append(current)
		for i in parts.size():
			if not seen.has(i) and current.grow(JOIN_GAP).intersects(parts[i]):
				seen[i] = true
				pending.append(i)
	return out
