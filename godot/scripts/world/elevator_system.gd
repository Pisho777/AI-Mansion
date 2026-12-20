class_name ElevatorSystem
extends Node3D

const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")

## Reusable multi-storey panoramic elevator for AI MANSION & Office HQ.
## Supports arbitrary floor specs, smooth cabin transport with zero fall-through,
## proximity auto-opening when idle, locked doors during travel, automatic HUD
## occupancy detection, exterior call panels (interaction key), and SmartWallSystem integration.

signal cabin_occupancy_changed(player_inside: bool, elevator: ElevatorSystem)
signal cabin_moved(world_y: float, player_inside: bool)
signal state_changed(state_name: String, current_storey: int, target_storey: int)
signal floor_arrived(storey: int)
signal arrived_at_storey(storey: int)

enum State { IDLE, OPENING, CLOSING, MOVING }

const STATE_NAMES := {
	State.IDLE: "idle",
	State.OPENING: "opening",
	State.CLOSING: "closing",
	State.MOVING: "moving",
}

const SHAFT_SIZE: float = 3.0
const SHAFT_HALF: float = 1.5
const CABIN_SIZE: float = 2.8
const CABIN_HALF: float = 1.4
const CABIN_SLAB_THICKNESS: float = 0.18
const CABIN_HEIGHT: float = 2.85
const DOOR_OPENING_WIDTH: float = 1.8
const DOOR_OPENING_HEIGHT: float = 2.7
const ROOF_CAP_OVERHEAD: float = 3.8
const TRAVEL_SPEED: float = 3.4
const DOOR_SPEED: float = 2.2
const AUTO_CLOSE_COOLDOWN: float = 1.4
const _NO_QUEUE: int = -999999

## NPC passengers (NPC-NAV-01). They never call request_floor() themselves: the elevator
## serves them between the Master's calls.
const NPC_CAPACITY: int = 4
const NPC_HOLD_SEC: float = 7.0   # longest wait for someone walking in or out
const NPC_DEPART_SEC: float = 0.8 # time for others to walk in after the last passenger
const NPC_CALL_SEC: float = 1.0   # idle time before leaving to fetch an NPC elsewhere

var elevator_id: String = "elevator_main"
var shaft_center_xz: Vector2 = Vector2.ZERO
var door_dir: Vector3 = Vector3(0.0, 0.0, 1.0)

var state: State = State.IDLE
var current_storey: int = 0
var target_storey: int = 0
var doors_locked: bool = false

var cabin: AnimatableBody3D = null

var _floor_specs: Array[Dictionary] = []
var _floor_by_storey: Dictionary = {} # int -> Dictionary
var _wall_system: SmartWallSystem = null
var _outside_collision_parent: Node3D = null
var _outside_collision_root: Node3D = null

var _shaft_root: Node3D = null
var _cabin_area: Area3D = null
var _cabin_doors: Array[AnimatableBody3D] = []
var _cabin_door_shapes: Array[CollisionShape3D] = []
var _cabin_door_leaves: Array[Dictionary] = []
var _cabin_floor_badge: Label3D = null

var _landing_data: Dictionary = {} # storey -> Dictionary
var _cabin_bodies: Array[CharacterBody3D] = []
var _player_inside: bool = false

var _open_amount: float = 0.0
var _close_cooldown: float = 0.0
var _cabin_y: float = 0.5
var _move_start_y: float = 0.5
var _move_target_y: float = 0.5
var _move_elapsed: float = 0.0
var _move_duration: float = 0.5
var _queued_storey: int = _NO_QUEUE
var _is_setup: bool = false
var _npc_rides: Array[Dictionary] = [] # {npc, from, to, phase: wait|board|ride|exit, slot}
var _npc_timer: float = 0.0


class ElevatorCallInteractable extends StaticBody3D:
	var elevator: ElevatorSystem = null
	var floor_storey: int = 0
	var floor_label: String = ""
	var floor_short: String = ""
	var display_name: String = "Painel do Elevador"
	var indicator_label: Label3D = null
	var status_led: MeshInstance3D = null

	func _ready() -> void:
		add_to_group("interactables")

	func is_interaction_possible() -> bool:
		if elevator == null or not is_instance_valid(elevator):
			return false
		return elevator.current_storey != floor_storey or elevator.state != ElevatorSystem.State.IDLE

	func get_interact_prompt() -> String:
		if elevator == null or not is_instance_valid(elevator):
			return InteractionPrompt.format("Chamar Elevador")
		if elevator.state == ElevatorSystem.State.MOVING:
			return InteractionPrompt.format("Chamar Elevador (em movimento para %s)" % elevator.get_storey_short(elevator.target_storey))
		var cur_short := elevator.get_storey_short(elevator.current_storey)
		if cur_short != "":
			return InteractionPrompt.format("Chamar Elevador (está no %s)" % cur_short)
		return InteractionPrompt.format("Chamar Elevador")

	func interact(_master: Node) -> void:
		if elevator != null and is_instance_valid(elevator):
			elevator.call_to_storey(floor_storey)

	func update_indicator(cur_short: String, at_this_floor: bool, is_moving: bool, dir_arrow: String) -> void:
		if indicator_label != null and is_instance_valid(indicator_label):
			indicator_label.text = "%s%s" % [cur_short, dir_arrow]
		if status_led != null and is_instance_valid(status_led):
			var mat := status_led.material_override as StandardMaterial3D
			if mat != null:
				if at_this_floor and not is_moving:
					mat.albedo_color = Color("#55B99A")
					mat.emission = Color("#55B99A")
					mat.emission_energy_multiplier = 1.6
				elif is_moving:
					mat.albedo_color = Color("#E8C478")
					mat.emission = Color("#E8C478")
					mat.emission_energy_multiplier = 1.8
				else:
					mat.albedo_color = Color("#746344")
					mat.emission = Color("#C5AA72")
					mat.emission_energy_multiplier = 0.55


func _exit_tree() -> void:
	_cleanup_outside_colliders()


