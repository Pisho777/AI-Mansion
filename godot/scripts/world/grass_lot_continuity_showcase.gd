class_name GrassLotContinuityShowcase
extends Node3D

## Self-contained 3D showcase for 4-lot world-space grass continuity and
## WorldWind 2.0 ocean-foam wind dynamics.
##
## Features 4 adjacent 12x12 m lots (24x24 m total) meeting at (0, 0):
##   NW [-12..0]x[-12..0], NE [0..12]x[-12..0],
##   SW [-12..0]x[0..12],  SE [0..12]x[0..12]
## surrounded by an outer wild border (44x44 m footprint), stylized NatureProps
## (trees & flowering bushes using foliage_wind.gdshader), and a distant meadow.

const FOLIAGE_SHADER := preload("res://shaders/foliage_wind.gdshader")
const LOT_SIZE := 12.0
const SLAB_THICKNESS := 0.30
const OUTER_HALF_EXTENT := 22.0 # 44 x 44 m outer wild border (within 32..48 m)

const LOT_DEFS: Dictionary = {
	"NW": Vector2(-6.0, -6.0),
	"NE": Vector2(6.0, -6.0),
	"SW": Vector2(-6.0, 6.0),
	"SE": Vector2(6.0, 6.0),
}

const CAMERA_PRESETS: Dictionary = {
	"high_seam": {"pos": Vector3(14.5, 13.5, 14.5), "target": Vector3(0.0, 0.0, 0.0), "fov": 42.0},
	"low_seam": {"pos": Vector3(-5.5, 0.58, 6.2), "target": Vector3(2.4, 0.25, -3.8), "fov": 42.0},
	"lod_far": {"pos": Vector3(0.0, 9.5, 22.0), "target": Vector3(0.0, 0.0, -6.0), "fov": 46.0},
	"wind_overview": {"pos": Vector3(15.5, 12.5, 16.5), "target": Vector3(0.0, 0.4, -1.5), "fov": 42.0},
}

const LIGHTING_HOURS: Dictionary = {
	"day": 13.5,
	"dusk": 18.0,
	"night": 22.0,
}

var camera: Camera3D
var sun: DirectionalLight3D
var world_env: WorldEnvironment
var lots_root: Node3D
var grass_field: GrassField

var auto_tick_wind: bool = true
var current_lot_mode: String = "identical"
var current_camera_preset: String = "high_seam"
var current_lighting_preset: String = "day"
var current_wind_preset: String = "breeze"

var _built: bool = false
var _lot_meshes: Dictionary = {} # String -> MeshInstance3D
var _outer_root: Node3D
var _props_root: Node3D
var _hud_layer: CanvasLayer
var _hud_label: Label
var _se_toggled_wild: bool = false


func _ready() -> void:
	build_scene()


func build_scene() -> void:
	if _built:
		return
	_built = true
	name = "GrassLotContinuityShowcase"
	_setup_environment()
	_setup_camera()
	_build_distant_meadow()
	_build_lots_and_outer_border()
	_build_foliage_props()
	_setup_grass_field()
	_build_hud()
	set_lighting_preset("day")
	configure_lots("identical")
	set_camera_preset("high_seam")
	set_wind_preset("breeze")


func _process(delta: float) -> void:
	var dt := minf(delta, 0.05)
	if auto_tick_wind:
		WorldWind.tick(dt)
	_update_hud()


func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey):
		return
	var ke := event as InputEventKey
	if not ke.pressed or ke.echo:
		return
	match ke.keycode:
		KEY_1:
			set_camera_preset("high_seam")
		KEY_2:
			set_camera_preset("low_seam")
		KEY_3:
			set_camera_preset("lod_far")
		KEY_4:
			set_camera_preset("wind_overview")
		KEY_5:
			configure_lots("identical")
		KEY_6:
			configure_lots("different_seeds")
		KEY_7:
			configure_lots("different_densities")
		KEY_8:
			configure_lots("different_masks")
		KEY_9:
			configure_lots("runtime_change")
		KEY_F1:
			set_lighting_preset("day")
		KEY_F2:
			set_lighting_preset("dusk")
		KEY_F3:
			set_lighting_preset("night")
		KEY_Z:
			set_wind_preset("off")
		KEY_B:
			set_wind_preset("breeze")
		KEY_M:
			set_wind_preset("moderate_gust")
		KEY_G:
			set_wind_preset("strong_global")
		KEY_O:
			set_wind_preset("overlap")
		KEY_N:
			set_wind_preset("dir_north")
		KEY_W:
			set_wind_preset("dir_west")
		KEY_R:
			set_wind_preset("return_breeze")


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
	sun.directional_shadow_max_distance = 65.0
	add_child(sun)


