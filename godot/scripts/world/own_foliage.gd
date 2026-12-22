class_name OwnFoliage
extends RefCounted

## VIS-EXT-01: our own trees, bushes, flowers and hedge foliage, all built by code.
##
## Each leaf and petal is two triangles. A crown is a set of overlapping lobes covered
## with leaves, over a dark core that closes the gaps, and the normals follow the lobes
## so the crown is lit as one soft volume. Meshes are built once per kind and shared.
##
## Names that start with "trees/", "bushes/" or "flowers/" follow the scale of the
## nature pack (trees about 7 m, planted at 0.5 to 0.65); plant() meshes are life size.

const SHADER := preload("res://shaders/own_foliage.gdshader")
const TREE_SHADER := preload("res://shaders/own_tree.gdshader")

const OAK := [Color(0.13, 0.29, 0.13), Color(0.30, 0.52, 0.18), Color(0.60, 0.76, 0.28)]
const LINDEN := [Color(0.12, 0.31, 0.18), Color(0.27, 0.53, 0.24), Color(0.52, 0.75, 0.33)]
const CHERRY := [Color(0.72, 0.36, 0.50), Color(0.94, 0.62, 0.74), Color(1.0, 0.88, 0.92)]
const SHRUB := [Color(0.10, 0.26, 0.13), Color(0.22, 0.44, 0.18), Color(0.42, 0.63, 0.26)]
const HEDGE := [Color(0.09, 0.23, 0.11), Color(0.20, 0.42, 0.16), Color(0.43, 0.64, 0.24)]
const BARK := [Color(0.24, 0.16, 0.12), Color(0.45, 0.32, 0.23)]
const CHERRY_BARK := [Color(0.22, 0.14, 0.14), Color(0.42, 0.28, 0.26)]

## lobes: [centre, radii]. trunk: points with radius. leaf: length, width, per m2.
const TREES := {
	"trees/garden_oak_1": {
		"palette": OAK, "bark": BARK, "leaf": Vector3(0.40, 0.25, 24.0), "seed": 11,
		"trunk": [[Vector3(0, -0.2, 0), 0.40], [Vector3(0.05, 1.0, 0.03), 0.27], [Vector3(-0.08, 2.2, 0.06), 0.23], [Vector3(0.05, 3.6, 0), 0.15]],
		"lobes": [[Vector3(0, 5.2, 0), Vector3(1.75, 1.45, 1.75)], [Vector3(1.45, 4.3, 0.3), Vector3(1.25, 1.0, 1.25)], [Vector3(-1.35, 4.4, 0.55), Vector3(1.3, 1.05, 1.25)], [Vector3(0.1, 4.2, -1.45), Vector3(1.3, 1.0, 1.2)], [Vector3(0.25, 4.05, 1.5), Vector3(1.2, 0.95, 1.1)]],
	},
	"trees/garden_oak_2": {
		"palette": OAK, "bark": BARK, "leaf": Vector3(0.40, 0.25, 24.0), "seed": 23,
		"trunk": [[Vector3(0, -0.2, 0), 0.36], [Vector3(-0.12, 1.1, 0), 0.25], [Vector3(0.14, 2.4, -0.1), 0.20], [Vector3(0.05, 3.8, 0), 0.13]],
		"lobes": [[Vector3(-0.45, 5.6, 0.1), Vector3(1.45, 1.25, 1.45)], [Vector3(0.95, 4.9, -0.35), Vector3(1.35, 1.1, 1.3)], [Vector3(-1.3, 4.3, -0.4), Vector3(1.1, 0.85, 1.1)], [Vector3(0.3, 4.1, 1.15), Vector3(1.25, 0.9, 1.1)], [Vector3(1.55, 3.7, 0.65), Vector3(0.85, 0.65, 0.85)]],
	},
	"trees/garden_linden": {
		"palette": LINDEN, "bark": BARK, "leaf": Vector3(0.36, 0.26, 26.0), "seed": 37,
		"trunk": [[Vector3(0, -0.2, 0), 0.32], [Vector3(0.03, 1.2, 0), 0.22], [Vector3(0, 2.6, 0.05), 0.18], [Vector3(0, 4.6, 0), 0.10]],
		"lobes": [[Vector3(0, 6.1, 0), Vector3(1.1, 1.25, 1.1)], [Vector3(0.35, 4.9, 0.25), Vector3(1.45, 1.2, 1.4)], [Vector3(-0.55, 4.5, -0.3), Vector3(1.35, 1.1, 1.35)], [Vector3(0.1, 3.6, 0.1), Vector3(1.5, 0.85, 1.5)]],
	},
	"trees/blossom_cherry": {
		"palette": CHERRY, "bark": CHERRY_BARK, "leaf": Vector3(0.205, 0.175, 88.0), "seed": 41, "petals": true,
		"trunk": [[Vector3(0, -0.2, 0), 0.34], [Vector3(0.22, 0.8, 0.05), 0.24], [Vector3(-0.05, 1.7, 0.1), 0.20], [Vector3(0.1, 2.9, 0), 0.12]],
		"lobes": [[Vector3(0.1, 5.0, 0.05), Vector3(1.5, 1.05, 1.5)], [Vector3(1.7, 4.15, 0.45), Vector3(1.25, 0.8, 1.2)], [Vector3(-1.65, 4.3, 0.35), Vector3(1.25, 0.85, 1.2)], [Vector3(-0.35, 4.1, -1.6), Vector3(1.3, 0.8, 1.15)], [Vector3(0.35, 3.75, 1.65), Vector3(1.2, 0.75, 1.1)], [Vector3(1.25, 3.5, -1.2), Vector3(0.85, 0.55, 0.85)]],
	},
}