func setup(
	p_id: String,
	p_shaft_center_xz: Vector2,
	p_door_dir: Vector3,
	p_floor_specs: Array = [],
	p_wall_system: SmartWallSystem = null,
	p_outside_collision_parent: Node3D = null
) -> void:
	_clear_built_nodes()

	elevator_id = p_id if p_id.strip_edges() != "" else "elevator"
	name = "Elevator_%s" % elevator_id
	shaft_center_xz = p_shaft_center_xz

	var dir_xz := Vector3(p_door_dir.x, 0.0, p_door_dir.z)
	if dir_xz.length_squared() < 0.0001:
		dir_xz = Vector3(0.0, 0.0, 1.0)
	door_dir = dir_xz.normalized()

	_wall_system = p_wall_system
	_outside_collision_parent = p_outside_collision_parent

	_floor_specs = _normalize_floor_specs(p_floor_specs)
	_floor_by_storey.clear()
	for spec in _floor_specs:
		_floor_by_storey[int(spec["storey"])] = spec

	current_storey = 0 if _floor_by_storey.has(0) else int(_floor_specs[0]["storey"])
	target_storey = current_storey
	_cabin_y = get_floor_elevation(current_storey)
	_move_start_y = _cabin_y
	_move_target_y = _cabin_y
	_open_amount = 0.0
	_close_cooldown = 0.0
	doors_locked = false
	state = State.IDLE
	_queued_storey = _NO_QUEUE
	_player_inside = false
	_cabin_bodies.clear()

	_build_shaft_and_cabin()
	_connect_wall_system()
	_apply_door_positions()
	_update_door_colliders()
	_update_all_indicators()
	_is_setup = true


func _normalize_floor_specs(raw_specs: Array) -> Array[Dictionary]:
	var specs: Array[Dictionary] = []
	if raw_specs.is_empty():
		specs = [
			{"storey": -1, "label": "Subsolo (-1)", "short": "-1", "elevation": -3.5},
			{"storey": 0, "label": "1º Andar", "short": "1º", "elevation": 0.5},
			{"storey": 1, "label": "2º Andar", "short": "2º", "elevation": 4.5},
		]
	else:
		for item in raw_specs:
			if item is Dictionary:
				var d: Dictionary = item
				var s := int(d.get("storey", 0))
				var lbl := str(d.get("label", WorldLevels.storey_display_name(s)))
				var sh := str(d.get("short", "%dº" % (s + 1) if s >= 0 else str(s)))
				var elev := float(d.get("elevation", WorldLevels.storey_elevation(s)))
				specs.append({
					"storey": s,
					"label": lbl,
					"short": sh,
					"elevation": elev,
				})
	specs.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return int(a["storey"]) < int(b["storey"])
	)
	return specs


func _clear_built_nodes() -> void:
	_cleanup_outside_colliders()
	if _shaft_root != null and is_instance_valid(_shaft_root):
		_shaft_root.queue_free()
		_shaft_root = null
	cabin = null
	_cabin_area = null
	_cabin_doors.clear()
	_cabin_door_shapes.clear()
	_cabin_door_leaves.clear()
	_cabin_floor_badge = null
	_landing_data.clear()


func _cleanup_outside_colliders() -> void:
	if _outside_collision_root != null and is_instance_valid(_outside_collision_root):
		_outside_collision_root.queue_free()
		_outside_collision_root = null


func _connect_wall_system() -> void:
	if _wall_system == null or not is_instance_valid(_wall_system):
		return
	if not _wall_system.active_level_changed.is_connected(_on_wall_system_level_changed):
		_wall_system.active_level_changed.connect(_on_wall_system_level_changed)
	_apply_wall_system_visibility(_wall_system.get_active_storey())


func _on_wall_system_level_changed(_level_id: String, storey: int) -> void:
	_apply_wall_system_visibility(storey)


func _apply_wall_system_visibility(active_storey: int) -> void:
	var show_all := active_storey == WorldLevels.GROUND_STOREY
	for s_key in _landing_data.keys():
		var s := int(s_key)
		var entry: Dictionary = _landing_data[s_key]
		var casing: Node3D = entry.get("casing")
		if casing != null and is_instance_valid(casing):
			casing.visible = show_all or s <= active_storey


