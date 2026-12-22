class_name RiverMap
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

const X0 := -30.0
const X1 := 26.0
const Z0 := -36.0
const Z1 := 42.0
const GRID := 0.3
const FALL_X := -7.0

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
	_light()
	_course()
	_ground()
	_water()
	_rocks()
	_plants()
	_leaves()
	_overlay()
	add_child(camera)
	camera.fov = 38.0
	camera.far = 160.0
	camera.current = true
	set_view("geral")


func _light() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ProceduralSkyMaterial.new()
	env.glow_enabled = true
	env.ssao_enabled = true
	world_env.environment = env
	add_child(world_env)
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 70.0
	add_child(sun)
	set_light("dia")


func set_light(key: String) -> void:
	StylizedAtmosphere.apply(world_env.environment, sun, float(LIGHT[key]))


func _course() -> void:
	var pts := PackedVector3Array()
	for p: Array in [
		[-3.0, -36.0, 1.5], [1.5, -29.5, 1.5], [1.0, -24.0, 1.4], [-4.0, -21.5, 1.5], [-7.2, -17.8, 1.5],
		[FALL_X, -11.4, 1.8], [FALL_X, -8.7, 2.3], [FALL_X, -6.0, 2.4], [FALL_X, -2.2, 4.0], [-5.6, 1.8, 2.3],
		[-1.0, 4.4, 1.7], [4.6, 5.6, 1.9], [9.0, 9.0, 1.7], [8.0, 14.0, 1.9], [2.0, 16.4, 1.6],
		[-5.0, 17.2, 1.8], [-9.4, 21.4, 1.7], [-6.6, 26.6, 1.9], [0.0, 28.6, 1.6], [5.0, 32.4, 1.8], [5.5, 44.0, 1.8],
	]:
		pts.append(Vector3(p[0], p[1], p[2]))
	course.setup(pts, [[-11.4, 5.2], [-8.7, 3.6], [-6.0, 1.9]])
	# Obstacles in the current: metres after the last fall, across, radius.
	var s0: float = float(course.reaches[3]["i0"]) * RiverCourse.STEP
	for r: Array in [
		[3.6, -2.3, 0.50], [4.6, 1.9, 0.42], [8.6, -0.35, 0.48], [12.2, 0.75, 0.34], [15.2, -0.55, 0.60], [16.6, 0.85, 0.30],
		[20.8, 0.30, 0.42], [25.0, -0.70, 0.36], [28.6, 0.45, 0.56], [33.4, -0.35, 0.44], [36.6, 0.75, 0.32],
		[41.5, -0.10, 0.52], [47.0, 0.60, 0.40], [52.0, -0.55, 0.46],
	]:
		course.rocks.append({"s": s0 + r[0], "t": r[1], "r": r[2], "mid": true})
	for r: Array in [[6.0, 0.4, 0.40], [11.0, -0.5, 0.34], [16.5, 0.45, 0.42]]:
		course.rocks.append({"s": r[0], "t": r[1], "r": r[2], "mid": true})
	# Stones on the banks, half in the water: the shore wave breaks on them too.
	var s := 2.0
	while s < course.length() - 1.0:
		var a := course.at(s)
		var side := -1.0 if _rng.randf() < 0.5 else 1.0
		if absf(s - s0) > 7.0 or s > s0 + 5.0:
			course.rocks.append({"s": s, "t": side * (float(a["half"]) - 0.05), "r": _rng.randf_range(0.24, 0.50), "mid": false})
		s += _rng.randf_range(1.1, 2.6)


