class_name WorldPlaces
extends Node3D

## What people built on the main map (WORLD-MAP-01): the bridge over the river, the pavilions
## of the lookout and of the lake, the pier, the steps and railings of the hill and the lamps.
## Each one brings what a body meets (`body`) and where somebody may walk (`floors`).

var land: WorldLand
var floors := PackedVector3Array() # triangles for the navigation mesh
var root_at: Node3D # parent of new pieces

var cobble: Material
var kerb: Material
var wood: StandardMaterial3D
var dark_wood: StandardMaterial3D
var roof: StandardMaterial3D
var gold: StandardMaterial3D

var _roofs: Array = [] # [node, centre, radius] of each pavilion
var _solid := PackedVector3Array() # triangles that stop or carry a body
var _body := StaticBody3D.new()


func build(p_land: WorldLand, mats: MansionMaterials) -> void:
	name = "WorldPlaces"
	land = p_land
	cobble = mats.cobble()
	kerb = mats.finish("kerb_stone")
	wood = _flat_mat(Color(0.52, 0.33, 0.19))
	dark_wood = _flat_mat(Color(0.30, 0.18, 0.11))
	roof = _flat_mat(Color(0.47, 0.27, 0.16))
	gold = _flat_mat(Color(0.95, 0.72, 0.28), 0.4)
	_body.name = "PlacesBody"
	add_child(_body)
	_path_floors()
	bridge(Vector3(WorldMapLayout.BRIDGE.x, 0.0, WorldMapLayout.BRIDGE.y), WorldMapLayout.BRIDGE_YAW)
	pavilion(at(WorldMapLayout.HILL, 0.05), 2.9, 300.0)
	pavilion(at(WorldMapLayout.KIOSK, 0.05), 2.7, 180.0)
	pier()
	lilies()
	steps_and_rail("mirante")
	fountain_bed()
	var spots: Array[Vector3] = []
	for q: Array in [["frente", 13.0], ["sede_frente", 14.0], ["estrada", 15.0], ["oeste", 15.0], ["muro_leste", 15.0], ["passeio", 18.0], ["lago", 9.0], ["pier", 17.0]]:
		_lamp_spots(q[0], q[1], spots)
	_lamps(spots)
	WorldLand.add_faces(_body, _solid)


## The roof over whoever is being played fades, like the houses do.
func uncover(who: Vector3, delta: float) -> void:
	for r: Array in _roofs:
		var c: Vector3 = r[1]
		var under := absf(who.y - c.y) < 3.0 and Vector2(who.x - c.x, who.z - c.z).length() < float(r[2]) + 1.0
		for n: GeometryInstance3D in (r[0] as Node3D).get_children():
			n.transparency = move_toward(n.transparency, 0.88 if under else 0.0, delta * 3.0)


func at(p: Vector2, up := 0.0) -> Vector3:
	return Vector3(p.x, land.height(p) + up, p.y)


# --- Floors and walls ------------------------------------------------------------------------

func _strip(to: PackedVector3Array, a: Vector3, b: Vector3, c: Vector3, d: Vector3) -> void:
	to.append_array([a, b, c, a, c, d])


func _floor(a: Vector3, b: Vector3, c: Vector3, d: Vector3) -> void:
	_strip(floors, a, b, c, d)


func _disc(to: PackedVector3Array, c: Vector3, r: float) -> void:
	for i in 20:
		var a := TAU * i / 20.0
		var b := TAU * (i + 1) / 20.0
		to.append_array([c, c + Vector3(cos(a), 0, sin(a)) * r, c + Vector3(cos(b), 0, sin(b)) * r])