func _build_shaft_and_cabin() -> void:
	_shaft_root = Node3D.new()
	_shaft_root.name = "ShaftRoot"
	_shaft_root.position = Vector3(shaft_center_xz.x, 0.0, shaft_center_xz.y)
	_shaft_root.rotation.y = atan2(door_dir.x, door_dir.z)
	add_child(_shaft_root)

	var min_elev := float(_floor_specs[0]["elevation"])
	var max_elev := float(_floor_specs[_floor_specs.size() - 1]["elevation"])
	var top_y := max_elev + ROOF_CAP_OVERHEAD
	var total_h := top_y - min_elev

	# Materials (Mansion Noir luxury panoramic aesthetic)
	var bronze_mat := _make_material(Color("#5A4930"), 0.82, 0.28)
	var champagne_mat := _make_material(Color("#C5AA72"), 0.88, 0.24)
	var obsidian_mat := _make_material(Color("#15161B"), 0.35, 0.45)
	var glass_mat := _make_glass_material(Color(0.08, 0.11, 0.16, 0.30))
	var door_glass_mat := _make_glass_material(Color(0.10, 0.13, 0.18, 0.46))
	var led_mat := _make_emissive_material(Color("#E8C478"), Color("#E8C478"), 1.35)

	# Shaft static collision parent (placed outside NavigationRegion3D if provided)
	var col_parent: Node3D = _shaft_root
	if _outside_collision_parent != null and is_instance_valid(_outside_collision_parent):
		_outside_collision_root = Node3D.new()
		_outside_collision_root.name = "ElevatorShaftCollisions_%s" % elevator_id
		_outside_collision_root.position = _shaft_root.position
		_outside_collision_root.rotation = _shaft_root.rotation
		_outside_collision_parent.add_child(_outside_collision_root)
		col_parent = _outside_collision_root

	var shaft_col_body := StaticBody3D.new()
	shaft_col_body.name = "ShaftWallsCollision"
	col_parent.add_child(shaft_col_body)

	# 4 corner mullions spanning min_elev..top_y
	var mullion_r := 0.08
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			var m_pos := Vector3(sx * (SHAFT_HALF - mullion_r * 0.5), min_elev + total_h * 0.5, sz * (SHAFT_HALF - mullion_r * 0.5))
			_add_box_mesh(_shaft_root, "Mullion_%d_%d" % [int(sx), int(sz)], Vector3(mullion_r, total_h, mullion_r), m_pos, champagne_mat)
			# Vertical warm recessed LED strip on inner corner edge
			var led_pos := Vector3(sx * (SHAFT_HALF - 0.09), min_elev + total_h * 0.5, sz * (SHAFT_HALF - 0.09))
			_add_box_mesh(_shaft_root, "CornerLED_%d_%d" % [int(sx), int(sz)], Vector3(0.025, total_h - 0.2, 0.025), led_pos, led_mat, false)

	# Smoked architectural glass shaft walls on -Z (back), -X (west/left), +X (east/right)
	var wall_thick := 0.06
	# Back wall (-Z)
	_add_box_mesh(_shaft_root, "ShaftGlassBack", Vector3(SHAFT_SIZE - 0.14, total_h, wall_thick), Vector3(0.0, min_elev + total_h * 0.5, -SHAFT_HALF + wall_thick * 0.5), glass_mat, false)
	_add_box_collider(shaft_col_body, "ShaftColBack", Vector3(SHAFT_SIZE, total_h, 0.12), Vector3(0.0, min_elev + total_h * 0.5, -SHAFT_HALF + 0.06))
	# Left wall (-X)
	_add_box_mesh(_shaft_root, "ShaftGlassLeft", Vector3(wall_thick, total_h, SHAFT_SIZE - 0.14), Vector3(-SHAFT_HALF + wall_thick * 0.5, min_elev + total_h * 0.5, 0.0), glass_mat, false)
	_add_box_collider(shaft_col_body, "ShaftColLeft", Vector3(0.12, total_h, SHAFT_SIZE), Vector3(-SHAFT_HALF + 0.06, min_elev + total_h * 0.5, 0.0))
	# Right wall (+X)
	_add_box_mesh(_shaft_root, "ShaftGlassRight", Vector3(wall_thick, total_h, SHAFT_SIZE - 0.14), Vector3(SHAFT_HALF - wall_thick * 0.5, min_elev + total_h * 0.5, 0.0), glass_mat, false)
	_add_box_collider(shaft_col_body, "ShaftColRight", Vector3(0.12, total_h, SHAFT_SIZE), Vector3(SHAFT_HALF - 0.06, min_elev + total_h * 0.5, 0.0))

	# Pit safety floor below lowest cabin slab (-0.28 m below min_elev) & Roof cap at max_elev + 3.8 m
	_add_box_mesh(_shaft_root, "ShaftPitFloor", Vector3(SHAFT_SIZE, 0.16, SHAFT_SIZE), Vector3(0.0, min_elev - 0.28, 0.0), obsidian_mat)
	_add_box_collider(shaft_col_body, "ShaftPitCollider", Vector3(SHAFT_SIZE, 0.16, SHAFT_SIZE), Vector3(0.0, min_elev - 0.28, 0.0))

	_add_box_mesh(_shaft_root, "ShaftRoofCap", Vector3(SHAFT_SIZE + 0.12, 0.24, SHAFT_SIZE + 0.12), Vector3(0.0, top_y - 0.12, 0.0), bronze_mat)
	_add_box_mesh(_shaft_root, "ShaftRoofLED", Vector3(SHAFT_SIZE - 0.30, 0.03, SHAFT_SIZE - 0.30), Vector3(0.0, top_y - 0.24, 0.0), led_mat, false)

	# Per-floor safety rails, front jamb pockets, landing double doors, proximity Area3D, and Call Panel
	for i in range(_floor_specs.size()):
		var spec := _floor_specs[i]
		var s := int(spec["storey"])
		var elev := float(spec["elevation"])
		var next_elev := float(_floor_specs[i + 1]["elevation"]) if i + 1 < _floor_specs.size() else top_y
		var storey_h := maxf(DOOR_OPENING_HEIGHT + 0.3, next_elev - elev)

		# Structural champagne-bronze safety rails on back & side shaft walls per floor
		_add_box_mesh(_shaft_root, "ShaftRailBack_%d" % s, Vector3(SHAFT_SIZE - 0.18, 0.045, 0.045), Vector3(0.0, elev + 1.0, -SHAFT_HALF + 0.10), champagne_mat)
		_add_box_mesh(_shaft_root, "ShaftRailLeft_%d" % s, Vector3(0.045, 0.045, SHAFT_SIZE - 0.18), Vector3(-SHAFT_HALF + 0.10, elev + 1.0, 0.0), champagne_mat)
		_add_box_mesh(_shaft_root, "ShaftRailRight_%d" % s, Vector3(0.045, 0.045, SHAFT_SIZE - 0.18), Vector3(SHAFT_HALF - 0.10, elev + 1.0, 0.0), champagne_mat)

		# Floor casing node (can be visibility-managed by SmartWallSystem)
		var casing := Node3D.new()
		casing.name = "LandingCasing_%d" % s
		casing.position = Vector3(0.0, elev, 0.0)
		_shaft_root.add_child(casing)

		# Front (+Z) jamb pockets (left [-1.5..-0.9] and right [+0.9..+1.5], width = 0.60 m)
		var jamb_w := (SHAFT_SIZE - DOOR_OPENING_WIDTH) * 0.5 # 0.60 m
		var jamb_cx := DOOR_OPENING_WIDTH * 0.5 + jamb_w * 0.5 # 1.20 m
		_add_box_mesh(casing, "JambL_%d" % s, Vector3(jamb_w, storey_h, 0.14), Vector3(-jamb_cx, storey_h * 0.5, SHAFT_HALF - 0.07), bronze_mat)
		_add_box_mesh(casing, "JambR_%d" % s, Vector3(jamb_w, storey_h, 0.14), Vector3(jamb_cx, storey_h * 0.5, SHAFT_HALF - 0.07), bronze_mat)
		_add_box_collider(shaft_col_body, "JambColL_%d" % s, Vector3(jamb_w, storey_h, 0.16), Vector3(-jamb_cx, elev + storey_h * 0.5, SHAFT_HALF - 0.08))
		_add_box_collider(shaft_col_body, "JambColR_%d" % s, Vector3(jamb_w, storey_h, 0.16), Vector3(jamb_cx, elev + storey_h * 0.5, SHAFT_HALF - 0.08))

		# Header / transom above 2.7 m door opening
		var header_h := maxf(0.15, storey_h - DOOR_OPENING_HEIGHT)
		_add_box_mesh(casing, "Header_%d" % s, Vector3(DOOR_OPENING_WIDTH, header_h, 0.14), Vector3(0.0, DOOR_OPENING_HEIGHT + header_h * 0.5, SHAFT_HALF - 0.07), bronze_mat)
		_add_box_mesh(casing, "HeaderTrimLED_%d" % s, Vector3(DOOR_OPENING_WIDTH + 0.08, 0.035, 0.03), Vector3(0.0, DOOR_OPENING_HEIGHT + 0.02, SHAFT_HALF + 0.01), led_mat, false)

		# Door sill threshold flush with floor (doesn't protrude above y=0)
		_add_box_mesh(casing, "Threshold_%d" % s, Vector3(DOOR_OPENING_WIDTH, 0.03, 0.18), Vector3(0.0, -0.015, SHAFT_HALF - 0.04), champagne_mat)

		# Sliding Automatic Landing Double Doors (AnimatableBody3D so static NavMesh baking is never blocked)
		var door_pair := _create_telescopic_door_pair(
			casing,
			"LandingDoor_%d" % s,
			DOOR_OPENING_WIDTH,
			DOOR_OPENING_HEIGHT,
			SHAFT_HALF - 0.06,
			bronze_mat,
			door_glass_mat,
			champagne_mat
		)

		# Landing Proximity Auto-Open Area3D (centered ~1.4 m outside the landing door, ~2.6 x 2.8 m)
		var prox_area := Area3D.new()
		prox_area.name = "LandingProximity_%d" % s
		prox_area.position = Vector3(0.0, 1.2, SHAFT_HALF + 1.4)
		prox_area.monitoring = true
		prox_area.monitorable = false
		prox_area.collision_mask = 1 | NpcMover.NPC_LAYER
		var prox_col := CollisionShape3D.new()
		var prox_box := BoxShape3D.new()
		prox_box.size = Vector3(2.6, 2.4, 2.8)
		prox_col.shape = prox_box
		prox_area.add_child(prox_col)
		casing.add_child(prox_area)

		# Exterior Call Panel + ElevatorCallInteractable on the right jamb
		var call_panel := _create_call_panel(casing, spec, obsidian_mat, champagne_mat)

		_landing_data[s] = {
			"spec": spec,
			"casing": casing,
			"door_l": door_pair["door_l"],
			"door_r": door_pair["door_r"],
			"shape_l": door_pair["shape_l"],
			"shape_r": door_pair["shape_r"],
			"leaves": door_pair["leaves"],
			"proximity_area": prox_area,
			"call_panel": call_panel,
		}

	# Moving Cabin (AnimatableBody3D with sync_to_physics = false)
	cabin = AnimatableBody3D.new()
	cabin.name = "ElevatorCabin"
	cabin.sync_to_physics = false
	cabin.position = Vector3(0.0, _cabin_y, 0.0)
	_shaft_root.add_child(cabin)

	# Cabin Floor Platform (2.8 x 2.8 m, top exact at y = 0.0 local)
	_add_box_mesh(cabin, "CabinFloorMesh", Vector3(CABIN_SIZE, CABIN_SLAB_THICKNESS, CABIN_SIZE), Vector3(0.0, -CABIN_SLAB_THICKNESS * 0.5, 0.0), obsidian_mat)
	_add_box_mesh(cabin, "CabinFloorBrassTrim", Vector3(CABIN_SIZE - 0.16, 0.015, CABIN_SIZE - 0.16), Vector3(0.0, -0.005, 0.0), champagne_mat)
	_add_box_collider(cabin, "CabinFloorCollider", Vector3(CABIN_SIZE, CABIN_SLAB_THICKNESS, CABIN_SIZE), Vector3(0.0, -CABIN_SLAB_THICKNESS * 0.5, 0.0))

	# Cabin Panoramic Glass Walls & Structural Frames
	var cw_h := CABIN_HEIGHT - 0.10
	_add_box_mesh(cabin, "CabinGlassBack", Vector3(CABIN_SIZE - 0.08, cw_h, 0.04), Vector3(0.0, cw_h * 0.5, -CABIN_HALF + 0.03), glass_mat, false)
	_add_box_mesh(cabin, "CabinGlassLeft", Vector3(0.04, cw_h, CABIN_SIZE - 0.08), Vector3(-CABIN_HALF + 0.03, cw_h * 0.5, 0.0), glass_mat, false)
	_add_box_mesh(cabin, "CabinGlassRight", Vector3(0.04, cw_h, CABIN_SIZE - 0.08), Vector3(CABIN_HALF - 0.03, cw_h * 0.5, 0.0), glass_mat, false)
	_add_box_collider(cabin, "CabinWallColBack", Vector3(CABIN_SIZE, cw_h, 0.08), Vector3(0.0, cw_h * 0.5, -CABIN_HALF + 0.04))
	_add_box_collider(cabin, "CabinWallColLeft", Vector3(0.08, cw_h, CABIN_SIZE), Vector3(-CABIN_HALF + 0.04, cw_h * 0.5, 0.0))
	_add_box_collider(cabin, "CabinWallColRight", Vector3(0.08, cw_h, CABIN_SIZE), Vector3(CABIN_HALF - 0.04, cw_h * 0.5, 0.0))

	# Cabin front jamb posts (leaving 1.8 m door opening)
	var c_jamb_w := (CABIN_SIZE - DOOR_OPENING_WIDTH) * 0.5 # 0.50 m
	var c_jamb_cx := DOOR_OPENING_WIDTH * 0.5 + c_jamb_w * 0.5 # 1.15 m
	_add_box_mesh(cabin, "CabinFrontPostL", Vector3(c_jamb_w, cw_h, 0.07), Vector3(-c_jamb_cx, cw_h * 0.5, CABIN_HALF - 0.04), bronze_mat)
	_add_box_mesh(cabin, "CabinFrontPostR", Vector3(c_jamb_w, cw_h, 0.07), Vector3(c_jamb_cx, cw_h * 0.5, CABIN_HALF - 0.04), bronze_mat)
	_add_box_collider(cabin, "CabinFrontColL", Vector3(c_jamb_w, cw_h, 0.08), Vector3(-c_jamb_cx, cw_h * 0.5, CABIN_HALF - 0.04))
	_add_box_collider(cabin, "CabinFrontColR", Vector3(c_jamb_w, cw_h, 0.08), Vector3(c_jamb_cx, cw_h * 0.5, CABIN_HALF - 0.04))

	# Cabin champagne brass handrails
	_add_box_mesh(cabin, "CabinHandrailBack", Vector3(CABIN_SIZE - 0.24, 0.04, 0.04), Vector3(0.0, 0.95, -CABIN_HALF + 0.11), champagne_mat)
	_add_box_mesh(cabin, "CabinHandrailLeft", Vector3(0.04, 0.04, CABIN_SIZE - 0.24), Vector3(-CABIN_HALF + 0.11, 0.95, 0.0), champagne_mat)
	_add_box_mesh(cabin, "CabinHandrailRight", Vector3(0.04, 0.04, CABIN_SIZE - 0.24), Vector3(CABIN_HALF - 0.11, 0.95, 0.0), champagne_mat)

	# Cabin ceiling frame + warm interior light
	_add_box_mesh(cabin, "CabinCeiling", Vector3(CABIN_SIZE, 0.10, CABIN_SIZE), Vector3(0.0, CABIN_HEIGHT - 0.05, 0.0), bronze_mat)
	_add_box_mesh(cabin, "CabinCeilingLED", Vector3(CABIN_SIZE - 0.70, 0.025, CABIN_SIZE - 0.70), Vector3(0.0, CABIN_HEIGHT - 0.105, 0.0), led_mat, false)

	var cabin_light := OmniLight3D.new()
	cabin_light.name = "CabinCeilingLight"
	cabin_light.position = Vector3(0.0, CABIN_HEIGHT - 0.25, 0.0)
	cabin_light.light_color = Color("#FFE3B0")
	cabin_light.light_energy = 0.85
	cabin_light.omni_range = 4.5
	cabin.add_child(cabin_light)

	# Interior floor indicator badge on front header
	_cabin_floor_badge = Label3D.new()
	_cabin_floor_badge.name = "CabinFloorBadge"
	_cabin_floor_badge.position = Vector3(0.0, DOOR_OPENING_HEIGHT - 0.10, CABIN_HALF - 0.10)
	_cabin_floor_badge.rotation.y = PI
	_cabin_floor_badge.text = get_storey_short(current_storey)
	_cabin_floor_badge.font_size = 38
	_cabin_floor_badge.pixel_size = 0.005
	_cabin_floor_badge.modulate = Color("#E8C478")
	cabin.add_child(_cabin_floor_badge)

	# Cabin Sliding Double Doors (at local z = CABIN_HALF - 0.06 = 1.34)
	var cabin_door_pair := _create_telescopic_door_pair(
		cabin,
		"CabinDoor",
		DOOR_OPENING_WIDTH,
		DOOR_OPENING_HEIGHT - 0.05,
		CABIN_HALF - 0.06,
		champagne_mat,
		door_glass_mat,
		bronze_mat
	)
	_cabin_doors = [cabin_door_pair["door_l"], cabin_door_pair["door_r"]]
	_cabin_door_shapes = [cabin_door_pair["shape_l"], cabin_door_pair["shape_r"]]
	_cabin_door_leaves = cabin_door_pair["leaves"]

	# Cabin Interior Occupancy Area3D
	_cabin_area = Area3D.new()
	_cabin_area.name = "CabinOccupancyArea"
	_cabin_area.position = Vector3(0.0, 1.15, 0.0)
	_cabin_area.monitoring = true
	_cabin_area.monitorable = false
	_cabin_area.collision_mask = 1 | NpcMover.NPC_LAYER
	var occ_col := CollisionShape3D.new()
	var occ_box := BoxShape3D.new()
	occ_box.size = Vector3(CABIN_SIZE - 0.16, 2.5, CABIN_SIZE - 0.16)
	occ_col.shape = occ_box
	_cabin_area.add_child(occ_col)
	cabin.add_child(_cabin_area)
	_cabin_area.body_entered.connect(_on_cabin_body_entered)
	_cabin_area.body_exited.connect(_on_cabin_body_exited)


