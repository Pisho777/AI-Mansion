class_name WorldLandMaker
extends RefCounted

## Calculates the land of the main map (WORLD-MAP-01): hills, cliffs, river bed, banks, and
## where rocks, grass and trees stand. Used by tools/bake_world_land.gd; the game reads the
## result (WorldLandData). Only the watercourses and the path levels are made again there.

const X0 := WorldLandData.X0
const X1 := WorldLandData.X1
const Z0 := WorldLandData.Z0
const Z1 := WorldLandData.Z1
const GRID := WorldLandData.GRID
const FALLS := WorldMapLayout.FALLS
const HILL := WorldMapLayout.HILL
const KIOSK := WorldMapLayout.KIOSK
const BRIDGE := WorldMapLayout.BRIDGE
const WATER := -0.7
const YARD_Y := -0.06 # EstateLot.ground_height
const MARGIN := 0.17 # wood past the edge of the picture, for the camera at the limit

var courses: Array[RiverCourse] = []
var net: PathNetwork
var grades := {} # path id -> PathGrade
var pads: Array = [[Vector2(103, 9.5), 5.2], [HILL, 5.4], [Vector2(-0.5, 36.5), 5.2], [KIOSK, 4.0]] # level spots
var lots: Array[Rect2] = WorldMapLayout.yards()
var data := WorldLandData.new()

var _rng := RandomNumberGenerator.new()
var _land := FastNoiseLite.new()
var _nx := WorldLandData.NX
var _nz := WorldLandData.NZ
var _h := PackedFloat32Array()
var _above := PackedFloat32Array()
var _past := PackedFloat32Array()
var _mask := PackedByteArray() # 1 = path or yard, 2 = keep trees away


func _init() -> void:
	_rng.seed = 2207
	_land.seed = 12
	_land.frequency = 0.03
	_courses()
	net = WorldMapLayout.network()


## The part the game needs too: watercourses, paths and their levels.
func prepare() -> void:
	net.update()
	_grade_paths()


## Changes whenever the land would come out different.
static func signature() -> String:
	var code := ""
	for f: String in ["res://scripts/world/map/world_land_maker.gd", "res://scripts/world/map/world_map_layout.gd", "res://scripts/water/river_course.gd", "res://scripts/world/paths/path_grade.gd", "res://scripts/world/paths/path_network.gd"]:
		code += FileAccess.get_file_as_string(f).replace("\r", "")
	return code.md5_text()


func make() -> WorldLandData:
	prepare()
	_paint_mask()
	_ground()
	_rocks()
	_grass()
	_forest()
	data.key = signature()
	data.heights = _h
	data.above = _above
	data.past = _past
	return data


func _keep(kind: String, at: Vector3, yaw: float, tilt: Vector2, wide: float, tall: float, tone: Variant = null) -> void:
	if not data.places.has(kind):
		data.places[kind] = PackedFloat32Array()
		if tone != null:
			data.tones[kind] = PackedColorArray()
	data.places[kind].append_array(PackedFloat32Array([at.x, at.y, at.z, yaw, tilt.x, tilt.y, wide, tall]))
	if tone != null:
		data.tones[kind].append(tone)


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
		var p := c + WorldMapLayout.ACROSS * float(w[0])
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
		_spot(BRIDGE + Vector2(0.98, -0.2) * (i - 11) * 1.8, 5.2, 1)
		_spot(BRIDGE + Vector2(0.98, -0.2) * (i - 11) * 1.8, 8.0, 2)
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
	wild = smoothstep(1.0, 14.0, wild) * smoothstep(8.0, 24.0, p.distance_to(BRIDGE))
	var y := YARD_Y + (n * 1.6 + 0.2) * wild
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


# --- Rocks -----------------------------------------------------------------------------------

func add_rock(p: Vector2, y: float, r: float, water: float, tall: float = 1.0) -> void:
	var kind := _rng.randi_range(0, 2)
	var tilt := Vector2(_rng.randf_range(-0.15, 0.15), 0.0)
	var yaw := _rng.randf() * TAU
	tilt.y = _rng.randf_range(-0.15, 0.15)
	_keep("rock_%d" % kind, Vector3(p.x, y, p.y), yaw, tilt, r * 1.14, r * tall * _rng.randf_range(0.9, 1.25), Color(water, _rng.randf(), 0.0, 0.0))


