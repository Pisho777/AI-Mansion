extends Node3D

## VIS-RIVER-01: test map with a winding river and a stepped waterfall. It is separate from
## the mansion: nothing here is saved and nothing of the estate is loaded.
##
## Keys: 1-7 views, W A S D or arrows to move, Q/E to turn, wheel to zoom, F1-F3 light,
## T for the guided tour, H hides the text.

const RIVER_SHADER := preload("res://shaders/river_water.gdshader")
const BANK_SHADER := preload("res://shaders/river_bank.gdshader")
const ROCK_SHADER := preload("res://shaders/river_rock.gdshader")
const GRASS_SHADER := preload("res://shaders/grass_tuft.gdshader")

const X0 := -78.0
const X1 := 112.0
const Z0 := -84.0
const Z1 := 84.0
const GRID := 0.5
const FALL_X := 37.0
var cuts: Array[Rect2] = []
var keep: Array[Rect2] = []

## target x, target z, target y, distance, yaw, pitch
const VIEWS := {
	"geral": [-1.0, 3.0, 1.0, 44.0, 40.0, 42.0],
	"cascata": [-6.2, -5.5, 1.6, 15.5, 32.0, 28.0],
	"impacto": [-6.6, -3.8, 0.4, 8.0, 38.0, 30.0],
	"curvas": [2.0, 11.0, 0.0, 22.0, 35.0, 48.0],
	"pedras": [3.0, 5.8, 0.0, 7.5, 40.0, 42.0],
	"margem": [9.2, 11.5, 0.0, 6.0, 62.0, 30.0],
	"nascente": [-3.5, -20.5, 5.2, 13.0, 30.0, 46.0],
}
const LIGHT := {"dia": 13.5, "tarde": 17.6, "noite": 22.0}

var course := RiverCourse.new()
var camera := Camera3D.new()
var sun := DirectionalLight3D.new()
var world_env := WorldEnvironment.new()
var ribbons: Array[Dictionary] = []
var tour := false
var hud := Label.new()

var _target := Vector3.ZERO
var _dist := 20.0
var _yaw := 40.0
var _pitch := 40.0
var _nx := int((X1 - X0) / GRID) + 1
var _nz := int((Z1 - Z0) / GRID) + 1
var _h := PackedFloat32Array()
var _above := PackedFloat32Array()
var _past := PackedFloat32Array()
var _rng := RandomNumberGenerator.new()
var _land := FastNoiseLite.new()
var _floats: Array[Dictionary] = []
var _rock_xf: Array[Array] = [[], [], []]
var _rock_info: Array[PackedColorArray] = [PackedColorArray(), PackedColorArray(), PackedColorArray()]
var _tour_t := 0.0


func _ready() -> void:
	_rng.seed = 2207
	_land.seed = 12
	_land.frequency = 0.045
	var t := Time.get_ticks_msec()
	_course()
	_ground()
	print("ground ", Time.get_ticks_msec() - t)
	_water()
	_rocks()
	print("rocks ", Time.get_ticks_msec() - t)
	_plants()
	print("plants ", Time.get_ticks_msec() - t)


