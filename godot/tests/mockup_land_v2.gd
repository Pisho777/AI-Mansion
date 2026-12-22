extends Node3D
## Throwaway mock-up, version 2 of the world map (docs/arte/mapa-mundo). Not used by the game.
## Land, water, rocks, paths and forests. World metres, +X east, +Z south.

const X0 := -96.0
const X1 := 180.0
const Z0 := -128.0
const Z1 := 128.0
const GRID := 0.6
const CHUNK := 40 # cells
const FALLS := Vector2(66.0, -78.0)
const HILL := Vector2(-20.0, -46.0)
const KIOSK := Vector2(84.0, 31.5)
const WATER := -0.7
const U := Vector2(0.91355, -0.40674) # screen right on the ground (camera yaw 24)
const V := Vector2(0.40674, 0.91355)

var courses: Array[RiverCourse] = []
var cuts: Array[Rect2] = []
var net: PathNetwork
var grades := {} # path id -> PathGrade
var field := ScatterField.new()
var wide_forest := false
var pads: Array = [] # [centre, radius]
var lots: Array[Rect2] = [] # flat ground without wild plants

var _rng := RandomNumberGenerator.new()
var _land := FastNoiseLite.new()
var _nx := int((X1 - X0) / GRID) + 1
var _nz := int((Z1 - Z0) / GRID) + 1
var _h := PackedFloat32Array()
var _above := PackedFloat32Array()
var _past := PackedFloat32Array()
var _mask := PackedByteArray() # 1 = path or lot, 2 = keep trees away
var _rock_xf: Array[Array] = [[], [], []]
var _rock_info: Array[PackedColorArray] = [PackedColorArray(), PackedColorArray(), PackedColorArray()]


func build() -> void:
	_rng.seed = 2207
	_land.seed = 12
	_land.frequency = 0.03
	var t := Time.get_ticks_msec()
	add_child(field)
	_courses()
	net.update()
	print("paths ", Time.get_ticks_msec() - t)
	_grade_paths()
	_paint_mask()
	_ground()
	print("ground ", Time.get_ticks_msec() - t)
	_water()
	_rocks()
	print("rocks ", Time.get_ticks_msec() - t)
	_grass()
	_forest()
	print("plants ", Time.get_ticks_msec() - t)


func _course(points: Array, lips: Array) -> RiverCourse:
	var c := RiverCourse.new()
	var pts := PackedVector3Array()
	for p: Array in points:
		pts.append(Vector3(p[0], p[1], p[2]))
	c.last_level = WATER
	c.setup(pts, lips)
	courses.append(c)
	return c


func _courses() -> void:
	# The river. It parts above the falls and joins again in the pool.
	var a := _course([
		[92.0, -140.0, 2.6], [82.0, -118.0, 2.6], [73.0, -104.0, 2.8], [69.5, -95.0, 3.2], [71.0, -88.0, 3.0], [71.0, -82.0, 3.1],
		[71.0, -77.5, 3.4], [71.0, -72.0, 3.8], [69.0, -66.5, 6.0], [64.5, -61.0, 7.0], [58.0, -56.0, 4.2], [57.0, -50.5, 3.6], [63.5, -46.5, 3.7],
		[63.5, -40.5, 3.8], [53.5, -33.5, 3.7], [44.5, -25.0, 3.7], [48.0, -18.5, 3.7], [56.5, -13.5, 3.8], [55.0, -5.5, 3.8],
		[51.0, 3.0, 4.6], [57.0, 12.0, 5.6], [61.5, 19.0, 4.4], [64.0, 25.5, 4.4], [64.5, 32.0, 5.5], [64.5, 38.0, 6.0]],
		[[-82.0, 12.2], [-77.5, 8.8], [-72.0, 4.6]])
	var b := _course([[69.0, -96.0, 2.0], [64.0, -90.0, 2.2], [62.0, -85.0, 2.4], [62.0, -80.0, 2.6], [62.0, -76.0, 2.7], [62.0, -73.0, 3.0], [62.5, -68.5, 3.4]],
		[[-83.4, 12.2], [-79.4, 7.4], [-73.0, 3.2]])
	# The lake lies along the bottom of the picture.
	var c := Vector2(66.0, 54.0)
	var lake: Array = []
	for w: Array in [[-41.0, 1.0], [-37.0, 6.5], [-29.0, 11.5], [-18.0, 14.5], [-6.0, 16.0], [6.0, 16.0], [18.0, 14.0], [28.0, 10.5], [35.0, 6.0], [39.0, 1.0]]:
		var p := c + U * float(w[0])
		lake.append([p.x, p.y, w[1]])
	_course(lake, [])
	var s0: float = float(a.reaches[3]["i0"]) * RiverCourse.STEP
	var s := s0 + 9.0
	while s < a.length() - 9.0:
		a.rocks.append({"s": s, "t": _rng.randf_range(-1.8, 1.8), "r": _rng.randf_range(0.4, 0.85), "mid": true})
		s += _rng.randf_range(5.0, 11.0)
	for q: RiverCourse in [a, courses[2]]:
		s = (s0 + 8.0) if q == a else 3.0
		while s < q.length() - (7.0 if q == a else 2.0):
			var side := -1.0 if _rng.randf() < 0.5 else 1.0
			q.rocks.append({"s": s, "t": side * (float(q.at(s)["half"]) - 0.05), "r": _rng.randf_range(0.35, 0.9), "mid": false})
			s += _rng.randf_range(0.7, 1.7)
	if b.length() < 1.0:
		push_error("no second fall")