func _setup_camera() -> void:
	camera = Camera3D.new()
	camera.name = "ShowcaseCamera"
	camera.current = true
	camera.near = 0.08
	camera.far = 160.0
	add_child(camera)


func _build_distant_meadow() -> void:
	var meadow := MeshInstance3D.new()
	meadow.name = "DistantMeadowGround"
	var plane := PlaneMesh.new()
	plane.size = Vector2(96.0, 96.0)
	plane.subdivide_width = 24
	plane.subdivide_depth = 24
	meadow.mesh = plane
	meadow.position = Vector3(0.0, -0.008, 0.0)
	meadow.material_override = GrassField.ground_material(Color(0.94, 0.96, 0.90))
	meadow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(meadow)


func _build_lots_and_outer_border() -> void:
	lots_root = Node3D.new()
	lots_root.name = "LotsRoot"
	add_child(lots_root)

	var shared_ground_mat := GrassField.ground_material(Color.WHITE)

	for key_v in LOT_DEFS.keys():
		var key := str(key_v)
		var center: Vector2 = LOT_DEFS[key] as Vector2
		var mi := MeshInstance3D.new()
		mi.name = "Lot_%s" % key
		var bm := BoxMesh.new()
		bm.size = Vector3(LOT_SIZE, SLAB_THICKNESS, LOT_SIZE)
		mi.mesh = bm
		mi.position = Vector3(center.x, -SLAB_THICKNESS * 0.5, center.y)
		mi.material_override = shared_ground_mat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi.set_meta(GroundCoverMask.TAG, "grass")
		mi.set_meta("grass_density", 1.0)
		mi.set_meta("lot_id", key)
		lots_root.add_child(mi)
		_lot_meshes[key] = mi

	# Outer wild border forming a 44x44 m footprint around the 24x24 m core lots.
	_outer_root = Node3D.new()
	_outer_root.name = "OuterWildBorder"
	lots_root.add_child(_outer_root)

	var outer_band := OUTER_HALF_EXTENT - LOT_SIZE # 10 m border around [-12..12]
	var core_span := LOT_SIZE * 2.0 # 24 m
	var full_span := OUTER_HALF_EXTENT * 2.0 # 44 m
	var strip_defs: Array[Dictionary] = [
		{"name": "OuterNorth", "size": Vector2(full_span, outer_band), "pos": Vector2(0.0, -(LOT_SIZE + outer_band * 0.5))},
		{"name": "OuterSouth", "size": Vector2(full_span, outer_band), "pos": Vector2(0.0, LOT_SIZE + outer_band * 0.5)},
		{"name": "OuterWest", "size": Vector2(outer_band, core_span), "pos": Vector2(-(LOT_SIZE + outer_band * 0.5), 0.0)},
		{"name": "OuterEast", "size": Vector2(outer_band, core_span), "pos": Vector2(LOT_SIZE + outer_band * 0.5, 0.0)},
	]
	for sd in strip_defs:
		var s_size: Vector2 = sd["size"] as Vector2
		var s_pos: Vector2 = sd["pos"] as Vector2
		var smi := MeshInstance3D.new()
		smi.name = str(sd["name"])
		var sbm := BoxMesh.new()
		sbm.size = Vector3(s_size.x, SLAB_THICKNESS, s_size.y)
		smi.mesh = sbm
		smi.position = Vector3(s_pos.x, -SLAB_THICKNESS * 0.5, s_pos.y)
		smi.material_override = shared_ground_mat
		smi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		smi.set_meta(GroundCoverMask.TAG, "grass_wild")
		smi.set_meta("grass_density", 0.85)
		_outer_root.add_child(smi)


