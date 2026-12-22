class_name OfficeHQRooms
extends RefCounted

## Populates all 15 rooms of AI MANSION Sede Corporativa (Office HQ — 1º Andar)
## plus Alameda Central & Avenida Principal exterior lighting/benches inside the
## BuildingLevels built by MansionArchitecture + OfficeHQArchitecture.
##
## Every chair/sofa/bench registers in "mansion_seats" with verified seat_info;
## every dedicated desk registers in "office_workstations" with workstation_info
## (tier, room_id, seat_node, desk_node) and creates a companion Anchor_<ws_id>
## WorldInteractable so both Master and AI Maids/Bots can use them cleanly.

var _rooms := MansionRooms.new()


func populate_into(levels: Dictionary) -> void:
	var f1 := (levels["floor_1"] as BuildingLevel).objects
	var solo := (levels[WorldLevels.LEVEL_GROUND] as BuildingLevel).objects

	_populate_managers(f1)
	_populate_ceo_suite(f1)
	_populate_open_space(f1)
	_populate_focus_booths(f1)
	_populate_qa_and_servers(f1)
	_populate_war_room(f1)
	_populate_lobby(f1)
	_populate_coffee_lounge(f1)
	_populate_office_details(f1, solo)
	_populate_city_exterior(solo)


# ---------------------------------------------------------------- executive & management

func _populate_managers(parent: Node3D) -> void:
	var specs := [
		["Room_OfficeMgrCreative", "office_mgr_creative", "office_mgr_01", 49.0, "Usar estação — Gestão Criativa", -1],
		["Room_OfficeMgrTech", "office_mgr_tech", "office_mgr_02", 55.0, "Usar estação — Gestão Técnica", 1],
		["Room_OfficeMgrProjects", "office_mgr_projects", "office_mgr_03", 61.0, "Usar estação — Gestão de Projetos", 1],
	]
	for sp in specs:
		var g := _group(parent, str(sp[0]))
		var room_id := str(sp[1])
		var ws_id := str(sp[2])
		var cx := float(sp[3])
		var side_sign := int(sp[5])

		var desk_pos := Vector3(cx, 0.0, -5.15)
		var chair_pos := Vector3(cx, 0.0, -6.25)
		_spawn_workstation(g, ws_id, "manager", room_id, desk_pos, chair_pos, desk_pos, str(sp[4]), true)

		# Two visitor chairs facing the manager across the desk
		_spawn_seat(g, "%s_VisitorW" % ws_id, "chair.glb", Vector3(cx - 0.85, 0.0, -4.05), desk_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
		_spawn_seat(g, "%s_VisitorE" % ws_id, "chair.glb", Vector3(cx + 0.85, 0.0, -4.05), desk_pos, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))

		# Side bookshelf / Kanban board
		var wall_x := cx + float(side_sign) * 2.55
		var rot_deg := -90.0 if side_sign > 0 else 90.0
		_spawn_glb(g, "%s_Shelf" % ws_id, "furniture_bookshelf_tall.glb", Vector3(wall_x, 0.0, -5.6), rot_deg, Vector3(0.85, 0.9, 0.85), Vector3(1.7, 2.5, 0.5))
		if room_id == "office_mgr_projects":
			_spawn_kanban_board(g, Vector3(63.82, 1.85, -5.0))