# --- Mask ------------------------------------------------------------------------------------

func _spot(c: Vector2, r: float, v: int) -> void:
	for iz in range(maxi(0, int((c.y - r - Z0) / GRID)), mini(_nz, int((c.y + r - Z0) / GRID) + 2)):
		for ix in range(maxi(0, int((c.x - r - X0) / GRID)), mini(_nx, int((c.x + r - X0) / GRID) + 2)):
			if Vector2(X0 + ix * GRID, Z0 + iz * GRID).distance_to(c) <= r:
				var q := iz * _nx + ix
				if _mask[q] != 1:
					_mask[q] = v


func _paint_mask() -> void:
	_mask.resize(_nx * _nz)
	for i in 23:
		_spot(Vector2(57, 12) + Vector2(0.98, -0.2) * (i - 11) * 1.8, 5.2, 1)
		_spot(Vector2(57, 12) + Vector2(0.98, -0.2) * (i - 11) * 1.8, 8.0, 2)
	for r in lots:
		for iz in _nz:
			var z := Z0 + iz * GRID
			if z < r.position.y - 2.5 or z > r.end.y + 2.5:
				continue
			for ix in _nx:
				var x := X0 + ix * GRID
				if r.has_point(Vector2(x, z)):
					_mask[iz * _nx + ix] = 1
				elif r.grow(2.5).has_point(Vector2(x, z)) and _mask[iz * _nx + ix] == 0:
					_mask[iz * _nx + ix] = 2


## 1 = path, building or bridge, 2 = beside one (no trees), 0 = free land.
func mask(p: Vector2) -> int:
	var d := net.inside(p)
	if d > -0.12:
		return 1
	var m := _mask_at(p)
	return 2 if m == 0 and d > -2.3 else m


## The same without the paths: buildings and bridge.
func _mask_at(p: Vector2) -> int:
	var ix := roundi((p.x - X0) / GRID)
	var iz := roundi((p.y - Z0) / GRID)
	return 0 if ix < 0 or iz < 0 or ix >= _nx or iz >= _nz else _mask[iz * _nx + ix]


## Every path gets an even profile; the trail of the lookout has its own, with three flights.
func _grade_paths() -> void:
	for id: String in net.paths:
		var p: Dictionary = net.paths[id]
		if p["kind"] != "path":
			continue
		var line := net.line(id)
		var heights: Array = []
		if id == "mirante":
			var total := 0.0
			for i in range(1, line.size()):
				total += line[i].distance_to(line[i - 1])
			var foot := _country(line[line.size() - 1])
			for q: Array in [[0.0, 12.72], [3.4, 12.72], [11.9, 8.5], [15.0, 8.45], [23.5, 4.25], [26.8, 4.2], [35.0, foot + 0.1], [total, foot]]:
				heights.append([float(q[0]) / total, q[1]])
		grades[id] = PathGrade.new(line, float(p["width"]), heights, _country)


func _carved(p: Vector2) -> float:
	var y := _country(p)
	for id: String in grades:
		if net._boxes[id].has_point(p):
			y = grades[id].carve(p, y).x
	return y


# --- Ground ----------------------------------------------------------------------------------

