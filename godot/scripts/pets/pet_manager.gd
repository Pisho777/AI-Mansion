class_name PetManager
extends Node

## Spawns, persists and pauses the mansion pets (I-ANT-004).
## State lives in user://pets.json (inside %APPDATA%\ai-mansion\godot, so it is included in
## AI MANSION backups and survives updates). Corrupt files are kept aside, never deleted.

const SAVE_PATH := "user://pets.json"
const SAVE_INTERVAL := 20.0
const DEFAULT_PETS := [
	{"id": "biscoito", "name": "Biscoito", "species": "cat", "color": "e89e52",
		"x": -3.2, "y": 0.0, "z": 2.4},
	{"id": "pipoca", "name": "Pipoca", "species": "dog", "color": "c9b28a",
		"x": 3.0, "y": 0.0, "z": 5.5},
]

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
			else:
				# Keep the unreadable file for diagnosis and start from defaults.
				DirAccess.rename_absolute(
					ProjectSettings.globalize_path(SAVE_PATH),
					ProjectSettings.globalize_path(SAVE_PATH + ".corrupt-" + str(Time.get_unix_time_from_system()))
				)
	for entry in entries:
		if typeof(entry) != TYPE_DICTIONARY:
			continue
		var pet := MansionPet.from_dict(entry as Dictionary)
		pet.name = "Pet_" + pet.pet_id
		pet.master_node = master_node
		world_root.add_child(pet)
		pets.append(pet)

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
	f.store_string(JSON.stringify({"version": 1, "pets": data}, "  "))
	f.close()
	DirAccess.rename_absolute(ProjectSettings.globalize_path(tmp), ProjectSettings.globalize_path(SAVE_PATH))

func _exit_tree() -> void:
	save()
