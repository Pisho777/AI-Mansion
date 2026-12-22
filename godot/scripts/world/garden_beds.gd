class_name GardenBeds
extends RefCounted

## VIS-EXT-01: planted flower beds. Rows and drifts of our own flowers (OwnFoliage)
## over dark soil, edged with round stones. No collision: people can step through.

const SOIL := preload("res://shaders/garden_soil.gdshader")
const SPACING := 0.27


static func soil_material(r: Rect2, fade: float = 0.0) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = SOIL
	m.set_shader_parameter("rect", Vector4(r.get_center().x, r.get_center().y, r.size.x * 0.5, r.size.y * 0.5))
	m.set_shader_parameter("fade", fade)
	return m


static func _rng(at: Vector3) -> RandomNumberGenerator:
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(Vector2i(roundi(at.x * 10.0), roundi(at.z * 10.0)))
	return rng


static func _plant_all(parent: Node3D, node_name: String, places: Dictionary) -> void:
	for kind: String in places:
		OwnFoliage.scatter(parent, "%s_%s" % [node_name, kind], OwnFoliage.plant(kind), places[kind])


static func _put(places: Dictionary, kind: String, at: Vector3, size: float, rng: RandomNumberGenerator) -> void:
	if not places.has(kind):
		var empty: Array[Transform3D] = []
		places[kind] = empty
	var b := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * size * rng.randf_range(0.88, 1.14))
	(places[kind] as Array[Transform3D]).append(Transform3D(b, at))


## The two beds of a parterre, inside its hedges: a stone walk between the openings, a
## hydrangea in the middle of each half and rings of flowers out to a lavender border.
static func parterre(parent: Node3D, tag: String, r: Rect2, mats: MansionMaterials) -> void:
	var holder := Node3D.new()
	holder.name = "Beds_" + tag
	parent.add_child(holder)
	var walk := MeshInstance3D.new()
	walk.name = "Walk"
	var bm := BoxMesh.new()
	bm.size = Vector3(1.2, 0.08, r.size.y + 0.96)
	walk.mesh = bm
	walk.position = Vector3(r.get_center().x, 0.012, r.get_center().y)
	walk.material_override = mats.cobble()
	walk.set_meta(GroundCoverMask.TAG, "path")
	holder.add_child(walk)
	var stones: Array[Transform3D] = []
	var places := {}
	var rng := _rng(Vector3(r.position.x, 0.0, r.position.y))
	var half := r.size.x * 0.5 - 0.6
	for side in 2:
		var bed := Rect2(r.position.x + (0.0 if side == 0 else half + 1.2), r.position.y, half, r.size.y)
		var c := bed.get_center()
		var inner_x := bed.end.x if side == 0 else bed.position.x
		var bush := NatureProps.spawn(holder, "bushes/garden_hydrangea", Vector3(c.x, 0.03, c.y), 70.0 * side, 0.62)
		bush.name = "%s_Hydrangea%d" % [tag, side]
		var z := bed.position.y + 0.10
		while z < bed.end.y - 0.06:
			_stone(stones, Vector3(inner_x, 0.03, z), true, rng)
			z += 0.215
		var nx := int(bed.size.x / SPACING)
		var nz := int(bed.size.y / SPACING)
		for iz in nz:
			for ix in nx:
				var p := bed.position + Vector2((float(ix) + 0.5 + (0.25 if iz % 2 else -0.25)) * bed.size.x / nx, (float(iz) + 0.5) * bed.size.y / nz)
				p += Vector2(rng.randf_range(-0.05, 0.05), rng.randf_range(-0.05, 0.05))
				var edge := minf(minf(p.x - bed.position.x, bed.end.x - p.x), minf(p.y - bed.position.y, bed.end.y - p.y))
				var ring := (p - c).length()
				if edge < 0.08 or ring < 0.50:
					continue
				var kind := "lavender"
				if absf(p.x - inner_x) < 0.55:
					kind = "violet"
				elif ring < 0.90:
					kind = "tulip_white"
				elif ring < 1.32:
					kind = "tulip_rose"
				elif ring < 1.68:
					kind = "daisy"
				elif edge > 0.62:
					kind = "rose" if (ix + iz) % 2 == 0 else "leaves"
				_put(places, kind, Vector3(p.x, 0.028, p.y), 1.12, rng)
	OwnFoliage.scatter(holder, tag + "_Stones", stone_mesh(), stones)
	_plant_all(holder, tag, places)