static func outside(p: Vector2, r: Rect2) -> float:
	return Vector2(maxf(maxf(r.position.x - p.x, p.x - r.end.x), 0.0), maxf(maxf(r.position.y - p.y, p.y - r.end.y), 0.0)).length()


func _country(p: Vector2) -> float:
	var n := _land.get_noise_2d(p.x, p.y)
	var fine := _land.get_noise_2d(p.x * 3.1 + 90.0, p.y * 3.1)
	var wild := INF
	for r in lots:
		wild = minf(wild, outside(p, r))
	for q: Array in pads:
		wild = minf(wild, maxf(0.0, p.distance_to(q[0]) - float(q[1])))
	wild = smoothstep(1.0, 14.0, wild) * smoothstep(8.0, 24.0, p.distance_to(Vector2(57, 12)))
	var y := -0.02 + (n * 1.6 + 0.2) * wild
	# Lookout hill, steeper on the side of the house.
	var r := p.distance_to(HILL) + fine * 3.0
	y += 4.2 * smoothstep(21.5, 15.0, r) + 4.4 * smoothstep(14.6, 11.6, r) + 4.2 * smoothstep(10.6, 7.6, r)
	# Cliff beside the falls, and a wooded slope away from it.
	var z := p.y + fine * 2.6 + maxf(0.0, absf(p.x - FALLS.x) - 9.0) * 0.30
	var cliff := 4.6 * smoothstep(-72.0, -73.0, z) + 4.2 * smoothstep(-77.2, -78.2, z) + 3.8 * smoothstep(-82.0, -83.0, z)
	var slope := 12.6 * smoothstep(-66.0, -112.0, p.y)
	y += lerpf(cliff, slope, smoothstep(20.0, 38.0, absf(p.x - FALLS.x)))
	y += 3.0 * smoothstep(140.0, 175.0, p.x) + 3.0 * smoothstep(-58.0, -92.0, p.x)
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
	var boxes: Array[Rect2] = []
	for c in courses:
		var b := Rect2(c.pos[0], Vector2.ZERO)
		for q in c.pos:
			b = b.expand(q)
		boxes.append(b.grow(24.0))
	for iz in _nz:
		for ix in _nx:
			var p := Vector2(X0 + ix * GRID, Z0 + iz * GRID)
			var land := _carved(p)
			var g := Vector3(land, 9.0, 99.0)
			for k in courses.size():
				if boxes[k].has_point(p):
					var o := courses[k].ground(p, land)
					if o.z < g.z:
						g = o
			# The kiosk stands on a green point in the lake.
			var d := p.distance_to(KIOSK) + _land.get_noise_2d(p.x * 5.0, p.y * 5.0) * 1.6
			if d < 12.0 and g.z < 6.0:
				var top := lerpf(-1.6, 0.1, smoothstep(11.6, 8.6, d))
				if top > g.x:
					g = Vector3(top, top - WATER, maxf(g.z, 10.4 - d))
			_h.append(g.x)
			_above.append(g.y)
			_past.append(g.z)
			var far := Vector2(float(ix == _nx - 1) - float(ix == 0), float(iz == _nz - 1) - float(iz == 0)) * 90.0
			v.append(Vector3(p.x + far.x, g.x, p.y + far.y))
			uv.append(Vector2(maxf(g.y, 1.0) if g.z > 2.5 else g.y, g.z))
	var nrm := PackedVector3Array()
	for iz in _nz:
		for ix in _nx:
			nrm.append(Vector3(_h[iz * _nx + maxi(ix - 1, 0)] - _h[iz * _nx + mini(ix + 1, _nx - 1)], 2.0 * GRID,
				_h[maxi(iz - 1, 0) * _nx + ix] - _h[mini(iz + 1, _nz - 1) * _nx + ix]).normalized())
	# Pieces of 24 m, so what is off the screen is not drawn. Neighbours share their border.
	var solid := ShaderMaterial.new()
	solid.shader = preload("res://shaders/world_ground.gdshader")
	net.apply_to(solid)
	var open := solid.duplicate() as ShaderMaterial
	var holes := PackedVector4Array()
	for c in cuts:
		holes.append(Vector4(c.position.x, c.position.y, c.end.x, c.end.y))
	open.set_shader_parameter("holes", holes)
	open.set_shader_parameter("hole_count", holes.size())
	for cz in range(0, _nz - 1, CHUNK):
		for cx in range(0, _nx - 1, CHUNK):
			var w := mini(CHUNK, _nx - 1 - cx) + 1
			var d := mini(CHUNK, _nz - 1 - cz) + 1
			var cv := PackedVector3Array()
			var cn := PackedVector3Array()
			var cu := PackedVector2Array()
			var idx := PackedInt32Array()
			for iz in d:
				var from := (cz + iz) * _nx + cx
				cv.append_array(v.slice(from, from + w))
				cn.append_array(nrm.slice(from, from + w))
				cu.append_array(uv.slice(from, from + w))
			for iz in d - 1:
				for ix in w - 1:
					var q := iz * w + ix
					idx.append_array([q, q + 1, q + w, q + 1, q + w + 1, q + w])
			var area := Rect2(X0 + cx * GRID, Z0 + cz * GRID, (w - 1) * GRID, (d - 1) * GRID)
			if cuts.any(func(c: Rect2) -> bool: return c.encloses(area)):
				continue
			var holed := cuts.any(func(c: Rect2) -> bool: return c.intersects(area))
			_mesh("Terreno_%d_%d" % [cx, cz], cv, cn, cu, idx, open if holed else solid)