func _create_telescopic_door_pair(
	parent: Node3D,
	prefix: String,
	opening_width: float,
	door_height: float,
	local_z: float,
	frame_mat: StandardMaterial3D,
	glass_mat: StandardMaterial3D,
	accent_mat: StandardMaterial3D
) -> Dictionary:
	# Each side covers opening_width * 0.5 + 0.02 overlap via two telescopic 0.48 m panels
	# so when open they tuck cleanly inside the 0.50..0.60 m side jamb pockets.
	var half_open := opening_width * 0.5
	var panel_w := half_open * 0.52 # ~0.468 m
	var closed_inner_cx := panel_w * 0.5 - 0.01
	var closed_outer_cx := half_open - panel_w * 0.5 + 0.01
	var open_inner_cx := half_open + panel_w * 0.54
	var open_outer_cx := half_open + panel_w * 0.62

	var door_l := AnimatableBody3D.new()
	door_l.name = "%sL" % prefix
	door_l.sync_to_physics = false
	door_l.position = Vector3(-half_open * 0.5, 0.0, local_z)
	parent.add_child(door_l)

	var shape_l := CollisionShape3D.new()
	shape_l.name = "CollisionShape3D"
	var box_l := BoxShape3D.new()
	box_l.size = Vector3(half_open + 0.02, door_height, 0.07)
	shape_l.shape = box_l
	shape_l.position = Vector3(0.0, door_height * 0.5, 0.0)
	door_l.add_child(shape_l)

	var door_r := AnimatableBody3D.new()
	door_r.name = "%sR" % prefix
	door_r.sync_to_physics = false
	door_r.position = Vector3(half_open * 0.5, 0.0, local_z)
	parent.add_child(door_r)

	var shape_r := CollisionShape3D.new()
	shape_r.name = "CollisionShape3D"
	var box_r := BoxShape3D.new()
	box_r.size = Vector3(half_open + 0.02, door_height, 0.07)
	shape_r.shape = box_r
	shape_r.position = Vector3(0.0, door_height * 0.5, 0.0)
	door_r.add_child(shape_r)

	# Visual telescopic panels parented to `parent` so they remain flush inside jambs
	var vis_l_inner := _create_door_leaf_visual(parent, "%s_VisLInner" % prefix, panel_w, door_height, local_z + 0.012, frame_mat, glass_mat, accent_mat)
	var vis_l_outer := _create_door_leaf_visual(parent, "%s_VisLOuter" % prefix, panel_w, door_height, local_z - 0.012, frame_mat, glass_mat, accent_mat)
	var vis_r_inner := _create_door_leaf_visual(parent, "%s_VisRInner" % prefix, panel_w, door_height, local_z + 0.012, frame_mat, glass_mat, accent_mat)
	var vis_r_outer := _create_door_leaf_visual(parent, "%s_VisROuter" % prefix, panel_w, door_height, local_z - 0.012, frame_mat, glass_mat, accent_mat)

	var leaves: Array[Dictionary] = [
		{"node": vis_l_inner, "closed_x": -closed_inner_cx, "open_x": -open_inner_cx},
		{"node": vis_l_outer, "closed_x": -closed_outer_cx, "open_x": -open_outer_cx},
		{"node": vis_r_inner, "closed_x": closed_inner_cx, "open_x": open_inner_cx},
		{"node": vis_r_outer, "closed_x": closed_outer_cx, "open_x": open_outer_cx},
	]

	return {
		"door_l": door_l,
		"door_r": door_r,
		"shape_l": shape_l,
		"shape_r": shape_r,
		"leaves": leaves,
		"closed_col_x": half_open * 0.5,
		"open_col_x": half_open + 0.45,
	}


