extends SceneTree
## Throwaway mock-up, version 2 of the world map (docs/arte/mapa-mundo). Not used by the game.
## Needs an off-screen window (temporary override.cfg, see capture_exterior.gd).
## Args after "--": out dir, width, height, shots. Or --view for the free camera
## (scripts/abrir-mapa-do-mundo.cmd); --probe=<dir> with it takes test pictures and quits.
const OFFICE_MOVE := Vector3(42, 0, -18)
const OFFICE_AREA := Rect2(43.0, -12.0, 35.0, 41.5)
var world: Node3D
var land: Node3D
var cobble: Material
var stone: Material
var kerb: Material
var wood: StandardMaterial3D
var dark_wood: StandardMaterial3D
var roof: StandardMaterial3D
var gold: StandardMaterial3D
var root_at: Node3D # parent of new pieces

func _init() -> void:
	_run.call_deferred()

func _mat(n: String) -> Material:
	var m := world.find_child(n, true, false)
	if m is MeshInstance3D:
		return m.material_override if m.material_override else m.get_active_material(0)
	for c in m.find_children("*", "MeshInstance3D", true, false):
		return c.material_override if c.material_override else c.get_active_material(0)
	return null

func _flat_mat(c: Color, rough := 0.85) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	return m

func part(mesh: Mesh, c: Vector3, m: Material, rot := Vector3.ZERO) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = m
	mi.position = c
	mi.rotation = rot
	root_at.add_child(mi)
	return mi

func box(c: Vector3, s: Vector3, m: Material, rot := Vector3.ZERO) -> MeshInstance3D:
	var b := BoxMesh.new()
	b.size = s
	return part(b, c, m, rot)

func tube(c: Vector3, r0: float, r1: float, h: float, m: Material, sides := 8) -> MeshInstance3D:
	var b := CylinderMesh.new()
	b.bottom_radius = r0
	b.top_radius = r1
	b.height = h
	b.radial_segments = sides
	b.rings = 1
	return part(b, c, m)

func prop(path: String, p: Vector3, yaw := 0.0, s := 1.0) -> void:
	var n := (load("res://assets/models/" + path) as PackedScene).instantiate() as Node3D
	n.position = p
	n.rotation_degrees.y = yaw
	n.scale = Vector3.ONE * s
	world.add_child(n)

func at(p: Vector2, up := 0.0) -> Vector3:
	return Vector3(p.x, land.height(p) + up, p.y)

func group(p: Vector3, yaw := 0.0) -> void:
	root_at = Node3D.new()
	root_at.position = p
	root_at.rotation_degrees.y = yaw
	world.add_child(root_at)

## Wooden pavilion on a stone base.
func pavilion(p: Vector3, r: float) -> void:
	group(p, 22.5)
	tube(Vector3(0, 0.1, 0), r + 0.9, r + 0.7, 0.9, cobble)
	tube(Vector3(0, 0.6, 0), r + 0.35, r + 0.35, 0.14, kerb)
	for i in 8:
		var a := TAU * i / 8.0
		var q := Vector3(sin(a), 0, cos(a)) * r
		tube(q + Vector3(0, 2.0, 0), 0.15, 0.13, 2.8, wood, 8)
		if i != 0:
			var b := TAU * (i + 0.5) / 8.0
			var m := Vector3(sin(b), 0, cos(b)) * r * cos(PI / 8.0)
			var l := 2.0 * r * sin(PI / 8.0)
			for y: float in [1.0, 1.55]:
				box(m + Vector3(0, y, 0), Vector3(l, 0.10, 0.10), dark_wood, Vector3(0, b, 0))
			for k in 5:
				box(m + Vector3(0, 1.1, 0) + Vector3(cos(b), 0, -sin(b)) * lerpf(-l * 0.4, l * 0.4, k / 4.0), Vector3(0.07, 0.9, 0.07), wood, Vector3(0, b, 0))
	tube(Vector3(0, 3.42, 0), r + 0.25, r + 0.25, 0.22, dark_wood)
	tube(Vector3(0, 4.25, 0), r + 1.0, r * 0.36, 1.5, roof)
	tube(Vector3(0, 3.53, 0), r + 1.08, r + 1.02, 0.12, dark_wood)
	tube(Vector3(0, 5.2, 0), r * 0.32, r * 0.32, 0.5, wood)
	tube(Vector3(0, 5.95, 0), r * 0.52, 0.05, 1.0, roof)
	for i in 8:
		var a := TAU * i / 8.0
		var p0 := Vector3(sin(a) * (r + 1.0), 3.55, cos(a) * (r + 1.0))
		var p1 := Vector3(sin(a) * r * 0.36, 5.03, cos(a) * r * 0.36)
		var rib := box((p0 + p1) * 0.5, Vector3(0.12, 0.12, p0.distance_to(p1)), dark_wood)
		rib.look_at_from_position(root_at.to_global((p0 + p1) * 0.5), root_at.to_global(p1), Vector3.UP)
	tube(Vector3(0, 6.7, 0), 0.10, 0.02, 0.6, gold)

