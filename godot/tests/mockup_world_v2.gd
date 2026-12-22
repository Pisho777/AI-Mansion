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

## Joins the pieces of the open group by material: one draw for each, instead of hundreds.
func join() -> void:
	var by := {}
	for c in root_at.get_children():
		if c is MeshInstance3D and c.material_override != null:
			if not by.has(c.material_override):
				by[c.material_override] = []
			by[c.material_override].append(c)
	for m: Material in by:
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		for c: MeshInstance3D in by[m]:
			st.append_from(c.mesh, 0, c.transform)
			root_at.remove_child(c)
			c.free()
		part(st.commit(), Vector3.ZERO, m)

## One smooth solid along X. `low` and `high` give its bottom and top at each x.
func loft(xs: Array, low: Callable, high: Callable, z0: float, z1: float, m: Material) -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var quad := func(p: Array, n: Array) -> void:
		for i: int in [0, 1, 2, 0, 2, 3]:
			st.set_normal(n[i])
			st.set_uv(Vector2.ZERO)
			st.add_vertex(p[i])
	var slope := func(f: Callable, x: float, up: float) -> Vector3:
		return Vector3(-(f.call(x + 0.05) - f.call(x - 0.05)) / 0.1 * up, up, 0).normalized()
	for i in xs.size() - 1:
		var a: float = xs[i]
		var b: float = xs[i + 1]
		var la: float = low.call(a)
		var lb: float = low.call(b)
		var ha: float = high.call(a)
		var hb: float = high.call(b)
		quad.call([Vector3(a, ha, z0), Vector3(b, hb, z0), Vector3(b, hb, z1), Vector3(a, ha, z1)], [slope.call(high, a, 1.0), slope.call(high, b, 1.0), slope.call(high, b, 1.0), slope.call(high, a, 1.0)])
		quad.call([Vector3(a, la, z1), Vector3(b, lb, z1), Vector3(b, lb, z0), Vector3(a, la, z0)], [Vector3.DOWN, Vector3.DOWN, Vector3.DOWN, Vector3.DOWN])
		quad.call([Vector3(a, ha, z1), Vector3(b, hb, z1), Vector3(b, lb, z1), Vector3(a, la, z1)], [Vector3.BACK, Vector3.BACK, Vector3.BACK, Vector3.BACK])
		quad.call([Vector3(b, hb, z0), Vector3(a, ha, z0), Vector3(a, la, z0), Vector3(b, lb, z0)], [Vector3.FORWARD, Vector3.FORWARD, Vector3.FORWARD, Vector3.FORWARD])
	st.index() # pieces are joined by index
	part(st.commit(), Vector3.ZERO, m)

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
	join()

## The great stone bridge along local X: two arches, towers with banners.
func bridge(c: Vector3, yaw: float) -> void:
	group(c, yaw)
	root_at.scale = Vector3(1.18, 1.42, 1.18)
	var hl := 16.5
	var hw := 3.6
	var n := 132
	var rise := func(x: float) -> float: return 0.05 + 2.5 * (0.5 + 0.5 * cos(clampf(x / hl, -1.0, 1.0) * PI))
	var xs: Array = []
	for i in n + 1:
		xs.append(lerpf(-hl, hl, float(i) / n))
	for x: float in [0.9, 7.9]:
		xs.append_array([x - 0.004, x + 0.004, -x - 0.004, -x + 0.004]) # sharp corners of the arches
	xs.sort()
	var apart := func(x: float) -> float: return absf(absf(x) - 4.4) / 3.5
	var under := func(x: float) -> float:
		var o: float = apart.call(x)
		return -2.4 if o > 1.0 else -0.8 + 2.35 * sqrt(maxf(0.0, 1.0 - o * o))
	var over := func(up: float) -> Callable: return func(x: float) -> float: return rise.call(x) + up
	loft(xs, under, over.call(-0.06), -hw, hw, cobble)
	loft(xs, over.call(-0.10), over.call(0.04), -hw + 0.4, hw - 0.4, cobble)
	for side: float in [-1.0, 1.0]:
		loft(xs, over.call(-0.10), over.call(0.14), side * (hw + 0.08) - 0.15, side * (hw + 0.08) + 0.15, kerb)
		loft(xs, over.call(1.03), over.call(1.21), side * (hw - 0.1) - 0.25, side * (hw - 0.1) + 0.25, kerb)
		for mid: float in [-4.4, 4.4]:
			var ring: Array = []
			for i in 49:
				ring.append(mid + lerpf(-1.16, 1.16, i / 48.0) * 3.5)
			loft(ring, func(x: float) -> float: return maxf(under.call(x), -1.2), func(x: float) -> float: return -0.8 + 2.85 * sqrt(maxf(0.0, 1.0 - pow(absf(x - mid) / 3.5, 2.0) / 1.35)), side * (hw + 0.04) - 0.08, side * (hw + 0.04) + 0.08, kerb)
		for i in range(0, n, 6):
			var x := lerpf(-hl, hl, (i + 1.5) / n)
			box(Vector3(x, rise.call(x) + 0.55, side * (hw - 0.1)), Vector3(6.0 * hl / n, 1.02, 0.26), cobble)
	var red := _flat_mat(Color(0.62, 0.07, 0.09))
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
	join()

