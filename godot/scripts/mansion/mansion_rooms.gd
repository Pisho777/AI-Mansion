class_name MansionRooms
extends RefCounted

## Modular room & garden decorator for AI MANSION (Godot 4.7).
## Instantiates independent .glb furniture, decor, accent lights and WorldInteractable
## anchors inside the Objects node of each BuildingLevel (floor-relative coordinates:
## y = 0 is the walking surface of that level), plus the garden on the Solo level.
## Positions follow MansionPlan (VIS-C); every room also gets a ceiling light from
## MansionArchitecture. Anchor ids are stable: agents and the backend refer to them.

const MODEL_DIR := "res://assets/models/"
const UPPER_Y := 0.0 # floor-relative: upper rooms live inside Level_floor_2

## Measured local forward unit vector (+Z = away from backrest) for every seating .glb.
## Verified by probing mesh bounding boxes and high-vertex (>0.55m) backrest centroids.
const MODEL_LOCAL_FRONT: Dictionary = {
	"furniture_dining_chair.glb": Vector3(0.0, 0.0, 1.0),
	"furniture_armchair_velvet.glb": Vector3(0.0, 0.0, 1.0),
	"chair.glb": Vector3(0.0, 0.0, 1.0),
	"furniture_sofa_emerald.glb": Vector3(0.0, 0.0, 1.0),
	"sofa.glb": Vector3(0.0, 0.0, 1.0),
	"bench_garden.glb": Vector3(0.0, 0.0, 1.0),
}

var _model_cache: Dictionary = {}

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
	var f1: Node3D = levels["floor_1"].objects
	var f2: Node3D = levels["floor_2"].objects
	var solo: Node3D = levels[WorldLevels.LEVEL_GROUND].objects
	# Térreo
	_populate_grand_hall(f1)
	_populate_entrance_hall(f1)
	_populate_library(f1)
	_populate_reading_room(f1)
	_populate_tech_study(f1)
	_populate_meeting_room(f1)
	_populate_music_room(f1)
	_populate_living_room(f1)
	_populate_dining_room(f1)
	_populate_kitchen(f1)
	_populate_service_wing(f1)
	# 2º andar
	_populate_master_suite(f2)
	_populate_upper_salon(f2)
	_populate_gallery(f2)
	_populate_guest_rooms(f2)
	_populate_studio(f2)
	_populate_east_suite(f2)
	_populate_family_lounge(f2)
	# Solo
	_populate_conservatory(solo)
	_populate_garden(solo)
	if levels.has("basement_1"):
		_populate_cellar(levels["basement_1"].objects)

func _load_glb(filename: String) -> PackedScene:
	if _model_cache.has(filename):
		return _model_cache[filename]
	var path := MODEL_DIR + filename
	if not ResourceLoader.exists(path):
		push_warning("Missing model asset: " + path)
		return null
	var scene := load(path) as PackedScene
	_model_cache[filename] = scene
	return scene

func _spawn_glb(
	parent: Node3D,
	node_name: String,
	filename: String,
	pos: Vector3,
	yaw_deg: float = 0.0,
	scale_vec: Vector3 = Vector3.ONE,
	col_size: Vector3 = Vector3.ZERO
) -> Node3D:
	var scene := _load_glb(filename)
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	holder.rotation_degrees.y = yaw_deg
	parent.add_child(holder)

	if scene != null:
		var inst := scene.instantiate()
		inst.scale = scale_vec
		holder.add_child(inst)
		# One draw call per material instead of one per sub-mesh (VIS-PERF-01).
		if inst is Node3D:
			MeshMerge.merge_instance(inst as Node3D, filename)

	if col_size != Vector3.ZERO:
		var body := StaticBody3D.new()
		body.name = "Col"
		var col := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = col_size
		col.shape = shape
		body.position = Vector3(0.0, col_size.y * 0.5, 0.0)
		body.add_child(col)
		holder.add_child(body)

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
	wi.title = prompt.trim_prefix("[E] ")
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
	# Day/night: every room and garden light follows the world clock (VIS-D).
	# Garden lights (lamps, fountain, gazebo) only shine from dusk to dawn.
	light.set_meta("base_energy", energy)
	var outdoor := node_name.begins_with("Streetlamp") or node_name.begins_with("Garden") or node_name.begins_with("Gazebo")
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

# ================================================================ térreo