func _course() -> void:
	var pts := PackedVector3Array()
	for p: Array in [
		[62.0, -86.0, 1.7], [54.0, -74.0, 1.7], [50.0, -65.0, 1.7], [41.0, -59.0, 1.7], [37.0, -53.0, 1.9],
		[FALL_X, -45.4, 2.5], [FALL_X, -42.7, 3.0], [FALL_X, -40.0, 3.2], [36.8, -35.6, 5.4], [30.5, -33.4, 3.6],
		[21.0, -34.6, 2.4], [8.0, -37.0, 2.2], [-8.0, -33.6, 2.3], [-23.0, -36.5, 2.1], [-37.0, -31.5, 2.3],
		[-45.0, -19.0, 2.2], [-40.5, -6.0, 2.3], [-45.0, 8.0, 2.3], [-40.5, 21.0, 2.2], [-42.0, 33.0, 2.2],
		[-41.0, 42.0, 2.2], [-34.0, 51.5, 2.5], [-20.0, 54.0, 2.6], [-6.0, 50.5, 2.5], [9.0, 53.0, 2.6],
		[22.0, 58.5, 3.6], [35.0, 60.5, 6.4], [46.0, 59.0, 6.2], [58.0, 55.0, 3.2], [72.0, 52.5, 2.6],
		[86.0, 57.0, 2.4], [97.0, 68.0, 2.4], [100.0, 90.0, 2.4],
	]:
		pts.append(Vector3(p[0], p[1], p[2]))
	course.last_level = -0.7
	course.setup(pts, [[-45.4, 4.5], [-42.7, 2.9], [-40.0, 1.2]])
	var s0: float = float(course.reaches[3]["i0"]) * RiverCourse.STEP
	var q := s0 + 12.0
	while q < course.length() - 4.0:
		course.rocks.append({"s": q, "t": _rng.randf_range(-1.2, 1.2), "r": _rng.randf_range(0.32, 0.62), "mid": true})
		q += _rng.randf_range(4.0, 8.0)
	# Stones on the banks, half in the water: the shore wave breaks on them too.
	var s := 2.0
	while s < course.length() - 1.0:
		var a := course.at(s)
		var side := -1.0 if _rng.randf() < 0.5 else 1.0
		if absf(s - s0) > 7.0 or s > s0 + 5.0:
			course.rocks.append({"s": s, "t": side * (float(a["half"]) - 0.05), "r": _rng.randf_range(0.24, 0.50), "mid": false})
		s += _rng.randf_range(1.1, 2.6)


static func outside(p: Vector2, r: Rect2) -> float:
	return Vector2(maxf(maxf(r.position.x - p.x, p.x - r.end.x), 0.0), maxf(maxf(r.position.y - p.y, p.y - r.end.y), 0.0)).length()


func _country(p: Vector2) -> float:
	var n := _land.get_noise_2d(p.x, p.y)
	var wild := smoothstep(0.0, 9.0, minf(outside(p, Rect2(-30, -30, 108, 71)), minf(minf(outside(p, Rect2(-90, 28, 66, 14)), outside(p, Rect2(70, 28, 60, 14))), outside(p, Rect2(33, 38, 8, 18)))))
	var y := -0.02 + n * 0.8 * wild
	var z := p.y + n * 3.0 + absf(p.x - FALL_X) * 0.06
	for step: Array in [[-40.4, 1.7], [-43.0, 1.7], [-45.8, 1.8]]:
		y += float(step[1]) * smoothstep(float(step[0]) + 0.45, float(step[0]) - 0.45, z)
	var side := maxf(smoothstep(96.0, 112.0, p.x) * smoothstep(20.0, 5.0, p.y), smoothstep(-66.0, -78.0, p.x) * smoothstep(22.0, 8.0, p.y))
	y += side * (3.0 + n * 3.0)
	y += smoothstep(-56.0, -82.0, p.y) * (5.0 + n * 7.0)
	return y


func height(p: Vector2) -> float:
	return _grid(_h, p)


func _grid(data: PackedFloat32Array, p: Vector2) -> float:
	var fx := clampf((p.x - X0) / GRID, 0.0, _nx - 1.001)
	var fz := clampf((p.y - Z0) / GRID, 0.0, _nz - 1.001)
	var ix := int(fx)
	var iz := int(fz)
	var q := iz * _nx + ix
	return lerpf(lerpf(data[q], data[q + 1], fx - ix), lerpf(data[q + _nx], data[q + _nx + 1], fx - ix), fz - iz)


