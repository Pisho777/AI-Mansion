class_name MansionRooms
extends RefCounted

const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")

## Modular room & resort decorator for the 3-floor AI MANSION (Godot 4.7).
## Instantiates verified .glb furniture, bespoke architectural luxury props,
## accent lighting, POIs, and WorldInteractable anchors inside the Objects node
## of each BuildingLevel (floor-relative y = 0.0 on every storey), plus the
## resort exteriors on the Ground level.
##
## Every seat (chair, armchair, sofa, bench, spa/pool lounger, cinema recliner)
## is registered in "mansion_seats" with verified "seat_info" and >= 0.95 m
## unobstructed clearance on its approach side.

const MODEL_DIR := "res://assets/models/"
const UPPER_Y := 0.0 # floor-relative: every BuildingLevel starts at local y = 0.0
const WATER_SURFACE_SHADER := "res://shaders/water_surface.gdshader"

## Measured local forward unit vector (+Z = away from backrest) for every seating .glb.
const MODEL_LOCAL_FRONT: Dictionary = {
	"furniture_dining_chair.glb": Vector3(0.0, 0.0, 1.0),
	"furniture_armchair_velvet.glb": Vector3(0.0, 0.0, 1.0),
	"chair.glb": Vector3(0.0, 0.0, 1.0),
	"furniture_sofa_emerald.glb": Vector3(0.0, 0.0, 1.0),
	"sofa.glb": Vector3(0.0, 0.0, 1.0),
	"bench_garden.glb": Vector3(0.0, 0.0, 1.0),
}

## Detailed models that hang on a wall and hide with it.
const WALL_MODELS := ["ac_wall", "clock", "whiteboard", "mirror", "range_hood"]

var _model_cache: Dictionary = {}
var _mats := MansionMaterials.new()


## Returns rotation_degrees.y so Basis(UP, deg_to_rad(yaw)) * local_front == normalized_xz(world_dir).
static func yaw_for_world_dir(world_dir: Vector3, filename: String) -> float:
	var target := Vector3(world_dir.x, 0.0, world_dir.z)
	if target.length_squared() < 1e-6:
		return 0.0
	target = target.normalized()
	var lf: Vector3 = MODEL_LOCAL_FRONT.get(filename, Vector3(0.0, 0.0, 1.0))
	var lf_xz := Vector3(lf.x, 0.0, lf.z)
	if lf_xz.length_squared() < 1e-6:
		lf_xz = Vector3(0.0, 0.0, 1.0)
	else:
		lf_xz = lf_xz.normalized()
	return rad_to_deg(atan2(target.x, target.z) - atan2(lf_xz.x, lf_xz.z))


## Height of the top of furniture_tech_desk.glb or of the detailed desk that replaces it.
static func exec_desk_top() -> float:
	return 0.80 if ModelLibrary.detail("desk_exec") != "" else 0.86


## Returns rotation_degrees.y for a seat at `from_pos` to face `target_pos`.
static func yaw_to_face(from_pos: Vector3, target_pos: Vector3, filename: String) -> float:
	return yaw_for_world_dir(target_pos - from_pos, filename)


## Maps a world XZ direction vector to the 8-way character facing string.
static func world_dir_to_8dir(world_dir: Vector3) -> String:
	var xz := Vector3(world_dir.x, 0.0, world_dir.z)
	if xz.length_squared() < 1e-6:
		return "south"
	var angle_deg := rad_to_deg(atan2(xz.x, xz.z))
	var idx := int(round(angle_deg / 45.0))
	const DIRS := ["south", "southeast", "east", "northeast", "north", "northwest", "west", "southwest"]
	return DIRS[posmod(idx, 8)]


func populate_all(levels: Dictionary) -> void:
	if levels.has("basement_1"):
		var b1: Node3D = levels["basement_1"].objects
		_populate_machine_room(b1)
		_populate_vault_gallery(b1)
		_populate_tech_laundry(b1)
		_populate_private_spa(b1)
		_populate_basement_hall(b1)
		_populate_cellar(b1)
		_populate_private_cinema(b1)
		_populate_private_gym(b1)

	if levels.has("floor_1"):
		var f1: Node3D = levels["floor_1"].objects
		_populate_entrance_hall(f1)
		_populate_grand_hall(f1)
		_populate_library(f1)
		_populate_pool_changing(f1)
		_populate_pet_lounge(f1)
		_populate_living_room(f1)
		_populate_kitchen(f1)
		_populate_pantry(f1)
		_populate_powder_room(f1)
		_populate_dining_room(f1)
		_populate_elevator_hall_f1(f1)

	if levels.has("floor_2"):
		var f2: Node3D = levels["floor_2"].objects
		_populate_gallery_and_upper_salon(f2)
		_populate_master_suite(f2)
		_populate_master_closet(f2)
		_populate_master_bath(f2)
		_populate_master_office(f2)
		_populate_guest_suites(f2)
		_populate_maids_lounge(f2)
		_populate_maid_suites(f2)

	if levels.has(WorldLevels.LEVEL_GROUND):
		var solo: Node3D = levels[WorldLevels.LEVEL_GROUND].objects
		_populate_conservatory(solo)
		_populate_pool_terrace(solo)
		_populate_gourmet_pergola(solo)
		_populate_fire_pit(solo)
		_populate_garden(solo)


# ============================================================================
# Core Public / Shared Spawning Helpers
# ============================================================================

func _load_glb(filename: String) -> PackedScene:
	if _model_cache.has(filename):
		return _model_cache[filename]
	var path := filename if filename.begins_with("res://") else MODEL_DIR + filename
	if not ResourceLoader.exists(path):
		push_warning("Missing model asset: " + path)
		return null
	var scene := load(path) as PackedScene
	_model_cache[filename] = scene
	return scene


## `col_size` is in the model's own axes: it turns with `yaw_deg`.
func _spawn_glb(
	parent: Node3D,
	node_name: String,
	filename: String,
	pos: Vector3,
	yaw_deg: float = 0.0,
	scale_vec: Vector3 = Vector3.ONE,
	col_size: Vector3 = Vector3.ZERO
) -> Node3D:
	var detailed := ModelLibrary.pick(filename, node_name)
	var model_file := str(detailed.get("path", filename))
	if float(detailed.get("scale", 0.0)) > 0.0:
		scale_vec = Vector3.ONE * float(detailed["scale"])
	var scene := _load_glb(model_file)
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	holder.rotation_degrees.y = yaw_deg
	parent.add_child(holder)

	if filename == "decor_painting_ornate.glb" or model_file.get_file().get_basename() in WALL_MODELS:
		holder.add_to_group(SmartWallSystem.WALL_MOUNT_GROUP)
	if scene != null:
		var inst := scene.instantiate()
		inst.scale = scale_vec
		holder.add_child(inst)
		if inst is Node3D:
			MeshMerge.merge_instance(inst as Node3D, model_file)

	if col_size != Vector3.ZERO:
		_add_box_collider(holder, col_size, Vector3(0.0, col_size.y * 0.5, 0.0))

	return holder


func _spawn_seat(
	parent: Node3D,
	node_name: String,
	filename: String,
	pos: Vector3,
	face_target: Vector3,
	kind: String = "chair",
	scale_vec: Vector3 = Vector3.ONE,
	col_size: Vector3 = Vector3.ZERO
) -> Node3D:
	var yaw_deg := yaw_to_face(pos, face_target, filename)
	var holder := _spawn_glb(parent, node_name, filename, pos, yaw_deg, scale_vec, col_size)
	var local_front: Vector3 = MODEL_LOCAL_FRONT.get(filename, Vector3(0.0, 0.0, 1.0))
	holder.add_to_group("mansion_seats")
	holder.set_meta("seat_info", {
		"id": node_name,
		"kind": kind,
		"local_seat_offset": Vector3(0.0, 0.16, 0.0),
		"local_approach_offset": (-local_front * 0.85) if kind == "chair" else (local_front * 0.85),
		"local_front": local_front,
	})
	return holder


func _spawn_anchor(
	parent: Node3D,
	node_name: String,
	prompt: String,
	pos: Vector3,
	local_offset: Vector3,
	facing: String,
	anim: String
) -> WorldInteractable:
	var wi := WorldInteractable.new()
	wi.name = node_name
	wi.interact_kind = "anchor"
	wi.title = InteractionPrompt.strip_key(prompt)
	wi.anchor_local_offset = local_offset
	wi.anchor_facing = facing
	wi.anchor_animation = anim
	wi.position = pos
	parent.add_child(wi)
	return wi


func _spawn_light(parent: Node3D, node_name: String, pos: Vector3, color: Color, energy: float, light_range: float) -> OmniLight3D:
	var light := OmniLight3D.new()
	light.name = node_name
	light.position = pos
	light.light_color = color
	light.light_energy = energy
	light.omni_range = light_range
	light.omni_attenuation = 1.4
	light.shadow_enabled = false
	light.set_meta("base_energy", energy)
	var outdoor := (
		node_name.begins_with("Streetlamp")
		or node_name.begins_with("Poste")
		or node_name.begins_with("Garden")
		or node_name.begins_with("Gazebo")
		or node_name.begins_with("Gourmet")
		or node_name.begins_with("FirePit")
	)
	light.set_meta("night_lamp", outdoor)
	light.add_to_group("dynamic_lights")
	parent.add_child(light)
	return light


func _room(parent: Node3D, node_name: String) -> Node3D:
	var g := Node3D.new()
	g.name = node_name
	parent.add_child(g)
	return g


func _info(parent: Node3D, node_name: String, title: String, detail: String, pos: Vector3) -> void:
	var info := WorldInteractable.new()
	info.name = node_name
	info.interact_kind = "storage"
	info.title = title
	info.detail_text = detail
	info.position = pos
	parent.add_child(info)


# ============================================================================
# Bespoke Luxury Prop Builders
# ============================================================================

func _add_box_collider(parent: Node3D, size: Vector3, offset: Vector3) -> void:
	var body := StaticBody3D.new()
	body.name = "Col"
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	body.position = offset
	body.add_child(col)
	parent.add_child(body)


func _box_prop(parent: Node3D, node_name: String, pos: Vector3, size: Vector3, mat: Material, with_col: bool = true) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.name = node_name
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	if with_col:
		_add_box_collider(mi, size, Vector3.ZERO)
	return mi


func _cyl_prop(parent: Node3D, node_name: String, pos: Vector3, radius: float, height: float, mat: Material, with_col: bool = false) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.name = node_name
	var cm := CylinderMesh.new()
	cm.top_radius = radius
	cm.bottom_radius = radius
	cm.height = height
	mi.mesh = cm
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	if with_col:
		var body := StaticBody3D.new()
		body.name = "Col"
		var col := CollisionShape3D.new()
		var shape := CylinderShape3D.new()
		shape.radius = radius
		shape.height = height
		col.shape = shape
		body.add_child(col)
		mi.add_child(body)
	return mi


## A detailed BlenderKit model with no older version, or null when its file is missing
## (BK-ASSETS). `col` is the size of its collider, none by default.
func _spawn_detail(parent: Node3D, node_name: String, slot: String, pos: Vector3, yaw_deg: float = 0.0, scale_vec: Vector3 = Vector3.ONE, col: Vector3 = Vector3.ZERO) -> Node3D:
	var path := ModelLibrary.detail(slot)
	return null if path == "" else _spawn_glb(parent, node_name, path, pos, yaw_deg, scale_vec, col)


## Shows a detailed model in place of props built from boxes. The boxes stay in the tree,
## hidden, so their names and colliders (and the routes around them) do not change.
func _swap_props(parent: Node3D, old_names: Array, slot: String, pos: Vector3, yaw_deg: float = 0.0, scale_vec: Vector3 = Vector3.ONE) -> void:
	if _spawn_detail(parent, str(old_names[0]) + "_Detail", slot, pos, yaw_deg, scale_vec) == null:
		return
	for old: String in old_names:
		(parent.get_node(old) as Node3D).visible = false


## A bust on a stone pedestal in place of the first statue model.
func _spawn_statue(parent: Node3D, node_name: String, pos: Vector3, yaw_deg: float, scale_vec: Vector3, col: Vector3, bust: String, base_y: float = 0.0) -> void:
	var holder := _spawn_glb(parent, node_name, "decor_statue_pedestal.glb", pos, yaw_deg, scale_vec, col)
	if ModelLibrary.detail(bust) == "" or ModelLibrary.detail("pedestal") == "":
		return
	(holder.get_child(0) as Node3D).visible = false
	_spawn_detail(holder, "Pedestal", "pedestal", Vector3(0.0, base_y, 0.0))
	_spawn_detail(holder, "Bust", bust, Vector3(0.0, base_y + 1.1, 0.0))


func _spawn_poi(parent: Node3D, poi_id: String, pos: Vector3, approach_offset: Vector3, anim: String = "idle") -> void:
	var n := Node3D.new()
	n.name = "POI_" + poi_id
	n.position = pos
	n.add_to_group("mansion_pois")
	n.set_meta("poi_info", {
		"id": poi_id,
		"local_approach_offset": approach_offset,
		"anim": anim,
	})
	parent.add_child(n)


func _spawn_lounger(parent: Node3D, node_name: String, pos: Vector3, face_target: Vector3, cushion_color: Color) -> Node3D:
	## Registers via _spawn_seat with kind="lounger" and adds a tailored resort cushion pad.
	var holder := _spawn_seat(parent, node_name, "bench_garden.glb", pos, face_target, "lounger", Vector3(0.68, 0.72, 1.15), Vector3(0.85, 0.95, 0.92))
	if not ModelLibrary.pick("bench_garden.glb", node_name).is_empty():
		return holder
	var pad_mat := _mats.get_pbr_mat("lounger_pad_" + cushion_color.to_html(false), cushion_color, 0.78)
	_box_prop(holder, "CushionPad", Vector3(0.0, 0.36, 0.04), Vector3(0.84, 0.09, 0.82), pad_mat, false)
	_box_prop(holder, "PillowRoll", Vector3(0.0, 0.46, -0.26), Vector3(0.66, 0.10, 0.22), _mats.ivory_stone(), false)
	return holder


func _spawn_bed_nightstands(parent: Node3D, prefix: String, bed_file: String, bed_pos: Vector3, yaw_deg: float, scale_vec: Vector3 = Vector3.ONE, offset_dist: float = 1.28) -> void:
	var col_sz := Vector3(2.3, 2.3, 1.8) if bed_file == "furniture_bed_canopy.glb" else Vector3(1.85, 1.1, 2.15)
	_spawn_glb(parent, prefix + "_Bed", bed_file, bed_pos, yaw_deg, scale_vec, col_sz)
	var basis_y := Basis(Vector3.UP, deg_to_rad(yaw_deg))
	var side_dir := basis_y * Vector3(0.0, 0.0, 1.0)
	var back_dir := basis_y * Vector3(-1.0, 0.0, 0.0) if bed_file == "furniture_bed_canopy.glb" else (basis_y * Vector3(0.0, 0.0, -1.0))
	if bed_file != "furniture_bed_canopy.glb":
		side_dir = basis_y * Vector3(1.0, 0.0, 0.0)
	var wood := _mats.walnut_wood()
	var shade := _mats.get_pbr_mat("bedside_shade", Color(0.98, 0.90, 0.74), 0.45, 0.0, Color(1.0, 0.78, 0.42), 0.9)
	for s_sign: float in [-1.0, 1.0]:
		var npos: Vector3 = bed_pos + side_dir * (s_sign * offset_dist) + back_dir * 0.75
		_box_prop(parent, "%s_Nightstand_%s" % [prefix, "L" if s_sign < 0.0 else "R"], npos + Vector3(0.0, 0.28, 0.0), Vector3(0.52, 0.56, 0.52), wood, true)
		_cyl_prop(parent, "%s_LampBase_%s" % [prefix, "L" if s_sign < 0.0 else "R"], npos + Vector3(0.0, 0.64, 0.0), 0.06, 0.16, _mats.brass(), false)
		_cyl_prop(parent, "%s_LampShade_%s" % [prefix, "L" if s_sign < 0.0 else "R"], npos + Vector3(0.0, 0.80, 0.0), 0.15, 0.20, shade, false)
		var side := "L" if s_sign < 0.0 else "R"
		_swap_props(parent, ["%s_Nightstand_%s" % [prefix, side], "%s_LampBase_%s" % [prefix, side], "%s_LampShade_%s" % [prefix, side]],
			"nightstand", npos, rad_to_deg(atan2(-back_dir.x, -back_dir.z)))


