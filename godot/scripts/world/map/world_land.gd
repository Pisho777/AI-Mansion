class_name WorldLand
extends Node3D

## The land of the main map in the game (WORLD-MAP-01): ground, water, rocks, grass, wood and
## what the body can and cannot walk on. The yards of the two houses are level and belong to
## EstateLotWorld; here they are only painted.

const GRID := WorldLandData.GRID
const NX := WorldLandData.NX
const NZ := WorldLandData.NZ
const X0 := WorldLandData.X0
const Z0 := WorldLandData.Z0
const CHUNK := 40 # cells
const MAX_HOLES := 24
const FENCE := 2.4 # height of the invisible wall beside the water
const SMALL_ROCK := 0.62 # radius from which a rock stops a body

var data: WorldLandData
var maker := WorldLandMaker.new() # watercourses, paths and levels
var field := ScatterField.new()

var _solid := ShaderMaterial.new()
var _open := ShaderMaterial.new()
var _chunks: Array = [] # [MeshInstance3D, Rect2]
var _dry := PackedByteArray() # cells a body may stand on


func build() -> void:
	name = "WorldLand"
	data = WorldLandData.get_data()
	maker.prepare()
	add_child(field)
	_ground()
	_water()
	_plants()
	_bodies()


func height(p: Vector2) -> float:
	return data.height(p)


func is_dry(p: Vector2) -> bool:
	var ix := floori((p.x - X0) / GRID)
	var iz := floori((p.y - Z0) / GRID)
	return ix >= 0 and iz >= 0 and ix < NX - 1 and iz < NZ - 1 and _dry[iz * (NX - 1) + ix] == 1


# --- Ground ----------------------------------------------------------------------------------

func _ground() -> void:
	_solid.shader = preload("res://shaders/world_ground.gdshader")
	maker.net.apply_to(_solid)
	_open = _solid.duplicate() as ShaderMaterial
	var h := data.heights
	# Pieces of 24 m, so what is off the screen is not drawn. Neighbours share their border.
	var jobs: Array[Vector2i] = []
	for cz in range(0, NZ - 1, CHUNK):
		for cx in range(0, NX - 1, CHUNK):
			jobs.append(Vector2i(cx, cz))
	var made: Array = []
	made.resize(jobs.size())
	var work := func(k: int) -> void:
		var c := jobs[k]
		var w := mini(CHUNK, NX - 1 - c.x) + 1
		var d := mini(CHUNK, NZ - 1 - c.y) + 1
		var v := PackedVector3Array()
		var n := PackedVector3Array()
		var uv := PackedVector2Array()
		var idx := PackedInt32Array()
		for iz in range(c.y, c.y + d):
			for ix in range(c.x, c.x + w):
				var q := iz * NX + ix
				# The last row runs on past the map, under the wood.
				var out_x := (float(ix == NX - 1) - float(ix == 0)) * 90.0
				var out_z := (float(iz == NZ - 1) - float(iz == 0)) * 90.0
				v.append(Vector3(X0 + ix * GRID + out_x, h[q], Z0 + iz * GRID + out_z))
				n.append(Vector3(h[iz * NX + maxi(ix - 1, 0)] - h[iz * NX + mini(ix + 1, NX - 1)], 2.0 * GRID,
					h[maxi(iz - 1, 0) * NX + ix] - h[mini(iz + 1, NZ - 1) * NX + ix]).normalized())
				uv.append(Vector2(maxf(data.above[q], 1.0) if data.past[q] > 2.5 else data.above[q], data.past[q]))
		for iz in d - 1:
			for ix in w - 1:
				var q := iz * w + ix
				idx.append_array([q, q + 1, q + w, q + 1, q + w + 1, q + w])
		made[k] = [v, n, uv, idx]
	WorkerThreadPool.wait_for_group_task_completion(WorkerThreadPool.add_group_task(work, jobs.size(), -1, true, "land"))
	for k in jobs.size():
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		arr[Mesh.ARRAY_VERTEX] = made[k][0]
		arr[Mesh.ARRAY_NORMAL] = made[k][1]
		arr[Mesh.ARRAY_TEX_UV] = made[k][2]
		arr[Mesh.ARRAY_INDEX] = made[k][3]
		var m := ArrayMesh.new()
		m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		var mi := MeshInstance3D.new()
		mi.name = "Land_%d_%d" % [jobs[k].x, jobs[k].y]
		mi.mesh = m
		mi.material_override = _solid
		add_child(mi)
		_chunks.append([mi, Rect2(X0 + jobs[k].x * GRID, Z0 + jobs[k].y * GRID, CHUNK * GRID, CHUNK * GRID)])