func _create_door_leaf_visual(
	parent: Node3D,
	leaf_name: String,
	w: float,
	h: float,
	z_pos: float,
	frame_mat: StandardMaterial3D,
	glass_mat: StandardMaterial3D,
	accent_mat: StandardMaterial3D
) -> Node3D:
	var root := Node3D.new()
	root.name = leaf_name
	root.position = Vector3(0.0, 0.0, z_pos)
	parent.add_child(root)
	# Frame rails + smoked glass center
	_add_box_mesh(root, "Glass", Vector3(w - 0.06, h - 0.16, 0.025), Vector3(0.0, h * 0.5, 0.0), glass_mat, false)
	_add_box_mesh(root, "FrameBottom", Vector3(w, 0.10, 0.036), Vector3(0.0, 0.05, 0.0), frame_mat)
	_add_box_mesh(root, "FrameTop", Vector3(w, 0.08, 0.036), Vector3(0.0, h - 0.04, 0.0), frame_mat)
	_add_box_mesh(root, "FrameEdgeL", Vector3(0.04, h, 0.036), Vector3(-w * 0.5 + 0.02, h * 0.5, 0.0), accent_mat)
	_add_box_mesh(root, "FrameEdgeR", Vector3(0.04, h, 0.036), Vector3(w * 0.5 - 0.02, h * 0.5, 0.0), accent_mat)
	return root