func _mesh(n: String, v: PackedVector3Array, nrm: PackedVector3Array, uv: PackedVector2Array, idx: PackedInt32Array, mat: Material) -> MeshInstance3D:
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_NORMAL] = nrm
	arr[Mesh.ARRAY_TEX_UV] = uv
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	var mi := MeshInstance3D.new()
	mi.name = n
	mi.mesh = m
	mi.material_override = mat
	add_child(mi)
	return mi


func _water() -> void:
	for k in courses.size():
		var c := courses[k]
		for n in c.reaches.size():
			var rb := c.ribbon(n, height)
			var mat := ShaderMaterial.new()
			mat.shader = preload("res://shaders/river_water.gdshader")
			mat.render_priority = c.reaches.size() - n + (4 if k == 1 else 0)
			var mi := MeshInstance3D.new()
			mi.name = "Rio_%d_%d" % [k, n]
			mi.mesh = rb["mesh"]
			mi.material_override = mat
			mi.position.y = [0.0, 0.02, -0.02][k]
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			mi.extra_cull_margin = 0.5
			add_child(mi)
			var r := c.reaches[n]
			if float(r["impact"]) >= 0.0:
				_spray(c, r)


func _spray(course: RiverCourse, r: Dictionary) -> void:
	var a := course.at(float(r["impact"]))
	var d: Vector2 = a["dir"]
	var c: Vector2 = a["pos"]
	var w: float = float(course.half[r["i0"]])
	var foot := Node3D.new()
	foot.position = Vector3(c.x, float(r["level"]), c.y)
	add_child(foot)
	var spots: Array[Vector4] = []
	for i in 11:
		var q := Vector2(-d.y, d.x) * lerpf(-w * 0.9, w * 0.9, float(i) / 10.0)
		spots.append(Vector4(q.x, q.y, d.x * 0.3, d.y * 0.3))
	var drops := WaterChurn.droplets(spots, 0.05, 2.4, 30)
	drops.lifetime = 0.8
	foot.add_child(drops)
	var mist := WaterChurn.steam(Vector2(w, 0.7), 0.15)
	mist.amount = 26
	mist.lifetime = 2.6
	(mist.process_material as ParticleProcessMaterial).initial_velocity_max = 0.6
	(mist.process_material as ParticleProcessMaterial).spread = 40.0
	mist.draw_pass_1 = WaterChurn.dot_mesh(1.7, Color(0.95, 0.99, 1.0, 0.26))
	foot.add_child(mist)


# --- Rocks -----------------------------------------------------------------------------------

func add_rock(p: Vector2, y: float, r: float, water: float, tall: float = 1.0) -> void:
	var kind := _rng.randi_range(0, 2)
	var b := Basis.from_euler(Vector3(_rng.randf_range(-0.15, 0.15), _rng.randf() * TAU, _rng.randf_range(-0.15, 0.15)))
	b = b.scaled(Vector3(r * 1.14, r * tall * _rng.randf_range(0.9, 1.25), r * 1.14))
	_rock_xf[kind].append(Transform3D(b, Vector3(p.x, y, p.y)))
	_rock_info[kind].append(Color(water, _rng.randf(), 0.0, 0.0))