## The great stone bridge along local X: two arches, towers with banners.
func bridge(c: Vector3, yaw: float) -> void:
	group(c, yaw)
	root_at.scale = Vector3(1.18, 1.42, 1.18)
	var hl := 16.5
	var hw := 3.6
	var n := 132
	var rise := func(x: float) -> float: return 0.05 + 2.5 * (0.5 + 0.5 * cos(clampf(x / hl, -1.0, 1.0) * PI))
	for i in n:
		var x := lerpf(-hl, hl, (i + 0.5) / n)
		var w := 2.0 * hl / n + 0.012
		var top: float = rise.call(x)
		var o := absf(absf(x) - 4.4) / 3.5
		var bot := -2.4 if o > 1.0 else -0.8 + 2.35 * sqrt(1.0 - o * o)
		box(Vector3(x, (top + bot) * 0.5 - 0.03, 0), Vector3(w, top - bot - 0.06, hw * 2.0), cobble)
		box(Vector3(x, top, 0), Vector3(w, 0.08, hw * 2.0 - 0.8), stone)
		for side: float in [-1.0, 1.0]:
			var z := side * (hw - 0.1)
			if o < 1.16 and o > 0.98 or o <= 0.98:
				var out := -0.8 + 2.85 * sqrt(maxf(0.0, 1.0 - o * o / 1.35))
				var low := bot if o <= 1.0 else -1.2
				if out > low:
					box(Vector3(x, (out + low) * 0.5, side * (hw + 0.04)), Vector3(w, out - low, 0.16), kerb)
			box(Vector3(x, top + 0.02, side * (hw + 0.08)), Vector3(w, 0.24, 0.3), kerb)
			box(Vector3(x, top + 1.12, z), Vector3(w, 0.18, 0.5), kerb)
			if i % 6 < 3:
				box(Vector3(x, top + 0.58, z), Vector3(w, 0.95, 0.26), cobble)
	for side: float in [-1.0, 1.0]:
		# Pier between the arches, with a pointed foot against the current.
		tube(Vector3(0, 0.0, side * hw), 1.15, 0.95, 4.4, cobble, 8)
		tube(Vector3(0, 2.5, side * hw), 1.0, 0.25, 0.7, kerb, 8)
		for x: float in [-9.4, 0.0, 9.4]:
			var t: float = rise.call(x)
			var z := side * (hw + 0.05)
			var big := x != 0.0
			var s := 1.7 if big else 1.0
			var h := 3.3 if big else 2.0
			box(Vector3(x, t + h * 0.5 - 1.6 - 0.8, z), Vector3(s, h + 3.2 + 1.6, s), cobble)
			box(Vector3(x, t + h - 1.55, z), Vector3(s + 0.3, 0.22, s + 0.3), kerb)
			box(Vector3(x, t + h + 0.05, z), Vector3(s + 0.4, 0.26, s + 0.4), kerb)
			if big:
				var roof_top := CylinderMesh.new()
				roof_top.bottom_radius = 1.45
				roof_top.top_radius = 0.08
				roof_top.height = 1.5
				roof_top.radial_segments = 4
				part(roof_top, Vector3(x, t + h + 0.9, z), roof, Vector3(0, PI / 4.0, 0))
				tube(Vector3(x, t + h + 1.9, z), 0.12, 0.03, 0.6, gold)
				# Long banner on the outer face.
				var red := _flat_mat(Color(0.62, 0.07, 0.09))
				box(Vector3(x, t + h - 1.7, z + side * (s * 0.5 + 0.10)), Vector3(1.05, 2.9, 0.05), red)
				box(Vector3(x, t + h - 0.2, z + side * (s * 0.5 + 0.12)), Vector3(1.35, 0.12, 0.12), gold)
				box(Vector3(x, t + h - 1.5, z + side * (s * 0.5 + 0.15)), Vector3(0.44, 0.44, 0.04), gold, Vector3(0, 0, PI / 4.0))
				box(Vector3(x, t + h - 3.1, z + side * (s * 0.5 + 0.14)), Vector3(1.05, 0.12, 0.05), gold)
			else:
				tube(Vector3(x, t + h + 0.55, z), 0.18, 0.30, 0.7, kerb)
				var orb := SphereMesh.new()
				orb.radius = 0.34
				orb.height = 0.68
				part(orb, Vector3(x, t + h + 1.1, z), gold)
		for x: float in [-hl, hl]:
			box(Vector3(x, 0.4, side * (hw - 0.1)), Vector3(1.1, 2.4, 1.1), cobble)
			box(Vector3(x, 1.7, side * (hw - 0.1)), Vector3(1.35, 0.2, 1.35), kerb)

