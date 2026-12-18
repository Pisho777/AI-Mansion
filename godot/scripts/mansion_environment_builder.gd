class_name MansionEnvironmentBuilder
extends RefCounted

## Modular orchestrator for the continuous AI MANSION world (Godot 4.7).
## Combines MansionMaterials, MansionArchitecture (the plan of MansionPlan: térreo,
## 2nd floor, cellar, twin staircase, garden pavilions), MansionRooms (furniture, decor,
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

	var levels := arch.build_all(nav_region)
	rooms.populate_all(levels)
	OfficeHQArchitecture.new(arch).build_into()
	OfficeHQRooms.new().populate_into(levels)
	root.set_meta("levels", levels)

	# Bake navigation mesh only after entering the SceneTree to avoid root-not-in-tree errors
	nav_region.tree_entered.connect(func() -> void:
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
		return "cellar"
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
		if pos.z >= 30.0:
			return "Cidade — Avenida Principal"
		if pos.x >= 30.0 and pos.x <= 42.0:
			return "Cidade — Alameda Central"
		if absf(pos.x) < 5.5 and pos.z > 17.5 and pos.z < 26.0:
			return "Solo — Jardim, Praça da Fonte"
		if absf(pos.x) < 4.5 and pos.z < -10.0:
			return "Solo — Jardim, Fonte dos Fundos"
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