func _rocks() -> void:
	for c in courses:
		for r in c.rocks:
			var p := c.place(r["s"], r["t"])
			if p.distance_to(Vector2(57, 12)) < 7.0 or p.distance_to(KIOSK) < 8.0 or mask(p) == 1 or (absf(p.x - 75.0) < 3.0 and p.y > 52.0):
				continue
			if not r["mid"] and courses.any(func(o: RiverCourse) -> bool: return o != c and o.shore(p).x < -0.6):
				continue
			add_rock(p, WATER - float(r["r"]) * 0.25, r["r"], WATER, 1.2)
	# Stones that frame each fall, and the big ones that part the water.
	for k in 2:
		var c := courses[k]
		for n in c.reaches.size() - 1:
			var r := c.reaches[n]
			var s: float = float(r["i1"]) * RiverCourse.STEP
			var a := c.at(s)
			for side: float in [-1.0, 1.0]:
				for i in 6:
					var p := c.place(s + _rng.randf_range(-0.4, 1.0), side * (float(a["half"]) + _rng.randf_range(0.5, 0.8) + i * 1.0))
					if c == courses[0] and side > 0.0 and i > 2 or c == courses[1] and side < 0.0 and i > 1:
						continue
					add_rock(p, float(r["level"]) - float(r["drop"]) * _rng.randf_range(0.25, 0.8), _rng.randf_range(1.0, 1.7), WATER, 1.5)
	for q: Array in [[66.3, -71.2, 1.0, 2.2], [66.6, -68.8, -0.6, 1.5], [66.2, -74.5, 4.2, 2.2], [66.4, -78.0, 7.6, 2.1], [66.4, -82.0, 11.2, 2.0], [66.8, -86.5, 12.0, 1.6], [67.4, -65.6, -0.9, 0.9]]:
		add_rock(Vector2(q[0], q[1]), q[2], q[3], WATER, 1.35)
	# Cliffs, the hill and the shores.
	var tries := 0
	while tries < 26000:
		tries += 1
		var p := Vector2(_rng.randf_range(X0 + 6.0, X1 - 6.0), _rng.randf_range(Z0 + 6.0, Z1 - 6.0))
		var e := _grid(_past, p)
		if mask(p) != 0 or p.distance_to(Vector2(57, 12)) < 9.0:
			continue
		var h := height(p)
		var steep := maxf(absf(height(p + Vector2(0.9, 0.0)) - h), absf(height(p + Vector2(0.0, 0.9)) - h))
		if steep > 0.85 and e > 0.6:
			if _rng.randf() < 0.62:
				add_rock(p, h - 0.5, _rng.randf_range(0.9, 1.9), -50.0, 1.35)
		elif e > -0.1 and e < 1.5:
			var r := _rng.randf_range(0.2, 0.5) if _rng.randf() < 0.55 else _rng.randf_range(0.6, 1.25)
			add_rock(p, h + r * 0.05, r, h - _grid(_above, p))
		elif tries % 170 == 0 and e > 3.0:
			for i in _rng.randi_range(2, 5):
				var r := _rng.randf_range(0.5, 1.5)
				var q := p + Vector2(_rng.randf_range(-1.8, 1.8), _rng.randf_range(-1.8, 1.8))
				if mask(q) == 0:
					add_rock(q, height(q), r, -50.0)
	var mat := ShaderMaterial.new()
	# Greyer stone than in the river map: less moss on the big faces.
	mat.shader = Shader.new()
	mat.shader.code = (preload("res://shaders/river_rock.gdshader") as Shader).code.replace("moss * 0.85", "moss * 0.42")
	for k in 3:
		var full := RiverMap.rock_mesh(k)
		var light := _light_mesh(full, 0.30)
		var places: Array[Transform3D] = []
		places.assign(_rock_xf[k])
		field.add("Pedra%d" % k, [[full, 30.0], [light, 0.0]], places, {"material": mat, "custom": _rock_info[k], "cell": 32.0, "shadow": light, "shadow_from": 6.0})