func pier() -> void:
	group(Vector3(75, 0, 0))
	var tones: Array = [0.76, 0.86, 0.97, 1.08].map(func(t: float) -> Material: return _flat_mat(Color(0.56, 0.36, 0.20) * t))
	for i in 38:
		box(Vector3(0, 0.12, 69.0 - i * 0.4), Vector3(3.6, 0.13, 0.35), tones[int(absf(sin(i * 12.9898)) * 3.99)])
	for i in 6:
		for sx: float in [-1.9, 1.9]:
			tube(Vector3(sx, -0.3, 68.6 - i * 2.9), 0.17, 0.17, 2.6 if i < 5 else 3.4, dark_wood)
	for sx: float in [-1.9, 1.9]:
		for i in 5:
			box(Vector3(sx, 0.85, 67.15 - i * 2.9), Vector3(0.10, 0.10, 2.9), wood)
	join()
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
	join()

## Real steps where the path is steep, and a railing that opens at every junction.
func steps_and_rail(id: String) -> void:
	group(Vector3.ZERO)
	var g: PathGrade = land.grades[id]
	var steps := MeshInstance3D.new()
	steps.name = "Degraus_" + id
	steps.mesh = g.steps_mesh(kerb, cobble)
	world.add_child(steps)
	var clear := func(p: Vector2) -> float: return land.net.clearance(p, [id])
	for side: float in [-1.0, 1.0]:
		for run: PackedVector3Array in g.rail_runs(side, clear, 0.50):
			for i in run.size():
				box(run[i] + Vector3(0, 0.25, 0), Vector3(0.18, 1.65, 0.18), dark_wood)
				if i > 0:
					for y: float in [0.5, 0.92]:
						var p := run[i - 1] + Vector3(0, y, 0)
						var q := run[i] + Vector3(0, y, 0)
						var rail := box((p + q) * 0.5, Vector3(0.09, 0.11, p.distance_to(q)), wood)
						rail.look_at_from_position((p + q) * 0.5, q, Vector3.UP)
	join()

func lamps(id: String, every: float) -> void:
	var line: PackedVector2Array = land.net.line(id)
	var run := every * 0.5
	var side := 1.0
	for i in range(1, line.size() - 1):
		run += line[i].distance_to(line[i - 1])
		if run >= every:
			var d := (line[i + 1] - line[i - 1]).normalized()
			var p := line[i] + Vector2(-d.y, d.x) * side * (float(land.net.paths[id]["width"]) * 0.5 + 0.8)
			# Never on another path, nor in the river.
			if land.net.clearance(p) < 0.4 or land._grid(land._past, p) < 0.5 or land._mask_at(p) == 1:
				continue
			run = 0.0
			prop("streetlamp.glb", at(p))
			side = -side

## Small things of the houses are not drawn when they would be a few pixels on the screen.
func trim_details() -> void:
	for v in world.find_children("*", "GeometryInstance3D", true, false):
		if land.is_ancestor_of(v) or v is MultiMeshInstance3D:
			continue
		var size: float = (v.global_transform.basis.get_scale() * v.get_aabb().size).length()
		if size < 2.6:
			v.visibility_range_end = clampf(size * 330.0, 22.0, 420.0)
		if size < 0.6:
			v.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