func pier() -> void:
	group(Vector3(75, 0, 0))
	for i in 38:
		var tone := 0.75 + 0.35 * absf(sin(i * 12.9898))
		box(Vector3(0, 0.12, 69.0 - i * 0.4), Vector3(3.6, 0.13, 0.35), _flat_mat(Color(0.56, 0.36, 0.20) * tone))
	for i in 6:
		for sx: float in [-1.9, 1.9]:
			tube(Vector3(sx, -0.3, 68.6 - i * 2.9), 0.17, 0.17, 2.6 if i < 5 else 3.4, dark_wood)
	for sx: float in [-1.9, 1.9]:
		for i in 5:
			box(Vector3(sx, 0.85, 67.15 - i * 2.9), Vector3(0.10, 0.10, 2.9), wood)
	# Rowing boat beside it.
	group(Vector3(82.5, -0.62, 57.0), 62)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var ring := func(k: float, y: float, i: int) -> Vector3:
		var a := TAU * i / 32.0
		var x := cos(a) * 2.5 * k
		return Vector3(x, y + 0.22 * pow(absf(cos(a)), 3.0), sin(a) * 1.0 * k * (1.0 - 0.35 * pow(absf(cos(a)), 2.0)))
	var rows: Array = [[0.7, -0.25], [1.0, 0.55], [0.88, 0.55], [0.66, 0.08], [0.0, 0.08]]
	for r in rows.size() - 1:
		for i in 32:
			var q: Array[Vector3] = [ring.call(rows[r][0], rows[r][1], i), ring.call(rows[r][0], rows[r][1], i + 1), ring.call(rows[r + 1][0], rows[r + 1][1], i), ring.call(rows[r + 1][0], rows[r + 1][1], i + 1)]
			for k in [0, 1, 2, 1, 3, 2]:
				st.add_vertex(q[k])
	st.generate_normals()
	var bm := _flat_mat(Color(0.50, 0.29, 0.15))
	bm.cull_mode = BaseMaterial3D.CULL_DISABLED
	part(st.commit(), Vector3.ZERO, bm)
	for x: float in [-1.0, 0.7]:
		box(Vector3(x, 0.38, 0), Vector3(0.4, 0.08, 1.5), wood)