func _ground() -> void:
	var v := PackedVector3Array()
	var uv := PackedVector2Array()
	for iz in _nz:
		for ix in _nx:
			var p := Vector2(X0 + ix * GRID, Z0 + iz * GRID)
			var g := course.ground(p, _country(p))
			_h.append(g.x)
			_above.append(g.y)
			_past.append(g.z)
			# The border runs on to the horizon, so the map has no visible edge.
			var far := Vector2(float(ix == _nx - 1) - float(ix == 0), float(iz == _nz - 1) - float(iz == 0)) * 90.0
			v.append(Vector3(p.x + far.x, g.x, p.y + far.y))
			uv.append(Vector2(maxf(g.y, 1.0) if g.z > 3.0 else g.y, g.z))
	var nrm := PackedVector3Array()
	for iz in _nz:
		for ix in _nx:
			var x0 := _h[iz * _nx + maxi(ix - 1, 0)]
			var x1 := _h[iz * _nx + mini(ix + 1, _nx - 1)]
			var z0 := _h[maxi(iz - 1, 0) * _nx + ix]
			var z1 := _h[mini(iz + 1, _nz - 1) * _nx + ix]
			nrm.append(Vector3(x0 - x1, 2.0 * GRID, z0 - z1).normalized())
	var idx := PackedInt32Array()
	for iz in _nz - 1:
		for ix in _nx - 1:
			var q := iz * _nx + ix
			var qr := Rect2(X0 + ix * GRID, Z0 + iz * GRID, GRID, GRID)
			if cuts.any(func(c: Rect2) -> bool: return c.encloses(qr)):
				continue
			idx.append_array([q, q + 1, q + _nx, q + 1, q + _nx + 1, q + _nx])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_NORMAL] = nrm
	arr[Mesh.ARRAY_TEX_UV] = uv
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	var mat := ShaderMaterial.new()
	mat.shader = BANK_SHADER
	m.surface_set_material(0, mat)
	var mi := MeshInstance3D.new()
	mi.name = "Terreno"
	mi.mesh = m
	add_child(mi)


func _water() -> void:
	for n in course.reaches.size():
		var rb := course.ribbon(n, height)
		ribbons.append(rb)
		var mat := ShaderMaterial.new()
		mat.shader = RIVER_SHADER
		mat.resource_name = "RiverWater"
		# Upstream water is drawn last: each fall hangs in front of the pool under it.
		mat.render_priority = course.reaches.size() - n
		var mi := MeshInstance3D.new()
		mi.name = "Rio_%d" % n
		mi.mesh = rb["mesh"]
		mi.material_override = mat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi.extra_cull_margin = 0.5
		add_child(mi)
		var r := course.reaches[n]
		if float(r["impact"]) >= 0.0:
			_spray(n, r)


## Drops and mist where a fall lands.
func _spray(n: int, r: Dictionary) -> void:
	var a := course.at(float(r["impact"]))
	var d: Vector2 = a["dir"]
	var c: Vector2 = a["pos"]
	var w: float = float(course.half[r["i0"]])
	var foot := Node3D.new()
	foot.name = "Impacto_%d" % n
	foot.position = Vector3(c.x, float(r["level"]), c.y)
	add_child(foot)
	var spots: Array[Vector4] = []
	for i in 9:
		var q := Vector2(-d.y, d.x) * lerpf(-w * 0.9, w * 0.9, float(i) / 8.0)
		spots.append(Vector4(q.x, q.y, d.x * 0.3, d.y * 0.3))
	var last := n == course.reaches.size() - 1
	var drops := WaterChurn.droplets(spots, 0.03, 1.9 if last else 1.35, 26)
	drops.lifetime = 0.75
	foot.add_child(drops)
	var mist := WaterChurn.steam(Vector2(w, 0.5), 0.15)
	mist.name = "Nevoa"
	mist.amount = 30 if last else 14
	mist.lifetime = 2.6
	(mist.process_material as ParticleProcessMaterial).initial_velocity_max = 0.55
	(mist.process_material as ParticleProcessMaterial).spread = 40.0
	mist.draw_pass_1 = WaterChurn.dot_mesh(1.25, Color(0.95, 0.99, 1.0, 0.30))
	foot.add_child(mist)


# --- Rocks -------------------------------------------------------------------------------

## A boulder cut by planes, radius about 1, sitting on y = 0.
static func rock_mesh(variant: int) -> ArrayMesh:
	var rng := RandomNumberGenerator.new()
	rng.seed = 900 + variant * 37
	var cuts: Array[Plane] = []
	for i in 13:
		var y := rng.randf_range(-0.35, 1.0)
		var a := TAU * (float(i) * 0.382 + rng.randf() * 0.12)
		cuts.append(Plane(Vector3(cos(a) * sqrt(1.0 - y * y * 0.98), y, sin(a) * sqrt(1.0 - y * y * 0.98)).normalized(), rng.randf_range(0.66, 0.90)))
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rings := 18
	var segs := 30
	for r in rings + 1:
		var lat := PI * (float(r) / rings - 0.5)
		for s in segs:
			var a := TAU * float(s) / segs
			var q := Vector3(cos(lat) * cos(a), sin(lat), cos(lat) * sin(a))
			var k := 1.0
			for c in cuts:
				var f := q.dot(c.normal)
				if f > 0.05:
					k = minf(k, c.d / f)
			k *= 1.0 + 0.035 * sin(q.x * 9.0 + variant) * sin(q.z * 8.0) + 0.02 * sin(q.y * 17.0)
			st.set_smooth_group(0)
			st.add_vertex(q * k * Vector3(1.0, 0.80, 1.0))
	for r in rings:
		for s in segs:
			var t := (s + 1) % segs
			for i in [r * segs + s, (r + 1) * segs + t, (r + 1) * segs + s, r * segs + s, r * segs + t, (r + 1) * segs + t]:
				st.add_index(i)
	st.generate_normals()
	return st.commit()