## Openings in the painted ground: houses with a basement, and pools.
func set_holes(holes: Array[Rect2]) -> void:
	if holes.size() > MAX_HOLES:
		push_warning("[WorldLand] %d openings, only %d are cut." % [holes.size(), MAX_HOLES])
		holes = holes.slice(0, MAX_HOLES)
	var list := PackedVector4Array()
	for r in holes:
		list.append(Vector4(r.position.x, r.position.y, r.end.x, r.end.y))
	_open.set_shader_parameter("holes", list)
	_open.set_shader_parameter("hole_count", list.size())
	for c: Array in _chunks:
		var area: Rect2 = c[1]
		(c[0] as MeshInstance3D).material_override = _open if holes.any(func(r: Rect2) -> bool: return r.intersects(area)) else _solid


# --- Water -----------------------------------------------------------------------------------

func _water() -> void:
	for k in maker.courses.size():
		var c := maker.courses[k]
		for n in c.reaches.size():
			var mat := ShaderMaterial.new()
			mat.shader = preload("res://shaders/river_water.gdshader")
			mat.render_priority = c.reaches.size() - n + (4 if k == 1 else 0)
			var mi := MeshInstance3D.new()
			mi.name = "River_%d_%d" % [k, n]
			mi.mesh = c.ribbon(n, height)["mesh"]
			mi.material_override = mat
			mi.position.y = [0.0, 0.02, -0.02][k]
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			mi.extra_cull_margin = 0.5
			add_child(mi)
			if float(c.reaches[n]["impact"]) >= 0.0:
				_spray(c, c.reaches[n])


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
	var pm := mist.process_material as ParticleProcessMaterial
	pm.initial_velocity_max = 0.6
	pm.spread = 40.0
	mist.draw_pass_1 = WaterChurn.dot_mesh(1.7, Color(0.95, 0.99, 1.0, 0.26))
	foot.add_child(mist)


# --- Rocks and plants ------------------------------------------------------------------------

func _plants() -> void:
	var stone := ShaderMaterial.new()
	# Greyer stone than in the river map: less moss on the big faces.
	stone.shader = Shader.new()
	stone.shader.code = (preload("res://shaders/river_rock.gdshader") as Shader).code.replace("moss * 0.85", "moss * 0.42")
	var blades := ShaderMaterial.new()
	blades.shader = preload("res://shaders/grass_tuft.gdshader")
	for kind: String in data.places:
		var at := data.transforms(kind)
		if kind.begins_with("rock_"):
			var full := RiverMap.rock_mesh(int(kind.right(1)))
			var light := FoliageLod.simplified(full, 0.30)
			field.add(kind, [[full, 30.0], [light, 0.0]], at, {"material": stone, "custom": data.tones[kind], "cell": 32.0, "shadow": light, "shadow_from": 6.0})
		elif kind.begins_with("grass_"):
			var blade := kind.trim_prefix("grass_")
			field.add(kind, [[GrassTuftMesh.get_full_tuft(blade, 3), 34.0], [GrassTuftMesh.get_tuft_lod(blade), 6.0]], at, {"material": blades, "custom": data.tones[kind], "cell": 16.0, "full_from": 20.0})
		elif kind.begins_with("tree:"):
			var id := kind.trim_prefix("tree:")
			var m := OwnFoliage.fir(int(id.right(1))) if id.begins_with("f") else OwnFoliage.mesh(id)
			var far := FoliageLod.thin(m, 0.22, 0.25)
			field.add(id.get_file(), [[m, 42.0], [FoliageLod.thin(m, 0.45), 15.0], [far, 0.0]], at, {"cell": 40.0, "shadow": far, "shadow_from": 4.0})
		else:
			var m := OwnFoliage.mesh(kind.trim_prefix("small:"))
			field.add(kind.get_file(), [[m, 34.0], [FoliageLod.thin(m, 0.35), 14.0], [FoliageLod.thin(m, 0.12), 6.0]], at, {"cell": 24.0})


## Low draws fewer blades of grass and changes to the light meshes sooner.
func set_quality(preset: String) -> void:
	field.detail = float({"low": 0.55, "medium": 0.8, "high": 1.0, "ultra": 1.25}.get(preset, 1.0))


# --- What a body meets -----------------------------------------------------------------------

func _body(n: String) -> StaticBody3D:
	var b := StaticBody3D.new()
	b.name = n
	add_child(b)
	return b


static func shape_of(faces: PackedVector3Array) -> ConcavePolygonShape3D:
	var s := ConcavePolygonShape3D.new()
	s.backface_collision = true
	s.set_faces(faces)
	return s


static func add_faces(body: CollisionObject3D, faces: PackedVector3Array) -> void:
	if not faces.is_empty():
		body.shape_owner_add_shape(body.create_shape_owner(body), shape_of(faces))


