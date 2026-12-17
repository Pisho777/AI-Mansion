class_name GrassWindShowcase
extends Node3D

## Self-contained 3D showcase for the refined grass, wind, flower, foliage, and
## character wake pipeline (Agent D).
##
## Works both interactively in Godot (F1-F3 lighting, 1-5 camera presets, Z/B/G wind)
## and deterministically via script for automated validation captures and tests.

const GRASS_SHADER := preload("res://shaders/grass_tuft.gdshader")
const FLOWER_SHADER := preload("res://shaders/meadow_flower.gdshader")
const FOLIAGE_SHADER := preload("res://shaders/foliage_wind.gdshader")
const MASTER_MODEL_PATH := "res://assets/characters3d/master/master.glb"

const CAMERA_PRESETS := {
	"iso": {"pos": Vector3(8.8, 7.2, 8.8), "target": Vector3(0.0, 0.25, -0.4), "fov": 38.0},
	"closeup": {"pos": Vector3(1.05, 0.30, 2.65), "target": Vector3(0.45, 0.12, 1.75), "fov": 36.0},
	"top_down": {"pos": Vector3(0.0, 14.5, 1.2), "target": Vector3(0.0, 0.0, -0.5), "fov": 45.0},
	"low_angle": {"pos": Vector3(-5.2, 0.52, 5.2), "target": Vector3(1.2, 0.75, -2.6), "fov": 44.0},
	"wide": {"pos": Vector3(8.6, 7.4, 11.4), "target": Vector3(0.0, 0.35, -4.8), "fov": 48.0},
}

const LIGHTING_HOURS := {
	"day": 13.5,
	"dusk": 18.0,
	"night": 22.0,
}

const PATH_Z := 3.2
const PATH_HALF_WIDTH := 0.82

var camera: Camera3D
var sun: DirectionalLight3D
var world_env: WorldEnvironment
var lantern_light: OmniLight3D
var walker_rig: Node3D
var _walker_anim: AnimationPlayer
var _hud_layer: CanvasLayer
var _hud_label: Label

var _grass_mat: ShaderMaterial
var _far_grass_mat: ShaderMaterial
var _flower_mat: ShaderMaterial

var auto_walk: bool = true
var auto_tick_wind: bool = true
var current_camera_preset: String = "iso"
var current_lighting_preset: String = "day"
var current_wind_preset: String = "breeze"

var _built: bool = false
var _walk_phase: float = 0.0
var _wake_pos: Vector3 = Vector3.ZERO
var _wake_strength: float = 0.0
var _wake_initialized: bool = false
var _actor_radius: float = 0.78
var _tuft_count: int = 0
var _far_tuft_count: int = 0
var _flower_count: int = 0


func _ready() -> void:
	build_scene()


func build_scene() -> void:
	if _built:
		return
	_built = true
	name = "GrassWindShowcase"
	_setup_environment()
	_setup_camera()
	_setup_materials()
	_build_ground_and_path()
	_build_grass_clusters()
	_build_far_lod_patch()
	_build_wildflowers()
	_build_foliage_props()
	_build_walker()
	_build_hud()
	set_lighting_preset("day")
	set_camera_preset("iso")
	set_wind_preset("breeze")
	_sync_actor_and_wake(true)


func _process(delta: float) -> void:
	var dt := minf(delta, 0.05)
	if auto_tick_wind:
		WorldWind.tick(dt)
	if auto_walk and walker_rig != null:
		_advance_walker(dt)
		step_wake(dt, true)
	_update_hud()


func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey):
		return
	var ke := event as InputEventKey
	if not ke.pressed or ke.echo:
		return
	match ke.keycode:
		KEY_1:
			set_camera_preset("iso")
		KEY_2:
			set_camera_preset("closeup")
		KEY_3:
			set_camera_preset("top_down")
		KEY_4:
			set_camera_preset("low_angle")
		KEY_5:
			set_camera_preset("wide")
		KEY_F1:
			set_lighting_preset("day")
		KEY_F2:
			set_lighting_preset("dusk")
		KEY_F3:
			set_lighting_preset("night")
		KEY_Z:
			set_wind_preset("zero")
		KEY_B:
			set_wind_preset("breeze")
		KEY_G:
			set_wind_preset("strong")
		KEY_N:
			set_wind_preset("north")
		KEY_E:
			set_wind_preset("east")
		KEY_S:
			set_wind_preset("south")
		KEY_W:
			set_wind_preset("west")
		KEY_SPACE:
			auto_walk = not auto_walk