const ROSE := [Color(0.62, 0.08, 0.16), Color(0.86, 0.20, 0.27)]
const PINK := [Color(0.86, 0.40, 0.56), Color(0.99, 0.72, 0.80)]
const BLUE := [Color(0.38, 0.42, 0.82), Color(0.70, 0.74, 0.98)]
const WHITE := [Color(0.86, 0.86, 0.82), Color(1.0, 0.99, 0.95)]
const GOLD := [Color(0.90, 0.58, 0.12), Color(1.0, 0.83, 0.32)]
const PURPLE := [Color(0.42, 0.28, 0.68), Color(0.68, 0.54, 0.90)]

static var _meshes: Dictionary = {}
static var _mats: Dictionary = {}


## Triangle soup with the attributes of own_foliage.gdshader.
class Brush:
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var c := PackedColorArray()
	var idx := PackedInt32Array()
	var rng := RandomNumberGenerator.new()

	## A folded leaf from `base` along `axis`. `face` is where its upper side looks,
	## `soft` the crown normal used for the light.
	func leaf(base: Vector3, axis: Vector3, face: Vector3, length: float, width: float, col: Color, tip: Color, soft: Vector3, light: float = 1.0, fold: float = 0.22) -> void:
		var side := axis.cross(face).normalized() * (width * 0.5)
		var up := side.cross(axis).normalized()
		var mid := base + axis * (length * 0.48) + up * (width * fold)
		var at := v.size()
		v.append(base)
		v.append(mid - side)
		v.append(mid + side)
		v.append(base + axis * length)
		var dark := Color(col.r, col.g, col.b, light * 0.82)
		var body := Color(col.r, col.g, col.b, light)
		c.append(dark)
		c.append(body)
		c.append(body)
		c.append(Color(tip.r, tip.g, tip.b, light))
		for _i in 4:
			n.append(soft)
		for k in [0, 1, 3, 0, 3, 2]:
			idx.append(at + k)

	## Closed dark lobe under the leaves.
	func core(centre: Vector3, radii: Vector3, col: Color, rings: int = 5, segs: int = 9) -> void:
		var at := v.size()
		for r in rings + 1:
			var phi := PI * float(r) / float(rings)
			for s in segs + 1:
				var th := TAU * float(s) / float(segs)
				var d := Vector3(sin(phi) * cos(th), cos(phi), sin(phi) * sin(th))
				v.append(centre + d * radii)
				n.append(d)
				c.append(Color(col.r, col.g, col.b, lerpf(0.55, 0.95, d.y * 0.5 + 0.5)))
		for r in rings:
			for s in segs:
				var a := at + r * (segs + 1) + s
				var b := a + segs + 1
				for k in [a, a + 1, b, a + 1, b + 1, b]:
					idx.append(k)

	## Tapered tube along [[point, radius], ...].
	func tube(path: Array, dark: Color, lit: Color, sides: int = 7) -> void:
		var at := v.size()
		for i in path.size():
			var p: Vector3 = path[i][0]
			var r: float = path[i][1]
			var nxt: Vector3 = path[mini(i + 1, path.size() - 1)][0]
			var prv: Vector3 = path[maxi(i - 1, 0)][0]
			var dir := (nxt - prv).normalized()
			var u := dir.cross(Vector3.RIGHT if absf(dir.x) < 0.8 else Vector3.BACK).normalized()
			var w := dir.cross(u)
			for s in sides + 1:
				var th := TAU * float(s % sides) / float(sides)
				var d := u * cos(th) + w * sin(th)
				var bump := 1.0 + 0.10 * sin(float(s % sides) * 2.4 + float(i))
				v.append(p + d * r * bump)
				n.append(d)
				var k := dark.lerp(lit, 0.35 + 0.45 * (0.5 + 0.5 * sin(float(s % sides) * 2.9 + float(i) * 1.7)))
				c.append(Color(k.r, k.g, k.b, 1.0))
		for i in path.size() - 1:
			for s in sides:
				var a := at + i * (sides + 1) + s
				var b := a + sides + 1
				for k in [a, b, a + 1, a + 1, b, b + 1]:
					idx.append(k)

	func arrays(scale: float = 1.0) -> Array:
		if scale != 1.0:
			for i in v.size():
				v[i] *= scale
		var out := []
		out.resize(Mesh.ARRAY_MAX)
		out[Mesh.ARRAY_VERTEX] = v
		out[Mesh.ARRAY_NORMAL] = n
		out[Mesh.ARRAY_COLOR] = c
		out[Mesh.ARRAY_INDEX] = idx
		return out

	func ball() -> Vector3:
		var z := rng.randf_range(-1.0, 1.0)
		var a := rng.randf() * TAU
		var q := sqrt(1.0 - z * z)
		return Vector3(q * cos(a), z, q * sin(a))