## Height of the country without the river: a high plain, terraces beside the falls, a valley.
func _country(p: Vector2) -> float:
	var n := _land.get_noise_2d(p.x, p.y)
	var z := p.y + n * 3.0 + absf(p.x - FALL_X) * 0.10
	var y := 0.75 + n * 0.5
	for step: Array in [[-6.4, 1.7], [-9.0, 1.7], [-11.8, 1.8]]:
		y += float(step[1]) * smoothstep(float(step[0]) + 0.45, float(step[0]) - 0.45, z)
	# Low hills towards the sides of the map.
	var side := maxf(smoothstep(12.0, 27.0, p.x), smoothstep(-15.0, -30.0, p.x))
	return y + side * (1.6 + n * 1.5)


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
			uv.append(Vector2(g.y, g.z))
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
	while tries < 900:
		tries += 1
		var p := Vector2(_rng.randf_range(X0 + 2.0, X1 - 2.0), _rng.randf_range(Z0 + 2.0, Z1 - 2.0))
		var e := _grid(_past, p)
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
	for i in 60000:
		var p := Vector2(_rng.randf_range(X0, X1), _rng.randf_range(Z0, Z1))
		var e := _grid(_past, p)
		if e < 0.45 or _grid(_above, p) < 0.24 or not _flat(p):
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
	for p: Vector2 in [Vector2(-13.4, -2.6), Vector2(2.4, -8.4), Vector2(13.4, 8.2)]:
		NatureProps.spawn(self, NatureProps.TREE_BLOSSOM, Vector3(p.x, height(p), p.y), _rng.randf() * 360.0, 0.62)
		placed.append(p)
	for i in 900:
		var p := Vector2(_rng.randf_range(X0 + 1.0, X1 - 1.0), _rng.randf_range(Z0 + 1.0, Z1 - 1.0))
		var gap := 3.4 if minf(p.x - X0, X1 - p.x) < 9.0 or p.y < -22.0 else 6.5
		if _grid(_past, p) < 3.4 or not _flat(p) or placed.any(func(q: Vector2) -> bool: return q.distance_to(p) < gap):
			continue
		# Keep the views of the falls and the bends open.
		if (p.x > -4.0 and p.x < 9.0 and p.y > -8.0 and p.y < 27.0) or p.distance_to(Vector2(0.5, -13.0)) < 6.0:
			continue
		placed.append(p)
		NatureProps.spawn(self, NatureProps.pick(NatureProps.TREES_GARDEN, _rng), Vector3(p.x, height(p) - 0.05, p.y), _rng.randf() * 360.0, _rng.randf_range(0.5, 0.72))
	for i in 420:
		var p := Vector2(_rng.randf_range(X0 + 1.0, X1 - 1.0), _rng.randf_range(Z0 + 1.0, Z1 - 1.0))
		var e := _grid(_past, p)
		if e < 0.9 or e > 5.0 or not _flat(p):
			continue
		var rel := NatureProps.pick(NatureProps.FLOWERS if i % 3 != 0 else NatureProps.BUSHES, _rng)
		NatureProps.spawn(self, rel, Vector3(p.x, height(p) - 0.02, p.y), _rng.randf() * 360.0, _rng.randf_range(0.7, 1.05))


# --- Leaves carried by the current ---------------------------------------------------------

func _leaves() -> void:
	var b := OwnFoliage.Brush.new()
	b.leaf(Vector3.ZERO, Vector3(1.0, 0.0, 0.0), Vector3.UP, 0.20, 0.12, Color(0.88, 0.50, 0.16), Color(0.96, 0.72, 0.26), Vector3.UP, 1.0, 0.1)
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, b.arrays())
	m.surface_set_material(0, OwnFoliage.material("hedge", 1.0, 0.0))
	for i in 26:
		var mi := MeshInstance3D.new()
		mi.name = "Folha_%d" % i
		mi.mesh = m
		add_child(mi)
		var f := {"node": mi, "spin": _rng.randf_range(-1.6, 1.6), "yaw": _rng.randf() * TAU}
		_drop_leaf(f, 3 if i > 6 else 0, _rng.randf())
		_floats.append(f)


func _drop_leaf(f: Dictionary, reach: int, along: float) -> void:
	f["reach"] = reach
	f["row"] = along * (int(ribbons[reach]["rows"]) - 2)
	f["col"] = _rng.randf_range(0.28, 0.72) * RiverCourse.COLS


func _move_leaves(dt: float) -> void:
	var stride := RiverCourse.COLS + 1
	for f in _floats:
		var rb := ribbons[f["reach"]]
		var verts: PackedVector3Array = rb["verts"]
		var row: float = f["row"]
		var col: float = f["col"]
		var i := int(row)
		var c := int(col)
		var q := i * stride + c
		var v: Vector2 = (rb["vel"][i] as PackedVector2Array)[c]
		var p := verts[q].lerp(verts[q + 1], col - c).lerp(verts[q + stride].lerp(verts[q + stride + 1], col - c), row - i)
		f["row"] = row + maxf(v.y, 0.05) * dt / maxf(verts[q].distance_to(verts[q + stride]), 0.02)
		f["col"] = clampf(col + v.x * dt / maxf(verts[q].distance_to(verts[q + 1]), 0.02), 4.0, RiverCourse.COLS - 5.0)
		f["yaw"] = float(f["yaw"]) + float(f["spin"]) * dt * (0.4 + v.length())
		var node := f["node"] as MeshInstance3D
		node.position = p + Vector3(0.0, 0.05, 0.0)
		node.rotation.y = f["yaw"]
		if float(f["row"]) >= int(rb["rows"]) - 1.01:
			var next: int = f["reach"] + 1
			if next >= ribbons.size():
				_drop_leaf(f, 0, 0.0)
			else:
				var keep: float = f["col"]
				f["reach"] = next
				f["row"] = (float(course.reaches[next]["impact"]) - float(ribbons[next]["s0"])) / RiverCourse.ROW
				f["col"] = clampf(keep, 8.0, RiverCourse.COLS - 9.0)