func _setup_environment() -> void:
	world_env = WorldEnvironment.new()
	world_env.name = "WorldEnvironment"
	var env := Environment.new()
	var sky := Sky.new()
	var sky_mat := ProceduralSkyMaterial.new()
	sky.sky_material = sky_mat
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.glow_enabled = true
	env.ssao_enabled = true
	world_env.environment = env
	add_child(world_env)

	sun = DirectionalLight3D.new()
	sun.name = "DirectionalLight3D"
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 45.0
	add_child(sun)

	lantern_light = OmniLight3D.new()
	lantern_light.name = "GardenLanternLight"
	lantern_light.position = Vector3(3.6, 1.8, PATH_Z - 1.1)
	lantern_light.light_color = Color(1.0, 0.78, 0.45)
	lantern_light.light_energy = 0.0
	lantern_light.omni_range = 8.5
	lantern_light.omni_attenuation = 1.4
	add_child(lantern_light)


func _setup_camera() -> void:
	camera = Camera3D.new()
	camera.name = "ShowcaseCamera"
	camera.current = true
	camera.near = 0.05
	camera.far = 120.0
	add_child(camera)


func _setup_materials() -> void:
	_grass_mat = ShaderMaterial.new()
	_grass_mat.shader = GRASS_SHADER

	_far_grass_mat = ShaderMaterial.new()
	_far_grass_mat.shader = GRASS_SHADER
	_far_grass_mat.set_shader_parameter("wildness", 0.35)

	_flower_mat = ShaderMaterial.new()
	_flower_mat.shader = FLOWER_SHADER


func _build_ground_and_path() -> void:
	var ground_root := Node3D.new()
	ground_root.name = "Ground"
	add_child(ground_root)

	# Primary 16m x 16m painted lawn plane.
	var lawn := MeshInstance3D.new()
	lawn.name = "LawnGround"
	var plane := PlaneMesh.new()
	plane.size = Vector2(16.0, 16.0)
	plane.subdivide_width = 32
	plane.subdivide_depth = 32
	lawn.mesh = plane
	lawn.material_override = GrassField.ground_material()
	lawn.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ground_root.add_child(lawn)

	# Extended far meadow ground for the LOD coherence patch (-8..-20m in Z, matching 16m width).
	var far_lawn := MeshInstance3D.new()
	far_lawn.name = "FarLawnGround"
	var far_plane := PlaneMesh.new()
	far_plane.size = Vector2(16.0, 12.0)
	far_plane.subdivide_width = 16
	far_plane.subdivide_depth = 12
	far_lawn.mesh = far_plane
	far_lawn.position = Vector3(0.0, -0.002, -14.0)
	far_lawn.material_override = GrassField.ground_material(Color(0.95, 0.96, 0.90))
	far_lawn.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ground_root.add_child(far_lawn)

	# Warm stylized earth/sandstone path strip running across the 16x16 lawn.
	var path_mesh := PlaneMesh.new()
	path_mesh.size = Vector2(16.0, PATH_HALF_WIDTH * 2.0)
	path_mesh.subdivide_width = 24
	path_mesh.subdivide_depth = 4
	var path_mat := StandardMaterial3D.new()
	path_mat.albedo_color = Color(0.75, 0.63, 0.45)
	path_mat.roughness = 0.92
	var path_mi := MeshInstance3D.new()
	path_mi.name = "WarmPathStrip"
	path_mi.mesh = path_mesh
	path_mi.position = Vector3(0.0, 0.006, PATH_Z)
	path_mi.material_override = path_mat
	path_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ground_root.add_child(path_mi)

	# Stylized stone pavers along the path strip.
	var stone_mat := StandardMaterial3D.new()
	stone_mat.albedo_color = Color(0.84, 0.77, 0.64)
	stone_mat.roughness = 0.88
	var rng := RandomNumberGenerator.new()
	rng.seed = 4091
	var stone_box := BoxMesh.new()
	stone_box.size = Vector3(0.85, 0.025, 0.56)
	var stone_mm := MultiMesh.new()
	stone_mm.transform_format = MultiMesh.TRANSFORM_3D
	stone_mm.mesh = stone_box
	var pavers: Array[Transform3D] = []
	var sx := -7.2
	while sx <= 7.2:
		var z_jit := PATH_Z + rng.randf_range(-0.22, 0.22)
		var yaw := rng.randf_range(-0.18, 0.18)
		var sc := Vector3(rng.randf_range(0.8, 1.2), 1.0, rng.randf_range(0.85, 1.25))
		var b := Basis(Vector3.UP, yaw).scaled(sc)
		pavers.append(Transform3D(b, Vector3(sx, 0.005, z_jit)))
		sx += rng.randf_range(0.95, 1.25)
	stone_mm.instance_count = pavers.size()
	for i in range(pavers.size()):
		stone_mm.set_instance_transform(i, pavers[i])
	var pavers_mmi := MultiMeshInstance3D.new()
	pavers_mmi.name = "PathPavers"
	pavers_mmi.multimesh = stone_mm
	pavers_mmi.material_override = stone_mat
	pavers_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ground_root.add_child(pavers_mmi)