static func has(rel: String) -> bool:
	return TREES.has(rel) or rel in ["bushes/garden_green", "bushes/garden_rose", "bushes/garden_hydrangea", "flowers/garden_lavender", "flowers/garden_lily", "flowers/garden_daisy"]


## The mesh for a NatureProps path. Trees: surface 0 = bark, 1 = leaves.
static func mesh(rel: String) -> ArrayMesh:
	if _meshes.has(rel):
		return _meshes[rel]
	var m: ArrayMesh = null
	if TREES.has(rel):
		m = _tree(TREES[rel])
	elif rel.begins_with("bushes/"):
		m = _bush(rel.get_file())
	else:
		m = _clump(rel.get_file())
	_meshes[rel] = m
	return m


static func instance(rel: String) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.name = rel.get_file()
	mi.mesh = mesh(rel)
	return mi


## One material per kind and height: [sway, flutter, inertia, frequency].
static func material(kind: String, height: float, leafy: float = 1.0) -> ShaderMaterial:
	var key := "%s|%.2f|%.0f" % [kind, height, leafy]
	if not _mats.has(key):
		var p: Array = {"tree": [0.045, 0.05, 0.55, 0.72], "bush": [0.07, 0.025, 0.30, 1.05], "flower": [0.16, 0.012, 0.16, 1.50], "hedge": [0.0, 0.012, 0.40, 0.95]}[kind]
		var m := ShaderMaterial.new()
		m.shader = TREE_SHADER if kind == "tree" else SHADER
		m.resource_name = "OwnFoliage_%s" % kind if leafy > 0.5 else "OwnBark"
		m.set_shader_parameter("model_height", height)
		m.set_shader_parameter("sway", p[0])
		m.set_shader_parameter("flutter", p[1])
		m.set_shader_parameter("inertia", p[2])
		m.set_shader_parameter("natural_freq", p[3])
		m.set_shader_parameter("leafy", leafy)
		_mats[key] = m
	return _mats[key]


static func _ramp(pal: Array, t: float) -> Color:
	t = clampf(t, 0.0, 1.0) * 2.0
	return (pal[0] as Color).lerp(pal[1], t) if t < 1.0 else (pal[1] as Color).lerp(pal[2], t - 1.0)


