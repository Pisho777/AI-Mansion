class_name SplashFX
extends RefCounted

## Short-lived water marks made by swimmers (ANIM-LOCO): a burst of droplets when a body
## enters the water and soft rings on the surface. Every node frees itself.

const MAX_ALIVE := 24

static var _drop_mesh: QuadMesh
static var _ring_mesh: QuadMesh
static var _alive: int = 0


static func _enabled(parent: Node) -> bool:
	return WaterFX.particles_enabled and _alive < MAX_ALIVE and parent != null and parent.is_inside_tree() \
		and DisplayServer.get_name() != "headless"


static func _add(parent: Node, n: Node3D, world_pos: Vector3) -> void:
	_alive += 1
	n.tree_exited.connect(func() -> void: _alive -= 1, CONNECT_ONE_SHOT)
	parent.add_child(n)
	n.global_position = world_pos


static func splash(parent: Node3D, world_pos: Vector3, strength: float) -> void:
	if not _enabled(parent):
		return
	var s := clampf(strength, 0.1, 1.0)
	var p := GPUParticles3D.new()
	p.name = "Splash"
	p.one_shot = true
	p.explosiveness = 0.92
	p.amount = int(lerpf(14.0, 60.0, s))
	p.lifetime = 0.75
	p.visibility_aabb = AABB(Vector3(-2.0, -0.5, -2.0), Vector3(4.0, 3.0, 4.0))
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var pm := ParticleProcessMaterial.new()
	pm.direction = Vector3.UP
	pm.spread = 42.0
	pm.initial_velocity_min = 1.0 + 1.0 * s
	pm.initial_velocity_max = 1.8 + 2.4 * s
	pm.gravity = Vector3(0.0, -9.0, 0.0)
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_RING
	pm.emission_ring_axis = Vector3.UP
	pm.emission_ring_height = 0.02
	pm.emission_ring_radius = 0.30
	pm.emission_ring_inner_radius = 0.12
	pm.scale_min = 0.6
	pm.scale_max = 1.5
	var fade := Gradient.new()
	fade.set_color(0, Color(1.0, 1.0, 1.0, 0.9))
	fade.set_color(1, Color(1.0, 1.0, 1.0, 0.0))
	var ramp := GradientTexture1D.new()
	ramp.gradient = fade
	pm.color_ramp = ramp
	p.process_material = pm
	p.draw_pass_1 = _drops()
	_add(parent, p, world_pos)
	p.finished.connect(p.queue_free)
	p.emitting = true
	ripple(parent, world_pos, 1.0 + 0.8 * s)


static func ripple(parent: Node3D, world_pos: Vector3, size: float) -> void:
	if not _enabled(parent):
		return
	var mi := MeshInstance3D.new()
	mi.name = "Ripple"
	mi.mesh = _ring()
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.set_meta(GroundCoverMask.TAG, "ignore")
	mi.scale = Vector3.ONE * 0.35
	mi.transparency = 0.35
	_add(parent, mi, world_pos + Vector3(0.0, 0.02, 0.0))
	var tw := mi.create_tween().set_parallel(true)
	tw.tween_property(mi, "scale", Vector3.ONE * maxf(size, 0.4) * 1.6, 1.3).set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_SINE)
	tw.tween_property(mi, "transparency", 1.0, 1.3)
	tw.chain().tween_callback(mi.queue_free)


static func _drops() -> QuadMesh:
	if _drop_mesh == null:
		_drop_mesh = QuadMesh.new()
		_drop_mesh.size = Vector2(0.05, 0.05)
		var m := StandardMaterial3D.new()
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		m.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.vertex_color_use_as_albedo = true
		m.albedo_color = Color(0.86, 0.97, 1.0)
		# Round drops: up close a bare quad reads as confetti.
		var g := Gradient.new()
		g.offsets = PackedFloat32Array([0.0, 0.62, 1.0])
		g.colors = PackedColorArray([Color(1, 1, 1, 1.0), Color(1, 1, 1, 0.9), Color(1, 1, 1, 0.0)])
		var t := GradientTexture2D.new()
		t.gradient = g
		t.fill = GradientTexture2D.FILL_RADIAL
		t.fill_from = Vector2(0.5, 0.5)
		t.fill_to = Vector2(1.0, 0.5)
		t.width = 32
		t.height = 32
		m.albedo_texture = t
		m.render_priority = 2
		_drop_mesh.material = m
	return _drop_mesh


static func _ring() -> QuadMesh:
	if _ring_mesh == null:
		var g := Gradient.new()
		g.offsets = PackedFloat32Array([0.0, 0.66, 0.82, 0.90, 1.0])
		g.colors = PackedColorArray([Color(1, 1, 1, 0.0), Color(1, 1, 1, 0.0), Color(1, 1, 1, 0.55), Color(1, 1, 1, 0.10), Color(1, 1, 1, 0.0)])
		var t := GradientTexture2D.new()
		t.gradient = g
		t.fill = GradientTexture2D.FILL_RADIAL
		t.fill_from = Vector2(0.5, 0.5)
		t.fill_to = Vector2(1.0, 0.5)
		t.width = 128
		t.height = 128
		var m := StandardMaterial3D.new()
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.albedo_texture = t
		m.albedo_color = Color(0.90, 0.98, 1.0, 0.8)
		m.render_priority = 1
		_ring_mesh = QuadMesh.new()
		_ring_mesh.orientation = PlaneMesh.FACE_Y
		_ring_mesh.size = Vector2.ONE
		_ring_mesh.material = m
	return _ring_mesh