func _build_grass_clusters() -> void:
	var near_root := Node3D.new()
	near_root.name = "NearGrass"
	add_child(near_root)

	var per_variant := {"short": [], "tall": [], "wild": []}
	var rng := RandomNumberGenerator.new()
	rng.seed = 20261217

	var spacing := 0.24
	var nx := int(15.6 / spacing)
	var nz := int(15.6 / spacing)
	for gz in range(nz):
		for gx in range(nx):
			var px := -7.8 + (float(gx) + rng.randf_range(0.08, 0.92)) * spacing
			var pz := -7.8 + (float(gz) + rng.randf_range(0.08, 0.92)) * spacing
			var dist_to_path := absf(pz - PATH_Z)
			var edge_wobble := sin(px * 1.4 + 0.7) * 0.14 + cos(px * 0.6 - 1.1) * 0.10
			if dist_to_path < PATH_HALF_WIDTH + 0.12 + edge_wobble:
				continue
			# Natural clumping so the meadow reads as organic clusters rather than a grid.
			var clump := 0.5 + 0.5 * (sin(px * 0.43 + 1.2) * cos(pz * 0.39 - 0.8))
			if rng.randf() > 0.78 + clump * 0.35:
				continue
			var edge_scale := clampf((dist_to_path - PATH_HALF_WIDTH) / 0.75, 0.55, 1.0)
			var tall_field := 0.5 + 0.5 * sin(px * 0.28 - pz * 0.31 + 2.1)
			var size := lerpf(0.80, 1.24, tall_field) * edge_scale * rng.randf_range(0.88, 1.14)
			var variant := "short"
			var roll := rng.randf()
			if roll < 0.22 + tall_field * 0.16:
				variant = "tall"
			elif roll < 0.46:
				variant = "wild"
			var yaw := rng.randf() * TAU
			var tilt_x := rng.randf_range(-0.14, 0.14)
			var tilt_z := rng.randf_range(-0.14, 0.14)
			var s_xz := size * rng.randf_range(0.88, 1.12)
			var s_y := size * rng.randf_range(0.86, 1.18)
			var basis := Basis.from_euler(Vector3(tilt_x, yaw, tilt_z)).scaled_local(Vector3(s_xz, s_y, s_xz))
			# Roots remain strictly anchored at y=0.
			var xf := Transform3D(basis, Vector3(px, 0.0, pz))
			var custom := Color(rng.randf(), s_y, rng.randf(), 0.0)
			(per_variant[variant] as Array).append([xf, custom])
			_tuft_count += 1

	for variant in ["short", "tall", "wild"]:
		_add_multimesh(
			near_root,
			"Tufts_%s" % variant,
			GrassTuftMesh.get_tuft(variant),
			_grass_mat,
			per_variant[variant]
		)