func lilies() -> void:
	group(Vector3.ZERO)
	var rng := RandomNumberGenerator.new()
	rng.seed = 5
	var pad := _flat_mat(Color(0.30, 0.52, 0.16))
	var pad2 := _flat_mat(Color(0.42, 0.60, 0.20))
	var pink := _flat_mat(Color(0.95, 0.62, 0.74))
	for c: Vector2 in [Vector2(36, 62), Vector2(41, 66), Vector2(44, 59), Vector2(33, 67), Vector2(50, 70), Vector2(91, 54), Vector2(95, 50)]:
		for i in 9:
			var p := c + Vector2(rng.randfn(0, 1.5), rng.randfn(0, 1.2))
			if land._grid(land._past, p) > -0.6:
				continue
			var r := rng.randf_range(0.35, 0.72)
			tube(Vector3(p.x, -0.60 + i * 0.002, p.y), r, r, 0.03, pad if i % 2 else pad2, 14)
			if i % 4 == 0:
				tube(Vector3(p.x, -0.46, p.y), 0.10, 0.30, 0.24, pink, 7)

func steps_and_rail(points: Array, w: float) -> void:
	group(Vector3.ZERO)
	var line: PackedVector2Array = land.spline(points)
	for i in range(2, line.size() - 2):
		var d := (line[i + 1] - line[i - 1]).normalized()
		var h0: float = land.height(line[i - 1])
		var h1: float = land.height(line[i + 1])
		if absf(h1 - h0) / line[i - 1].distance_to(line[i + 1]) > 0.17:
			box(at(line[i], 0.05), Vector3(w, 0.30, 0.42), kerb, Vector3(0, atan2(d.x, d.y), 0))
	for side: float in [-1.0, 1.0]:
		var last := Vector3.INF
		for i in range(0, line.size(), 5):
			var d := (line[mini(i + 1, line.size() - 1)] - line[maxi(i - 1, 0)]).normalized()
			var p := line[i] + Vector2(-d.y, d.x) * side * (w * 0.5 + 0.35)
			var q := at(p)
			box(q + Vector3(0, 0.45, 0), Vector3(0.18, 1.25, 0.18), dark_wood)
			if last != Vector3.INF:
				for y: float in [0.5, 0.92]:
					var a := last + Vector3(0, y, 0)
					var b := q + Vector3(0, y, 0)
					var rail := box((a + b) * 0.5, Vector3(0.09, 0.11, a.distance_to(b)), wood)
					rail.look_at_from_position((a + b) * 0.5, b, Vector3.UP)
			last = q

func lamps(points: Array, w: float, every: float) -> void:
	var line: PackedVector2Array = land.spline(points)
	var run := every * 0.5
	var side := 1.0
	for i in range(1, line.size() - 1):
		run += line[i].distance_to(line[i - 1])
		if run >= every:
			run = 0.0
			var d := (line[i + 1] - line[i - 1]).normalized()
			prop("streetlamp.glb", at(line[i] + Vector2(-d.y, d.x) * side * (w * 0.5 + 0.7)))
			side = -side

func bounds(n: Node) -> AABB:
	var out := AABB()
	var first := true
	var list: Array = n.find_children("*", "VisualInstance3D", true, false)
	if n is VisualInstance3D:
		list.append(n)
	for v in list:
		var b: AABB = v.global_transform * v.get_aabb()
		out = b if first else out.merge(b)
		first = false
	return out

## Moves every piece of the office, whatever its parent.
func move_office(n: Node) -> void:
	if n is Node3D:
		var b := bounds(n)
		if b.size == Vector3.ZERO:
			return
		var r := Rect2(b.position.x, b.position.z, b.size.x, b.size.z)
		if OFFICE_AREA.encloses(r):
			n.global_position += OFFICE_MOVE
			return
		if not OFFICE_AREA.intersects(r):
			return
	for c in n.get_children():
		move_office(c)