## Covers lobes with leaves. `leaf` = length, width, leaves per m2.
static func _cover(b: Brush, lobes: Array, pal: Array, leaf: Vector3, petals: bool, floor_y: float = -1000.0) -> void:
	var lo := INF
	var hi := -INF
	var mid := Vector3.ZERO
	for l: Array in lobes:
		lo = minf(lo, l[0].y - l[1].y)
		hi = maxf(hi, l[0].y + l[1].y)
		mid += l[0] / float(lobes.size())
	for i in lobes.size():
		var ctr: Vector3 = lobes[i][0]
		var rad: Vector3 = lobes[i][1]
		b.core(ctr, rad * 0.90, _ramp(pal, 0.32 if petals else 0.10))
		var tone := b.rng.randf_range(-0.07, 0.07)
		var area := 4.19 * (rad.x * rad.y + rad.y * rad.z + rad.x * rad.z)
		for _k in int(area * leaf.z):
			var d := b.ball()
			# Fewer leaves underneath, where nobody looks.
			if d.y < -0.35 and b.rng.randf() < 0.6:
				continue
			var p := ctr + d * rad * b.rng.randf_range(0.88, 1.06)
			if p.y < floor_y:
				continue
			var buried := false
			for j in lobes.size():
				if j != i:
					var q: Vector3 = (p - lobes[j][0]) / (lobes[j][1] as Vector3)
					if q.length_squared() < 0.72:
						buried = true
						break
			if buried:
				continue
			var nrm := (d / rad).normalized()
			var soft := (nrm * 0.65 + (p - mid).normalized() * 0.35 + Vector3.UP * 0.12).normalized()
			var axis := (nrm * 0.45 + b.ball() * 0.75 + Vector3.DOWN * (0.05 if petals else 0.30)).normalized()
			var face := (nrm + b.ball() * 0.35).normalized()
			if absf(axis.dot(face)) > 0.95:
				face = axis.cross(Vector3.RIGHT)
			var hf := (p.y - lo) / maxf(0.01, hi - lo)
			var t := 0.20 + 0.38 * (nrm.y * 0.5 + 0.5) + 0.30 * hf + tone + b.rng.randf_range(-0.12, 0.12)
			var col := _ramp(pal, t)
			if petals and b.rng.randf() < 0.05:
				col = Color(0.52, 0.66, 0.30)
			var size := b.rng.randf_range(0.8, 1.2)
			b.leaf(p, axis, face, leaf.x * size, leaf.y * size, col, _ramp(pal, t + 0.18), soft, lerpf(0.74, 1.0, clampf(nrm.y * 0.5 + 0.62, 0.0, 1.0)))


static func _tree(d: Dictionary) -> ArrayMesh:
	var bark := Brush.new()
	bark.rng.seed = d["seed"]
	var trunk: Array = d["trunk"]
	var pb: Array = d["bark"]
	bark.tube(trunk, pb[0], pb[1], 8)
	# Roots that spread into the soil.
	for i in 5:
		var a := TAU * (float(i) + bark.rng.randf_range(-0.2, 0.2)) / 5.0
		var o := Vector3(cos(a), 0.0, sin(a))
		var r0: float = trunk[0][1]
		bark.tube([[o * r0 * 0.4 + Vector3.UP * 0.45, r0 * 0.42], [o * r0 * 1.15 + Vector3.UP * 0.12, r0 * 0.30], [o * r0 * 2.1 + Vector3.DOWN * 0.10, r0 * 0.10]], pb[0], pb[1], 5)
	# One branch from the trunk to each lobe.
	var fork: Vector3 = trunk[trunk.size() - 2][0]
	var fork_r: float = trunk[trunk.size() - 2][1]
	for l: Array in d["lobes"]:
		var to: Vector3 = l[0]
		var bend := fork.lerp(to, 0.5) + Vector3(0.0, -0.25, 0.0) + bark.ball() * 0.12
		bark.tube([[fork, fork_r * 0.72], [bend, fork_r * 0.50], [to, fork_r * 0.22]], pb[0], pb[1], 6)
	var leaves := Brush.new()
	leaves.rng.seed = int(d["seed"]) + 1
	_cover(leaves, d["lobes"], d["palette"], d["leaf"], d.get("petals", false))
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, bark.arrays())
	m.surface_set_material(0, material("tree", 7.0, 0.0))
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, leaves.arrays())
	m.surface_set_material(1, material("tree", 7.0))
	return m