func _build_far_lod_patch() -> void:
	var far_root := Node3D.new()
	far_root.name = "FarGrassLOD"
	add_child(far_root)

	var per_variant := {"short": [], "tall": [], "wild": []}
	var rng := RandomNumberGenerator.new()
	rng.seed = 99123
	var spacing := 0.36
	var nx := int(15.6 / spacing)
	var nz := int(11.4 / spacing)
	for gz in range(nz):
		for gx in range(nx):
			var px := -7.8 + (float(gx) + rng.randf_range(0.1, 0.9)) * spacing
			var pz := -19.5 + (float(gz) + rng.randf_range(0.1, 0.9)) * spacing
			if rng.randf() > 0.85:
				continue
			var variant := "short"
			var roll := rng.randf()
			if roll < 0.30:
				variant = "tall"
			elif roll < 0.55:
				variant = "wild"
			var yaw := rng.randf() * TAU
			var tilt_x := rng.randf_range(-0.12, 0.12)
			var tilt_z := rng.randf_range(-0.12, 0.12)
			var s_xz := rng.randf_range(0.95, 1.32)
			var s_y := rng.randf_range(0.92, 1.28)
			var basis := Basis.from_euler(Vector3(tilt_x, yaw, tilt_z)).scaled_local(Vector3(s_xz, s_y, s_xz))
			var xf := Transform3D(basis, Vector3(px, 0.0, pz))
			var custom := Color(rng.randf(), s_y, rng.randf(), 0.0)
			(per_variant[variant] as Array).append([xf, custom])
			_far_tuft_count += 1

	for variant in ["short", "tall", "wild"]:
		var lod_mesh := _get_tuft_lod_mesh(variant)
		_add_multimesh(far_root, "FarTufts_%s" % variant, lod_mesh, _far_grass_mat, per_variant[variant])


func _build_wildflowers() -> void:
	var flower_root := Node3D.new()
	flower_root.name = "Wildflowers"
	add_child(flower_root)

	var stems_by_pal: Dictionary = {}
	var heads_by_pal: Dictionary = {}
	var rng := RandomNumberGenerator.new()
	rng.seed = 7731

	# Cluster wildflowers in natural meadow pockets + near close-up camera focal area.
	var clump_centers: Array[Vector2] = [
		Vector2(0.4, 0.4),
		Vector2(-2.6, -1.8),
		Vector2(3.1, -1.4),
		Vector2(-4.2, 5.4),
		Vector2(2.8, 5.6),
		Vector2(-0.8, -4.4),
	]
	for center in clump_centers:
		var pal_base := rng.randi_range(0, GrassTuftMesh.FLOWER_PALETTES.size() - 1)
		for _i in range(28):
			var ang := rng.randf() * TAU
			var rad := sqrt(rng.randf()) * 1.9
			var px := clampf(center.x + cos(ang) * rad, -7.4, 7.4)
			var pz := clampf(center.y + sin(ang) * rad, -7.4, 7.4)
			if absf(pz - PATH_Z) < PATH_HALF_WIDTH + 0.25:
				continue
			var pal := pal_base if rng.randf() < 0.72 else rng.randi_range(0, GrassTuftMesh.FLOWER_PALETTES.size() - 1)
			var yaw := rng.randf() * TAU
			var sc := rng.randf_range(0.85, 1.25)
			var xf := Transform3D(Basis(Vector3.UP, yaw).scaled(Vector3.ONE * sc), Vector3(px, 0.0, pz))
			var custom := Color(rng.randf(), sc, rng.randf(), 0.0)
			if not stems_by_pal.has(pal):
				stems_by_pal[pal] = []
			(stems_by_pal[pal] as Array).append([xf, custom])
			_flower_count += 1

			# Scatter low flower heads alongside stems when get_flower_head is available.
			if rng.randf() < 0.45:
				var hx := clampf(px + rng.randf_range(-0.25, 0.25), -7.4, 7.4)
				var hz := clampf(pz + rng.randf_range(-0.25, 0.25), -7.4, 7.4)
				if absf(hz - PATH_Z) >= PATH_HALF_WIDTH + 0.20:
					var hxf := Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * rng.randf_range(0.8, 1.15)), Vector3(hx, 0.0, hz))
					if not heads_by_pal.has(pal):
						heads_by_pal[pal] = []
					(heads_by_pal[pal] as Array).append([hxf, Color(rng.randf(), 1.0, rng.randf(), 0.0)])

	for pal in stems_by_pal.keys():
		_add_multimesh(
			flower_root,
			"Flowers_%d" % int(pal),
			GrassTuftMesh.get_flower(int(pal)),
			_flower_mat,
			stems_by_pal[pal]
		)
	for pal in heads_by_pal.keys():
		var head_mesh := _get_flower_head_mesh(int(pal))
		if head_mesh != null:
			_add_multimesh(
				flower_root,
				"FlowerHeads_%d" % int(pal),
				head_mesh,
				_flower_mat,
				heads_by_pal[pal]
			)


