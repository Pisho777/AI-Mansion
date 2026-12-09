class_name MansionEnvironmentBuilder
extends RefCounted

## Modular orchestrator for the continuous AI MANSION world (Godot 4.7).
## Combines MansionMaterials, MansionArchitecture (2 floors + functional imperial
## staircase + integrated garden terrain), MansionRooms (luxury furniture, decor,
## lighting, anchors), and NavigationRegion3D into one continuous MansionEstate.

static func build_continuous_estate(wall_system: SmartWallSystem = null) -> Node3D:
	var root := Node3D.new()
	root.name = "MansionEstate"

	var mats := MansionMaterials.new()
	var arch := MansionArchitecture.new(mats, wall_system)
	var rooms := MansionRooms.new()

	var nav_region := NavigationRegion3D.new()
	nav_region.name = "NavigationRegion3D"
	var nav_mesh := NavigationMesh.new()
	nav_mesh.geometry_parsed_geometry_type = NavigationMesh.PARSED_GEOMETRY_STATIC_COLLIDERS
	nav_mesh.cell_size = 0.25
	nav_mesh.cell_height = 0.25
	nav_mesh.agent_radius = 0.25
	nav_mesh.agent_height = 1.5
	nav_mesh.agent_max_climb = 0.50
	nav_mesh.agent_max_slope = 45.0
	nav_region.navigation_mesh = nav_mesh
	root.add_child(nav_region)

	arch.build_all(nav_region)
	rooms.populate_all(nav_region)

	# Bake navigation mesh only after entering the SceneTree to avoid root-not-in-tree errors
	nav_region.tree_entered.connect(func() -> void:
		nav_region.call_deferred("bake_navigation_mesh", true)
	, CONNECT_ONE_SHOT)

	return root

static func get_room_label_for_position(pos: Vector3) -> String:
	if pos.z > 4.2:
		if pos.x > 6.5 and pos.z > 9.5 and pos.z < 15.5:
			return "Jardim — Gazebo Floral"
		if absf(pos.x) < 3.6 and pos.z > 9.5 and pos.z < 15.5:
			return "Jardim — Praça da Fonte"
		return "Jardim & Pátio Externo"

	if pos.y >= 2.4:
		if pos.x < -5.0:
			return "2º Pavimento — Biblioteca" if pos.z < -4.5 else "2º Pavimento — Suíte Master"
		if pos.x > 5.0:
			return "2º Pavimento — Escritório Tecnológico"
		return "2º Pavimento — Galeria Superior"

	if pos.x < -5.0:
		return "Térreo — Sala de Jantar" if pos.z < -5.0 else "Térreo — Sala de Estar"
	if pos.x > 5.0:
		return "Térreo — Cozinha & Copa" if pos.z < -4.0 else "Térreo — Conservatório"
	return "Térreo — Salão Principal"

static func get_room_id_for_position(pos: Vector3) -> String:
	if pos.z > 4.2:
		return "garden"
	if pos.y >= 2.4:
		if pos.x < -5.0:
			return "library" if pos.z < -4.5 else "master_suite"
		if pos.x > 5.0:
			return "tech_study"
		return "grand_hall"
	if pos.x < -5.0:
		return "dining_room" if pos.z < -5.0 else "living_room"
	if pos.x > 5.0:
		return "kitchen" if pos.z < -4.0 else "conservatory"
	return "grand_hall"

static func get_floor_index_for_position(pos: Vector3) -> int:
	return 1 if pos.y >= 2.4 else 0