## Every path of the map. Ends always meet another path, a place or the bridge.
static func network() -> PathNetwork:
	var n := PathNetwork.new(Rect2(-72, -72, 208, 232))
	n.styles["mirante"] = PathStyle.preset("flagstone", {"stone_size": 0.5, "rotation": 25.0, "softness": 0.14, "irregularity": 0.2})
	n.styles["quiosque"] = PathStyle.preset("plaza", {"stone_size": 0.46, "rotation": 40.0})
	var put := func(id: String, points: Array, width: float, style: String, more: Dictionary = {}) -> void:
		var p := {"points": points, "width": width, "style": style, "seed": id.hash() % 1000}
		p.merge(more, true)
		n.put(id, p)
	var place := func(id: String, x: float, z: float, r: float, style: String) -> void:
		n.put(id, {"kind": "area", "points": [[x, z]], "radius": r, "style": style})
	# From the front gate to the city.
	put.call("estrada", [[0, 28.5], [-0.6, 36], [-3, 48], [-10, 62], [-18, 77], [-24, 92], [-31, 110], [-38, 130], [-50, 164]], 6.4, "road")
	place.call("largo_entrada", -0.5, 36.5, 5.2, "road")
	# House to bridge, along the front and from the east gate.
	put.call("frente", [[-1, 37], [8, 42.0], [18, 41.5], [27, 36], [33, 26], [37.4, 16.0]], 3.4, "flagstone")
	put.call("portao_leste", [[29.6, 1.75], [32.5, 2.4], [35.0, 7.0], [36.6, 15.5]], 2.8, "flagstone")
	place.call("ponte_oeste", 36.4, 16.2, 4.7, "flagstone")
	put.call("ponte_entrada_o", [[34.5, 16.6], [40.4, 15.3]], 7.0, "flagstone", {"wobble": 0.0})
	# West side: from the entrance to the west gate.
	put.call("oeste", [[-2, 38], [-16, 38.5], [-32, 34], [-43, 23], [-43, 9], [-37, 1.5], [-29.8, 0]], 2.6, "flagstone")
	# Lookout: down in three flights around the hill, then to the river and the east gate.
	var hill: Array = []
	for q: Array in [[150, 4.6], [150, 9.0], [125, 10.5], [95, 12.5], [65, 15.0], [35, 17.5], [10, 20.5]]:
		var a := deg_to_rad(float(q[0]))
		hill.append([-20.0 + cos(a) * float(q[1]), -46.0 + sin(a) * float(q[1])])
	put.call("mirante", hill, 2.2, "mirante", {"wobble": 0.04})
	place.call("topo_mirante", -20, -46, 5.4, "mirante")
	put.call("passeio", [hill[6], [5, -40.5], [12, -38.5], [20, -35], [29, -33.5], [38, -35], [44.6, -38.8]], 2.4, "flagstone")
	place.call("mirante_rio", 45.8, -39.6, 2.9, "flagstone")
	put.call("muro_leste", [[29, -33.5], [33.4, -27], [34.6, -12], [34.0, -2], [32.6, 2.6]], 2.4, "flagstone")
	# East side of the river: the office, all the way around it, and the falls.
	place.call("ponte_leste", 77.6, 7.8, 4.7, "flagstone")
	put.call("ponte_entrada_l", [[73.6, 8.7], [79.5, 7.4]], 7.0, "flagstone", {"wobble": 0.0})
	put.call("sede_frente", [[78, 8], [86, 10.0], [94, 14.0], [103, 15.6], [113, 14.6], [121, 8.5], [123.5, -5], [122.6, -20], [119.0, -31.0], [108, -34.4], [95, -33.6], [86.5, -31.5], [82, -22], [80, -10], [78.4, 6]], 3.2, "flagstone")
	put.call("sede_entrada", [[103, 1.8], [103, 15.6]], 3.8, "flagstone", {"wobble": 0.03})
	place.call("largo_sede", 103, 9.5, 5.2, "plaza")
	put.call("cachoeira", [[80.6, -14], [75, -26], [72.8, -38], [73.4, -50], [76, -58]], 1.7, "trail")
	place.call("mirante_queda", 76.2, -58.6, 2.8, "flagstone")
	# Lake: kiosk with its ring, and the pier joined to the road by a trail in the wood.
	put.call("lago", [[80, 9.5], [83.2, 17], [84, 24.8]], 2.4, "flagstone")
	var ring: Array = []
	for i in 8:
		ring.append([84.0 + cos(TAU * i / 8.0 - PI * 0.5) * 6.4, 31.5 + sin(TAU * i / 8.0 - PI * 0.5) * 6.4])
	put.call("volta_quiosque", ring, 1.8, "quiosque", {"closed": true})
	put.call("quiosque_entrada", [[84, 25], [84, 31]], 2.2, "quiosque")
	place.call("quiosque", 84, 31.5, 4.0, "quiosque")
	put.call("pier", [[75, 68.4], [74, 76], [63, 84.5], [46, 87], [28, 85], [10, 86], [-6, 84], [-19.5, 79]], 2.0, "trail")
	place.call("largo_pier", 75, 69.6, 2.6, "flagstone")
	n.update()
	return n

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
	land.net = network()
	for r in WorldLevels.get_building_footprints():
		land.cuts.append(Rect2(r.position + Vector2(42, -18), r.size) if r.position.x > 40.0 else r)
	land.cuts.append(Rect2(-9, -21.5, 18, 6))
	land.lots = [Rect2(-30.6, -24.6, 61.2, 55.0), Rect2(85.5, -29.0, 33.5, 32.0)] as Array[Rect2]
	land.pads = [[Vector2(103, 9.5), 5.2], [Vector2(-20, -46), 5.4], [Vector2(-0.5, 36.5), 5.2], [Vector2(84.0, 31.5), 4.0]]
	world.add_child(land)
	land.build()

	bridge(Vector3(57.0, 0.0, 12.0), 11.4)
	pavilion(at(Vector2(-20, -46), 0.05), 2.9)
	pavilion(at(land.KIOSK, 0.05), 2.7)
	pier()
	lilies()
	steps_and_rail("mirante")
	for q: Array in [["frente", 13.0], ["sede_frente", 14.0], ["estrada", 15.0], ["oeste", 15.0], ["muro_leste", 15.0], ["pier", 17.0]]:
		lamps(q[0], q[1])
	group(at(Vector2(103, 9.5)))
	tube(Vector3(0, 0.25, 0), 1.7, 1.6, 0.6, kerb, 16)
	var fl := OwnFoliage.instance("bushes/garden_hydrangea")
	fl.position.y = 0.4
	fl.scale = Vector3.ONE * 1.2
	root_at.add_child(fl)
	for q: Vector2 in [Vector2(46.8, -41.2), Vector2(76.6, -60.0), Vector2(-15.8, -45)]:
		prop("bench_garden.glb", at(q), 30.0)

	var env := (world.find_child("WorldEnvironment", true, false) as WorldEnvironment).environment
	env.fog_enabled = false
	(vp.get_parent() as SubViewportContainer).stretch = false
	trim_details()
	if not a.has("--loose"):
		var t := Time.get_ticks_msec()
		var before := world.find_children("*", "MeshInstance3D", true, false).filter(func(n: Node) -> bool: return n.is_visible_in_tree()).size()
		# Water and lamps keep their own nodes; everything else here never moves.
		StaticBatcher.batch(world, world, 14.0, func(n: Node) -> bool: return land.is_ancestor_of(n))
		print("batched ", before, " -> ", world.find_children("*", "MeshInstance3D", true, false).filter(func(n: Node) -> bool: return n.is_visible_in_tree()).size(), " in ", Time.get_ticks_msec() - t, " ms")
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
		if arg.begins_with("--bench"):
			await _bench(v, vp, a)
			quit()
			return
		if arg.begins_with("--probe="):
			await _probe(v, arg.trim_prefix("--probe="))


