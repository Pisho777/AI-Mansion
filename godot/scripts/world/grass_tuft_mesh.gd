class_name GrassTuftMesh
extends RefCounted

## Procedural meshes for the lawn (VIS-B): grass tufts in a few silhouettes and small
## wild flowers. Built once and shared by every MultiMesh, so the lawn costs a handful
## of meshes no matter how many tufts are drawn.
##
## Grass vertex COLOR encoding (strictly [0.0..1.0] per channel):
## - COLOR.r: normalized height factor t (0.0 root .. 1.0 tip apex) for wind bend & gradient
## - COLOR.g: normalized blade index (0.0 .. 1.0) for per-blade micro-variation
## - COLOR.b: encoded blade stiffness ((stiffness - 0.70) / 0.60 in [0.0..1.0])
## - COLOR.a: root ambient occlusion weight (0.45 at root .. 1.0 at tip)
## Flower vertex COLOR = albedo, UV.y = height ratio, read by meadow_flower.gdshader.

const VARIANTS := ["short", "tall", "wild"]
const GOLDEN_ANGLE := 2.399963229728653 # PI * (3.0 - sqrt(5.0))

const FULL_RADIUS := 0.15 # metres the companions of a full tuft spread

static var _cache: Dictionary = {}


static func get_tuft(variant: String) -> ArrayMesh:
	if variant.ends_with("_lod"):
		return get_tuft_lod(variant.trim_suffix("_lod"))
	var key := "tuft_" + variant
	if not _cache.has(key):
		_cache[key] = _build_tuft(variant, false)
	return _cache[key]


static func get_tuft_lod(variant: String) -> ArrayMesh:
	var base := variant.trim_suffix("_lod")
	var key := "%s_lod" % base
	if not _cache.has(key):
		_cache[key] = _build_tuft(base, true)
	return _cache[key]


## A tuft made of `fullness` tufts side by side (VIS-EXT-01). The lawn gets denser on the
## GPU only: the number of scattered instances, and the time to rebuild it, stay the same.
static func get_full_tuft(variant: String, fullness: int) -> ArrayMesh:
	if fullness <= 1:
		return get_tuft(variant)
	var key := "full_%s_%d" % [variant, fullness]
	if not _cache.has(key):
		var src := get_tuft(variant).surface_get_arrays(0)
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var rng := RandomNumberGenerator.new()
		rng.seed = 90 + fullness
		var one := ArrayMesh.new()
		one.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, src)
		for i in fullness:
			var a := float(i) * GOLDEN_ANGLE
			var r := FULL_RADIUS * sqrt((float(i) + 0.3) / float(fullness))
			# Smaller companions around the first tuft keep the silhouette uneven.
			var s := 1.0 if i == 0 else rng.randf_range(0.66, 1.0)
			var b := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(1.0, s, 1.0))
			st.append_from(one, 0, Transform3D(b, Vector3(cos(a) * r, 0.0, sin(a) * r)))
		_cache[key] = st.commit()
	return _cache[key]


static func get_tuft_stats(variant: String) -> Dictionary:
	var mesh := get_tuft_lod(variant) if variant.ends_with("_lod") else get_tuft(variant)
	var arrays := mesh.surface_get_arrays(0)
	var verts := arrays[Mesh.ARRAY_VERTEX] as PackedVector3Array
	var indices := arrays[Mesh.ARRAY_INDEX] as PackedInt32Array
	var colors := arrays[Mesh.ARRAY_COLOR] as PackedColorArray
	var min_root_y := INF
	var max_tip_y := -INF
	for i in range(verts.size()):
		var vy := verts[i].y
		max_tip_y = maxf(max_tip_y, vy)
		if colors.is_empty() or colors[i].r < 0.001:
			min_root_y = minf(min_root_y, vy)
	if min_root_y == INF:
		min_root_y = 0.0
	if max_tip_y == -INF:
		max_tip_y = 0.0
	var tri_count := indices.size() / 3 if not indices.is_empty() else verts.size() / 3
	return {
		"vertices": verts.size(),
		"triangles": tri_count,
		"min_root_y": min_root_y,
		"max_tip_y": max_tip_y,
	}


static func get_flower(palette_index: int = 0) -> ArrayMesh:
	var key := "flower_%d" % palette_index
	if not _cache.has(key):
		_cache[key] = _build_flower(palette_index)
	return _cache[key]


static func get_flower_head(palette_index: int = 0) -> ArrayMesh:
	var key := "flower_head_%d" % palette_index
	if not _cache.has(key):
		_cache[key] = _build_flower_head(palette_index)
	return _cache[key]