# --- Camera and keys -----------------------------------------------------------------------

func set_view(key: String) -> void:
	var v: Array = VIEWS[key]
	_target = Vector3(v[0], v[2], v[1])
	_dist = v[3]
	_yaw = v[4]
	_pitch = v[5]
	_aim()


func _aim() -> void:
	var y := deg_to_rad(_yaw)
	var p := deg_to_rad(_pitch)
	camera.position = _target + Vector3(sin(y) * cos(p), sin(p), cos(y) * cos(p)) * _dist
	camera.look_at_from_position(camera.position, _target)


## Guided tour: from the spring, over the falls and down the river, following the current.
func _tour_step(dt: float) -> void:
	_tour_t += dt
	var s := 14.0 + _tour_t * 3.4
	if s > course.length() - 14.0:
		_tour_t = 0.0
	var a := course.at(s)
	var c: Vector2 = a["pos"]
	var goal := Vector3(c.x, a["level"], c.y)
	_target = _target.lerp(goal, 1.0 - exp(-dt * 1.6))
	_dist = lerpf(_dist, 13.0, 1.0 - exp(-dt * 0.8))
	_yaw = lerpf(_yaw, 34.0 + sin(_tour_t * 0.16) * 14.0, 1.0 - exp(-dt))
	_pitch = lerpf(_pitch, 36.0, 1.0 - exp(-dt))


func start_tour() -> void:
	tour = true
	_tour_t = 0.0


func _process(delta: float) -> void:
	var dt := minf(delta, 0.05)
	WorldWind.tick(dt)
	_move_leaves(dt)
	if tour:
		_tour_step(dt)
	var move := Vector2(
		float(Input.is_physical_key_pressed(KEY_D) or Input.is_physical_key_pressed(KEY_RIGHT)) - float(Input.is_physical_key_pressed(KEY_A) or Input.is_physical_key_pressed(KEY_LEFT)),
		float(Input.is_physical_key_pressed(KEY_S) or Input.is_physical_key_pressed(KEY_DOWN)) - float(Input.is_physical_key_pressed(KEY_W) or Input.is_physical_key_pressed(KEY_UP)))
	if move != Vector2.ZERO:
		tour = false
		var m := move.rotated(-deg_to_rad(_yaw)) * dt * _dist * 0.55
		var p := Vector2(clampf(_target.x + m.x, X0 + 4.0, X1 - 4.0), clampf(_target.z + m.y, Z0 + 4.0, Z1 - 4.0))
		_target = Vector3(p.x, lerpf(_target.y, height(p), 1.0 - exp(-dt * 4.0)), p.y)
	_yaw += (float(Input.is_physical_key_pressed(KEY_E)) - float(Input.is_physical_key_pressed(KEY_Q))) * dt * 70.0
	_aim()


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed:
		if event.button_index == MOUSE_BUTTON_WHEEL_UP:
			_dist = maxf(4.0, _dist * 0.9)
		elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			_dist = minf(48.0, _dist * 1.1)
	elif event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_RIGHT:
		_yaw -= event.relative.x * 0.3
		_pitch = clampf(_pitch + event.relative.y * 0.2, 14.0, 80.0)
	elif event is InputEventKey and event.pressed and not event.echo:
		var n: int = event.keycode - KEY_1
		if n >= 0 and n < VIEWS.size():
			tour = false
			set_view(VIEWS.keys()[n])
		match event.keycode:
			KEY_F1: set_light("dia")
			KEY_F2: set_light("tarde")
			KEY_F3: set_light("noite")
			KEY_T: start_tour()
			KEY_H: hud.visible = not hud.visible


func _overlay() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	hud.text = "Mapa de teste: rio e cachoeira\n1 a 7: vistas   W A S D: mover   Q/E: girar   roda: zoom   F1 dia  F2 tarde  F3 noite   T: passeio   H: esconder"
	hud.position = Vector2(16, 12)
	hud.add_theme_color_override("font_outline_color", Color(0.05, 0.06, 0.09, 0.9))
	hud.add_theme_constant_override("outline_size", 6)
	layer.add_child(hud)