func _add_rock(p: Vector2, y: float, r: float, water: float, tall: float = 1.0) -> void:
	var kind := _rng.randi_range(0, 2)
	var b := Basis.from_euler(Vector3(_rng.randf_range(-0.15, 0.15), _rng.randf() * TAU, _rng.randf_range(-0.15, 0.15)))
	b = b.scaled(Vector3(r * 1.14, r * tall * _rng.randf_range(0.9, 1.25), r * 1.14))
	_rock_xf[kind].append(Transform3D(b, Vector3(p.x, y, p.y)))
	_rock_info[kind].append(Color(water, _rng.randf(), 0.0, 0.0))


func _rocks() -> void:
	for r in course.rocks:
		var p := course.place(r["s"], r["t"])
		var lv: float = course.at(r["s"])["level"]
		_add_rock(p, lv - float(r["r"]) * 0.30, r["r"], lv, 1.15 if r["mid"] else 1.0)
	# Big stones that frame each fall.
	for n in course.reaches.size() - 1:
		var r := course.reaches[n]
		var s: float = float(r["i1"]) * RiverCourse.STEP
		var a := course.at(s)
		for side in [-1.0, 1.0]:
			for i in 5:
				var t: float = side * (float(a["half"]) + _rng.randf_range(0.35, 0.65) + i * 0.75)
				var p := course.place(s + _rng.randf_range(-0.15, 0.65), t)
				var foot: float = float(r["level"]) - float(r["drop"])
				var low := height(p + (a["dir"] as Vector2) * 0.7)
				var rad := _rng.randf_range(0.65, 1.05)
				_add_rock(p, lerpf(low, float(r["level"]), _rng.randf_range(0.15, 0.55)), rad, foot, 1.2)
	# Loose stones on the shore and a few in the grass.
	var tries := 0
	while tries < 4500:
		tries += 1
		var p := Vector2(_rng.randf_range(X0 + 2.0, X1 - 2.0), _rng.randf_range(Z0 + 2.0, Z1 - 2.0))
		var e := _grid(_past, p)
		if _taken(p, 0.8):
			continue
		if e > 0.0 and e < 1.3 or (e > 3.0 and tries % 24 == 0):
			var r := _rng.randf_range(0.08, 0.26) if e < 1.3 else _rng.randf_range(0.3, 0.7)
			_add_rock(p, height(p) + r * 0.1, r, height(p) - _grid(_above, p))
	var mat := ShaderMaterial.new()
	mat.shader = ROCK_SHADER
	for k in 3:
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_custom_data = true
		mm.mesh = rock_mesh(k)
		mm.instance_count = _rock_xf[k].size()
		for i in mm.instance_count:
			mm.set_instance_transform(i, _rock_xf[k][i])
			mm.set_instance_custom_data(i, _rock_info[k][i])
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "Pedras_%d" % k
		mmi.multimesh = mm
		mmi.material_override = mat
		add_child(mmi)


# --- Plants ------------------------------------------------------------------------------

func _flat(p: Vector2) -> bool:
	var h := height(p)
	return absf(height(p + Vector2(0.5, 0.0)) - h) < 0.28 and absf(height(p + Vector2(0.0, 0.5)) - h) < 0.28


