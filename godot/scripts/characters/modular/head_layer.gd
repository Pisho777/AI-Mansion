class_name HeadLayer
extends SkeletonModifier3D

## Head layer: looks and tilts on top of whatever the body clip does.

const LIMIT := Vector2(0.75, 0.45) # yaw, pitch (radians)

var look_angles: Vector2 = Vector2.ZERO # yaw to its left, pitch up
var tilt: float = 0.0
var speed: float = 6.0
var _now: Vector3 = Vector3.ZERO


func _process_modification_with_delta(delta: float) -> void:
	var sk := get_skeleton()
	if sk == null:
		return
	var want := Vector3(-clampf(look_angles.y, -LIMIT.y, LIMIT.y), clampf(look_angles.x, -LIMIT.x, LIMIT.x), clampf(tilt, -0.4, 0.4))
	_now = _now.lerp(want, clampf(speed * delta, 0.0, 1.0))
	if _now.length_squared() < 0.000001:
		return
	for part in [["neck", 0.35], ["head", 0.65]]:
		var b := sk.find_bone(part[0])
		var g := sk.get_bone_global_pose(b)
		g.basis = Basis.from_euler(_now * float(part[1])) * g.basis
		sk.set_bone_global_pose(b, g)
