class_name GardenAmbience
extends Node3D

## Small life in the garden (VIS-E): leaves drifting down from the trees with the
## wind, pollen motes floating over the lawns by day and fireflies after dusk.
## Every effect is a GPUParticles3D (no per-particle nodes); leaf emitters share one
## process material so a wind change is one update. Off on the Low quality preset.

const LEAVES_PER_TREE := 7
const MAX_LEAF_EMITTERS := 48
const POLLEN_AMOUNT := 320
const FIREFLY_AMOUNT := 340

var leaf_emitters: Array[GPUParticles3D] = []
var pollen: GPUParticles3D
var fireflies: GPUParticles3D
var _leaf_pm: ParticleProcessMaterial
var _night: float = 0.0
var _quality_on: bool = true
var _wind_timer: float = 0.0


## Builds the effects for `estate` inside `area` (XZ rect of the garden in metres).
func setup(estate: Node3D, area: Rect2) -> void:
	name = "GardenAmbience"
	_leaf_pm = _make_leaf_process()
	var trees: Array[Node3D] = []
	if estate != null:
		for n in estate.find_children("*", "Node3D", true, false):
			if str(n.get_meta("nature_prop", "")).begins_with("trees/"):
				trees.append(n as Node3D)
	# The trees nearest the house get emitters first (the far lots stay calm).
	var centre := Vector3(area.get_center().x, 0.0, area.get_center().y)
	trees.sort_custom(func(a: Node3D, b: Node3D) -> bool:
		return a.global_position.distance_squared_to(centre) < b.global_position.distance_squared_to(centre))
	for t in trees:
		if leaf_emitters.size() >= MAX_LEAF_EMITTERS:
			break
		var e := _make_leaf_emitter()
		e.name = "Leaves_%d" % leaf_emitters.size()
		add_child(e)
		e.global_position = t.global_position + Vector3(0.0, 3.2, 0.0)
		leaf_emitters.append(e)
	pollen = _make_field("Pollen", area, POLLEN_AMOUNT, Color(1.0, 0.97, 0.80, 0.85), 0.075, 0.2, 2.4, false)
	fireflies = _make_field("Fireflies", area, FIREFLY_AMOUNT, Color(0.86, 1.0, 0.45, 1.0), 0.16, 0.3, 2.0, true)
	_refresh_wind()
	set_night(_night)


func set_night(night: float) -> void:
	_night = clampf(night, 0.0, 1.0)
	if pollen != null:
		pollen.amount_ratio = clampf(1.0 - _night * 1.4, 0.0, 1.0)
		pollen.emitting = _quality_on and pollen.amount_ratio > 0.02
	if fireflies != null:
		fireflies.amount_ratio = smoothstep(0.35, 0.9, _night)
		fireflies.emitting = _quality_on and fireflies.amount_ratio > 0.02


## Low quality turns every effect off; Medium and up keep them.
func set_quality(preset: String) -> void:
	_quality_on = preset != "low"
	for e in leaf_emitters:
		e.emitting = _quality_on
		e.visible = _quality_on
	if pollen != null:
		pollen.visible = _quality_on
	if fireflies != null:
		fireflies.visible = _quality_on
	set_night(_night)


func is_active() -> bool:
	return _quality_on


func _process(delta: float) -> void:
	_wind_timer += delta
	if _wind_timer >= 0.5:
		_wind_timer = 0.0
		_refresh_wind()


## Leaves drift with the shared wind (WorldWind): stronger wind, further drift.
func _refresh_wind() -> void:
	if _leaf_pm == null:
		return
	var d := WorldWind.DEFAULT_DIRECTION.normalized()
	var w := WorldWind.strength
	_leaf_pm.gravity = Vector3(d.x * 0.55 * w, -0.42, d.y * 0.55 * w)
	_leaf_pm.direction = Vector3(d.x, -0.3, d.y)


func _make_leaf_process() -> ParticleProcessMaterial:
	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	pm.emission_sphere_radius = 1.5
	pm.spread = 40.0
	pm.initial_velocity_min = 0.05
	pm.initial_velocity_max = 0.25
	pm.angle_min = 0.0
	pm.angle_max = 360.0
	pm.angular_velocity_min = -120.0
	pm.angular_velocity_max = 120.0
	pm.scale_min = 0.7
	pm.scale_max = 1.2
	pm.turbulence_enabled = true
	pm.turbulence_noise_strength = 0.6
	pm.turbulence_noise_scale = 3.0
	pm.turbulence_influence_min = 0.05
	pm.turbulence_influence_max = 0.15
	var tint := Gradient.new()
	tint.set_color(0, Color(0.55, 0.72, 0.30))
	tint.set_color(1, Color(0.92, 0.70, 0.30))
	tint.add_point(0.5, Color(0.78, 0.80, 0.36))
	var tint_tex := GradientTexture1D.new()
	tint_tex.gradient = tint
	pm.color_initial_ramp = tint_tex
	var fade := Gradient.new()
	fade.set_color(0, Color(1, 1, 1, 0.0))
	fade.set_color(1, Color(1, 1, 1, 0.0))
	fade.add_point(0.1, Color(1, 1, 1, 1.0))
	fade.add_point(0.85, Color(1, 1, 1, 1.0))
	var fade_tex := GradientTexture1D.new()
	fade_tex.gradient = fade
	pm.color_ramp = fade_tex
	return pm