func _build_foliage_props() -> void:
	_props_root = Node3D.new()
	_props_root.name = "FoliageProps"
	add_child(_props_root)

	var tree_specs: Array[Dictionary] = [
		{"name": "TreeNW", "rel": "trees/common_tree_1.glb", "pos": Vector3(-15.5, 0.0, -14.8), "yaw": 24.0, "scale": 0.62},
		{"name": "TreeNE", "rel": "trees/common_tree_2.glb", "pos": Vector3(15.2, 0.0, -14.2), "yaw": -58.0, "scale": 0.58},
		{"name": "TreeSW", "rel": "trees/common_tree_5.glb", "pos": Vector3(-15.8, 0.0, 9.5), "yaw": 112.0, "scale": 0.56},
		{"name": "TreeSE", "rel": "trees/pine_1.glb", "pos": Vector3(16.2, 0.0, -4.2), "yaw": -18.0, "scale": 0.64},
	]
	for ts in tree_specs:
		var tpos: Vector3 = ts["pos"] as Vector3
		var tname: String = str(ts["name"])
		var spawned := NatureProps.spawn(_props_root, str(ts["rel"]), tpos, float(ts["yaw"]), float(ts["scale"]), 0.0, tname)
		if spawned == null:
			_spawn_fallback_foliage(_props_root, tname, tpos, 3.8, Color(0.24, 0.52, 0.24))

	var bush_specs: Array[Dictionary] = [
		{"name": "BushW", "rel": "bushes/bush_common_flowers.glb", "pos": Vector3(-13.8, 0.0, -5.6), "yaw": 15.0, "scale": 0.92},
		{"name": "BushE", "rel": "bushes/bush_common_flowers.glb", "pos": Vector3(13.8, 0.0, 6.4), "yaw": -74.0, "scale": 0.88},
		{"name": "BushN", "rel": "bushes/bush_common.glb", "pos": Vector3(4.5, 0.0, -13.8), "yaw": 48.0, "scale": 0.85},
		{"name": "BushS", "rel": "bushes/bush_common_flowers.glb", "pos": Vector3(-6.2, 0.0, 13.6), "yaw": 135.0, "scale": 0.90},
	]
	for bs in bush_specs:
		var bpos: Vector3 = bs["pos"] as Vector3
		var bname: String = str(bs["name"])
		var bspawn := NatureProps.spawn(_props_root, str(bs["rel"]), bpos, float(bs["yaw"]), float(bs["scale"]), 0.0, bname)
		if bspawn == null:
			_spawn_fallback_foliage(_props_root, bname, bpos, 1.4, Color(0.32, 0.62, 0.28))


func _spawn_fallback_foliage(parent: Node3D, node_name: String, pos: Vector3, height: float, tint: Color) -> void:
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	holder.set_meta("nature_prop", "fallback")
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


func _setup_grass_field() -> void:
	grass_field = GrassField.new()
	grass_field.mask.include_building_footprints = false
	grass_field.density = float(GrassField.DENSITY_BY_QUALITY.get("high", 17.0))
	add_child(grass_field)
	grass_field.setup(lots_root, null)
	grass_field.set_process(auto_tick_wind)


func set_auto_tick_wind(enabled: bool) -> void:
	auto_tick_wind = enabled
	if grass_field != null:
		grass_field.set_process(enabled)


