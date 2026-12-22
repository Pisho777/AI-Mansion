class_name ScatterField
extends Node3D

## Many copies of the same things over a large land (PERF-MAP-01): trees, grass, rocks.
##
## One MultiMesh is always drawn whole, on screen or not. Here each kind is cut into square
## cells, so Godot skips what is outside the view and outside the light, and each cell uses
## the mesh that fits its size on the screen. The size is in pixels per metre, so it is right
## for the game camera (orthographic) and for a perspective one.
##
## Costs nothing while the camera stands still: levels are only revised when it moves.

const KEEP := 1.12 # a cell must be this much past a limit to change back (no flicker)

class Item:
	var node: MultiMeshInstance3D
	var shadow: MultiMeshInstance3D
	var levels: Array # [[mesh, pixels per metre from which it is used], ...], best first
	var shadow_from: float
	var full_from: float
	var count: int
	var level := -2
	var shown := -1

class Cell:
	var centre: Vector3
	var radius: float
	var items: Array[Item] = []

var detail := 1.0 # above 1 keeps the good meshes further away
var _cells: Dictionary = {}
var _last_view: Array = []


## levels: best mesh first, [[Mesh, from pixels per metre], ...]; smaller than the last = hidden.
## options: "material", "custom" (PackedColorArray, one for each place), "cell" (metres),
## "shadow" (Mesh, light one for the sun), "shadow_from", "full_from" (pixels per metre
## under which only a part of the copies is drawn; places must be in random order).
func add(kind: String, levels: Array, places: Array[Transform3D], options: Dictionary = {}) -> void:
	var size := float(options.get("cell", 24.0))
	var parts := {}
	for i in places.size():
		var o := places[i].origin
		var key := Vector3i(floori(o.x / size), floori(o.z / size), int(size))
		if not parts.has(key):
			parts[key] = PackedInt32Array()
		parts[key].append(i)
	var custom: PackedColorArray = options.get("custom", PackedColorArray())
	for key: Vector3i in parts:
		var list: PackedInt32Array = parts[key]
		var item := Item.new()
		item.levels = levels
		item.count = list.size()
		item.full_from = float(options.get("full_from", 0.0))
		item.shadow_from = float(options.get("shadow_from", 0.0))
		var mm := _multimesh(levels[levels.size() - 1][0], places, list, custom)
		item.node = _instance("%s_%d_%d" % [kind, key.x, key.y], mm, options.get("material"))
		item.node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if options.get("shadow") != null:
			item.shadow = _instance("%s_%d_%d_Sombra" % [kind, key.x, key.y], _multimesh(options["shadow"], places, list, custom), options.get("material"))
			item.shadow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
		var box := mm.get_aabb()
		if not _cells.has(key):
			var c := Cell.new()
			c.centre = box.get_center()
			c.radius = box.size.length() * 0.5
			_cells[key] = c
		_cells[key].items.append(item)
	_last_view = []


func _multimesh(mesh: Mesh, places: Array[Transform3D], list: PackedInt32Array, custom: PackedColorArray) -> MultiMesh:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = not custom.is_empty()
	mm.mesh = mesh
	mm.instance_count = list.size()
	for i in list.size():
		mm.set_instance_transform(i, places[list[i]])
		if mm.use_custom_data:
			mm.set_instance_custom_data(i, custom[list[i]])
	return mm


func _instance(n: String, mm: MultiMesh, mat: Variant) -> MultiMeshInstance3D:
	var mmi := MultiMeshInstance3D.new()
	mmi.name = n
	mmi.multimesh = mm
	mmi.material_override = mat
	mmi.extra_cull_margin = 0.6 # leaves move with the wind
	add_child(mmi)
	return mmi


func _process(_delta: float) -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	var tall := float(get_viewport().get_visible_rect().size.y)
	if get_viewport() is SubViewport:
		tall = (get_viewport() as SubViewport).size.y
	var flat := cam.projection == Camera3D.PROJECTION_ORTHOGONAL
	var view := [cam.global_position, tall, cam.size if flat else cam.fov, detail]
	if view == _last_view:
		return
	_last_view = view
	var per := tall / cam.size if flat else tall / (2.0 * tan(deg_to_rad(cam.fov) * 0.5))
	per *= detail
	for c: Cell in _cells.values():
		var ppm := per if flat else per / maxf(1.0, cam.global_position.distance_to(c.centre) - c.radius * 0.7)
		for item in c.items:
			_fit(item, ppm)


func _fit(item: Item, ppm: float) -> void:
	var want := -1
	for i in item.levels.size():
		var from: float = item.levels[i][1]
		if ppm >= from * (KEEP if item.level > i or item.level == -1 else 1.0):
			want = i
			break
	if want != item.level:
		item.level = want
		item.node.visible = want >= 0
		if want >= 0:
			item.node.multimesh.mesh = item.levels[want][0]
	if item.shadow != null:
		var on := ppm >= item.shadow_from
		if item.shadow.visible != on:
			item.shadow.visible = on
	if item.full_from > 0.0 and want >= 0:
		# In steps of an eighth: small moves of the camera change nothing.
		var n := ceili(clampf(ceilf(ppm / item.full_from * 8.0) / 8.0, 0.125, 1.0) * item.count)
		if n != item.shown:
			item.shown = n
			item.node.multimesh.visible_instance_count = n


func cell_count() -> int:
	return _cells.size()
