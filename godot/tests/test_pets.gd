extends SceneTree

## Headless checks for the mansion pets (I-ANT-004).
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_pets.gd
## (set APPDATA to a temp folder so user:// does not touch real data)

var _failures: Array[String] = []

func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		print("PASS: " + msg)

func _init() -> void:
	call_deferred("_run_tests")

func _run_tests() -> void:
	var save_path := "user://pets.json"
	var backup := ""
	if FileAccess.file_exists(save_path):
		backup = FileAccess.get_file_as_string(save_path)

	# 1. Serialization round trip
	var pet := MansionPet.from_dict({
		"id": "t1", "name": "Teste", "species": "dog", "color": "336699",
		"x": 1.0, "y": 0.0, "z": -2.0, "home_x": 1.0, "home_y": 0.0, "home_z": -2.0,
		"mood": "sleeping",
	})
	_assert(pet.species == "dog", "species parsed")
	_assert(pet.mood == "sleeping", "sleeping mood restored")
	# Inside the house a legacy Y=0 save is lifted onto the foundation (Y=0.52).
	_assert(pet.position.is_equal_approx(Vector3(1.0, 0.52, -2.0)), "position restored (legacy height repaired)")
	var world := Node3D.new()
	root.add_child(world)
	world.add_child(pet)
	await process_frame
	var d := pet.to_dict()
	_assert(str(d["id"]) == "t1" and str(d["name"]) == "Teste", "to_dict keeps identity")
	_assert(pet.collision_layer == MansionPet.PET_COLLISION_LAYER, "pet uses its own collision layer")
	_assert(pet.collision_mask == MansionPet.WORLD_COLLISION_MASK, "pet collides with the world")
	_assert(pet.get_node_or_null("CollisionShape3D") != null, "collision shape created")
	_assert(pet.get_children().filter(func(c: Node) -> bool: return c is NavigationAgent3D).size() == 1, "navigation agent created")
	_assert(MansionPet.from_dict({"species": "dragon"}).species == "cat", "unknown species falls back to cat")

	# 2. Manager: defaults, save, reload
	if FileAccess.file_exists(save_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(save_path))
	var manager := PetManager.new()
	root.add_child(manager)
	manager.setup(world, null)
	_assert(manager.pets.size() == PetManager.DEFAULT_PETS.size(), "default pets spawned on first run")
	manager.pets[0].global_position = Vector3(2.5, 0.0, 3.5)
	manager.save()
	_assert(FileAccess.file_exists(save_path), "pets.json written")
	var manager2 := PetManager.new()
	var world2 := Node3D.new()
	root.add_child(world2)
	root.add_child(manager2)
	manager2.setup(world2, null)
	await process_frame
	_assert(manager2.pets.size() == manager.pets.size(), "same number of pets after reload")
	_assert(Vector2(manager2.pets[0].position.x, manager2.pets[0].position.z).distance_to(Vector2(2.5, 3.5)) < 0.05, "position persisted across reload (got %s)" % manager2.pets[0].position)

	# 3. Corrupt file is kept aside, never deleted
	var f := FileAccess.open(save_path, FileAccess.WRITE)
	f.store_string("{not json")
	f.close()
	var manager3 := PetManager.new()
	var world3 := Node3D.new()
	root.add_child(world3)
	root.add_child(manager3)
	manager3.setup(world3, null)
	_assert(manager3.pets.size() == PetManager.DEFAULT_PETS.size(), "falls back to defaults on corrupt file")
	var kept := false
	for name in DirAccess.get_files_at(ProjectSettings.globalize_path("user://")):
		if name.begins_with("pets.json.corrupt-"):
			kept = true
			DirAccess.remove_absolute(ProjectSettings.globalize_path("user://" + name))
	_assert(kept, "corrupt pets.json kept aside for diagnosis")

	# 4. Pause toggles processing
	manager3.set_active(false)
	_assert(manager3.pets[0].process_mode == Node.PROCESS_MODE_DISABLED, "pets stop while paused")
	manager3.set_active(true)
	_assert(manager3.pets[0].process_mode == Node.PROCESS_MODE_INHERIT, "pets resume after pause")

	manager.persist_enabled = false
	manager2.persist_enabled = false
	manager3.persist_enabled = false
	if backup != "":
		var w := FileAccess.open(save_path, FileAccess.WRITE)
		w.store_string(backup)
		w.close()
	elif FileAccess.file_exists(save_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(save_path))

	if _failures.is_empty():
		print("ALL PET TESTS PASSED")
		quit(0)
	else:
		print("FAILURES: %d" % _failures.size())
		quit(1)
