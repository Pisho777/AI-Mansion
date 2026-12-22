class_name WaterChurn
extends RefCounted

## VIS-EXT-01: water stirred by jets (hot tub, bath, fountains). The pool keeps its own
## calm water (WaterBody). A "spot" is a Vector4: x, z, direction x, direction z in metres
## around the middle of the basin; direction zero means water falling or air rising.

const SHADER := preload("res://shaders/water_churn.gdshader")
const MAX_SPOTS := 12


static func material(half: Vector2, oval: bool, spots: Array[Vector4], look: Dictionary = {}) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = SHADER
	m.resource_name = "WaterSurface"
	var list := PackedVector4Array()
	list.resize(MAX_SPOTS)
	var n := mini(spots.size(), MAX_SPOTS)
	for i in n:
		list[i] = spots[i]
	m.set_shader_parameter("spots", list)
	m.set_shader_parameter("spot_count", n)
	m.set_shader_parameter("half_size", half)
	m.set_shader_parameter("oval", oval)
	for key: String in look:
		m.set_shader_parameter(key, look[key])
	return m


## A finely divided surface, so the jets can lift it. Oval or rectangular.
static func surface(node_name: String, half: Vector2, oval: bool, mat: ShaderMaterial) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.name = node_name
	mi.mesh = surface_mesh(half, oval)
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi


static func surface_mesh(half: Vector2, oval: bool) -> Mesh:
	return _oval_mesh(half) if oval else _rect_mesh(half)


static func _rect_mesh(half: Vector2) -> Mesh:
	var pm := PlaneMesh.new()
	pm.size = half * 2.0
	pm.subdivide_width = int(half.x * 2.0 / 0.05)
	pm.subdivide_depth = int(half.y * 2.0 / 0.05)
	return pm


static func _oval_mesh(half: Vector2) -> Mesh:
	var rings := maxi(6, int(maxf(half.x, half.y) / 0.055))
	var segs := 64
	var v := PackedVector3Array([Vector3.ZERO])
	var idx := PackedInt32Array()
	for r in range(1, rings + 1):
		var k := float(r) / float(rings)
		for s in segs:
			var a := TAU * float(s) / float(segs)
			v.append(Vector3(cos(a) * half.x * k, 0.0, sin(a) * half.y * k))
	for s in segs:
		var t := (s + 1) % segs
		idx.append_array([0, 1 + s, 1 + t])
		for r in range(1, rings):
			var a := 1 + (r - 1) * segs
			var b := a + segs
			idx.append_array([a + s, b + s, b + t, a + s, b + t, a + t])
	var n := PackedVector3Array()
	n.resize(v.size())
	n.fill(Vector3.UP)
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_NORMAL] = n
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return m


## Body of revolution (optionally oval) from [[radius, y], ...]: tub walls, curtains.
static func lathe(profile: Array, scale: Vector2 = Vector2.ONE, segs: int = 48) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for p: Array in profile:
		for s in segs:
			var a := TAU * float(s) / float(segs)
			st.add_vertex(Vector3(cos(a) * float(p[0]) * scale.x, p[1], sin(a) * float(p[0]) * scale.y))
	for r in profile.size() - 1:
		for s in segs:
			var t := (s + 1) % segs
			var a := r * segs
			var b := a + segs
			for k in [a + s, a + t, b + s, a + t, b + t, b + s]:
				st.add_index(k)
	st.generate_normals()
	return st.commit()


## Droplets that jump where the water boils. Positions are the spots, at the surface.
static func droplets(spots: Array[Vector4], y: float, strength: float, per_spot: int = 14) -> GPUParticles3D:
	var img := Image.create(maxi(1, spots.size()), 1, false, Image.FORMAT_RGBF)
	for i in spots.size():
		var ahead := Vector2(spots[i].z, spots[i].w) * 0.30
		img.set_pixel(i, 0, Color(spots[i].x + ahead.x, y, spots[i].y + ahead.y))
	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_POINTS
	pm.emission_point_texture = ImageTexture.create_from_image(img)
	pm.emission_point_count = spots.size()
	pm.direction = Vector3.UP
	pm.spread = 34.0
	pm.initial_velocity_min = 0.45 * strength
	pm.initial_velocity_max = 1.15 * strength
	pm.gravity = Vector3(0.0, -4.6, 0.0)
	pm.scale_min = 0.45
	pm.scale_max = 1.0
	var p := GPUParticles3D.new()
	p.name = "Droplets"
	p.amount = maxi(1, spots.size() * per_spot)
	p.lifetime = 0.5
	p.local_coords = true
	p.process_material = pm
	p.draw_pass_1 = dot_mesh(0.032, Color(0.93, 0.99, 1.0, 0.92))
	p.visibility_aabb = AABB(Vector3(-4, -1, -4), Vector3(8, 4, 8))
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return p


## Slow warm vapour over hot water.
static func steam(half: Vector2, y: float) -> GPUParticles3D:
	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = Vector3(half.x * 0.8, 0.02, half.y * 0.8)
	pm.direction = Vector3.UP
	pm.spread = 14.0
	pm.initial_velocity_min = 0.10
	pm.initial_velocity_max = 0.22
	pm.gravity = Vector3.ZERO
	pm.scale_min = 0.6
	pm.scale_max = 1.3
	var fade := Gradient.new()
	fade.offsets = PackedFloat32Array([0.0, 0.35, 1.0])
	fade.colors = PackedColorArray([Color(1, 1, 1, 0), Color(1, 1, 1, 1), Color(1, 1, 1, 0)])
	var ramp := GradientTexture1D.new()
	ramp.gradient = fade
	pm.color_ramp = ramp
	var p := GPUParticles3D.new()
	p.name = "Steam"
	p.amount = maxi(5, int(half.x * half.y * 5.0))
	p.lifetime = 4.5
	p.preprocess = 4.0
	p.local_coords = true
	p.position.y = y
	p.process_material = pm
	p.draw_pass_1 = dot_mesh(0.75, Color(0.95, 0.98, 1.0, 0.085))
	p.visibility_aabb = AABB(Vector3(-4, -1, -4), Vector3(8, 4, 8))
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return p


static var _dot_tex: GradientTexture2D


## Round soft billboard for particles.
static func dot_mesh(size: float, col: Color) -> QuadMesh:
	if _dot_tex == null:
		var g := Gradient.new()
		g.offsets = PackedFloat32Array([0.0, 0.45, 1.0])
		g.colors = PackedColorArray([Color(1, 1, 1, 1), Color(1, 1, 1, 0.75), Color(1, 1, 1, 0)])
		_dot_tex = GradientTexture2D.new()
		_dot_tex.gradient = g
		_dot_tex.fill = GradientTexture2D.FILL_RADIAL
		_dot_tex.fill_from = Vector2(0.5, 0.5)
		_dot_tex.fill_to = Vector2(1.0, 0.5)
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.vertex_color_use_as_albedo = true
	m.albedo_texture = _dot_tex
	m.albedo_color = col
	m.render_priority = 10  # spray and mist go over any water
	var q := QuadMesh.new()
	q.size = Vector2(size, size)
	q.material = m
	return q
