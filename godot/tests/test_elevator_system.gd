extends SceneTree

## Headless E2E & unit verification for ElevatorSystem + ElevatorHUD.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_elevator_system.gd

const ElevatorSystemScript := preload("res://scripts/world/elevator_system.gd")
const ElevatorHUDScript := preload("res://scripts/world/elevator_hud.gd")

var _passes: int = 0
var _fails: int = 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: " + msg)
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _step_physics(frames: int) -> void:
	for _i in range(frames):
		await physics_frame


func _make_player(parent: Node, pos: Vector3) -> CharacterBody3D:
	var body := CharacterBody3D.new()
	body.name = "TestMasterPlayer"
	body.add_to_group("master_player")
	body.floor_max_angle = deg_to_rad(46.0)
	body.floor_snap_length = 0.25
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.26
	cap.height = 1.15
	col.shape = cap
	col.position = Vector3(0.0, 0.58, 0.0)
	body.add_child(col)
	body.position = pos
	parent.add_child(body)
	return body


func _make_npc(parent: Node, npc_name: String, pos: Vector3) -> CharacterBody3D:
	var body := CharacterBody3D.new()
	body.name = npc_name
	body.add_to_group("ai_agent_npc")
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.26
	cap.height = 1.15
	col.shape = cap
	col.position = Vector3(0.0, 0.58, 0.0)
	body.add_child(col)
	body.position = pos
	parent.add_child(body)
	return body


func _add_floor_slab(parent: Node, slab_name: String, elevation: float, hole_center: Vector2) -> void:
	# Simple surrounding floor outside the 3x3 shaft so bodies standing at the landing never fall
	var sb := StaticBody3D.new()
	sb.name = slab_name
	parent.add_child(sb)
	# South landing slab (Z from hole_center.y + 1.5 to hole_center.y + 8.5)
	var col := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(10.0, 0.3, 7.0)
	col.shape = box
	col.position = Vector3(hole_center.x, elevation - 0.15, hole_center.y + 5.0)
	sb.add_child(col)