func _populate_grand_hall(parent: Node3D) -> void:
	## Double-height Salão Principal: twin flights rise from z 2.4 to the gallery at
	## z -2.5; the centre lane between them stays clear.
	var g := _room(parent, "Room_GrandHall")
	_spawn_glb(g, "GrandChandelier", "decor_chandelier_grand.glb", Vector3(0.0, 6.2, 0.6), 0.0, Vector3(1.25, 1.25, 1.25))
	_spawn_light(g, "GrandHallLight", Vector3(0.0, 4.6, 0.6), Color(1.0, 0.88, 0.66), 2.4, 14.0)
	# Columns carrying the gallery around the open hall.
	for cx in [-4.0, 4.0]:
		for cz in [-2.5, 1.0]:
			_spawn_glb(g, "Col_%.0f_%.0f" % [cx, cz], "decor_column_classical.glb", Vector3(cx, 0.0, cz), 0.0, Vector3.ONE, Vector3(0.65, 3.5, 0.65))
	# Statues in the north corners, under the gallery, framing the garden doors.
	_spawn_glb(g, "StairStatue_W", "decor_statue_pedestal.glb", Vector3(-5.1, 0.0, -5.1), 135.0, Vector3.ONE, Vector3(0.85, 2.1, 0.85))
	_spawn_glb(g, "StairStatue_E", "decor_statue_pedestal.glb", Vector3(5.1, 0.0, -5.1), -135.0, Vector3.ONE, Vector3(0.85, 2.1, 0.85))
	_spawn_glb(g, "HallPlant_W", "plant_pot.glb", Vector3(-2.4, 0.0, -5.5), 0.0, Vector3(1.2, 1.2, 1.2), Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "HallPlant_E", "plant_pot.glb", Vector3(2.4, 0.0, -5.5), 0.0, Vector3(1.2, 1.2, 1.2), Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "HallPainting_W", "decor_painting_ornate.glb", Vector3(-5.85, 2.0, -1.0), -90.0)
	_spawn_glb(g, "HallPainting_E", "decor_painting_ornate.glb", Vector3(5.85, 2.0, -1.0), 90.0)

func _populate_entrance_hall(parent: Node3D) -> void:
	var g := _room(parent, "Room_EntranceHall")
	_spawn_glb(g, "CenterpiecePedestal", "emblem_pedestal.glb", Vector3(-4.6, 0.0, 9.6), 0.0, Vector3(1.0, 1.0, 1.0), Vector3(1.0, 1.2, 1.0))
	_spawn_glb(g, "EntrancePedestal_E", "emblem_pedestal.glb", Vector3(4.6, 0.0, 9.6), 0.0, Vector3(1.0, 1.0, 1.0), Vector3(1.0, 1.2, 1.0))
	for px in [-4.8, 4.8]:
		_spawn_glb(g, "EntrancePlant_%d" % int(px), "plant_pot.glb", Vector3(px, 0.0, 4.7), 0.0, Vector3(1.2, 1.2, 1.2), Vector3(0.5, 0.8, 0.5))
	_spawn_seat(g, "EntranceBench_W", "bench_garden.glb", Vector3(-5.3, 0.0, 5.9), Vector3(0.0, 0.0, 5.9), "bench", Vector3(0.9, 0.9, 0.9), Vector3(0.8, 0.9, 1.4))
	_spawn_seat(g, "EntranceBench_E", "bench_garden.glb", Vector3(5.3, 0.0, 5.9), Vector3(0.0, 0.0, 5.9), "bench", Vector3(0.9, 0.9, 0.9), Vector3(0.8, 0.9, 1.4))
	_spawn_glb(g, "EntranceChandelier", "chandelier.glb", Vector3(0.0, 3.2, 7.5), 0.0)