func _run() -> void:
	var a := OS.get_cmdline_user_args()
	var view := a.has("--view")
	if view:
		await _loading()
	var m := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	m.set("_persist_state_enabled", false)
	m.set("_persist_graphics_enabled", false)
	root.add_child(m)
	await process_frame
	if not view:
		DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
		DisplayServer.window_set_size(Vector2i(1600, 1000))
		DisplayServer.window_set_position(Vector2i(-20000, -20000))
	m.set("day_night_cycle_enabled", false)
	m.set("time_of_day_hours", 15.6)
	m.call("_apply_day_night_lighting")
	m.get("smart_walls").call("set_manual_storey", 1)
	await create_timer(1.0).timeout
	var vp: SubViewport = m.get("sub_viewport")
	world = vp.get_child(0)
	root_at = world
	stone = _mat("CityAve_Roadway")
	cobble = _mat("Alameda_Spine")
	kerb = _mat("CityAve_Kerb_N")
	wood = _flat_mat(Color(0.52, 0.33, 0.19))
	dark_wood = _flat_mat(Color(0.30, 0.18, 0.11))
	roof = _flat_mat(Color(0.47, 0.27, 0.16))
	gold = _flat_mat(Color(0.95, 0.72, 0.28), 0.4)
	for n in ["LotPreview", "LotBorders", "LotGround", "GardenAmbience", "PathEdges"]:
		for v in (world.find_child(n, true, false) as Node).find_children("*", "VisualInstance3D", true, false):
			v.visible = false
	for b in world.find_child("GrassField", true, false).get_children():
		if str(b.name).begins_with("GrassBlock_"):
			var k := str(b.name).trim_prefix("GrassBlock_").split("_")
			if int(k[0]) < -1 or int(k[0]) > 3 or int(k[1]) < 0 or int(k[1]) > 3:
				b.visible = false
	for n in world.find_children("*", "Node3D", true, false):
		var s := str(n.name)
		if s.begins_with("CityAve") or s.begins_with("Alameda") or s.begins_with("CityLamp") or s in ["Office_Plaza_South", "Office_Walk_SouthMain", "MasterPlayer", "HermesAgent", "ClaraSimAgent", "Pet_biscoito", "Pet_pipoca"]:
			n.visible = false
	m.get("smart_walls").set_process(false)
	m.set_process(false)
	var estate := world.find_child("MansionEstate", true, false)
	for c in estate.get_children():
		if not str(c.name) in ["GrassField", "GardenAmbience", "EstateLotWorld"]:
			move_office(c)
	# Whatever is still out on the old street goes away.
	for v in estate.find_children("*", "VisualInstance3D", true, false):
		if v.is_visible_in_tree() and not (v is MultiMeshInstance3D):
			var c: Vector3 = (v.global_transform * v.get_aabb()).get_center()
			if (c.x > 31.0 and c.x < 86.0) or c.z > 31.5 and c.x < 86.0:
				v.visible = false

	land = load("res://tests/mockup_land_v2.gd").new()
	land.wide_forest = view
	land.cobble = cobble
	land.stone = stone
	for r in WorldLevels.get_building_footprints():
		land.cuts.append(Rect2(r.position + Vector2(42, -18), r.size) if r.position.x > 40.0 else r)
	land.cuts.append(Rect2(-9, -21.5, 18, 6))
	land.lots = [Rect2(-30.6, -24.6, 61.2, 55.0), Rect2(85.5, -29.0, 33.5, 32.0)] as Array[Rect2]
	var P := func(l: Array) -> Array: return l.map(func(q: Array) -> Vector2: return Vector2(q[0], q[1]))
	var hill: Array = P.call([[-20, -42], [-15, -37.5], [-6, -37], [2, -41.5], [11, -42.5], [19, -37], [29, -33.5], [38, -33.5], [47, -40]])
	var hill2: Array = P.call([[2, -41], [6, -34], [13, -30], [22, -29], [31, -33]])
	var west: Array = P.call([[-1, 38], [8, 42.5], [18, 42], [27, 37], [33, 27], [37.6, 16.4]])
	var east: Array = P.call([[76, 8.2], [84, 9.5], [92, 14.5], [103, 17.5], [114, 16], [123, 9], [125, -6], [121.5, -22], [121, -34]])
	var north: Array = P.call([[78, 8.4], [79.5, 0], [80, -12], [82, -24], [86, -32], [95, -33.5]])
	var bank: Array = P.call([[80, -14], [74, -26], [72, -38], [73, -50], [76, -58]])
	var road: Array = P.call([[0, 28.5], [-0.6, 36], [-3, 48], [-10, 62], [-18, 77], [-24, 92], [-31, 110], [-36, 126]])
	land.paths = [
		[road, 6.4, "stone"], [west, 3.4, "cobble"], [east, 3.4, "cobble"], [north, 2.6, "cobble"], [hill, 2.4, "cobble"], [hill2, 2.2, "cobble"], [bank, 2.0, "cobble"],
		[P.call([[103, 2], [103, 17]]), 3.6, "cobble"],
		[P.call([[30.4, 2.5], [33.5, 4], [35.5, 9], [37.4, 15]]), 2.4, "cobble"],
		[P.call([[-2, 41], [-16, 38], [-32, 34], [-46, 22], [-60, 8], [-84, 0]]), 2.6, "cobble"],
		[P.call([[82, 10], [84, 18], [84.6, 24]]), 2.4, "cobble"],
		[P.call([[84, 25], [90, 28], [91.4, 33], [88, 37.6], [83, 38.6]]), 1.8, "cobble"],
		[P.call([[84, 25], [78.6, 28], [77, 33], [79.5, 37.4], [83, 38.6]]), 1.8, "cobble"],
		[P.call([[75, 68], [74, 76], [66, 86], [58, 100]]), 2.6, "cobble"],
	]
	land.pads = [[Vector2(103, 9.5), 5.2], [Vector2(-20, -46), 5.4], [Vector2(-0.5, 36), 4.8], [Vector2(84.0, 31.5), 4.0]]
	world.add_child(land)
	land.build()

	bridge(Vector3(57.0, 0.0, 12.0), 11.4)
	pavilion(at(Vector2(-20, -46), 0.05), 2.9)
	pavilion(at(land.KIOSK, 0.05), 2.7)
	pier()
	lilies()
	steps_and_rail(hill, 2.4)
	steps_and_rail(hill2, 2.2)
	lamps(west, 3.4, 13.0)
	lamps(east, 3.4, 13.0)
	lamps(road, 6.4, 15.0)
	lamps(north, 2.6, 16.0)
	group(at(Vector2(103, 9.5)))
	tube(Vector3(0, 0.25, 0), 1.7, 1.6, 0.6, kerb, 16)
	var fl := OwnFoliage.instance("bushes/garden_hydrangea")
	fl.position.y = 0.4
	fl.scale = Vector3.ONE * 1.2
	root_at.add_child(fl)
	for q: Vector2 in [Vector2(44, -41), Vector2(76, -60), Vector2(-15.8, -45)]:
		prop("bench_garden.glb", at(q), 30.0)

	var env := (world.find_child("WorldEnvironment", true, false) as WorldEnvironment).environment
	env.fog_enabled = false
	(vp.get_parent() as SubViewportContainer).stretch = false
	if view:
		await _view(m, vp, a)
		return
	vp.size = Vector2i(int(a[1]), int(a[2]))
	var c := Camera3D.new()
	vp.add_child(c)
	c.projection = Camera3D.PROJECTION_ORTHOGONAL
	c.far = 420
	var sun := world.find_child("DirectionalLight3D", true, false) as DirectionalLight3D
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.directional_shadow_max_distance = 420.0
	RenderingServer.directional_shadow_atlas_set_size(16384, true)
	var shots := {"geral": [Vector3(42, 0, -3), 134.0], "queda": [Vector3(66, 4, -68), 44.0], "ponte": [Vector3(57, 1, 12), 34.0], "lago": [Vector3(70, 0, 46), 56.0], "mirante": [Vector3(-10, 6, -42), 42.0], "sede": [Vector3(102, 0, -8), 52.0]}
	for i in range(3, a.size()):
		var s: Array = shots[a[i]]
		c.size = s[1]
		var y := deg_to_rad(24.0)
		var p := deg_to_rad(48.0)
		c.look_at_from_position(s[0] + Vector3(sin(y) * cos(p), sin(p), cos(y) * cos(p)) * 250.0, s[0])
		c.make_current()
		await create_timer(1.3).timeout
		await RenderingServer.frame_post_draw
		vp.get_texture().get_image().save_png(a[0] + "/v2_" + a[i] + ".png")
		if a[i] == "geral":
			for l: Array in [["casa", Vector3(-18, 8, -12)], ["jardins", Vector3(-17, 0, 23)], ["entrada", Vector3(-1, 0, 39)], ["sede", Vector3(114, 4, -25)], ["cachoeira", Vector3(71, 3, -71)], ["mirante", Vector3(-20, 14, -46)], ["ponte", Vector3(60, 2.6, 11.5)], ["lago", Vector3(75, 0.2, 57)], ["quiosque", Vector3(84, 5, 31.5)], ["rio", Vector3(50, -0.7, -30)]]:
				print("LBL ", l[0], " ", c.unproject_position(l[1]))
	quit()


