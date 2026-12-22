extends SceneTree

## No furniture stands in front of a door, on either side, in the mansion and the office.
## Measures what is seen (visible meshes), not only the colliders.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_doorways_clear.gd

## Free depth on each side of the wall line, and how much of the door edge may be touched.
const DEPTH := 0.9
const EDGE := 0.12
const LOW := 0.3 # rugs and steps people walk over
const HIGH := 2.0 # lamps and wall units above people


func _init() -> void:
	_run.call_deferred()


func _run() -> void:
	var world := Node3D.new()
	root.add_child(world)
	var arch := MansionArchitecture.new(MansionMaterials.new(), null)
	var levels := arch.build_all(world)
	var built := {}
	for m in world.find_children("*", "MeshInstance3D", true, false):
		built[m] = true
	MansionRooms.new().populate_all(levels)
	OfficeHQRooms.new().populate_into(levels)
	await process_frame

	var fails := 0
	var doors: Array = []
	for d: Array in MansionPlan.DOORS:
		doors.append([d, MansionPlan.ROOMS])
	for d: Array in OfficeHQPlan.DOORS:
		doors.append([d, OfficeHQPlan.ROOMS])
	for m: MeshInstance3D in world.find_children("*", "MeshInstance3D", true, false):
		if built.has(m) or m.mesh == null or not m.is_visible_in_tree():
			continue
		var box := m.global_transform * m.mesh.get_aabb()
		for entry: Array in doors:
			var zone := _zone(entry[0])
			if box.intersects(zone):
				var cut := box.intersection(zone).size
				fails += 1
				print("FAIL: %s stands in the door %s of storey %d: x %.2f..%.2f z %.2f..%.2f (%.2f x %.2f m)" % [
					_label(m), entry[0][2], entry[0][0], box.position.x, box.end.x, box.position.z, box.end.z, cut.x, cut.z])
	print("doorways_clear: %d doors, %d objects in the way" % [doors.size(), fails])
	quit(1 if fails > 0 else 0)


func _zone(d: Array) -> AABB:
	var at: Vector2 = d[2]
	var half := float(d[3]) * 0.5 - EDGE
	var y := WorldLevels.storey_elevation(int(d[0]))
	var along_x := _on_x_wall(d)
	var size := Vector3(half * 2.0, HIGH - LOW, DEPTH * 2.0) if along_x else Vector3(DEPTH * 2.0, HIGH - LOW, half * 2.0)
	return AABB(Vector3(at.x, y + LOW, at.y) - Vector3(size.x * 0.5, 0.0, size.z * 0.5), size)


## True when the wall of the door runs along x (the door is crossed along z).
func _on_x_wall(d: Array) -> bool:
	var at: Vector2 = d[2]
	for id: String in d[1]:
		for r: Array in MansionPlan.ROOMS + OfficeHQPlan.ROOMS:
			if str(r[0]) != id:
				continue
			for part: Variant in _rects(r):
				var rect: Rect2 = part
				if at.x > rect.position.x + 0.05 and at.x < rect.end.x - 0.05 and (absf(at.y - rect.position.y) < 0.05 or absf(at.y - rect.end.y) < 0.05):
					return true
	return false


func _rects(room: Array) -> Array:
	for v: Variant in room:
		if v is Array:
			return v
		if v is Rect2:
			return [v]
	return []


func _label(m: Node) -> String:
	var names: Array = []
	var n := m
	while n != null and not n is BuildingLevel and names.size() < 4:
		names.push_front(str(n.name))
		n = n.get_parent()
	return "/".join(names)
