class_name SeatedPoseModifier
extends SkeletonModifier3D

## Sits the chibi skeleton on a measured seat (SEAT-POSE-01). Runs after the animation
## clip and only owns the hips and the legs, so every upper-body clip (rest, typing,
## thinking, drinking...) also works seated. `influence` blends standing and seated.

## Half the thickness of a thigh lying on the cushion, as a fraction of the body height.
const THIGH_RADIUS := 0.045
## The knees go this far past the edge of the cushion, so the shins hang free.
const KNEE_OVERHANG := 0.05
## Room the body needs between the hip joint and the backrest.
const BODY_DEPTH := 0.075
const KNEE_DROP := 0.06
const SPLAY := 0.10
const HAND_ABOVE_THIGH := 0.075
const HAND_FORWARD := 0.075
const LEGS := ["L", "R"]

var height_m: float = 1.25
## Hands on the thighs, for the plain sitting clip; other clips keep their own arms.
var rest_hands: bool = false
var _hands: float = 0.0
## Free height under the knee joint, set by fit().
var _knee_height: float = 0.5
var _time: float = 0.0
var _phase: float = randf() * TAU


func bones_ok(sk: Skeleton3D) -> bool:
	for b in ["hips", "thigh.L", "shin.L", "foot.L", "thigh.R", "shin.R", "foot.R"]:
		if sk.find_bone(b) < 0:
			return false
	return true


## Where the model origin goes (metres: x along the facing, y above the floor of the seat)
## so the hips rest on the cushion described by SeatFit.
func fit(seat: Dictionary) -> Vector2:
	var sk := get_skeleton()
	var hip := sk.get_bone_global_rest(sk.find_bone("thigh.L")).origin
	var thigh := _length(sk, "thigh.L", "shin.L")
	var hip_y := float(seat["top"]) + THIGH_RADIUS * height_m
	var hip_f := float(seat["front"]) + KNEE_OVERHANG - thigh
	hip_f = maxf(hip_f, float(seat["back"]) + BODY_DEPTH * height_m)
	_knee_height = hip_y - thigh * KNEE_DROP
	return Vector2(hip_f - hip.z, hip_y - hip.y)


func _length(sk: Skeleton3D, a: String, b: String) -> float:
	return sk.get_bone_global_rest(sk.find_bone(a)).origin.distance_to(sk.get_bone_global_rest(sk.find_bone(b)).origin)


func _process_modification_with_delta(delta: float) -> void:
	var sk := get_skeleton()
	if sk == null:
		return
	_time += delta
	var hips := sk.find_bone("hips")
	sk.set_bone_global_pose(hips, sk.get_bone_global_rest(hips))
	for side: String in LEGS:
		var s := 1.0 if side == "L" else -1.0
		var thigh := sk.find_bone("thigh." + side)
		var shin := sk.find_bone("shin." + side)
		var foot := sk.find_bone("foot." + side)
		_aim(sk, thigh, Vector3(s * SPLAY, -KNEE_DROP, 1.0))
		# Feet on the floor when the seat is low enough, hanging otherwise.
		var ankle := sk.get_bone_global_rest(foot).origin.y
		var shin_len := _length(sk, "shin." + side, "foot." + side)
		var drop := (_knee_height - ankle) / shin_len
		var swing := 0.0
		var toes := 0.0
		if drop < 1.0:
			swing = acos(clampf(drop, 0.0, 1.0))
		else:
			var loose := clampf((drop - 1.0) * 3.0, 0.0, 1.0)
			swing = loose * (0.05 + 0.07 * sin(_time * 1.7 + _phase + s * 0.9))
			toes = loose * 0.22
		_aim(sk, shin, Vector3(0.0, -cos(swing), sin(swing)))
		var g := sk.get_bone_global_pose(foot)
		g.basis = Basis(Vector3.RIGHT, toes) * sk.get_bone_global_rest(foot).basis
		sk.set_bone_global_pose(foot, g)
	_hands = move_toward(_hands, 1.0 if rest_hands else 0.0, delta * 4.0)
	if _hands > 0.0:
		for side: String in LEGS:
			_rest_hand(sk, side)


## Two-bone reach: the wrist goes just above the middle of the thigh, elbow out and back.
func _rest_hand(sk: Skeleton3D, side: String) -> void:
	var upper := sk.find_bone("upper_arm." + side)
	var fore := sk.find_bone("forearm." + side)
	var hand := sk.find_bone("hand." + side)
	if upper < 0 or fore < 0 or hand < 0:
		return
	var s := 1.0 if side == "L" else -1.0
	var hip := sk.get_bone_global_rest(sk.find_bone("thigh." + side)).origin
	var shoulder := sk.get_bone_global_pose(upper).origin
	var a := _length(sk, "upper_arm." + side, "forearm." + side)
	var b := _length(sk, "forearm." + side, "hand." + side)
	var target := hip + Vector3(s * 0.012, HAND_ABOVE_THIGH, HAND_FORWARD) * height_m
	var to := target - shoulder
	var d := clampf(to.length(), absf(a - b) + 0.01, (a + b) * 0.995)
	var dir := to.normalized()
	var pole := Vector3(s * 0.7, 0.0, -1.0)
	pole = (pole - dir * pole.dot(dir)).normalized()
	var along := (a * a - b * b + d * d) / (2.0 * d)
	var elbow := shoulder + dir * along + pole * sqrt(maxf(a * a - along * along, 0.0))
	_aim(sk, upper, elbow - shoulder, _hands)
	_aim(sk, fore, shoulder + dir * d - sk.get_bone_global_pose(fore).origin, _hands)
	_aim(sk, hand, Vector3(-s * 0.25, -0.35, 1.0), _hands)


## Turns a bone from its rest direction to `dir` (model space) without twisting it.
func _aim(sk: Skeleton3D, bone: int, dir: Vector3, weight: float = 1.0) -> void:
	var rest := sk.get_bone_global_rest(bone).basis.orthonormalized()
	var g := sk.get_bone_global_pose(bone)
	var want := Basis(Quaternion(rest.y.normalized(), dir.normalized())) * rest
	g.basis = want if weight >= 1.0 else g.basis.orthonormalized().slerp(want, weight)
	sk.set_bone_global_pose(bone, g)