func _populate_ceo_suite(parent: Node3D) -> void:
	var g := _group(parent, "Room_OfficeCEOSuite")
	var desk_pos := Vector3(67.2, 0.0, -5.0)
	var chair_pos := Vector3(67.2, 0.0, -6.35)
	_spawn_workstation(g, "office_ceo_desk", "chief", "office_ceo_suite", desk_pos, chair_pos, desk_pos, "Usar estação Executiva (Chefe)", true, "furniture_tech_desk.glb", Vector3(2.3, 1.0, 1.0))

	# Bookshelves & decor along walls
	_spawn_glb(g, "CEO_Shelf_N", "furniture_bookshelf_tall.glb", Vector3(71.2, 0.0, -7.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "CEO_Globe", "decor_globe_stand.glb", Vector3(64.8, 0.0, -7.1), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))
	_spawn_glb(g, "CEO_Plant", "plant_pot.glb", Vector3(73.1, 0.0, -7.1), 0.0, Vector3(1.15, 1.15, 1.15), Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "CEO_Lamp", "lamp_floor.glb", Vector3(73.2, 0.0, -0.7), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))

	# Executive meeting lounge on east side
	var lounge_table := Vector3(70.8, 0.0, -3.5)
	_spawn_glb(g, "CEO_LoungeTable", "table_round.glb", lounge_table, 0.0, Vector3(0.95, 0.72, 0.95), Vector3(0.95, 0.65, 0.95))
	_spawn_seat(g, "CEO_Sofa", "furniture_sofa_emerald.glb", Vector3(72.6, 0.0, -3.5), lounge_table, "sofa", Vector3(0.9, 1.0, 0.9), Vector3(2.0, 0.9, 0.9))
	_spawn_seat(g, "CEO_Armchair_N", "furniture_armchair_velvet.glb", Vector3(70.8, 0.0, -5.3), lounge_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_seat(g, "CEO_Armchair_S", "furniture_armchair_velvet.glb", Vector3(70.8, 0.0, -1.7), lounge_table, "armchair", Vector3.ONE, Vector3(0.9, 1.0, 0.9))


# ---------------------------------------------------------------- open space (4 islands x 4 = 16)

func _populate_open_space(parent: Node3D) -> void:
	var g := _group(parent, "Room_OfficeOpenSpace")
	var islands := [
		["NW", 55.0, 3.1],
		["NE", 65.0, 3.1],
		["SW", 55.0, 8.9],
		["SE", 65.0, 8.9],
	]
	var ws_idx := 1
	for isl in islands:
		var ix := float(isl[1])
		var iz := float(isl[2])
		for dx in [-0.95, 0.95]:
			# North side of island: chair north, faces south (+Z) into desk
			var id_n := "office_ws_%02d" % ws_idx
			ws_idx += 1
			var desk_n := Vector3(ix + dx, 0.0, iz - 0.42)
			var chair_n := Vector3(ix + dx, 0.0, iz - 1.48)
			_spawn_workstation(g, id_n, "open_space", "office_open_space", desk_n, chair_n, desk_n, "Usar estação %02d" % (ws_idx - 1), false)

			# South side of island: chair south, faces north (-Z) into desk
			var id_s := "office_ws_%02d" % ws_idx
			ws_idx += 1
			var desk_s := Vector3(ix + dx, 0.0, iz + 0.42)
			var chair_s := Vector3(ix + dx, 0.0, iz + 1.48)
			_spawn_workstation(g, id_s, "open_space", "office_open_space", desk_s, chair_s, desk_s, "Usar estação %02d" % (ws_idx - 1), false)

		# Subtle planter between desk halves / island end caps
		_spawn_glb(g, "IslandPlant_%s" % str(isl[0]), "plant_pot.glb", Vector3(ix - 2.25, 0.0, iz), 0.0, Vector3(0.9, 0.9, 0.9), Vector3(0.45, 0.75, 0.45))


# ---------------------------------------------------------------- focus booths (3)

func _populate_focus_booths(parent: Node3D) -> void:
	var g := _group(parent, "Room_OfficeFocusBooths")
	var booths := [
		["office_focus_01", "office_focus_1", 1.5, 1],
		["office_focus_02", "office_focus_2", 4.5, 2],
		["office_focus_03", "office_focus_3", 7.5, 3],
	]
	for b in booths:
		var ws_id := str(b[0])
		var room_id := str(b[1])
		var cz := float(b[2])
		var num := int(b[3])
		var desk_pos := Vector3(46.85, 0.0, cz)
		var chair_pos := Vector3(47.95, 0.0, cz)
		_spawn_workstation(g, ws_id, "focus", room_id, desk_pos, chair_pos, desk_pos, "Usar Cabine de Foco %d" % num, true)


# ---------------------------------------------------------------- QA / Infra

func _populate_qa_and_servers(parent: Node3D) -> void:
	var g_qa := _group(parent, "Room_OfficeQARoom")
	for idx in [1, 2]:
		var cz := 1.5 if idx == 1 else 4.5
		var ws_id := "office_qa_%02d" % idx
		var desk_pos := Vector3(73.15, 0.0, cz)
		var chair_pos := Vector3(72.05, 0.0, cz)
		_spawn_workstation(g_qa, ws_id, "reviewer", "office_qa_room", desk_pos, chair_pos, desk_pos, "Usar Estação QA / Revisão %d" % idx, true)

	var g_srv := _group(parent, "Room_OfficeServerRoom")
	for i in range(3):
		var sz := 7.4 + float(i) * 1.6
		_spawn_server_rack(g_srv, "OfficeServerRack_%d" % i, Vector3(73.15, 0.0, sz))
	_rooms._info(g_srv, "Info_OfficeServers", "Servidores / Infra", "Racks de computação local, logs da mansão e telemetria do Escritório HQ.", Vector3(71.8, 0.0, 9.0))


# ---------------------------------------------------------------- war room, lobby & coffee lounge

func _populate_war_room(parent: Node3D) -> void:
	var g := _group(parent, "Room_OfficeWarRoom")
	var table_pos := Vector3(51.2, 0.0, 15.0)
	_spawn_glb(g, "WarRoom_Table", "furniture_dining_table.glb", table_pos, 0.0, Vector3(1.06, 1.0, 1.0), Vector3(3.6, 0.8, 1.3))
	for i in range(4):
		var cx := 49.55 + float(i) * 1.1
		_spawn_seat(g, "WarRoom_Chair_N_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, 13.85), Vector3(cx, 0.0, 15.0), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
		_spawn_seat(g, "WarRoom_Chair_S_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, 16.15), Vector3(cx, 0.0, 15.0), "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	# Presentation screen on west wall + floor lamp
	_spawn_wall_screen(g, Vector3(46.22, 1.9, 15.0))
	_spawn_glb(g, "WarRoom_Lamp", "lamp_floor.glb", Vector3(46.8, 0.0, 17.2), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))


func _populate_lobby(parent: Node3D) -> void:
	var g := _group(parent, "Room_OfficeLobby")
	var desk_pos := Vector3(61.0, 0.0, 14.7)
	var chair_pos := Vector3(61.0, 0.0, 13.65)
	_spawn_workstation(g, "office_reception_01", "reception", "office_lobby", desk_pos, chair_pos, desk_pos, "Usar Recepção", true)

	# Waiting sofas & planters framing the main south entrance
	_spawn_seat(g, "Lobby_Sofa_W", "sofa.glb", Vector3(57.5, 0.0, 16.8), Vector3(61.0, 0.0, 15.0), "sofa", Vector3(0.95, 1.0, 0.95), Vector3(1.85, 0.9, 0.9))
	_spawn_seat(g, "Lobby_Sofa_E", "sofa.glb", Vector3(64.5, 0.0, 16.8), Vector3(61.0, 0.0, 15.0), "sofa", Vector3(0.95, 1.0, 0.95), Vector3(1.85, 0.9, 0.9))
	_spawn_glb(g, "Lobby_Plant_W", "plant_pot.glb", Vector3(56.7, 0.0, 12.7), 0.0, Vector3(1.15, 1.15, 1.15), Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "Lobby_Plant_E", "plant_pot.glb", Vector3(65.3, 0.0, 12.7), 0.0, Vector3(1.15, 1.15, 1.15), Vector3(0.5, 0.8, 0.5))


func _populate_coffee_lounge(parent: Node3D) -> void:
	var g := _group(parent, "Room_OfficeCoffeeLounge")
	_spawn_glb(g, "CoffeeLounge_Counter", "furniture_kitchen_island.glb", Vector3(72.7, 0.0, 15.0), -90.0, Vector3(0.9, 0.95, 0.85), Vector3(2.0, 0.95, 0.9))
	_spawn_glb(g, "CoffeeLounge_Machine", "coffee_machine.glb", Vector3(72.7, 0.92, 15.0), -90.0, Vector3.ONE)
	_rooms._spawn_anchor(g, "Anchor_OfficeCoffee", "Preparar café (Escritório)", Vector3(71.65, 0.0, 15.0), Vector3.ZERO, "east", "working")

	var cafe_table := Vector3(68.6, 0.0, 16.0)
	_spawn_glb(g, "CoffeeLounge_Table", "table_round.glb", cafe_table, 0.0, Vector3(0.9, 0.78, 0.9), Vector3(0.9, 0.75, 0.9))
	_spawn_seat(g, "CoffeeLounge_Chair_W", "furniture_dining_chair.glb", Vector3(67.5, 0.0, 16.0), cafe_table, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g, "CoffeeLounge_Chair_E", "furniture_dining_chair.glb", Vector3(69.7, 0.0, 16.0), cafe_table, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_seat(g, "CoffeeLounge_Sofa", "furniture_sofa_emerald.glb", Vector3(70.2, 0.0, 13.3), Vector3(70.2, 0.0, 16.0), "sofa", Vector3(0.9, 1.0, 0.9), Vector3(2.0, 0.9, 0.9))
	_spawn_glb(g, "CoffeeLounge_Plant", "plant_pot.glb", Vector3(66.7, 0.0, 17.3), 0.0, Vector3.ONE, Vector3(0.5, 0.8, 0.5))


# ---------------------------------------------------------------- climate, office gear and small decoration

## [name, model, position, yaw, collider]: extras from BlenderKit (local files, BK-ASSETS).
## Wall models give the point of the wall they touch. Kept out of doors and walking lanes.
const DETAILS: Array = [
	["AC_Creative", "ac_wall", Vector3(50.9, 2.75, -2.15), 180.0, Vector3.ZERO],
	["AC_Tech", "ac_wall", Vector3(56.9, 2.75, -2.15), 180.0, Vector3.ZERO],
	["AC_Projects", "ac_wall", Vector3(62.9, 2.75, -2.15), 180.0, Vector3.ZERO],
	["AC_CEO", "ac_wall", Vector3(64.15, 2.75, -5.0), 90.0, Vector3.ZERO],
	["AC_Open_W1", "ac_wall", Vector3(50.15, 2.75, 3.0), 90.0, Vector3.ZERO],
	["AC_Open_W2", "ac_wall", Vector3(50.15, 2.75, 6.0), 90.0, Vector3.ZERO],
	["AC_Open_E1", "ac_wall", Vector3(69.85, 2.75, 1.2), -90.0, Vector3.ZERO],
	["AC_Open_E2", "ac_wall", Vector3(69.85, 2.75, 6.0), -90.0, Vector3.ZERO],
	["AC_QA", "ac_wall", Vector3(71.4, 2.75, 5.85), 180.0, Vector3.ZERO],
	["AC_Servers", "ac_wall", Vector3(71.4, 2.75, 6.15), 0.0, Vector3.ZERO],
	["AC_WarRoom", "ac_wall", Vector3(49.0, 2.75, 12.15), 0.0, Vector3.ZERO],
	["AC_Lobby", "ac_wall", Vector3(57.8, 2.75, 12.15), 0.0, Vector3.ZERO],
	["AC_Coffee", "ac_wall", Vector3(72.0, 2.75, 12.15), 0.0, Vector3.ZERO],
	["Printer_Open", "printer", Vector3(69.4, 0.0, 11.2), -90.0, Vector3(0.8, 1.15, 0.8)],
	["WaterCooler_Open", "water_cooler", Vector3(69.6, 0.0, 5.0), -90.0, Vector3(0.45, 1.3, 0.45)],
	["Clock_Open", "clock", Vector3(58.8, 2.4, 0.15), 0.0, Vector3.ZERO],
	["Clock_WarRoom", "clock", Vector3(54.6, 2.3, 12.15), 0.0, Vector3.ZERO],
	["Whiteboard_Creative", "whiteboard", Vector3(51.85, 1.1, -5.2), -90.0, Vector3.ZERO],
	["Whiteboard_QA", "whiteboard", Vector3(70.15, 1.1, 1.15), 90.0, Vector3.ZERO],
	["Files_Creative", "file_cabinet", Vector3(47.0, 0.0, -7.5), 0.0, Vector3(0.42, 0.6, 0.42)],
	["Files_Tech", "file_cabinet", Vector3(53.0, 0.0, -7.5), 0.0, Vector3(0.42, 0.6, 0.42)],
	["Files_Projects", "file_cabinet", Vector3(59.0, 0.0, -7.5), 0.0, Vector3(0.42, 0.6, 0.42)],
	["Bin_Creative", "bin", Vector3(50.1, 0.0, -5.5), 0.0, Vector3.ZERO],
	["Bin_Tech", "bin", Vector3(56.1, 0.0, -5.5), 0.0, Vector3.ZERO],
	["Bin_Projects", "bin", Vector3(62.1, 0.0, -5.5), 0.0, Vector3.ZERO],
	["Plant_Creative", "plant_rubber", Vector3(46.7, 0.0, -2.8), 0.0, Vector3.ZERO],
	["Plant_Tech", "plant_strelitzia", Vector3(52.7, 0.0, -2.8), 0.0, Vector3.ZERO],
	["Plant_Projects", "plant_alocasia", Vector3(58.8, 0.0, -2.9), 0.0, Vector3.ZERO],
	["WarRoom_Sideboard", "sideboard", Vector3(50.6, 0.0, 17.5), 180.0, Vector3(1.6, 0.9, 0.5)],
	["WarRoom_Flowers", "flowers_vase", Vector3(50.2, 0.9, 17.5), 180.0, Vector3.ZERO],
	["CEO_DeskBooks", "books_old", Vector3(66.55, 0.80, -4.8), 180.0, Vector3.ZERO],
	["Reception_Flowers", "flowers_vase", Vector3(61.6, 0.80, 14.75), 0.0, Vector3.ZERO],
	["Lobby_SideTable", "side_table", Vector3(56.45, 0.0, 16.8), 0.0, Vector3.ZERO],
]

## Outdoor units behind the office and the mansion: [name, position, yaw].
const OUTDOOR_UNITS: Array = [
	["ACUnit_Office_1", Vector3(54.4, 0.0, -8.6), 180.0],
	["ACUnit_Office_2", Vector3(55.6, 0.0, -8.6), 180.0],
	["ACUnit_Office_3", Vector3(60.4, 0.0, -8.6), 180.0],
	["ACUnit_Office_4", Vector3(61.6, 0.0, -8.6), 180.0],
]


func _populate_office_details(floor_1: Node3D, outside: Node3D) -> void:
	var g := _group(floor_1, "Office_Details")
	for d: Array in DETAILS:
		_rooms._spawn_detail(g, str(d[0]), str(d[1]), d[2], float(d[3]), Vector3.ONE, d[4])
	for u: Array in OUTDOOR_UNITS:
		_rooms._spawn_detail(outside, str(u[0]), "ac_outdoor", u[1], float(u[2]), Vector3.ONE, Vector3(0.95, 0.65, 0.3))


# ---------------------------------------------------------------- exterior alameda & boulevard

func _populate_city_exterior(parent: Node3D) -> void:
	var g := _group(parent, "Exterior_CityCampus")
	var lamps := [
		Vector3(34.6, 0.0, 0.5),
		Vector3(34.6, 0.0, 13.5),
		Vector3(39.4, 0.0, 7.5),
		Vector3(39.4, 0.0, 24.0),
		Vector3(57.8, 0.0, 22.0),
		Vector3(64.2, 0.0, 22.0),
		Vector3(18.0, 0.0, 30.2),
		Vector3(38.0, 0.0, 30.2),
		Vector3(58.0, 0.0, 30.2),
		Vector3(74.0, 0.0, 30.2),
	]
	for p: Vector3 in lamps:
		_spawn_glb(g, "CityLamp_%d_%d" % [int(p.x), int(p.z)], "streetlamp.glb", p, 0.0, Vector3.ONE, Vector3(0.4, 2.4, 0.4))
		_rooms._spawn_light(g, "CityLampGlow_%d_%d" % [int(p.x), int(p.z)], p + Vector3(0.0, 2.2, 0.0), Color(1.0, 0.80, 0.46), 1.35, 7.5)

	# Rest benches along the Alameda Central promenade
	_spawn_seat(g, "AlamedaBench_N", "bench_garden.glb", Vector3(34.1, 0.0, 6.0), Vector3(37.0, 0.0, 6.0), "bench", Vector3.ONE, Vector3(1.5, 0.9, 0.9))
	_spawn_seat(g, "AlamedaBench_S", "bench_garden.glb", Vector3(39.9, 0.0, 20.0), Vector3(37.0, 0.0, 20.0), "bench", Vector3.ONE, Vector3(1.5, 0.9, 0.9))

	# Trees & bushes framing the Office HQ perimeter
	var rng := RandomNumberGenerator.new()
	rng.seed = 9182
	var trees := [
		[Vector3(44.2, 0.0, -14.0), "OfficeTree_NW"],
		[Vector3(58.0, 0.0, -14.5), "OfficeTree_N"],
		[Vector3(75.5, 0.0, -13.5), "OfficeTree_NE"],
		[Vector3(76.5, 0.0, 6.0), "OfficeTree_E"],
		[Vector3(75.5, 0.0, 25.0), "OfficeTree_SE"],
		[Vector3(44.5, 0.0, 25.5), "OfficeTree_SW"],
	]
	for t in trees:
		NatureProps.tree(g, t[0] as Vector3, rng, false, str(t[1]))


# ---------------------------------------------------------------- workstation builder helpers

func _spawn_workstation(
	parent: Node3D,
	ws_id: String,
	tier: String,
	room_id: String,
	desk_pos: Vector3,
	chair_pos: Vector3,
	face_target: Vector3,
	anchor_label: String,
	is_chair_model_modern: bool = false,
	desk_filename: String = "desk.glb",
	desk_col: Vector3 = Vector3(1.35, 0.78, 0.72)
) -> void:
	var desk_yaw := MansionRooms.yaw_for_world_dir(chair_pos - desk_pos, desk_filename)
	var desk := _spawn_glb(parent, "Desk_%s" % ws_id, desk_filename, desk_pos, desk_yaw, Vector3.ONE, desk_col)

	var pc_dir := chair_pos - desk_pos
	pc_dir.y = 0.0
	var pc_yaw := rad_to_deg(atan2(pc_dir.x, pc_dir.z)) if pc_dir.length_squared() > 1e-5 else 0.0
	var pc_y := 0.80 if desk_filename == "desk.glb" else MansionRooms.exec_desk_top()
	var monitor := WorkstationMonitor.spawn(parent, "PC_%s" % ws_id, desk_pos + Vector3(0.0, pc_y, 0.0), pc_yaw, 0.9, ws_id, room_id, anchor_label)
	# Status glow and the office displays find the screen through this group (OfficeDisplays).
	var pc_screen := monitor.get_screen_mesh()
	if pc_screen == null:
		monitor._build_model()
		pc_screen = monitor.get_screen_mesh()
	pc_screen.add_to_group("office_pc_screens")
	pc_screen.set_meta("workstation_id", ws_id)
	pc_screen.set_meta("room_id", room_id)

	if ws_id.hash() % 3 == 0:  # some people keep a small cactus on their desk
		_rooms._spawn_detail(desk, "DeskCactus", "plant_cacti", Vector3(-0.62, 0.80, -0.18))

	var chair_file := "chair.glb" if is_chair_model_modern else "furniture_dining_chair.glb"
	var seat := _spawn_seat(parent, "Chair_%s" % ws_id, chair_file, chair_pos, face_target, "chair", Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	seat.add_to_group("office_workstations")
	var info: Dictionary = seat.get_meta("seat_info") as Dictionary
	seat.set_meta("workstation_info", {
		"id": ws_id,
		"tier": tier,
		"room_id": room_id,
		"seat_node": seat,
		"desk_node": desk,
		"local_seat_offset": info.get("local_seat_offset", Vector3(0.0, 0.16, 0.0)),
		"local_approach_offset": info.get("local_approach_offset", Vector3(0.0, 0.0, -0.85)),
		"local_front": info.get("local_front", Vector3(0.0, 0.0, 1.0)),
	})

	var anchor := _rooms._spawn_anchor(
		parent,
		"Anchor_%s" % ws_id,
		anchor_label,
		chair_pos,
		Vector3(0.0, 0.16, 0.0),
		MansionRooms.world_dir_to_8dir(face_target - chair_pos),
		"working"
	)
	anchor.set_meta("workstation_id", ws_id)
	anchor.set_meta("workstation_tier", tier)
	anchor.set_meta("room_id", room_id)


func _group(parent: Node3D, node_name: String) -> Node3D:
	return _rooms._room(parent, node_name)


func _spawn_glb(
	parent: Node3D,
	node_name: String,
	filename: String,
	pos: Vector3,
	yaw_deg: float = 0.0,
	scale_vec: Vector3 = Vector3.ONE,
	col_size: Vector3 = Vector3.ZERO
) -> Node3D:
	return _rooms._spawn_glb(parent, node_name, filename, pos, yaw_deg, scale_vec, col_size)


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
	return _rooms._spawn_seat(parent, node_name, filename, pos, face_target, kind, scale_vec, col_size)


func _spawn_kanban_board(parent: Node3D, pos: Vector3) -> void:
	var holder := Node3D.new()
	holder.name = "ProjectsKanbanBoard"
	holder.position = pos
	parent.add_child(holder)

	var frame := MeshInstance3D.new()
	var fm := BoxMesh.new()
	fm.size = Vector3(0.06, 1.35, 2.2)
	frame.mesh = fm
	var board_mat := StandardMaterial3D.new()
	board_mat.albedo_color = Color(0.95, 0.94, 0.90)
	board_mat.roughness = 0.45
	frame.material_override = board_mat
	holder.add_child(frame)

	for i in range(3):
		var col_card := MeshInstance3D.new()
		var cm := BoxMesh.new()
		cm.size = Vector3(0.02, 0.85, 0.56)
		col_card.mesh = cm
		col_card.position = Vector3(-0.04, 0.0, -0.66 + float(i) * 0.66)
		var card_mat := StandardMaterial3D.new()
		card_mat.albedo_color = [Color(0.82, 0.65, 0.30), Color(0.32, 0.66, 0.84), Color(0.34, 0.72, 0.60)][i]
		card_mat.roughness = 0.6
		col_card.material_override = card_mat
		holder.add_child(col_card)

	var display := MeshInstance3D.new()
	display.name = "KanbanBoardScreen"
	var qm := QuadMesh.new()
	qm.size = Vector2(2.12, 1.27)
	display.mesh = qm
	display.position = Vector3(-0.056, 0.0, 0.0)
	display.rotation_degrees.y = -90.0
	var dmat := StandardMaterial3D.new()
	dmat.albedo_color = Color(0.06, 0.07, 0.09)
	dmat.roughness = 0.35
	display.material_override = dmat
	display.add_to_group("office_kanban_boards")
	display.set_meta("room_id", "office_mgr_projects")
	holder.add_child(display)


func _spawn_wall_screen(parent: Node3D, pos: Vector3) -> void:
	var scr := MeshInstance3D.new()
	scr.name = "WarRoomPresentationScreen"
	var bm := BoxMesh.new()
	bm.size = Vector3(0.08, 1.5, 2.8)
	scr.mesh = bm
	scr.position = pos
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.10, 0.14, 0.22)
	mat.emission_enabled = true
	mat.emission = Color(0.24, 0.58, 0.78)
	mat.emission_energy_multiplier = 0.55
	scr.material_override = mat
	parent.add_child(scr)

	var display := MeshInstance3D.new()
	display.name = "WarRoomScreenDisplay"
	var qm := QuadMesh.new()
	qm.size = Vector2(2.68, 1.38)
	display.mesh = qm
	display.position = Vector3(0.046, 0.0, 0.0)
	display.rotation_degrees.y = 90.0
	var dmat := StandardMaterial3D.new()
	dmat.albedo_color = Color(0.08, 0.11, 0.16)
	dmat.emission_enabled = true
	dmat.emission = Color(0.24, 0.58, 0.78)
	dmat.emission_energy_multiplier = 0.55
	display.material_override = dmat
	display.add_to_group("office_war_screens")
	display.set_meta("room_id", "office_war_room")
	scr.add_child(display)


func _spawn_server_rack(parent: Node3D, node_name: String, pos: Vector3) -> void:
	var holder := Node3D.new()
	holder.name = node_name
	holder.position = pos
	parent.add_child(holder)

	var body := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(0.8, 2.1, 0.85)
	body.mesh = bm
	body.position = Vector3(0.0, 1.05, 0.0)
	var steel := StandardMaterial3D.new()
	steel.albedo_color = Color(0.12, 0.13, 0.16)
	steel.roughness = 0.45
	steel.metallic = 0.6
	body.material_override = steel
	holder.add_child(body)

	for r in range(4):
		var led := MeshInstance3D.new()
		var lm := BoxMesh.new()
		lm.size = Vector3(0.03, 0.05, 0.55)
		led.mesh = lm
		led.position = Vector3(-0.41, 0.45 + float(r) * 0.42, 0.0)
		var lmat := StandardMaterial3D.new()
		lmat.albedo_color = Color(0.25, 0.90, 0.62)
		lmat.emission_enabled = true
		lmat.emission = Color(0.25, 0.90, 0.62)
		lmat.emission_energy_multiplier = 1.2
		led.material_override = lmat
		holder.add_child(led)

	var sb := StaticBody3D.new()
	sb.name = "Col"
	var cs := CollisionShape3D.new()
	var bx := BoxShape3D.new()
	bx.size = Vector3(0.8, 2.1, 0.85)
	cs.shape = bx
	sb.position = Vector3(0.0, 1.05, 0.0)
	sb.add_child(cs)
	holder.add_child(sb)
	if _rooms._spawn_detail(holder, "Rack", "server_rack", Vector3.ZERO, 90.0) != null:
		for c in holder.get_children():
			if c is MeshInstance3D:
				(c as MeshInstance3D).visible = false
