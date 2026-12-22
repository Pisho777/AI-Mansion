extends SceneTree

## OWN-ASSETS: the furniture swap table and the models it points to.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_model_library.gd

const MAX_TRIANGLES := 25000
## Heights people and objects rely on: [our model, height at the middle of the seat or top].
const TOPS := {"dining_chair": 0.523, "armchair": 0.51, "office_chair": 0.52, "sofa": 0.495, "exec_desk": 0.86, "round_table": 0.79}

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
		var original := "res://assets/models/" + str(rule[0])
		_check(ResourceLoader.exists(original), "original model exists: %s" % rule[0])
		_check(ModelLibrary.pick(rule[0]) != "", "our model exists: %s" % rule[1])
		if ModelLibrary.pick(rule[0]) != "":
			_check_model(str(rule[1]), original)
	_check(ModelLibrary.pick("no_such_file.glb") == "", "unknown furniture keeps its own model")
	_check(ModelLibrary.pick("chair.glb", "BarStool_0") == "", "a stool does not become an office chair")
	ModelLibrary.enabled = false
	_check(ModelLibrary.pick("chair.glb") == "", "switched off: the original stays")
	ModelLibrary.enabled = true
	print("model_library: %d passed, %d failed" % [_passed, _failed])
	quit(1 if _failed > 0 else 0)


## One mesh, one material, on the floor, centred and about the size of the piece it replaces.
func _check_model(model: String, original: String) -> void:
	var node := (load(ModelLibrary.DIR + model + ".glb") as PackedScene).instantiate() as Node3D
	var meshes := node.find_children("*", "MeshInstance3D", true, false)
	_check(meshes.size() == 1, "%s has one mesh" % model)
	var mesh := (meshes[0] as MeshInstance3D).mesh
	_check(mesh.get_surface_count() == 1, "%s has one material" % model)
	var faces := mesh.get_faces()
	_check(faces.size() / 3 <= MAX_TRIANGLES, "%s is light (%d triangles)" % [model, faces.size() / 3])
	var box := mesh.get_aabb()
	_check(absf(box.position.y) < 0.02, "%s stands on the floor" % model)
	_check(absf(box.get_center().x) < 0.05 and absf(box.get_center().z) < 0.08, "%s is centred" % model)
	var old := _bounds(original)
	for axis in 3:
		_check(absf(box.size[axis] - old.size[axis]) < 0.2 or model == "exec_desk", "%s keeps its size (axis %d: %.2f, was %.2f)" % [model, axis, box.size[axis], old.size[axis]])
	if TOPS.has(model):
		var top := -1.0
		for i in range(0, faces.size(), 3):
			var hit: Variant = Geometry3D.ray_intersects_triangle(Vector3(0.013, 3.0, 0.017), Vector3.DOWN, faces[i], faces[i + 1], faces[i + 2])
			if hit != null:
				top = maxf(top, (hit as Vector3).y)
		_check(absf(top - float(TOPS[model])) < 0.035, "%s keeps its height (%.3f, was %.3f)" % [model, top, TOPS[model]])
	node.free()


func _bounds(path: String) -> AABB:
	var node := (load(path) as PackedScene).instantiate() as Node3D
	var box := AABB()
	for m: MeshInstance3D in node.find_children("*", "MeshInstance3D", true, false):
		var xf := m.transform
		var p := m.get_parent()
		while p is Node3D and p != node:
			xf = (p as Node3D).transform * xf
			p = p.get_parent()
		var b := xf * m.get_aabb()
		box = b if box.size == Vector3.ZERO else box.merge(b)
	node.free()
	return box