func _press(k: Key) -> void:
	for down: bool in [true, false]:
		var e := InputEventKey.new()
		e.keycode = k
		e.physical_keycode = k
		e.pressed = down
		Input.parse_input_event(e)


## --looks="name:x,z,distance,yaw,pitch;..." takes only these pictures.
func _probe(v: Node, dir: String) -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--maids="):
			v.crowd(int(arg.trim_prefix("--maids=")))
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--looks="):
			v.hud.visible = false
			for l in arg.trim_prefix("--looks=").split(";"):
				var n := l.split(":")[0]
				var f := l.split(":")[1].split_floats(",")
				v._goal = [Vector3(f[0], land.height(Vector2(f[0], f[1])) + 1.0, f[1]), f[2], f[3], f[4]]
				v._snap()
				await create_timer(0.9).timeout
				await RenderingServer.frame_post_draw
				root.get_texture().get_image().save_png(dir + "/look_" + n + ".png")
			quit()
			return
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


## Frame cost of every view: --bench, plus --bench-parts to hide one group at a time.
func _bench(v: Node, vp: SubViewport, a: PackedStringArray) -> void:
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	Engine.max_fps = 0
	vp.size = Vector2i(1920, 1080)
	RenderingServer.viewport_set_measure_render_time(vp.get_viewport_rid(), true)
	var tris := {}
	for n in vp.find_children("*", "GeometryInstance3D", true, false):
		if not n.is_visible_in_tree():
			continue
		var g := "terra" if land.is_ancestor_of(n) else "casa"
		var mesh: Mesh = n.mesh if n is MeshInstance3D else (n.multimesh.mesh if n is MultiMeshInstance3D and n.multimesh else null)
		if mesh == null:
			continue
		var k: int = 1 if n is MeshInstance3D else n.multimesh.instance_count
		var t := 0
		if mesh is ArrayMesh:
			for i in mesh.get_surface_count():
				t += maxi(mesh.surface_get_array_index_len(i), mesh.surface_get_array_len(i) if mesh.surface_get_array_index_len(i) == 0 else 0) / 3
		var key := g + "/" + (str(n.name) if g == "terra" else str(n.get_class()))
		if not tris.has(key):
			tris[key] = [0, 0, t]
		tris[key][0] += k
		tris[key][1] += k * t
	var keys := tris.keys()
	keys.sort_custom(func(x: String, y: String) -> bool: return tris[x][1] > tris[y][1])
	for k: String in keys.slice(0, 24):
		print("TRIS %-34s %7d x %6d = %10d" % [k, tris[k][0], tris[k][2], tris[k][1]])
	for arg in a:
		if arg.begins_with("--maids="):
			v.crowd(int(arg.trim_prefix("--maids=")))
			await create_timer(1.0).timeout
	for i in 7:
		await _measure(v, vp, "vista_%d" % (i + 1), i)
	if a.has("--bench-parts"):
		for i in [0, 3]:
			for part: String in ["grama", "arvores", "terreno", "pedras", "casa", "sombra", "msaa"]:
				var hidden: Array = []
				var sun := world.find_child("DirectionalLight3D", true, false) as DirectionalLight3D
				var aa := vp.msaa_3d
				if part == "sombra":
					sun.shadow_enabled = false
				elif part == "msaa":
					vp.msaa_3d = Viewport.MSAA_DISABLED
				for n in vp.find_children("*", "GeometryInstance3D", true, false):
					var in_land: bool = land.is_ancestor_of(n)
					var is_it := false
					if part == "casa":
						is_it = not in_land
					elif in_land and n is MultiMeshInstance3D:
						var kind := _kind(n)
						is_it = kind == part
					elif in_land and part == "terreno":
						is_it = true
					if is_it and n.visible:
						n.visible = false
						hidden.append(n)
				await _measure(v, vp, "  %d sem %s" % [i + 1, part], i)
				for n in hidden:
					n.visible = true
				sun.shadow_enabled = true
				vp.msaa_3d = aa