static func _bush(kind: String) -> ArrayMesh:
	var b := Brush.new()
	b.rng.seed = hash(kind)
	var lobes := [
		[Vector3(0.0, 0.72, 0.0), Vector3(0.72, 0.66, 0.72)], [Vector3(0.52, 0.48, 0.20), Vector3(0.50, 0.46, 0.50)],
		[Vector3(-0.50, 0.50, 0.24), Vector3(0.52, 0.48, 0.50)], [Vector3(0.05, 0.46, -0.52), Vector3(0.54, 0.45, 0.48)],
		[Vector3(0.02, 0.40, 0.56), Vector3(0.48, 0.40, 0.44)],
	]
	_cover(b, lobes, SHRUB, Vector3(0.20, 0.125, 95.0), false, 0.0)
	var blooms: Array = {"garden_rose": [30, ROSE, 0.115], "garden_hydrangea": [22, BLUE, 0.19]}.get(kind, [0, ROSE, 0.1])
	for i in int(blooms[0]):
		var l: Array = lobes[i % lobes.size()]
		var d := b.ball()
		d.y = absf(d.y) * 0.9 + 0.12
		d = d.normalized()
		var p: Vector3 = l[0] + d * (l[1] as Vector3) * 1.03
		if kind == "garden_hydrangea":
			var pal: Array = [BLUE, PURPLE, PINK][i % 3]
			_hydrangea(b, p, d, float(blooms[2]) * b.rng.randf_range(0.8, 1.15), pal)
		else:
			_rosette(b, p, d, float(blooms[2]) * b.rng.randf_range(0.8, 1.2), ROSE if i % 4 != 0 else PINK)
	return _finish(b, "bush", 1.4)


## A round head of many small flowers.
static func _hydrangea(b: Brush, p: Vector3, up: Vector3, r: float, pal: Array) -> void:
	for _i in 34:
		var d := (b.ball() + up * 0.55).normalized()
		var t := b.rng.randf()
		b.leaf(p + d * r * 0.72, (d + b.ball() * 0.9).normalized(), d, r * 0.62, r * 0.56, (pal[0] as Color).lerp(pal[1], t * 0.7 + 0.15), pal[1], (d * 0.7 + up * 0.5).normalized(), lerpf(0.78, 1.0, d.y * 0.5 + 0.5), 0.1)


## Rose: three rings of petals that open outwards.
static func _rosette(b: Brush, p: Vector3, up: Vector3, r: float, pal: Array) -> void:
	var u := up.cross(Vector3.RIGHT if absf(up.x) < 0.8 else Vector3.BACK).normalized()
	var w := up.cross(u)
	for ring in 3:
		var count := 6 - ring
		for i in count:
			var a := TAU * (float(i) + 0.5 * ring) / float(count)
			var o := u * cos(a) + w * sin(a)
			var open := 1.0 - 0.36 * ring
			var axis := (o * open + up * (0.35 + 0.45 * ring)).normalized()
			var t := 0.85 - 0.35 * ring
			b.leaf(p + up * (0.12 * r * ring), axis, (up - o * 0.4).normalized(), r * (1.0 - 0.22 * ring), r * 0.95, (pal[0] as Color).lerp(pal[1], t * 0.6), (pal[0] as Color).lerp(pal[1], t), (up * 0.8 + o * 0.35).normalized(), 1.0, 0.2)


## Open flower: flat ring of petals and a heart.
static func _open_flower(b: Brush, p: Vector3, up: Vector3, r: float, petals: int, pal: Array, heart: Color, cup: float = 0.15) -> void:
	var u := up.cross(Vector3.RIGHT if absf(up.x) < 0.8 else Vector3.BACK).normalized()
	var w := up.cross(u)
	var a0 := b.rng.randf() * TAU
	for i in petals:
		var a := a0 + TAU * float(i) / float(petals)
		var o := u * cos(a) + w * sin(a)
		b.leaf(p, (o + up * cup).normalized(), up, r, r * minf(0.95, 4.2 / float(petals)), pal[0], pal[1], (up + o * 0.25).normalized(), 1.0, 0.08)
	for i in 3:
		var a := a0 + TAU * float(i) / 3.0
		var o := u * cos(a) + w * sin(a)
		b.leaf(p + up * r * 0.10 - o * r * 0.2, (o + up * 0.35).normalized(), up, r * 0.44, r * 0.40, heart, heart.lightened(0.15), up, 1.0, 0.2)