static func _light_mesh(m: Mesh, share: float) -> Mesh:
	var arr := m.surface_get_arrays(0)
	if arr[Mesh.ARRAY_INDEX] == null:
		var st := SurfaceTool.new()
		st.create_from(m, 0)
		st.index()
		arr = st.commit_to_arrays()
	var im := ImporterMesh.new()
	im.add_surface(Mesh.PRIMITIVE_TRIANGLES, arr)
	im.generate_lods(60.0, -1.0, [])
	var full: int = (arr[Mesh.ARRAY_INDEX] as PackedInt32Array).size()
	var best: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
	for l in im.get_surface_lod_count(0):
		var li := im.get_surface_lod_indices(0, l)
		if li.size() >= full * share * 0.6:
			best = li
	arr[Mesh.ARRAY_INDEX] = best
	var out := ArrayMesh.new()
	out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return out


# --- Plants ----------------------------------------------------------------------------------

func _flat(p: Vector2, lim := 0.28) -> bool:
	var h := height(p)
	return absf(height(p + Vector2(0.5, 0.0)) - h) < lim and absf(height(p + Vector2(0.0, 0.5)) - h) < lim


## Position on the reference picture, 0..1 across and down.
static func on_picture(p: Vector2) -> Vector2:
	return Vector2((495.0 + p.dot(U) * 8.15) / 1586.0, (370.0 + p.dot(V) * 6.056) / 992.0)


func _grass() -> void:
	var tufts := {"short": [], "tall": [], "wild": []}
	for i in 230000:
		var p := Vector2(_rng.randf_range(X0, X1), _rng.randf_range(Z0, Z1))
		if mask(p) == 1:
			continue
		var e := _grid(_past, p)
		if e < 0.45 or _grid(_above, p) < 0.24:
			continue
		var s := on_picture(p)
		if s.x < -0.03 or s.x > 1.03 or s.y < -0.05 or s.y > 1.05 or not _flat(p):
			continue
		var near := 1.0 - smoothstep(0.5, 2.4, e)
		var kind := "tall" if _rng.randf() < 0.18 + near * 0.5 else ("wild" if _rng.randf() < 0.22 else "short")
		var k := _rng.randf_range(1.0, 1.45) * (1.0 + near * 0.8)
		var b := Basis.from_euler(Vector3(_rng.randf_range(-0.1, 0.1), _rng.randf() * TAU, _rng.randf_range(-0.1, 0.1))).scaled_local(Vector3.ONE * k)
		(tufts[kind] as Array).append(Transform3D(b, Vector3(p.x, height(p) - 0.02, p.y)))
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/grass_tuft.gdshader")
	for kind: String in tufts:
		var places: Array[Transform3D] = []
		places.assign(tufts[kind])
		var tones := PackedColorArray()
		for i in places.size():
			tones.append(Color(_rng.randf(), _rng.randf(), _rng.randf(), 0.25 if kind == "wild" else 0.0))
		field.add("Grama_" + kind, [[GrassTuftMesh.get_full_tuft(kind, 3), 34.0], [GrassTuftMesh.get_tuft_lod(kind), 6.0]], places, {"material": mat, "custom": tones, "cell": 16.0, "full_from": 20.0})


## A fir made like the garden trees: drooping sprays of leaves over dark cones.
static func pine(seed_value: int, tall: float, wide: float) -> ArrayMesh:
	var b := OwnFoliage.Brush.new()
	b.rng.seed = seed_value
	var dark := Color(0.05, 0.17, 0.11)
	var mid := Color(0.13, 0.34, 0.16)
	var tip := Color(0.36, 0.56, 0.20)
	var tiers := 9
	for t in tiers:
		var f := float(t) / (tiers - 1)
		var y := lerpf(1.3, tall - 0.7, f)
		var r := lerpf(wide, 0.35, pow(f, 0.92)) * b.rng.randf_range(0.92, 1.08)
		b.core(Vector3(0, y + 0.15, 0), Vector3(r * 0.66, 0.62, r * 0.66), dark, 4, 8)
		var n := int(lerpf(30.0, 9.0, f))
		for ring in 2:
			for i in n:
				var a := TAU * (i + b.rng.randf() * 0.7) / n
				var out := Vector3(cos(a), 0, sin(a))
				var from := out * r * (0.34 if ring == 0 else 0.10) + Vector3(0, y + (0.05 if ring == 0 else 0.42), 0)
				var axis := (out + Vector3(0, b.rng.randf_range(-0.62, -0.34), 0)).normalized()
				var c := mid.lerp(tip, b.rng.randf() * 0.45 + f * 0.25)
				b.leaf(from, axis, Vector3.UP, r * b.rng.randf_range(0.66, 0.84), lerpf(0.62, 0.34, f), dark.lerp(c, 0.65), c, (out * 0.8 + Vector3(0, 0.75, 0)).normalized(), lerpf(0.72, 1.05, f) * (0.92 if ring == 0 else 1.1))
	for i in 7:
		var a := TAU * i / 7.0
		b.leaf(Vector3(0, tall - 0.9, 0), Vector3(cos(a) * 0.28, 1.0, sin(a) * 0.28).normalized(), Vector3(cos(a), 0, sin(a)), 1.0, 0.22, mid, tip, Vector3(cos(a), 1, sin(a)).normalized())
	var trunk := OwnFoliage.Brush.new()
	trunk.tube([[Vector3(0, -0.4, 0), 0.30], [Vector3(0, 1.0, 0), 0.22], [Vector3(0, tall * 0.6, 0), 0.10]], OwnFoliage.BARK[0], OwnFoliage.BARK[1])
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, trunk.arrays())
	m.surface_set_material(0, OwnFoliage.material("tree", tall, 0.0))
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, b.arrays())
	m.surface_set_material(1, OwnFoliage.material("tree", tall, 1.0))
	return m