func _build_foliage_props() -> void:
	var props := Node3D.new()
	props.name = "FoliageProps"
	add_child(props)

	# 2 stylized shrubs/trees using foliage_wind.gdshader so grass, flowers, and canopies sway together.
	var tree := NatureProps.spawn(props, "trees/common_tree_1.glb", Vector3(-4.6, 0.0, -4.4), 28.0, 0.58, 0.0, "ShowcaseTree")
	if tree == null:
		_spawn_fallback_foliage(props, "ShowcaseTree", Vector3(-4.6, 0.0, -4.4), 3.6, Color(0.26, 0.54, 0.25))

	var shrub := NatureProps.spawn(props, "bushes/bush_common_flowers.glb", Vector3(4.2, 0.0, -2.6), -42.0, 0.92, 0.0, "ShowcaseShrub")
	if shrub == null:
		_spawn_fallback_foliage(props, "ShowcaseShrub", Vector3(4.2, 0.0, -2.6), 1.5, Color(0.32, 0.62, 0.28))


func _spawn_fallback_foliage(parent: Node3D, node_name: String, pos: Vector3, height: float, tint: Color) -> void:
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	parent.add_child(holder)

	var mat := ShaderMaterial.new()
	mat.shader = FOLIAGE_SHADER
	mat.set_shader_parameter("albedo_color", tint)
	mat.set_shader_parameter("model_height", height)
	mat.set_shader_parameter("sway", 0.05)
	mat.set_shader_parameter("flutter", 0.03)
	mat.set_shader_parameter("leafy", 1.0)

	var canopy := MeshInstance3D.new()
	var sphere := SphereMesh.new()
	sphere.radius = height * 0.42
	sphere.height = height * 0.72
	canopy.mesh = sphere
	canopy.position = Vector3(0.0, height * 0.62, 0.0)
	canopy.material_override = mat
	holder.add_child(canopy)


func _build_walker() -> void:
	walker_rig = Node3D.new()
	walker_rig.name = "ShowcaseWalker"
	walker_rig.add_to_group("master_player")
	add_child(walker_rig)

	var loaded := false
	if ResourceLoader.exists(MASTER_MODEL_PATH):
		var ps := load(MASTER_MODEL_PATH) as PackedScene
		if ps != null:
			var inst := ps.instantiate() as Node3D
			if inst != null:
				inst.name = "ChibiVisual"
				walker_rig.add_child(inst)
				_walker_anim = _find_anim_player(inst)
				_play_walker_anim("walk")
				loaded = true
	if not loaded:
		_build_fallback_walker_mesh(walker_rig)

	var start_pos := _oval_path_pos(0.0)
	walker_rig.position = start_pos
	_wake_pos = start_pos
	_wake_strength = 0.0
	_wake_initialized = true


func _build_fallback_walker_mesh(parent: Node3D) -> void:
	var body_mat := StandardMaterial3D.new()
	body_mat.albedo_color = Color(0.28, 0.45, 0.78)
	var head_mat := StandardMaterial3D.new()
	head_mat.albedo_color = Color(0.95, 0.80, 0.68)

	var torso := MeshInstance3D.new()
	var cap := CapsuleMesh.new()
	cap.radius = 0.22
	cap.height = 0.75
	torso.mesh = cap
	torso.position = Vector3(0.0, 0.45, 0.0)
	torso.material_override = body_mat
	parent.add_child(torso)

	var head := MeshInstance3D.new()
	var sph := SphereMesh.new()
	sph.radius = 0.20
	sph.height = 0.40
	head.mesh = sph
	head.position = Vector3(0.0, 1.02, 0.0)
	head.material_override = head_mat
	parent.add_child(head)


func _build_hud() -> void:
	_hud_layer = CanvasLayer.new()
	_hud_layer.name = "ShowcaseHUD"
	add_child(_hud_layer)

	var panel := PanelContainer.new()
	panel.position = Vector2(14, 14)
	_hud_layer.add_child(panel)

	_hud_label = Label.new()
	_hud_label.text = "Grass & Wind Showcase"
	panel.add_child(_hud_label)