## Every path and square of the network, as wide as it is painted.
func _path_floors() -> void:
	var net := land.maker.net
	for id: String in net.paths:
		var p: Dictionary = net.paths[id]
		if p["kind"] != "path":
			var q: Array = p["points"][0]
			_disc(floors, at(Vector2(q[0], q[1])), float(p["radius"]))
			continue
		var g: PathGrade = land.maker.grades[id]
		for i in range(1, g.line.size()):
			if not (WorldMapLayout.is_walkable_area(g.line[i]) and WorldMapLayout.is_walkable_area(g.line[i - 1])):
				continue
			var ends: Array[Vector3] = []
			for k: int in [i - 1, i]:
				var side := g._side(k) * g.half
				for z: Vector2 in [g.line[k] - side, g.line[k] + side]:
					ends.append(Vector3(z.x, g.level[k] if g.on_steps(k) else land.height(z), z.y))
			_floor(ends[0], ends[1], ends[3], ends[2])


func _box_shape(c: Transform3D, size: Vector3) -> void:
	var b := BoxShape3D.new()
	b.size = size
	var o := _body.create_shape_owner(_body)
	_body.shape_owner_set_transform(o, c)
	_body.shape_owner_add_shape(o, b)


func _post_shape(c: Vector3, r: float, h: float) -> void:
	var b := CylinderShape3D.new()
	b.radius = r
	b.height = h
	var o := _body.create_shape_owner(_body)
	_body.shape_owner_set_transform(o, Transform3D(Basis.IDENTITY, c))
	_body.shape_owner_add_shape(o, b)


# --- Pieces ----------------------------------------------------------------------------------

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


func group(p: Vector3, yaw := 0.0) -> void:
	root_at = Node3D.new()
	root_at.position = p
	root_at.rotation_degrees.y = yaw
	add_child(root_at)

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
func pavilion(p: Vector3, r: float, door: float) -> void:
	group(p, door - 22.5)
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
	join()
	group(p, door - 22.5)
	_roofs.append([root_at, p, r])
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
	group(p, door - 22.5)
	# Two steps up to the opening.
	var way := Vector3(sin(PI / 8.0), 0, cos(PI / 8.0))
	for i in 2:
		box(way * (r + 1.05 + 0.38 * (1 - i)) + Vector3(0, 0.09 + 0.10 * i, 0), Vector3(1.9, 0.18 + 0.20 * i, 0.42), kerb, Vector3(0, PI / 8.0, 0))
	join()
	# Floor, posts and railing for a body, and the way in for the maids.
	var turn := Basis(Vector3.UP, deg_to_rad(door))
	var out := turn * Vector3(0, 0, 1)
	var across := turn * Vector3(1, 0, 0)
	var top := p + Vector3(0, 0.67, 0)
	_disc(_solid, top, r + 0.35)
	_disc(floors, top, r - 0.05)
	var foot := p + out * (r + 1.75)
	foot.y = land.height(Vector2(foot.x, foot.z))
	var head := top + out * (r - 0.2)
	for to: PackedVector3Array in [_solid, floors]:
		var w := 0.95
		to.append_array([foot - across * w, foot + across * w, head + across * w, foot - across * w, head + across * w, head - across * w])
	for i in 8:
		var a := TAU * i / 8.0
		_post_shape(root_at.transform * (Vector3(sin(a), 0, cos(a)) * r + Vector3(0, 2.0, 0)), 0.16, 2.8)
		if i != 0:
			var b := TAU * (i + 0.5) / 8.0
			_box_shape(root_at.transform * Transform3D(Basis(Vector3.UP, b), Vector3(sin(b), 0, cos(b)) * r * cos(PI / 8.0) + Vector3(0, 0.9, 0)), Vector3(2.0 * r * sin(PI / 8.0), 1.8, 0.14))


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
	# The deck carries people; parapets and towers keep them on it.
	var place := root_at.transform
	for i in 32:
		var a := lerpf(-hl, hl, i / 32.0)
		var b := lerpf(-hl, hl, (i + 1) / 32.0)
		var ya: float = rise.call(a) + 0.04
		var yb: float = rise.call(b) + 0.04
		var wide := hw - 0.1
		_strip(_solid, place * Vector3(a, ya, -wide), place * Vector3(b, yb, -wide), place * Vector3(b, yb, wide), place * Vector3(a, ya, wide))
		wide = hw - 1.0
		_floor(place * Vector3(a, ya, -wide), place * Vector3(b, yb, -wide), place * Vector3(b, yb, wide), place * Vector3(a, ya, wide))
		for side: float in [-1.0, 1.0]:
			var z := side * (hw - 0.36)
			_strip(_solid, place * Vector3(a, ya - 0.3, z), place * Vector3(b, yb - 0.3, z), place * Vector3(b, yb + 1.7, z), place * Vector3(a, ya + 1.7, z))
			z = side * (hw + 0.1)
			_strip(_solid, place * Vector3(a, -1.5, z), place * Vector3(b, -1.5, z), place * Vector3(b, yb + 1.2, z), place * Vector3(a, ya + 1.2, z))
	for side: float in [-1.0, 1.0]:
		for x: float in [-9.4, 9.4]:
			_box_shape(Transform3D(place.basis.orthonormalized(), place * Vector3(x, rise.call(x) + 1.5, side * (hw + 0.05))), Vector3(2.0, 4.6, 2.0))
		for x: float in [-hl, hl]:
			_box_shape(Transform3D(place.basis.orthonormalized(), place * Vector3(x, 0.6, side * (hw - 0.1))), Vector3(1.4, 3.4, 1.4))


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
	var y := 0.185
	var deck := Rect2(73.2, 53.8, 3.6, 15.7)
	var ends := [Vector3(deck.position.x, y, deck.position.y), Vector3(deck.end.x, y, deck.position.y), Vector3(deck.end.x, y, deck.end.y), Vector3(deck.position.x, y, deck.end.y)]
	_strip(_solid, ends[0], ends[1], ends[2], ends[3])
	_floor(ends[0], ends[1], ends[2] + Vector3(0, 0, 0.5), ends[3] + Vector3(0, 0, 0.5))
	# Down to the ground at the shore, and an invisible edge at the water.
	var shore := land.height(Vector2(75.0, deck.end.y + 0.7))
	_strip(_solid, ends[3], ends[2], Vector3(deck.end.x, shore, deck.end.y + 0.7), Vector3(deck.position.x, shore, deck.end.y + 0.7))
	var up := Vector3(0, 1.9, 0)
	for e: Array in [[ends[0], ends[1]], [ends[0], ends[3]], [ends[1], ends[2]]]:
		_strip(_solid, e[0], e[1], e[1] + up, e[0] + up)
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
			if land.data.grid(land.data.past, p) > -0.6:
				continue
			var r := rng.randf_range(0.35, 0.72)
			tube(Vector3(p.x, -0.60 + i * 0.002, p.y), r, r, 0.03, pad if i % 2 else pad2, 14)
			if i % 4 == 0:
				tube(Vector3(p.x, -0.46, p.y), 0.10, 0.30, 0.24, pink, 7)
	join()