func _forest() -> void:
	var firs: Array[ArrayMesh] = [pine(1, 7.6, 2.0), pine(2, 8.6, 1.9), pine(3, 6.6, 1.9)]
	var spots := {}
	for k in ["f0", "f1", "f2", "trees/garden_oak_1", "trees/garden_oak_2", "trees/garden_linden", "trees/blossom_cherry"]:
		spots[k] = [] as Array[Transform3D]
	var cells := {}
	var free := func(p: Vector2, gap: float) -> bool:
		var c := Vector2i(floori(p.x / 4.0), floori(p.y / 4.0))
		var reach := ceili(gap / 4.0)
		for dx in range(-reach, reach + 1):
			for dz in range(-reach, reach + 1):
				for q: Vector2 in cells.get(c + Vector2i(dx, dz), []):
					if q.distance_to(p) < gap:
						return false
		return true
	var put := func(key: String, p: Vector2, s: float) -> void:
		var c := Vector2i(floori(p.x / 4.0), floori(p.y / 4.0))
		if not cells.has(c):
			cells[c] = []
		cells[c].append(p)
		(spots[key] as Array).append(Transform3D(Basis(Vector3.UP, _rng.randf() * TAU).scaled(Vector3.ONE * s * Vector3(1.0, _rng.randf_range(0.92, 1.12), 1.0)), Vector3(p.x, height(p) - 0.08, p.y)))
	# Cherries where the reference has them (pixels of that picture).
	for px: Array in [[112, 160], [150, 330], [222, 500], [765, 325], [815, 420], [660, 575], [720, 150], [945, 100], [1165, 410], [1242, 408], [1530, 505], [1432, 610], [1535, 250], [630, 940], [1235, 955], [955, 262], [1110, 490], [470, 562], [800, 60], [70, 90], [1290, 660]]:
		var a := (float(px[0]) - 495.0) / 8.15
		var b := (float(px[1]) - 370.0) / 6.056
		var p := U * a + V * b
		if _grid(_past, p) > 1.2 and mask(p) == 0:
			put.call("trees/blossom_cherry", p, _rng.randf_range(0.95, 1.3))
	put.call("trees/blossom_cherry", KIOSK + Vector2(1.6, -6.0), 1.15)
	for i in 90000:
		var p := Vector2(_rng.randf_range(X0 - 10.0, X1 + 10.0), _rng.randf_range(Z0 - 6.0, Z1 + 10.0))
		var s := on_picture(p)
		if s.x < -0.08 or s.x > 1.08 or s.y < -0.08 or s.y > 1.22:
			continue
		var n := _land.get_noise_2d(p.x * 1.7 + 40.0, p.y * 1.7)
		# Distance from the middle of the property, 1 = edge of the clearing.
		var edge := pow(pow(absf(s.x - 0.50) / 0.455, 3.0) + pow(absf(s.y - 0.53) / 0.44, 3.0), 1.0 / 3.0) + n * 0.20
		if p.y < -62.0 and p.distance_to(FALLS) > 13.0:
			edge = maxf(edge, 1.2 + n * 0.2)
		var deep := edge > 1.0
		var grove := not deep and n > 0.17
		if not deep and not grove and _rng.randf() > 0.045:
			continue
		if mask(p) != 0 or _grid(_past, p) < 2.4 or not _flat(p, 0.42):
			continue
		if p.distance_to(KIOSK) < 7.0 or (absf(p.x - 58.0) < 20.0 and p.y > 8.0 and p.y < 29.0) or p.distance_to(HILL) < 10.5 or (absf(p.x - FALLS.x) < 13.0 and p.y > -84.0 and p.y < -56.0):
			continue
		var gap := 2.25 if deep else (3.4 if grove else 5.0)
		if not free.call(p, gap):
			continue
		var roll := _rng.randf()
		if roll < 0.74:
			put.call("f%d" % _rng.randi_range(0, 2), p, _rng.randf_range(0.72, 1.12))
		elif roll < 0.985 or not deep:
			put.call(["trees/garden_oak_1", "trees/garden_oak_2", "trees/garden_linden"][_rng.randi_range(0, 2)], p, _rng.randf_range(0.7, 1.0))
		else:
			put.call("trees/blossom_cherry", p, _rng.randf_range(0.8, 1.1))
	var total := 0
	for k: String in spots:
		var list: Array[Transform3D] = spots[k]
		total += list.size()
		_trees(k.get_file(), firs[int(k.right(1))] if k.begins_with("f") else OwnFoliage.mesh(k), list)
	print("trees ", total)
	var small := {}
	for i in 9000:
		var p := Vector2(_rng.randf_range(X0, X1), _rng.randf_range(Z0, Z1))
		var e := _grid(_past, p)
		var m := mask(p)
		if e < 0.8 or m == 1 or net.inside(p) > -0.85 or not _flat(p) or (e > 5.0 and m != 2 and _rng.randf() > 0.10):
			continue
		var rel := NatureProps.pick(NatureProps.FLOWERS if i % 3 != 0 else NatureProps.BUSHES, _rng)
		if not small.has(rel):
			small[rel] = [] as Array[Transform3D]
		(small[rel] as Array).append(Transform3D(Basis(Vector3.UP, _rng.randf() * TAU).scaled(Vector3.ONE * _rng.randf_range(0.9, 1.5)), Vector3(p.x, height(p) - 0.02, p.y)))
	for rel: String in small:
		var list: Array[Transform3D] = small[rel]
		var m := OwnFoliage.mesh(rel)
		field.add(rel.get_file(), [[m, 34.0], [FoliageLod.thin(m, 0.35), 14.0], [FoliageLod.thin(m, 0.12), 6.0]], list, {"cell": 24.0})
	if wide_forest:
		# The free camera sees past the edges of the picture: the wood goes on there.
		for k: String in spots:
			(spots[k] as Array).clear()
		for i in 45000:
			var p := Vector2(_rng.randf_range(X0 - 60.0, X1 + 60.0), _rng.randf_range(Z0 - 60.0, Z1 + 60.0))
			var s := on_picture(p)
			if s.x > -0.08 and s.x < 1.08 and s.y > -0.08 and s.y < 1.22:
				continue
			if mask(p) != 0 or _grid(_past, p) < 2.4 or not free.call(p, 3.5):
				continue
			var roll := _rng.randf()
			var key := "f%d" % _rng.randi_range(0, 2) if roll < 0.78 else ("trees/garden_linden" if roll < 0.99 else "trees/blossom_cherry")
			put.call(key, p, _rng.randf_range(0.8, 1.2))
		for k: String in spots:
			var list: Array[Transform3D] = spots[k]
			_trees("Longe_" + k.get_file(), firs[int(k.right(1))] if k.begins_with("f") else OwnFoliage.mesh(k), list)


func _trees(n: String, m: ArrayMesh, list: Array[Transform3D]) -> void:
	var far := FoliageLod.thin(m, 0.22, 0.25)
	field.add(n, [[m, 42.0], [FoliageLod.thin(m, 0.45), 15.0], [far, 0.0]], list, {"cell": 40.0, "shadow": far, "shadow_from": 4.0})
	print("  %s: %d, %d / %d / %d triangles" % [n, list.size(), FoliageLod.triangles(m), FoliageLod.triangles(FoliageLod.thin(m, 0.45)), FoliageLod.triangles(far)])
