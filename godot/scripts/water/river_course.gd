class_name RiverCourse
extends RefCounted

## VIS-RIVER-01: the course of a river. From a list of points it works out the bends, the
## carved ground, the water ribbon with its falls, and the current at every vertex: faster
## on the outside of a bend, slow at the banks, and parted by each rock.
##
## A "reach" is a stretch of water at one level that ends in a fall (or at the edge of the
## map). Rows of the ribbon are [center, downstream dir, s, ...]; columns go across.

const STEP := 0.25 # metres between samples of the centre line
const ROW := 0.14
const COLS := 36
const MARGIN := 0.75 # the ribbon goes this far under the banks
const GRAVITY := 7.0
const CELL := 3.0

## x, z, half width of the water.
var points: PackedVector3Array
## [z where the water goes over the edge, level before it], in order downstream.
var lips: Array
var last_level := 0.0
var bed_depth := 0.75

var pos := PackedVector2Array()
var dir := PackedVector2Array()
var half := PackedFloat32Array()
var bend := PackedFloat32Array()
var level := PackedFloat32Array()
var reaches: Array[Dictionary] = [] # {i0, i1, level, drop, s_impact}
var rocks: Array[Dictionary] = [] # {s, t, r}

var _cells := {}
var _noise := FastNoiseLite.new()


func setup(p_points: PackedVector3Array, p_lips: Array) -> void:
	points = p_points
	lips = p_lips
	_noise.seed = 71
	_noise.frequency = 0.11
	_sample_line()
	_split_reaches()


func _sample_line() -> void:
	var raw := PackedVector3Array()
	for i in points.size() - 1:
		var a := points[maxi(i - 1, 0)]
		var b := points[i]
		var c := points[i + 1]
		var d := points[mini(i + 2, points.size() - 1)]
		for k in 40:
			raw.append(b.cubic_interpolate(c, a, d, float(k) / 40.0))
	raw.append(points[points.size() - 1])
	var left := 0.0
	for i in raw.size() - 1:
		var a := Vector2(raw[i].x, raw[i].y)
		var b := Vector2(raw[i + 1].x, raw[i + 1].y)
		var l := a.distance_to(b)
		while left <= l:
			var k := left / l
			pos.append(a.lerp(b, k))
			half.append(lerpf(raw[i].z, raw[i + 1].z, k))
			left += STEP
		left -= l
	for i in pos.size():
		dir.append((pos[mini(i + 1, pos.size() - 1)] - pos[maxi(i - 1, 0)]).normalized())
	for i in pos.size():
		var a := dir[maxi(i - 3, 0)]
		var b := dir[mini(i + 3, pos.size() - 1)]
		bend.append(a.angle_to(b) / (6.0 * STEP))


func _split_reaches() -> void:
	var i0 := 0
	for n in lips.size() + 1:
		var i1 := pos.size() - 1
		var lv := last_level
		var drop := 0.0
		if n < lips.size():
			lv = lips[n][1]
			drop = lv - (float(lips[n + 1][1]) if n + 1 < lips.size() else last_level)
			i1 = i0
			while i1 < pos.size() - 1 and pos[i1].y < float(lips[n][0]):
				i1 += 1
		var r := {"i0": i0, "i1": i1, "level": lv, "drop": drop, "impact": -1.0}
		if n > 0:
			var up: float = reaches[n - 1]["drop"]
			r["impact"] = i0 * STEP + fall_reach(up)
		reaches.append(r)
		i0 = i1
	level.resize(pos.size())
	for r in reaches:
		for i in range(r["i0"], int(r["i1"]) + 1):
			level[i] = r["level"]


static func fall_time(drop: float) -> float:
	return sqrt(2.0 * (drop + 0.12) / GRAVITY)


static func fall_reach(drop: float) -> float:
	return 1.35 * fall_time(drop)


func length() -> float:
	return (pos.size() - 1) * STEP


## Centre, direction and half width at `s` metres.
func at(s: float) -> Dictionary:
	var f := clampf(s / STEP, 0.0, pos.size() - 1.001)
	var i := int(f)
	var k := f - i
	return {
		"pos": pos[i].lerp(pos[i + 1], k), "dir": dir[i].lerp(dir[i + 1], k).normalized(),
		"half": lerpf(half[i], half[i + 1], k), "bend": lerpf(bend[i], bend[i + 1], k), "level": level[i],
	}