## Free-standing border: stones around a mound of soil, tall flowers at the back (-Z).
static func border(parent: Node3D, node_name: String, pos: Vector3, size: Vector2, _mats: MansionMaterials) -> Node3D:
	var g := Node3D.new()
	g.name = node_name
	g.position = pos
	parent.add_child(g)
	var rng := _rng(pos)
	var mound := MeshInstance3D.new()
	mound.name = "Soil"
	mound.mesh = _mound(size)
	mound.material_override = soil_material(Rect2(Vector2(pos.x, pos.z) - size * 0.5, size))
	g.add_child(mound)
	var stones: Array[Transform3D] = []
	var x := -size.x * 0.5
	while x <= size.x * 0.5 + 0.01:
		_stone(stones, Vector3(x, 0.0, size.y * 0.5), false, rng)
		_stone(stones, Vector3(x, 0.0, -size.y * 0.5), false, rng)
		x += size.x / roundf(size.x / 0.215)
	var z := -size.y * 0.5 + 0.2
	while z < size.y * 0.5 - 0.1:
		_stone(stones, Vector3(-size.x * 0.5, 0.0, z), true, rng)
		_stone(stones, Vector3(size.x * 0.5, 0.0, z), true, rng)
		z += 0.2
	OwnFoliage.scatter(g, "Stones", stone_mesh(), stones)
	var rows := [["lavender", "lily"], ["tulip_rose", "tulip_white"], ["rose", "rose"], ["violet", "daisy"]]
	var places := {}
	for row in rows.size():
		var pz := lerpf(-size.y * 0.5 + 0.17, size.y * 0.5 - 0.15, float(row) / float(rows.size() - 1))
		var n := int((size.x - 0.2) / (0.23 if row != 2 else 0.32))
		for i in n:
			var px := lerpf(-size.x * 0.5 + 0.17, size.x * 0.5 - 0.17, (float(i) + 0.5) / float(n)) + rng.randf_range(-0.03, 0.03)
			# Drifts of about 80 cm of each colour, not a checkerboard.
			var kind: String = rows[row][0 if sin((px + pos.x) * 3.6 + float(row) * 1.3) > -0.1 else 1]
			_put(places, kind, Vector3(px, _mound_height(px, pz, size), pz), 1.0 if row < 3 else 1.1, rng)
	_plant_all(g, "Row", places)
	return g


static func _mound_height(x: float, z: float, size: Vector2) -> float:
	var u := absf(x) / (size.x * 0.5)
	var w := absf(z) / (size.y * 0.5)
	return 0.05 + 0.09 * (1.0 - pow(u, 6.0)) * (1.0 - pow(w, 3.0))


static func _mound(size: Vector2) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var nx := 20
	var nz := 8
	for iz in nz + 1:
		for ix in nx + 1:
			var x := (float(ix) / nx - 0.5) * size.x
			var z := (float(iz) / nz - 0.5) * size.y
			st.add_vertex(Vector3(x, _mound_height(x, z, size), z))
	for iz in nz:
		for ix in nx:
			var a := iz * (nx + 1) + ix
			for k in [a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1]:
				st.add_index(k)
	st.generate_normals()
	return st.commit()


static func _stone(out: Array[Transform3D], at: Vector3, along_z: bool, rng: RandomNumberGenerator) -> void:
	var b := Basis(Vector3.UP, (PI * 0.5 if along_z else 0.0) + rng.randf_range(-0.16, 0.16) + PI * float(rng.randi() % 2))
	b = b.scaled(Vector3.ONE * rng.randf_range(0.9, 1.12))
	out.append(Transform3D(b, at + Vector3(0.0, rng.randf_range(-0.012, 0.012), 0.0)))


static var _stone_cache: ArrayMesh


## Rounded edging stone, about 23 x 14 x 13 cm.
static func stone_mesh() -> ArrayMesh:
	if _stone_cache == null:
		var b := OwnFoliage.Brush.new()
		b.core(Vector3(0.0, 0.05, 0.0), Vector3(0.123, 0.088, 0.075), Color(0.66, 0.62, 0.56), 7, 12)
		for i in b.v.size():
			var p := b.v[i] - Vector3(0.0, 0.05, 0.0)
			# Squarer than an egg, and never perfectly regular.
			var k := 1.0 + 0.16 * absf(p.x / 0.123) * absf(p.y / 0.088) + 0.05 * sin(p.x * 60.0 + p.z * 45.0)
			b.v[i] = p * k + Vector3(0.0, 0.05, 0.0)
		_stone_cache = ArrayMesh.new()
		_stone_cache.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, b.arrays())
		_stone_cache.surface_set_material(0, OwnFoliage.material("hedge", 1.0, 0.0))
	return _stone_cache


## Petals on the grass under a cherry tree.
static func fallen_petals(parent: Node3D, at: Vector3, radius: float) -> void:
	var b := OwnFoliage.Brush.new()
	b.rng.seed = hash(at)
	for _i in 420:
		var a := b.rng.randf() * TAU
		var r := radius * sqrt(b.rng.randf()) * b.rng.randf_range(0.6, 1.15)
		var p := Vector3(cos(a) * r, b.rng.randf_range(0.03, 0.17), sin(a) * r)
		var axis := Vector3(cos(a * 7.0), b.rng.randf_range(-0.25, 0.25), sin(a * 7.0)).normalized()
		var tone := b.rng.randf()
		var col := (OwnFoliage.CHERRY[1] as Color).lerp(OwnFoliage.CHERRY[2], tone)
		b.leaf(p, axis, Vector3.UP, 0.060, 0.050, col, OwnFoliage.CHERRY[2], Vector3.UP, 1.0, 0.1)
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, b.arrays())
	m.surface_set_material(0, OwnFoliage.material("hedge", 1.0, 0.0))
	var mi := MeshInstance3D.new()
	mi.name = "FallenPetals"
	mi.mesh = m
	mi.position = at
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.set_meta(GroundCoverMask.TAG, "ignore")
	parent.add_child(mi)
