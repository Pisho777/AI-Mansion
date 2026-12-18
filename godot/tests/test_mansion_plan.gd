extends SceneTree

## VIS-C: the mansion plan as data (MansionPlan) and what is generated from it.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_mansion_plan.gd

var _failed := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		print("PASS: " + msg)
	else:
		_failed += 1
		push_error("FAIL: " + msg)


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	# Rooms: ids unique, rects inside a footprint, no overlap on a storey.
	var ids := MansionPlan.room_ids()
	var unique := {}
	for id in ids:
		unique[id] = true
	_assert(unique.size() == ids.size(), "Room ids are unique (%d rooms)" % ids.size())
	_assert(MansionPlan.rooms_on_storey(0).size() == 12, "Térreo has the 12 grand wings of the new plan (%d)" % MansionPlan.rooms_on_storey(0).size())
	_assert(MansionPlan.rooms_on_storey(1).size() == 13, "2nd floor has the 13 upper suites & galleries (%d)" % MansionPlan.rooms_on_storey(1).size())
	_assert(MansionPlan.rooms_on_storey(-1).size() == 9, "Basement has all 9 rooms (%d)" % MansionPlan.rooms_on_storey(-1).size())
	var has_checker := false
	for r in MansionPlan.ROOMS:
		if str(r[5]) == "marble_checker":
			has_checker = true
	_assert(not has_checker, "Zero rooms use marble_checker in the new Mansion")
	var inside := true
	var overlap := ""
	for storey in MansionPlan.STOREYS:
		var rects: Array = []
		for r in MansionPlan.rooms_on_storey(storey):
			for rr: Rect2 in r[4]:
				var ok := false
				for fp: Rect2 in MansionPlan.FOOTPRINTS:
					if fp.grow(0.01).encloses(rr):
						ok = true
				if not ok:
					var parts := 0.0
					for fp: Rect2 in MansionPlan.FOOTPRINTS:
						parts += fp.intersection(rr).get_area()
					ok = absf(parts - rr.get_area()) < 0.01
				if not ok:
					inside = false
				for other in rects:
					if (other[0] as Rect2).intersection(rr).get_area() > 0.01:
						overlap = "%s/%s" % [str(other[1]), str(r[0])]
				rects.append([rr, r[0]])
	_assert(inside, "Every room lies on the building footprints")
	_assert(overlap == "", "No two rooms of a storey overlap %s" % overlap)
	# Legacy ids still resolve.
	for legacy in ["grand_hall", "library", "tech_study", "dining_room", "living_room", "kitchen", "master_suite", "cellar"]:
		_assert(not MansionPlan.get_room(legacy).is_empty(), "Legacy room id kept: %s" % legacy)
	_assert(not MansionPlan.get_room("belvedere").is_empty(), "Removed belvedere maps to a room (%s)" % str(MansionPlan.LEGACY_ROOM_IDS["belvedere"]))
	_assert(MansionPlan.pavilion_at(-22.0, -13.0) == "conservatory", "Conservatory is the garden greenhouse")

	# Room lookup by position.
	_assert(MansionEnvironmentBuilder.get_room_id_for_position(Vector3(0.0, 0.5, 0.0)) == "grand_hall", "Salão at the centre")
	_assert(MansionEnvironmentBuilder.get_room_id_for_position(Vector3(-15.0, 0.5, -7.0)) == "library", "Library in the north-west wing")
	_assert(MansionEnvironmentBuilder.get_room_id_for_position(Vector3(-15.0, 4.5, -7.0)) == "master_suite", "Master suite above the library")
	_assert(MansionEnvironmentBuilder.get_room_id_for_position(Vector3(0.0, 4.5, 0.0)) == "grand_hall", "The open double height belongs to the Salão")
	_assert(MansionEnvironmentBuilder.get_room_id_for_position(Vector3(-15.0, -3.5, 7.0)) == "cellar", "Cellar under the south-west wing")
	_assert(MansionEnvironmentBuilder.get_room_id_for_position(Vector3(0.0, 0.0, 22.0)) == "garden", "Fountain plaza is the garden")
	_assert(MansionEnvironmentBuilder.get_room_label_for_position(Vector3(15.0, 0.5, -7.0)).ends_with("Cozinha Gourmet"), "Gourmet kitchen label from the plan")

	# Every door sits on a wall between the two rooms it names.
	var bad_doors: Array[String] = []
	for d in MansionPlan.DOORS:
		var found := false
		for seg in MansionPlan.wall_segments(int(d[0])):
			var seg_doors := MansionPlan.doors_on_segment(int(d[0]), seg)
			for sd in seg_doors:
				var at: Vector2 = d[2]
				var along := at.x if str(seg["axis"]) == "x" else at.y
				if absf((float(sd["from"]) + float(sd["to"])) * 0.5 - along) < 0.01:
					found = true
		if not found:
			bad_doors.append("%s@%s" % [str(d[1]), str(d[2])])
	_assert(bad_doors.is_empty(), "Every door of the plan lands on its wall %s" % str(bad_doors))
	# Every térreo room can be entered (has at least one door).
	var no_door: Array[String] = []
	for r in MansionPlan.rooms_on_storey(0) + MansionPlan.rooms_on_storey(1):
		var has := false
		for d in MansionPlan.DOORS:
			if (d[1] as Array).has(str(r[0])):
				has = true
		if not has:
			no_door.append(str(r[0]))
	_assert(no_door.is_empty(), "Every room has a door %s" % str(no_door))

	# The snapshot for the backend keeps its shape.
	var rooms := MansionEnvironmentContext._plan_room_specs()
	var doors := MansionEnvironmentContext._plan_door_specs()
	var stairs := MansionEnvironmentContext._plan_stair_specs()
	_assert(rooms.size() == MansionPlan.rooms_on_storey(0).size() + MansionPlan.rooms_on_storey(1).size() + 1 + MansionPlan.PAVILIONS.size(), "Snapshot lists every room, the garden and the pavilions (%d)" % rooms.size())
	var keys_ok := true
	for r in rooms:
		for k in ["id", "name", "floor", "category", "source", "accessible", "bounds"]:
			if not r.has(k):
				keys_ok = false
	_assert(keys_ok, "Room entries keep the contract keys")
	var surface_doors := 0
	for d in MansionPlan.DOORS:
		if int(d[0]) >= 0:
			surface_doors += 1
	_assert(doors.size() == surface_doors, "Snapshot lists every surface/upper door (%d)" % doors.size())
	_assert(stairs.size() >= 2 and str(stairs[0]["id"]) == "estate_imperial_stair_west" and str(stairs[1]["id"]) == "estate_imperial_stair_east", "Stair ids of the contract kept (west and east flights)")

	if _failed == 0:
		print("ALL MANSION PLAN TESTS PASSED!")
	else:
		print("MANSION PLAN TESTS FAILED: %d" % _failed)
	quit(_failed)
