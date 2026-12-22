class_name ModelLibrary
extends RefCounted

## BK-ASSETS: detailed furniture from BlenderKit in place of the first blocky models.
## The code that furnishes the world keeps asking for the original file (chair.glb,
## plant_pot.glb...) and this table answers with a better model for that spot. The
## detailed files are not in the repository (their licence does not allow it), so when
## one is missing the original model is used and nothing breaks.
##
## Every detailed model is built by scripts/art/blenderkit/ with the size, origin and
## front (+Z) of the furniture it replaces, one mesh and one material each.

const DIR := "res://assets/models/blenderkit/"

## [original file, node name prefixes ([] = any), detailed models, scale].
## The first matching line wins. Several models: each spot always gets the same one,
## chosen by its name. Scale 0 keeps the caller's scale.
const RULES: Array = [
	["chair.glb", ["BarStool", "KitchenStool", "GourmetBarStool"], ["bar_stool"], 1.0],
	["chair.glb", ["TechChair", "MasterExecChair", "Chair_office_ceo", "Chair_office_mgr"], ["office_exec"], 1.0],
	["chair.glb", ["Chair_office", "EngineerChair", "VaultSecurityChair"], ["office_task"], 1.0],
	["chair.glb", [], ["chair_leather"], 1.0],
	["furniture_dining_chair.glb", ["Chair_office"], ["office_task"], 1.0],
	["furniture_dining_chair.glb", ["BistroChair", "CoffeeLounge", "GourmetChair"], ["chair_leather"], 1.0],
	["furniture_dining_chair.glb", [], ["chair_wood"], 1.0],
	["furniture_armchair_velvet.glb", ["CinemaRecliner"], ["cinema_seat"], 1.0],
	["furniture_armchair_velvet.glb", [], ["armchair_velvet"], 0.0],
	["furniture_sofa_emerald.glb", [], ["sofa_green"], 0.0],
	["sofa.glb", [], ["sofa_leather"], 0.0],
	["bench_garden.glb", ["GardenBench", "AlamedaBench", "NorthBalcony"], ["bench_garden"], 0.0],
	["bench_garden.glb", ["EntranceBench", "GrandSideBench", "BasementLobbyBench", "GymRestBench", "PianoBench", "PoolChangingBench", "ClosetDressingBench"], ["bench_velvet"], 0.0],
	["bench_garden.glb", ["SpaLounger", "PoolLounger", "MasterBalconyLounger"], ["lounger"], 1.0],
	["table_round.glb", ["FoyerCenterTable", "BistroTable", "SalonTable"], ["table_marble"], 0.0],
	["table_round.glb", ["LivingCoffeeTable", "MasterCoffeeTable", "MaidsCoffeeTable", "CEO_LoungeTable"], ["table_coffee"], 1.0],
	["table_round.glb", [], ["table_pedestal"], 0.0],
	["furniture_dining_table.glb", ["WarRoom"], ["table_meeting"], 0.0],
	["furniture_dining_table.glb", [], ["dining_tasting"], 0.0],
	["desk.glb", ["Desk_office_ws", "Desk_office_qa", "Maid1Desk"], ["desk_b"], 0.0],
	["desk.glb", ["Desk_office_mgr", "Desk_office_reception", "Guest1Desk", "Guest2Desk"], ["desk_slim"], 0.0],
	["desk.glb", [], ["desk_wood"], 0.0],
	["furniture_tech_desk.glb", [], ["desk_exec"], 0.0],
	["furniture_kitchen_island.glb", [], ["kitchen_island"], 0.0],
	["furniture_vanity.glb", ["PowderVanity", "PoolChangingVanity"], ["washbasin"], 0.9],
	["furniture_vanity.glb", [], ["vanity"], 0.0],
	["furniture_bookshelf_tall.glb", ["ClosetWardrobe", "PantryShelf"], ["wardrobe_b"], 1.0],
	["furniture_bookshelf_tall.glb", [], ["shelf_books"], 0.0],
	["bookshelf.glb", ["Guest1Wardrobe", "Guest2Wardrobe"], ["wardrobe_b"], 0.9],
	["bookshelf.glb", ["LibShelf", "MasterOfficeShelf"], ["shelf_books"], 0.85],
	["bookshelf.glb", [], ["wardrobe_a"], 1.0],
	["decor_curtain_drape.glb", [], ["curtain"], 0.0],
	["decor_chandelier_grand.glb", [], ["chandelier"], 0.0],
	["flowerbed.glb", [], ["plant_flowerbed"], 1.0],
	["bed.glb", [], ["bed_double"], 0.0],
	["lamp_floor.glb", [], ["lamp_floor"], 0.0],
	["coffee_machine.glb", [], ["coffee_machine"], 1.0],
	["piano.glb", [], ["piano_upright"], 0.0],
	["decor_globe_stand.glb", [], ["globe_antique"], 0.0],
	["decor_painting_ornate.glb", [], ["painting_a", "painting_b", "painting_c", "painting_d"], 0.0],
	["plant_pot.glb", ["FoyerFloralTop"], ["plant_tropical"], 0.42],
	["plant_pot.glb", ["BasementConsoleVase"], ["plant_snake"], 0.5],
	["plant_pot.glb", ["IslandPlant"], ["plant_snake"], 1.0],
	["plant_pot.glb", ["HallPlant", "EntrancePlant", "ConsPlant", "Lobby_Plant"], ["plant_areca", "plant_strelitzia", "plant_alocasia"], 1.0],
	["plant_pot.glb", [], ["plant_monstera", "plant_snake", "plant_tall", "plant_tropical", "plant_rubber", "plant_strelitzia", "plant_alocasia"], 1.0],
]

## Turned off by the tests that compare with the original models.
static var enabled: bool = true


## The model for `filename` at the spot called `node_name`: {"path", "scale"}, where
## scale 0 means the caller's own scale. Empty when the original model stays.
static func pick(filename: String, node_name: String = "") -> Dictionary:
	if not enabled:
		return {}
	for rule: Array in RULES:
		if rule[0] != filename or not _name_matches(node_name, rule[1]):
			continue
		var models: Array = rule[2]
		var path := DIR + str(models[absi(node_name.hash()) % models.size()]) + ".glb"
		return {"path": path, "scale": float(rule[3])} if ResourceLoader.exists(path) else {}
	return {}


## The detailed model called `slot`, or "" when its file is missing.
static func detail(slot: String) -> String:
	var path := DIR + slot + ".glb"
	return path if enabled and ResourceLoader.exists(path) else ""


## The file to load for a Builder catalogue item.
static func catalog_path(model_path: String) -> String:
	return str(pick(model_path.get_file()).get("path", model_path))


static func _name_matches(node_name: String, prefixes: Array) -> bool:
	if prefixes.is_empty():
		return true
	for p: String in prefixes:
		if node_name.begins_with(p):
			return true
	return false
