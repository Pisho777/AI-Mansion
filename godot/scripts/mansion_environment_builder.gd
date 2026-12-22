class_name MansionEnvironmentBuilder
extends RefCounted

## Modular orchestrator for the continuous AI MANSION world (Godot 4.7).
## Combines MansionMaterials, MansionArchitecture (the plan of MansionPlan: térreo,
## 2nd floor, cellar, twin staircase, garden pavilions), MansionRooms (furniture, decor,
## lighting, anchors), and NavigationRegion3D into one continuous MansionEstate.

const ElevatorSystemScript := preload("res://scripts/world/elevator_system.gd")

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
	# Not the pool interior: nobody walks a route under the water.
	nav_mesh.geometry_collision_mask = NpcMover.WORLD_LAYER | PoolStructure.GUARD_LAYER
	# NPC-NAV-01: routes must keep the 0.26 m NPC capsule off walls and handrails. With 0.25 m
	# cells the simplified outline passed closer than that and NPCs got caught on corners.
	nav_mesh.cell_size = 0.10
	nav_mesh.cell_height = 0.15
	nav_mesh.edge_max_error = 1.0
	# Both in cells: drops walkable patches on top of furniture, merges the rest as before.
	nav_mesh.region_min_size = 12.0
	nav_mesh.region_merge_size = 50.0
	nav_mesh.agent_radius = 0.30
	nav_mesh.agent_height = 1.5
	nav_mesh.agent_max_climb = 0.30
	nav_mesh.agent_max_slope = 45.0
	nav_region.navigation_mesh = nav_mesh
	root.add_child(nav_region)

	var levels := arch.build_all(nav_region)
	rooms.populate_all(levels)
	OfficeHQArchitecture.new(arch).build_into()
	OfficeHQRooms.new().populate_into(levels)

	# Keep dynamic AutoGate assemblies as children of MansionEstate (outside NavigationRegion3D)
	# so closed sliding leaves block CharacterBody3D physics on layer 1 without sealing static NavMesh paths.
	for g_any in nav_region.find_children("*", "AutoGate", true, false):
		var gate := g_any as Node3D
		if gate != null and gate.get_parent() != null:
			var g_pos := gate.position
			gate.get_parent().remove_child(gate)
			root.add_child(gate)
			gate.position = g_pos

	# Handrails and stair flights stay out of the bake: NpcPathPlanner links the storeys.
	var stair_rail_cols := Node3D.new()
	stair_rail_cols.name = "StairHandrailColliders"
	root.add_child(stair_rail_cols)
	for sb_any in nav_region.find_children("*", "StaticBody3D", true, false):
		var sb := sb_any as StaticBody3D
		if sb != null and bool(sb.get_meta("nav_exclude", false)) and sb.get_parent() != null:
			var xf := sb.transform
			var cur := sb.get_parent() as Node3D
			while cur != null and cur != root:
				xf = cur.transform * xf
				cur = cur.get_parent() as Node3D
			sb.get_parent().remove_child(sb)
			stair_rail_cols.add_child(sb)
			sb.transform = xf

	var elevator := ElevatorSystemScript.new()
	root.add_child(elevator)
	elevator.add_to_group("elevators")
	elevator.setup(
		"MansionElevator",
		MansionPlan.ELEVATOR_SHAFT.get_center(),
		Vector3(0.0, 0.0, 1.0),
		[
			{"storey": -1, "label": "Subsolo (-1)", "short": "-1", "elevation": WorldLevels.storey_elevation(-1)},
			{"storey": 0, "label": "1º Andar (Térreo)", "short": "1º", "elevation": WorldLevels.storey_elevation(0)},
			{"storey": 1, "label": "2º Andar (Superior)", "short": "2º", "elevation": WorldLevels.storey_elevation(1)},
		],
		wall_system,
		nav_region
	)

	NpcPathPlanner.build_stair_links(root, nav_region)

	root.set_meta("levels", levels)

	# Bake navigation mesh only after entering the SceneTree to avoid root-not-in-tree errors
	nav_region.tree_entered.connect(func() -> void:
		var nav_map := nav_region.get_navigation_map()
		NavigationServer3D.map_set_cell_size(nav_map, nav_mesh.cell_size)
		NavigationServer3D.map_set_cell_height(nav_map, nav_mesh.cell_height)
		nav_region.call_deferred("bake_navigation_mesh", true)
	, CONNECT_ONE_SHOT)

	return root

## Room id for a position, aware of every level (ground/basement/storeys). Rooms come
## from MansionPlan (VIS-C); garden pavilions (conservatory, gazebo, back terrace) are
## reported by their own id, the rest of the Solo is "garden".
static func get_room_id_for_position(pos: Vector3) -> String:
	if OfficeHQPlan.is_inside_office(pos):
		var oid := OfficeHQPlan.room_at(pos.x, pos.z, 0)
		return oid if oid != "" else "office_open_space"
	if not WorldLevels.is_inside_building(pos):
		var pav := MansionPlan.pavilion_at(pos.x, pos.z)
		return pav if pav != "" else "garden"
	var storey := WorldLevels.storey_for_height(pos.y)
	if storey < -1:
		storey = -1
	if storey > 1:
		storey = 1
	var id := MansionPlan.room_at(pos.x, pos.z, storey)
	if id != "":
		return id
	# Inside a footprint but outside every room of that storey (e.g. the térreo deck
	# under a low roof, or the basement outside the cellar): nearest storey room.
	if storey == -1:
		return "basement_hall"
	id = MansionPlan.room_at(pos.x, pos.z, 0)
	return id if id != "" else "grand_hall"

## Display labels for the legacy ids that no longer have a room of their own.
const _ROOM_LABELS := {
	"belvedere": "Mirante",
	"roof": "Telhado",
}

static func get_room_label_for_position(pos: Vector3) -> String:
	var room := get_room_id_for_position(pos)
	if room.begins_with("office_"):
		return "Sede Corporativa — %s" % OfficeHQPlan.display_name(room)
	if room == "garden":
		if not MansionPlan.ESTATE_BOUNDS.has_point(Vector2(pos.x, pos.z)):
			return "Mapa — %s" % WorldMapLayout.place_name(Vector2(pos.x, pos.z))
		if absf(pos.x) < 5.5 and pos.z > 17.5 and pos.z < 26.0:
			return "Solo — Jardim, Praça da Fonte"
		if pos.z < -12.0 and absf(pos.x) < 18.0:
			return "Solo — Piscina Borda Infinita & Terraço"
		if pos.z > 21.5 and absf(pos.x) > 4.5:
			return "Solo — Jardim, Parterres"
		return "Solo — Jardim & Pátio Externo"
	if MansionPlan.get_room(room).is_empty():
		return "Solo — %s" % MansionPlan.display_name(room)
	var storey := WorldLevels.storey_for_height(pos.y)
	var label := MansionPlan.display_name(room)
	if _ROOM_LABELS.has(room):
		label = str(_ROOM_LABELS[room])
	return "%s — %s" % [WorldLevels.storey_display_name(clampi(storey, -1, 1)), label]

## Storey index (builder floor index) for a position: 0 outside or on the first floor.
static func get_floor_index_for_position(pos: Vector3) -> int:
	if not WorldLevels.is_inside_building(pos):
		return 0
	return WorldLevels.storey_for_height(pos.y)