func _plants() -> void:
	var tufts := {"short": [], "tall": [], "wild": []}
	for i in 170000:
		var p := Vector2(_rng.randf_range(X0, X1), _rng.randf_range(Z0, Z1))
		var e := _grid(_past, p)
		if e < 0.45 or _taken(p, 0.2) or p.y < -66.0 or _grid(_above, p) < 0.24 or not _flat(p):
			continue
		var near := 1.0 - smoothstep(0.5, 2.0, e)
		var kind := "tall" if _rng.randf() < 0.18 + near * 0.4 else ("wild" if _rng.randf() < 0.22 else "short")
		var k := _rng.randf_range(0.95, 1.35) * (1.0 + near * 0.35)
		var b := Basis.from_euler(Vector3(_rng.randf_range(-0.1, 0.1), _rng.randf() * TAU, _rng.randf_range(-0.1, 0.1))).scaled_local(Vector3.ONE * k)
		(tufts[kind] as Array).append(Transform3D(b, Vector3(p.x, height(p) - 0.02, p.y)))
	var mat := ShaderMaterial.new()
	mat.shader = GRASS_SHADER
	for kind: String in tufts:
		var list: Array = tufts[kind]
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_custom_data = true
		mm.mesh = GrassTuftMesh.get_full_tuft(kind, 3)
		mm.instance_count = list.size()
		for i in list.size():
			mm.set_instance_transform(i, list[i])
			mm.set_instance_custom_data(i, Color(_rng.randf(), _rng.randf(), _rng.randf(), 0.25 if kind == "wild" else 0.0))
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "Grama_" + kind
		mmi.multimesh = mm
		mmi.material_override = mat
		mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mmi)
	# Trees: a loose wood around the valley, cherries near the falls.
	var placed: Array[Vector2] = []
	for p: Vector2 in [Vector2(28.5, -39.2), Vector2(45.5, -38.6), Vector2(46.0, -31.0), Vector2(27.6, -28.0), Vector2(32.6, -20.0), Vector2(41.4, -20.0), Vector2(32.6, -14.0), Vector2(41.4, -14.0),
		Vector2(32.0, 44.0), Vector2(42.0, 44.0), Vector2(30.6, 49.5), Vector2(43.6, 49.0), Vector2(-49.5, 28.0), Vector2(-49.5, 42.0), Vector2(-35.0, 27.5), Vector2(-34.0, 43.0), Vector2(-36.0, 6.0), Vector2(-35.0, -14.0), Vector2(12.0, 47.5), Vector2(62.0, 47.5)]:
		NatureProps.spawn(self, NatureProps.TREE_BLOSSOM, Vector3(p.x, height(p), p.y), _rng.randf() * 360.0, _rng.randf_range(0.6, 0.75))
		placed.append(p)
	for i in 3600:
		var p := Vector2(_rng.randf_range(X0 - 14.0, X1 + 20.0), _rng.randf_range(Z0 - 12.0, Z1 + 26.0))
		var hill := p.y < -44.0
		var far := hill or p.x < -54.0 or p.x > 84.0 or p.y > 66.0
		var gap := 3.7 if far else 6.0
		if _grid(_past, p) < 3.0 or _taken(p, 2.0) or not _flat(p) or (absf(p.x - FALL_X) < 8.0 and p.y > -56.0 and p.y < -28.0) or placed.any(func(q: Vector2) -> bool: return q.distance_to(p) < gap):
			continue
		placed.append(p)
		var pine := hill and _rng.randf() < 0.65
		NatureProps.spawn(self, NatureProps.pick(NatureProps.TREES_GROVE if pine else NatureProps.TREES_GARDEN, _rng), Vector3(p.x, height(p) - 0.05, p.y), _rng.randf() * 360.0, _rng.randf_range(0.55, 0.85))
	for i in 1500:
		var p := Vector2(_rng.randf_range(X0 + 1.0, X1 - 1.0), _rng.randf_range(Z0 + 1.0, Z1 - 1.0))
		var e := _grid(_past, p)
		if e < 0.9 or e > 7.0 or _taken(p, 0.6) or not _flat(p):
			continue
		var rel := NatureProps.pick(NatureProps.FLOWERS if i % 3 != 0 else NatureProps.BUSHES, _rng)
		NatureProps.spawn(self, rel, Vector3(p.x, height(p) - 0.02, p.y), _rng.randf() * 360.0, _rng.randf_range(0.9, 1.4))


func _taken(p: Vector2, m: float) -> bool:
	return keep.any(func(r: Rect2) -> bool: return r.grow(m).has_point(p))
