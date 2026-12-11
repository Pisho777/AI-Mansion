class_name GrassTuftMesh
extends RefCounted

## Procedural meshes for the lawn (VIS-B): grass tufts in a few silhouettes and small
## wild flowers. Built once and shared by every MultiMesh, so the lawn costs a handful
## of meshes no matter how many tufts are drawn.
##
## Grass vertex COLOR.r = height ratio along the blade (0 root .. 1 tip), read by
## grass_tuft.gdshader for the gradient and the wind bend.
## Flower vertex COLOR = albedo, UV.y = height ratio, read by meadow_flower.gdshader.

const VARIANTS := ["short", "tall", "wild"]

static var _cache: Dictionary = {}


static func get_tuft(variant: String) -> ArrayMesh:
	var key := "tuft_" + variant
	if not _cache.has(key):
		_cache[key] = _build_tuft(variant)
	return _cache[key]


static func get_flower(palette_index: int) -> ArrayMesh:
	var key := "flower_%d" % palette_index
	if not _cache.has(key):
		_cache[key] = _build_flower(palette_index)
	return _cache[key]


static func _build_tuft(variant: String) -> ArrayMesh:
	# VIS-GRASS: more, wider blades per tuft (painted strokes), spread on a wider
	# footprint so neighbouring tufts overlap and the lawn reads as a dense mat.
	# Short blades use 2 segments (4 triangles), tall ones 3 segments.
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(variant) & 0x7fffffff
	var blades := 11
	var h_min := 0.16
	var h_max := 0.30
	var w := 0.10
	var segs := 2
	var spread := 0.16
	match variant:
		"tall":
			blades = 9
			h_min = 0.32
			h_max = 0.58
			w = 0.085
			segs = 3
			spread = 0.12
		"wild":
			blades = 13
			h_min = 0.16
			h_max = 0.50
			w = 0.08
			segs = 3
			spread = 0.18
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in range(blades):
		var ang := TAU * (float(i) / float(blades)) + rng.randf_range(-0.45, 0.45)
		var radius := sqrt(rng.randf()) * spread
		var height := rng.randf_range(h_min, h_max) * lerpf(1.0, 0.75, radius / maxf(spread, 0.001))
		var lean := rng.randf_range(0.20, 0.65)
		var twist := rng.randf_range(-0.7, 0.7)
		var blade_id := rng.randf()
		# Combed look: most blades lean the same way (local +X, aligned with the wind
		# by GrassField), like the long strokes of a painted meadow seen from above.
		var lean_ang := rng.randf_range(-0.85, 0.85) if rng.randf() < 0.8 else ang
		_add_blade(st, Vector3(cos(ang) * radius, 0.0, sin(ang) * radius), lean_ang, height, w * rng.randf_range(0.75, 1.3), lean, twist, segs, blade_id)
	st.generate_normals()
	return st.commit()


## One tapered, curved blade (2 triangles per segment). COLOR.r = height ratio,
## COLOR.g = blade id (de-phases the flutter and picks the tip flecks).
static func _add_blade(st: SurfaceTool, root: Vector3, ang: float, height: float, width: float, lean: float, twist: float, segs: int = 3, blade_id: float = 0.0) -> void:
	var out_dir := Vector3(cos(ang), 0.0, sin(ang))
	var side := Vector3(-out_dir.z, 0.0, out_dir.x).rotated(Vector3.UP, twist)
	var pts: Array[Vector3] = []
	var widths: Array[float] = []
	for s in range(segs + 1):
		var t := float(s) / float(segs)
		# Curve outward more towards the tip (quadratic), like a painted brush stroke.
		var p := root + out_dir * (lean * height * t * t) + Vector3.UP * (height * (1.0 - 0.18 * t * t))
		pts.append(p)
		# Slightly bellied blade: widest a little above the root, sharp tip.
		widths.append(width * (1.0 - t * t * 0.6 - t * 0.4) * (1.0 + 0.25 * sin(t * PI)) + 0.003)
	for s in range(segs):
		var t0 := float(s) / float(segs)
		var t1 := float(s + 1) / float(segs)
		var a0 := pts[s] - side * widths[s] * 0.5
		var b0 := pts[s] + side * widths[s] * 0.5
		var a1 := pts[s + 1] - side * widths[s + 1] * 0.5
		var b1 := pts[s + 1] + side * widths[s + 1] * 0.5
		var c0 := Color(t0, blade_id, 0)
		var c1 := Color(t1, blade_id, 0)
		_tri(st, a0, c0, b0, c0, a1, c1)
		_tri(st, b0, c0, b1, c1, a1, c1)


static func _tri(st: SurfaceTool, a: Vector3, ca: Color, b: Vector3, cb: Color, c: Vector3, cc: Color) -> void:
	st.set_color(ca)
	st.set_uv(Vector2(0.0, ca.r))
	st.add_vertex(a)
	st.set_color(cb)
	st.set_uv(Vector2(1.0, cb.r))
	st.add_vertex(b)
	st.set_color(cc)
	st.set_uv(Vector2(0.5, cc.r))
	st.add_vertex(c)


const FLOWER_PALETTES := [
	[Color(0.98, 0.96, 0.90), Color(0.99, 0.84, 0.30)], # daisy: white petals, gold heart
	[Color(0.98, 0.62, 0.74), Color(0.99, 0.90, 0.60)], # pink
	[Color(0.62, 0.66, 0.98), Color(0.99, 0.95, 0.75)], # periwinkle
	[Color(0.99, 0.82, 0.34), Color(0.88, 0.50, 0.18)], # buttercup
	[Color(0.99, 0.97, 0.86), Color(0.96, 0.92, 0.70)], # clover white
	[Color(0.98, 0.55, 0.36), Color(0.99, 0.86, 0.45)], # coral poppy
]


## A small wild flower: thin stem, four petals and a heart, about 0.25 m tall.
static func _build_flower(palette_index: int) -> ArrayMesh:
	var pal: Array = FLOWER_PALETTES[palette_index % FLOWER_PALETTES.size()]
	var petal: Color = pal[0]
	var heart: Color = pal[1]
	var stem := Color(0.30, 0.55, 0.22)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var h := 0.24
	# Stem as two crossed thin quads.
	for a in [0.0, PI * 0.5]:
		var side := Vector3(cos(a), 0.0, sin(a)) * 0.006
		_quad_col(st, -side, side, Vector3.UP * h + side, Vector3.UP * h - side, stem, 0.0, 1.0)
	var top := Vector3(0.0, h, 0.0)
	for i in range(5):
		var ang := TAU * float(i) / 5.0
		var d := Vector3(cos(ang), 0.0, sin(ang))
		var s := Vector3(-d.z, 0.0, d.x) * 0.024
		var tip := top + d * 0.06 + Vector3.UP * 0.012
		_quad_col(st, top - s * 0.4, top + s * 0.4, tip + s, tip - s, petal, 1.0, 1.0)
	var hs := 0.016
	_quad_col(st, top + Vector3(-hs, 0.016, -hs), top + Vector3(hs, 0.016, -hs), top + Vector3(hs, 0.016, hs), top + Vector3(-hs, 0.016, hs), heart, 1.0, 1.0)
	st.generate_normals()
	return st.commit()


static func _quad_col(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3, col: Color, _h0: float = 0.0, _h1: float = 1.0) -> void:
	for p: Vector3 in [a, b, c, a, c, d]:
		st.set_color(col)
		st.set_uv(Vector2(0.0, clampf(p.y / 0.26, 0.0, 1.0)))
		st.add_vertex(p)