func _create_call_panel(casing: Node3D, spec: Dictionary, obsidian_mat: StandardMaterial3D, champagne_mat: StandardMaterial3D) -> ElevatorCallInteractable:
	var s := int(spec["storey"])
	var panel := ElevatorCallInteractable.new()
	panel.name = "CallPanel_%d" % s
	panel.elevator = self
	panel.floor_storey = s
	panel.floor_label = str(spec["label"])
	panel.floor_short = str(spec["short"])
	panel.display_name = "Botão do Elevador (%s)" % panel.floor_short
	# Placed at y=0.65 so MasterPlayer's 3D interact_radius (1.75 m) reaches comfortably from ~1.6 m horizontally
	panel.position = Vector3(1.18, 0.65, SHAFT_HALF + 0.06)
	casing.add_child(panel)

	var col := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(0.24, 0.44, 0.12)
	col.shape = box
	col.position = Vector3(0.0, 0.55, 0.0)
	panel.add_child(col)

	# Visual housing at local y = +0.55 (so world height above floor is 1.20 m)
	_add_box_mesh(panel, "Plate", Vector3(0.20, 0.36, 0.05), Vector3(0.0, 0.55, 0.0), obsidian_mat)
	_add_box_mesh(panel, "Trim", Vector3(0.22, 0.38, 0.03), Vector3(0.0, 0.55, -0.015), champagne_mat)

	var led := MeshInstance3D.new()
	led.name = "CallButtonLED"
	var led_mesh := BoxMesh.new()
	led_mesh.size = Vector3(0.08, 0.08, 0.03)
	led.mesh = led_mesh
	led.position = Vector3(0.0, 0.49, 0.025)
	led.material_override = _make_emissive_material(Color("#C5AA72"), Color("#C5AA72"), 0.8)
	panel.add_child(led)
	panel.status_led = led

	# Floor indicator digital readout above the button (height ~1.45 m above floor)
	var lbl := Label3D.new()
	lbl.name = "FloorReadout"
	lbl.position = Vector3(0.0, 0.80, 0.035)
	lbl.text = get_storey_short(current_storey)
	lbl.font_size = 34
	lbl.pixel_size = 0.0042
	lbl.modulate = Color("#E8C478")
	panel.add_child(lbl)
	panel.indicator_label = lbl

	return panel


func _physics_process(delta: float) -> void:
	if not _is_setup or cabin == null or not is_instance_valid(cabin):
		return

	_sync_cabin_occupancy()

	match state:
		State.IDLE:
			_process_idle(delta)
		State.OPENING:
			_process_opening(delta)
		State.CLOSING:
			_process_closing(delta)
		State.MOVING:
			_process_moving(delta)


func _process_idle(delta: float) -> void:
	if doors_locked:
		doors_locked = false
	var occupied := _is_current_floor_occupied()
	if occupied:
		_close_cooldown = AUTO_CLOSE_COOLDOWN
		if _open_amount < 0.999:
			_open_amount = move_toward(_open_amount, 1.0, DOOR_SPEED * delta)
			_apply_door_positions()
			_update_door_colliders()
	else:
		if _open_amount > 0.001:
			if _close_cooldown > 0.0:
				_close_cooldown = maxf(0.0, _close_cooldown - delta)
			else:
				_open_amount = move_toward(_open_amount, 0.0, DOOR_SPEED * delta)
				_apply_door_positions()
				_update_door_colliders()


	_serve_npcs(delta)


func _process_opening(delta: float) -> void:
	doors_locked = false
	_open_amount = move_toward(_open_amount, 1.0, DOOR_SPEED * delta)
	_apply_door_positions()
	_update_door_colliders()
	if _open_amount >= 0.999:
		_open_amount = 1.0
		_apply_door_positions()
		_update_door_colliders()
		_close_cooldown = AUTO_CLOSE_COOLDOWN
		_set_state(State.IDLE)
		if _queued_storey != _NO_QUEUE and _queued_storey != current_storey and _floor_by_storey.has(_queued_storey):
			var next_s := _queued_storey
			_queued_storey = _NO_QUEUE
			request_floor(next_s)


func _process_closing(delta: float) -> void:
	doors_locked = true
	_open_amount = move_toward(_open_amount, 0.0, DOOR_SPEED * delta)
	_apply_door_positions()
	_update_door_colliders()
	if _open_amount <= 0.001:
		_open_amount = 0.0
		_apply_door_positions()
		_update_door_colliders()
		_start_moving_to_target()


func _start_moving_to_target() -> void:
	_move_start_y = _cabin_y
	_move_target_y = get_floor_elevation(target_storey)
	var dist := absf(_move_target_y - _move_start_y)
	_move_duration = maxf(0.25, dist / TRAVEL_SPEED)
	_move_elapsed = 0.0
	_set_state(State.MOVING)


func _process_moving(delta: float) -> void:
	_move_elapsed += delta
	var t := clampf(_move_elapsed / _move_duration, 0.0, 1.0)
	# Cubic smoothstep ease-in-out
	var eased := t * t * (3.0 - 2.0 * t)
	var prev_y := _cabin_y
	var next_y := lerpf(_move_start_y, _move_target_y, eased)
	var dy := next_y - prev_y
	_cabin_y = next_y
	cabin.global_position.y = _cabin_y

	_carry_cabin_passengers(prev_y, dy)
	cabin_moved.emit(cabin.global_position.y, _player_inside)

	if t >= 1.0:
		_cabin_y = _move_target_y
		cabin.global_position.y = _cabin_y
		_carry_cabin_passengers(next_y, 0.0)
		current_storey = target_storey
		doors_locked = false
		_close_cooldown = AUTO_CLOSE_COOLDOWN
		floor_arrived.emit(current_storey)
		arrived_at_storey.emit(current_storey)
		_set_state(State.OPENING)


