class_name MansionRooms
extends RefCounted

## Modular room & garden decorator for AI MANSION (Godot 4.7).
## Instantiates independent .glb furniture, decor, lighting, and WorldInteractable
## anchors inside the Objects node of each BuildingLevel (floor-relative coordinates:
## y = 0 is the walking surface of that level), plus the garden on the Solo level.

const MODEL_DIR := "res://assets/models/"
const UPPER_Y := 0.0 # floor-relative: upper rooms now live inside Level_floor_2

var _model_cache: Dictionary = {}

func populate_all(levels: Dictionary) -> void:
	var f1: Node3D = levels["floor_1"].objects
	var f2: Node3D = levels["floor_2"].objects
	_populate_grand_hall(f1)
	_populate_dining_room(f1)
	_populate_living_room(f1)
	_populate_kitchen(f1)
	_populate_conservatory(f1)
	_populate_library(f2)
	_populate_master_suite(f2)
	_populate_tech_study(f2)
	_populate_garden(levels[WorldLevels.LEVEL_GROUND].objects)
	if levels.has("basement_1"):
		_populate_cellar(levels["basement_1"].objects)
	if levels.has("floor_3"):
		_populate_belvedere(levels["floor_3"].objects)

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

func _populate_grand_hall(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_GrandHall"
	parent.add_child(g)

	# Monumental crystal chandelier hanging over double-height hall (top mount at Y=6.8)
	_spawn_glb(g, "GrandChandelier", "decor_chandelier_grand.glb", Vector3(0.0, 6.0, -2.5), 0.0, Vector3(1.25, 1.25, 1.25))
	_spawn_light(g, "GrandHallLight", Vector3(0.0, 3.4, -2.5), Color(1.0, 0.88, 0.66), 2.4, 14.0)

	# Centerpiece floral/emblem pedestal on the mosaic medallion
	_spawn_glb(g, "CenterpiecePedestal", "emblem_pedestal.glb", Vector3(0.0, 0.0, -2.5), 0.0, Vector3(1.15, 1.15, 1.15), Vector3(1.1, 1.3, 1.1))

	# Classical columns framing the hall & upper galleries
	for cx in [-3.4, 3.4]:
		for cz in [-9.8, -3.5, 2.2]:
			_spawn_glb(g, "Col_%.0f_%.0f" % [cx, cz], "decor_column_classical.glb", Vector3(cx, 0.0, cz), 0.0, Vector3.ONE, Vector3(0.65, 3.5, 0.65))

	# Twin classical marble statues flanking the Imperial Staircase base
	_spawn_glb(g, "StairStatue_W", "decor_statue_pedestal.glb", Vector3(-2.1, 0.0, -6.2), 180.0, Vector3.ONE, Vector3(0.85, 2.1, 0.85))
	_spawn_glb(g, "StairStatue_E", "decor_statue_pedestal.glb", Vector3(2.1, 0.0, -6.2), 180.0, Vector3.ONE, Vector3(0.85, 2.1, 0.85))

	# Concert Grand Piano in the South-East alcove of Grand Hall (clear of column)
	_spawn_glb(g, "GrandPiano", "decor_piano_grand.glb", Vector3(2.0, 0.0, 1.4), -35.0, Vector3.ONE, Vector3(1.7, 1.0, 1.9))
	_spawn_anchor(g, "Anchor_Piano", "[E] Tocar Piano de Cauda", Vector3(1.3, 0.0, 2.0), Vector3(0.0, 0.16, 0.0), "northeast", "sitting")

	# Potted plants & curtains by North windows
	_spawn_glb(g, "HallPlant_W", "plant_pot.glb", Vector3(-4.2, 0.0, 3.1), 0.0, Vector3(1.2, 1.2, 1.2), Vector3(0.5, 0.8, 0.5))
	_spawn_glb(g, "HallPlant_E", "plant_pot.glb", Vector3(4.2, 0.0, 3.1), 0.0, Vector3(1.2, 1.2, 1.2), Vector3(0.5, 0.8, 0.5))

func _populate_dining_room(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_DiningRoom"
	parent.add_child(g)

	_spawn_glb(g, "DiningChandelier", "decor_chandelier_grand.glb", Vector3(-9.5, 3.4, -9.5), 0.0, Vector3(0.85, 0.85, 0.85))
	_spawn_light(g, "DiningLight", Vector3(-9.5, 2.7, -9.5), Color(1.0, 0.85, 0.58), 1.8, 9.0)

	_spawn_glb(g, "BanquetTable", "furniture_dining_table.glb", Vector3(-9.5, 0.0, -9.5), 0.0, Vector3.ONE, Vector3(3.4, 0.8, 1.3))
	# 6 Dining Chairs around the banquet table
	for i in range(3):
		var cx := -10.7 + float(i) * 1.2
		_spawn_glb(g, "DiningChair_N_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, -10.55), 180.0, Vector3.ONE, Vector3(0.5, 1.0, 0.5))
		_spawn_glb(g, "DiningChair_S_%d" % i, "furniture_dining_chair.glb", Vector3(cx, 0.0, -8.45), 0.0, Vector3.ONE, Vector3(0.5, 1.0, 0.5))

	_spawn_anchor(g, "Anchor_Dining", "[E] Sentar na Sala de Jantar", Vector3(-9.5, 0.0, -8.3), Vector3(0.0, 0.16, -0.1), "north", "sitting")
	_spawn_glb(g, "DiningCurtain", "decor_curtain_drape.glb", Vector3(-9.5, 0.6, -13.75), 180.0)
	_spawn_glb(g, "DiningPainting", "decor_painting_ornate.glb", Vector3(-13.75, 1.8, -7.2), -90.0)

func _populate_living_room(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_LivingRoom"
	parent.add_child(g)

	_spawn_glb(g, "LivingFireplace", "decor_fireplace_marble.glb", Vector3(-13.45, 0.0, -0.5), -90.0, Vector3.ONE, Vector3(0.8, 1.6, 1.9))
	_spawn_light(g, "LivingFireLight", Vector3(-12.5, 1.1, -0.5), Color(1.0, 0.62, 0.28), 2.1, 8.5)

	_spawn_glb(g, "SofaEmerald_Main", "furniture_sofa_emerald.glb", Vector3(-9.5, 0.0, 1.6), 180.0, Vector3.ONE, Vector3(2.2, 0.9, 0.95))
	_spawn_anchor(g, "Anchor_LivingSofa", "Descansar no sofá", Vector3(-9.5, 0.0, 1.4), Vector3(0.0, 0.18, 0.0), "north", "sitting")

	_spawn_glb(g, "Armchair_N", "furniture_armchair_velvet.glb", Vector3(-9.5, 0.0, -2.2), 0.0, Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "CoffeeTable", "table_round.glb", Vector3(-9.5, 0.0, -0.3), 0.0, Vector3(1.15, 0.72, 1.15), Vector3(1.1, 0.6, 1.1))
	_spawn_glb(g, "LivingLamp", "lamp_floor.glb", Vector3(-6.4, 0.0, 2.2), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	_spawn_glb(g, "LivingPainting", "decor_painting_ornate.glb", Vector3(-13.75, 2.0, 1.8), -90.0)

func _populate_kitchen(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_Kitchen"
	parent.add_child(g)

	_spawn_light(g, "KitchenLight", Vector3(9.5, 2.8, -9.0), Color(1.0, 0.92, 0.78), 1.7, 9.5)
	_spawn_glb(g, "KitchenIsland_Main", "furniture_kitchen_island.glb", Vector3(9.5, 0.0, -9.5), 0.0, Vector3.ONE, Vector3(2.2, 0.95, 1.05))
	_spawn_glb(g, "CoffeeCounter", "furniture_kitchen_island.glb", Vector3(12.2, 0.0, -12.6), 0.0, Vector3(0.85, 0.95, 0.85), Vector3(1.8, 0.95, 0.9))
	_spawn_glb(g, "CoffeeMachine", "coffee_machine.glb", Vector3(12.2, 0.92, -12.6), 0.0, Vector3.ONE)
	_spawn_anchor(g, "Anchor_Coffee", "Preparar café", Vector3(12.2, 0.0, -11.6), Vector3(0.0, 0.0, 0.0), "north", "working")

	_spawn_glb(g, "BistroTable", "table_round.glb", Vector3(7.4, 0.0, -6.2), 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_glb(g, "BistroChair_1", "furniture_dining_chair.glb", Vector3(6.4, 0.0, -6.2), -90.0, Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_anchor(g, "Anchor_Bistro", "[E] Sentar na Copa", Vector3(6.4, 0.0, -6.2), Vector3(0.0, 0.16, 0.0), "east", "sitting")

func _populate_conservatory(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_Conservatory"
	parent.add_child(g)

	# Glowing indoor fountain alcove
	_spawn_glb(g, "IndoorFountain", "fountain_garden.glb", Vector3(9.5, 0.0, 0.0), 0.0, Vector3(0.88, 0.88, 0.88), Vector3(2.1, 1.4, 2.1))
	_spawn_light(g, "ConservatoryLight", Vector3(9.5, 1.8, 0.0), Color(0.55, 0.88, 1.0), 1.6, 8.0)

	for px in [6.4, 12.6]:
		for pz in [-2.6, 2.6]:
			_spawn_glb(g, "ConsPlant_%.0f_%.0f" % [px, pz], "plant_pot.glb", Vector3(px, 0.0, pz), 0.0, Vector3(1.25, 1.25, 1.25), Vector3(0.5, 0.8, 0.5))

func _populate_library(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_Library"
	parent.add_child(g)

	_spawn_light(g, "LibraryWarmLight", Vector3(-9.5, UPPER_Y + 2.6, -9.2), Color(1.0, 0.80, 0.52), 1.9, 9.5)
	# Floor-to-ceiling mahogany bookshelves along North & West walls (book spines facing in)
	_spawn_glb(g, "LibShelf_N1", "furniture_bookshelf_tall.glb", Vector3(-11.4, UPPER_Y, -13.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibShelf_N2", "furniture_bookshelf_tall.glb", Vector3(-7.6, UPPER_Y, -13.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "LibShelf_E1", "furniture_bookshelf_tall.glb", Vector3(-5.45, UPPER_Y, -6.2), -90.0, Vector3.ONE, Vector3(0.5, 2.8, 2.0))
	_spawn_glb(g, "LibLadder", "furniture_library_ladder.glb", Vector3(-11.2, UPPER_Y, -13.0), 180.0)

	_spawn_glb(g, "LibFireplace", "decor_fireplace_marble.glb", Vector3(-9.5, UPPER_Y, -4.95), 180.0, Vector3(0.9, 0.9, 0.9), Vector3(1.7, 1.5, 0.75))
	_spawn_glb(g, "LibArmchair_1", "furniture_armchair_velvet.glb", Vector3(-10.5, UPPER_Y, -7.8), -45.0, Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "LibArmchair_2", "furniture_armchair_velvet.glb", Vector3(-7.8, UPPER_Y, -9.4), 135.0, Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "LibReadingTable", "table_round.glb", Vector3(-9.2, UPPER_Y, -8.6), 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_glb(g, "LibGlobe", "decor_globe_stand.glb", Vector3(-6.4, UPPER_Y, -11.8), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))
	_spawn_anchor(g, "Anchor_LibraryRead", "Ler na biblioteca", Vector3(-10.5, UPPER_Y, -7.8), Vector3(0.0, 0.16, 0.0), "southeast", "sitting")
	var shelf_info := WorldInteractable.new()
	shelf_info.name = "Info_LibraryArchive"
	shelf_info.interact_kind = "storage"
	shelf_info.title = "acervo da biblioteca"
	shelf_info.detail_text = "Arquivo local de obras, especificações técnicas e tomos da AI MANSION."
	shelf_info.position = Vector3(-9.4, UPPER_Y, -12.6)
	g.add_child(shelf_info)

func _populate_master_suite(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_MasterSuite"
	parent.add_child(g)

	_spawn_light(g, "SuiteLight", Vector3(-9.5, UPPER_Y + 2.6, -0.2), Color(1.0, 0.84, 0.62), 1.7, 9.0)
	_spawn_glb(g, "MasterCanopyBed", "furniture_bed_canopy.glb", Vector3(-12.2, UPPER_Y, -0.4), -90.0, Vector3.ONE, Vector3(2.3, 2.4, 1.8))
	_spawn_anchor(g, "Anchor_MasterBed", "[E] Repousar na Suíte Master", Vector3(-12.2, UPPER_Y, -0.4), Vector3(0.2, 0.36, 0.0), "east", "sleeping")

	_spawn_glb(g, "SuiteVanity", "furniture_vanity.glb", Vector3(-7.2, UPPER_Y, -3.6), 180.0, Vector3.ONE, Vector3(1.25, 1.5, 0.6))
	_spawn_glb(g, "SuiteCurtain", "decor_curtain_drape.glb", Vector3(-13.75, UPPER_Y + 0.5, 1.8), -90.0)
	_spawn_glb(g, "SuiteLamp", "lamp_floor.glb", Vector3(-6.2, UPPER_Y, 2.4), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))

func _populate_tech_study(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_TechStudy"
	parent.add_child(g)

	# Aristocratic warm light + subtle cyan technological accent
	_spawn_light(g, "TechWarmLight", Vector3(9.5, UPPER_Y + 2.7, -9.0), Color(1.0, 0.88, 0.68), 1.5, 9.5)
	_spawn_light(g, "TechCyanGlow", Vector3(9.5, UPPER_Y + 1.4, -10.8), Color(0.32, 0.86, 1.0), 1.5, 6.0)

	_spawn_glb(g, "TechCommandDesk", "furniture_tech_desk.glb", Vector3(9.5, UPPER_Y, -10.8), 180.0, Vector3.ONE, Vector3(2.6, 1.1, 1.1))
	_spawn_glb(g, "TechChair", "furniture_dining_chair.glb", Vector3(9.5, UPPER_Y, -9.4), 180.0, Vector3.ONE, Vector3(0.55, 1.0, 0.55))
	_spawn_anchor(g, "Anchor_TechDesk", "Usar computador", Vector3(9.5, UPPER_Y, -9.4), Vector3(0.0, 0.16, -0.1), "north", "working")

	_spawn_glb(g, "TechBookshelf_W", "furniture_bookshelf_tall.glb", Vector3(6.6, UPPER_Y, -13.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "TechBookshelf_E", "furniture_bookshelf_tall.glb", Vector3(12.2, UPPER_Y, -13.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "TechGlobe", "decor_globe_stand.glb", Vector3(12.6, UPPER_Y, -6.2), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))

func _populate_garden(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Exterior_Garden"
	parent.add_child(g)

	# Grand tiered marble fountain at courtyard center
	_spawn_glb(g, "GrandGardenFountain", "garden_fountain_grand.glb", Vector3(0.0, 0.0, 12.5), 0.0, Vector3.ONE, Vector3(3.6, 2.4, 3.6))
	_spawn_light(g, "GardenFountainGlow", Vector3(0.0, 1.6, 12.5), Color(0.45, 0.85, 1.0), 1.9, 8.5)

	# Ornate Floral Gazebo in East Courtyard
	_spawn_glb(g, "FloralGazebo", "garden_gazebo.glb", Vector3(9.8, 0.0, 12.5), 0.0, Vector3.ONE, Vector3(3.6, 3.4, 3.6))
	_spawn_light(g, "GazeboWarmLight", Vector3(9.8, 2.4, 12.5), Color(1.0, 0.80, 0.45), 1.8, 8.0)

	# Sculpted Topiaries flanking the Grand Entrance & paths
	for tx in [-2.6, 2.6]:
		_spawn_glb(g, "Topiary_Ent_%d" % int(tx), "garden_topiary.glb", Vector3(tx, 0.0, 5.4), 0.0, Vector3.ONE, Vector3(0.9, 2.1, 0.9))
	for tx in [-5.8, 5.8]:
		for tz in [8.5, 16.5]:
			_spawn_glb(g, "Topiary_%d_%d" % [int(tx), int(tz)], "garden_topiary.glb", Vector3(tx, 0.0, tz), 0.0, Vector3.ONE, Vector3(0.9, 2.1, 0.9))

	# Garden Benches & Flowerbeds
	_spawn_glb(g, "GardenBench_W", "bench_garden.glb", Vector3(-6.2, 0.0, 12.5), 90.0, Vector3.ONE, Vector3(0.9, 0.9, 1.5))
	_spawn_anchor(g, "Anchor_GardenBench", "[E] Sentar no Jardim", Vector3(-6.2, 0.0, 12.5), Vector3(0.0, 0.16, 0.0), "east", "sitting")
	_spawn_glb(g, "GardenBench_S", "bench_garden.glb", Vector3(-2.6, 0.0, 18.2), 180.0, Vector3.ONE, Vector3(1.5, 0.9, 0.9))

	for fx in [-8.5, -4.5, 4.5, 8.5]:
		_spawn_glb(g, "Flowerbed_N_%d" % int(fx), "flowerbed.glb", Vector3(fx, 0.0, 7.6), 0.0)
	for fx in [-8.5, -4.5, 4.5]:
		_spawn_glb(g, "Flowerbed_S_%d" % int(fx), "flowerbed.glb", Vector3(fx, 0.0, 17.4), 0.0)

	# Trees framing the property, from the nature model set (VIS-NAT-01).
	var nrng := RandomNumberGenerator.new()
	nrng.seed = 7341
	for t in [[Vector3(-13.2, 0.0, 18.8), "Tree_SW"], [Vector3(-13.2, 0.0, 8.2), "Tree_NW"], [Vector3(13.4, 0.0, 18.6), "Tree_SE"], [Vector3(16.2, 0.0, 7.4), "Tree_E"], [Vector3(-15.6, 0.0, 13.6), "Tree_W"], [Vector3(15.8, 0.0, 14.2), "Tree_E2"]]:
		NatureProps.tree(g, t[0], nrng, false, t[1])
	# Flowering bushes and flower clumps along the lawn edges (off the paths).
	for b in [Vector3(-10.6, 0.0, 6.6), Vector3(-7.4, 0.0, 19.6), Vector3(7.4, 0.0, 19.8), Vector3(12.0, 0.0, 9.4), Vector3(-11.6, 0.0, 15.8), Vector3(15.4, 0.0, 10.6)]:
		NatureProps.spawn(g, NatureProps.pick(NatureProps.BUSHES, nrng), b, nrng.randf_range(0.0, 360.0), nrng.randf_range(0.55, 0.75))
	for f in [Vector3(-9.6, 0.0, 9.6), Vector3(-12.4, 0.0, 11.2), Vector3(11.8, 0.0, 16.2), Vector3(-8.6, 0.0, 15.2), Vector3(6.6, 0.0, 15.6), Vector3(13.6, 0.0, 12.4)]:
		NatureProps.spawn(g, NatureProps.pick(NatureProps.FLOWERS, nrng), f, nrng.randf_range(0.0, 360.0), nrng.randf_range(0.45, 0.6))

	# Classical Streetlamps with warm night glow
	for lx in [-3.4, 3.4]:
		for lz in [7.2, 17.6]:
			_spawn_glb(g, "Streetlamp_%d_%d" % [int(lx), int(lz)], "streetlamp.glb", Vector3(lx, 0.0, lz), 0.0, Vector3.ONE, Vector3(0.4, 2.4, 0.4))
			_spawn_light(g, "StreetlampGlow_%d_%d" % [int(lx), int(lz)], Vector3(lx, 2.2, lz), Color(1.0, 0.78, 0.42), 1.4, 7.5)

func _populate_cellar(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_Cellar"
	parent.add_child(g)
	_spawn_light(g, "CellarLight", Vector3(-9.0, 2.6, -9.5), Color(1.0, 0.72, 0.42), 1.6, 9.0)
	for i in range(3):
		var x := -11.2 + float(i) * 2.4
		_spawn_glb(g, "WineRack_%d" % i, "furniture_bookshelf_tall.glb", Vector3(x, 0.0, -13.55), 0.0, Vector3.ONE, Vector3(2.0, 2.8, 0.5))
	_spawn_glb(g, "WineRack_E", "furniture_bookshelf_tall.glb", Vector3(-5.45, 0.0, -10.0), -90.0, Vector3.ONE, Vector3(0.5, 2.8, 2.0))
	_spawn_glb(g, "TastingTable", "table_round.glb", Vector3(-8.8, 0.0, -8.6), 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_glb(g, "TastingChair", "furniture_dining_chair.glb", Vector3(-8.8, 0.0, -7.6), 0.0, Vector3.ONE, Vector3(0.5, 1.0, 0.5))
	_spawn_anchor(g, "Anchor_Cellar", "[E] Sentar na Adega", Vector3(-8.8, 0.0, -7.6), Vector3(0.0, 0.16, 0.0), "north", "sitting")
	_spawn_glb(g, "CellarLamp", "lamp_floor.glb", Vector3(-6.0, 0.0, -6.0), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
	var info := WorldInteractable.new()
	info.name = "Info_Cellar"
	info.interact_kind = "storage"
	info.title = "adega subterrânea"
	info.detail_text = "Subterrâneo da mansão: adega e depósito, abaixo da Sala de Jantar."
	info.position = Vector3(-8.0, 0.0, -12.6)
	g.add_child(info)

func _populate_belvedere(parent: Node3D) -> void:
	var g := Node3D.new()
	g.name = "Room_Belvedere"
	parent.add_child(g)
	_spawn_light(g, "BelvedereLight", Vector3(-9.0, 2.6, -9.0), Color(0.85, 0.9, 1.0), 1.5, 9.0)
	_spawn_glb(g, "BelvedereGlobe", "decor_globe_stand.glb", Vector3(-7.0, 0.0, -12.6), 0.0, Vector3.ONE, Vector3(0.6, 1.1, 0.6))
	_spawn_glb(g, "BelvedereArmchair", "furniture_armchair_velvet.glb", Vector3(-9.5, 0.0, -8.0), 180.0, Vector3.ONE, Vector3(0.9, 1.0, 0.9))
	_spawn_glb(g, "BelvedereTable", "table_round.glb", Vector3(-9.5, 0.0, -9.4), 0.0, Vector3.ONE, Vector3(1.0, 0.78, 1.0))
	_spawn_anchor(g, "Anchor_Belvedere", "[E] Contemplar do Mirante", Vector3(-9.5, 0.0, -8.0), Vector3(0.0, 0.16, 0.0), "north", "sitting")
	_spawn_glb(g, "BelvedereLamp", "lamp_floor.glb", Vector3(-6.0, 0.0, -6.0), 0.0, Vector3.ONE, Vector3(0.45, 1.8, 0.45))