static func _stem(b: Brush, from: Vector3, to: Vector3, width: float, col: Color) -> void:
	var axis := to - from
	var len := axis.length()
	axis /= len
	for face in [Vector3(0.7, 0.2, 0.7), Vector3(-0.7, 0.2, 0.7)]:
		b.leaf(from, axis, face, len, width, col, col.lightened(0.1), Vector3.UP, 0.9, 0.0)


## Life-size garden plants: "lavender", "tulip_rose", "tulip_gold", "daisy", "lily",
## "violet" (low cover) and "leaves". About 0.2 to 0.5 m.
static func plant(kind: String) -> ArrayMesh:
	var key := "plant/" + kind
	if not _meshes.has(key):
		var b := Brush.new()
		b.rng.seed = hash(kind)
		_draw_plant(b, kind, Vector3.ZERO)
		_meshes[key] = _finish(b, "flower", 0.45)
	return _meshes[key]


static func _draw_plant(b: Brush, kind: String, at: Vector3) -> void:
	var green := Color(0.26, 0.47, 0.20)
	var fresh := Color(0.48, 0.68, 0.28)
	match kind:
		"lavender":
			for i in 22:
				var a := TAU * b.rng.randf()
				var o := Vector3(cos(a), 0, sin(a))
				b.leaf(at + o * 0.03, (o * 0.55 + Vector3.UP).normalized(), o, b.rng.randf_range(0.14, 0.24), 0.022, Color(0.36, 0.48, 0.36), Color(0.56, 0.66, 0.50), Vector3.UP, 0.85)
			for i in 13:
				var a := TAU * float(i) / 13.0 + b.rng.randf_range(-0.2, 0.2)
				var o := Vector3(cos(a), 0, sin(a)) * b.rng.randf_range(0.3, 1.0)
				var root := at + o * 0.05
				var top := at + o * 0.19 + Vector3.UP * b.rng.randf_range(0.27, 0.42)
				_stem(b, root, top, 0.010, Color(0.40, 0.55, 0.38))
				var ax := (top - root).normalized()
				for k in 9:
					var th := float(k) * 2.4
					var side := Vector3(cos(th), 0.55, sin(th)).normalized()
					var t := float(k) / 8.0
					b.leaf(top + ax * (t * 0.115 - 0.02), side, Vector3.UP, 0.040 * (1.15 - 0.5 * t), 0.030, (PURPLE[0] as Color).lerp(PURPLE[1], t * 0.7), PURPLE[1], (side + Vector3.UP).normalized())
		"tulip_rose", "tulip_gold", "tulip_white":
			var pal: Array = {"tulip_rose": PINK, "tulip_gold": GOLD, "tulip_white": WHITE}[kind]
			for i in 4:
				var a := TAU * float(i) / 4.0 + 0.4
				var o := Vector3(cos(a), 0, sin(a))
				var root := at + o * 0.05
				var top := at + o * 0.085 + Vector3.UP * b.rng.randf_range(0.26, 0.36)
				_stem(b, root, top, 0.014, fresh.darkened(0.15))
				for k in 2:
					var la := a + PI * float(k) + 0.6
					var lo := Vector3(cos(la), 0, sin(la))
					b.leaf(root, (lo * 0.45 + Vector3.UP).normalized(), -lo, 0.20, 0.045, green, fresh, Vector3.UP, 0.9, 0.3)
				for k in 6:
					var pa := TAU * float(k) / 6.0
					var po := Vector3(cos(pa), 0, sin(pa))
					b.leaf(top + po * 0.012, (po * (0.30 if k % 2 == 0 else 0.16) + Vector3.UP).normalized(), -po, 0.080, 0.052, pal[0], pal[1], (po * 0.7 + Vector3.UP * 0.7).normalized(), 1.0, -0.25)
		"daisy":
			for i in 14:
				var a := TAU * b.rng.randf()
				var o := Vector3(cos(a), 0, sin(a))
				b.leaf(at + o * 0.03, (o + Vector3.UP * 0.7).normalized(), Vector3.UP, 0.12, 0.034, green, fresh, Vector3.UP, 0.85)
			for i in 6:
				var a := TAU * float(i) / 6.0
				var o := Vector3(cos(a), 0, sin(a)) * b.rng.randf_range(0.4, 1.0)
				var top := at + o * 0.15 + Vector3.UP * b.rng.randf_range(0.15, 0.25)
				_stem(b, at + o * 0.04, top, 0.010, green)
				_open_flower(b, top, (Vector3.UP + o * 0.35).normalized(), 0.050, 9, WHITE, Color(0.98, 0.76, 0.20))
		"lily":
			for i in 12:
				var a := TAU * b.rng.randf()
				var o := Vector3(cos(a), 0, sin(a))
				b.leaf(at + o * 0.02, (o * 0.55 + Vector3.UP).normalized(), -o, b.rng.randf_range(0.24, 0.36), 0.034, green, fresh, Vector3.UP, 0.88, 0.3)
			for i in 5:
				var a := TAU * float(i) / 5.0 + 0.3
				var o := Vector3(cos(a), 0, sin(a))
				var top := at + o * 0.12 + Vector3.UP * b.rng.randf_range(0.32, 0.44)
				_stem(b, at + o * 0.03, top, 0.012, green)
				_open_flower(b, top, (Vector3.UP * 0.8 + o * 0.6).normalized(), 0.082, 6, GOLD, Color(0.80, 0.36, 0.10), 0.55)
		"violet":
			for i in 26:
				var a := TAU * b.rng.randf()
				var o := Vector3(cos(a), 0, sin(a))
				b.leaf(at + o * b.rng.randf_range(0.0, 0.09) + Vector3.UP * 0.015, (o + Vector3.UP * 0.5).normalized(), Vector3.UP, 0.075, 0.055, green, fresh, (Vector3.UP + o * 0.3).normalized(), 0.85)
			for i in 8:
				var a := TAU * float(i) / 8.0
				var o := Vector3(cos(a), 0, sin(a)) * b.rng.randf_range(0.2, 1.0)
				_open_flower(b, at + o * 0.13 + Vector3.UP * b.rng.randf_range(0.075, 0.105), (Vector3.UP + o * 0.4).normalized(), 0.034, 5, [BLUE, PURPLE][i % 2], Color(1.0, 0.86, 0.36))
		"rose":
			var lobes := [[at + Vector3(0, 0.20, 0), Vector3(0.21, 0.18, 0.21)], [at + Vector3(0.09, 0.15, 0.09), Vector3(0.15, 0.13, 0.15)], [at + Vector3(-0.1, 0.15, -0.05), Vector3(0.15, 0.13, 0.15)]]
			_cover(b, lobes, SHRUB, Vector3(0.075, 0.05, 480.0), false, at.y)
			for i in 9:
				var a := float(i) * 2.4
				var d := Vector3(cos(a) * 0.75, 0.75 - 0.05 * float(i), sin(a) * 0.75).normalized()
				_rosette(b, at + Vector3(0, 0.19, 0) + d * 0.205, d, 0.052, ROSE)
		_:
			for i in 30:
				var a := TAU * b.rng.randf()
				var o := Vector3(cos(a), 0, sin(a))
				b.leaf(at + o * b.rng.randf_range(0.0, 0.07), (o + Vector3.UP * b.rng.randf_range(0.4, 1.4)).normalized(), Vector3.UP, 0.12, 0.05, green, fresh, (Vector3.UP + o * 0.3).normalized(), 0.85)


