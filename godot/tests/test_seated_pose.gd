extends SceneTree

## Seated pose (SEAT-POSE-01): every seat of the estate can be measured, and every
## character, the Master included, sits on the cushion with the legs bent, whatever the
## clip that plays, and stands on its feet again afterwards.
##
## Run: Godot --headless --path godot -s res://tests/test_seated_pose.gd

const CharacterScript := preload("res://scripts/character_2d_in_3d.gd")
const IDS := ["master", "hermes", "claude", "antigravity", "codex"]

var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _wait(sec: float) -> void:
	await create_timer(sec).timeout


func _joint(ch: Character2DIn3D, bone: String) -> Vector3:
	var sk := ch.chibi_visual.seated_pose.get_skeleton()
	return sk.global_transform * sk.get_bone_global_pose(sk.find_bone(bone)).origin


## Empty when the character sits properly on `seat`, else what is wrong.
func _sitting_problem(ch: Character2DIn3D, seat: Node3D) -> String:
	var fit := SeatFit.resolve(seat, seat.global_position, seat.global_basis.z)
	var o: Vector3 = fit["origin"]
	var f: Vector3 = fit["facing"]
	if not ch.chibi_visual.seated_pose.active:
		return "seated pose is off"
	# Skeleton modifiers are undone after each frame: read the bones while they apply.
	await ch.chibi_visual.seated_pose.modification_processed
	for side in ["L", "R"]:
		var hip := _joint(ch, "thigh." + side) - o
		var knee := _joint(ch, "shin." + side) - o
		var foot := _joint(ch, "foot." + side) - o
		if hip.y < float(fit["top"]) + 0.02 or hip.y > float(fit["top"]) + 0.1:
			return "hip at %.2f, cushion at %.2f" % [hip.y, fit["top"]]
		if hip.dot(f) < float(fit["back"]):
			return "hip behind the backrest"
		if absf(hip.y - knee.y) > 0.05 or (knee - hip).dot(f) < 0.1:
			return "thigh not lying on the seat: %s -> %s" % [hip, knee]
		if knee.dot(f) < float(fit["front"]):
			return "knee inside the cushion"
		if foot.y > knee.y - 0.08 or foot.y < 0.04:
			return "foot at %.2f, knee at %.2f" % [foot.y, knee.y]
	return ""


func _run() -> void:
	var main_node := (load("res://scenes/main.tscn") as PackedScene).instantiate()
	main_node.set("_persist_state_enabled", false)
	root.add_child(main_node)
	await process_frame
	main_node.call("load_environment", "continuous_estate", Vector3(0.0, 0.5, 2.0), false)
	await process_frame
	await physics_frame

	# 1. Every seat of the world is measured from its model.
	var seats := get_nodes_in_group("mansion_seats")
	var unmeasured: Array[String] = []
	var by_shape := {}
	var slowest := 0
	for s: Node3D in seats:
		var t := Time.get_ticks_usec()
		var fit := SeatFit.resolve(s, s.global_position, s.global_basis.z)
		slowest = maxi(slowest, Time.get_ticks_usec() - t)
		if not bool(fit["measured"]):
			unmeasured.append(str(s.name))
		else:
			by_shape["%.2f %.2f %.2f" % [fit["top"], fit["front"], fit["back"]]] = s
	print("SEATS %d, shapes %d, slowest measure %.1f ms" % [seats.size(), by_shape.size(), slowest / 1000.0])
	_assert(seats.size() > 60 and unmeasured.is_empty(), "all %d seats measured %s" % [seats.size(), unmeasured])

	# 2. Every model on every different seat.
	var actors: Array[Character2DIn3D] = []
	for id: String in IDS:
		var ch := CharacterScript.new() as Character2DIn3D
		ch.character_id = id
		ch.visual_character_id = id
		ch.visual_agent_kind = id
		main_node.add_child(ch)
		actors.append(ch)
	for shape: String in by_shape:
		var seat: Node3D = by_shape[shape]
		for ch in actors:
			ch.global_position = seat.global_transform * Vector3(0.0, 0.16, 0.0)
			ch.sit_on(seat, seat.global_position, seat.global_basis.z)
			ch.play_state_animation("sitting")
		await _wait(0.9)
		var problems: Array[String] = []
		for i in actors.size():
			var p: String = await _sitting_problem(actors[i], seat)
			if p != "":
				problems.append("%s: %s" % [IDS[i], p])
		_assert(problems.is_empty(), "five characters sit on %s %s" % [seat.name, problems])

	# 3. Working, thinking, talking... at a desk is done seated, not standing.
	var desk := by_shape.values()[0] as Node3D
	var ch0 := actors[1]
	ch0.global_position = desk.global_transform * Vector3(0.0, 0.16, 0.0)
	ch0.sit_on(desk, desk.global_position, desk.global_basis.z)
	for anim in ["working", "using_tools", "thinking", "talking", "reading", "drinking"]:
		ch0.play_named_animation(anim)
		await _wait(0.6)
		var wrong: String = await _sitting_problem(ch0, desk)
		_assert(wrong == "", "'%s' keeps the character seated %s" % [anim, wrong])

	# 4. Standing up puts the feet back under the body.
	ch0.settle_at(desk.global_transform * Vector3(0.0, 0.0, 1.0))
	ch0.stand_from_seat()
	ch0.play_directional_animation(false)
	await _wait(1.2)
	_assert(ch0.chibi_visual.position.length() < 0.02 and not ch0.chibi_visual.seated_pose.active, "standing: drawn on its own feet again")
	_assert(_joint(ch0, "thigh.L").y - _joint(ch0, "shin.L").y > 0.1, "standing: legs straight")
	ch0.sit_on(desk, desk.global_position, desk.global_basis.z)
	ch0.play_directional_animation(true)
	_assert(not ch0.is_seated_pose, "walking off ends the seated pose")
	for ch in actors:
		ch.queue_free()

	# 5. The Master sits at every furniture anchor that is a seat, and stands up to leave.
	var master := main_node.get("master") as MasterPlayer
	var bad: Array[String] = []
	var count := 0
	for wi in get_nodes_in_group("interactables"):
		if not (wi is WorldInteractable) or wi.interact_kind != "anchor":
			continue
		var at: Vector3 = wi.global_position + wi.global_basis * wi.anchor_local_offset
		var seat := SeatFit.find_seat(self, at)
		if seat == null:
			if str(wi.anchor_animation).begins_with("sit"):
				bad.append("%s has no seat" % wi.name)
			continue
		if wi.anchor_animation == "sleeping":
			continue
		count += 1
		master.global_position = at + Vector3(0.0, 0.0, 0.8)
		wi.interact(master)
		await _wait(0.7)
		var p: String = await _sitting_problem(master, seat)
		if p != "" or not master.is_using_anchor:
			bad.append("%s: %s" % [wi.name, p])
		master.exit_furniture_anchor()
		if master.is_seated_pose:
			bad.append("%s: still seated" % wi.name)
	_assert(count > 10 and bad.is_empty(), "the Master sits at %d anchors %s" % [count, bad])

	print("SEATED POSE: %d passed, %d failed" % [_passes, _fails])
	quit(0 if _fails == 0 else 1)