func _populate_library(parent: Node3D) -> void:
	## Biblioteca Principal [-20,-12] x [-6,1]: shelves between the windows.
	var g := _room(parent, "Room_Library")
	_spawn_light(g, "LibraryWarmLight", Vector3(-16.6, UPPER_Y + 2.4, -2.8), Color(1.0, 0.80, 0.52), 1.2, 7.5)
	_spawn_glb(g, "LibShelf_N1", "furniture_bookshelf_tall.glb", Vector3(-16.0, UPPER_Y, -5.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibShelf_W1", "furniture_bookshelf_tall.glb", Vector3(-19.55, UPPER_Y, -2.5), 90.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibShelf_E1", "furniture_bookshelf_tall.glb", Vector3(-12.45, UPPER_Y, -4.7), -90.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibShelf_E2", "furniture_bookshelf_tall.glb", Vector3(-12.45, UPPER_Y, -0.3), -90.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibLadder", "furniture_library_ladder.glb", Vector3(-15.0, UPPER_Y, -5.0), 180.0)
	_spawn_glb(g, "LibFireplace", "decor_fireplace_marble.glb", Vector3(-18.6, UPPER_Y, 0.45), 180.0, Vector3(0.9, 0.9, 0.9), Vector3(1.7, 1.5, 0.75))
	_spawn_light(g, "LibraryFireLight", Vector3(-18.6, 0.9, -0.2), Color(1.0, 0.62, 0.28), 1.4, 6.0)
	var lib_table := Vector3(-16.2, UPPER_Y, -3.1)
	_spawn_seat(g, "LibArmchair_1", "furniture_armchair_velvet.glb", Vector3(-17.6, UPPER_Y, -2.4), lib_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "LibArmchair_2", "furniture_armchair_velvet.glb", Vector3(-14.8, UPPER_Y, -3.8), lib_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "LibReadingTable", "table_round.glb", lib_table, 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_glb(g, "LibGlobe", "decor_globe_stand.glb", Vector3(-19.2, UPPER_Y, -5.2), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))
	_spawn_anchor(g, "Anchor_LibraryRead", "Ler na biblioteca", Vector3(-17.6, UPPER_Y, -2.4), Vector3(0.0, 0.16, 0.0), world_dir_to_8dir(lib_table - Vector3(-17.6, UPPER_Y, -2.4)), "sitting")
	_info(g, "Info_LibraryArchive", "acervo da biblioteca", "Arquivo local de obras, especificações técnicas e tomos da AI MANSION.", Vector3(-16.0, UPPER_Y, -4.9))

func _populate_reading_room(parent: Node3D) -> void:
	var g := _room(parent, "Room_ReadingRoom")
	# The cellar stair runs along the west wall (x -11.9..-10.5); furniture stays east.
	_spawn_glb(g, "ReadingShelf_N", "furniture_bookshelf_tall.glb", Vector3(-8.2, 0.0, -5.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	var reading_table := Vector3(-8.0, 0.0, -3.3)
	_spawn_seat(g, "ReadingArmchair_1", "furniture_armchair_velvet.glb", Vector3(-9.1, 0.0, -2.0), reading_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "ReadingArmchair_2", "furniture_armchair_velvet.glb", Vector3(-7.0, 0.0, -2.0), reading_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "ReadingTable", "table_round.glb", reading_table, 0.0, Vector3(0.8, 0.8, 0.8), Vector3(0.8, 0.7, 0.8))
	_spawn_glb(g, "ReadingLamp", "lamp_floor.glb", Vector3(-6.6, 0.0, -0.2), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))

func _populate_tech_study(parent: Node3D) -> void:
	## Escritório Tecnológico [-20,-12] x [3.5,11]: Hermes' command desk.
	var g := _room(parent, "Room_TechStudy")
	_spawn_light(g, "TechWarmLight", Vector3(-16.0, UPPER_Y + 2.7, 6.4), Color(1.0, 0.88, 0.68), 1.1, 7.0)
	_spawn_light(g, "TechCyanGlow", Vector3(-16.0, UPPER_Y + 1.4, 6.0), Color(0.32, 0.86, 1.0), 1.5, 6.0)
	var tech_desk := Vector3(-16.0, UPPER_Y, 6.4)
	_spawn_glb(g, "TechCommandDesk", "furniture_tech_desk.glb", tech_desk, 180.0, Vector3.ONE, Vector3(2.6, 1.1, 1.1))
	_spawn_seat(g, "TechChair", "furniture_dining_chair.glb", Vector3(-16.0, UPPER_Y, 7.8), tech_desk, "chair", Vector3.ONE, Vector3(0.55, 1.0, 0.55))
	_spawn_anchor(g, "Anchor_TechDesk", "Usar computador", Vector3(-16.0, UPPER_Y, 7.8), Vector3(0.0, 0.16, -0.1), world_dir_to_8dir(tech_desk - Vector3(-16.0, UPPER_Y, 7.8)), "working")
	_spawn_glb(g, "TechBookshelf_W", "furniture_bookshelf_tall.glb", Vector3(-19.55, UPPER_Y, 7.25), 90.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "TechBookshelf_E", "furniture_bookshelf_tall.glb", Vector3(-12.45, UPPER_Y, 6.2), -90.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "TechGlobe", "decor_globe_stand.glb", Vector3(-12.9, UPPER_Y, 9.9), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))
	_spawn_glb(g, "TechComputer", "computer.glb", Vector3(-13.4, UPPER_Y, 4.3), 0.0)

func _populate_meeting_room(parent: Node3D) -> void:
	var g := _room(parent, "Room_MeetingRoom")
	_spawn_glb(g, "MeetingTable", "furniture_dining_table.glb", Vector3(-9.0, 0.0, 6.0), 90.0, Vector3(0.85, 1.0, 0.85), Vector3(2.9, 0.8, 1.1))
	for i in range(2):
		var cz := 5.4 + float(i) * 1.2
		_spawn_seat(g, "MeetingChair_W_%d" % i, "furniture_dining_chair.glb", Vector3(-10.1, 0.0, cz), Vector3(-9.0, 0.0, cz), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
		_spawn_seat(g, "MeetingChair_E_%d" % i, "furniture_dining_chair.glb", Vector3(-7.9, 0.0, cz), Vector3(-9.0, 0.0, cz), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_glb(g, "MeetingPainting", "painting.glb", Vector3(-11.85, 1.9, 6.0), -90.0)
	_spawn_glb(g, "MeetingPlant", "plant_pot.glb", Vector3(-6.6, 0.0, 10.4), 0.0, Vector3.ONE, Vector3(0.5, 0.8, 0.5))

func _populate_music_room(parent: Node3D) -> void:
	## Sala de Música [6,13] x [-6,1]: the concert grand piano.
	var g := _room(parent, "Room_MusicRoom")
	var piano_pos := Vector3(9.5, 0.0, -3.4)
	_spawn_glb(g, "GrandPiano", "decor_piano_grand.glb", piano_pos, -35.0, Vector3.ONE, Vector3(1.7, 1.0, 1.9))
	_spawn_anchor(g, "Anchor_Piano", "[E] Tocar Piano de Cauda", Vector3(8.8, 0.0, -2.8), Vector3(0.0, 0.16, 0.0), world_dir_to_8dir(piano_pos - Vector3(8.8, 0.0, -2.8)), "sitting")
	_spawn_seat(g, "MusicArmchair", "furniture_armchair_velvet.glb", Vector3(11.8, 0.0, -0.3), piano_pos, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "MusicLamp", "lamp_floor.glb", Vector3(12.4, 0.0, -5.4), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "MusicPainting", "decor_painting_ornate.glb", Vector3(6.15, 2.0, -3.0), -90.0)

func _populate_living_room(parent: Node3D) -> void:
	## Sala de Estar Principal [13,24] x [-6,1].
	var g := _room(parent, "Room_LivingRoom")
	_spawn_glb(g, "LivingFireplace", "decor_fireplace_marble.glb", Vector3(23.45, 0.0, -2.6), 90.0, Vector3.ONE, Vector3(0.8, 1.6, 1.9))
	_spawn_light(g, "LivingFireLight", Vector3(22.5, 1.1, -2.6), Color(1.0, 0.62, 0.28), 2.1, 8.5)
	var coffee_pos := Vector3(20.2, 0.0, -2.6)
	_spawn_seat(g, "SofaEmerald_Main", "furniture_sofa_emerald.glb", Vector3(20.2, 0.0, -0.7), coffee_pos, "sofa", Vector3.ONE, Vector3(2.2, 0.9, 0.95))
	_spawn_anchor(g, "Anchor_LivingSofa", "Descansar no sofá", Vector3(20.2, 0.0, -0.9), Vector3(0.0, 0.18, 0.0), world_dir_to_8dir(coffee_pos - Vector3(20.2, 0.0, -0.9)), "sitting")
	_spawn_seat(g, "Armchair_N", "furniture_armchair_velvet.glb", Vector3(20.2, 0.0, -4.6), coffee_pos, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "CoffeeTable", "table_round.glb", coffee_pos, 0.0, Vector3(1.15, 0.72, 1.15), Vector3(1.1, 0.6, 1.1))
	_spawn_glb(g, "LivingLamp", "lamp_floor.glb", Vector3(16.0, 0.0, 0.3), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "LivingPainting", "decor_painting_ornate.glb", Vector3(13.25, 2.0, -4.8), -90.0)
	_spawn_seat(g, "LivingSofa_Side", "sofa.glb", Vector3(15.0, 0.0, -2.6), coffee_pos, "sofa", Vector3.ONE, Vector3(0.9, 0.9, 1.9))

func _populate_dining_room(parent: Node3D) -> void:
	## Sala de Jantar Formal [6,13] x [3.5,11.5].
	var g := _room(parent, "Room_DiningRoom")
	_spawn_glb(g, "DiningChandelier", "decor_chandelier_grand.glb", Vector3(9.5, 3.4, 7.5), 0.0, Vector3(0.85, 0.85, 0.85))
	_spawn_light(g, "DiningLight", Vector3(9.5, 2.7, 7.5), Color(1.0, 0.85, 0.58), 1.2, 7.0)
	_spawn_glb(g, "BanquetTable", "furniture_dining_table.glb", Vector3(9.5, 0.0, 7.5), 0.0, Vector3.ONE, Vector3(3.4, 0.8, 1.3))
	for i in range(3):
		var cx := 8.3 + float(i) * 1.2
		_spawn_seat(g, "DiningChair_N_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, 6.45), Vector3(cx, 0.0, 7.5), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
		_spawn_seat(g, "DiningChair_S_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, 8.55), Vector3(cx, 0.0, 7.5), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_anchor(g, "Anchor_Dining", "[E] Sentar na Sala de Jantar", Vector3(9.5, 0.0, 8.7), Vector3(0.0, 0.16, -0.1), "north", "sitting")
	_spawn_glb(g, "DiningCurtain", "decor_curtain_drape.glb", Vector3(8.5, 0.6, 11.25), 0.0)
	_spawn_glb(g, "DiningPainting", "decor_painting_ornate.glb", Vector3(6.25, 1.8, 10.0), -90.0)

func _populate_kitchen(parent: Node3D) -> void:
	## Cozinha [17,24] x [3.5,8.5] and Copa [13,17] x [3.5,8.5].
	var g := _room(parent, "Room_Kitchen")
	_spawn_light(g, "KitchenLight", Vector3(20.5, 2.8, 6.0), Color(1.0, 0.92, 0.78), 1.1, 7.5)
	_spawn_glb(g, "KitchenIsland_Main", "furniture_kitchen_island.glb", Vector3(20.8, 0.0, 5.6), 0.0, Vector3.ONE, Vector3(2.2, 0.95, 1.05))
	_spawn_glb(g, "CoffeeCounter", "furniture_kitchen_island.glb", Vector3(19.2, 0.0, 7.95), 0.0, Vector3(0.85, 0.95, 0.85), Vector3(1.8, 0.95, 0.9))
	_spawn_glb(g, "CoffeeMachine", "coffee_machine.glb", Vector3(19.2, 0.92, 7.95), 0.0, Vector3.ONE)
	_spawn_anchor(g, "Anchor_Coffee", "Preparar café", Vector3(19.2, 0.0, 6.95), Vector3(0.0, 0.0, 0.0), "south", "working")
	_spawn_glb(g, "KitchenCounter_E", "furniture_kitchen_island.glb", Vector3(23.45, 0.0, 5.6), 90.0, Vector3(0.8, 0.95, 0.8), Vector3(0.8, 0.95, 1.7))
	# Copa (breakfast nook)
	var bistro_pos := Vector3(15.2, 0.0, 7.4)
	_spawn_glb(g, "BistroTable", "table_round.glb", bistro_pos, 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_seat(g, "BistroChair_1", "furniture_dining_chair.glb", Vector3(14.2, 0.0, 7.4), bistro_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_anchor(g, "Anchor_Bistro", "[E] Sentar na Copa", Vector3(14.2, 0.0, 7.4), Vector3(0.0, 0.16, 0.0), world_dir_to_8dir(bistro_pos - Vector3(14.2, 0.0, 7.4)), "sitting")
	# Adega (térreo): wine racks along the south wall.
	for i in range(2):
		_spawn_glb(g, "WineRoomRack_%d" % i, "furniture_bookshelf_tall.glb", Vector3(15.0 + float(i) * 2.2, 0.0, 11.05), 180.0, Vector3(0.9, 0.9, 0.9), Vector3(1.8, 2.5, 0.45))
	_spawn_glb(g, "PantryShelf", "furniture_bookshelf_tall.glb", Vector3(16.55, 0.0, 4.6), -90.0, Vector3(0.8, 0.8, 0.8), Vector3(0.45, 2.3, 1.6))

func _populate_service_wing(parent: Node3D) -> void:
	var g := _room(parent, "Room_ServiceWing")
	_spawn_glb(g, "StorageShelf_1", "furniture_bookshelf_tall.glb", Vector3(12.5, 0.0, 17.05), 180.0, Vector3(0.8, 0.9, 0.8), Vector3(1.6, 2.5, 0.45))
	_spawn_glb(g, "LaundryCounter", "furniture_kitchen_island.glb", Vector3(16.25, 0.0, 16.9), 0.0, Vector3(0.9, 0.95, 0.8), Vector3(1.9, 0.95, 0.8))
	_spawn_glb(g, "StaffBed", "bed.glb", Vector3(20.25, 0.0, 15.8), 0.0)
	_spawn_glb(g, "StaffLamp", "lamp_floor.glb", Vector3(21.5, 0.0, 14.0), 0.0, Vector3(0.8, 0.8, 0.8), Vector3(0.4, 1.5, 0.4))
	_info(g, "Info_MachineRoom", "sala de máquinas", "Aquecimento, energia e manutenção da mansão.", Vector3(25.0, 0.0, 16.6))

# ================================================================ 2º andar

func _populate_master_suite(parent: Node3D) -> void:
	## Suíte Master [-20,-12] x [-6,1] with closet, bath and the north balcony.
	var g := _room(parent, "Room_MasterSuite")
	_spawn_light(g, "SuiteLight", Vector3(-16.0, UPPER_Y + 2.6, -2.5), Color(1.0, 0.84, 0.62), 1.0, 7.0)
	_spawn_glb(g, "MasterCanopyBed", "furniture_bed_canopy.glb", Vector3(-18.4, UPPER_Y, -2.5), -90.0, Vector3.ONE, Vector3(2.3, 2.4, 1.8))
	_spawn_anchor(g, "Anchor_MasterBed", "[E] Repousar na Suíte Master", Vector3(-18.4, UPPER_Y, -2.5), Vector3(0.2, 0.36, 0.0), "east", "sleeping")
	_spawn_glb(g, "SuiteVanity", "furniture_vanity.glb", Vector3(-10.5, UPPER_Y, -5.3), 180.0, Vector3.ONE, Vector3(1.25, 1.5, 0.6))
	_spawn_glb(g, "SuiteCurtain", "decor_curtain_drape.glb", Vector3(-19.75, UPPER_Y + 0.5, -0.75), -90.0)
	_spawn_glb(g, "SuiteLamp", "lamp_floor.glb", Vector3(-13.0, UPPER_Y, 0.3), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_seat(g, "SuiteArmchair", "furniture_armchair_velvet.glb", Vector3(-13.4, UPPER_Y, -4.6), Vector3(-16.0, UPPER_Y, -2.5), "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "ClosetShelf", "furniture_bookshelf_tall.glb", Vector3(-11.55, UPPER_Y, -1.0), 90.0, Vector3(0.8, 0.9, 0.8), Vector3(0.45, 2.5, 1.6))
	_spawn_glb(g, "BathVanity", "furniture_vanity.glb", Vector3(-6.5, UPPER_Y, -4.2), 90.0, Vector3.ONE, Vector3(0.6, 1.5, 1.25))

func _populate_upper_salon(parent: Node3D) -> void:
	## Salão do 2º Andar [-6,6] x [4,11]: lounge facing the south balcony. The old
	## belvedere seat now lives here, looking over the front garden.
	var g := _room(parent, "Room_UpperSalon")
	var salon_table := Vector3(0.0, 0.0, 7.6)
	_spawn_seat(g, "SalonSofa", "furniture_sofa_emerald.glb", Vector3(0.0, 0.0, 6.0), salon_table, "sofa", Vector3.ONE, Vector3(2.2, 0.9, 0.95))
	_spawn_glb(g, "SalonTable", "table_round.glb", salon_table, 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_seat(g, "BelvedereArmchair", "furniture_armchair_velvet.glb", Vector3(-3.2, 0.0, 9.6), Vector3(-3.2, 0.0, 22.0), "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_anchor(g, "Anchor_Belvedere", "[E] Contemplar o Jardim", Vector3(-3.2, 0.0, 9.6), Vector3(0.0, 0.16, 0.0), "south", "sitting")
	_spawn_glb(g, "BelvedereGlobe", "decor_globe_stand.glb", Vector3(5.2, 0.0, 10.2), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))
	_spawn_glb(g, "BelvedereLamp", "lamp_floor.glb", Vector3(-5.3, 0.0, 10.3), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "SalonPiano", "piano.glb", Vector3(4.4, 0.0, 5.4), 0.0)

func _populate_gallery(parent: Node3D) -> void:
	var g := _room(parent, "Room_Gallery")
	for px in [-5.0, 5.0]:
		_spawn_glb(g, "GalleryPainting_%d" % int(px), "decor_painting_ornate.glb", Vector3(px, 1.9, -5.85), 0.0)
	_spawn_seat(g, "GalleryBench", "bench_garden.glb", Vector3(0.0, 0.0, -5.2), Vector3(0.0, 0.0, 0.0), "bench", Vector3(0.9, 0.9, 0.9), Vector3(1.4, 0.9, 0.8))
	_spawn_glb(g, "GalleryPlant_W", "plant_pot.glb", Vector3(-5.4, 0.0, 3.3), 0.0, Vector3.ONE, Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "GalleryPlant_E", "plant_pot.glb", Vector3(5.4, 0.0, 3.3), 0.0, Vector3.ONE, Vector3(0.5, 0.8, 0.5))

func _populate_guest_rooms(parent: Node3D) -> void:
	var g := _room(parent, "Room_GuestRooms")
	_spawn_glb(g, "GuestBed", "furniture_bed_canopy.glb", Vector3(-18.4, 0.0, 7.2), -90.0, Vector3.ONE, Vector3(2.3, 2.4, 1.8))
	_spawn_glb(g, "GuestVanity", "furniture_vanity.glb", Vector3(-12.6, 0.0, 9.6), -90.0, Vector3.ONE, Vector3(0.6, 1.5, 1.25))
	_spawn_glb(g, "GuestLamp", "lamp_floor.glb", Vector3(-13.0, 0.0, 4.2), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "Bedroom3Bed", "bed.glb", Vector3(-7.4, 0.0, 8.0), 90.0)
	_spawn_glb(g, "Bedroom3Desk", "desk.glb", Vector3(-10.9, 0.0, 9.9), 0.0)

func _populate_studio(parent: Node3D) -> void:
	var g := _room(parent, "Room_Studio")
	var studio_desk := Vector3(9.5, 0.0, -5.0)
	_spawn_glb(g, "StudioDesk", "desk.glb", studio_desk, 0.0)
	_spawn_seat(g, "StudioChair", "chair.glb", Vector3(9.5, 0.0, -4.0), studio_desk, "chair")
	_spawn_glb(g, "StudioPainting", "painting.glb", Vector3(12.85, 1.8, -2.5), 90.0)
	_spawn_glb(g, "StudioGlobe", "decor_globe_stand.glb", Vector3(6.8, 0.0, -0.2), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))
	_spawn_glb(g, "StudioPlant", "plant_pot.glb", Vector3(12.3, 0.0, 0.3), 0.0, Vector3.ONE, Vector3(0.5, 0.8, 0.5))

func _populate_east_suite(parent: Node3D) -> void:
	var g := _room(parent, "Room_EastSuite")
	_spawn_glb(g, "EastSuiteBed", "furniture_bed_canopy.glb", Vector3(14.9, 0.0, -2.6), -90.0, Vector3.ONE, Vector3(2.3, 2.4, 1.8))
	_spawn_seat(g, "EastSuiteSofa", "sofa.glb", Vector3(21.0, 0.0, -5.2), Vector3(21.0, 0.0, -2.5), "sofa", Vector3.ONE, Vector3(1.9, 0.9, 0.9))
	_spawn_glb(g, "EastSuiteLamp", "lamp_floor.glb", Vector3(23.3, 0.0, 0.3), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "Bedroom5Bed", "bed.glb", Vector3(22.2, 0.0, 6.0), -90.0)
	_spawn_glb(g, "Bedroom5Lamp", "lamp_floor.glb", Vector3(17.6, 0.0, 8.0), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))

func _populate_family_lounge(parent: Node3D) -> void:
	var g := _room(parent, "Room_FamilyLounge")
	var lounge_table := Vector3(9.5, 0.0, 8.0)
	_spawn_seat(g, "LoungeSofa", "furniture_sofa_emerald.glb", Vector3(9.5, 0.0, 9.6), lounge_table, "sofa", Vector3.ONE, Vector3(2.2, 0.9, 0.95))
	_spawn_glb(g, "LoungeTable", "table_round.glb", lounge_table, 0.0, Vector3(0.9, 0.7, 0.9), Vector3(0.9, 0.6, 0.9))
	_spawn_seat(g, "LoungeArmchair", "furniture_armchair_velvet.glb", Vector3(7.2, 0.0, 7.6), lounge_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "LoungeScreen", "painting.glb", Vector3(9.5, 1.7, 4.15), 0.0)
	_spawn_glb(g, "LoungeLamp", "lamp_floor.glb", Vector3(12.4, 0.0, 10.9), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))

# ================================================================ subterrâneo

func _populate_cellar(parent: Node3D) -> void:
	## Adega Subterrânea [-20,-6] x [-6,1], under the library and the reading room;
	## the stair comes down along x -11.2 from the Sala de Leitura.
	var g := _room(parent, "Room_Cellar")
	_spawn_light(g, "CellarLight", Vector3(-15.0, 2.6, -2.5), Color(1.0, 0.72, 0.42), 1.6, 9.0)
	for i in range(3):
		var x := -18.6 + float(i) * 2.4
		_spawn_glb(g, "WineRack_%d" % i, "furniture_bookshelf_tall.glb", Vector3(x, 0.0, -5.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "WineRack_E", "furniture_bookshelf_tall.glb", Vector3(-6.45, 0.0, -3.0), -90.0, Vector3.ONE, Vector3(0.5, 2.8, 2.0))
	var tasting_table := Vector3(-15.0, 0.0, -2.0)
	_spawn_glb(g, "TastingTable", "table_round.glb", tasting_table, 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_seat(g, "TastingChair", "furniture_dining_chair.glb", Vector3(-15.0, 0.0, -1.0), tasting_table, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_anchor(g, "Anchor_Cellar", "[E] Sentar na Adega", Vector3(-15.0, 0.0, -1.0), Vector3(0.0, 0.16, 0.0), world_dir_to_8dir(tasting_table - Vector3(-15.0, 0.0, -1.0)), "sitting")
	_spawn_glb(g, "CellarLamp", "lamp_floor.glb", Vector3(-19.3, 0.0, 0.4), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_info(g, "Info_Cellar", "adega subterrânea", "Subterrâneo da mansão: adega e depósito, abaixo da biblioteca.", Vector3(-17.5, 0.0, -5.0))

# ================================================================ solo

func _populate_conservatory(parent: Node3D) -> void:
	## Estufa / Conservatório: detached glass house at the north-west of the garden.
	var g := _room(parent, "Room_Conservatory")
	var r: Rect2 = MansionPlan.PAVILIONS[0][3]
	var c := r.get_center()
	WaterFX.apply(_spawn_glb(g, "IndoorFountain", "fountain_garden.glb", Vector3(c.x, 0.1, c.y), 0.0, Vector3(0.7, 0.7, 0.7), Vector3(1.7, 1.2, 1.7)))
	_spawn_light(g, "ConservatoryLight", Vector3(c.x, 1.8, c.y), Color(0.55, 0.88, 1.0), 1.4, 7.0)
	for px in [r.position.x + 0.8, r.end.x - 0.8]:
		for pz in [r.position.y + 0.8, r.end.y - 0.8]:
			_spawn_glb(g, "ConsPlant_%.0f_%.0f" % [px, pz], "plant_pot.glb", Vector3(px, 0.1, pz), 0.0, Vector3(1.25, 1.25, 1.25), Vector3(0.5, 0.8, 0.5))
	_spawn_seat(g, "ConsBench", "bench_garden.glb", Vector3(c.x, 0.1, r.position.y + 0.8), Vector3(c.x, 0.1, c.y), "bench", Vector3(0.9, 0.9, 0.9), Vector3(1.4, 0.9, 0.8))

func _populate_garden(parent: Node3D) -> void:
	var g := _room(parent, "Exterior_Garden")

	# Grand tiered fountain on the south plaza, in line with the entrance.
	WaterFX.apply(_spawn_glb(g, "GrandGardenFountain", "garden_fountain_grand.glb", Vector3(0.0, 0.0, 22.0), 0.0, Vector3.ONE, Vector3(3.6, 2.4, 3.6)))
	_spawn_light(g, "GardenFountainGlow", Vector3(0.0, 1.6, 22.0), Color(0.45, 0.85, 1.0), 1.9, 8.5)
	# Back fountain on the north plaza, past the terrace.
	WaterFX.apply(_spawn_glb(g, "BackGardenFountain", "fountain_garden.glb", Vector3(0.0, 0.0, -14.0), 0.0, Vector3.ONE, Vector3(2.4, 1.6, 2.4)))
	_spawn_light(g, "GardenBackFountainGlow", Vector3(0.0, 1.4, -14.0), Color(0.45, 0.85, 1.0), 1.5, 7.0)

	# Gazebo in the north-east corner of the garden.
	var gz: Rect2 = MansionPlan.PAVILIONS[1][3]
	_spawn_glb(g, "FloralGazebo", "garden_gazebo.glb", Vector3(gz.get_center().x, 0.0, gz.get_center().y), 0.0, Vector3.ONE, Vector3(3.6, 3.4, 3.6))
	_spawn_light(g, "GazeboWarmLight", Vector3(gz.get_center().x, 2.4, gz.get_center().y), Color(1.0, 0.80, 0.45), 1.8, 8.0)

	# Topiaries framing the entrance, the plaza and the gate.
	for tx in [-5.4, 5.4]:
		_spawn_glb(g, "Topiary_Ent_%d" % int(tx), "garden_topiary.glb", Vector3(tx, 0.0, 13.4), 0.0, Vector3.ONE, Vector3(0.9, 2.1, 0.9))
	for tx in [-5.0, 5.0]:
		for tz in [18.3, 26.0]:
			_spawn_glb(g, "Topiary_%d_%d" % [int(tx), int(tz)], "garden_topiary.glb", Vector3(tx * (0.56 if tz > 20.0 else 1.0), 0.0, tz), 0.0, Vector3.ONE, Vector3(0.9, 2.1, 0.9))
	for tx in [-7.2, 7.2]:
		_spawn_glb(g, "Topiary_Back_%d" % int(tx), "garden_topiary.glb", Vector3(tx, 0.0, -10.6), 0.0, Vector3.ONE, Vector3(0.9, 2.1, 0.9))

	# Benches facing the fountains.
	var south_fountain := Vector3(0.0, 0.0, 22.0)
	var north_fountain := Vector3(0.0, 0.0, -14.0)
	_spawn_seat(g, "GardenBench_W", "bench_garden.glb", Vector3(-6.6, 0.0, 22.0), south_fountain, "bench", Vector3.ONE, Vector3(0.9, 0.9, 1.5))
	_spawn_anchor(g, "Anchor_GardenBench", "[E] Sentar no Jardim", Vector3(-6.6, 0.0, 22.0), Vector3(0.0, 0.16, 0.0), world_dir_to_8dir(south_fountain - Vector3(-6.6, 0.0, 22.0)), "sitting")
	_spawn_seat(g, "GardenBench_S", "bench_garden.glb", Vector3(6.6, 0.0, 22.0), south_fountain, "bench", Vector3.ONE, Vector3(0.9, 0.9, 1.5))
	_spawn_seat(g, "GardenBench_N", "bench_garden.glb", Vector3(-5.2, 0.0, -14.0), north_fountain, "bench", Vector3.ONE, Vector3(0.9, 0.9, 1.5))

	# Flowerbeds along the façades.
	for f in [Vector3(-11.0, 0.0, 12.9), Vector3(-7.4, 0.0, 12.9), Vector3(-11.0, 0.0, 16.2), Vector3(9.6, 0.0, 15.6), Vector3(-12.0, 0.0, -6.8), Vector3(-9.0, 0.0, -6.8), Vector3(9.0, 0.0, -6.8), Vector3(12.0, 0.0, -6.8)]:
		_spawn_glb(g, "Flowerbed_%d_%d" % [int(f.x), int(f.z)], "flowerbed.glb", f, 0.0)

	# Trees framing the property, from the nature model set (VIS-NAT-01).
	var nrng := RandomNumberGenerator.new()
	nrng.seed = 7341
	var trees := [
		[Vector3(-26.5, 0.0, 26.0), "Tree_SW"], [Vector3(25.0, 0.0, 26.5), "Tree_SE"],
		[Vector3(-27.0, 0.0, 10.5), "Tree_W"], [Vector3(-27.0, 0.0, -2.0), "Tree_NW"],
		[Vector3(29.0, 0.0, 4.0), "Tree_E"], [Vector3(29.0, 0.0, 22.0), "Tree_E2"],
		[Vector3(-11.0, 0.0, -14.0), "Tree_N1"], [Vector3(11.0, 0.0, -14.5), "Tree_N2"],
		[Vector3(28.2, 0.0, -14.0), "Tree_NE"], [Vector3(-17.0, 0.0, 17.0), "Tree_SW2"],
		# VIS-E: a few more trees so the front garden has shade and falling leaves.
		[Vector3(-10.8, 0.0, 15.4), "Tree_FrontW"], [Vector3(-26.8, 0.0, 17.0), "Tree_W2"],
		[Vector3(-9.0, 0.0, 29.0), "Tree_GateW"], [Vector3(9.0, 0.0, 29.0), "Tree_GateE"],
	]
	for t in trees:
		NatureProps.tree(g, t[0], nrng, false, t[1])
	# Flowering bushes and flower clumps along the lawn edges (off the paths).
	for b in [Vector3(-20.0, 0.0, 16.5), Vector3(-9.6, 0.0, 18.4), Vector3(9.6, 0.0, 18.4), Vector3(25.5, 0.0, 9.0), Vector3(-25.0, 0.0, -12.0), Vector3(16.0, 0.0, -13.0), Vector3(-16.0, 0.0, -13.0), Vector3(28.5, 0.0, 14.0)]:
		NatureProps.spawn(g, NatureProps.pick(NatureProps.BUSHES, nrng), b, nrng.randf_range(0.0, 360.0), nrng.randf_range(0.55, 0.75))
	for f in [Vector3(-13.0, 0.0, 14.8), Vector3(-3.6, 0.0, 28.0), Vector3(3.6, 0.0, 28.0), Vector3(-6.4, 0.0, -12.6), Vector3(6.4, 0.0, -12.6), Vector3(13.0, 0.0, 20.0), Vector3(-25.6, 0.0, 4.0), Vector3(25.6, 0.0, -4.0)]:
		NatureProps.spawn(g, NatureProps.pick(NatureProps.FLOWERS, nrng), f, nrng.randf_range(0.0, 360.0), nrng.randf_range(0.45, 0.6))

	# Classical streetlamps with warm night glow along the main paths.
	var lamps := [Vector3(-2.4, 0.0, 18.4), Vector3(2.4, 0.0, 18.4), Vector3(-2.4, 0.0, 27.0), Vector3(2.4, 0.0, 27.0),
		Vector3(-8.6, 0.0, 15.0), Vector3(8.6, 0.0, 15.0), Vector3(-6.6, 0.0, -10.8), Vector3(6.6, 0.0, -10.8)]
	for p: Vector3 in lamps:
		_spawn_glb(g, "Streetlamp_%d_%d" % [int(p.x), int(p.z)], "streetlamp.glb", p, 0.0, Vector3.ONE, Vector3(0.4, 2.4, 0.4))
		_spawn_light(g, "StreetlampGlow_%d_%d" % [int(p.x), int(p.z)], p + Vector3(0.0, 2.2, 0.0), Color(1.0, 0.78, 0.42), 1.4, 7.5)
