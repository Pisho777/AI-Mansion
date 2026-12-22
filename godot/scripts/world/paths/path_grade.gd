class_name PathGrade
extends RefCounted

## Height of a path over the land and what the land does to receive it (PATH-PROC-01).
##
## The centre line gets its own even profile, the ground is levelled across the path and
## blended back at the sides, and the stretches that are too steep to walk become flights of
## steps: treads of equal height, level, on a solid base, between two low walls.

const STEP_RISE := 0.16
const STEEP := 0.24 # above this slope a path needs steps
const SHOULDER := 1.6 # metres of ground blended at each side

var line: PackedVector2Array
var run := PackedFloat32Array() # metres from the start
var level := PackedFloat32Array() # height of the path
var half: float
var flights: Array[Vector2i] = [] # first and last sample of each flight of steps
var _grid: Dictionary = {}


## `heights`: [[metres along the path 0..1, height], ...], or empty to follow the land that
## `ground` (Vector2 -> float) describes.
func _init(centre: PackedVector2Array, width: float, heights: Array, ground: Callable) -> void:
	line = centre
	half = width * 0.5
	run.resize(line.size())
	level.resize(line.size())
	for i in range(1, line.size()):
		run[i] = run[i - 1] + line[i].distance_to(line[i - 1])
	var total := run[run.size() - 1]
	for i in line.size():
		if heights.is_empty():
			level[i] = ground.call(line[i])
		else:
			var f := run[i] / total
			level[i] = heights[heights.size() - 1][1]
			for k in heights.size() - 1:
				if f <= heights[k + 1][0]:
					level[i] = remap(f, heights[k][0], heights[k + 1][0], heights[k][1], heights[k + 1][1])
					break
	if heights.is_empty():
		for _pass in 14:
			var old := level.duplicate()
			for i in range(1, line.size() - 1):
				level[i] = (old[i - 1] + old[i] * 2.0 + old[i + 1]) * 0.25
	_find_flights()
	for i in line.size():
		var c := Vector2i((line[i] / 4.0).floor())
		for dx in range(-1, 2):
			for dz in range(-1, 2):
				var q := c + Vector2i(dx, dz)
				if not _grid.has(q):
					_grid[q] = PackedInt32Array()
				_grid[q].append(i)


func _find_flights() -> void:
	var from := -1
	for i in range(0, line.size() - 1):
		var steep := absf(level[i + 1] - level[i]) / maxf(0.01, run[i + 1] - run[i]) > STEEP
		if steep and from < 0:
			from = i
		if from >= 0 and (not steep or i == line.size() - 2):
			var to := i if not steep else i + 1
			if absf(level[to] - level[from]) > STEP_RISE * 1.5:
				flights.append(Vector2i(from, to))
			from = -1


func on_steps(i: int) -> bool:
	for f in flights:
		if i >= f.x and i <= f.y:
			return true
	return false


## The land with this path cut into it: x = height, y = how much the path decides (0..1).
func carve(p: Vector2, natural: float) -> Vector2:
	var best := INF
	var h := natural
	var at := -1
	for i: int in _grid.get(Vector2i((p / 4.0).floor()), PackedInt32Array()):
		var j := mini(i + 1, line.size() - 1)
		var ab := line[j] - line[i]
		var t := clampf((p - line[i]).dot(ab) / maxf(ab.length_squared(), 0.0001), 0.0, 1.0)
		var d := p.distance_to(line[i] + ab * t)
		if d < best:
			best = d
			h = lerpf(level[i], level[j], t)
			at = i
	if at < 0 or best > half + SHOULDER + 1.0:
		return Vector2(natural, 0.0)
	# Under a flight the ground stays below the treads; its side walls cover the edge.
	if on_steps(at) and best < half + 0.45:
		h -= 0.42
	var k := 1.0 - smoothstep(half + 0.55, half + 0.55 + SHOULDER, best)
	return Vector2(lerpf(natural, h, k), k)


func _side(i: int) -> Vector2:
	var d := (line[mini(i + 1, line.size() - 1)] - line[maxi(i - 1, 0)]).normalized()
	return Vector2(-d.y, d.x)


## Point at `s` metres: [position, side, height].
func at(s: float) -> Array:
	var i := clampi(run.bsearch(s) - 1, 0, line.size() - 2)
	var t := clampf((s - run[i]) / maxf(0.001, run[i + 1] - run[i]), 0.0, 1.0)
	return [line[i].lerp(line[i + 1], t), _side(i).lerp(_side(i + 1), t).normalized(), lerpf(level[i], level[i + 1], t)]