func _spawn_pedestal_case(parent: Node3D, node_name: String, pos: Vector3, orb_color: Color) -> void:
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	parent.add_child(holder)
	_box_prop(holder, "Plinth", Vector3(0.0, 0.52, 0.0), Vector3(0.75, 1.04, 0.75), _mats.ivory_stone(), true)
	var glass := StandardMaterial3D.new()
	glass.albedo_color = Color(0.78, 0.92, 0.98, 0.26)
	glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass.roughness = 0.08
	_box_prop(holder, "GlassCase", Vector3(0.0, 1.38, 0.0), Vector3(0.64, 0.68, 0.64), glass, false)
	var trophy_mat := _mats.get_pbr_mat("trophy_" + orb_color.to_html(false), orb_color, 0.2, 0.85, orb_color, 0.7)
	_cyl_prop(holder, "ArtifactBase", Vector3(0.0, 1.12, 0.0), 0.16, 0.14, _mats.gold_trim(), false)
	var orb := MeshInstance3D.new()
	orb.name = "ArtifactOrb"
	var sm := SphereMesh.new()
	sm.radius = 0.14
	sm.height = 0.28
	orb.mesh = sm
	orb.material_override = trophy_mat
	orb.position = Vector3(0.0, 1.34, 0.0)
	holder.add_child(orb)
	_spawn_light(holder, node_name + "_Light", Vector3(0.0, 1.75, 0.0), orb_color, 0.65, 3.2)


func _spawn_wine_rack(parent: Node3D, node_name: String, pos: Vector3, yaw_deg: float, width: float = 2.0, height: float = 2.65) -> void:
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	holder.rotation_degrees.y = yaw_deg
	parent.add_child(holder)
	var walnut := _mats.walnut_wood()
	var glow := _mats.get_pbr_mat("wine_led", Color(1.0, 0.74, 0.36), 0.3, 0.0, Color(1.0, 0.68, 0.28), 1.0)
	var bottle_mat := _mats.get_pbr_mat("wine_bottle", Color(0.12, 0.24, 0.14), 0.25, 0.2)
	_box_prop(holder, "Back", Vector3(0.0, height * 0.5, -0.20), Vector3(width, height, 0.06), walnut, false)
	_box_prop(holder, "LedStrip", Vector3(0.0, height - 0.12, -0.08), Vector3(width - 0.12, 0.05, 0.05), glow, false)
	for row in range(5):
		var sy := 0.22 + float(row) * 0.48
		_box_prop(holder, "Shelf_%d" % row, Vector3(0.0, sy, 0.0), Vector3(width, 0.04, 0.44), walnut, false)
		for b in range(5):
			var bx := -width * 0.38 + float(b) * (width * 0.19)
			var bm := _cyl_prop(holder, "Bottle_%d_%d" % [row, b], Vector3(bx, sy + 0.11, 0.02), 0.045, 0.24, bottle_mat, false)
			bm.rotation_degrees.x = 90.0
	_add_box_collider(holder, Vector3(width, height, 0.48), Vector3(0.0, height * 0.5, 0.0))


func _spawn_treadmill(parent: Node3D, node_name: String, pos: Vector3, yaw_deg: float) -> void:
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	holder.rotation_degrees.y = yaw_deg
	parent.add_child(holder)
	var frame := _mats.get_pbr_mat("gym_metal", Color(0.14, 0.15, 0.18), 0.35, 0.65)
	var belt := _mats.get_pbr_mat("gym_belt", Color(0.07, 0.07, 0.09), 0.85, 0.0)
	_box_prop(holder, "Deck", Vector3(0.0, 0.11, 0.0), Vector3(0.84, 0.16, 1.82), frame, false)
	_box_prop(holder, "Belt", Vector3(0.0, 0.20, 0.06), Vector3(0.66, 0.02, 1.56), belt, false)
	_box_prop(holder, "PostL", Vector3(-0.36, 0.72, -0.72), Vector3(0.08, 1.15, 0.10), frame, false)
	_box_prop(holder, "PostR", Vector3(0.36, 0.72, -0.72), Vector3(0.08, 1.15, 0.10), frame, false)
	_box_prop(holder, "Console", Vector3(0.0, 1.24, -0.72), Vector3(0.82, 0.24, 0.30), frame, false)
	_box_prop(holder, "Screen", Vector3(0.0, 1.30, -0.58), Vector3(0.46, 0.14, 0.03), _mats.tech_cyan_glow(), false)
	_add_box_collider(holder, Vector3(0.90, 1.40, 1.90), Vector3(0.0, 0.70, 0.0))


func _spawn_shower_booth(parent: Node3D, node_name: String, pos: Vector3, size_xz: Vector2) -> void:
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	parent.add_child(holder)
	var glass := StandardMaterial3D.new()
	glass.albedo_color = Color(0.76, 0.90, 0.96, 0.24)
	glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass.roughness = 0.06
	_box_prop(holder, "Tray", Vector3(0.0, 0.03, 0.0), Vector3(size_xz.x, 0.06, size_xz.y), _mats.ivory_stone(), false)
	_box_prop(holder, "GlassSide", Vector3(size_xz.x * 0.5, 1.15, 0.0), Vector3(0.04, 2.3, size_xz.y), glass, true)
	_cyl_prop(holder, "RainHead", Vector3(0.0, 2.28, -size_xz.y * 0.25), 0.18, 0.04, _mats.brass(), false)
	_cyl_prop(holder, "Pipe", Vector3(0.0, 1.50, -size_xz.y * 0.42), 0.025, 1.6, _mats.brass(), false)


func _spawn_parasol(parent: Node3D, node_name: String, pos: Vector3, canopy_color: Color) -> void:
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	parent.add_child(holder)
	_cyl_prop(holder, "Pole", Vector3(0.0, 1.32, 0.0), 0.045, 2.64, _mats.walnut_wood(), false)
	var cmat := _mats.get_pbr_mat("parasol_" + canopy_color.to_html(false), canopy_color, 0.72)
	var top := MeshInstance3D.new()
	top.name = "Canopy"
	var cm := CylinderMesh.new()
	cm.top_radius = 0.08
	cm.bottom_radius = 1.55
	cm.height = 0.48
	cm.radial_segments = 8
	top.mesh = cm
	top.material_override = cmat
	top.position = Vector3(0.0, 2.52, 0.0)
	holder.add_child(top)
	_swap_props(holder, ["Pole", "Canopy"], "parasol", Vector3.ZERO)


func _spawn_water_basin(parent: Node3D, node_name: String, pos: Vector3, size_xz: Vector2, shallow: Color, deep: Color) -> void:
	var mi := MeshInstance3D.new()
	mi.name = node_name
	var pm := PlaneMesh.new()
	pm.size = size_xz
	pm.subdivide_width = 16
	pm.subdivide_depth = 12
	mi.mesh = pm
	mi.position = pos
	var sh := load(WATER_SURFACE_SHADER) as Shader
	if sh != null:
		var mat := ShaderMaterial.new()
		mat.shader = sh
		var rad := maxf(size_xz.x, size_xz.y) * 0.5
		mat.set_shader_parameter("basin_radius", rad)
		mat.set_shader_parameter("ring_radius", rad * 0.55)
		mat.set_shader_parameter("shallow_color", shallow)
		mat.set_shader_parameter("deep_color", deep)
		mi.material_override = mat
	else:
		mi.material_override = _mats.water_glow()
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)


# ============================================================================
# SUBSOLO (levels["basement_1"], storey -1)
# ============================================================================

func _populate_machine_room(parent: Node3D) -> void:
	## X: -20.0..-11.5, Z: -10.0..+1.5
	var g := _room(parent, "Room_MachineRoom")
	var steel := _mats.get_pbr_mat("mach_steel", Color(0.18, 0.21, 0.24), 0.45, 0.65)
	var blue_pump := _mats.get_pbr_mat("mach_blue", Color(0.14, 0.42, 0.68), 0.35, 0.4)
	var copper := _mats.get_pbr_mat("mach_copper", Color(0.72, 0.44, 0.24), 0.35, 0.75)

	# 3 quiet generator cabinets along North wall
	for i in range(3):
		var gx := -18.5 + float(i) * 1.95
		_box_prop(g, "Generator_%d" % i, Vector3(gx, 1.05, -9.0), Vector3(1.35, 2.1, 0.9), steel, true)
		_box_prop(g, "GenLED_%d" % i, Vector3(gx, 1.65, -8.53), Vector3(0.42, 0.08, 0.03), _mats.tech_cyan_glow(), false)

	# Water pump manifolds with pipes & pressure gauges along West wall
	for i in range(3):
		var pz := -7.0 + float(i) * 2.0
		_cyl_prop(g, "WaterPump_%d" % i, Vector3(-19.2, 0.45, pz), 0.32, 0.9, blue_pump, true)
		_cyl_prop(g, "PumpPipe_%d" % i, Vector3(-19.2, 1.45, pz), 0.07, 1.4, copper, false)
		_cyl_prop(g, "PressureGauge_%d" % i, Vector3(-18.95, 1.55, pz), 0.11, 0.06, _mats.ivory_stone(), false).rotation_degrees.z = 90.0

	# Twin HVAC air handler units
	_box_prop(g, "HVAC_Unit_1", Vector3(-13.6, 1.15, -8.5), Vector3(1.1, 2.3, 1.1), steel, true)
	_box_prop(g, "HVAC_Unit_2", Vector3(-12.3, 1.15, -8.5), Vector3(1.0, 2.3, 1.1), steel, true)

	# Backup compute / NAS rack
	_box_prop(g, "BackupNASRack", Vector3(-12.5, 1.05, -5.0), Vector3(0.85, 2.1, 0.95), steel, true)
	_box_prop(g, "NASStatusLED", Vector3(-12.95, 1.45, -5.0), Vector3(0.03, 0.95, 0.52), _mats.tech_cyan_glow(), false)

	# Engineer workbench + tool wall + chair (back clear >= 1.8m)
	var bench_pos := Vector3(-17.8, 0.0, -0.4)
	_spawn_glb(g, "EngineerWorkbench", "desk.glb", bench_pos, 180.0, Vector3(1.15, 1.0, 1.0), Vector3(1.55, 0.78, 0.75))
	_box_prop(g, "ToolPegboard", Vector3(-19.65, 1.55, -0.4), Vector3(0.08, 1.1, 1.8), steel, false)
	_spawn_seat(g, "EngineerChair", "chair.glb", Vector3(-17.8, 0.0, -1.55), bench_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_light(g, "MachineRoomLight", Vector3(-15.5, 2.8, -4.5), Color(0.82, 0.92, 1.0), 1.4, 9.5)
	_info(g, "Info_MachineRoom", "Sala das Máquinas & Automação", "Geradores silenciosos, bombas hidráulicas, climatização HVAC e NAS local da mansão.", Vector3(-15.8, 0.0, -4.5))


func _populate_vault_gallery(parent: Node3D) -> void:
	## X: -11.5..-2.0, Z: -10.0..-2.0 + X: -8.0..-2.0, Z: -2.0..1.5
	var g := _room(parent, "Room_VaultGallery")
	var steel := _mats.get_pbr_mat("vault_steel", Color(0.54, 0.57, 0.62), 0.25, 0.88)

	# Armored circular stainless/brass bank vault sculpture against North wall
	var vault_pos := Vector3(-6.75, 0.0, -9.2)
	_box_prop(g, "VaultFrame", vault_pos + Vector3(0.0, 1.35, 0.0), Vector3(2.8, 2.7, 0.55), steel, true)
	var door_disc := _cyl_prop(g, "VaultDoorDisc", vault_pos + Vector3(0.0, 1.35, 0.30), 1.02, 0.20, steel, false)
	door_disc.rotation_degrees.x = 90.0
	var wheel := _cyl_prop(g, "VaultBrassWheel", vault_pos + Vector3(0.0, 1.35, 0.43), 0.38, 0.08, _mats.gold_trim(), false)
	wheel.rotation_degrees.x = 90.0

	# 4 illuminated glass museum pedestals with golden artifacts
	_spawn_pedestal_case(g, "VaultPedestal_NW", Vector3(-9.2, 0.0, -6.5), Color(1.0, 0.82, 0.32))
	_spawn_pedestal_case(g, "VaultPedestal_NE", Vector3(-4.3, 0.0, -6.5), Color(0.45, 0.88, 1.0))
	_spawn_pedestal_case(g, "VaultPedestal_SW", Vector3(-9.2, 0.0, -3.7), Color(1.0, 0.72, 0.35))
	_spawn_pedestal_case(g, "VaultPedestal_SE", Vector3(-4.3, 0.0, -3.7), Color(0.95, 0.52, 0.75))

	# Framed heirloom paintings
	_spawn_glb(g, "VaultPainting_E1", "decor_painting_ornate.glb", Vector3(-2.22, 1.9, -6.2), -90.0)
	_spawn_glb(g, "VaultPainting_E2", "decor_painting_ornate.glb", Vector3(-2.22, 1.9, -3.4), -90.0)
	_spawn_glb(g, "VaultPainting_W1", "decor_painting_ornate.glb", Vector3(-11.28, 1.9, -5.8), 90.0)

	# Security console desk + chair (facing East, >= 3m clear behind)
	var sec_desk := Vector3(-3.4, 0.0, -0.3)
	_spawn_glb(g, "VaultSecurityDesk", "desk.glb", sec_desk, -90.0, Vector3.ONE, Vector3(1.35, 0.78, 0.75))
	WorkstationMonitor.spawn(g, "VaultSecurityPC", sec_desk + Vector3(0.0, 0.80, 0.0), -90.0, 0.85, "mansion_vault_security", "vault", "Console do Cofre")
	_spawn_seat(g, "VaultSecurityChair", "chair.glb", Vector3(-4.55, 0.0, -0.3), sec_desk, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))

	_spawn_light(g, "VaultGalleryLight", Vector3(-6.75, 2.9, -5.2), Color(1.0, 0.86, 0.62), 1.6, 10.0)
	_info(g, "Info_Vault", "Cofre & Galeria de Relíquias", "Cofre blindado e acervo iluminado de troféus e relíquias da AI MANSION.", Vector3(-6.75, 0.0, -7.8))


func _populate_tech_laundry(parent: Node3D) -> void:
	## X: -2.0..4.0, Z: -10.0..1.5
	var g := _room(parent, "Room_TechLaundry")
	var white_enamel := _mats.get_pbr_mat("laundry_white", Color(0.92, 0.93, 0.95), 0.28, 0.15)
	var dark_drum := _mats.get_pbr_mat("laundry_drum", Color(0.14, 0.16, 0.20), 0.15, 0.6)
	var granite := _mats.get_pbr_mat("laundry_granite", Color(0.32, 0.34, 0.37), 0.32, 0.1)

	# 3 modern front-loading washer/dryer units along North wall
	for i in range(3):
		var wx := -0.7 + float(i) * 1.5
		_box_prop(g, "WasherDryer_%d" % i, Vector3(wx, 0.55, -9.0), Vector3(0.85, 1.1, 0.82), white_enamel, true)
		var drum := _cyl_prop(g, "WasherDoor_%d" % i, Vector3(wx, 0.52, -8.56), 0.26, 0.06, dark_drum, false)
		drum.rotation_degrees.x = 90.0
		_box_prop(g, "WasherPanel_%d" % i, Vector3(wx, 0.96, -8.57), Vector3(0.60, 0.12, 0.03), _mats.tech_cyan_glow(), false)
		_swap_props(g, ["WasherDryer_%d" % i, "WasherDoor_%d" % i, "WasherPanel_%d" % i], "washer", Vector3(wx, 0.0, -9.0), 0.0, Vector3(1.15, 1.1, 1.0))

	# Folding granite counter + sink on East wall
	_box_prop(g, "LaundryCounter", Vector3(3.2, 0.45, -5.5), Vector3(0.85, 0.90, 3.2), white_enamel, true)
	_box_prop(g, "LaundryTop", Vector3(3.2, 0.92, -5.5), Vector3(0.90, 0.06, 3.26), granite, false)
	_cyl_prop(g, "LaundryFaucet", Vector3(3.35, 1.12, -5.5), 0.03, 0.34, _mats.brass(), false)

	# Linen rolling carts & storage shelving along West wall
	_spawn_glb(g, "LaundryShelf_1", "bookshelf.glb", Vector3(-1.55, 0.0, -4.5), 90.0, Vector3(0.9, 0.9, 0.9), Vector3(1.5, 2.0, 0.45))
	_box_prop(g, "LinenCart", Vector3(-1.1, 0.42, -2.0), Vector3(0.75, 0.84, 1.05), _mats.ivory_stone(), true)
	_spawn_light(g, "TechLaundryLight", Vector3(1.0, 2.9, -4.5), Color(0.96, 0.98, 1.0), 1.7, 9.0)