## A loose group of the same flower for lawns and wild lots, in nature-pack scale.
static func _clump(kind: String) -> ArrayMesh:
	var b := Brush.new()
	b.rng.seed = hash(kind)
	var what: String = {"garden_lavender": "lavender", "garden_lily": "lily"}.get(kind, "daisy")
	for i in 7:
		var a := float(i) * 2.4
		var r := 0.15 * sqrt(float(i))
		_draw_plant(b, what, Vector3(cos(a) * r, 0.0, sin(a) * r))
	return _finish(b, "flower", 0.85, 1.9)


## One metre of leaves for a clipped hedge, along X, centred, standing on y = 0.
## Placed over a dark box (PaintedHedge), so only the shell is drawn.
static func hedge_shell(width: float, height: float, cap: bool = false) -> ArrayMesh:
	var key := "hedge/%.2f/%.2f/%s" % [width, height, cap]
	if _meshes.has(key):
		return _meshes[key]
	var b := Brush.new()
	b.rng.seed = hash(key)
	var big := height > 0.8
	var len := 0.115 if big else 0.080
	var per_m2 := 230.0 if big else 430.0
	# Perimeter walked as side, top, side (or the flat end, for a cap).
	var perim := width if cap else height * 2.0 + width
	var area := width * height if cap else perim
	for _i in int(area * per_m2):
		var p := Vector3.ZERO
		var nrm := Vector3.ZERO
		if cap:
			p = Vector3(0.0, b.rng.randf() * height, b.rng.randf_range(-0.5, 0.5) * width)
			nrm = Vector3.RIGHT
		else:
			var s := b.rng.randf() * perim
			p.x = b.rng.randf_range(-0.5, 0.5)
			if s < height:
				p = Vector3(p.x, s, -width * 0.5)
				nrm = Vector3.FORWARD
			elif s < height + width:
				p = Vector3(p.x, height, s - height - width * 0.5)
				nrm = Vector3.UP
			else:
				p = Vector3(p.x, s - height - width, width * 0.5)
				nrm = Vector3.BACK
		# Clipped, not cut with a ruler: soft shoulders and a slightly wavy face.
		var top := smoothstep(height - 0.13, height, p.y)
		var rim := smoothstep(width * 0.5 - 0.12, width * 0.5, absf(p.z))
		var soft := (nrm + Vector3(0.0, top * 0.9, 0.0) + Vector3(0.0, 0.0, signf(p.z) * rim * 0.7)).normalized()
		p -= Vector3(0.0, 0.035 * rim * top, signf(p.z) * 0.035 * rim * top)
		p += nrm * (0.018 * sin(p.x * TAU * 2.0 + p.z * 9.0) + b.rng.randf_range(-0.03, 0.022))
		var axis := (soft * 0.55 + b.ball() * 0.8 + Vector3.UP * 0.25).normalized()
		var hf := p.y / height
		var t := 0.10 + 0.34 * hf + 0.30 * top + b.rng.randf_range(-0.10, 0.16)
		var size := b.rng.randf_range(0.75, 1.2)
		b.leaf(p, axis, (soft + b.ball() * 0.4).normalized(), len * size, len * 0.62 * size, _ramp(HEDGE, t), _ramp(HEDGE, t + 0.2), soft, lerpf(0.60, 1.0, smoothstep(0.0, 0.65, hf)))
	_meshes[key] = _finish(b, "hedge", height)
	return _meshes[key]