## Real steps where the path is steep, and a railing that opens at every junction.
func steps_and_rail(id: String) -> void:
	group(Vector3.ZERO)
	var g: PathGrade = land.maker.grades[id]
	var steps := MeshInstance3D.new()
	steps.name = "Degraus_" + id
	steps.mesh = g.steps_mesh(kerb, cobble)
	add_child(steps)
	var clear := func(p: Vector2) -> float: return land.maker.net.clearance(p, [id])
	for side: float in [-1.0, 1.0]:
		for run: PackedVector3Array in g.rail_runs(side, clear, 0.50):
			for i in run.size():
				box(run[i] + Vector3(0, 0.25, 0), Vector3(0.18, 1.65, 0.18), dark_wood)
				if i > 0:
					_strip(_solid, run[i - 1] - Vector3(0, 0.6, 0), run[i] - Vector3(0, 0.6, 0), run[i] + Vector3(0, 1.3, 0), run[i - 1] + Vector3(0, 1.3, 0))
					for y: float in [0.5, 0.92]:
						var p := run[i - 1] + Vector3(0, y, 0)
						var q := run[i] + Vector3(0, y, 0)
						var rail := box((p + q) * 0.5, Vector3(0.09, 0.11, p.distance_to(q)), wood)
						rail.look_at_from_position((p + q) * 0.5, q, Vector3.UP)
	join()
	# A slope under the feet, level with the middle of each tread.
	for f in g.flights:
		for i in range(maxi(f.x - 1, 0), mini(f.y + 1, g.line.size() - 1)):
			var a := g._side(i) * (g.half + 0.3)
			var b := g._side(i + 1) * (g.half + 0.3)
			var p := g.line[i]
			var q := g.line[i + 1]
			_strip(_solid, Vector3(p.x - a.x, g.level[i], p.y - a.y), Vector3(p.x + a.x, g.level[i], p.y + a.y), Vector3(q.x + b.x, g.level[i + 1], q.y + b.y), Vector3(q.x - b.x, g.level[i + 1], q.y - b.y))