static func _quad(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3, out: Vector3) -> void:
	var n := (c - a).cross(b - a).normalized()
	var order := [a, b, c, a, c, d]
	if n.dot(out) < 0.0:
		n = -n
		order = [a, c, b, a, d, c]
	for p: Vector3 in order:
		st.set_normal(n)
		st.add_vertex(p)


static func _solid(st: SurfaceTool, foot: Array, low: Array, top: Array) -> void:
	# Four corners in the plan (around), with the height under and over each one.
	var mid: Vector2 = (Vector2(foot[0]) + foot[1] + foot[2] + foot[3]) * 0.25
	var v := func(i: int, h: Array) -> Vector3: return Vector3(foot[i].x, h[i], foot[i].y)
	_quad(st, v.call(0, top), v.call(1, top), v.call(2, top), v.call(3, top), Vector3.UP)
	for i in 4:
		var j := (i + 1) % 4
		var o: Vector2 = (foot[i] + foot[j]) * 0.5 - mid
		_quad(st, v.call(i, low), v.call(j, low), v.call(j, top), v.call(i, top), Vector3(o.x, 0, o.y))


## Steps and side walls of every flight, one mesh for each material.
func steps_mesh(tread: Material, wall: Material) -> ArrayMesh:
	var a := SurfaceTool.new()
	a.begin(Mesh.PRIMITIVE_TRIANGLES)
	var b := SurfaceTool.new()
	b.begin(Mesh.PRIMITIVE_TRIANGLES)
	for f in flights:
		var s0 := run[f.x]
		var s1 := run[f.y]
		var h0 := level[f.x]
		var h1 := level[f.y]
		var n := maxi(2, roundi(absf(h1 - h0) / STEP_RISE))
		var going := (s1 - s0) / n
		for i in n:
			# The tread is as high as its upper end, so the last one is flush with the landing.
			var up := h1 > h0
			var y := lerpf(h0, h1, float(i + 1 if up else i) / n)
			var p := at(s0 + going * i - (0.03 if up else 0.0))
			var q := at(s0 + going * (i + 1) + (0.0 if up else 0.03))
			var w := half + 0.02
			var foot := [p[0] - p[1] * w, q[0] - q[1] * w, q[0] + q[1] * w, p[0] + p[1] * w]
			_solid(a, foot, [y - 0.7, y - 0.7, y - 0.7, y - 0.7], [y, y, y, y])
		for side: float in [-1.0, 1.0]:
			var from := s0 - 0.35
			var to := s1 + 0.35
			var m := maxi(2, int((to - from) / 0.5))
			for i in m:
				var p := at(lerpf(from, to, float(i) / m))
				var q := at(lerpf(from, to, float(i + 1) / m))
				var near := half
				var far := half + 0.34
				var foot := [p[0] + p[1] * side * near, q[0] + q[1] * side * near, q[0] + q[1] * side * far, p[0] + p[1] * side * far]
				var hp: float = p[2] + 0.30
				var hq: float = q[2] + 0.30
				_solid(b, foot, [hp - 1.7, hq - 1.7, hq - 1.7, hp - 1.7], [hp, hq, hq, hp])
	var m := ArrayMesh.new()
	if not flights.is_empty():
		a.commit(m)
		b.commit(m)
		m.surface_set_material(0, tread)
		m.surface_set_material(1, wall)
	return m


## Posts of a railing on one side (-1 or 1), as runs of points that never cross another
## path: `clear` (Vector2 -> metres to the nearest other path) opens the junctions.
func rail_runs(side: float, clear: Callable, offset: float = 0.40, every: float = 1.9, gap: float = 0.55) -> Array:
	var out: Array = []
	var now := PackedVector3Array()
	var total := run[run.size() - 1]
	var n := maxi(1, roundi(total / every))
	for i in n + 1:
		var p := at(total * i / n)
		var q: Vector2 = p[0] + p[1] * side * (half + offset)
		var ok: bool = clear.call(q) > gap
		if ok and not now.is_empty():
			# The rail between two posts must be clear too, not only its ends.
			var last := Vector2(now[now.size() - 1].x, now[now.size() - 1].z)
			for k: float in [0.25, 0.5, 0.75]:
				if clear.call(last.lerp(q, k)) <= gap * 0.6:
					ok = false
		if ok:
			now.append(Vector3(q.x, p[2], q.y))
		elif not now.is_empty():
			out.append(now)
			now = PackedVector3Array()
	if not now.is_empty():
		out.append(now)
	return out.filter(func(r: PackedVector3Array) -> bool: return r.size() >= 3)