static func _finish(b: Brush, kind: String, height: float, scale: float = 1.0) -> ArrayMesh:
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, b.arrays(scale))
	m.surface_set_material(0, material(kind, height))
	return m


## Draws many copies of one mesh in a single call.
static func scatter(parent: Node3D, node_name: String, what: ArrayMesh, places: Array[Transform3D]) -> MultiMeshInstance3D:
	if places.is_empty():
		return null
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = what
	mm.instance_count = places.size()
	for i in places.size():
		mm.set_instance_transform(i, places[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.name = node_name
	mmi.multimesh = mm
	parent.add_child(mmi)
	return mmi


## The three firs of the wood, life size.
static func fir(kind: int) -> ArrayMesh:
	var key := "fir_%d" % kind
	if not _meshes.has(key):
		var size: Array = [[1, 7.6, 2.0], [2, 8.6, 1.9], [3, 6.6, 1.9]][kind]
		_meshes[key] = _make_fir(size[0], size[1], size[2])
	return _meshes[key]


## A fir made like the garden trees: drooping sprays of leaves over dark cones.
static func _make_fir(seed_value: int, tall: float, wide: float) -> ArrayMesh:
	var b := Brush.new()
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
	var trunk := Brush.new()
	trunk.tube([[Vector3(0, -0.4, 0), 0.30], [Vector3(0, 1.0, 0), 0.22], [Vector3(0, tall * 0.6, 0), 0.10]], BARK[0], BARK[1])
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, trunk.arrays())
	m.surface_set_material(0, material("tree", tall, 0.0))
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, b.arrays())
	m.surface_set_material(1, material("tree", tall, 1.0))
	return m