func _populate_private_spa(parent: Node3D) -> void:
	## X: 4.0..20.0, Z: -10.0..1.5 (avoiding ELEVATOR_SHAFT X: 8..11, Z: -1.5..1.5)
	var g := _room(parent, "Room_PrivateSpa")
	var travertine := _mats.ivory_stone()
	var cedar := _mats.get_pbr_mat("sauna_cedar", Color(0.68, 0.42, 0.22), 0.72)
	var glass := StandardMaterial3D.new()
	glass.albedo_color = Color(0.78, 0.92, 0.96, 0.28)
	glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass.roughness = 0.08

	# Center-north heated Hidro / Jacuzzi Pool (4.6 x 3.2 m at 12.5, 0, -6.5)
	var pool_c := Vector3(12.5, 0.0, -6.5)
	_box_prop(g, "JacuzziCoping_N", pool_c + Vector3(0.0, 0.24, -1.65), Vector3(4.9, 0.48, 0.35), travertine, true)
	_box_prop(g, "JacuzziCoping_S", pool_c + Vector3(0.0, 0.24, 1.65), Vector3(4.9, 0.48, 0.35), travertine, true)
	_box_prop(g, "JacuzziCoping_W", pool_c + Vector3(-2.3, 0.24, 0.0), Vector3(0.35, 0.48, 3.0), travertine, true)
	_box_prop(g, "JacuzziCoping_E", pool_c + Vector3(2.3, 0.24, 0.0), Vector3(0.35, 0.48, 3.0), travertine, true)
	_box_prop(g, "JacuzziStep", pool_c + Vector3(0.0, 0.12, 1.98), Vector3(2.0, 0.24, 0.42), travertine, true)
	_spawn_water_basin(g, "JacuzziWater", pool_c + Vector3(0.0, 0.38, 0.0), Vector2(4.25, 2.95), Color(0.32, 0.88, 0.92), Color(0.10, 0.48, 0.65))
	_spawn_light(g, "JacuzziUnderLight", pool_c + Vector3(0.0, 0.65, 0.0), Color(0.35, 0.90, 1.0), 1.8, 7.5)
	_spawn_poi(g, "spa_jacuzzi", pool_c, Vector3(0.0, 0.0, 2.55), "idle")

	# Sauna Seca de Cedro (X: 4.5..7.8, Z: -9.5..-6.0)
	_box_prop(g, "SaunaWall_N", Vector3(6.15, 1.25, -9.45), Vector3(3.3, 2.5, 0.14), cedar, true)
	_box_prop(g, "SaunaWall_W", Vector3(4.55, 1.25, -7.75), Vector3(0.14, 2.5, 3.4), cedar, true)
	_box_prop(g, "SaunaWall_S", Vector3(6.15, 1.25, -6.05), Vector3(3.3, 2.5, 0.14), cedar, true)
	_box_prop(g, "SaunaRoof", Vector3(6.15, 2.52, -7.75), Vector3(3.3, 0.12, 3.4), cedar, false)
	_box_prop(g, "SaunaGlass_N", Vector3(7.72, 1.25, -8.85), Vector3(0.06, 2.4, 1.15), glass, true)
	_box_prop(g, "SaunaGlass_S", Vector3(7.72, 1.25, -6.65), Vector3(0.06, 2.4, 1.15), glass, true)
	_box_prop(g, "SaunaBench_W", Vector3(5.25, 0.45, -7.4), Vector3(0.75, 0.16, 2.2), cedar, true)
	var ember := _mats.get_pbr_mat("sauna_embers", Color(0.95, 0.36, 0.10), 0.7, 0.0, Color(1.0, 0.35, 0.08), 1.6)
	_cyl_prop(g, "SaunaStove", Vector3(5.35, 0.42, -8.9), 0.28, 0.84, _mats.get_pbr_mat("stove_dark", Color(0.16, 0.16, 0.18), 0.4, 0.7), true)
	_cyl_prop(g, "SaunaCoals", Vector3(5.35, 0.86, -8.9), 0.24, 0.08, ember, false)
	_spawn_light(g, "SaunaGlowLight", Vector3(6.1, 2.1, -7.75), Color(1.0, 0.56, 0.22), 1.3, 5.5)

	# 4 Heated Spa Loungers along East wall facing West toward Jacuzzi
	for i in range(4):
		var lz := -8.0 + float(i) * 2.0
		_spawn_lounger(g, "SpaLounger_%d" % i, Vector3(17.6, 0.0, lz), Vector3(12.5, 0.0, lz), Color(0.95, 0.92, 0.86))
	_cyl_prop(g, "SpaSideTable_N", Vector3(17.8, 0.26, -7.0), 0.26, 0.52, travertine, true)
	_swap_props(g, ["SpaSideTable_N"], "side_table", Vector3(17.8, 0.0, -7.0))
	_cyl_prop(g, "SpaSideTable_S", Vector3(17.8, 0.26, -3.0), 0.26, 0.52, travertine, true)
	_swap_props(g, ["SpaSideTable_S"], "side_table", Vector3(17.8, 0.0, -3.0))
	_spawn_glb(g, "SpaLamp_N", "lamp_floor.glb", Vector3(19.1, 0.0, -9.1), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "SpaLamp_S", "lamp_floor.glb", Vector3(19.1, 0.0, -0.5), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))

	# Rain shower column & towel shelves on SE
	_spawn_shower_booth(g, "SpaRainShower", Vector3(18.4, 0.0, 0.4), Vector2(1.4, 1.4))
	_spawn_glb(g, "SpaTowelShelf", "bookshelf.glb", Vector3(17.4, 0.0, 0.95), 180.0, Vector3(0.85, 0.85, 0.85), Vector3(1.4, 2.0, 0.45))
	_spawn_light(g, "PrivateSpaAmbient", Vector3(13.5, 3.0, -4.5), Color(0.85, 0.96, 1.0), 1.3, 12.0)
	_info(g, "Info_PrivateSpa", "Spa Privativo & Sauna", "Hidromassagem aquecida, sauna seca de cedro, espreguiçadeiras térmicas e ducha.", Vector3(12.5, 0.0, -3.9))


func _populate_basement_hall(parent: Node3D) -> void:
	## Z: 1.5..4.5 (leaving Elevator doorway at (9.5, 1.5) completely clear)
	var g := _room(parent, "Room_BasementHall")
	_box_prop(g, "BasementConsole", Vector3(-1.5, 0.42, 2.0), Vector3(1.6, 0.84, 0.52), _mats.walnut_wood(), true)
	_swap_props(g, ["BasementConsole"], "console", Vector3(-1.5, 0.0, 2.0), 0.0, Vector3(1.15, 1.0, 1.0))
	_spawn_detail(g, "BasementMirror", "mirror", Vector3(-1.5, 1.35, 1.65))
	_spawn_glb(g, "BasementConsoleVase", "plant_pot.glb", Vector3(-1.5, 0.84, 2.0), 0.0, Vector3(0.55, 0.55, 0.55))
	_spawn_seat(g, "BasementLobbyBench", "bench_garden.glb", Vector3(12.8, 0.0, 2.2), Vector3(12.8, 0.0, 4.2), "bench", Vector3(0.95, 0.9, 0.95), Vector3(1.4, 0.9, 0.8))
	_spawn_glb(g, "BasementHallPainting_W", "decor_painting_ornate.glb", Vector3(-6.8, 1.9, 1.68), 0.0)
	_spawn_glb(g, "BasementHallPainting_E", "decor_painting_ornate.glb", Vector3(17.6, 1.9, 1.68), 0.0)
	_spawn_light(g, "BasementHallLight_W", Vector3(-1.5, 2.9, 3.0), Color(1.0, 0.84, 0.58), 1.2, 8.0)
	_spawn_light(g, "BasementHallLight_E", Vector3(13.5, 2.9, 3.0), Color(1.0, 0.84, 0.58), 1.2, 8.0)