## Flower bed in the middle of the square of the office.
func fountain_bed() -> void:
	group(at(Vector2(103, 9.5)))
	tube(Vector3(0, 0.25, 0), 1.7, 1.6, 0.6, kerb, 16)
	var fl := OwnFoliage.instance("bushes/garden_hydrangea")
	fl.position.y = 0.4
	fl.scale = Vector3.ONE * 1.2
	root_at.add_child(fl)
	_post_shape(at(Vector2(103, 9.5), 0.6), 1.7, 1.4)


func _lamp_spots(id: String, every: float, out: Array[Vector3]) -> void:
	var line: PackedVector2Array = land.maker.net.line(id)
	var run := every * 0.5
	var side := 1.0
	for i in range(1, line.size() - 1):
		run += line[i].distance_to(line[i - 1])
		if run >= every:
			var d := (line[i + 1] - line[i - 1]).normalized()
			var p := line[i] + Vector2(-d.y, d.x) * side * (float(land.maker.net.paths[id]["width"]) * 0.5 + 0.8)
			# Never on another path, nor in the river.
			if land.maker.net.clearance(p) < 0.4 or land.data.grid(land.data.past, p) < 0.5 or WorldMapLayout.in_yard(p, 0.4) or not WorldMapLayout.is_walkable_area(p) or p.distance_to(WorldMapLayout.BRIDGE) < 22.0 and absf((p - WorldMapLayout.BRIDGE).dot(Vector2(0.198, 0.98))) < 5.5:
				continue
			run = 0.0
			out.append(at(p))
			side = -side


func _lamps(spots: Array[Vector3]) -> void:
	var places: Array[Transform3D] = []
	for p in spots:
		places.append(Transform3D(Basis.IDENTITY, p))
		_post_shape(p + Vector3(0, 1.2, 0), 0.2, 2.4)
		var glow := OmniLight3D.new()
		glow.name = "Streetlamp_%d_%d" % [int(p.x), int(p.z)]
		glow.position = p + Vector3(0, 2.2, 0)
		glow.light_color = Color(1.0, 0.80, 0.46)
		glow.light_energy = 1.35
		glow.omni_range = 7.5
		glow.omni_attenuation = 1.4
		glow.distance_fade_enabled = true
		glow.distance_fade_begin = 70.0
		glow.distance_fade_length = 15.0
		glow.set_meta("base_energy", 1.35)
		glow.set_meta("night_lamp", true)
		glow.add_to_group("dynamic_lights")
		add_child(glow)
	var scene := (load("res://assets/models/streetlamp.glb") as PackedScene).instantiate() as Node3D
	var by := {}
	for n: MeshInstance3D in scene.find_children("*", "MeshInstance3D", true, false):
		var xf := n.transform
		var up := n.get_parent() as Node3D
		while up != null:
			xf = up.transform * xf
			up = up.get_parent() as Node3D
		for s in n.mesh.get_surface_count():
			var m := n.get_active_material(s)
			if not by.has(m):
				by[m] = SurfaceTool.new()
				by[m].begin(Mesh.PRIMITIVE_TRIANGLES)
			by[m].append_from(n.mesh, s, xf)
	var mesh := ArrayMesh.new()
	for m: Material in by:
		by[m].commit(mesh)
		mesh.surface_set_material(mesh.get_surface_count() - 1, m)
	scene.free()
	land.field.add("lamp", [[mesh, 0.0]], places, {"cell": 40.0, "shadow": mesh, "shadow_from": 14.0})