func configure_lots(mode: String) -> void:
	var key := mode.to_lower()
	current_lot_mode = key
	match key:
		"identical":
			_set_lot_config("NW", "grass", 1.0, 0)
			_set_lot_config("NE", "grass", 1.0, 0)
			_set_lot_config("SW", "grass", 1.0, 0)
			_set_lot_config("SE", "grass", 1.0, 0)
			_se_toggled_wild = false
		"different_seeds":
			_set_lot_config("NW", "grass", 1.0, 101)
			_set_lot_config("NE", "grass", 1.0, 202)
			_set_lot_config("SW", "grass", 1.0, 303)
			_set_lot_config("SE", "grass", 1.0, 404)
			_se_toggled_wild = false
		"different_densities":
			_set_lot_config("NW", "grass", 1.0, 0)
			_set_lot_config("NE", "grass", 0.45, 0)
			_set_lot_config("SW", "grass", 1.0, 0)
			_set_lot_config("SE", "grass", 0.75, 0)
			_se_toggled_wild = false
		"different_masks":
			_set_lot_config("NW", "grass", 1.0, 0)
			_set_lot_config("NE", "grass_wild", 1.0, 0)
			_set_lot_config("SW", "grass", 1.0, 0)
			_set_lot_config("SE", "grass_wild", 1.0, 0)
			_se_toggled_wild = false
		"runtime_change":
			_set_lot_config("NW", "grass", 1.0, 0)
			_set_lot_config("NE", "grass", 1.0, 0)
			_set_lot_config("SW", "grass", 1.0, 0)
			_se_toggled_wild = not _se_toggled_wild
			if _se_toggled_wild:
				_set_lot_config("SE", "grass_wild", 0.5, 0)
			else:
				_set_lot_config("SE", "grass", 1.0, 0)
		_:
			_set_lot_config("NW", "grass", 1.0, 0)
			_set_lot_config("NE", "grass", 1.0, 0)
			_set_lot_config("SW", "grass", 1.0, 0)
			_set_lot_config("SE", "grass", 1.0, 0)
			_se_toggled_wild = false

	if grass_field != null and is_inside_tree():
		grass_field.rebuild()


func _set_lot_config(lot_key: String, cover_tag: String, lot_density: float, seed_val: int) -> void:
	if not _lot_meshes.has(lot_key):
		return
	var mi := _lot_meshes[lot_key] as MeshInstance3D
	if mi == null:
		return
	mi.set_meta(GroundCoverMask.TAG, cover_tag)
	mi.set_meta("grass_density", lot_density)
	if seed_val != 0:
		mi.set_meta("lot_seed", seed_val)
	elif mi.has_meta("lot_seed"):
		mi.remove_meta("lot_seed")


func get_lot_node(lot_key: String) -> MeshInstance3D:
	return _lot_meshes.get(lot_key, null) as MeshInstance3D


func get_grass_field() -> GrassField:
	return grass_field


func get_tuft_count() -> int:
	return grass_field.get_tuft_count() if grass_field != null else 0


func get_flower_count() -> int:
	return grass_field.get_flower_count() if grass_field != null else 0


func get_quadrant_tuft_counts(margin: float = 1.0) -> Dictionary:
	var counts: Dictionary = {"NW": 0, "NE": 0, "SW": 0, "SE": 0}
	if grass_field == null:
		return counts
	var positions := grass_field.get_tuft_positions()
	var lo := margin
	var hi := LOT_SIZE - margin
	for p in positions:
		var ax := absf(p.x)
		var az := absf(p.z)
		if ax < lo or ax > hi or az < lo or az > hi:
			continue
		if p.x < 0.0 and p.z < 0.0:
			counts["NW"] = int(counts["NW"]) + 1
		elif p.x > 0.0 and p.z < 0.0:
			counts["NE"] = int(counts["NE"]) + 1
		elif p.x < 0.0 and p.z > 0.0:
			counts["SW"] = int(counts["SW"]) + 1
		elif p.x > 0.0 and p.z > 0.0:
			counts["SE"] = int(counts["SE"]) + 1
	return counts


func set_camera_preset(preset: String) -> void:
	var key := preset.to_lower()
	if not CAMERA_PRESETS.has(key):
		key = "high_seam"
	current_camera_preset = key
	var cfg: Dictionary = CAMERA_PRESETS[key] as Dictionary
	if camera != null:
		camera.fov = float(cfg["fov"])
		camera.look_at_from_position(cfg["pos"] as Vector3, cfg["target"] as Vector3, Vector3.UP)


func set_camera_look(pos: Vector3, target: Vector3, fov: float = 40.0) -> void:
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


