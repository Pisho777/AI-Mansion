class_name ModelLibrary
extends RefCounted

## OWN-ASSETS: our own furniture in place of the first blocky models.
## The code that furnishes the world keeps asking for the original file (chair.glb,
## plant_pot.glb...) and this table answers with the newer model. When its file is
## missing the original model is used and nothing breaks.
##
## Every model is made by scripts/art/furniture3d/ with the size, origin and front (+Z)
## of the furniture it replaces: one mesh, one material.

const DIR := "res://assets/models/furniture/"

## [original file, our model, words in the object's name]. The first rule that fits wins;
## the last one of each file has no words and takes every other object.
const RULES: Array = [
	["furniture_armchair_velvet.glb", "armchair"],
	["furniture_dining_chair.glb", "dining_chair"],
	["chair.glb", "bar_stool", ["Stool"]],
	["chair.glb", "office_chair"],
	["furniture_tech_desk.glb", "exec_desk"],
	["desk.glb", "desk"],
	["furniture_bookshelf_tall.glb", "wardrobe_tall", ["Wardrobe"]],
	["furniture_bookshelf_tall.glb", "storage_tall", ["Pantry"]],
	["furniture_bookshelf_tall.glb", "bookshelf"],
	["bookshelf.glb", "wardrobe", ["Wardrobe"]],
	["bookshelf.glb", "storage_shelf", ["Laundry", "Towel", "Pantry"]],
	["bookshelf.glb", "bookcase"],
	["plant_pot.glb", "plant"],
	["furniture_sofa_emerald.glb", "sofa"],
	["sofa.glb", "loveseat"],
	["lamp_floor.glb", "floor_lamp"],
	["coffee_machine.glb", "coffee_machine"],
	["table_round.glb", "round_table"],
	["furniture_kitchen_island.glb", "kitchen_island", ["KitchenIsland"]],
	["furniture_kitchen_island.glb", "kitchen_counter"],
	["furniture_vanity.glb", "vanity"],
	["furniture_bed_canopy.glb", "bed_canopy"],
	["bed.glb", "bed"],
	["bench_garden.glb", "hall_bench", ["PianoBench", "Closet", "Entrance", "GrandSide", "BasementLobby"]],
	["bench_garden.glb", "garden_bench"],
	["furniture_dining_table.glb", "meeting_table", ["WarRoom"]],
	["furniture_dining_table.glb", "dining_table"],
	["piano.glb", "piano"],
	["decor_piano_grand.glb", "grand_piano"],
	["furniture_library_ladder.glb", "library_ladder"],
	["decor_globe_stand.glb", "globe"],
	["decor_painting_ornate.glb", "painting_flowers", ["Living", "Dining", "Vault"]],
	["decor_painting_ornate.glb", "painting_sea", ["_E"]],
	["decor_painting_ornate.glb", "painting"],
	["decor_curtain_drape.glb", "curtain"],
	["decor_column_classical.glb", "column"],
	["decor_statue_pedestal.glb", "statue"],
	["decor_fireplace_marble.glb", "fireplace"],
	["decor_chandelier_grand.glb", "chandelier"],
	["streetlamp.glb", "street_lamp"],
	["flowerbed.glb", "flower_bed"],
]

## Turned off to compare with the original models.
static var enabled: bool = true
## Another folder with the same file names, to compare two versions of the furniture.
static var dir: String = DIR


## The model that stands in for `filename`, or "" when the original stays.
## `piece` is the name of the object, for files used as more than one kind of furniture.
static func pick(filename: String, piece: String = "") -> String:
	if enabled:
		for rule: Array in RULES:
			if rule[0] == filename and (rule.size() < 3 or _named(piece, rule[2])):
				var path := dir + str(rule[1]) + ".glb"
				return path if ResourceLoader.exists(path) else ""
	return ""


## The same for a full path, as the Builder catalogue writes it.
static func pick_path(path: String) -> String:
	var own := pick(path.trim_prefix("res://assets/models/"))
	return path if own == "" else own


static func _named(piece: String, words: Array) -> bool:
	return words.any(func(word: String) -> bool: return piece.contains(word))