func _update_hud() -> void:
	if _hud_label == null or not _hud_layer.visible:
		return
	_hud_label.text = (
		"Cam [1-5]: %s | Light [F1-F3]: %s | Wind [Z/B/G/N/E/S/W]: %s\n" +
		"Strength: %.2f | Dir: (%.2f, %.2f) | Tufts: %d + %d LOD | Flowers: %d | [Space] Walk: %s"
	) % [
		current_camera_preset,
		current_lighting_preset,
		current_wind_preset,
		WorldWind.current_strength,
		WorldWind.current_direction.x,
		WorldWind.current_direction.y,
		_tuft_count,
		_far_tuft_count,
		_flower_count,
		"ON" if auto_walk else "PAUSED",
	]


func set_hud_visible(show_hud: bool) -> void:
	if _hud_layer != null:
		_hud_layer.visible = show_hud


func set_camera_preset(preset_name: String) -> void:
	var key := preset_name.to_lower()
	if not CAMERA_PRESETS.has(key):
		key = "iso"
	current_camera_preset = key
	var cfg: Dictionary = CAMERA_PRESETS[key]
	if camera != null:
		camera.fov = float(cfg["fov"])
		camera.look_at_from_position(cfg["pos"] as Vector3, cfg["target"] as Vector3, Vector3.UP)


func set_camera_look(pos: Vector3, target: Vector3, fov: float = 38.0) -> void:
	current_camera_preset = "custom"
	if camera != null:
		camera.fov = fov
		camera.look_at_from_position(pos, target, Vector3.UP)


func set_lighting_preset(preset_name: String) -> void:
	var key := preset_name.to_lower()
	if not LIGHTING_HOURS.has(key):
		key = "day"
	current_lighting_preset = key
	var hour := float(LIGHTING_HOURS[key])
	if world_env != null and sun != null:
		StylizedAtmosphere.apply(world_env.environment, sun, hour)
	if lantern_light != null:
		if key == "night":
			lantern_light.light_energy = 2.6
		elif key == "dusk":
			lantern_light.light_energy = 1.1
		else:
			lantern_light.light_energy = 0.0


func set_wind_preset(preset_name: String) -> void:
	var key := preset_name.to_lower()
	current_wind_preset = key
	match key:
		"zero":
			_set_wind_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(0.0, 1.0, WorldWind.DEFAULT_DIRECTION)
		"breeze":
			_set_wind_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
		"strong", "gust":
			_set_wind_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(1.85, 1.35, WorldWind.DEFAULT_DIRECTION)
		"north":
			WorldWind.apply(1.65, 1.1, Vector2(0.0, -1.0))
			_set_wind_direction_locked(Vector2(0.0, -1.0), true)
		"east":
			WorldWind.apply(1.65, 1.1, Vector2(1.0, 0.0))
			_set_wind_direction_locked(Vector2(1.0, 0.0), true)
		"south":
			WorldWind.apply(1.65, 1.1, Vector2(0.0, 1.0))
			_set_wind_direction_locked(Vector2(0.0, 1.0), true)
		"west":
			WorldWind.apply(1.65, 1.1, Vector2(-1.0, 0.0))
			_set_wind_direction_locked(Vector2(-1.0, 0.0), true)
		_:
			_set_wind_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
	WorldWind.tick(0.0)


func set_character_pose(pos: Vector3, yaw: float = 0.0, walking: bool = false) -> void:
	if walker_rig != null:
		walker_rig.position = pos
		walker_rig.rotation.y = yaw
		_play_walker_anim("walk" if walking else "idle")
	_sync_actor_and_wake(false)


func step_wake(delta: float, actor_active: bool = true) -> void:
	var dt := maxf(delta, 0.0)
	if walker_rig == null:
		return
	var pos := walker_rig.position
	if not _wake_initialized:
		_wake_pos = pos
		_wake_initialized = true
	if actor_active:
		# Damped trailing wake follows behind the character and holds depression briefly.
		var follow_alpha := 1.0 - exp(-2.8 * dt)
		var move_dist := Vector2(pos.x - _wake_pos.x, pos.z - _wake_pos.z).length()
		_wake_pos = _wake_pos.lerp(pos, follow_alpha)
		var target_wake := clampf(_actor_radius * (0.45 + minf(0.85, move_dist * 1.4)), _actor_radius * 0.45, _actor_radius * 1.30)
		var blend := 1.0 - exp(-(6.0 if target_wake >= _wake_strength else 1.6) * dt)
		_wake_strength = lerpf(_wake_strength, target_wake, blend)
	else:
		_wake_strength = maxf(0.0, _wake_strength * exp(-1.8 * dt))
		if _wake_strength < 0.005:
			_wake_strength = 0.0
	_sync_actor_and_wake(actor_active)


