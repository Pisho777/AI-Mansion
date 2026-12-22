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

## [original file, our model]
const RULES: Array = [
	["furniture_armchair_velvet.glb", "armchair"],
	["furniture_dining_chair.glb", "dining_chair"],
	["chair.glb", "office_chair"],
	["furniture_tech_desk.glb", "exec_desk"],
	["furniture_bookshelf_tall.glb", "bookshelf"],
	["plant_pot.glb", "plant"],
	["furniture_sofa_emerald.glb", "sofa"],
	["lamp_floor.glb", "floor_lamp"],
	["coffee_machine.glb", "coffee_machine"],
	["table_round.glb", "round_table"],
]

## Turned off to compare with the original models.
static var enabled: bool = true
## Another folder with the same file names, to compare two versions of the furniture.
static var dir: String = DIR


## The model that stands in for `filename`, or "" when the original stays.
## `piece` is the name of the object: bar and vanity stools use chair.glb too, and an
## office chair on wheels does not belong there.
static func pick(filename: String, piece: String = "") -> String:
	if enabled and not piece.contains("Stool"):
		for rule: Array in RULES:
			if rule[0] == filename:
				var path := dir + str(rule[1]) + ".glb"
				return path if ResourceLoader.exists(path) else ""
	return ""
