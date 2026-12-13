class_name PetManager
extends Node

## Spawns, persists and pauses the mansion pets (I-ANT-004).
## State lives in user://pets.json (inside %APPDATA%\ai-mansion\godot, so it is included in
## AI MANSION backups and survives updates). Corrupt files are kept aside, never deleted.

const SAVE_PATH := "user://pets.json"
const SAVE_INTERVAL := 20.0
const DEFAULT_PETS := [
	{"id": "biscoito", "name": "Biscoito", "species": "cat", "color": "e89e52",
		"x": -4.8, "y": 0.5, "z": 6.5,
		"appearance": {"base": "cat", "coat": "e89e52", "accent": "fbefe0", "pattern_color": "b5601f",
			"pattern": "tabby", "eyes": "6aa84f", "items": {"neck": {"id": "collar", "color": "d0473f"}}}},
	{"id": "pipoca", "name": "Pipoca", "species": "dog", "color": "c9935a",
		"x": 3.5, "y": 0.0, "z": 19.0,
		"appearance": {"base": "dog", "coat": "c9935a", "accent": "f6ead8", "pattern_color": "5a3b24",
			"pattern": "bicolor", "eyes": "3a2616", "items": {"neck": {"id": "bandana", "color": "3f7fd1"}}}},
]
const MAX_PETS := 6
const NAME_POOL := ["Paçoca", "Mel", "Fubá", "Bolinha", "Nina", "Tofu", "Amora", "Pudim", "Café", "Luna"]

signal pets_changed()
## Layout of the house the saved positions belong to (VIS-C). Positions saved with the
## old house may now be inside a wall, so pets saved before it go back to their
## default spots (names, colours and moods are kept).
const WORLD_PLAN_ID := "vis-c-1"

var world_root: Node3D
var master_node: Node3D
var pets: Array[MansionPet] = []
var persist_enabled: bool = true
var _save_timer: float = 0.0

func setup(p_world_root: Node3D, p_master: Node3D) -> void:
	world_root = p_world_root
	master_node = p_master
	_spawn_from_save()

func _spawn_from_save() -> void:
	var entries: Array = DEFAULT_PETS.duplicate(true)
	if FileAccess.file_exists(SAVE_PATH):
		var f := FileAccess.open(SAVE_PATH, FileAccess.READ)
		if f != null:
			var parsed = JSON.parse_string(f.get_as_text())
			f.close()
			if typeof(parsed) == TYPE_DICTIONARY and (parsed as Dictionary).get("pets") is Array:
				entries = (parsed as Dictionary)["pets"]
				if str((parsed as Dictionary).get("world_plan", "")) != WORLD_PLAN_ID:
					entries = _relocate_to_defaults(entries)
			else:
				# Keep the unreadable file for diagnosis and start from defaults.
				DirAccess.rename_absolute(
					ProjectSettings.globalize_path(SAVE_PATH),
					ProjectSettings.globalize_path(SAVE_PATH + ".corrupt-" + str(Time.get_unix_time_from_system()))
				)
	for entry in entries:
		if typeof(entry) != TYPE_DICTIONARY:
			continue
		var e := (entry as Dictionary).duplicate(true)
		if not e.has("appearance"):
			# Pre-creator saves: the default pets get their designed look, colour kept.
			for dp in DEFAULT_PETS:
				if str(dp["id"]) == str(e.get("id", "")) and str(dp["species"]) == str(e.get("species", "")):
					e["appearance"] = (dp["appearance"] as Dictionary).duplicate(true)
		_add_pet_node(MansionPet.from_dict(e))


func _add_pet_node(pet: MansionPet) -> MansionPet:
	pet.name = "Pet_" + pet.pet_id
	pet.master_node = master_node
	world_root.add_child(pet)
	pets.append(pet)
	return pet


func can_adopt() -> bool:
	return pets.size() < MAX_PETS