func _bodies() -> void:
	_find_dry()
	var w := NX - 1
	var parts := {}
	var h := data.heights
	for iz in NZ - 1:
		for ix in w:
			if _dry[iz * w + ix] != 1:
				continue
			var key := Vector2i(ix / CHUNK, iz / CHUNK)
			if not parts.has(key):
				parts[key] = PackedVector3Array()
			var q := iz * NX + ix
			var a := Vector3(X0 + ix * GRID, h[q], Z0 + iz * GRID)
			var b := Vector3(a.x + GRID, h[q + 1], a.z)
			var c := Vector3(a.x, h[q + NX], a.z + GRID)
			var d := Vector3(b.x, h[q + NX + 1], c.z)
			var faces := PackedVector3Array([a, b, c, b, d, c])
			# An invisible wall where the walkable ground ends: nobody falls in the river.
			for e: Array in [[ix - 1, iz, a, c], [ix + 1, iz, b, d], [ix, iz - 1, a, b], [ix, iz + 1, c, d]]:
				if e[0] < 0 or e[1] < 0 or e[0] >= w or e[1] >= NZ - 1 or _dry[e[1] * w + e[0]] != 0:
					continue
				var m: Vector3 = (e[2] + e[3]) * 0.5
				if WorldMapLayout.PIER.grow(0.4).has_point(Vector2(m.x, m.z)):
					continue
				var low := Vector3(0, -0.6, 0)
				var up := Vector3(0, FENCE, 0)
				faces.append_array([e[2] + low, e[3] + low, e[2] + up, e[3] + low, e[3] + up, e[2] + up])
			var all: PackedVector3Array = parts[key]
			all.append_array(faces)
			parts[key] = all
	for key: Vector2i in parts:
		add_faces(_body("LandBody_%d_%d" % [key.x, key.y]), parts[key])

	# The four sides of the map.
	var edge := _body("LandEdge")
	var p := WorldMapLayout.PLAY
	for s: Array in [[p.position, WorldMapLayout.ACROSS], [p.end, -WorldMapLayout.ACROSS], [p.position, WorldMapLayout.DOWN], [p.end, -WorldMapLayout.DOWN]]:
		var inward: Vector2 = s[1]
		var from := WorldMapLayout.from_picture(s[0])
		var wall := WorldBoundaryShape3D.new()
		wall.plane = Plane(Vector3(inward.x, 0, inward.y), from.dot(inward))
		edge.shape_owner_add_shape(edge.create_shape_owner(edge), wall)

	# Trunks and big rocks, in the squares of the wood.
	var shapes := {}
	for kind: String in data.places:
		var tree := kind.begins_with("tree:")
		if not tree and not kind.begins_with("rock_"):
			continue
		var d: PackedFloat32Array = data.places[kind]
		for q in range(0, d.size(), WorldLandData.FLOATS):
			var at := Vector2(d[q], d[q + 2])
			var r := 0.30 if tree else snappedf(d[q + 6] / 1.14 * 0.86, 0.1)
			if not WorldMapLayout.is_walkable_area(at) or (not tree and r < SMALL_ROCK * 0.86) or not (is_dry(at) or not tree):
				continue
			var key := Vector2i((at / 24.0).floor())
			if not shapes.has(key):
				shapes[key] = {}
			var id := -1.0 if tree else r
			if not shapes[key].has(id):
				shapes[key][id] = []
			shapes[key][id].append(Vector3(at.x, d[q + 1] + (1.4 if tree else 0.0), at.y))
	var trunk := CylinderShape3D.new()
	trunk.radius = 0.30
	trunk.height = 3.2
	var balls := {-1.0: trunk}
	for key: Vector2i in shapes:
		var body := _body("Trunks_%d_%d" % [key.x, key.y])
		for id: float in shapes[key]:
			if not balls.has(id):
				var ball := SphereShape3D.new()
				ball.radius = id
				balls[id] = ball
			for at: Vector3 in shapes[key][id]:
				var o := body.create_shape_owner(body)
				body.shape_owner_set_transform(o, Transform3D(Basis.IDENTITY, at))
				body.shape_owner_add_shape(o, balls[id])


## 1 = ground a body may stand on, 0 = water, 2 = yard (EstateLotWorld) or outside the map.
func _find_dry() -> void:
	var w := NX - 1
	_dry.resize(w * (NZ - 1))
	for iz in NZ - 1:
		for ix in w:
			var mid := Vector2(X0 + (ix + 0.5) * GRID, Z0 + (iz + 0.5) * GRID)
			var s := WorldMapLayout.on_picture(mid)
			var kind := 1
			if s.x < 0.0 or s.y < 0.0 or s.x > 1.0 or s.y > 1.0 or WorldMapLayout.in_yard(mid):
				kind = 2
			else:
				var q := iz * NX + ix
				if minf(minf(data.past[q], data.past[q + 1]), minf(data.past[q + NX], data.past[q + NX + 1])) < 0.15:
					kind = 0
			_dry[iz * w + ix] = kind