func _kind(n: MultiMeshInstance3D) -> String:
	var m := n.material_override as ShaderMaterial
	if m == null:
		return "arvores"
	return "grama" if m.shader.resource_path.contains("grass") else "pedras"


func _measure(v: Node, vp: SubViewport, tag: String, i: int) -> void:
	v.go(i)
	v._snap()
	for k in 25:
		await process_frame
	var gpu := 0.0
	var cpu := 0.0
	var t0 := Time.get_ticks_usec()
	var n := 90
	for k in n:
		await process_frame
		gpu += RenderingServer.viewport_get_measured_render_time_gpu(vp.get_viewport_rid())
		cpu += RenderingServer.viewport_get_measured_render_time_cpu(vp.get_viewport_rid())
	var ms := (Time.get_ticks_usec() - t0) / 1000.0 / n
	var info := func(t: int, w: int) -> int: return RenderingServer.viewport_get_render_info(vp.get_viewport_rid(), t, w)
	print("BENCH %-18s %6.2f ms %5.0f fps  gpu %6.2f  cpu %5.2f  tri %5.1fM + sombra %5.1fM  draws %5d + %5d" % [tag, ms, 1000.0 / ms, gpu / n, cpu / n,
		info.call(RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME) / 1e6,
		info.call(RenderingServer.VIEWPORT_RENDER_INFO_TYPE_SHADOW, RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME) / 1e6,
		info.call(RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME),
		info.call(RenderingServer.VIEWPORT_RENDER_INFO_TYPE_SHADOW, RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME)])