static func _build_tuft(variant: String, is_lod: bool = false) -> ArrayMesh:
	var rng := RandomNumberGenerator.new()
	rng.seed = (hash(variant) ^ (0x517cc1b7 if is_lod else 0)) & 0x7fffffff

	var blades := 3 if is_lod else 5
	var segs := 2 if is_lod else 3
	var h_min := 0.15
	var h_max := 0.24
	var w_min := 0.042
	var w_max := 0.072
	var spread := 0.045
	var base_ang := 0.35

	match variant:
		"tall":
			blades = 4 if is_lod else 6
			h_min = 0.24
			h_max = 0.38
			w_min = 0.044
			w_max = 0.068
			spread = 0.055
			base_ang = 0.42
		"wild":
			blades = 4 if is_lod else 7
			h_min = 0.28
			h_max = 0.48
			w_min = 0.042
			w_max = 0.066
			spread = 0.070
			base_ang = 0.32

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var next_vert := 0

	for i in range(blades):
		var ang := wrapf(base_ang + float(i) * GOLDEN_ANGLE + rng.randf_range(-0.14, 0.14), 0.0, TAU)
		var radius := sqrt(rng.randf_range(0.08, 1.0)) * spread
		var root := Vector3(cos(ang) * radius, 0.0, sin(ang) * radius)
		var lean_ang := ang + rng.randf_range(-0.10, 0.10)

		var height := rng.randf_range(h_min, h_max)
		if variant == "wild" and not is_lod:
			# Give wild tufts 2 tall accent blades and varied organic inner heights.
			if i == 1 or i == 4:
				height = rng.randf_range(0.42, h_max)
			else:
				height = rng.randf_range(h_min, 0.40)

		var width := rng.randf_range(w_min, w_max)
		var lean := rng.randf_range(0.22, 0.48)
		var droop := rng.randf_range(0.08, 0.22)
		var twist := rng.randf_range(-0.35, 0.35)
		var tilt_sign := 1.0 if (i % 2 == 0) else -1.0
		var cross_tilt := tilt_sign * rng.randf_range(0.20, 0.42)
		var stiffness := rng.randf_range(0.70, 1.30)
		var blade_id := float(i) / maxf(1.0, float(blades - 1))

		next_vert = _append_blade(
			st, root, lean_ang, height, width, lean, droop,
			twist, cross_tilt, segs, blade_id, stiffness, next_vert
		)

	return st.commit()


## Builds one curved, tapered 3D grass blade rooted strictly at y = 0.0.
## High detail (segs=3): 7 vertices, 5 triangles. LOD (segs=2): 5 vertices, 3 triangles.
static func _append_blade(
	st: SurfaceTool,
	root: Vector3,
	ang: float,
	height: float,
	width: float,
	lean: float,
	droop: float,
	twist: float,
	cross_tilt: float,
	segs: int,
	blade_id: float,
	stiffness: float,
	base_vertex_index: int
) -> int:
	var out_dir := Vector3(cos(ang), 0.0, sin(ang))
	var base_side := Vector3(-out_dir.z, 0.0, out_dir.x)
	var stiff_enc := clampf((stiffness - 0.70) / 0.60, 0.0, 1.0)
	var clamped_id := clampf(blade_id, 0.0, 1.0)

	for s in range(segs):
		var t := float(s) / float(segs)
		var y := height * (t - droop * t * t * t)
		var center := Vector3(root.x, 0.0, root.z) + out_dir * (lean * height * t * t) + Vector3.UP * y
		var w_t := width * (1.0 - 0.45 * t * t - 0.25 * t) * (1.0 + 0.15 * sin(t * PI))
		# Zero roll/twist at t = 0.0 keeps both root vertices strictly on y = 0.0.
		var side_t := base_side.rotated(Vector3.UP, twist * t).rotated(out_dir, cross_tilt * t)
		var tangent := (out_dir * (2.0 * lean * height * t) + Vector3.UP * (height * (1.0 - 3.0 * droop * t * t))).normalized()
		var face_n := side_t.cross(tangent).normalized()
		if face_n.y < 0.0:
			face_n = -face_n
		var n := (face_n * 0.30 + Vector3.UP * 0.70).normalized()
		var col := Color(clampf(t, 0.0, 1.0), clamped_id, stiff_enc, clampf(0.45 + 0.55 * t, 0.0, 1.0))

		st.set_normal(n)
		st.set_color(col)
		st.set_uv(Vector2(0.0, 1.0 - t))
		st.add_vertex(center - side_t * (w_t * 0.5))

		st.set_normal(n)
		st.set_color(col)
		st.set_uv(Vector2(1.0, 1.0 - t))
		st.add_vertex(center + side_t * (w_t * 0.5))

	# Single sharp tapered apex vertex at t = 1.0.
	var y_tip := height * (1.0 - droop)
	var pos_tip := Vector3(root.x, 0.0, root.z) + out_dir * (lean * height) + Vector3.UP * y_tip
	var side_tip := base_side.rotated(Vector3.UP, twist).rotated(out_dir, cross_tilt)
	var tangent_tip := (out_dir * (2.0 * lean * height) + Vector3.UP * (height * (1.0 - 3.0 * droop))).normalized()
	var face_n_tip := side_tip.cross(tangent_tip).normalized()
	if face_n_tip.y < 0.0:
		face_n_tip = -face_n_tip
	var n_tip := (face_n_tip * 0.30 + Vector3.UP * 0.70).normalized()
	var col_tip := Color(1.0, clamped_id, stiff_enc, 1.0)

	st.set_normal(n_tip)
	st.set_color(col_tip)
	st.set_uv(Vector2(0.5, 0.0))
	st.add_vertex(pos_tip)

	for s in range(segs - 1):
		var r0 := base_vertex_index + s * 2
		var r1 := base_vertex_index + (s + 1) * 2
		st.add_index(r0)
		st.add_index(r0 + 1)
		st.add_index(r1)
		st.add_index(r0 + 1)
		st.add_index(r1 + 1)
		st.add_index(r1)

	var r_last := base_vertex_index + (segs - 1) * 2
	var tip_idx := base_vertex_index + segs * 2
	st.add_index(r_last)
	st.add_index(r_last + 1)
	st.add_index(tip_idx)

	return tip_idx + 1