## River coordinates to the map (x, z). Positive t is the right bank.
func place(s: float, t: float) -> Vector2:
	var a := at(s)
	var d: Vector2 = a["dir"]
	return (a["pos"] as Vector2) + Vector2(-d.y, d.x) * t


## Nearest sample of the centre line: [index, distance].
func nearest(p: Vector2) -> Array:
	var key := Vector2i(floori(p.x / CELL), floori(p.y / CELL))
	if not _cells.has(key):
		var mid := (Vector2(key) + Vector2(0.5, 0.5)) * CELL
		var best := INF
		for q in pos:
			best = minf(best, q.distance_to(mid))
		var list := PackedInt32Array()
		for i in pos.size():
			if pos[i].distance_to(mid) <= best + CELL * 1.45:
				list.append(i)
		_cells[key] = list
	var bi := 0
	var bd := INF
	for i: int in _cells[key]:
		var d := pos[i].distance_squared_to(p)
		if d < bd:
			bd = d
			bi = i
	return [bi, sqrt(bd)]


## Distance past the shoreline (negative = in the water) and the water level there.
func shore(p: Vector2) -> Vector3:
	var n := nearest(p)
	var i: int = n[0]
	var side := signf(dir[i].cross(p - pos[i]))
	var w := half[i] + _noise.get_noise_2d(i * STEP * 6.0, side * 40.0) * 0.55
	return Vector3(float(n[1]) - w, level[i], w)


## Ground height. `land` is the height the country would have without the river.
func ground(p: Vector2, land: float) -> Vector3:
	var sh := shore(p)
	var e := sh.x
	var lv := sh.y
	var y: float
	if e < 0.0:
		var k := clampf(-e / sh.z, 0.0, 1.0)
		var deep := bed_depth * (1.0 + maxf(0.0, sh.z - 2.2) * 0.25)
		y = lv - deep * (1.0 - pow(1.0 - k, 2.2))
	else:
		var bank := lv + 0.42 * smoothstep(0.0, 1.3, e) + e * 0.03
		y = lerpf(bank, maxf(land, lv + 0.35) if absf(land - lv) < 2.5 else land, smoothstep(0.6, 5.5, e))
	return Vector3(y, y - lv, e)


## Current and foam at (s, t): [across, downstream, foam, bump].
func flow(s: float, t: float, w: float, turn: float, impact: float, near: Array[Dictionary]) -> Vector4:
	var k := clampf(absf(t) / maxf(w, 0.1), 0.0, 1.0)
	var u := 2.9 / (w + 0.6) * (1.0 - 0.72 * k * k) * clampf(1.0 - turn * t * 1.3, 0.45, 1.6)
	var v := Vector2(0.0, u)
	var foam := clampf((u - 1.25) * 0.35, 0.0, 0.25)
	var bump := 0.0
	for r in near:
		var x: float = s - float(r["s"])
		var y: float = t - float(r["t"])
		var rad: float = float(r["r"]) * 1.02
		var d := maxf(sqrt(x * x + y * y), rad * 0.75)
		var q := rad * rad / (d * d)
		# Water parted by a round obstacle.
		v += Vector2(-2.0 * q * x * y / (d * d), -q * (x * x - y * y) / (d * d)) * u
		var gap := d - rad
		var front := maxf(0.0, -x / d)
		foam += exp(-pow((gap - 0.05) / 0.13, 2.0)) * (0.45 + 0.55 * front)
		bump += 0.10 * exp(-pow((gap - 0.12) / 0.20, 2.0)) * pow(front, 1.4)
		if x > 0.0:
			# The two arms of the wake, and the broken water between them.
			var arm := rad * 0.95 + x * 0.34
			var a := exp(-pow((absf(y) - arm) / (0.09 + x * 0.07), 2.0)) * exp(-x / (rad * 5.0)) * smoothstep(0.0, rad, x)
			foam += a * 0.62
			bump += a * 0.040
			var core := exp(-pow(y / (rad * 0.85 + x * 0.10), 2.0)) * exp(-x / (rad * 3.2)) * smoothstep(rad * 0.5, rad * 1.2, x)
			foam += core * 0.50
			bump -= core * 0.045
			v *= 1.0 - 0.55 * core
	if impact >= 0.0:
		var past := s - impact
		foam += exp(-pow(past / 0.55, 2.0)) * 1.1 * smoothstep(1.25, 0.95, k)
		if past > 0.0:
			foam += exp(-past / 2.6) * 0.50 + exp(-past / 9.0) * 0.10
			v.y += exp(-past / 1.6) * 0.9 * (1.0 - k)
			v.x += signf(t) * exp(-past / 1.8) * 0.45 * k
		else:
			v.y *= 0.3
	return Vector4(v.x, v.y, clampf(foam, 0.0, 1.1), bump)