## Adds a new pet of a species next to `near` (or next to the Master). Returns null at the limit.
func adopt(base_id: String, near: Vector3 = Vector3.INF) -> MansionPet:
	if not can_adopt() or world_root == null:
		return null
	var rng := RandomNumberGenerator.new()
	rng.randomize()
	var taken := {}
	for p in pets:
		taken[p.pet_id] = true
		taken[p.pet_name] = true
	var pet_name := ""
	for n in NAME_POOL:
		if not taken.has(n):
			pet_name = n
			break
	if pet_name == "":
		pet_name = "Pet %d" % (pets.size() + 1)
	var pid := pet_name.to_lower().validate_node_name().replace(" ", "_")
	while taken.has(pid):
		pid += "_%d" % rng.randi_range(1, 9)
	var app := CharacterAppearance.default_for(base_id)
	app.randomize_look(rng)
	var pos := near
	if pos == Vector3.INF:
		pos = master_node.global_position if master_node != null and is_instance_valid(master_node) else Vector3.ZERO
	pos += Vector3(rng.randf_range(-0.8, 0.8), 0.05, rng.randf_range(0.6, 1.0))
	var pet := MansionPet.from_dict({"id": pid, "name": pet_name, "species": app.base_id,
		"x": pos.x, "y": pos.y, "z": pos.z, "appearance": app.to_dict()})
	_add_pet_node(pet)
	pets_changed.emit()
	save()
	return pet


func remove_pet(pet: MansionPet) -> bool:
	if pet == null or not pets.has(pet) or pets.size() <= 1:
		return false
	pets.erase(pet)
	pet.queue_free()
	pets_changed.emit()
	save()
	return true


func find_pet(pet_id: String) -> MansionPet:
	for p in pets:
		if is_instance_valid(p) and p.pet_id == pet_id:
			return p
	return null


## The pet closest to a point (the Master when the customizer opens).
func nearest_pet(point: Vector3) -> MansionPet:
	var best: MansionPet = null
	var best_d := INF
	for p in pets:
		if is_instance_valid(p):
			var d := p.global_position.distance_to(point) if p.is_inside_tree() else INF
			if d < best_d:
				best_d = d
				best = p
	return best

static func _relocate_to_defaults(entries: Array) -> Array:
	var out: Array = []
	var i := 0
	for entry in entries:
		if typeof(entry) != TYPE_DICTIONARY:
			continue
		var d := (entry as Dictionary).duplicate()
		var def: Dictionary = DEFAULT_PETS[i % DEFAULT_PETS.size()]
		for dp in DEFAULT_PETS:
			if str(dp["id"]) == str(d.get("id", "")):
				def = dp
		d["x"] = def["x"]
		d["y"] = def["y"]
		d["z"] = def["z"]
		d.erase("home_x")
		d.erase("home_y")
		d.erase("home_z")
		out.append(d)
		i += 1
	return out

func set_active(active: bool) -> void:
	process_mode = Node.PROCESS_MODE_INHERIT if active else Node.PROCESS_MODE_DISABLED
	for pet in pets:
		if is_instance_valid(pet):
			pet.process_mode = Node.PROCESS_MODE_INHERIT if active else Node.PROCESS_MODE_DISABLED

func _process(delta: float) -> void:
	_save_timer += delta
	if _save_timer >= SAVE_INTERVAL:
		_save_timer = 0.0
		save()

func save() -> void:
	if not persist_enabled or pets.is_empty():
		return
	var data: Array = []
	for pet in pets:
		if is_instance_valid(pet):
			data.append(pet.to_dict())
	var tmp := SAVE_PATH + ".tmp"
	var f := FileAccess.open(tmp, FileAccess.WRITE)
	if f == null:
		return
	f.store_string(JSON.stringify({"version": 2, "world_plan": WORLD_PLAN_ID, "pets": data}, "  "))
	f.close()
	DirAccess.rename_absolute(ProjectSettings.globalize_path(tmp), ProjectSettings.globalize_path(SAVE_PATH))

func _exit_tree() -> void:
	save()