func _loading() -> void:
	var layer := CanvasLayer.new()
	layer.name = "Carregando"
	layer.layer = 100
	var back := ColorRect.new()
	back.color = Color(0.09, 0.16, 0.11)
	back.set_anchors_preset(Control.PRESET_FULL_RECT)
	layer.add_child(back)
	var text := Label.new()
	text.text = "Montando o nosso mundo..."
	text.add_theme_font_size_override("font_size", 34)
	text.set_anchors_preset(Control.PRESET_FULL_RECT)
	text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	layer.add_child(text)
	root.add_child(layer)
	await process_frame
	await process_frame


func _view(m: Node, vp: SubViewport, a: PackedStringArray) -> void:
	var sun := world.find_child("DirectionalLight3D", true, false) as DirectionalLight3D
	sun.directional_shadow_max_distance = 300.0
	RenderingServer.directional_shadow_atlas_set_size(8192, true)
	(m.get_node("HUD") as CanvasLayer).visible = false
	# The game stands still behind the model; only the view runs.
	m.process_mode = Node.PROCESS_MODE_DISABLED
	land.process_mode = Node.PROCESS_MODE_ALWAYS
	var v: Node = load("res://tests/mockup_viewer.gd").new()
	v.main = m
	v.land = land
	v.vp = vp
	root.add_child(v)
	root.get_node("Carregando").queue_free()
	for arg in a:
		if arg.begins_with("--probe="):
			await _probe(v, arg.trim_prefix("--probe="))


func _press(k: Key) -> void:
	for down: bool in [true, false]:
		var e := InputEventKey.new()
		e.keycode = k
		e.physical_keycode = k
		e.pressed = down
		Input.parse_input_event(e)


func _probe(v: Node, dir: String) -> void:
	for k: Key in [KEY_1, KEY_2, KEY_3, KEY_4, KEY_5]:
		_press(k)
		await create_timer(2.6).timeout
		await RenderingServer.frame_post_draw
		root.get_texture().get_image().save_png(dir + "/view_%d.png" % (k - KEY_0))
		print("VIEW ", k - KEY_0, " dist ", v.dist, " fps ", Engine.get_frames_per_second())
	var wheel := InputEventMouseButton.new()
	wheel.button_index = MOUSE_BUTTON_WHEEL_DOWN
	wheel.pressed = true
	Input.parse_input_event(wheel)
	_press(KEY_F3)
	await create_timer(1.5).timeout
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(dir + "/view_noite.png")
	print("WHEEL dist ", v.dist)
	quit()