func reset_wake() -> void:
	if walker_rig != null:
		_wake_pos = walker_rig.position
	_wake_strength = 0.0
	_wake_initialized = true
	_sync_actor_and_wake(false)


func _sync_actor_and_wake(actor_active: bool) -> void:
	var actor_vec := Vector4.ZERO
	if walker_rig != null and actor_active:
		var p := walker_rig.position
		actor_vec = Vector4(p.x, p.y, p.z, _actor_radius)
	elif walker_rig != null and not actor_active:
		# When testing wake recovery with character moved away, use current rig pos if visible.
		if walker_rig.visible:
			var p2 := walker_rig.position
			actor_vec = Vector4(p2.x, p2.y, p2.z, _actor_radius)
	RenderingServer.global_shader_parameter_set("grass_actor_0", actor_vec)
	var wake_vec := Vector4(_wake_pos.x, _wake_pos.y, _wake_pos.z, _wake_strength)
	RenderingServer.global_shader_parameter_set("grass_wake_0", wake_vec)


func _advance_walker(dt: float) -> void:
	_walk_phase += dt * 0.55
	var pos := _oval_path_pos(_walk_phase)
	var next_pos := _oval_path_pos(_walk_phase + 0.04)
	var dir := next_pos - pos
	walker_rig.position = pos
	if dir.length_squared() > 0.0001:
		walker_rig.rotation.y = atan2(dir.x, dir.z)
	_play_walker_anim("walk")


func _oval_path_pos(phase: float) -> Vector3:
	return Vector3(cos(phase) * 3.4, 0.0, -0.8 + sin(phase) * 1.9)


func _play_walker_anim(clip_name: String) -> void:
	if _walker_anim == null:
		return
	for an in _walker_anim.get_animation_list():
		var bare := an.get_slice("|", an.get_slice_count("|") - 1)
		if bare == clip_name:
			var anim := _walker_anim.get_animation(an)
			if anim != null:
				anim.loop_mode = Animation.LOOP_LINEAR
			if _walker_anim.current_animation != an or not _walker_anim.is_playing():
				_walker_anim.play(an, 0.15)
			return


func _find_anim_player(n: Node) -> AnimationPlayer:
	if n is AnimationPlayer:
		return n
	for c in n.get_children():
		var found := _find_anim_player(c)
		if found != null:
			return found
	return null


func _add_multimesh(parent: Node3D, node_name: String, mesh: Mesh, mat: Material, items: Array) -> void:
	if items.is_empty() or mesh == null:
		return
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = mesh
	mm.instance_count = items.size()
	for i in range(items.size()):
		mm.set_instance_transform(i, items[i][0])
		mm.set_instance_custom_data(i, items[i][1])
	var mmi := MultiMeshInstance3D.new()
	mmi.name = node_name
	mmi.multimesh = mm
	mmi.material_override = mat
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mmi)


static func _get_method_info(script_obj: Script, method_name: String) -> Dictionary:
	if script_obj == null:
		return {}
	for m in script_obj.get_script_method_list():
		if str(m.get("name", "")) == method_name:
			return m
	return {}


static func _get_tuft_lod_mesh(variant: String) -> ArrayMesh:
	var info := _get_method_info(GrassTuftMesh, "get_tuft_lod")
	if not info.is_empty():
		var res = (GrassTuftMesh as Script).call("get_tuft_lod", variant)
		if res is ArrayMesh:
			return res
	return GrassTuftMesh.get_tuft(variant)


static func _get_flower_head_mesh(palette_index: int) -> ArrayMesh:
	var info := _get_method_info(GrassTuftMesh, "get_flower_head")
	if info.is_empty():
		return null
	var arg_count := (info.get("args", []) as Array).size()
	var res = (GrassTuftMesh as Script).call("get_flower_head", palette_index) if arg_count >= 1 else (GrassTuftMesh as Script).call("get_flower_head")
	return res as ArrayMesh


static func _set_wind_direction_locked(dir: Vector2, locked: bool) -> void:
	var info := _get_method_info(WorldWind, "set_direction_locked")
	if not info.is_empty():
		(WorldWind as Script).call("set_direction_locked", dir, locked)
