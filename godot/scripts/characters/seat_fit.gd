class_name SeatFit
extends RefCounted

## Measures a chair, sofa or bench from its own meshes (SEAT-POSE-01), so any model placed
## in "mansion_seats" can be sat on without a table of heights per file. All distances are
## metres along the direction the sitter faces, from the seat point of `seat_info`:
##   top   = height of the cushion above the floor of the seat
##   front = where the cushion ends in front of the sitter
##   back  = where the backrest (or the rear edge) starts behind the sitter
## `seat_info` may carry "seat_top" to override the measured height of an odd model.

const SEAT_GROUP := "mansion_seats"
const META := "seat_fit"
const FALLBACK := {"top": 0.46, "front": 0.22, "back": -0.22, "measured": false}
## A surface in this range is something to sit on; higher is a backrest or a table.
const TOP_MIN := 0.2
const TOP_MAX := 0.95
const REACH := 0.7
const STEP := 0.02
## Upholstery is not flat: how far below and above one level still is the same cushion.
const CUSHION_SAG := 0.09
const CUSHION_SWELL := 0.05
const THIGH_SAMPLES := 10


## {"origin": floor point under the sitter, "facing": unit vector, "top", "front", "back"}
## in world space, or an ordinary chair standing at `at_world` (a floor point) when there is no seat node.
static func resolve(seat: Node3D, at_world: Vector3, facing: Vector3) -> Dictionary:
	var face := Vector3(facing.x, 0.0, facing.z)
	var origin := at_world
	var fit: Dictionary = FALLBACK
	if seat != null and is_instance_valid(seat) and seat.is_inside_tree():
		var info: Dictionary = seat.get_meta("seat_info", {})
		if not info.is_empty():
			var off: Vector3 = info.get("local_seat_offset", Vector3.ZERO)
			origin = seat.global_transform * Vector3(off.x, 0.0, off.z)
			var lf: Vector3 = info.get("local_front", Vector3(0.0, 0.0, 1.0))
			var wf := seat.global_transform.basis * lf
			face = Vector3(wf.x, 0.0, wf.z)
			fit = _cached(seat, origin, face.normalized(), info)
	var out := fit.duplicate()
	out["origin"] = origin
	out["facing"] = face.normalized() if face.length_squared() > 0.0001 else Vector3(0.0, 0.0, 1.0)
	return out


## The registered seat whose seat point is closest to `world_pos`, or null.
static func find_seat(tree: SceneTree, world_pos: Vector3, radius: float = 0.8) -> Node3D:
	var best: Node3D = null
	var best_d := radius
	if tree == null:
		return null
	for raw in tree.get_nodes_in_group(SEAT_GROUP):
		var n := raw as Node3D
		if n == null or not n.is_inside_tree() or absf(n.global_position.y - world_pos.y) > 1.0:
			continue
		var d := Vector2(n.global_position.x - world_pos.x, n.global_position.z - world_pos.z).length()
		if d < best_d:
			best_d = d
			best = n
	return best


static func _cached(seat: Node3D, origin: Vector3, face: Vector3, info: Dictionary) -> Dictionary:
	if seat.has_meta(META):
		return seat.get_meta(META)
	var fit := _measure(seat, origin, face)
	if info.has("seat_top"):
		fit["top"] = float(info["seat_top"])
	seat.set_meta(META, fit)
	return fit


static func _measure(seat: Node3D, origin: Vector3, face: Vector3) -> Dictionary:
	var solids: Array = []
	_collect(seat, solids)
	if solids.is_empty():
		return FALLBACK.duplicate()
	# Height of the model along the line from in front of the seat to behind it.
	var n := int(REACH * 2.0 / STEP) + 1
	var heights := PackedFloat32Array()
	for i in n:
		var p := origin + face * (REACH - i * STEP)
		heights.append(_drop(solids, p, origin.y))
	heights = _close_gaps(heights)
	# The cushion is the longest stretch at one sitting height, soft edges included.
	var best_from := -1
	var best_len := 0
	for level in heights:
		if level < TOP_MIN or level > TOP_MAX:
			continue
		var start := -1
		for i in n + 1:
			if i < n and heights[i] >= maxf(level - CUSHION_SAG, TOP_MIN) and heights[i] <= level + CUSHION_SWELL:
				if start < 0:
					start = i
				if i - start + 1 > best_len:
					best_len = i - start + 1
					best_from = start
			else:
				start = -1
	if best_len * STEP < 0.12:
		return FALLBACK.duplicate()
	# The sitter rests on the front of the cushion, where the thighs are.
	var under: Array[float] = []
	for k in range(best_from, best_from + mini(best_len, THIGH_SAMPLES)):
		under.append(heights[k])
	under.sort()
	var top := under[int((under.size() - 1) * 0.8)]
	var front := REACH - best_from * STEP
	var back := REACH - (best_from + best_len - 1) * STEP
	# A padded front bulges out below the edge, where the shins hang.
	for h: float in [0.06, 0.12]:
		var bulge := _cast(solids, origin + face * REACH + Vector3.UP * (top - h), -face, REACH)
		if bulge >= 0.0:
			front = maxf(front, minf(REACH - bulge, front + 0.08))
	# A leaning backrest is closer to the sitter than the end of the cushion.
	for h: float in [0.12, 0.24]:
		var hit := _cast(solids, origin + face * front + Vector3.UP * (top + h), -face, REACH * 2.0)
		if hit >= 0.0:
			back = maxf(back, minf(front - hit, front - 0.12))
	return {"top": top, "front": front, "back": back, "measured": true}


## Slats and button dimples leave narrow holes in the profile: fill what is under 6 cm.
static func _close_gaps(h: PackedFloat32Array) -> PackedFloat32Array:
	var out := h.duplicate()
	for i in range(1, h.size()):
		for w: int in [2, 3]:
			if i + w - 1 < h.size() and h[i - 1] >= TOP_MIN and h[i + w - 1] >= TOP_MIN:
				var edge := minf(h[i - 1], h[i + w - 1])
				for k in range(i, i + w - 1):
					out[k] = maxf(out[k], edge)
	return out


static func _drop(solids: Array, p: Vector3, floor_y: float) -> float:
	var d := _cast(solids, Vector3(p.x, floor_y + 2.2, p.z), Vector3.DOWN, 2.2)
	return 2.2 - d if d >= 0.0 else -1.0


static func _cast(solids: Array, from: Vector3, dir: Vector3, reach: float) -> float:
	var best := -1.0
	for s in solids:
		var inv: Transform3D = s["inv"]
		var hit: Dictionary = (s["tris"] as TriangleMesh).intersect_ray(inv * from, (inv.basis * dir).normalized())
		if hit.is_empty():
			continue
		var d := ((s["xf"] as Transform3D) * (hit["position"] as Vector3) - from).dot(dir)
		if d >= 0.0 and d <= reach and (best < 0.0 or d < best):
			best = d
	return best


static func _collect(node: Node, out: Array) -> void:
	for child in node.get_children():
		if child is CharacterBody3D:
			continue
		if child is MeshInstance3D and (child as MeshInstance3D).mesh != null:
			var mi := child as MeshInstance3D
			var tris := mi.mesh.generate_triangle_mesh()
			if tris != null and absf(mi.global_transform.basis.determinant()) > 1e-9:
				out.append({"tris": tris, "xf": mi.global_transform, "inv": mi.global_transform.affine_inverse()})
		_collect(child, out)
