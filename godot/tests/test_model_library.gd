extends SceneTree

## BK-ASSETS: the furniture swap table.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_model_library.gd
## The detailed models are local files; without them the test checks the fallback only.

var _passed := 0
var _failed := 0


func _init() -> void:
	call_deferred("_run")


func _check(ok: bool, what: String) -> void:
	if ok:
		_passed += 1
	else:
		_failed += 1
		printerr("FAIL: ", what)


func _run() -> void:
	for rule: Array in ModelLibrary.RULES:
		_check(ResourceLoader.exists("res://assets/models/" + str(rule[0])) , "original model exists: %s" % rule[0])
		for model: String in rule[2]:
			var path := ModelLibrary.DIR + model + ".glb"
			if not ResourceLoader.exists(path):
				print("SKIP (local file missing): ", path)
				continue
			_check_model(path)

	_check(ModelLibrary.pick("no_such_file.glb", "X").is_empty(), "unknown furniture keeps its own model")
	_check(ModelLibrary.pick("plant_pot.glb", "HallPlant_W") == ModelLibrary.pick("plant_pot.glb", "HallPlant_W"), "a spot always gets the same model")
	var original := "res://assets/models/chair.glb"
	ModelLibrary.enabled = false
	_check(ModelLibrary.pick("chair.glb", "Chair").is_empty(), "switched off: the original stays")
	_check(ModelLibrary.catalog_path(original) == original, "switched off: the catalogue path stays")
	_check(MansionMaterials.new().finish("walnut_parquet").shader == MansionMaterials.SURFACE_SHADER, "switched off: painted floor")
	ModelLibrary.enabled = true
	_check(MansionMaterials.new().finish("walnut_parquet").resource_name == "walnut_parquet", "the floor keeps its finish id")
	print("model_library: %d passed, %d failed" % [_passed, _failed])
	quit(1 if _failed > 0 else 0)


## One mesh, one material, standing on the floor and centred: cheap to draw, easy to place.
func _check_model(path: String) -> void:
	var node := (load(path) as PackedScene).instantiate() as Node3D
	var meshes := node.find_children("*", "MeshInstance3D", true, false)
	_check(meshes.size() == 1, "%s has one mesh" % path)
	if meshes.size() == 1:
		var mesh := (meshes[0] as MeshInstance3D).mesh
		_check(mesh.get_surface_count() == 1, "%s has one material" % path)
		var box := mesh.get_aabb()
		_check(absf(box.position.y) < 0.02, "%s stands on the floor" % path)
		_check(absf(box.get_center().x) < 0.05, "%s is centred" % path)
	node.free()