func _carry_cabin_passengers(prev_cabin_y: float, dy: float) -> void:
	var to_remove: Array[CharacterBody3D] = []
	for body in _cabin_bodies:
		if not is_instance_valid(body):
			to_remove.append(body)
			continue
		# Keep feet locked cleanly onto the moving cabin platform (zero fall-through or bounce)
		if body.global_position.y <= prev_cabin_y + 0.35:
			body.global_position.y = _cabin_y + 0.01
		else:
			body.global_position.y += dy
		body.velocity.y = 0.0
	for dead in to_remove:
		_cabin_bodies.erase(dead)


func request_floor(p_storey: int) -> bool:
	if not _is_setup or not _floor_by_storey.has(p_storey):
		return false

	if state == State.MOVING:
		if p_storey != target_storey:
			_queued_storey = p_storey
		return true

	if state == State.CLOSING:
		target_storey = p_storey
		_update_all_indicators()
		return true

	if p_storey == current_storey:
		target_storey = current_storey
		if _open_amount < 0.999 and not doors_locked:
			_close_cooldown = AUTO_CLOSE_COOLDOWN
			_set_state(State.OPENING)
		return true

	target_storey = p_storey
	doors_locked = true
	_close_cooldown = 0.0
	_set_state(State.CLOSING)
	_update_door_colliders()
	return true


func call_to_storey(p_storey: int) -> bool:
	return request_floor(p_storey)


# ---------------------------------------------------------------- NPC passengers

func has_storey(p_storey: int) -> bool:
	return _floor_by_storey.has(p_storey)


func npc_queue_size() -> int:
	return _npc_rides.size()


func npc_request_ride(npc: Node3D, from_storey: int, to_storey: int) -> bool:
	if not _is_setup or from_storey == to_storey or not _floor_by_storey.has(from_storey) or not _floor_by_storey.has(to_storey):
		return false
	npc_cancel_ride(npc)
	_npc_rides.append({"npc": npc, "from": from_storey, "to": to_storey, "phase": "wait", "slot": -1})
	return true


func npc_cancel_ride(npc: Node3D) -> void:
	for i in range(_npc_rides.size() - 1, -1, -1):
		if is_same(_npc_rides[i]["npc"], npc):
			_npc_rides.remove_at(i)


func _npc_ride(npc: Node3D) -> Dictionary:
	for r in _npc_rides:
		if is_same(r["npc"], npc):
			return r
	return {}


## Place in the line of those waiting on the same landing.
func npc_wait_index(npc: Node3D) -> int:
	var me := _npc_ride(npc)
	var n := 0
	for r in _npc_rides:
		if is_same(r["npc"], npc):
			break
		if r["phase"] == "wait" and r["from"] == me.get("from"):
			n += 1
	return n


func npc_slot(npc: Node3D) -> int:
	return maxi(0, int(_npc_ride(npc).get("slot", 0)))


## Lets a waiting NPC walk in: cabin here, doors open, nobody walking out, room left, and
## the Master not inside (NPCs take the next ride).
func npc_try_board(npc: Node3D) -> bool:
	var ride := _npc_ride(npc)
	if ride.is_empty() or _player_inside or state != State.IDLE or current_storey != int(ride["from"]) or _open_amount < 0.9:
		return false
	var used: Array[int] = []
	for r in _npc_rides:
		if r["phase"] == "exit" or (r["phase"] == "ride" and int(r["to"]) == current_storey):
			return false
		if int(r["slot"]) >= 0:
			used.append(int(r["slot"]))
	for s in range(NPC_CAPACITY):
		if not used.has(s):
			ride["slot"] = s
			ride["phase"] = "board"
			_npc_timer = 0.0
			return true
	return false


func npc_boarded(npc: Node3D) -> void:
	_set_npc_phase(npc, "ride")


func npc_can_leave(npc: Node3D) -> bool:
	var ride := _npc_ride(npc)
	return not ride.is_empty() and state == State.IDLE and current_storey == int(ride["to"]) and _open_amount >= 0.9


func npc_leaving(npc: Node3D) -> void:
	_set_npc_phase(npc, "exit")


func _set_npc_phase(npc: Node3D, phase: String) -> void:
	var ride := _npc_ride(npc)
	if not ride.is_empty():
		ride["phase"] = phase
		_npc_timer = 0.0


## Decides the next trip for NPC passengers while the elevator is idle.
func _serve_npcs(delta: float) -> void:
	for i in range(_npc_rides.size() - 1, -1, -1):
		if not is_instance_valid(_npc_rides[i]["npc"]):
			_npc_rides.remove_at(i)
	if _npc_rides.is_empty():
		_npc_timer = 0.0
		return
	_npc_timer += delta
	var aboard: Dictionary = {}
	var elsewhere: Dictionary = {}
	var waiting_here := false
	for r in _npc_rides:
		match str(r["phase"]):
			"board", "exit":
				if _npc_timer < NPC_HOLD_SEC:
					return
			"ride":
				if int(r["to"]) == current_storey:
					return # about to walk out
				if aboard.is_empty():
					aboard = r
			"wait":
				if int(r["from"]) == current_storey:
					waiting_here = true
				elif elsewhere.is_empty():
					elsewhere = r
	if not aboard.is_empty():
		if _npc_timer >= NPC_DEPART_SEC:
			request_floor(int(aboard["to"]))
	elif not _player_inside and not waiting_here and not elsewhere.is_empty() and _npc_timer >= NPC_CALL_SEC:
		request_floor(int(elsewhere["from"]))


func get_open_amount() -> float:
	return _open_amount


func is_player_inside() -> bool:
	return _player_inside


func get_cabin_elevation() -> float:
	return cabin.global_position.y if cabin != null and is_instance_valid(cabin) else _cabin_y


func get_floor_specs() -> Array[Dictionary]:
	return _floor_specs.duplicate(true)


func get_floor_elevation(p_storey: int) -> float:
	if _floor_by_storey.has(p_storey):
		return float(_floor_by_storey[p_storey]["elevation"])
	return WorldLevels.storey_elevation(p_storey)


func get_storey_label(p_storey: int) -> String:
	if _floor_by_storey.has(p_storey):
		return str(_floor_by_storey[p_storey]["label"])
	return WorldLevels.storey_display_name(p_storey)


func get_storey_short(p_storey: int) -> String:
	if _floor_by_storey.has(p_storey):
		return str(_floor_by_storey[p_storey]["short"])
	return "%dº" % (p_storey + 1) if p_storey >= 0 else str(p_storey)


func get_state_name() -> String:
	return str(STATE_NAMES.get(state, "idle"))


func get_call_panel(p_storey: int) -> ElevatorCallInteractable:
	if _landing_data.has(p_storey):
		return _landing_data[p_storey].get("call_panel") as ElevatorCallInteractable
	return null