func _populate_cellar(parent: Node3D) -> void:
	## X: -20.0..-8.0, Z: 4.5..12.0
	var g := _room(parent, "Room_Cellar")
	_spawn_light(g, "CellarLight", Vector3(-14.0, 2.8, 8.2), Color(1.0, 0.72, 0.42), 1.6, 10.5)

	# Floor-to-ceiling illuminated dark walnut wine bottle racks (W, S, E walls)
	_spawn_wine_rack(g, "WineRack_0", Vector3(-19.45, 0.0, 6.4), 90.0, 2.2, 2.75)
	_spawn_wine_rack(g, "WineRack_W2", Vector3(-19.45, 0.0, 9.6), 90.0, 2.2, 2.75)
	for i in range(3):
		_spawn_wine_rack(g, "WineRack_S_%d" % i, Vector3(-16.6 + float(i) * 2.5, 0.0, 11.45), 0.0, 2.2, 2.75)
	_spawn_wine_rack(g, "WineRack_E_N", Vector3(-8.45, 0.0, 5.9), -90.0, 1.8, 2.75)
	_spawn_wine_rack(g, "WineRack_E_S", Vector3(-8.45, 0.0, 10.5), -90.0, 1.8, 2.75)

	# Monumental Tasting Table with 8 dining chairs (>= 1.2 m aisle behind each row)
	var table_pos := Vector3(-14.0, 0.0, 8.2)
	_spawn_glb(g, "TastingTable", "furniture_dining_table.glb", table_pos, 0.0, Vector3(1.12, 1.0, 1.0), Vector3(3.8, 0.8, 1.3))
	for i in range(4):
		var cx := -15.35 + float(i) * 0.90
		_spawn_seat(g, "TastingChair_N_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, 7.05), Vector3(cx, 0.0, 8.2), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
		_spawn_seat(g, "TastingChair_S_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, 9.35), Vector3(cx, 0.0, 8.2), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))

	# Wine bar counter at X=-9.2, Z=8.2
	_spawn_glb(g, "CellarWineBar", "furniture_kitchen_island.glb", Vector3(-9.4, 0.0, 8.2), -90.0, Vector3(0.75, 0.98, 0.82), Vector3(1.65, 0.98, 0.85))
	_spawn_anchor(g, "Anchor_Cellar", "Degustar na Adega", Vector3(-14.45, 0.0, 7.05), Vector3(0.0, 0.16, 0.0), "south", "sitting")
	_spawn_glb(g, "CellarLamp", "lamp_floor.glb", Vector3(-18.6, 0.0, 5.1), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_info(g, "Info_Cellar", "Adega & Sala de Degustação", "Garrafas raras climatizadas em nogueira, mesa de degustação para 8 pessoas e bar.", Vector3(-18.2, 0.0, 6.2))


func _populate_private_cinema(parent: Node3D) -> void:
	## X: -8.0..8.0, Z: 4.5..12.0
	var g := _room(parent, "Room_PrivateCinema")
	var walnut := _mats.walnut_wood()
	var screen_mat := _mats.get_pbr_mat("cinema_screen", Color(0.14, 0.18, 0.26), 0.35, 0.0, Color(0.28, 0.50, 0.88), 0.65)
	var bezel := _mats.get_pbr_mat("cinema_bezel", Color(0.06, 0.06, 0.08), 0.4, 0.5)

	# Curved-look wide cinematic screen along South wall (Z=11.4, X=-5.5..+5.5)
	for seg in range(5):
		var sx := -4.4 + float(seg) * 2.2
		var curve_z := 11.45 - absf(sx) * 0.06
		var panel := _box_prop(g, "CinemaScreen_%d" % seg, Vector3(sx, 1.95, curve_z), Vector3(2.22, 2.45, 0.08), screen_mat, false)
		panel.rotation_degrees.y = sx * -2.2
	_box_prop(g, "CinemaScreenFrame", Vector3(0.0, 0.58, 11.35), Vector3(11.4, 0.28, 0.22), bezel, true)
	_box_prop(g, "CinemaSpeaker_W", Vector3(-6.2, 1.15, 11.25), Vector3(0.55, 2.3, 0.55), bezel, true)
	_box_prop(g, "CinemaSpeaker_E", Vector3(6.2, 1.15, 11.25), Vector3(0.55, 2.3, 0.55), bezel, true)
	_swap_props(g, ["CinemaSpeaker_W"], "speaker", Vector3(-6.2, 0.0, 11.25), 180.0, Vector3.ONE * 1.4)
	_swap_props(g, ["CinemaSpeaker_E"], "speaker", Vector3(6.2, 0.0, 11.25), 180.0, Vector3.ONE * 1.4)
	_spawn_detail(g, "CinemaAC", "ac_wall", Vector3(4.6, 2.75, 4.65))

	# Back-row walnut acoustic riser (Z: 5.0..7.0, height 0.22 m)
	_box_prop(g, "CinemaRiserBack", Vector3(0.0, 0.11, 6.0), Vector3(10.6, 0.22, 2.0), walnut, true)

	# 8 plush cinema recliner armchairs (4 front Z=8.3, 4 back Z=6.2) facing South
	for i in range(4):
		var ax := -3.6 + float(i) * 2.4
		_spawn_seat(g, "CinemaRecliner_F_%d" % i, "furniture_armchair_velvet.glb", Vector3(ax, 0.0, 8.3), Vector3(ax, 0.0, 11.4), "armchair", Vector3(1.06, 1.0, 1.08), Vector3(0.95, 1.0, 0.95))
		_spawn_seat(g, "CinemaRecliner_B_%d" % i, "furniture_armchair_velvet.glb", Vector3(ax, 0.22, 6.2), Vector3(ax, 0.22, 11.4), "armchair", Vector3(1.06, 1.0, 1.08), Vector3(0.95, 1.0, 0.95))

	# Concession / minibar counter at (6.4, 0.0, 6.2)
	_spawn_glb(g, "CinemaConcession", "furniture_kitchen_island.glb", Vector3(6.4, 0.0, 6.2), -90.0, Vector3(0.75, 0.95, 0.85), Vector3(1.75, 0.95, 0.85))
	_spawn_glb(g, "CinemaEspresso", "coffee_machine.glb", Vector3(6.4, 0.92, 6.2), -90.0, Vector3(0.85, 0.85, 0.85))
	_spawn_light(g, "CinemaMoodLight", Vector3(0.0, 2.9, 8.0), Color(0.65, 0.72, 1.0), 1.1, 12.0)
	_spawn_poi(g, "cinema_screen", Vector3(0.0, 0.0, 10.6), Vector3(0.0, 0.0, -1.2), "idle")
	_info(g, "Info_PrivateCinema", "Cinema Privativo", "Tela curva panorâmica, som surround, 8 poltronas reclináveis em 2 níveis e bombonière.", Vector3(6.0, 0.0, 7.6))


func _populate_private_gym(parent: Node3D) -> void:
	## X: 8.0..20.0, Z: 4.5..12.0
	var g := _room(parent, "Room_PrivateGym")
	var mirror := _mats.get_pbr_mat("gym_mirror", Color(0.74, 0.84, 0.92), 0.05, 0.92)
	var steel := _mats.get_pbr_mat("gym_steel", Color(0.16, 0.17, 0.20), 0.35, 0.75)
	var mat_rubber := _mats.get_pbr_mat("gym_yoga", Color(0.12, 0.15, 0.22), 0.88)

	# Mirrored North & East accent walls
	_box_prop(g, "GymMirror_N", Vector3(10.85, 1.55, 4.66), Vector3(3.7, 2.4, 0.04), mirror, false)
	_box_prop(g, "GymMirror_NE", Vector3(16.95, 1.55, 4.66), Vector3(3.3, 2.4, 0.04), mirror, false)
	_box_prop(g, "GymMirror_E", Vector3(19.84, 1.55, 8.2), Vector3(0.04, 2.4, 5.4), mirror, false)

	# 3 sleek treadmills along West side facing East
	for i in range(3):
		_spawn_treadmill(g, "Treadmill_%d" % i, Vector3(10.0, 0.0, 6.6 + float(i) * 1.7), -90.0)

	# Power squat rack + barbell at (14.5, 0.0, 10.5)
	var sq := Vector3(14.5, 0.0, 10.5)
	_box_prop(g, "SquatPost_L", sq + Vector3(-0.62, 1.15, 0.0), Vector3(0.09, 2.3, 0.95), steel, true)
	_box_prop(g, "SquatPost_R", sq + Vector3(0.62, 1.15, 0.0), Vector3(0.09, 2.3, 0.95), steel, true)
	_box_prop(g, "SquatTopBar", sq + Vector3(0.0, 2.28, -0.35), Vector3(1.32, 0.07, 0.07), steel, false)
	_cyl_prop(g, "Barbell", sq + Vector3(0.0, 1.18, 0.25), 0.025, 2.1, steel, false).rotation_degrees.z = 90.0
	for sx in [-0.95, 0.95]:
		_cyl_prop(g, "Plate_%d" % int(sign(sx)), sq + Vector3(sx, 1.18, 0.25), 0.22, 0.08, steel, false).rotation_degrees.z = 90.0
	_swap_props(g, ["SquatPost_L", "SquatPost_R", "SquatTopBar", "Barbell", "Plate_-1", "Plate_1"], "bench_press", sq)

	# Dumbbell rack at (18.6, 0.0, 6.2)
	_box_prop(g, "DumbbellRack", Vector3(18.6, 0.48, 6.2), Vector3(0.65, 0.96, 2.1), steel, true)
	for d in range(4):
		_cyl_prop(g, "Dumbbell_%d" % d, Vector3(18.55, 0.98, 5.45 + float(d) * 0.5), 0.09, 0.28, _mats.brass(), false).rotation_degrees.z = 90.0
		_swap_props(g, ["Dumbbell_%d" % d], "dumbbell", Vector3(18.55, 0.96, 5.45 + float(d) * 0.5), 0.0, Vector3.ONE * 1.3)

	# 2 dark yoga mats
	_box_prop(g, "YogaMat_1", Vector3(14.5, 0.015, 6.8), Vector3(0.75, 0.03, 1.85), mat_rubber, false)
	_box_prop(g, "YogaMat_2", Vector3(16.0, 0.015, 6.8), Vector3(0.75, 0.03, 1.85), mat_rubber, false)

	# Hydration dispenser + gym rest bench
	_box_prop(g, "HydrationDispenser", Vector3(18.8, 0.65, 10.8), Vector3(0.45, 1.3, 0.45), _mats.ivory_stone(), true)
	_swap_props(g, ["HydrationDispenser"], "water_cooler", Vector3(18.8, 0.0, 10.8), -90.0)
	_spawn_detail(g, "GymAC", "ac_wall", Vector3(8.15, 2.75, 8.2), 90.0)
	_spawn_seat(g, "GymRestBench", "bench_garden.glb", Vector3(17.8, 0.0, 8.6), Vector3(14.5, 0.0, 8.6), "bench", Vector3(0.8, 0.72, 0.8), Vector3(1.1, 0.75, 0.7))
	_spawn_light(g, "PrivateGymLight", Vector3(14.2, 3.0, 8.2), Color(0.95, 0.98, 1.0), 1.6, 11.0)
	_info(g, "Info_PrivateGym", "Academia Privativa", "Esteiras, rack de agachamento, halteres, área de yoga e hidratação.", Vector3(14.5, 0.0, 5.4))


# ============================================================================
# 1º ANDAR (levels["floor_1"], storey 0)
# ============================================================================

func _populate_entrance_hall(parent: Node3D) -> void:
	## X: -6.0..6.0, Z: 4.5..12.0
	var g := _room(parent, "Room_EntranceHall")
	_spawn_glb(g, "EntranceChandelier", "decor_chandelier_grand.glb", Vector3(0.0, 3.35, 8.2), 0.0, Vector3(0.92, 0.92, 0.92))
	_spawn_light(g, "EntranceLight", Vector3(0.0, 2.9, 8.2), Color(1.0, 0.88, 0.64), 1.5, 10.0)

	# Sculptural round Calacatta marble foyer table + tall golden floral vase centerpiece
	var center_tbl := Vector3(0.0, 0.0, 8.2)
	_spawn_glb(g, "FoyerCenterTable", "table_round.glb", center_tbl, 0.0, Vector3(1.35, 1.05, 1.35), Vector3(1.35, 0.82, 1.35))
	_cyl_prop(g, "FoyerGoldenVase", center_tbl + Vector3(0.0, 1.12, 0.0), 0.16, 0.56, _mats.gold_trim(), false)
	_spawn_glb(g, "FoyerFloralTop", "plant_pot.glb", center_tbl + Vector3(0.0, 1.32, 0.0), 0.0, Vector3(0.55, 0.55, 0.55))
	_spawn_detail(g, "EntranceMirror", "mirror", Vector3(-5.85, 1.35, 10.6), 90.0)

	# 2 classical columns framing North arch
	_spawn_glb(g, "EntranceCol_W", "decor_column_classical.glb", Vector3(-3.3, 0.0, 5.3), 0.0, Vector3.ONE, Vector3(0.65, 3.5, 0.65))
	_spawn_glb(g, "EntranceCol_E", "decor_column_classical.glb", Vector3(3.3, 0.0, 5.3), 0.0, Vector3.ONE, Vector3(0.65, 3.5, 0.65))

	# Symmetric gallery benches facing center table
	_spawn_seat(g, "EntranceBench_W", "bench_garden.glb", Vector3(-4.5, 0.0, 8.2), center_tbl, "bench", Vector3(0.95, 0.9, 0.95), Vector3(1.4, 0.9, 0.8))
	_spawn_seat(g, "EntranceBench_E", "bench_garden.glb", Vector3(4.5, 0.0, 8.2), center_tbl, "bench", Vector3(0.95, 0.9, 0.95), Vector3(1.4, 0.9, 0.8))

	for px in [-2.8, 2.8]:
		_spawn_glb(g, "EntrancePlant_%d" % int(px * 10.0), "plant_pot.glb", Vector3(px, 0.0, 11.2), 0.0, Vector3(1.15, 1.15, 1.15), Vector3(0.5, 0.8, 0.5))


func _populate_grand_hall(parent: Node3D) -> void:
	## X: -8.0..8.0, Z: -12.0..4.5 (GrandStair_W/E at X=±4.3, Z=-1.9..-7.5 kept unobstructed)
	var g := _room(parent, "Room_GrandHall")
	_spawn_glb(g, "GrandChandelier", "decor_chandelier_grand.glb", Vector3(0.0, 6.8, -4.5), 0.0, Vector3(1.35, 1.35, 1.35))
	_spawn_light(g, "GrandHallLight", Vector3(0.0, 5.2, -4.5), Color(1.0, 0.88, 0.66), 2.5, 16.0)

	# Classical columns framing the double-height atrium corners
	for cx in [-6.3, 6.3]:
		for cz in [-10.2, 2.8]:
			_spawn_glb(g, "GrandCol_%.0f_%.0f" % [cx, cz], "decor_column_classical.glb", Vector3(cx, 0.0, cz), 0.0, Vector3.ONE, Vector3(0.65, 3.5, 0.65))

	# Centered grand sculpture on champagne/marble plinth between twin stairs
	_box_prop(g, "GrandPlinth", Vector3(0.0, 0.35, -3.8), Vector3(1.15, 0.70, 1.15), _mats.ivory_stone(), true)
	_spawn_statue(g, "GrandCenterStatue", Vector3(0.0, 0.0, -3.8), 0.0, Vector3(1.1, 1.1, 1.1), Vector3(0.95, 2.2, 0.95), "bust_a", 0.70)

	# South atrium seating lounge (well clear of stair feet at (±4.3, 0, -1.9) and arrival spawn at Z=+1.8)
	var south_otto := Vector3(0.0, 0.0, -0.6)
	_cyl_prop(g, "GrandAtriumOttoman", south_otto + Vector3(0.0, 0.24, 0.0), 0.55, 0.48, _mats.crimson_velvet(), true)
	_spawn_seat(g, "GrandHallArmchair_W", "furniture_armchair_velvet.glb", Vector3(-1.85, 0.0, -0.6), south_otto, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "GrandHallArmchair_E", "furniture_armchair_velvet.glb", Vector3(1.85, 0.0, -0.6), south_otto, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))

	# Side gallery benches & north statues / planters
	_spawn_seat(g, "GrandSideBench_W", "bench_garden.glb", Vector3(-6.8, 0.0, -4.8), Vector3(0.0, 0.0, -4.8), "bench", Vector3(0.9, 0.9, 0.9), Vector3(1.4, 0.9, 0.8))
	_spawn_seat(g, "GrandSideBench_E", "bench_garden.glb", Vector3(6.8, 0.0, -4.8), Vector3(0.0, 0.0, -4.8), "bench", Vector3(0.9, 0.9, 0.9), Vector3(1.4, 0.9, 0.8))
	_spawn_statue(g, "StairStatue_W", Vector3(-7.1, 0.0, -11.0), 135.0, Vector3.ONE, Vector3(0.85, 2.1, 0.85), "bust_b")
	_spawn_statue(g, "StairStatue_E", Vector3(7.1, 0.0, -11.0), -135.0, Vector3.ONE, Vector3(0.85, 2.1, 0.85), "bust_a")
	_spawn_glb(g, "HallPlant_W", "plant_pot.glb", Vector3(-3.4, 0.0, -11.2), 0.0, Vector3(1.2, 1.2, 1.2), Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "HallPlant_E", "plant_pot.glb", Vector3(3.4, 0.0, -11.2), 0.0, Vector3(1.2, 1.2, 1.2), Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "HallPainting_W", "decor_painting_ornate.glb", Vector3(-7.82, 2.0, -1.8), 90.0)
	_spawn_glb(g, "HallPainting_E", "decor_painting_ornate.glb", Vector3(7.82, 2.0, -1.8), -90.0)


func _populate_library(parent: Node3D) -> void:
	## X: -20.0..-8.0, Z: -12.0..-2.0 (includes Mansion Executive Tech Desk for Hermes)
	var g := _room(parent, "Room_Library")
	_spawn_light(g, "LibraryWarmLight", Vector3(-15.5, 2.8, -7.2), Color(1.0, 0.80, 0.52), 1.4, 9.5)
	_spawn_light(g, "TechCyanGlow", Vector3(-12.2, 1.5, -6.5), Color(0.32, 0.86, 1.0), 1.2, 5.5)

	# Tall bookshelves & rolling library ladder
	_spawn_glb(g, "LibShelf_N1", "furniture_bookshelf_tall.glb", Vector3(-17.4, 0.0, -11.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibShelf_N2", "furniture_bookshelf_tall.glb", Vector3(-14.6, 0.0, -11.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibShelf_N3", "bookshelf.glb", Vector3(-10.4, 0.0, -11.55), 0.0, Vector3.ONE, Vector3(1.8, 2.2, 0.5))
	_spawn_glb(g, "LibShelf_W1", "furniture_bookshelf_tall.glb", Vector3(-19.55, 0.0, -8.8), 90.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibShelf_W2", "furniture_bookshelf_tall.glb", Vector3(-19.55, 0.0, -5.2), 90.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibLadder", "furniture_library_ladder.glb", Vector3(-16.9, 0.0, -10.95), 180.0)
	_spawn_glb(g, "LibGlobe", "decor_globe_stand.glb", Vector3(-19.0, 0.0, -11.0), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))

	# Central reading carpet cluster
	var lib_table := Vector3(-16.5, 0.0, -7.2)
	_spawn_glb(g, "LibReadingTable", "table_round.glb", lib_table, 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_detail(g, "LibTableBooks", "books_old", lib_table + Vector3(0.15, 0.80, -0.2), 20.0)
	_spawn_detail(g, "LibAC", "ac_wall", Vector3(-12.9, 2.75, -2.15), 180.0)
	_spawn_seat(g, "LibArmchair_1", "furniture_armchair_velvet.glb", Vector3(-18.2, 0.0, -6.1), lib_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "LibArmchair_2", "furniture_armchair_velvet.glb", Vector3(-14.8, 0.0, -8.3), lib_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_anchor(g, "Anchor_LibraryRead", "Ler na biblioteca", Vector3(-18.2, 0.0, -6.1), Vector3(0.0, 0.16, 0.0), world_dir_to_8dir(lib_table - Vector3(-18.2, 0.0, -6.1)), "sitting")

	# Mansion Executive Tech Desk (clear standing spot around -13.5, 0.0, -6.5)
	var tech_desk := Vector3(-12.1, 0.0, -6.5)
	var tech_chair := Vector3(-13.45, 0.0, -6.5)
	_spawn_glb(g, "TechCommandDesk", "furniture_tech_desk.glb", tech_desk, -90.0, Vector3.ONE, Vector3(2.5, 1.1, 1.1))
	WorkstationMonitor.spawn(g, "TechComputer", tech_desk + Vector3(0.0, exec_desk_top(), 0.0), -90.0, 0.95, "mansion_tech_command", "library", "Estação Executiva")
	_spawn_seat(g, "TechChair", "chair.glb", tech_chair, tech_desk, "chair", Vector3.ONE, Vector3(0.55, 1.0, 0.55))
	_spawn_anchor(g, "Anchor_TechDesk", "Usar computador", tech_chair, Vector3(0.0, 0.16, 0.0), "east", "working")
	_spawn_glb(g, "LibLamp", "lamp_floor.glb", Vector3(-9.2, 0.0, -3.2), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_info(g, "Info_LibraryArchive", "acervo da biblioteca", "Biblioteca monumental e estação executiva da Hermes na AI MANSION.", Vector3(-16.0, 0.0, -10.8))


func _populate_pool_changing(parent: Node3D) -> void:
	## X: -12.0..-8.0, Z: -15.0..-12.0
	var g := _room(parent, "Room_PoolChanging")
	_spawn_seat(g, "PoolChangingBench", "bench_garden.glb", Vector3(-9.7, 0.0, -12.45), Vector3(-9.7, 0.0, -15.0), "bench", Vector3(0.75, 0.82, 0.82), Vector3(1.15, 0.8, 0.72))
	_spawn_glb(g, "PoolTowelCabinet", "bookshelf.glb", Vector3(-11.45, 0.0, -12.55), 90.0, Vector3(0.7, 0.85, 0.75), Vector3(1.25, 1.9, 0.42))
	_spawn_shower_booth(g, "PoolChangingShower", Vector3(-11.2, 0.0, -14.2), Vector2(1.2, 1.2))
	_spawn_glb(g, "PoolChangingVanity", "furniture_vanity.glb", Vector3(-8.72, 0.0, -14.55), 0.0, Vector3(0.82, 0.9, 0.82), Vector3(1.0, 1.4, 0.55))
	_spawn_light(g, "PoolChangingLight", Vector3(-10.0, 2.7, -13.5), Color(1.0, 0.92, 0.78), 1.0, 5.5)


func _populate_pet_lounge(parent: Node3D) -> void:
	## X: -20.0..-11.5, Z: -2.0..2.0
	var g := _room(parent, "Room_PetLounge")
	var cream := _mats.ivory_stone()
	var sage := _mats.get_pbr_mat("pet_sage", Color(0.56, 0.72, 0.60), 0.85)
	var rose := _mats.get_pbr_mat("pet_rose", Color(0.86, 0.64, 0.64), 0.85)
	var sisal := _mats.get_pbr_mat("pet_sisal", Color(0.78, 0.68, 0.48), 0.92)

	# Cushioned dog & cat beds
	_cyl_prop(g, "DogBed", Vector3(-18.2, 0.10, -0.5), 0.58, 0.20, sage, true)
	_swap_props(g, ["DogBed"], "pet_bed", Vector3(-18.2, 0.0, -0.5), 0.0, Vector3.ONE * 1.15)
	_cyl_prop(g, "CatBed", Vector3(-16.4, 0.08, -0.5), 0.42, 0.16, rose, true)
	_swap_props(g, ["CatBed"], "pet_bed", Vector3(-16.4, 0.0, -0.5), 0.0, Vector3.ONE * 0.8)
	_spawn_detail(g, "PetLoungeAC", "ac_wall", Vector3(-13.2, 2.75, -1.85))

	# Brass food/water bowls stand
	_box_prop(g, "PetBowlStand", Vector3(-14.8, 0.10, -1.35), Vector3(0.82, 0.20, 0.40), _mats.walnut_wood(), true)
	_cyl_prop(g, "PetBowl_L", Vector3(-15.02, 0.22, -1.35), 0.13, 0.07, _mats.brass(), false)
	_cyl_prop(g, "PetBowl_R", Vector3(-14.58, 0.22, -1.35), 0.13, 0.07, _mats.brass(), false)

	# Multi-tier cat climbing tower
	var ct := Vector3(-18.8, 0.0, 1.35)
	_box_prop(g, "CatTowerBase", ct + Vector3(0.0, 0.06, 0.0), Vector3(0.75, 0.12, 0.75), cream, true)
	_cyl_prop(g, "CatTowerPost_1", ct + Vector3(-0.18, 0.50, 0.0), 0.07, 0.82, sisal, false)
	_box_prop(g, "CatTowerTier_1", ct + Vector3(0.0, 0.92, 0.0), Vector3(0.62, 0.08, 0.62), cream, false)
	_cyl_prop(g, "CatTowerPost_2", ct + Vector3(0.16, 1.32, 0.0), 0.07, 0.76, sisal, false)
	_box_prop(g, "CatTowerTier_2", ct + Vector3(0.16, 1.72, 0.0), Vector3(0.48, 0.08, 0.48), rose, false)

	# Toy basket & companion armchair
	_cyl_prop(g, "PetToyBasket", Vector3(-14.4, 0.18, 1.5), 0.28, 0.36, sisal, true)
	_spawn_seat(g, "PetLoungeArmchair", "furniture_armchair_velvet.glb", Vector3(-13.2, 0.0, 0.3), Vector3(-16.8, 0.0, 0.3), "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_light(g, "PetLoungeLight", Vector3(-15.8, 2.7, 0.0), Color(1.0, 0.88, 0.68), 1.1, 7.5)
	_info(g, "Info_PetLounge", "Lounge dos Pets", "Camas acolchoadas, torre de escalada felina, comedouro de latão e cestos de brinquedos.", Vector3(-16.0, 0.0, 0.4))


func _populate_living_room(parent: Node3D) -> void:
	## X: -20.0..-11.5, Z: 2.0..12.0 + X: -11.5..-6.0, Z: 4.0..12.0
	var g := _room(parent, "Room_LivingRoom")
	_spawn_glb(g, "LivingFireplace", "decor_fireplace_marble.glb", Vector3(-19.45, 0.0, 7.0), -90.0, Vector3.ONE, Vector3(1.9, 1.6, 0.8))
	_spawn_light(g, "LivingFireLight", Vector3(-18.4, 1.1, 7.0), Color(1.0, 0.62, 0.28), 2.1, 9.0)

	# U-shaped luxury sofa lounge
	var coffee_pos := Vector3(-15.5, 0.0, 7.0)
	_spawn_glb(g, "LivingCoffeeTable", "table_round.glb", coffee_pos, 0.0, Vector3(1.15, 0.72, 1.15), Vector3(1.1, 0.6, 1.1))
	_spawn_detail(g, "LivingTableBooks", "books_old", coffee_pos + Vector3(-0.2, 0.46, 0.1), 65.0, Vector3.ONE * 0.8)
	_spawn_detail(g, "LivingAC", "ac_wall", Vector3(-18.4, 2.75, 2.15))
	_spawn_seat(g, "SofaEmerald_Main", "furniture_sofa_emerald.glb", Vector3(-15.5, 0.0, 9.2), coffee_pos, "sofa", Vector3.ONE, Vector3(2.2, 0.9, 0.95))
	_spawn_anchor(g, "Anchor_LivingSofa", "Descansar no sofá", Vector3(-15.5, 0.0, 9.2), Vector3(0.0, 0.18, 0.0), "north", "sitting")
	_spawn_seat(g, "LivingSofa_Side", "sofa.glb", Vector3(-15.5, 0.0, 4.8), coffee_pos, "sofa", Vector3.ONE, Vector3(1.9, 0.9, 0.9))
	_spawn_seat(g, "LivingArmchair_E", "furniture_armchair_velvet.glb", Vector3(-13.35, 0.0, 7.0), coffee_pos, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))

	# Grand Piano showcase
	var piano_pos := Vector3(-9.5, 0.0, 9.0)
	_spawn_glb(g, "GrandPiano", "decor_piano_grand.glb", piano_pos, 0.0, Vector3.ONE, Vector3(1.7, 1.0, 1.9))
	_spawn_seat(g, "PianoBench", "bench_garden.glb", Vector3(-9.5, 0.0, 10.45), piano_pos, "chair", Vector3(0.65, 0.68, 0.65), Vector3(0.9, 0.65, 0.5))
	_spawn_anchor(g, "Anchor_Piano", "Tocar Piano de Cauda", Vector3(-9.5, 0.0, 10.45), Vector3(0.0, 0.16, 0.0), "north", "sitting")

	# Chic cocktail bar counter + 3 bar stools
	_spawn_glb(g, "CocktailBar", "furniture_kitchen_island.glb", Vector3(-9.8, 0.0, 5.45), 0.0, Vector3(0.88, 1.02, 0.82), Vector3(1.9, 1.0, 0.85))
	_spawn_detail(g, "CocktailBarFlowers", "flowers_vase", Vector3(-10.5, 0.99, 5.45))
	for i in range(3):
		var sx := -10.5 + float(i) * 0.7
		_spawn_seat(g, "BarStool_%d" % i, "chair.glb", Vector3(sx, 0.0, 6.55), Vector3(sx, 0.0, 5.45), "chair", Vector3(0.88, 1.12, 0.88), Vector3(0.45, 1.05, 0.45))

	_spawn_glb(g, "LivingLamp", "lamp_floor.glb", Vector3(-19.1, 0.0, 3.0), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "LivingPainting", "decor_painting_ornate.glb", Vector3(-19.8, 2.0, 10.2), 90.0)


func _populate_kitchen(parent: Node3D) -> void:
	## X: 8.0..20.0, Z: -12.0..-1.5
	var g := _room(parent, "Room_Kitchen")
	_spawn_light(g, "KitchenLight", Vector3(14.0, 2.9, -6.8), Color(1.0, 0.92, 0.78), 1.4, 11.0)
	var steel := _mats.get_pbr_mat("kitchen_steel", Color(0.68, 0.71, 0.76), 0.25, 0.85)
	var dark_glass := _mats.get_pbr_mat("oven_glass", Color(0.08, 0.09, 0.12), 0.12, 0.4)

	# L-shaped Calacatta perimeter cabinetry (North & East walls)
	for i in range(3):
		_spawn_glb(g, "KitchenCab_N_%d" % i, "furniture_kitchen_island.glb", Vector3(10.8 + float(i) * 2.5, 0.0, -11.35), 0.0, Vector3(1.0, 0.95, 0.85), Vector3(2.2, 0.95, 0.88))
	_spawn_glb(g, "KitchenCab_E1", "furniture_kitchen_island.glb", Vector3(19.35, 0.0, -7.2), -90.0, Vector3(1.05, 0.95, 0.85), Vector3(2.3, 0.95, 0.88))
	_spawn_glb(g, "KitchenCab_E2", "furniture_kitchen_island.glb", Vector3(19.35, 0.0, -4.4), -90.0, Vector3(1.05, 0.95, 0.85), Vector3(2.3, 0.95, 0.88))

	# Built-in oven, gas cooktop + modern range hood at (13.3, 0, -11.3)
	_box_prop(g, "OvenFront", Vector3(13.3, 0.46, -10.90), Vector3(0.82, 0.62, 0.05), dark_glass, false)
	_box_prop(g, "CooktopPlate", Vector3(13.3, 0.96, -11.30), Vector3(0.95, 0.04, 0.62), dark_glass, false)
	_swap_props(g, ["OvenFront", "CooktopPlate"], "stove", Vector3(13.3, 0.0, -11.35))
	_box_prop(g, "RangeHoodCanopy", Vector3(13.3, 2.15, -11.35), Vector3(1.25, 0.24, 0.72), steel, false)
	_box_prop(g, "RangeHoodFlue", Vector3(13.3, 2.85, -11.45), Vector3(0.38, 1.25, 0.38), steel, false)
	_swap_props(g, ["RangeHoodCanopy", "RangeHoodFlue"], "range_hood", Vector3(13.3, 1.95, -11.84))

	# Double stainless refrigerator at (18.6, 0, -11.2)
	_box_prop(g, "DoubleFridge", Vector3(8.65, 1.12, -9.9), Vector3(0.88, 2.24, 1.3), steel, true)
	_box_prop(g, "FridgeSeam", Vector3(9.1, 1.12, -9.9), Vector3(0.03, 2.1, 0.03), dark_glass, false)
	_swap_props(g, ["DoubleFridge", "FridgeSeam"], "fridge", Vector3(8.65, 0.0, -9.9), 90.0, Vector3(1.15, 1.05, 1.0))
	_spawn_detail(g, "KitchenAC", "ac_wall", Vector3(12.2, 2.75, -1.65), 180.0)
	_cyl_prop(g, "KitchenFaucet", Vector3(19.45, 1.14, -7.2), 0.03, 0.36, _mats.brass(), false)

	# Large central Chef Island + 4 bar stools + Coffee Machine
	var island_pos := Vector3(14.2, 0.0, -6.8)
	_spawn_glb(g, "KitchenIsland_Main", "furniture_kitchen_island.glb", island_pos, 0.0, Vector3(1.35, 1.0, 1.12), Vector3(3.0, 0.95, 1.15))
	for i in range(4):
		var sx := 12.85 + float(i) * 0.90
		_spawn_seat(g, "KitchenStool_%d" % i, "chair.glb", Vector3(sx, 0.0, -5.6), Vector3(sx, 0.0, -6.8), "chair", Vector3(0.88, 1.1, 0.88), Vector3(0.45, 1.0, 0.45))
	_spawn_glb(g, "CoffeeMachine", "coffee_machine.glb", Vector3(15.6, 0.95, -6.8), 0.0, Vector3.ONE)
	_spawn_anchor(g, "Anchor_Coffee", "Preparar café", Vector3(15.6, 0.0, -5.65), Vector3.ZERO, "north", "working")

	# Bright Copa Breakfast Nook (4 chairs)
	var bistro_pos := Vector3(10.5, 0.0, -4.3)
	_spawn_glb(g, "BistroTable", "table_round.glb", bistro_pos, 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_detail(g, "BistroFlowers", "flowers_vase", bistro_pos + Vector3(0.0, 0.80, 0.0))
	_spawn_seat(g, "BistroChair_N", "furniture_dining_chair.glb", Vector3(10.5, 0.0, -5.45), bistro_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g, "BistroChair_S", "furniture_dining_chair.glb", Vector3(10.5, 0.0, -3.15), bistro_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g, "BistroChair_W", "furniture_dining_chair.glb", Vector3(9.35, 0.0, -4.3), bistro_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g, "BistroChair_E", "furniture_dining_chair.glb", Vector3(11.65, 0.0, -4.3), bistro_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_anchor(g, "Anchor_Bistro", "Sentar na Copa", Vector3(9.35, 0.0, -4.3), Vector3(0.0, 0.16, 0.0), "east", "sitting")


func _populate_pantry(parent: Node3D) -> void:
	## X: 11.0..20.0, Z: -1.5..5.0 (keep East door path & elevator clear)
	var g := _room(parent, "Room_Pantry")
	_spawn_glb(g, "PantryShelf_N1", "furniture_bookshelf_tall.glb", Vector3(12.6, 0.0, -1.05), 0.0, Vector3(0.9, 0.9, 0.9), Vector3(1.8, 2.5, 0.45))
	_spawn_glb(g, "PantryShelf_N2", "furniture_bookshelf_tall.glb", Vector3(17.7, 0.0, -1.05), 0.0, Vector3(0.9, 0.9, 0.9), Vector3(1.8, 2.5, 0.45))
	_spawn_glb(g, "PantryShelf_S", "bookshelf.glb", Vector3(18.85, 0.0, 4.55), 180.0, Vector3(1.0, 0.95, 0.95), Vector3(1.8, 2.2, 0.48))
	_spawn_glb(g, "PantryPrepTable", "furniture_kitchen_island.glb", Vector3(16.2, 0.0, 1.8), 0.0, Vector3(0.85, 0.95, 0.8), Vector3(1.8, 0.95, 0.82))
	_spawn_light(g, "PantryLight", Vector3(16.0, 2.8, 1.8), Color(1.0, 0.92, 0.78), 1.0, 7.0)


func _populate_powder_room(parent: Node3D) -> void:
	## X: 6.0..10.0, Z: 7.5..12.0
	var g := _room(parent, "Room_PowderRoom")
	_spawn_glb(g, "PowderVanity", "furniture_vanity.glb", Vector3(9.58, 0.0, 9.6), -90.0, Vector3(0.95, 0.95, 0.95), Vector3(1.2, 1.5, 0.58))
	var mirror_glow := _mats.get_pbr_mat("powder_mirror", Color(0.86, 0.94, 0.98), 0.06, 0.85, Color(1.0, 0.86, 0.62), 0.55)
	_box_prop(g, "PowderBacklitMirror", Vector3(9.83, 1.65, 9.6), Vector3(0.04, 1.15, 1.1), mirror_glow, false)
	# Designer toilet cubicle
	_box_prop(g, "PowderDivider", Vector3(7.55, 1.1, 10.65), Vector3(0.08, 2.2, 1.9), _mats.ivory_stone(), true)
	_box_prop(g, "PowderWCBase", Vector3(6.8, 0.22, 11.2), Vector3(0.42, 0.44, 0.62), _mats.ivory_stone(), true)
	_box_prop(g, "PowderWCTank", Vector3(6.8, 0.62, 11.45), Vector3(0.40, 0.52, 0.20), _mats.ivory_stone(), false)
	_swap_props(g, ["PowderWCBase", "PowderWCTank"], "toilet", Vector3(6.8, 0.0, 11.3), 180.0)
	_spawn_light(g, "PowderLight", Vector3(8.0, 2.7, 9.6), Color(1.0, 0.88, 0.70), 1.0, 5.5)


func _populate_dining_room(parent: Node3D) -> void:
	## X: 10.0..20.0, Z: 5.0..12.0 (12-seat Formal Dining Table at 15.0, 0.0, 8.5)
	var g := _room(parent, "Room_DiningRoom")
	_spawn_glb(g, "DiningChandelier", "decor_chandelier_grand.glb", Vector3(15.0, 3.35, 8.5), 0.0, Vector3(0.95, 0.95, 0.95))
	_spawn_light(g, "DiningLight", Vector3(15.0, 2.8, 8.5), Color(1.0, 0.85, 0.58), 1.5, 9.5)

	# Monumental 12-seat formal dining table (4.8 x 1.35 m)
	var table_pos := Vector3(15.0, 0.0, 8.5)
	_box_prop(g, "BanquetTableTop", table_pos + Vector3(0.0, 0.76, 0.0), Vector3(4.8, 0.08, 1.35), _mats.walnut_wood(), true)
	_box_prop(g, "BanquetTableTrim", table_pos + Vector3(0.0, 0.73, 0.0), Vector3(4.84, 0.04, 1.39), _mats.gold_trim(), false)
	_cyl_prop(g, "BanquetPedestal_W", table_pos + Vector3(-1.45, 0.36, 0.0), 0.28, 0.72, _mats.brass(), true)
	_cyl_prop(g, "BanquetPedestal_E", table_pos + Vector3(1.45, 0.36, 0.0), 0.28, 0.72, _mats.brass(), true)
	_cyl_prop(g, "BanquetCenterpiece", table_pos + Vector3(0.0, 0.92, 0.0), 0.20, 0.24, _mats.gold_trim(), false)
	_swap_props(g, ["BanquetTableTop", "BanquetTableTrim", "BanquetPedestal_W", "BanquetPedestal_E"], "dining_banquet", table_pos)
	_swap_props(g, ["BanquetCenterpiece"], "flowers_vase", table_pos + Vector3(0.0, 0.80, 0.0), 30.0)

	# 12 dining chairs (> 1.1 m clear behind every chair)
	for i in range(5):
		var cx := 13.0 + float(i) * 1.0
		_spawn_seat(g, "DiningChair_N_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, 7.25), Vector3(cx, 0.0, 8.5), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
		_spawn_seat(g, "DiningChair_S_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, 9.75), Vector3(cx, 0.0, 8.5), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g, "DiningChair_W", "furniture_dining_chair.glb", Vector3(11.8, 0.0, 8.5), table_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g, "DiningChair_E", "furniture_dining_chair.glb", Vector3(18.2, 0.0, 8.5), table_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_anchor(g, "Anchor_Dining", "Sentar na Sala de Jantar", Vector3(15.0, 0.0, 9.75), Vector3(0.0, 0.16, 0.0), "north", "sitting")

	# Illuminated sideboard/credenza along North wall + drapes/paintings
	_box_prop(g, "DiningCredenza", Vector3(13.6, 0.45, 5.45), Vector3(3.2, 0.90, 0.52), _mats.walnut_wood(), true)
	_swap_props(g, ["DiningCredenza"], "sideboard", Vector3(12.78, 0.0, 5.45))
	_spawn_detail(g, "DiningCredenza_E", "sideboard", Vector3(14.42, 0.0, 5.45))
	_spawn_detail(g, "DiningAC", "ac_wall", Vector3(10.15, 2.75, 10.6), 90.0)
	_spawn_glb(g, "DiningCurtain_W", "decor_curtain_drape.glb", Vector3(12.2, 0.6, 11.75), 0.0)
	_spawn_glb(g, "DiningCurtain_E", "decor_curtain_drape.glb", Vector3(17.8, 0.6, 11.75), 0.0)
	_spawn_glb(g, "DiningPainting", "decor_painting_ornate.glb", Vector3(10.22, 1.9, 8.5), 90.0)


func _populate_elevator_hall_f1(parent: Node3D) -> void:
	## Keeps South entrance & Elevator threshold (9.5, 1.5) completely open.
	var g := _room(parent, "Room_ElevatorHallF1")
	_box_prop(g, "ElevHallConsole", Vector3(6.45, 0.42, 3.85), Vector3(1.1, 0.84, 0.45), _mats.walnut_wood(), true)
	_swap_props(g, ["ElevHallConsole"], "console", Vector3(6.45, 0.0, 3.85), 180.0, Vector3(0.85, 1.0, 0.95))
	_spawn_detail(g, "ElevHallFlowers", "flowers_vase", Vector3(6.45, 0.84, 3.85))
	_spawn_detail(g, "ElevHallMirror", "mirror", Vector3(6.45, 1.45, 4.35), 180.0)
	_spawn_glb(g, "ElevHallPlant", "plant_pot.glb", Vector3(6.8, 0.0, -0.6), 0.0, Vector3(0.95, 0.95, 0.95), Vector3(0.45, 0.75, 0.45))


# ============================================================================
# 2º ANDAR (levels["floor_2"], storey 1)
# ============================================================================

func _populate_gallery_and_upper_salon(parent: Node3D) -> void:
	## Upper Salon X: -8.0..8.0, Z: 5.0..12.0 + mezzanine around Grand Hall void + balconies
	var g := _room(parent, "Room_GalleryUpperSalon")

	# Mezzanine art pedestals & ornate paintings
	_spawn_statue(g, "GalleryStatue_NW", Vector3(-6.8, 0.0, -11.05), 135.0, Vector3.ONE, Vector3(0.85, 2.1, 0.85), "bust_b")
	_spawn_statue(g, "GalleryStatue_NE", Vector3(6.8, 0.0, -11.05), -135.0, Vector3.ONE, Vector3(0.85, 2.1, 0.85), "bust_a")
	_spawn_glb(g, "GalleryPainting_N_W", "decor_painting_ornate.glb", Vector3(-4.2, 2.0, -11.82), 0.0)
	_spawn_glb(g, "GalleryPainting_N_E", "decor_painting_ornate.glb", Vector3(4.2, 2.0, -11.82), 0.0)
	_spawn_glb(g, "GalleryPlant_W", "plant_pot.glb", Vector3(-5.3, 0.0, 4.1), 0.0, Vector3.ONE, Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "GalleryPlant_E", "plant_pot.glb", Vector3(5.3, 0.0, 4.1), 0.0, Vector3.ONE, Vector3(0.5, 0.8, 0.5))

	# Upper Salon lounge
	var salon_table := Vector3(0.0, 0.0, 8.4)
	_spawn_glb(g, "SalonTable", "table_round.glb", salon_table, 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_detail(g, "SalonFlowers", "flowers_vase", salon_table + Vector3(0.0, 0.80, 0.0), 70.0)
	_spawn_detail(g, "SalonAC", "ac_wall", Vector3(5.85, 2.65, 10.4), -90.0)
	_spawn_seat(g, "SalonSofa", "furniture_sofa_emerald.glb", Vector3(0.0, 0.0, 6.4), salon_table, "sofa", Vector3.ONE, Vector3(2.2, 0.9, 0.95))
	_spawn_seat(g, "SalonArmchair_W", "furniture_armchair_velvet.glb", Vector3(-2.2, 0.0, 8.4), salon_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "SalonArmchair_E", "furniture_armchair_velvet.glb", Vector3(2.2, 0.0, 8.4), salon_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "BelvedereArmchair", "furniture_armchair_velvet.glb", Vector3(-4.6, 0.0, 10.2), Vector3(-4.6, 0.0, 22.0), "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_anchor(g, "Anchor_Belvedere", "Contemplar o Jardim", Vector3(-4.6, 0.0, 10.2), Vector3(0.0, 0.16, 0.0), "south", "sitting")
	_spawn_glb(g, "SalonPiano", "piano.glb", Vector3(4.8, 0.0, 6.4), 0.0)
	_spawn_glb(g, "BelvedereGlobe", "decor_globe_stand.glb", Vector3(5.3, 0.0, 10.8), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))
	_spawn_glb(g, "BelvedereLamp", "lamp_floor.glb", Vector3(-5.3, 0.0, 10.8), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))

	# North Mirante balcony & South balcony seats
	_spawn_seat(g, "NorthBalconyChair_W", "bench_garden.glb", Vector3(-2.6, 0.0, -13.1), Vector3(-2.6, 0.0, -22.0), "bench", Vector3(0.85, 0.85, 0.85), Vector3(1.25, 0.85, 0.75))
	_spawn_seat(g, "NorthBalconyChair_E", "bench_garden.glb", Vector3(2.6, 0.0, -13.1), Vector3(2.6, 0.0, -22.0), "bench", Vector3(0.85, 0.85, 0.85), Vector3(1.25, 0.85, 0.75))
	_spawn_seat(g, "SouthBalconyChair_W", "furniture_armchair_velvet.glb", Vector3(-2.4, 0.0, 12.9), Vector3(-2.4, 0.0, 22.0), "armchair", Vector3(0.92, 0.92, 0.92), Vector3(0.85, 0.95, 0.85))
	_spawn_seat(g, "SouthBalconyChair_E", "furniture_armchair_velvet.glb", Vector3(2.4, 0.0, 12.9), Vector3(2.4, 0.0, 22.0), "armchair", Vector3(0.92, 0.92, 0.92), Vector3(0.85, 0.95, 0.85))
	_spawn_light(g, "UpperSalonLight", Vector3(0.0, 2.9, 8.4), Color(1.0, 0.86, 0.62), 1.4, 10.0)


func _populate_master_suite(parent: Node3D) -> void:
	## X: -20.0..-8.0, Z: -12.0..-2.0 + Varanda Master (Z = -13.0)
	var g := _room(parent, "Room_MasterSuite")
	_spawn_glb(g, "MasterChandelier", "decor_chandelier_grand.glb", Vector3(-14.0, 3.3, -7.0), 0.0, Vector3(0.88, 0.88, 0.88))
	_spawn_light(g, "MasterSuiteLight", Vector3(-14.0, 2.7, -7.0), Color(1.0, 0.84, 0.62), 1.4, 10.5)

	# Super King Canopy Bed (headboard West, facing East) + nightstands & lamps
	var bed_pos := Vector3(-18.2, 0.0, -7.0)
	_spawn_bed_nightstands(g, "Master", "furniture_bed_canopy.glb", bed_pos, -90.0, Vector3(1.1, 1.04, 1.12), 1.45)
	_spawn_anchor(g, "Anchor_MasterBed", "Repousar na Suíte Master", bed_pos, Vector3(0.2, 0.36, 0.0), "east", "sleeping")

	# Private fireplace on East wall + lounge sofa & armchair
	_spawn_glb(g, "MasterFireplace", "decor_fireplace_marble.glb", Vector3(-8.55, 0.0, -7.0), 90.0, Vector3.ONE, Vector3(1.9, 1.6, 0.8))
	_spawn_light(g, "MasterFireLight", Vector3(-9.5, 1.0, -7.0), Color(1.0, 0.62, 0.28), 1.6, 6.5)
	var lounge_tbl := Vector3(-12.5, 0.0, -6.6)
	_spawn_glb(g, "MasterCoffeeTable", "table_round.glb", lounge_tbl, 0.0, Vector3(0.95, 0.72, 0.95), Vector3(0.95, 0.6, 0.95))
	_spawn_detail(g, "MasterAC", "ac_wall", Vector3(-12.4, 2.65, -2.15), 180.0)
	_spawn_seat(g, "MasterLoungeSofa", "furniture_sofa_emerald.glb", Vector3(-12.5, 0.0, -4.5), lounge_tbl, "sofa", Vector3.ONE, Vector3(2.2, 0.9, 0.95))
	_spawn_seat(g, "SuiteArmchair", "furniture_armchair_velvet.glb", Vector3(-10.3, 0.0, -6.6), lounge_tbl, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "MasterCurtain", "decor_curtain_drape.glb", Vector3(-19.75, 0.6, -3.6), -90.0)
	_spawn_glb(g, "MasterLamp", "lamp_floor.glb", Vector3(-19.2, 0.0, -3.0), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))

	# Varanda Master loungers outdoors (Balcony_MasterNorth X: -16.5..-11.5, Z: -14..-12)
	_spawn_lounger(g, "MasterBalconyLounger_W", Vector3(-15.4, 0.0, -13.55), Vector3(-12.6, 0.0, -13.55), Color(0.96, 0.92, 0.85))
	_spawn_lounger(g, "MasterBalconyLounger_E", Vector3(-12.6, 0.0, -13.55), Vector3(-15.4, 0.0, -13.55), Color(0.96, 0.92, 0.85))


func _populate_master_closet(parent: Node3D) -> void:
	## X: -20.0..-11.5, Z: -2.0..4.0
	var g := _room(parent, "Room_MasterCloset")
	_spawn_glb(g, "ClosetWardrobe_W1", "furniture_bookshelf_tall.glb", Vector3(-19.45, 0.0, -0.3), 90.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "ClosetWardrobe_W2", "furniture_bookshelf_tall.glb", Vector3(-19.45, 0.0, 2.2), 90.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "ClosetWardrobe_N", "furniture_bookshelf_tall.glb", Vector3(-13.3, 0.0, -1.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "ClosetWardrobe_S", "furniture_bookshelf_tall.glb", Vector3(-13.3, 0.0, 3.55), 180.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))

	# Central illuminated Glass Watch & Jewelry Island
	var isl := Vector3(-15.8, 0.0, 1.0)
	var glass := StandardMaterial3D.new()
	glass.albedo_color = Color(0.82, 0.94, 0.98, 0.30)
	glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass.roughness = 0.08
	_box_prop(g, "JewelryIslandBase", isl + Vector3(0.0, 0.42, 0.0), Vector3(1.8, 0.84, 0.9), _mats.walnut_wood(), true)
	_box_prop(g, "JewelryGlassTop", isl + Vector3(0.0, 0.94, 0.0), Vector3(1.76, 0.20, 0.86), glass, false)
	_box_prop(g, "JewelryGlowTray", isl + Vector3(0.0, 0.86, 0.0), Vector3(1.5, 0.03, 0.62), _mats.gold_trim(), false)
	_spawn_seat(g, "ClosetDressingBench", "bench_garden.glb", Vector3(-13.2, 0.0, 1.0), isl, "bench", Vector3(0.85, 0.72, 0.85), Vector3(1.2, 0.75, 0.75))
	_spawn_light(g, "MasterClosetLight", Vector3(-15.8, 2.8, 1.0), Color(1.0, 0.90, 0.72), 1.3, 8.0)


func _populate_master_bath(parent: Node3D) -> void:
	## X: -20.0..-10.0, Z: 4.0..12.0
	var g := _room(parent, "Room_MasterBath")
	var marble := _mats.ivory_stone()
	var mirror_glow := _mats.get_pbr_mat("bath_mirror", Color(0.84, 0.92, 0.98), 0.05, 0.88, Color(1.0, 0.88, 0.66), 0.5)

	# Sculptural oval Freestanding Bathtub near South panoramic window
	var tub_pos := Vector3(-15.0, 0.0, 10.2)
	_cyl_prop(g, "MasterTubBody", tub_pos + Vector3(0.0, 0.34, 0.0), 0.85, 0.68, marble, true).scale = Vector3(1.35, 1.0, 0.78)
	_spawn_water_basin(g, "MasterTubWater", tub_pos + Vector3(0.0, 0.62, 0.0), Vector2(1.9, 0.95), Color(0.45, 0.90, 0.95), Color(0.18, 0.62, 0.78))
	_cyl_prop(g, "MasterTubFaucet", tub_pos + Vector3(1.15, 0.48, 0.0), 0.04, 0.96, _mats.brass(), false)
	_swap_props(g, ["MasterTubBody", "MasterTubFaucet"], "bathtub", tub_pos, 0.0, Vector3.ONE * 1.15)

	# Large walk-in Glass Rain Shower (X: -19.5..-16.5, Z: 4.5..7.5)
	_spawn_shower_booth(g, "MasterRainShower", Vector3(-18.0, 0.0, 6.0), Vector2(2.8, 2.8))

	# Double Calacatta Marble Vanity + twin illuminated mirrors along North wall
	_box_prop(g, "MasterDoubleVanity", Vector3(-12.25, 0.45, 4.65), Vector3(3.3, 0.90, 0.68), marble, true)
	_cyl_prop(g, "VanityFaucet_W", Vector3(-13.1, 1.05, 4.52), 0.025, 0.28, _mats.brass(), false)
	_cyl_prop(g, "VanityFaucet_E", Vector3(-11.4, 1.05, 4.52), 0.025, 0.28, _mats.brass(), false)
	_box_prop(g, "VanityMirror_W", Vector3(-13.1, 1.65, 4.18), Vector3(1.1, 1.1, 0.04), mirror_glow, false)
	_box_prop(g, "VanityMirror_E", Vector3(-11.4, 1.65, 4.18), Vector3(1.1, 1.1, 0.04), mirror_glow, false)
	_swap_props(g, ["MasterDoubleVanity", "VanityFaucet_W", "VanityFaucet_E", "VanityMirror_W", "VanityMirror_E"], "washbasin_double", Vector3(-12.25, 0.0, 4.55), 0.0, Vector3.ONE * 1.2)

	# Makeup vanity station + stool
	var mk_pos := Vector3(-10.65, 0.0, 10.0)
	_spawn_glb(g, "MasterMakeupVanity", "furniture_vanity.glb", mk_pos, -90.0, Vector3.ONE, Vector3(1.25, 1.5, 0.6))
	_spawn_seat(g, "MasterVanityStool", "chair.glb", Vector3(-11.8, 0.0, 10.0), mk_pos, "chair", Vector3(0.85, 0.85, 0.85), Vector3(0.45, 0.85, 0.45))

	# Enclosed private WC booth (X: -19.5..-17.2, Z: 8.5..11.5)
	_box_prop(g, "MasterWCDivider", Vector3(-17.25, 1.15, 10.0), Vector3(0.10, 2.3, 2.8), marble, true)
	_box_prop(g, "MasterWCBase", Vector3(-18.4, 0.22, 11.1), Vector3(0.44, 0.44, 0.65), marble, true)
	_box_prop(g, "MasterWCTank", Vector3(-18.4, 0.64, 11.35), Vector3(0.42, 0.54, 0.20), marble, false)
	_swap_props(g, ["MasterWCBase", "MasterWCTank"], "toilet", Vector3(-18.4, 0.0, 11.2), 180.0)
	_spawn_light(g, "MasterBathLight", Vector3(-14.5, 2.9, 8.0), Color(1.0, 0.92, 0.78), 1.4, 10.0)


func _populate_master_office(parent: Node3D) -> void:
	## X: -10.0..-6.0, Z: 4.0..12.0 (door from master_bath at X=-10.0, Z=8.0)
	var g := _room(parent, "Room_MasterOffice")
	var desk_pos := Vector3(-8.0, 0.0, 9.2)
	_spawn_glb(g, "MasterExecDesk", "furniture_tech_desk.glb", desk_pos, 0.0, Vector3(0.72, 1.0, 0.88), Vector3(1.65, 1.05, 0.95))
	WorkstationMonitor.spawn(g, "MasterExecPC", desk_pos + Vector3(0.0, exec_desk_top(), 0.0), 0.0, 0.9, "mansion_master_exec", "master_office", "Escritório do Master")
	_spawn_seat(g, "MasterExecChair", "chair.glb", Vector3(-8.0, 0.0, 10.45), desk_pos, "chair", Vector3.ONE, Vector3(0.55, 1.0, 0.55))
	_spawn_seat(g, "MasterVisitor_W", "furniture_armchair_velvet.glb", Vector3(-8.85, 0.0, 6.6), desk_pos, "armchair", Vector3(0.86, 0.95, 0.86), Vector3(0.80, 0.95, 0.80))
	_spawn_seat(g, "MasterVisitor_E", "furniture_armchair_velvet.glb", Vector3(-7.15, 0.0, 6.6), desk_pos, "armchair", Vector3(0.86, 0.95, 0.86), Vector3(0.80, 0.95, 0.80))
	_spawn_glb(g, "MasterOfficeShelf", "bookshelf.glb", Vector3(-9.5, 0.0, 10.95), 90.0, Vector3(0.9, 0.95, 0.9), Vector3(1.6, 2.2, 0.48))
	_spawn_detail(g, "MasterOfficeAC", "ac_wall", Vector3(-9.85, 2.65, 10.6), 90.0)
	_box_prop(g, "PersonalFloorSafe", Vector3(-6.6, 0.36, 11.35), Vector3(0.62, 0.72, 0.58), _mats.get_pbr_mat("safe_steel", Color(0.18, 0.20, 0.24), 0.35, 0.8), true)
	_spawn_light(g, "MasterOfficeLight", Vector3(-8.0, 2.8, 8.2), Color(1.0, 0.88, 0.66), 1.2, 8.0)


func _populate_guest_suites(parent: Node3D) -> void:
	## guest_suite_1 (X: 8..20, Z: -12..-5.5) & guest_suite_2 (X: 6..12, Z: 5..12)
	var g1 := _room(parent, "Room_GuestSuite1")
	_spawn_bed_nightstands(g1, "Guest1", "bed.glb", Vector3(18.2, 0.0, -8.8), -90.0, Vector3.ONE, 1.25)
	_spawn_glb(g1, "Guest1Wardrobe", "bookshelf.glb", Vector3(16.1, 0.0, -11.55), 0.0, Vector3.ONE, Vector3(1.8, 2.2, 0.5))
	var g1_desk := Vector3(12.2, 0.0, -11.2)
	_spawn_glb(g1, "Guest1Desk", "desk.glb", g1_desk, 0.0, Vector3.ONE, Vector3(1.35, 0.78, 0.72))
	_spawn_seat(g1, "Guest1Chair", "chair.glb", Vector3(12.2, 0.0, -10.0), g1_desk, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g1, "Guest1Armchair", "furniture_armchair_velvet.glb", Vector3(14.5, 0.0, -7.2), Vector3(18.2, 0.0, -8.8), "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_shower_booth(g1, "Guest1Shower", Vector3(9.0, 0.0, -10.8), Vector2(1.2, 1.2))
	_spawn_glb(g1, "Guest1Vanity", "furniture_vanity.glb", Vector3(9.1, 0.0, -8.6), 90.0, Vector3(0.85, 0.95, 0.85), Vector3(1.05, 1.4, 0.55))
	_spawn_detail(g1, "Guest1VanityStool", "ottoman", Vector3(9.65, 0.0, -8.6))
	_spawn_detail(g1, "Guest1AC", "ac_wall", Vector3(16.6, 2.65, -5.65), 180.0)
	_spawn_seat(g1, "VarandaVIP1Chair_W", "furniture_armchair_velvet.glb", Vector3(12.9, 0.0, -13.0), Vector3(15.6, 0.0, -13.0), "armchair", Vector3(0.92, 0.92, 0.92), Vector3(0.85, 0.95, 0.85))
	_spawn_seat(g1, "VarandaVIP1Chair_E", "furniture_armchair_velvet.glb", Vector3(15.6, 0.0, -13.0), Vector3(12.9, 0.0, -13.0), "armchair", Vector3(0.92, 0.92, 0.92), Vector3(0.85, 0.95, 0.85))
	_spawn_light(g1, "GuestSuite1Light", Vector3(14.5, 2.8, -8.5), Color(1.0, 0.86, 0.64), 1.3, 9.5)

	var g2 := _room(parent, "Room_GuestSuite2")
	_spawn_bed_nightstands(g2, "Guest2", "bed.glb", Vector3(10.35, 0.0, 10.5), 180.0, Vector3.ONE, 1.22)
	_spawn_glb(g2, "Guest2Wardrobe", "bookshelf.glb", Vector3(6.55, 0.0, 10.4), 90.0, Vector3(0.9, 0.95, 0.9), Vector3(1.6, 2.1, 0.48))
	var g2_desk := Vector3(7.4, 0.0, 5.8)
	_spawn_glb(g2, "Guest2Desk", "desk.glb", g2_desk, 0.0, Vector3.ONE, Vector3(1.35, 0.78, 0.72))
	_spawn_seat(g2, "Guest2Chair", "chair.glb", Vector3(7.4, 0.0, 7.0), g2_desk, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g2, "Guest2Armchair", "furniture_armchair_velvet.glb", Vector3(7.95, 0.0, 10.6), Vector3(7.95, 0.0, 7.5), "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g2, "Guest2Vanity", "furniture_vanity.glb", Vector3(11.35, 0.0, 6.2), -90.0, Vector3(0.82, 0.95, 0.82), Vector3(1.0, 1.4, 0.52))
	_spawn_detail(g2, "Guest2VanityStool", "ottoman", Vector3(10.8, 0.0, 6.2))
	_spawn_detail(g2, "Guest2AC", "ac_wall", Vector3(6.15, 2.65, 6.6), 90.0)
	_spawn_light(g2, "GuestSuite2Light", Vector3(9.0, 2.8, 8.5), Color(1.0, 0.86, 0.64), 1.1, 7.5)


func _populate_maids_lounge(parent: Node3D) -> void:
	## X: 8.0..20.0, Z: -5.5..1.5 (avoiding ELEVATOR_SHAFT X: 8..11, Z: -1.5..1.5)
	var g := _room(parent, "Room_MaidsLounge")
	var lounge_tbl := Vector3(15.5, 0.0, -2.5)
	_spawn_glb(g, "MaidsCoffeeTable", "table_round.glb", lounge_tbl, 0.0, Vector3(0.95, 0.72, 0.95), Vector3(0.95, 0.6, 0.95))
	_spawn_seat(g, "MaidsEmeraldSofa", "furniture_sofa_emerald.glb", Vector3(15.5, 0.0, -0.45), lounge_tbl, "sofa", Vector3.ONE, Vector3(2.2, 0.9, 0.95))
	_spawn_seat(g, "MaidsArmchair", "furniture_armchair_velvet.glb", Vector3(13.25, 0.0, -2.5), lounge_tbl, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "MaidsBookshelf", "furniture_bookshelf_tall.glb", Vector3(18.0, 0.0, -4.95), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "MaidsTeaCounter", "furniture_kitchen_island.glb", Vector3(12.35, 0.0, -4.95), 0.0, Vector3(0.72, 0.95, 0.72), Vector3(1.55, 0.95, 0.78))
	_spawn_glb(g, "MaidsTeaMachine", "coffee_machine.glb", Vector3(12.35, 0.92, -4.95), 0.0, Vector3(0.9, 0.9, 0.9))
	_spawn_glb(g, "MaidsLamp", "lamp_floor.glb", Vector3(19.1, 0.0, 0.6), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_detail(g, "MaidsAC", "ac_wall", Vector3(16.0, 2.65, -5.35))

	# Balcony_MaidsEast chairs (X=20..22, Z=-4.5..0.0)
	_spawn_seat(g, "MaidsBalconyChair_N", "furniture_armchair_velvet.glb", Vector3(21.0, 0.0, -3.65), Vector3(21.0, 0.0, -0.85), "armchair", Vector3(0.9, 0.92, 0.9), Vector3(0.85, 0.95, 0.85))
	_spawn_seat(g, "MaidsBalconyChair_S", "furniture_armchair_velvet.glb", Vector3(21.0, 0.0, -0.85), Vector3(21.0, 0.0, -3.65), "armchair", Vector3(0.9, 0.92, 0.9), Vector3(0.85, 0.95, 0.85))
	_spawn_light(g, "MaidsLoungeLight", Vector3(15.5, 2.8, -2.5), Color(1.0, 0.86, 0.64), 1.3, 9.0)
	_info(g, "Info_MaidsLounge", "Lounge das Maids", "Sala de estar privativa, estação de chá e varanda leste das Maids.", Vector3(16.6, 0.0, -4.4))


func _populate_maid_suites(parent: Node3D) -> void:
	## maid_suite_1 (X: 12..20, Z: 1.5..6.0) & maid_suite_2 (X: 12..20, Z: 6.0..12.0)
	var s1 := _room(parent, "Room_MaidSuite1")
	_spawn_bed_nightstands(s1, "Maid1", "bed.glb", Vector3(18.4, 0.0, 3.8), -90.0, Vector3(0.92, 0.95, 0.92), 1.18)
	_spawn_glb(s1, "Maid1Wardrobe", "bookshelf.glb", Vector3(14.4, 0.0, 2.0), 0.0, Vector3(0.9, 0.95, 0.9), Vector3(1.6, 2.1, 0.48))
	var m1_desk := Vector3(13.2, 0.0, 5.25)
	_spawn_glb(s1, "Maid1Desk", "desk.glb", m1_desk, 180.0, Vector3(0.92, 1.0, 0.92), Vector3(1.25, 0.78, 0.7))
	_spawn_seat(s1, "Maid1Chair", "chair.glb", Vector3(13.2, 0.0, 4.05), m1_desk, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_glb(s1, "Maid1Vanity", "furniture_vanity.glb", Vector3(17.55, 0.0, 5.5), 180.0, Vector3(0.8, 0.92, 0.8), Vector3(1.0, 1.4, 0.52))
	_spawn_detail(s1, "Maid1VanityStool", "ottoman", Vector3(17.55, 0.0, 4.95))
	_spawn_detail(s1, "Maid1AC", "ac_wall", Vector3(12.15, 2.65, 5.2), 90.0)
	_spawn_light(s1, "MaidSuite1Light", Vector3(16.0, 2.7, 3.8), Color(1.0, 0.86, 0.64), 1.1, 7.5)

	var s2 := _room(parent, "Room_MaidSuite2")
	_spawn_bed_nightstands(s2, "Maid2", "bed.glb", Vector3(18.4, 0.0, 9.5), -90.0, Vector3(0.95, 0.95, 0.95), 1.20)
	_spawn_glb(s2, "Maid2Wardrobe", "bookshelf.glb", Vector3(14.5, 0.0, 6.5), 0.0, Vector3(0.9, 0.95, 0.9), Vector3(1.6, 2.1, 0.48))
	var m2_desk := Vector3(13.2, 0.0, 11.2)
	_spawn_glb(s2, "Maid2Desk", "desk.glb", m2_desk, 180.0, Vector3(0.95, 1.0, 0.95), Vector3(1.3, 0.78, 0.72))
	_spawn_seat(s2, "Maid2Chair", "chair.glb", Vector3(13.2, 0.0, 10.0), m2_desk, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(s2, "Maid2Armchair", "furniture_armchair_velvet.glb", Vector3(16.0, 0.0, 7.9), Vector3(16.0, 0.0, 10.5), "armchair", Vector3(0.9, 0.95, 0.9), Vector3(0.85, 0.95, 0.85))
	_spawn_glb(s2, "Maid2Vanity", "furniture_vanity.glb", Vector3(12.6, 0.0, 7.2), 90.0, Vector3(0.8, 0.92, 0.8), Vector3(1.0, 1.4, 0.52))
	_spawn_detail(s2, "Maid2VanityStool", "ottoman", Vector3(13.15, 0.0, 7.2))
	_spawn_detail(s2, "Maid2AC", "ac_wall", Vector3(13.3, 2.65, 6.15))
	_spawn_light(s2, "MaidSuite2Light", Vector3(16.0, 2.7, 9.0), Color(1.0, 0.86, 0.64), 1.1, 8.0)
	_info(s2, "Info_MaidsWing", "Ala Privativa das Maids", "Suítes individuais das Maids com bancada de estudo, cama e banheiro.", Vector3(15.6, 0.0, 7.0))


# ============================================================================
# EXTERIORES (levels["ground"])
# ============================================================================

func _populate_conservatory(parent: Node3D) -> void:
	## Conservatório de Vidro: MansionPlan.PAVILIONS[0] = Rect2(-28.0, -18.0, 8.0, 6.0), floor Y = 0.10
	var g := _room(parent, "Room_Conservatory")
	var tea_pos := Vector3(-24.0, 0.10, -15.0)
	_spawn_glb(g, "ConservatoryTeaTable", "table_round.glb", tea_pos, 0.0, Vector3(0.95, 0.78, 0.95), Vector3(0.95, 0.75, 0.95))
	_spawn_seat(g, "ConservatoryChair_W", "furniture_armchair_velvet.glb", Vector3(-25.75, 0.10, -15.0), tea_pos, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "ConservatoryChair_E", "furniture_armchair_velvet.glb", Vector3(-22.25, 0.10, -15.0), tea_pos, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))

	for cx in [-27.1, -20.9]:
		for cz in [-17.1, -12.9]:
			_spawn_glb(g, "ConsPlant_%d_%d" % [int(cx), int(cz)], "plant_pot.glb", Vector3(cx, 0.10, cz), 0.0, Vector3(1.15, 1.15, 1.15), Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "ConsBlossom_W", "tree_blossom.glb", Vector3(-26.9, 0.10, -15.0), 25.0, Vector3(0.34, 0.34, 0.34), Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "ConsBlossom_E", "tree_blossom.glb", Vector3(-21.1, 0.10, -15.0), -30.0, Vector3(0.34, 0.34, 0.34), Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "ConsFlower_N", "flowerbed.glb", Vector3(-24.0, 0.10, -17.2), 0.0, Vector3(0.85, 0.85, 0.85))
	_spawn_light(g, "ConservatoryWarmLight", Vector3(-24.0, 2.3, -15.0), Color(1.0, 0.86, 0.62), 1.5, 8.5)
	_spawn_poi(g, "conservatory_tea", tea_pos, Vector3(0.0, 0.0, 1.3), "drinking")


func _populate_pool_terrace(parent: Node3D) -> void:
	## North Infinity Pool Terrace: PoolDeck X: -18..18, Z: -23.5..-12.0 at Y = 0.16; Pool Basin X: -9..9, Z: -21.5..-15.5
	var g := _room(parent, "Exterior_PoolTerrace")
	var deck_y := 0.16
	var cream := Color(0.95, 0.94, 0.90)
	var travertine := _mats.ivory_stone()

	# 8 Poolside Sun Loungers (4 West at X=-13.2 facing East, 4 East at X=12.1 facing West)
	for i in range(4):
		var lz := -20.8 + float(i) * 1.75
		_spawn_lounger(g, "PoolLounger_W_%d" % i, Vector3(-13.2, deck_y, lz), Vector3(0.0, deck_y, lz), cream)
		_spawn_lounger(g, "PoolLounger_E_%d" % i, Vector3(12.1, deck_y, lz), Vector3(0.0, deck_y, lz), cream)

	# Side tables & resort parasols
	_cyl_prop(g, "PoolSideTable_W_1", Vector3(-13.4, deck_y + 0.25, -19.92), 0.26, 0.50, travertine, true)
	_swap_props(g, ["PoolSideTable_W_1"], "side_table", Vector3(-13.4, deck_y, -19.92))
	_cyl_prop(g, "PoolSideTable_W_2", Vector3(-13.4, deck_y + 0.25, -16.42), 0.26, 0.50, travertine, true)
	_swap_props(g, ["PoolSideTable_W_2"], "side_table", Vector3(-13.4, deck_y, -16.42))
	_spawn_parasol(g, "PoolParasol_W_1", Vector3(-14.5, deck_y, -19.92), Color(0.96, 0.94, 0.88))
	_spawn_parasol(g, "PoolParasol_W_2", Vector3(-14.5, deck_y, -16.42), Color(0.96, 0.94, 0.88))
	_cyl_prop(g, "PoolSideTable_E_1", Vector3(12.2, deck_y + 0.25, -19.92), 0.26, 0.50, travertine, true)
	_swap_props(g, ["PoolSideTable_E_1"], "side_table", Vector3(12.2, deck_y, -19.92))
	_cyl_prop(g, "PoolSideTable_E_2", Vector3(12.2, deck_y + 0.25, -16.42), 0.26, 0.50, travertine, true)
	_swap_props(g, ["PoolSideTable_E_2"], "side_table", Vector3(12.2, deck_y, -16.42))
	_spawn_parasol(g, "PoolParasol_E_1", Vector3(13.15, deck_y, -19.92), Color(0.96, 0.94, 0.88))
	_spawn_parasol(g, "PoolParasol_E_2", Vector3(13.15, deck_y, -16.42), Color(0.96, 0.94, 0.88))

	_spawn_anchor(g, "Anchor_PoolLounge", "Relaxar na Piscina", Vector3(-13.2, deck_y, -19.05), Vector3(0.0, 0.16, 0.0), "east", "sitting")


func _populate_gourmet_pergola(parent: Node3D) -> void:
	## Pergola at X: 14..20, Z: -18..-12.5 (Y=0.16, GourmetCounter at (18.1, 0, -17.1)) & Gazebo dining at X: 20.5..27.0, Z: -20.5..-15.0 (Y=0.0)
	var g := _room(parent, "Exterior_GourmetPergola")
	var teak := _mats.walnut_wood()
	var embers := _mats.get_pbr_mat("bbq_embers", Color(0.95, 0.34, 0.08), 0.7, 0.0, Color(1.0, 0.36, 0.08), 1.8)

	# BBQ grill hood, embers & faucet atop MansionArchitecture's GourmetCounter (18.1, 1.13, -17.1) + 3 bar stools
	_box_prop(g, "GourmetBBQHood", Vector3(17.5, 2.15, -17.1), Vector3(1.25, 0.72, 0.82), _mats.get_pbr_mat("bbq_iron", Color(0.16, 0.17, 0.20), 0.4, 0.7), false)
	_box_prop(g, "GourmetEmbers", Vector3(17.5, 1.15, -17.1), Vector3(0.90, 0.05, 0.48), embers, false)
	_cyl_prop(g, "GourmetSinkFaucet", Vector3(18.9, 1.29, -17.25), 0.03, 0.32, _mats.brass(), false)
	for i in range(3):
		var sx := 17.1 + float(i) * 1.0
		_spawn_seat(g, "GourmetBarStool_%d" % i, "chair.glb", Vector3(sx, 0.16, -15.85), Vector3(sx, 0.16, -17.1), "chair", Vector3(0.88, 1.1, 0.88), Vector3(0.45, 1.0, 0.45))

	# 8-seat outdoor teak dining table in Gazebo Lounge (X: 20.5..27.0, Z: -20.5..-15.0)
	var tbl := Vector3(23.25, 0.0, -17.75)
	_box_prop(g, "GourmetTeakTable", tbl + Vector3(0.0, 0.76, 0.0), Vector3(2.8, 0.08, 1.15), teak, true)
	_box_prop(g, "GourmetTableLeg_W", tbl + Vector3(-1.0, 0.36, 0.0), Vector3(0.16, 0.72, 0.90), teak, true)
	_box_prop(g, "GourmetTableLeg_E", tbl + Vector3(1.0, 0.36, 0.0), Vector3(0.16, 0.72, 0.90), teak, true)
	_swap_props(g, ["GourmetTeakTable", "GourmetTableLeg_W", "GourmetTableLeg_E"], "table_teak", tbl)
	_spawn_detail(g, "GourmetGrill", "bbq", Vector3(15.3, 0.16, -17.3))
	for i in range(3):
		var cx := 22.35 + float(i) * 0.90
		_spawn_seat(g, "GourmetChair_N_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, -18.95), Vector3(cx, 0.0, -17.75), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
		_spawn_seat(g, "GourmetChair_S_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, -16.55), Vector3(cx, 0.0, -17.75), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g, "GourmetChair_W", "furniture_dining_chair.glb", Vector3(21.25, 0.0, -17.75), tbl, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g, "GourmetChair_E", "furniture_dining_chair.glb", Vector3(25.25, 0.0, -17.75), tbl, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))

	_spawn_light(g, "GourmetPergolaLight", Vector3(17.0, 2.8, -15.2), Color(1.0, 0.78, 0.44), 1.7, 9.0)
	_spawn_light(g, "GazeboWarmLight", Vector3(23.75, 2.7, -17.75), Color(1.0, 0.80, 0.48), 1.8, 9.5)
	_spawn_poi(g, "gourmet_grill", Vector3(17.5, 0.16, -17.1), Vector3(0.0, 0.0, 1.4), "idle")


func _populate_fire_pit(parent: Node3D) -> void:
	## Lounge Fire Pit: MansionPlan.PAVILIONS[3] = Rect2(21.0, -11.0, 6.5, 6.5), FirePit_Bowl at (23.95, 0.05, -7.55)
	var g := _room(parent, "Exterior_FirePit")
	var center := Vector3(23.95, 0.05, -7.55)
	_spawn_seat(g, "FirePitArmchair_W", "furniture_armchair_velvet.glb", Vector3(21.55, 0.05, -7.55), center, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "FirePitArmchair_S", "furniture_armchair_velvet.glb", Vector3(23.95, 0.05, -5.15), center, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "FirePitArmchair_NW", "furniture_armchair_velvet.glb", Vector3(22.15, 0.05, -9.25), center, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "FirePitArmchair_SE", "furniture_armchair_velvet.glb", Vector3(25.65, 0.05, -5.75), center, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_poi(g, "fire_pit", center, Vector3(-1.5, 0.0, 1.4), "idle")


func _populate_garden(parent: Node3D) -> void:
	## South Arrival Court + perimeter landscaping & night lamps (keeping AutoGate & paths clear)
	var g := _room(parent, "Exterior_Garden")

	# South Arrival Court grand tiered fountain (inside MansionArchitecture's SouthFountain_Basin)
	var south_fountain := Vector3(0.0, 0.0, 21.5)
	WaterFX.apply(_spawn_glb(g, "GrandGardenFountain", "garden_fountain_grand.glb", south_fountain, 0.0, Vector3.ONE, Vector3(2.8, 2.4, 2.8)))
	_spawn_light(g, "GardenFountainGlow", south_fountain + Vector3(0.0, 1.6, 0.0), Color(0.45, 0.85, 1.0), 1.9, 9.0)

	# Benches facing the south fountain (outside ±5.5 driveway)
	_spawn_seat(g, "GardenBench_W", "bench_garden.glb", Vector3(-6.4, 0.0, 21.5), south_fountain, "bench", Vector3.ONE, Vector3(1.4, 0.9, 0.8))
	_spawn_anchor(g, "Anchor_GardenBench", "Sentar no Jardim", Vector3(-6.4, 0.0, 21.5), Vector3(0.0, 0.16, 0.0), "east", "sitting")
	_spawn_seat(g, "GardenBench_E", "bench_garden.glb", Vector3(6.4, 0.0, 21.5), south_fountain, "bench", Vector3.ONE, Vector3(1.4, 0.9, 0.8))
	_spawn_seat(g, "GardenBench_SW", "bench_garden.glb", Vector3(-6.4, 0.0, 25.4), south_fountain, "bench", Vector3.ONE, Vector3(1.4, 0.9, 0.8))
	_spawn_seat(g, "GardenBench_SE", "bench_garden.glb", Vector3(6.4, 0.0, 25.4), south_fountain, "bench", Vector3.ONE, Vector3(1.4, 0.9, 0.8))

	# Topiaries framing arrival court & facade (AutoGate corridor X:-5.5..5.5 kept open)
	for tx in [-6.4, 6.4]:
		_spawn_glb(g, "Topiary_Ent_%d" % int(tx * 10.0), "garden_topiary.glb", Vector3(tx, 0.0, 13.4), 0.0, Vector3.ONE, Vector3(0.9, 2.1, 0.9))
		_spawn_glb(g, "Topiary_CourtN_%d" % int(tx * 10.0), "garden_topiary.glb", Vector3(tx, 0.0, 18.8), 0.0, Vector3.ONE, Vector3(0.9, 2.1, 0.9))
		_spawn_glb(g, "Topiary_CourtS_%d" % int(tx * 10.0), "garden_topiary.glb", Vector3(tx, 0.0, 27.6), 0.0, Vector3.ONE, Vector3(0.9, 2.1, 0.9))

	# Ornamental blossom & garden trees + flowerbeds (off paved walkways)
	_spawn_glb(g, "BlossomTree_SW", "tree_blossom.glb", Vector3(-16.5, 0.0, 18.6), 15.0, Vector3(0.75, 0.75, 0.75), Vector3(0.7, 2.6, 0.7))
	_spawn_glb(g, "BlossomTree_SE", "tree_blossom.glb", Vector3(16.5, 0.0, 18.6), -25.0, Vector3(0.75, 0.75, 0.75), Vector3(0.7, 2.6, 0.7))
	_spawn_glb(g, "GardenTree_W", "tree_garden.glb", Vector3(-26.8, 0.0, 4.5), 40.0, Vector3(0.85, 0.85, 0.85), Vector3(0.7, 2.6, 0.7))
	_spawn_glb(g, "GardenTree_E", "tree_garden.glb", Vector3(27.0, 0.0, 8.5), -15.0, Vector3(0.85, 0.85, 0.85), Vector3(0.7, 2.6, 0.7))

	for f in [Vector3(-12.5, 0.0, 12.8), Vector3(-7.6, 0.0, 12.8), Vector3(7.6, 0.0, 12.8), Vector3(12.5, 0.0, 12.8), Vector3(-17.5, 0.0, 12.8), Vector3(17.5, 0.0, 12.8)]:
		_spawn_glb(g, "Flowerbed_%d_%d" % [int(f.x), int(f.z)], "flowerbed.glb", f, 0.0)

	# NatureProps perimeter trees, bushes & flowers
	var nrng := RandomNumberGenerator.new()
	nrng.seed = 7341
	var trees := [
		[Vector3(-26.5, 0.0, 26.0), "Tree_SW"], [Vector3(25.0, 0.0, 26.5), "Tree_SE"],
		[Vector3(-27.0, 0.0, 11.5), "Tree_W"], [Vector3(-27.0, 0.0, -5.0), "Tree_NW"],
		[Vector3(27.2, 0.0, 4.8), "Tree_E"], [Vector3(27.2, 0.0, 22.0), "Tree_E2"],
		[Vector3(-9.5, 0.0, 28.0), "Tree_GateW"], [Vector3(9.5, 0.0, 28.0), "Tree_GateE"],
	]
	for t in trees:
		NatureProps.tree(g, t[0], nrng, false, t[1])
	for b in [Vector3(-20.0, 0.0, 18.2), Vector3(-9.2, 0.0, 19.0), Vector3(9.2, 0.0, 19.0), Vector3(26.5, 0.0, 12.0), Vector3(-26.5, 0.0, -9.5), Vector3(27.2, 0.0, 15.0)]:
		NatureProps.spawn(g, NatureProps.pick(NatureProps.BUSHES, nrng), b, nrng.randf_range(0.0, 360.0), nrng.randf_range(0.55, 0.75))
	for fl in [Vector3(-13.0, 0.0, 18.2), Vector3(-8.2, 0.0, 27.6), Vector3(8.2, 0.0, 27.6), Vector3(13.0, 0.0, 18.2), Vector3(-26.5, 0.0, 8.0)]:
		NatureProps.spawn(g, NatureProps.pick(NatureProps.FLOWERS, nrng), fl, nrng.randf_range(0.0, 360.0), nrng.randf_range(0.45, 0.6))

	# Classical streetlamps & garden postes along main paths (night_lamp = true)
	var lamps := [
		Vector3(-5.8, 0.0, 18.2), Vector3(5.8, 0.0, 18.2),
		Vector3(-5.8, 0.0, 27.8), Vector3(5.8, 0.0, 27.8),
		Vector3(-9.8, 0.0, 14.2), Vector3(9.8, 0.0, 14.2),
		Vector3(-18.6, 0.0, -22.5), Vector3(18.6, 0.0, -22.5),
	]
	for p: Vector3 in lamps:
		_spawn_glb(g, "Streetlamp_%d_%d" % [int(p.x), int(p.z)], "streetlamp.glb", p, 0.0, Vector3.ONE, Vector3(0.4, 2.4, 0.4))
		_spawn_light(g, "StreetlampGlow_%d_%d" % [int(p.x), int(p.z)], p + Vector3(0.0, 2.2, 0.0), Color(1.0, 0.78, 0.42), 1.4, 7.5)

	var postes := [Vector3(-20.4, 0.0, -13.0), Vector3(20.6, 0.0, -5.0), Vector3(-20.8, 0.0, 4.0)]
	for pp: Vector3 in postes:
		_spawn_glb(g, "Poste_%d_%d" % [int(pp.x), int(pp.z)], "poste_jardim_1.glb", pp, 0.0, Vector3.ONE, Vector3(0.35, 2.2, 0.35))
		_spawn_light(g, "PosteGlow_%d_%d" % [int(pp.x), int(pp.z)], pp + Vector3(0.0, 2.0, 0.0), Color(1.0, 0.80, 0.48), 1.2, 6.5)
