class_name WaterFX
extends RefCounted

## Living water for the fountains (VIS-E). Finds the water meshes of a fountain model
## (surfaces whose material name contains "Water"), gives flat ones the stirred water of
## WaterChurn, with foam where each jet lands, and the jets the flowing water_jet shader, and adds a light
## spray of droplets where the water falls. Only the look changes: the model, its
## collision and its night light stay as they were.

const JET_SHADER := "res://shaders/water_jet.gdshader"

static var particles_enabled: bool = true


static func is_water_material(mat: Material) -> bool:
	return mat != null and mat.resource_name.to_lower().contains("water")


## Applies the water look under `fountain`. Returns {"surfaces": n, "jets": n, "sprays": n}.
static func apply(fountain: Node3D) -> Dictionary:
	var out := {"surfaces": 0, "jets": 0, "sprays": 0}
	if fountain == null:
		return out
	var falls := _falls(fountain)
	var jet_shader := load(JET_SHADER) as Shader
	for node in fountain.find_children("*", "MeshInstance3D", true, false):
		var mi := node as MeshInstance3D
		if mi.mesh == null:
			continue
		for i in mi.mesh.get_surface_count():
			var src := mi.mesh.surface_get_material(i)
			if not is_water_material(src):
				continue
			var aabb := mi.mesh.get_aabb()
			var m := ShaderMaterial.new()
			if aabb.size.y < maxf(aabb.size.x, aabb.size.z) * 0.25 and aabb.size.x > 0.3:
				var radius := maxf(aabb.size.x, aabb.size.z) * 0.5
				m = WaterChurn.material(Vector2(radius, radius), true, _spots_on(falls, (_local_xf(fountain, mi) * aabb).end.y, radius), {
					"spread": 0.10, "reach": 0.55, "alpha": 0.95, "foam_amount": 0.95,
				})
				# The model's own disc is too coarse to be lifted by the falling water.
				mi.mesh = WaterChurn.surface_mesh(Vector2(radius, radius), true)
				mi.position.y += aabb.end.y
				out["surfaces"] = int(out["surfaces"]) + 1
			else:
				m.shader = jet_shader
				m.resource_name = "WaterJet"
				m.render_priority = 1  # over the basin water behind it
				m.set_shader_parameter("y_min", aabb.position.y)
				m.set_shader_parameter("y_max", aabb.end.y)
				out["jets"] = int(out["jets"]) + 1
			mi.set_surface_override_material(i, m)
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if particles_enabled:
		var spray := _make_spray(fountain)
		if spray != null:
			out["sprays"] = 1
	return out


## Where each falling jet lands, in fountain space (its outer, lower end).
static func _falls(fountain: Node3D) -> PackedVector3Array:
	var out := PackedVector3Array()
	for node in fountain.find_children("*Jet_*", "MeshInstance3D", true, false):
		var mi := node as MeshInstance3D
		var bb := _local_xf(fountain, mi) * mi.mesh.get_aabb()
		var mid := Vector2(bb.get_center().x, bb.get_center().z)
		if mid.length() > 0.05:
			var end := mid.normalized() * (mid.length() + bb.size.length() * 0.18)
			out.append(Vector3(end.x, bb.position.y, end.y))
	return out


## The landings on the surface at height `y`; with none, water wells up in the middle.
static func _spots_on(falls: PackedVector3Array, y: float, radius: float) -> Array[Vector4]:
	var spots: Array[Vector4] = []
	for f in falls:
		if absf(f.y - y) < 0.12 and Vector2(f.x, f.z).length() < radius:
			spots.append(Vector4(f.x, f.z, 0.0, 0.0))
	if spots.is_empty():
		for i in 5:
			var a := TAU * float(i) / 5.0
			spots.append(Vector4(cos(a), sin(a), 0.0, 0.0) * radius * 0.62)
	return spots


## Thin sheet of water that slides over the rim of a bowl and falls to `y1`.
static func add_curtain(fountain: Node3D, node_name: String, r0: float, y0: float, r1: float, y1: float) -> void:
	var mi := MeshInstance3D.new()
	mi.name = node_name
	var rows := []
	for i in 9:
		var t := float(i) / 8.0
		rows.append([lerpf(r0, r1, sqrt(t)), lerpf(y0, y1, t * t)])
	mi.mesh = WaterChurn.lathe(rows)
	var m := ShaderMaterial.new()
	m.shader = load(JET_SHADER) as Shader
	m.resource_name = "WaterJet"
	m.render_priority = 1  # over the basin water behind it
	m.set_shader_parameter("y_min", y1)
	m.set_shader_parameter("y_max", y0)
	m.set_shader_parameter("alpha", 0.34)
	m.set_shader_parameter("tear", 0.75)
	m.set_shader_parameter("threads", 9.0)
	m.set_shader_parameter("thicken", 0.0)
	mi.set_surface_override_material(0, m)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	fountain.add_child(mi)


## A soft spray of droplets around the top of the fountain, falling back into the basin.
static func _make_spray(fountain: Node3D) -> GPUParticles3D:
	var bounds := _water_bounds(fountain)
	if bounds.size == Vector3.ZERO:
		return null
	var p := GPUParticles3D.new()
	p.name = "WaterSpray"
	p.amount = 70
	p.lifetime = 1.1
	p.local_coords = true
	p.visibility_aabb = AABB(Vector3(-2.5, -0.5, -2.5), Vector3(5.0, 4.0, 5.0))
	p.position = Vector3(0.0, bounds.end.y, 0.0)
	var pm := ParticleProcessMaterial.new()
	pm.direction = Vector3(0.0, 1.0, 0.0)
	pm.spread = 38.0
	pm.initial_velocity_min = 0.6
	pm.initial_velocity_max = 1.3
	pm.gravity = Vector3(0.0, -3.2, 0.0)
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	pm.emission_sphere_radius = 0.12
	pm.scale_min = 0.6
	pm.scale_max = 1.0
	var fade := Gradient.new()
	fade.set_color(0, Color(1.0, 1.0, 1.0, 0.9))
	fade.set_color(1, Color(1.0, 1.0, 1.0, 0.0))
	var ramp := GradientTexture1D.new()
	ramp.gradient = fade
	pm.color_ramp = ramp
	p.process_material = pm
	p.draw_pass_1 = WaterChurn.dot_mesh(0.05, Color(0.86, 0.97, 1.0))
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	fountain.add_child(p)
	return p


static func _water_bounds(fountain: Node3D) -> AABB:
	var out := AABB()
	var first := true
	for node in fountain.find_children("*", "MeshInstance3D", true, false):
		var mi := node as MeshInstance3D
		if mi.mesh == null:
			continue
		var water := false
		for i in mi.mesh.get_surface_count():
			if is_water_material(mi.mesh.surface_get_material(i)):
				water = true
		if not water:
			continue
		var xf := fountain.global_transform.affine_inverse() * mi.global_transform if fountain.is_inside_tree() else _local_xf(fountain, mi)
		var bb := xf * mi.mesh.get_aabb()
		out = bb if first else out.merge(bb)
		first = false
	return out


static func _local_xf(root: Node3D, n: Node3D) -> Transform3D:
	var xf := Transform3D.IDENTITY
	var cur: Node = n
	while cur != null and cur != root:
		if cur is Node3D:
			xf = (cur as Node3D).transform * xf
		cur = cur.get_parent()
	return xf