func get_landing_doors(p_storey: int) -> Array[AnimatableBody3D]:
	if not _landing_data.has(p_storey):
		return []
	var d: Dictionary = _landing_data[p_storey]
	return [d["door_l"] as AnimatableBody3D, d["door_r"] as AnimatableBody3D]


func get_cabin_doors() -> Array[AnimatableBody3D]:
	return _cabin_doors.duplicate()


func _set_state(next_state: State) -> void:
	if state == next_state:
		_update_all_indicators()
		return
	state = next_state
	_update_all_indicators()
	state_changed.emit(get_state_name(), current_storey, target_storey)


func _update_all_indicators() -> void:
	var cur_short := get_storey_short(current_storey)
	var is_moving := state == State.MOVING or state == State.CLOSING
	var arrow := ""
	if is_moving and target_storey != current_storey:
		arrow = " ▲" if target_storey > current_storey else " ▼"
	if _cabin_floor_badge != null and is_instance_valid(_cabin_floor_badge):
		_cabin_floor_badge.text = "%s%s" % [cur_short, arrow]
	for s_key in _landing_data.keys():
		var s := int(s_key)
		var panel: ElevatorCallInteractable = _landing_data[s_key].get("call_panel") as ElevatorCallInteractable
		if panel != null and is_instance_valid(panel):
			panel.update_indicator(cur_short, s == current_storey, is_moving, arrow)


func _apply_door_positions() -> void:
	var half_open := DOOR_OPENING_WIDTH * 0.5
	var col_x := lerpf(half_open * 0.5, half_open + 0.45, _open_amount)

	# Cabin door colliders & telescopic visual panels
	if _cabin_doors.size() == 2:
		_cabin_doors[0].position.x = -col_x
		_cabin_doors[1].position.x = col_x
	for leaf in _cabin_door_leaves:
		var n: Node3D = leaf["node"]
		if n != null and is_instance_valid(n):
			n.position.x = lerpf(float(leaf["closed_x"]), float(leaf["open_x"]), _open_amount)

	# Landing doors: only the active storey opens; all other storeys stay closed (0.0)
	for s_key in _landing_data.keys():
		var s := int(s_key)
		var d: Dictionary = _landing_data[s_key]
		var floor_open := _open_amount if (s == current_storey and state != State.MOVING) else 0.0
		var f_col_x := lerpf(half_open * 0.5, half_open + 0.45, floor_open)
		(d["door_l"] as AnimatableBody3D).position.x = -f_col_x
		(d["door_r"] as AnimatableBody3D).position.x = f_col_x
		for leaf in (d["leaves"] as Array):
			var n: Node3D = leaf["node"]
			if n != null and is_instance_valid(n):
				n.position.x = lerpf(float(leaf["closed_x"]), float(leaf["open_x"]), floor_open)


func _update_door_colliders() -> void:
	var doors_passable := (not doors_locked) and state != State.MOVING and state != State.CLOSING and _open_amount >= 0.85
	for shape in _cabin_door_shapes:
		if shape != null and is_instance_valid(shape):
			shape.disabled = doors_passable

	for s_key in _landing_data.keys():
		var s := int(s_key)
		var d: Dictionary = _landing_data[s_key]
		var this_floor_passable := doors_passable and s == current_storey
		var sl := d["shape_l"] as CollisionShape3D
		var sr := d["shape_r"] as CollisionShape3D
		if sl != null and is_instance_valid(sl):
			sl.disabled = this_floor_passable
		if sr != null and is_instance_valid(sr):
			sr.disabled = this_floor_passable


func _is_elevator_user(body: Node) -> bool:
	if body == null or not is_instance_valid(body):
		return false
	return (
		body is CharacterBody3D
		or body.is_in_group("master_player")
		or body.is_in_group("ai_agent_npc")
		or body.is_in_group("session_bots")
	)


func _is_master_body(body: Node) -> bool:
	if body == null or not is_instance_valid(body):
		return false
	return body is MasterPlayer or body.is_in_group("master_player")


func _on_cabin_body_entered(body: Node3D) -> void:
	if body is CharacterBody3D and _is_elevator_user(body):
		var cb := body as CharacterBody3D
		if not _cabin_bodies.has(cb):
			_cabin_bodies.append(cb)
	_refresh_player_inside()


func _on_cabin_body_exited(body: Node3D) -> void:
	if body is CharacterBody3D:
		_cabin_bodies.erase(body as CharacterBody3D)
	_refresh_player_inside()


func _sync_cabin_occupancy() -> void:
	if _cabin_area == null or not is_instance_valid(_cabin_area):
		return
	var overlapping := _cabin_area.get_overlapping_bodies()
	var next_bodies: Array[CharacterBody3D] = []
	for b in overlapping:
		if b is CharacterBody3D and _is_elevator_user(b):
			next_bodies.append(b as CharacterBody3D)
	_cabin_bodies = next_bodies
	_refresh_player_inside()


func _refresh_player_inside() -> void:
	var now_inside := false
	for b in _cabin_bodies:
		if _is_master_body(b):
			now_inside = true
			break
	if now_inside != _player_inside:
		_player_inside = now_inside
		cabin_occupancy_changed.emit(_player_inside, self)


func _is_current_floor_occupied() -> bool:
	if not _cabin_bodies.is_empty():
		return true
	if not _landing_data.has(current_storey):
		return false
	var prox: Area3D = _landing_data[current_storey].get("proximity_area") as Area3D
	if prox == null or not is_instance_valid(prox):
		return false
	for b in prox.get_overlapping_bodies():
		if _is_elevator_user(b):
			return true
	return false


# ---------------------------------------------------------------- mesh & material helpers

static func _make_material(albedo: Color, metallic: float, roughness: float) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = albedo
	mat.metallic = metallic
	mat.roughness = roughness
	return mat


static func _make_glass_material(albedo: Color) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = albedo
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.roughness = 0.08
	mat.metallic = 0.14
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return mat


static func _make_emissive_material(albedo: Color, emission: Color, energy: float) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = albedo
	mat.emission_enabled = true
	mat.emission = emission
	mat.emission_energy_multiplier = energy
	mat.roughness = 0.25
	return mat


static func _add_box_mesh(
	parent: Node3D,
	mesh_name: String,
	size: Vector3,
	local_pos: Vector3,
	mat: Material,
	cast_shadow: bool = true
) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.name = mesh_name
	var box := BoxMesh.new()
	box.size = size
	mi.mesh = box
	mi.position = local_pos
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)
	return mi


static func _add_box_collider(
	parent: Node3D,
	col_name: String,
	size: Vector3,
	local_pos: Vector3
) -> CollisionShape3D:
	var col := CollisionShape3D.new()
	col.name = col_name
	var box := BoxShape3D.new()
	box.size = size
	col.shape = box
	col.position = local_pos
	parent.add_child(col)
	return col