func _make_leaf_emitter() -> GPUParticles3D:
	var p := GPUParticles3D.new()
	p.amount = LEAVES_PER_TREE
	p.lifetime = 7.0
	p.preprocess = 7.0
	p.randomness = 0.6
	p.process_material = _leaf_pm
	p.visibility_aabb = AABB(Vector3(-6.0, -4.0, -6.0), Vector3(12.0, 6.0, 12.0))
	p.draw_pass_1 = _leaf_mesh()
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return p


static var _leaf_quad: QuadMesh


static func _leaf_mesh() -> QuadMesh:
	if _leaf_quad != null:
		return _leaf_quad
	_leaf_quad = QuadMesh.new()
	_leaf_quad.size = Vector2(0.22, 0.14)
	var m := StandardMaterial3D.new()
	m.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	m.vertex_color_use_as_albedo = true
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	m.roughness = 0.9
	m.albedo_texture = _leaf_texture()
	_leaf_quad.material = m
	return _leaf_quad


## A small painted leaf shape (alpha), drawn once.
static func _leaf_texture() -> ImageTexture:
	var img := Image.create(32, 20, false, Image.FORMAT_RGBA8)
	for y in 20:
		for x in 32:
			var u := (float(x) + 0.5) / 32.0 * 2.0 - 1.0
			var v := (float(y) + 0.5) / 20.0 * 2.0 - 1.0
			# Almond shape, slightly lighter along the vein.
			var edge := 1.0 - u * u
			var inside := absf(v) < edge * 0.95
			var vein := 1.0 - clampf(absf(v) * 6.0, 0.0, 1.0) * 0.18
			var a := 1.0 if inside else 0.0
			img.set_pixel(x, y, Color(vein, vein, vein, a))
	return ImageTexture.create_from_image(img)


func _make_field(n: String, area: Rect2, amount: int, color: Color, size: float, y0: float, y1: float, glow: bool) -> GPUParticles3D:
	var p := GPUParticles3D.new()
	p.name = n
	p.amount = amount
	p.lifetime = 9.0
	p.preprocess = 9.0
	p.randomness = 0.5
	var c := area.get_center()
	p.position = Vector3(c.x, (y0 + y1) * 0.5, c.y)
	var half := Vector3(area.size.x * 0.5, (y1 - y0) * 0.5, area.size.y * 0.5)
	p.visibility_aabb = AABB(-half - Vector3(2, 2, 2), half * 2.0 + Vector3(4, 4, 4))
	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = half
	pm.gravity = Vector3(0.0, 0.02, 0.0)
	pm.initial_velocity_min = 0.0
	pm.initial_velocity_max = 0.08
	pm.spread = 180.0
	pm.turbulence_enabled = true
	pm.turbulence_noise_strength = 0.8 if glow else 0.5
	pm.turbulence_noise_scale = 4.0
	pm.turbulence_noise_speed_random = 0.4
	pm.turbulence_influence_min = 0.03
	pm.turbulence_influence_max = 0.09
	pm.scale_min = 0.6
	pm.scale_max = 1.2
	var fade := Gradient.new()
	fade.set_color(0, Color(1, 1, 1, 0.0))
	fade.set_color(1, Color(1, 1, 1, 0.0))
	if glow:
		# Fireflies blink: on, off, on.
		fade.add_point(0.15, Color(1, 1, 1, 1.0))
		fade.add_point(0.35, Color(1, 1, 1, 0.1))
		fade.add_point(0.55, Color(1, 1, 1, 1.0))
		fade.add_point(0.85, Color(1, 1, 1, 0.8))
	else:
		fade.add_point(0.2, Color(1, 1, 1, 1.0))
		fade.add_point(0.8, Color(1, 1, 1, 1.0))
	var fade_tex := GradientTexture1D.new()
	fade_tex.gradient = fade
	pm.color_ramp = fade_tex
	p.process_material = pm
	var quad := QuadMesh.new()
	quad.size = Vector2(size, size)
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.blend_mode = BaseMaterial3D.BLEND_MODE_ADD if glow else BaseMaterial3D.BLEND_MODE_MIX
	m.vertex_color_use_as_albedo = true
	m.albedo_color = color
	m.albedo_texture = _dot_texture()
	if glow:
		m.emission_enabled = true
		m.emission = color
		m.emission_energy_multiplier = 3.0
	quad.material = m
	p.draw_pass_1 = quad
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(p)
	return p


static var _dot: ImageTexture


static func _dot_texture() -> ImageTexture:
	if _dot != null:
		return _dot
	var img := Image.create(16, 16, false, Image.FORMAT_RGBA8)
	for y in 16:
		for x in 16:
			var d := Vector2(x - 7.5, y - 7.5).length() / 7.5
			var a := clampf(1.0 - d, 0.0, 1.0)
			img.set_pixel(x, y, Color(1, 1, 1, a * a))
	_dot = ImageTexture.create_from_image(img)
	return _dot
