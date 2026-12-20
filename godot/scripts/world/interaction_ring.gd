class_name InteractionRing
extends MeshInstance3D

## Soft golden ring that pulses under whatever the Master can interact with right
## now (VIS-AFK-06): the world answers "this is usable" before the player presses
## the interaction key (F), like the highlight rings of fantasy RPGs. Purely visual; no collision.

const BASE_RADIUS := 0.62
const PULSE_HZ := 1.4

var _target: Node3D = null
var _t: float = 0.0


func _ready() -> void:
	var torus := TorusMesh.new()
	torus.inner_radius = BASE_RADIUS - 0.06
	torus.outer_radius = BASE_RADIUS
	torus.rings = 48
	torus.ring_segments = 6
	mesh = torus
	scale = Vector3(1.0, 0.25, 1.0)
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.albedo_color = Color(1.0, 0.80, 0.38, 0.85)
	mat.no_depth_test = false
	material_override = mat
	cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	visible = false


## Follow `target` (null hides the ring).
func set_target(target: Node3D) -> void:
	if target != null and not is_instance_valid(target):
		target = null
	if target != _target:
		_t = 0.0
	_target = target
	visible = _target != null and _target.is_visible_in_tree()


func get_target() -> Node3D:
	return _target


## Floor point under `target`. Characters stand on their pivot; furniture and
## props may have an elevated pivot (seat height, table top, wall mount), so the
## ring drops to the walkable floor of the level the pivot is on instead of
## floating at the pivot. A target can override this with
## `get_interaction_ground_position() -> Vector3`.
static func ground_point_for(target: Node3D) -> Vector3:
	if target == null:
		return Vector3.ZERO
	if target.has_method("get_interaction_ground_position"):
		return target.call("get_interaction_ground_position")
	var p := target.global_position
	if target is CharacterBody3D:
		return p
	var floor_y := floor_height_below(p)
	return Vector3(p.x, minf(p.y, floor_y), p.z)


## Walkable floor height at or below `p`: the storey floor inside a building,
## the terrain/ground outside it (physics ray when available).
static func floor_height_below(p: Vector3) -> float:
	if WorldLevels.is_inside_building(p):
		var storey := WorldLevels.storey_for_height(p.y)
		var fy := WorldLevels.storey_elevation(storey)
		if fy <= p.y + 0.01:
			return fy
		return p.y
	return WorldLevels.GROUND_ELEVATION if p.y >= WorldLevels.GROUND_ELEVATION else p.y


func _process(delta: float) -> void:
	if _target == null or not is_instance_valid(_target) or not _target.is_visible_in_tree():
		visible = false
		return
	visible = true
	_t += delta
	global_position = ground_point_for(_target) + Vector3(0.0, 0.04, 0.0)
	var pulse := 1.0 + 0.08 * sin(_t * TAU * PULSE_HZ)
	# Pop in: start a little larger and settle (springy feedback).
	var pop := 1.0 + 0.35 * exp(-_t * 9.0)
	var s := pulse * pop
	scale = Vector3(s, 0.25, s)
	var m := material_override as StandardMaterial3D
	if m != null:
		m.albedo_color.a = 0.55 + 0.3 * (0.5 + 0.5 * sin(_t * TAU * PULSE_HZ))