func _run() -> void:
	var world := Node3D.new()
	world.name = "TestWorld"
	root.add_child(world)

	var outside_col := Node3D.new()
	outside_col.name = "OutsideCollisions"
	world.add_child(outside_col)

	var shaft_center := Vector2(2.0, -4.0)
	var specs := [
		{"storey": -1, "label": "Subsolo (-1)", "short": "-1", "elevation": -3.5},
		{"storey": 0, "label": "1º Andar", "short": "1º", "elevation": 0.5},
		{"storey": 1, "label": "2º Andar", "short": "2º", "elevation": 4.5},
	]
	for spec in specs:
		_add_floor_slab(world, "Slab_%d" % int(spec["storey"]), float(spec["elevation"]), shaft_center)

	var elevator := ElevatorSystemScript.new()
	world.add_child(elevator)
	elevator.setup("mansion_main", shaft_center, Vector3(0.0, 0.0, 1.0), specs, null, outside_col)

	var hud_layer := CanvasLayer.new()
	world.add_child(hud_layer)
	var hud := ElevatorHUDScript.new()
	hud_layer.add_child(hud)
	hud.bind_elevator(elevator)

	var moved_events := {"count": 0, "last_y": 0.5}
	elevator.cabin_moved.connect(func(world_y: float, _inside: bool) -> void:
		moved_events["count"] = int(moved_events["count"]) + 1
		moved_events["last_y"] = world_y
	)
	var arrived_storeys: Array[int] = []
	elevator.floor_arrived.connect(func(s: int) -> void:
		arrived_storeys.append(s)
	)

	# Place player safely far away on floor 0 first
	var player := _make_player(world, Vector3(shaft_center.x, 0.5, shaft_center.y + 7.0))
	await _step_physics(4)

	_assert(elevator.current_storey == 0 and is_equal_approx(elevator.get_cabin_elevation(), 0.5), "Elevator initializes IDLE at 1º Andar (Y=0.5)")
	_assert(not hud.visible, "ElevatorHUD starts hidden when player is outside cabin")
	_assert(is_equal_approx(elevator.get_open_amount(), 0.0), "Doors start closed when unoccupied")

	# Verify HUD button order: highest (1) -> (0) -> lowest (-1)
	var btn_order: Array[int] = []
	for child in hud.buttons_vbox.get_children():
		if child is Button:
			var nm := str(child.name)
			btn_order.append(int(nm.trim_prefix("FloorBtn_")))
	_assert(btn_order == [1, 0, -1], "ElevatorHUD orders floor buttons from highest to lowest: %s" % str(btn_order))

	# ------------------------------------------------------------------
	# 1. Proximity Auto-Open when IDLE on floor 0
	# ------------------------------------------------------------------
	player.global_position = Vector3(shaft_center.x, 0.5, shaft_center.y + 2.6)
	await _step_physics(45) # ~0.75 s at 60 Hz physics
	_assert(elevator.get_open_amount() >= 0.95, "Doors auto-open when player approaches floor 0 landing (open=%.2f)" % elevator.get_open_amount())

	var landing_doors_0 := elevator.get_landing_doors(0)
	var cabin_doors := elevator.get_cabin_doors()
	var landing_shape_l := landing_doors_0[0].get_node("CollisionShape3D") as CollisionShape3D
	var cabin_shape_l := cabin_doors[0].get_node("CollisionShape3D") as CollisionShape3D
	_assert(landing_shape_l.disabled and cabin_shape_l.disabled, "Landing & cabin door colliders disable when fully open")

	# ------------------------------------------------------------------
	# 2. Automatic HUD on Cabin Enter & Close on Exit (no [E] key!)
	# ------------------------------------------------------------------
	player.global_position = Vector3(shaft_center.x, 0.51, shaft_center.y)
	await _step_physics(4)
	_assert(elevator.is_player_inside(), "Player detected inside cabin Area3D")
	_assert(hud.visible, "ElevatorHUD opens automatically upon entering cabin")
	_assert(hud.get_floor_button(0).disabled, "Current floor button (0) is disabled while IDLE at floor 0")

	# Step back out onto landing -> HUD closes automatically
	player.global_position = Vector3(shaft_center.x, 0.5, shaft_center.y + 2.5)
	await _step_physics(4)
	_assert(not elevator.is_player_inside(), "Player exit from cabin detected")
	_assert(not hud.visible, "ElevatorHUD closes automatically upon exiting cabin")

	# Step back inside cabin for the ride
	player.global_position = Vector3(shaft_center.x, 0.51, shaft_center.y)
	await _step_physics(4)
	_assert(hud.visible, "ElevatorHUD reopens when stepping back inside cabin")

	# ------------------------------------------------------------------
	# 3. Click Subsolo (-1) on ElevatorHUD -> close & lock, ignore proximity, ride to -3.5 m
	# ------------------------------------------------------------------
	var npc_bystander := _make_npc(world, "BystanderNPC", Vector3(shaft_center.x, 0.5, shaft_center.y + 7.5))
	await _step_physics(2)

	var btn_basement := hud.get_floor_button(-1)
	_assert(btn_basement != null, "Subsolo (-1) button exists on ElevatorHUD")
	btn_basement.pressed.emit()
	await _step_physics(2)

	_assert(elevator.doors_locked, "Doors lock immediately upon requesting Subsolo (-1)")
	_assert(elevator.state == ElevatorSystemScript.State.CLOSING, "Elevator transitions to CLOSING state")
	_assert(not landing_shape_l.disabled and not cabin_shape_l.disabled, "Door colliders re-enable while closing & locked")

	# Bystander NPC walks onto floor 0 landing mid-closing/mid-ride -> must NOT reopen doors!
	npc_bystander.global_position = Vector3(shaft_center.x, 0.5, shaft_center.y + 2.5)
	await _step_physics(40) # finish closing + start moving
	_assert(elevator.state == ElevatorSystemScript.State.MOVING, "Elevator is MOVING toward Subsolo (-1) despite NPC on landing")
	_assert(is_equal_approx(elevator.get_open_amount(), 0.0), "Locked doors stay shut while moving (open=%.2f)" % elevator.get_open_amount())

	# Wait until arrival at -1 + automatic door opening
	var guard := 0
	while (elevator.current_storey != -1 or elevator.state != ElevatorSystemScript.State.IDLE) and guard < 240:
		await _step_physics(1)
		guard += 1

	_assert(elevator.current_storey == -1 and elevator.state == ElevatorSystemScript.State.IDLE, "Arrived at Subsolo (-1) and returned to IDLE (frames=%d)" % guard)
	_assert(is_equal_approx(elevator.get_cabin_elevation(), -3.5), "Cabin elevation at Subsolo is -3.5 m (got %.3f)" % elevator.get_cabin_elevation())
	_assert(absf(player.global_position.y - (-3.5)) < 0.15, "Player carried smoothly down to Subsolo Y≈-3.5 m (got %.3f)" % player.global_position.y)
	_assert(elevator.get_open_amount() >= 0.95 and not elevator.doors_locked, "Doors automatically reopen and unlock upon arrival at Subsolo")
	_assert(int(moved_events["count"]) > 10 and arrived_storeys.has(-1), "cabin_moved and floor_arrived(-1) signals emitted")

	# Move NPC away from floor 0 landing before next tests
	npc_bystander.global_position = Vector3(shaft_center.x, 0.5, shaft_center.y + 7.5)
	await _step_physics(2)

	# ------------------------------------------------------------------
	# 4. Ride back up to 2º Andar (+4.5 m)
	# ------------------------------------------------------------------
	var btn_top := hud.get_floor_button(1)
	_assert(btn_top != null, "2º Andar (1) button exists on ElevatorHUD")
	btn_top.pressed.emit()

	guard = 0
	while (elevator.current_storey != 1 or elevator.state != ElevatorSystemScript.State.IDLE) and guard < 360:
		await _step_physics(1)
		guard += 1

	_assert(elevator.current_storey == 1 and elevator.state == ElevatorSystemScript.State.IDLE, "Arrived at 2º Andar (1) and returned to IDLE (frames=%d)" % guard)
	_assert(is_equal_approx(elevator.get_cabin_elevation(), 4.5), "Cabin elevation at 2º Andar is +4.5 m (got %.3f)" % elevator.get_cabin_elevation())
	_assert(absf(player.global_position.y - 4.5) < 0.15, "Player carried smoothly up to 2º Andar Y≈+4.5 m (got %.3f)" % player.global_position.y)
	_assert(elevator.get_open_amount() >= 0.95, "Doors automatically reopen on arrival at 2º Andar")

	# Player steps out on floor 1
	player.global_position = Vector3(shaft_center.x, 4.5, shaft_center.y + 2.6)
	await _step_physics(4)
	_assert(not hud.visible, "ElevatorHUD hides after stepping out on 2º Andar")

	# ------------------------------------------------------------------
	# 5. [E] ElevatorCallInteractable behavior
	# ------------------------------------------------------------------
	# Move player to floor 0 call panel while cabin is IDLE at floor 1
	var panel_0 := elevator.get_call_panel(0)
	_assert(panel_0 != null and panel_0.is_in_group("interactables"), "Floor 0 CallPanel exists and is in 'interactables' group")
	_assert(panel_0.is_interaction_possible(), "CallPanel on floor 0 allows interaction while cabin is on floor 1")
	_assert(panel_0.get_interact_prompt().begins_with("[E] Chamar Elevador"), "CallPanel prompt describes elevator call: %s" % panel_0.get_interact_prompt())

	player.global_position = Vector3(shaft_center.x + 1.1, 0.5, shaft_center.y + 2.2)
	panel_0.interact(player)

	guard = 0
	while (elevator.current_storey != 0 or elevator.state != ElevatorSystemScript.State.IDLE) and guard < 240:
		await _step_physics(1)
		guard += 1

	_assert(elevator.current_storey == 0 and elevator.state == ElevatorSystemScript.State.IDLE, "CallPanel interact() called cabin back to floor 0")
	_assert(not panel_0.is_interaction_possible(), "CallPanel on floor 0 disables interaction once cabin is IDLE at floor 0")

	# ------------------------------------------------------------------
	# 6. Auto-close cooldown (1.4 s) + NPC proximity auto-opening
	# ------------------------------------------------------------------
	# Move player away from floor 0 landing and wait > 1.4 s cooldown + close time (~0.5 s)
	player.global_position = Vector3(shaft_center.x, 0.5, shaft_center.y + 7.5)
	await _step_physics(60) # 1.0 s < 1.4 s cooldown -> still open
	_assert(elevator.get_open_amount() > 0.85, "Doors remain open during 1.4 s exit cooldown (open=%.2f)" % elevator.get_open_amount())

	await _step_physics(70) # total > 2.1 s -> cooldown expired and doors closed
	_assert(elevator.get_open_amount() <= 0.05, "Doors auto-close after 1.4 s cooldown when landing is empty (open=%.2f)" % elevator.get_open_amount())

	# Now NPC walks up to floor 0 landing -> doors must auto-open for NPC!
	npc_bystander.global_position = Vector3(shaft_center.x, 0.5, shaft_center.y + 2.6)
	await _step_physics(45)
	_assert(elevator.get_open_amount() >= 0.95, "NPC proximity triggers automatic door opening (open=%.2f)" % elevator.get_open_amount())

	# ------------------------------------------------------------------
	# 7. East-facing rotated elevator & SmartWallSystem integration sanity
	# ------------------------------------------------------------------
	var walls := SmartWallSystem.new()
	world.add_child(walls)
	var east_elev := ElevatorSystemScript.new()
	world.add_child(east_elev)
	east_elev.setup("east_hq", Vector2(20.0, 4.0), Vector3(1.0, 0.0, 0.0), [], walls, outside_col)
	await _step_physics(2)
	_assert(east_elev.door_dir.is_equal_approx(Vector3(1.0, 0.0, 0.0)), "Custom East door_dir supported cleanly")
	_assert(east_elev.get_floor_specs().size() == 3 and is_equal_approx(east_elev.get_floor_elevation(-1), -3.5), "Default 3-floor specs apply when p_floor_specs is empty")

	print("=========================================================")
	print("ElevatorSystem Tests Complete: %d PASS, %d FAIL" % [_passes, _fails])
	print("=========================================================")
	quit(0 if _fails == 0 else 1)