func _rocks() -> void:
	for c in courses:
		for r in c.rocks:
			var p := c.place(r["s"], r["t"])
			if p.distance_to(BRIDGE) < 7.0 or p.distance_to(KIOSK) < 8.0 or mask(p) == 1 or (absf(p.x - 75.0) < 3.0 and p.y > 52.0):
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
		if mask(p) != 0 or p.distance_to(BRIDGE) < 9.0:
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


# --- Plants ----------------------------------------------------------------------------------

func _flat(p: Vector2, lim := 0.28) -> bool:
	var h := height(p)
	return absf(height(p + Vector2(0.5, 0.0)) - h) < lim and absf(height(p + Vector2(0.0, 0.5)) - h) < lim


func _grass() -> void:
	for i in 230000:
		var p := Vector2(_rng.randf_range(X0, X1), _rng.randf_range(Z0, Z1))
		if mask(p) == 1:
			continue
		var e := _grid(_past, p)
		if e < 0.45 or _grid(_above, p) < 0.24:
			continue
		var s := WorldMapLayout.on_picture(p)
		if s.x < -0.03 or s.x > 1.03 or s.y < -0.05 or s.y > 1.05 or not _flat(p):
			continue
		var near := 1.0 - smoothstep(0.5, 2.4, e)
		var kind := "tall" if _rng.randf() < 0.18 + near * 0.5 else ("wild" if _rng.randf() < 0.22 else "short")
		var k := _rng.randf_range(1.0, 1.45) * (1.0 + near * 0.8)
		_keep("grass_" + kind, Vector3(p.x, height(p) - 0.02, p.y), _rng.randf() * TAU, Vector2(_rng.randf_range(-0.1, 0.1), _rng.randf_range(-0.1, 0.1)), k, k,
			Color(_rng.randf(), _rng.randf(), _rng.randf(), 0.25 if kind == "wild" else 0.0))


func _forest() -> void:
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
		_keep("tree:" + key, Vector3(p.x, height(p) - 0.08, p.y), _rng.randf() * TAU, Vector2.ZERO, s, s * _rng.randf_range(0.92, 1.12))
	# Cherries where the reference has them (pixels of that picture).
	for px: Array in [[112, 160], [150, 330], [222, 500], [765, 325], [815, 420], [660, 575], [720, 150], [945, 100], [1165, 410], [1242, 408], [1530, 505], [1432, 610], [1535, 250], [630, 940], [1235, 955], [955, 262], [1110, 490], [470, 562], [800, 60], [70, 90], [1290, 660]]:
		var a := (float(px[0]) - 495.0) / 8.15
		var b := (float(px[1]) - 370.0) / 6.056
		var p := WorldMapLayout.ACROSS * a + WorldMapLayout.DOWN * b
		if _grid(_past, p) > 1.2 and mask(p) == 0:
			put.call("trees/blossom_cherry", p, _rng.randf_range(0.95, 1.3))
	put.call("trees/blossom_cherry", KIOSK + Vector2(1.6, -6.0), 1.15)
	for i in 130000:
		var p := Vector2(_rng.randf_range(X0 - 30.0, X1 + 30.0), _rng.randf_range(Z0 - 20.0, Z1 + 30.0))
		var s := WorldMapLayout.on_picture(p)
		if s.x < -MARGIN or s.x > 1.0 + MARGIN or s.y < -MARGIN or s.y > 1.22:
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
	for i in 9000:
		var p := Vector2(_rng.randf_range(X0, X1), _rng.randf_range(Z0, Z1))
		var e := _grid(_past, p)
		var m := mask(p)
		if e < 0.8 or m == 1 or net.inside(p) > -0.85 or not _flat(p) or (e > 5.0 and m != 2 and _rng.randf() > 0.10):
			continue
		var rel := NatureProps.pick(NatureProps.FLOWERS if i % 3 != 0 else NatureProps.BUSHES, _rng)
		var k := _rng.randf_range(0.9, 1.5)
		_keep("small:" + rel, Vector3(p.x, height(p) - 0.02, p.y), _rng.randf() * TAU, Vector2.ZERO, k, k)