const FLOWER_PALETTES := [
	[Color(0.98, 0.96, 0.90), Color(0.99, 0.84, 0.30)], # daisy: white petals, gold heart
	[Color(0.98, 0.62, 0.74), Color(0.99, 0.90, 0.60)], # pink
	[Color(0.62, 0.66, 0.98), Color(0.99, 0.95, 0.75)], # periwinkle
	[Color(0.99, 0.82, 0.34), Color(0.88, 0.50, 0.18)], # buttercup
	[Color(0.99, 0.97, 0.86), Color(0.96, 0.92, 0.70)], # clover white
	[Color(0.98, 0.55, 0.36), Color(0.99, 0.86, 0.45)], # coral poppy
]


## A small wild flower: thin stem rooted at y = 0.0, five petals and a heart, about 0.25 m tall.
static func _build_flower(palette_index: int) -> ArrayMesh:
	var pal: Array = FLOWER_PALETTES[palette_index % FLOWER_PALETTES.size()]
	var petal: Color = pal[0]
	var heart: Color = pal[1]
	var stem := Color(0.30, 0.55, 0.22)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var h := 0.24
	# Stem as two crossed thin quads rooted strictly at y = 0.0.
	for a in [0.0, PI * 0.5]:
		var side := Vector3(cos(a), 0.0, sin(a)) * 0.006
		_quad_col(st, -side, side, Vector3.UP * h + side, Vector3.UP * h - side, stem, 0.0, 0.26)
	_append_flower_blossom(st, Vector3(0.0, h, 0.0), petal, heart, 0.26)
	st.generate_normals()
	return st.commit()


static func _build_flower_head(palette_index: int) -> ArrayMesh:
	var pal: Array = FLOWER_PALETTES[palette_index % FLOWER_PALETTES.size()]
	var petal: Color = pal[0]
	var heart: Color = pal[1]
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	_append_flower_blossom(st, Vector3.ZERO, petal, heart, 0.02)
	st.generate_normals()
	return st.commit()


static func _append_flower_blossom(st: SurfaceTool, top: Vector3, petal: Color, heart: Color, uv_scale_y: float) -> void:
	for i in range(5):
		var ang := TAU * float(i) / 5.0
		var d := Vector3(cos(ang), 0.0, sin(ang))
		var s := Vector3(-d.z, 0.0, d.x) * 0.024
		var tip := top + d * 0.06 + Vector3.UP * 0.012
		_quad_col(st, top - s * 0.4, top + s * 0.4, tip + s, tip - s, petal, 1.0, uv_scale_y)
	var hs := 0.016
	_quad_col(st, top + Vector3(-hs, 0.016, -hs), top + Vector3(hs, 0.016, -hs), top + Vector3(hs, 0.016, hs), top + Vector3(-hs, 0.016, hs), heart, 1.0, uv_scale_y)


static func _quad_col(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3, col: Color, _h0: float = 0.0, uv_scale_y: float = 0.26) -> void:
	var denom := maxf(uv_scale_y, 0.001)
	for p: Vector3 in [a, b, c, a, c, d]:
		st.set_color(col)
		st.set_uv(Vector2(0.0, clampf(p.y / denom, 0.0, 1.0)))
		st.add_vertex(p)
