class_name ClothLayer
extends SkeletonModifier3D

## Skirt layer: when a thigh goes up, the front of the skirt settles on it (shape keys
## "seat_L" and "seat_R") instead of flying with the leg. Runs after the clip and the
## seated pose, before the physics.

const FROM := 0.22 # radians of hip flexion where the cloth starts to settle
const FULL := 1.15

var _shapes: Array = [] # [mesh, blend shape, side]
var _thigh: PackedInt32Array = [-1, -1]
var _shin: PackedInt32Array = [-1, -1]
var _hips: int = -1
var _rest_down: Array[Vector3] = [Vector3.DOWN, Vector3.DOWN]


## False (and useless) when nothing worn has the shape keys.
func setup(sk: Skeleton3D) -> bool:
	for mi: MeshInstance3D in sk.find_children("*", "MeshInstance3D", true, false):
		for side in 2:
			var i := mi.find_blend_shape_by_name("seat_" + "LR"[side])
			if i >= 0:
				_shapes.append([mi, i, side])
	_hips = sk.find_bone("hips")
	for side in 2:
		_thigh[side] = sk.find_bone("thigh." + "LR"[side])
		_shin[side] = sk.find_bone("shin." + "LR"[side])
		if _hips < 0 or _thigh[side] < 0 or _shin[side] < 0:
			return false
		_rest_down[side] = (sk.get_bone_global_rest(_hips).affine_inverse() * sk.get_bone_global_rest(_shin[side]).origin
				- sk.get_bone_global_rest(_hips).affine_inverse() * sk.get_bone_global_rest(_thigh[side]).origin).normalized()
	return not _shapes.is_empty()


## Forward flexion of a hip in the current pose, in radians (0 = standing).
func flexion(side: int) -> float:
	var sk := get_skeleton()
	var inv := sk.get_bone_global_pose(_hips).affine_inverse()
	var d := (inv * sk.get_bone_global_pose(_shin[side]).origin - inv * sk.get_bone_global_pose(_thigh[side]).origin).normalized()
	var fwd := (sk.get_bone_global_rest(_hips).basis.inverse() * Vector3.BACK).normalized() # the rig faces +Z
	return maxf(0.0, _rest_down[side].angle_to(d)) if d.dot(fwd) > 0.0 else 0.0


func _process_modification_with_delta(_delta: float) -> void:
	if get_skeleton() == null:
		return
	var w := [smoothstep(FROM, FULL, flexion(0)), smoothstep(FROM, FULL, flexion(1))]
	for s: Array in _shapes:
		(s[0] as MeshInstance3D).set_blend_shape_value(s[1], w[s[2]])