func set_wind_preset(preset: String) -> void:
	var key := preset.to_lower()
	current_wind_preset = key
	match key:
		"off":
			WorldWind.set_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(0.0, 1.0, WorldWind.DEFAULT_DIRECTION)
			WorldWind.tick(0.0)
		"breeze":
			WorldWind.set_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
			WorldWind.tick(0.05)
		"moderate_gust":
			WorldWind.set_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
			_call_world_wind("trigger_moderate_gust", [0.95])
			_step_wind(0.45, 0.05)
		"two_gusts":
			WorldWind.set_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
			_call_world_wind("trigger_moderate_gust", [0.90])
			_step_wind(1.10, 0.05)
			_call_world_wind("trigger_moderate_gust", [1.0])
			_step_wind(0.35, 0.05)
		"strong_global":
			WorldWind.set_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(1.2, 1.1, WorldWind.DEFAULT_DIRECTION)
			_call_world_wind("trigger_strong_wind", [1.0])
			_step_wind(0.85, 0.05)
		"overlap":
			WorldWind.set_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(1.15, 1.1, WorldWind.DEFAULT_DIRECTION)
			_call_world_wind("trigger_strong_wind", [1.0])
			_call_world_wind("trigger_moderate_gust", [0.95])
			_step_wind(0.75, 0.05)
		"dir_north":
			WorldWind.apply(1.35, 1.1, Vector2(0.0, -1.0))
			WorldWind.set_direction_locked(Vector2(0.0, -1.0), true)
			_call_world_wind("trigger_moderate_gust", [0.9])
			_step_wind(0.65, 0.05)
		"dir_west":
			WorldWind.apply(1.35, 1.1, Vector2(-1.0, 0.0))
			WorldWind.set_direction_locked(Vector2(-1.0, 0.0), true)
			_call_world_wind("trigger_moderate_gust", [0.9])
			_step_wind(0.65, 0.05)
		"return_breeze":
			if _has_world_wind_method("reset_to_breeze"):
				_call_world_wind("reset_to_breeze", [])
				_step_wind(2.50, 0.05)
			else:
				WorldWind.set_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
				WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
				WorldWind.tick(0.05)
		_:
			WorldWind.set_direction_locked(WorldWind.DEFAULT_DIRECTION, false)
			WorldWind.apply(1.0, 1.0, WorldWind.DEFAULT_DIRECTION)
			WorldWind.tick(0.05)


func _step_wind(duration: float, dt: float) -> void:
	var steps := maxi(1, int(round(duration / maxf(dt, 0.01))))
	for _i in range(steps):
		WorldWind.tick(dt)


func _build_hud() -> void:
	_hud_layer = CanvasLayer.new()
	_hud_layer.name = "ShowcaseHUD"
	add_child(_hud_layer)

	var panel := PanelContainer.new()
	panel.position = Vector2(14, 14)
	_hud_layer.add_child(panel)

	_hud_label = Label.new()
	_hud_label.text = "Lot Continuity & WorldWind 2.0 Showcase"
	panel.add_child(_hud_label)


func set_hud_visible(show_hud: bool) -> void:
	if _hud_layer != null:
		_hud_layer.visible = show_hud


func _update_hud() -> void:
	if _hud_label == null or not _hud_layer.visible:
		return
	var strong_f: float = WorldWind.strong_strength
	_hud_label.text = (
		"Cam [1-4]: %s | Lots [5-9]: %s | Wind [Z/B/M/G/O/N/W/R]: %s | Light [F1-F3]: %s\n" +
		"Tufts: %d | Flowers: %d | Breeze: %.2f | Gust: %.2f | Strong: %.2f | Dir: (%.2f, %.2f)"
	) % [
		current_camera_preset,
		current_lot_mode,
		current_wind_preset,
		current_lighting_preset,
		get_tuft_count(),
		get_flower_count(),
		WorldWind.breeze_strength,
		WorldWind.gust_strength,
		strong_f,
		WorldWind.current_direction.x,
		WorldWind.current_direction.y,
	]


static func _has_world_wind_method(method_name: String) -> bool:
	for m in (WorldWind as Script).get_script_method_list():
		if str(m.get("name", "")) == method_name:
			return true
	return false


static func _call_world_wind(method_name: String, args: Array) -> void:
	if _has_world_wind_method(method_name):
		(WorldWind as Script).callv(method_name, args)