## Builds the water of reach `n`. `height` gives the finished ground at a Vector2.
## Returns {mesh, rows: [[pos per column], [velocity per column]], ...} for floating things.
func ribbon(n: int, height: Callable) -> Dictionary:
	var r := reaches[n]
	var s0: float = float(r["i0"]) * STEP
	var s1: float = float(r["i1"]) * STEP
	var lv: float = r["level"]
	var drop: float = r["drop"]
	var impact: float = r["impact"]
	var rows: Array[Vector4] = [] # s, extra forward, y, fall progress
	var count := maxi(2, int((s1 - s0) / ROW))
	for i in count + 1:
		rows.append(Vector4(lerpf(s0, s1, float(i) / count), 0.0, lv, 0.0))
	var t_fall := fall_time(drop) if drop > 0.0 else 0.0
	if drop > 0.0:
		for i in range(1, 19):
			var tau := t_fall * float(i) / 18.0
			rows.append(Vector4(s1, 1.35 * tau, lv - 0.5 * GRAVITY * tau * tau, float(i) / 18.0))
	var v := PackedVector3Array()
	var uv := PackedVector2Array()
	var c0 := PackedFloat32Array()
	var c1 := PackedFloat32Array()
	var track_v: Array[PackedVector2Array] = []
	for row in rows:
		var a := at(row.x - 0.001)
		var d: Vector2 = a["dir"]
		var right := Vector2(-d.y, d.x)
		var w: float = a["half"]
		var to_lip := (s1 - row.x) if drop > 0.0 else 99.0
		var reach_w := w + MARGIN * clampf(to_lip / 1.2, 0.0, 1.0)
		var near: Array[Dictionary] = []
		for k in rocks:
			var ds: float = row.x - float(k["s"])
			if ds > -1.6 and ds < float(k["r"]) * 14.0:
				near.append(k)
		var vel_row := PackedVector2Array()
		for c in COLS + 1:
			var t := lerpf(-reach_w, reach_w, float(c) / COLS)
			var p: Vector2 = (a["pos"] as Vector2) + right * t + d * row.y
			var y := row.z
			var f := flow(row.x, t, w, a["bend"], impact, near)
			var depth := 1.0
			if row.w <= 0.0:
				depth = lv - float(height.call(p))
				y += f.w
			var foam := f.z
			# The water draws together and whitens as it goes over.
			foam += exp(-to_lip / 0.45) * 0.28 * (1.0 if row.w <= 0.0 else 0.0)
			v.append(Vector3(p.x, y, p.y))
			uv.append(Vector2(t, row.x + row.y))
			c0.append_array([f.x, f.y + exp(-to_lip / 0.8) * 0.6, foam, depth])
			var away := 99.0
			if impact >= 0.0:
				away = Vector2(row.x - impact, maxf(0.0, absf(t) - w * 0.8)).length()
			c1.append_array([away, row.w, row.w * t_fall, f.w])
			vel_row.append(Vector2(f.x, f.y))
		track_v.append(vel_row)
	var idx := PackedInt32Array()
	var stride := COLS + 1
	for i in rows.size() - 1:
		for c in COLS:
			var q := i * stride + c
			idx.append_array([q, q + stride, q + 1, q + 1, q + stride, q + stride + 1])
	var nrm := PackedVector3Array()
	nrm.resize(v.size())
	for i in rows.size():
		for c in stride:
			var along := v[mini(i + 1, rows.size() - 1) * stride + c] - v[maxi(i - 1, 0) * stride + c]
			var across := v[i * stride + mini(c + 1, COLS)] - v[i * stride + maxi(c - 1, 0)]
			var q := along.cross(across).normalized()
			nrm[i * stride + c] = q if q.y >= 0.0 else -q
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_NORMAL] = nrm
	arr[Mesh.ARRAY_TEX_UV] = uv
	arr[Mesh.ARRAY_CUSTOM0] = c0
	arr[Mesh.ARRAY_CUSTOM1] = c1
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	var fmt := (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT) | (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT)
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, fmt)
	return {"mesh": m, "verts": v, "vel": track_v, "rows": rows.size(), "s0": s0}
