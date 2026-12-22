class_name MansionEnvironmentContext
extends Node

## Semantic Environment Context & Construction Consistency Layer (AI MANSION — Godot 4.7).
## Unifies base Estate rooms/passages/stairs/anchors + modular BuilderWorld structures +
## FloorManager + NavigationRegion3D + actor occupancy into compact typed contracts.
## Ensures construction edits update geometry -> collisions -> navmesh -> semantic context -> events.

const BuilderConstantsScript := preload("res://scripts/builder/builder_constants.gd")
const EstateBuilderScript := preload("res://scripts/mansion_environment_builder.gd")
const InteractableScript := preload("res://scripts/world_interactable.gd")
const SemanticZoneRegistryScript := preload("res://scripts/world/semantic_zone_registry.gd")

## Estate elevations from the WorldLevels contract (Contrato-Espacial-Niveis.md):
## first floor on the foundation, imperial-stair mid landing, second floor.
const ESTATE_F1_Y := 0.5
const ESTATE_MID_Y := 2.5
const ESTATE_F2_Y := 4.5

signal context_updated(snapshot: Dictionary)
signal environment_event_emitted(event_type: String, payload: Dictionary)
signal navigation_rebaked(revision: int, map_ready: bool)

var environment_id: String = "continuous_estate"
var revision: int = 0
var _map_ready: bool = false
var _last_baked_at: int = 0

var _env_root: Node3D = null
var _nav_region: NavigationRegion3D = null
var _builder_world: Node3D = null
var _floor_manager: Node = null
var _backend_client: Node = null
var _actors: Dictionary = {} # entity_id -> {"node": Node3D, "kind": String}

var _object_occupancy: Dictionary = {} # object_id -> entity_id
var _entity_anchors: Dictionary = {}   # entity_id -> object_id
var _pending_events: Array[Dictionary] = []
var _last_snapshot: Dictionary = {}

var _zone_registry: SemanticZoneRegistryScript = SemanticZoneRegistryScript.new()
var _room_overrides: Array = []

var _pending_rebake: bool = false
var _rebake_timer: float = 0.0
var _rebake_debounce_sec: float = 0.12
var _sync_bake_guard: bool = false
var _awaiting_nav_iteration: int = -1

func _ready() -> void:
	set_process(true)

func _process(delta: float) -> void:
	if _awaiting_nav_iteration >= 0:
		var nav_map := _get_navigation_map()
		if nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > _awaiting_nav_iteration:
			_awaiting_nav_iteration = -1
			_complete_nav_bake()
	if _pending_rebake:
		_rebake_timer -= delta
		if _rebake_timer <= 0.0:
			_pending_rebake = false
			_trigger_nav_rebake(false)

func is_nav_synced() -> bool:
	return _awaiting_nav_iteration < 0 and not _pending_rebake

func bind_systems(
	env_root_node: Node3D,
	builder_world_node: Node3D,
	floor_mgr: Node,
	client: Node,
	actor_nodes: Dictionary = {},
	env_id: String = "continuous_estate"
) -> void:
	environment_id = env_id if env_id != "" else "continuous_estate"
	_actors = actor_nodes.duplicate()

	if _env_root != env_root_node:
		_env_root = env_root_node
		_nav_region = null
		if _env_root != null:
			_nav_region = _env_root.get_node_or_null("NavigationRegion3D") as NavigationRegion3D
			if _nav_region != null and not _nav_region.bake_finished.is_connected(_on_nav_bake_finished):
				_nav_region.bake_finished.connect(_on_nav_bake_finished)

	if _builder_world != builder_world_node and builder_world_node != null:
		_builder_world = builder_world_node
		if _builder_world.has_signal("structure_mutated") and not _builder_world.is_connected("structure_mutated", _on_builder_structure_mutated):
			_builder_world.connect("structure_mutated", _on_builder_structure_mutated)

	if _floor_manager != floor_mgr and floor_mgr != null:
		_floor_manager = floor_mgr
		if _floor_manager.has_signal("active_floor_changed") and not _floor_manager.is_connected("active_floor_changed", _on_active_floor_changed):
			_floor_manager.connect("active_floor_changed", _on_active_floor_changed)
		if _floor_manager.has_signal("floor_view_mode_changed") and not _floor_manager.is_connected("floor_view_mode_changed", _on_view_mode_changed):
			_floor_manager.connect("floor_view_mode_changed", _on_view_mode_changed)

	if _backend_client != client and client != null:
		_backend_client = client
		if _backend_client.has_signal("backend_connection_changed") and not _backend_client.is_connected("backend_connection_changed", _on_backend_connection_changed):
			_backend_client.connect("backend_connection_changed", _on_backend_connection_changed)

	revision = maxi(1, revision)
	_sync_zone_registry()
	if _nav_region != null and _nav_region.navigation_mesh != null:
		var nav_map := _get_navigation_map()
		if nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0:
			_map_ready = true
			if _last_baked_at == 0:
				_last_baked_at = _now_ms()

	refresh_and_publish(false)

func schedule_rebake_only() -> void:
	_schedule_rebake()

func force_refresh_and_rebake(sync_bake: bool = false) -> Dictionary:
	_pending_rebake = false
	_rebake_timer = 0.0
	if _nav_region != null and _nav_region.is_inside_tree():
		_trigger_nav_rebake(sync_bake)
		if not sync_bake:
			return build_snapshot()
		return _last_snapshot
	return refresh_and_publish(true)

func mark_object_occupied(object_id: String, entity_id: String) -> void:
	if _entity_anchors.has(entity_id):
		var prev_obj := str(_entity_anchors[entity_id])
		if _object_occupancy.get(prev_obj, "") == entity_id:
			_object_occupancy.erase(prev_obj)
		_entity_anchors.erase(entity_id)

	if object_id != "":
		_object_occupancy[object_id] = entity_id
		_entity_anchors[entity_id] = object_id

func clear_entity_occupancy(entity_id: String) -> void:
	mark_object_occupied("", entity_id)

func get_object_occupant(object_id: String) -> String:
	return str(_object_occupancy.get(object_id, ""))

func refresh_and_publish(queue_context_event: bool = true) -> Dictionary:
	revision += 1
	if queue_context_event and _pending_events.is_empty():
		_queue_event("environment.context.updated", {
			"revision": revision,
			"environment_id": environment_id,
			"active_floor": _get_active_floor(),
		})
	var snap := build_snapshot()
	_last_snapshot = snap
	context_updated.emit(snap)
	_flush_to_backend(snap)
	return snap

func _on_backend_connection_changed(connected: bool, _reason: String) -> void:
	if connected:
		var snap := build_snapshot()
		_last_snapshot = snap
		_flush_to_backend(snap)

func _on_active_floor_changed(floor_idx: int) -> void:
	_queue_event("environment.floor.changed", {
		"floor": floor_idx,
		"active_floor": floor_idx,
		"view_mode": _get_view_mode_label(),
	})
	refresh_and_publish(false)

func _on_view_mode_changed(view_mode: int) -> void:
	_queue_event("environment.floor.changed", {
		"floor": _get_active_floor(),
		"active_floor": _get_active_floor(),
		"view_mode_index": view_mode,
		"view_mode": _get_view_mode_label(),
	})
	refresh_and_publish(false)

func _on_builder_structure_mutated(event_type: String, payload: Dictionary) -> void:
	_queue_event(event_type, payload)
	environment_event_emitted.emit(event_type, payload)
	_schedule_rebake()

func _schedule_rebake() -> void:
	_pending_rebake = true
	_rebake_timer = _rebake_debounce_sec

func _trigger_nav_rebake(sync_bake: bool) -> void:
	if _nav_region == null or not _nav_region.is_inside_tree():
		refresh_and_publish(false)
		return
	var nav_map := _get_navigation_map()
	var cur_iter := NavigationServer3D.map_get_iteration_id(nav_map) if nav_map.is_valid() else 0
	if _nav_region.is_baking():
		if sync_bake:
			_awaiting_nav_iteration = cur_iter
			return
		_schedule_rebake()
		return
	_awaiting_nav_iteration = cur_iter
	if sync_bake:
		_sync_bake_guard = true
		_nav_region.bake_navigation_mesh(false)
		_sync_bake_guard = false
		var after_iter := NavigationServer3D.map_get_iteration_id(nav_map) if nav_map.is_valid() else 0
		if after_iter > cur_iter:
			_awaiting_nav_iteration = -1
			_complete_nav_bake()
	else:
		_nav_region.bake_navigation_mesh(true)

func _on_nav_bake_finished() -> void:
	if _sync_bake_guard:
		return
	var nav_map := _get_navigation_map()
	var cur_iter := NavigationServer3D.map_get_iteration_id(nav_map) if nav_map.is_valid() else 0
	if _awaiting_nav_iteration >= 0 and cur_iter <= _awaiting_nav_iteration:
		return
	_awaiting_nav_iteration = -1
	_complete_nav_bake()

func _complete_nav_bake() -> void:
	_awaiting_nav_iteration = -1
	_map_ready = true
	_last_baked_at = _now_ms()
	var wall_count := _get_builder_walls().size()
	var stair_count := _get_builder_stairs().size()
	var obj_count := _get_builder_objects().size()
	_queue_event("environment.navigation.updated", {
		"map_ready": _map_ready,
		"last_baked_at": _last_baked_at,
		"active_floor": _get_active_floor(),
		"custom_wall_count": wall_count,
		"custom_stair_count": stair_count,
		"custom_object_count": obj_count,
	})
	environment_event_emitted.emit("environment.navigation.updated", {
		"map_ready": _map_ready,
		"revision": revision + 1,
	})
	var snap := refresh_and_publish(false)
	navigation_rebaked.emit(int(snap.get("revision", revision)), _map_ready)

func _queue_event(event_type: String, payload: Dictionary) -> void:
	_pending_events.append({
		"event_type": event_type,
		"timestamp": _now_ms(),
		"payload": payload.duplicate(true),
	})
	if _pending_events.size() > 64:
		_pending_events.pop_front()

func _flush_to_backend(snap: Dictionary) -> void:
	if _backend_client == null:
		return
	if not _backend_client.has_method("report_environment_update"):
		return
	var can_send: bool = bool(_backend_client.get("is_backend_connected"))
	if not can_send:
		return
	var batch: Array = _pending_events.duplicate(true)
	_pending_events.clear()
	_backend_client.call("report_environment_update", snap, batch)

# ============================================================================
# Typed Snapshot & Semantic Query APIs
# ============================================================================

func get_zone_registry() -> SemanticZoneRegistryScript:
	return _zone_registry


func apply_office_space_config(cfg: Dictionary) -> void:
	var raw_ov: Variant = cfg.get("roomOverrides", cfg.get("room_overrides", []))
	_room_overrides = (raw_ov as Array).duplicate(true) if raw_ov is Array else []
	_sync_zone_registry()
	refresh_and_publish(false)


func _sync_zone_registry() -> void:
	if _zone_registry == null:
		_zone_registry = SemanticZoneRegistryScript.new()
	_zone_registry.rebuild_from_world(_env_root, _builder_world, _room_overrides)


func build_snapshot() -> Dictionary:
	_sync_zone_registry()
	var active_floor := _get_active_floor()
	var view_mode := _get_view_mode_label()
	var void_zones := _get_void_zones()

	var floors: Array = [
		{
			"index": 0,
			"id": "floor_0",
			"name": "Térreo",
			"elevation_m": ESTATE_F1_Y,
			"ceiling_height_m": BuilderConstantsScript.FLOOR_0_CEILING_HEIGHT,
			"active": active_floor == 0,
			"void_zones": [],
		},
		{
			"index": 1,
			"id": "floor_1",
			"name": "2º Pavimento",
			"elevation_m": ESTATE_F2_Y,
			"builder_elevation_m": BuilderConstantsScript.FLOOR_1_ELEVATION,
			"ceiling_height_m": BuilderConstantsScript.FLOOR_1_CEILING_HEIGHT,
			"active": active_floor == 1,
			"void_zones": void_zones,
		},
	]

	var rooms := _collect_rooms()
	var doors := _collect_doors_and_passages()
	var stairs := _collect_stairs_and_connections()
	var objects := _collect_installed_objects()
	var workstations := _collect_workstations(objects)
	var occupancy := _collect_occupancy()

	var rooms_by_floor: Dictionary = {"0": [], "1": []}
	for r in rooms:
		var f_key := str(int(r.get("floor", 0)))
		if not rooms_by_floor.has(f_key):
			rooms_by_floor[f_key] = []
		if bool(r.get("accessible", true)):
			(rooms_by_floor[f_key] as Array).append(str(r.get("id", "")))

	var b_walls := _get_builder_walls()
	var custom_door_count := 0
	for w in b_walls:
		custom_door_count += (w.get("openings", []) as Array).size()

	var nav_map := _get_navigation_map()
	var map_iter := NavigationServer3D.map_get_iteration_id(nav_map) if nav_map.is_valid() else 0
	var nav_ready_now := _map_ready or map_iter > 0

	var snap: Dictionary = {
		"revision": revision,
		"timestamp": _now_ms(),
		"environment_id": environment_id,
		"active_floor": active_floor,
		"view_mode": view_mode,
		"floors": floors,
		"rooms": rooms,
		"doors_and_passages": doors,
		"stairs_and_connections": stairs,
		"installed_objects": objects,
		"workstations": workstations,
		"accessible_areas": {
			"floors": [0, 1],
			"rooms_by_floor": rooms_by_floor,
			"navigation_ready": nav_ready_now,
		},
		"navigation": {
			"map_ready": nav_ready_now,
			"region_count": 1 if _nav_region != null else 0,
			"last_baked_at": _last_baked_at,
			"active_floor": active_floor,
			"view_mode": view_mode,
			"custom_wall_count": b_walls.size(),
			"custom_door_count": custom_door_count,
			"custom_stair_count": _get_builder_stairs().size(),
			"custom_object_count": _get_builder_objects().size(),
		},
		"occupancy": occupancy,
	}
	snap["summary_text"] = _format_compact_summary(snap)
	return snap

func get_room(room_id: String) -> Dictionary:
	var key := room_id.strip_edges().to_lower()
	for r in _collect_rooms():
		if str(r.get("id", "")).to_lower() == key or str(r.get("name", "")).to_lower() == key:
			return r
	return {}

func find_workstation(target_id: String, character_id: String = "") -> Dictionary:
	var objs := _collect_installed_objects()
	var list := _collect_workstations(objs)
	var key := target_id.strip_edges().to_lower()
	if key != "":
		for w in list:
			if (
				str(w.get("id", "")).to_lower() == key or
				str(w.get("object_id", "")).to_lower() == key or
				str(w.get("label", "")).to_lower() == key
			):
				return w
	if character_id != "":
		for w in list:
			if str(w.get("assigned_character_id", "")) == character_id:
				return w
	return {}

func find_object(target_id: String) -> Dictionary:
	var key := target_id.strip_edges().to_lower()
	for o in _collect_installed_objects():
		if (
			str(o.get("id", "")).to_lower() == key or
			str(o.get("asset_id", "")).to_lower() == key or
			str(o.get("name", "")).to_lower() == key
		):
			return o
	return {}

func resolve_action_target(action_type: String, target_id: String, target_floor: int, character_id: String) -> Dictionary:
	if action_type == "go_to_floor":
		var stairs := _collect_stairs_and_connections()
		for st in stairs:
			if bool(st.get("accessible", true)):
				if int(st.get("to_floor", 1)) == target_floor:
					var ep: Dictionary = st.get("end", {})
					return {
						"found": true,
						"floor": target_floor,
						"room_id": EstateBuilderScript.get_room_id_for_position(Vector3(float(ep.get("x", 0.0)), float(ep.get("y", ESTATE_F2_Y)), float(ep.get("z", 0.0)))),
						"position": Vector3(float(ep.get("x", 0.0)), float(ep.get("y", ESTATE_F2_Y)), float(ep.get("z", -12.3))),
						"object_id": "",
						"interaction_kinds": [],
						"occupied_by": "",
						"accessible": true,
					}
				if int(st.get("from_floor", 0)) == target_floor:
					var sp: Dictionary = st.get("start", {})
					return {
						"found": true,
						"floor": target_floor,
						"room_id": "grand_hall",
						"position": Vector3(float(sp.get("x", 0.0)), float(sp.get("y", 0.0)), float(sp.get("z", -4.5))),
						"object_id": "",
						"interaction_kinds": [],
						"occupied_by": "",
						"accessible": true,
					}
		if is_inside_tree():
			for n in get_tree().get_nodes_in_group(NpcPathPlanner.ELEVATOR_GROUP):
				var lift := n as ElevatorSystem
				if lift == null or not lift.get_floor_specs().any(func(f: Dictionary) -> bool: return int(f["storey"]) == target_floor):
					continue
				var landing := NpcPathPlanner.elevator_landing(lift, target_floor)
				return {
					"found": true,
					"floor": target_floor,
					"room_id": EstateBuilderScript.get_room_id_for_position(landing),
					"position": landing,
					"object_id": "",
					"interaction_kinds": [],
					"occupied_by": "",
					"accessible": true,
				}
		return {"found": false, "code": "FLOOR_UNREACHABLE", "reason": "Sem escada acessível para pavimento %d" % target_floor}

	if action_type == "move_to_room":
		var rm := get_room(target_id)
		if rm.is_empty():
			return {"found": false, "code": "TARGET_NOT_FOUND", "reason": "Cômodo não encontrado: %s" % target_id}
		var b: Dictionary = rm.get("bounds", {})
		var c: Dictionary = b.get("center", {})
		return {
			"found": true,
			"floor": int(rm.get("floor", 0)),
			"room_id": str(rm.get("id", target_id)),
			"position": Vector3(float(c.get("x", 0.0)), float(c.get("y", 0.0)), float(c.get("z", 0.0))),
			"object_id": "",
			"interaction_kinds": [],
			"occupied_by": "",
			"accessible": bool(rm.get("accessible", true)),
		}

	if action_type == "use_workstation" or action_type == "return_to_workstation":
		var ws := find_workstation(target_id, character_id)
		if ws.is_empty():
			return {"found": false, "code": "TARGET_NOT_FOUND", "reason": "Estação de trabalho não encontrada: %s" % target_id}
		var wp: Dictionary = ws.get("position", {})
		return {
			"found": true,
			"floor": int(ws.get("floor", 0)),
			"room_id": str(ws.get("room_id", "grand_hall")),
			"position": Vector3(float(wp.get("x", 0.0)), float(wp.get("y", 0.0)), float(wp.get("z", 0.0))),
			"object_id": str(ws.get("object_id", ws.get("id", ""))),
			"interaction_kinds": ["use_workstation"],
			"occupied_by": str(ws.get("occupied_by", "") if ws.get("occupied_by", null) != null else ""),
			"accessible": true,
		}

	# sit_on_object / interact_with_object
	var obj := find_object(target_id)
	if obj.is_empty():
		return {"found": false, "code": "TARGET_NOT_FOUND", "reason": "Objeto não encontrado: %s" % target_id}
	var op: Dictionary = obj.get("position", {})
	return {
		"found": true,
		"floor": int(obj.get("floor", 0)),
		"room_id": str(obj.get("room_id", "grand_hall")),
		"position": Vector3(float(op.get("x", 0.0)), float(op.get("y", 0.0)), float(op.get("z", 0.0))),
		"object_id": str(obj.get("id", "")),
		"interaction_kinds": obj.get("interaction_kinds", []),
		"category": str(obj.get("category", "")),
		"occupied_by": str(obj.get("occupied_by", "") if obj.get("occupied_by", null) != null else ""),
		"accessible": true,
	}

func check_reachability(from_pos: Vector3, to_pos: Vector3, from_floor: int = -1, to_floor: int = -1) -> Dictionary:
	var f0 := from_floor if from_floor >= 0 else EstateBuilderScript.get_floor_index_for_position(from_pos)
	var f1 := to_floor if to_floor >= 0 else EstateBuilderScript.get_floor_index_for_position(to_pos)
	var nav_map := _get_navigation_map()

	if not nav_map.is_valid() or NavigationServer3D.map_get_iteration_id(nav_map) == 0:
		return {
			"reachable": f0 == f1 or not _collect_stairs_and_connections().is_empty(),
			"waypoints": _build_fallback_waypoints(from_pos, to_pos, f0, f1),
			"navmesh_verified": false,
		}

	# Stairs of the estate and the elevator are links of the navigation map.
	var route := NpcPathPlanner.plan(get_tree() if is_inside_tree() else null, nav_map, from_pos, to_pos)
	if not route.is_empty():
		return {"reachable": true, "waypoints": route, "navmesh_verified": true, "reason": ""}

	if f0 == f1:
		var res := _verify_nav_segment(nav_map, from_pos, to_pos)
		if res["ok"]:
			return {
				"reachable": true,
				"waypoints": res["path_points"],
				"navmesh_verified": true,
				"reason": "",
			}
		return {
			"reachable": false,
			"waypoints": [],
			"navmesh_verified": true,
			"reason": res.get("reason", "Caminho obstruído"),
		}

	# Multi-floor: find best staircase connecting f0 <-> f1 and verify BOTH legs via NavigationServer3D
	var stairs := _collect_stairs_and_connections()
	for st in stairs:
		if not bool(st.get("accessible", true)) or not bool(st.get("clear_landing", true)):
			continue
		var s_from := int(st.get("from_floor", 0))
		var s_to := int(st.get("to_floor", 1))
		if not ((s_from == f0 and s_to == f1) or (s_from == f1 and s_to == f0)):
			continue
		var sp_d: Dictionary = st.get("start", {})
		var ep_d: Dictionary = st.get("end", {})
		var wp_start := Vector3(float(sp_d.get("x", 0.0)), float(sp_d.get("y", 0.0)), float(sp_d.get("z", -6.0)))
		var wp_end := Vector3(float(ep_d.get("x", 0.0)), float(ep_d.get("y", ESTATE_F2_Y)), float(ep_d.get("z", -12.3)))
		var enter_pt := wp_start if s_from == f0 else wp_end
		var exit_pt := wp_end if s_from == f0 else wp_start

		# Estate stairs carry their mid point (straight flights of MansionPlan).
		var md: Dictionary = st.get("mid", {})
		var is_estate := str(st.get("source", "")) == "estate" and not md.is_empty()
		var mid_pt := Vector3(float(md.get("x", 0.0)), float(md.get("y", ESTATE_MID_Y)), float(md.get("z", 0.0)))
		var leg1 := _verify_nav_segment(nav_map, from_pos, enter_pt)
		var leg2 := _verify_nav_segment(nav_map, exit_pt, to_pos)
		if leg1["ok"] and leg2["ok"]:
			var wps: Array[Vector3] = []
			for p in leg1["path_points"]:
				wps.append(p)
			if is_estate:
				wps.append(mid_pt)
			wps.append(exit_pt)
			for p in leg2["path_points"]:
				wps.append(p)
			return {
				"reachable": true,
				"waypoints": wps,
				"navmesh_verified": true,
				"stair_id": str(st.get("id", "")),
			}

	return {
		"reachable": false,
		"waypoints": [],
		"navmesh_verified": true,
		"reason": "Caminho bloqueado ou sem conexão transitável até o destino.",
	}

func _verify_nav_segment(nav_map: RID, from_pos: Vector3, to_pos: Vector3) -> Dictionary:
	var p_from := NavigationServer3D.map_get_closest_point(nav_map, from_pos)
	var p_to := NavigationServer3D.map_get_closest_point(nav_map, to_pos)
	var target_snap_err := Vector2(p_to.x - to_pos.x, p_to.z - to_pos.z).length()
	if target_snap_err > 1.75:
		return {"ok": false, "reason": "Destino fora da área navegável (%.2fm)" % target_snap_err}

	var path := NavigationServer3D.map_get_path(nav_map, p_from, p_to, true)
	if path.is_empty():
		return {"ok": false, "reason": "Sem caminho navegável até o destino"}

	var last_pt := path[path.size() - 1]
	var xz_gap := Vector2(last_pt.x - p_to.x, last_pt.z - p_to.z).length()
	var y_gap := absf(last_pt.y - p_to.y)
	if xz_gap > 1.35 or y_gap > 1.2:
		return {"ok": false, "reason": "Caminho obstruído (distância restante %.2fm)" % xz_gap}

	var pts: Array[Vector3] = []
	for pt in path:
		if pts.is_empty() or pts[pts.size() - 1].distance_to(pt) > 0.15:
			pts.append(pt)
	if pts.is_empty():
		pts.append(p_to)
	return {"ok": true, "snapped_target": p_to, "path_points": pts}

func _build_fallback_waypoints(from_pos: Vector3, to_pos: Vector3, f0: int, f1: int) -> Array[Vector3]:
	if f0 == f1:
		return [to_pos]
	var stairs := _collect_stairs_and_connections()
	for st in stairs:
		if not bool(st.get("accessible", true)):
			continue
		var sp_d: Dictionary = st.get("start", {})
		var ep_d: Dictionary = st.get("end", {})
		var s_pt := Vector3(float(sp_d.get("x", 0.0)), float(sp_d.get("y", 0.0)), float(sp_d.get("z", -6.0)))
		var e_pt := Vector3(float(ep_d.get("x", 0.0)), float(ep_d.get("y", ESTATE_F2_Y)), float(ep_d.get("z", -12.3)))
		var md: Dictionary = st.get("mid", {})
		var mids: Array[Vector3] = []
		if not md.is_empty():
			mids.append(Vector3(float(md.get("x", 0.0)), float(md.get("y", ESTATE_MID_Y)), float(md.get("z", 0.0))))
		if f0 == 0 and f1 == 1:
			var up: Array[Vector3] = [s_pt]
			up.append_array(mids)
			up.append_array([e_pt, to_pos])
			return up
		elif f0 == 1 and f1 == 0:
			var down: Array[Vector3] = [e_pt]
			down.append_array(mids)
			down.append_array([s_pt, to_pos])
			return down
	return []

# ============================================================================
# Internal Collectors
# ============================================================================

## Floor index of the snapshot for a MansionPlan storey (térreo 0, 2º andar 1).
static func _plan_floor_y(storey: int) -> float:
	return ESTATE_F1_Y if storey == 0 else ESTATE_F2_Y

## Every room of MansionPlan on the térreo and the 2nd floor, plus the garden and its
## pavilions (VIS-C). Ids and the shape of each entry are unchanged.
static func _plan_room_specs() -> Array[Dictionary]:
	var specs: Array[Dictionary] = []
	for storey in [0, 1]:
		for r in MansionPlan.rooms_on_storey(storey):
			var bnd := MansionPlan.room_bounds(r)
			var c := MansionPlan.room_center(r)
			specs.append(_make_estate_room(str(r[0]), str(r[1]), storey, str(r[3]), bnd.position.x, bnd.end.x, bnd.position.y, bnd.end.y, Vector3(c.x, _plan_floor_y(storey), c.y)))
	var est := MansionPlan.ESTATE_BOUNDS
	specs.append(_make_estate_room("garden", "Jardim & Pátio Externo", 0, "outdoor", est.position.x, est.end.x, est.position.y, est.end.y, Vector3(0.0, 0.0, 22.0 - 3.6)))
	for pv in MansionPlan.PAVILIONS:
		var pr: Rect2 = pv[3]
		var pc := pr.get_center()
		specs.append(_make_estate_room(str(pv[0]), str(pv[1]), 0, str(pv[2]), pr.position.x, pr.end.x, pr.position.y, pr.end.y, Vector3(pc.x, 0.0, pc.y)))
	return specs

const _HUB_F1 := Vector3(0.0, ESTATE_F1_Y, 1.8)
const _HUB_F2 := Vector3(0.0, ESTATE_F2_Y, -4.5)
const _HUB_OFFICE := Vector3(103.0, ESTATE_F1_Y, -5.0)

func _collect_rooms() -> Array:
	if _zone_registry == null:
		_sync_zone_registry()
	var nav_map := _get_navigation_map()
	var can_check_nav := nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0
	var out: Array = []

	for raw_z in _zone_registry.get_zones():
		var z := raw_z as Dictionary
		var r := z.duplicate(true)
		r["source"] = "builder" if str(r.get("source", "estate")) == "builder" else "estate"
		if can_check_nav and r.has("bounds"):
			var rid := str(r.get("id", ""))
			if rid != "grand_hall" and rid != "gallery" and rid != "office_lobby":
				var b: Dictionary = r["bounds"]
				var c: Dictionary = b.get("center", {})
				var center_v := Vector3(float(c.get("x", 0.0)), float(c.get("y", 0.0)), float(c.get("z", 0.0)))
				var rf := int(r.get("floor", 0))
				var hub := _HUB_OFFICE if str(r.get("building_id", "")) == "office_hq" else (_HUB_F1 if rf <= 0 else _HUB_F2)
				var seg0 := _verify_nav_segment(nav_map, hub, center_v)
				if str(r.get("source", "")) == "builder":
					r["accessible"] = bool(r.get("accessible", true)) and bool(seg0["ok"])
				else:
					r["accessible"] = bool(seg0["ok"])
		out.append(r)

	return out

static func _make_estate_room(id: String, rname: String, floor_idx: int, category: String, min_x: float, max_x: float, min_z: float, max_z: float, center: Vector3) -> Dictionary:
	return {
		"id": id,
		"name": rname,
		"floor": floor_idx,
		"category": category,
		"source": "estate",
		"accessible": true,
		"bounds": {
			"min_x": min_x,
			"max_x": max_x,
			"min_z": min_z,
			"max_z": max_z,
			"width_m": max_x - min_x,
			"depth_m": max_z - min_z,
			"center": {"x": center.x, "y": center.y, "z": center.z},
		},
	}

## Doors and passages of MansionPlan (exterior doors connect to "garden" on the
## térreo and "balcony" on the 2nd floor).
static func _plan_door_specs() -> Array:
	var out: Array = []
	var seen: Dictionary = {}
	for d in MansionPlan.DOORS:
		var storey := int(d[0])
		if storey < 0:
			continue
		var pair: Array = d[1]
		var a := str(pair[0])
		var b := str(pair[1])
		if b == "":
			b = "garden" if storey == 0 else "balcony"
		var base_id := "door_%s_%s" % [a, b]
		var n := int(seen.get(base_id, 0))
		seen[base_id] = n + 1
		var did := base_id if n == 0 else "%s_%d" % [base_id, n + 1]
		var kind := str(d[4])
		if kind == "arch":
			kind = "archway"
		var at: Vector2 = d[2]
		var conn: Array[String] = [a, b]
		out.append(_make_estate_door(did, kind, storey, Vector3(at.x, _plan_floor_y(storey), at.y), float(d[3]), float(d[5]), conn))
	return out

func _collect_doors_and_passages() -> Array:
	var out: Array = _plan_door_specs()

	for wd in _get_builder_walls():
		var wall_id := str(wd.get("id", ""))
		var floor_idx := int(wd.get("floor", 0))
		var sa: Array = wd.get("start", [0.0, 0.0, 0.0])
		var ea: Array = wd.get("end", [1.0, 0.0, 0.0])
		var s := Vector3(float(sa[0]), float(sa[1]), float(sa[2]))
		var e := Vector3(float(ea[0]), float(ea[1]), float(ea[2]))
		var diff := e - s
		var length := Vector2(diff.x, diff.z).length()
		var dir := (diff / length) if length > 0.01 else Vector3.RIGHT
		for raw_op in wd.get("openings", []):
			var op := raw_op as Dictionary
			var ox := float(op.get("offset", op.get("offset_x", length * 0.5)))
			var pt := s + dir * ox
			var kind := str(op.get("kind", "door"))
			if kind != "door" and kind != "archway" and kind != "portal" and kind != "window":
				kind = "door"
			var room_id := EstateBuilderScript.get_room_id_for_position(pt)
			out.append({
				"id": str(op.get("id", "%s_op" % wall_id)),
				"wall_id": wall_id,
				"kind": kind,
				"floor": floor_idx,
				"position": {"x": pt.x, "y": pt.y, "z": pt.z},
				"width_m": float(op.get("width", 1.1)),
				"height_m": float(op.get("height", 2.2)),
				"sill_y": float(op.get("sill_y", 0.0)),
				"connected_rooms": [room_id],
				"source": "builder",
			})
	return out

static func _make_estate_door(id: String, kind: String, floor_idx: int, pos: Vector3, w: float, h: float, connected: Array[String]) -> Dictionary:
	return {
		"id": id,
		"kind": kind,
		"floor": floor_idx,
		"position": {"x": pos.x, "y": pos.y, "z": pos.z},
		"width_m": w,
		"height_m": h,
		"sill_y": 0.0,
		"connected_rooms": connected,
		"source": "estate",
	}

## Straight flights of MansionPlan between the térreo and the 2nd floor. `start` is
## the foot (approach point), `end` the top landing, `mid` the middle of the flight.
static func _plan_stair_specs() -> Array:
	var out: Array = []
	for st in MansionPlan.STAIRS:
		if int(st[1]) != 0:
			continue
		var p0: Vector3 = st[2]
		var dir: Vector3 = (st[3] as Vector3).normalized()
		var run := float(st[4])
		var foot := p0 - dir * 0.6
		var top := p0 + dir * (run + 0.7)
		var mid := p0 + dir * (run * 0.5)
		var west := p0.x < 0.0
		out.append({
			"id": "estate_imperial_stair_west" if west else "estate_imperial_stair_east",
			"name": "Escadaria do Salão (%s)" % ("Oeste" if west else "Leste"),
			"from_floor": 0,
			"to_floor": 1,
			"start": {"x": foot.x, "y": ESTATE_F1_Y, "z": foot.z},
			"mid": {"x": mid.x, "y": (ESTATE_F1_Y + ESTATE_F2_Y) * 0.5, "z": mid.z},
			"end": {"x": top.x, "y": ESTATE_F2_Y, "z": top.z},
			"width_m": float(st[5]),
			"clear_landing": true,
			"accessible": true,
			"source": "estate",
		})
	return out

func _collect_stairs_and_connections() -> Array:
	var out: Array = _plan_stair_specs()

	for sd in _get_builder_stairs():
		var sa: Array = sd.get("start", [0.0, 0.0, 0.0])
		var da: Array = sd.get("direction", [0.0, 0.0, -1.0])
		var length := float(sd.get("length", 6.0))
		var s := Vector3(float(sa[0]), BuilderConstantsScript.get_floor_elevation_at(int(sd.get("from_floor", 0)), Vector3(float(sa[0]), 0.0, float(sa[2]))), float(sa[2]))
		var dir := Vector3(float(da[0]), 0.0, float(da[2])).normalized()
		if dir.length_squared() < 0.05:
			dir = Vector3.FORWARD
		var e := Vector3(s.x + dir.x * (length + 0.6), BuilderConstantsScript.FLOOR_1_ELEVATION, s.z + dir.z * (length + 0.6))
		var void_blocked := false
		if _builder_world != null and _builder_world.has_method("is_point_in_void"):
			void_blocked = bool(_builder_world.call("is_point_in_void", e, BuilderConstantsScript.FLOOR_1_INDEX))
		out.append({
			"id": str(sd.get("id", "builder_stair")),
			"name": "Escada Modular",
			"from_floor": int(sd.get("from_floor", 0)),
			"to_floor": int(sd.get("to_floor", 1)),
			"start": {"x": s.x, "y": s.y, "z": s.z},
			"end": {"x": e.x, "y": e.y, "z": e.z},
			"width_m": float(sd.get("width", 1.8)),
			"clear_landing": not void_blocked,
			"accessible": not void_blocked,
			"source": "builder",
		})
	return out

func _collect_installed_objects() -> Array:
	var out: Array = []
	if _env_root != null:
		_scan_estate_interactables(_env_root, out)

	for od in _get_builder_objects():
		var obj_id := str(od.get("id", ""))
		var asset_id := str(od.get("asset_id", ""))
		var meta: Dictionary = od.get("meta", {}) if od.get("meta", {}) is Dictionary else {}
		var category := str(meta.get("category", "custom"))
		var obj_name := str(meta.get("name", asset_id))
		var floor_idx := int(od.get("floor", 0))
		var pa: Array = od.get("position", [0.0, 0.0, 0.0])
		var pos := Vector3(float(pa[0]), float(pa[1]), float(pa[2]))
		var interactions := _infer_builder_interactions(asset_id, category, meta)
		var occupant: Variant = _object_occupancy.get(obj_id, null)
		out.append({
			"id": obj_id,
			"asset_id": asset_id,
			"name": obj_name,
			"category": category,
			"floor": floor_idx,
			"room_id": EstateBuilderScript.get_room_id_for_position(pos),
			"position": {"x": pos.x, "y": pos.y, "z": pos.z},
			"rotation_deg": float(od.get("rotation_deg", 0.0)),
			"interaction_kinds": interactions,
			"occupied_by": occupant,
			"available": occupant == null,
			"source": "builder",
		})
	return out

func _scan_estate_interactables(node: Node, out: Array) -> void:
	for child in node.get_children():
		if _builder_world != null and child == _builder_world:
			continue
		if child is InteractableScript:
			var wi := child as InteractableScript
			var ik := str(wi.interact_kind)
			if ik == "anchor":
				var pos := wi.global_position
				var floor_idx := EstateBuilderScript.get_floor_index_for_position(pos)
				var room_id := EstateBuilderScript.get_room_id_for_position(pos)
				var obj_id := str(wi.name)
				var anim := str(wi.anchor_animation)
				var kinds: Array[String] = ["interact"]
				var category := "estate_anchor"
				if (anim.contains("working") or obj_id.contains("Desk")) and not obj_id.contains("Coffee"):
					kinds = ["use_workstation", "sit", "interact"]
					category = "equipamentos" if (obj_id.contains("Desk") or wi.has_meta("workstation_id")) else "bancadas"
				elif anim.contains("working") or obj_id.contains("Coffee"):
					kinds = ["interact"]
					category = "bancadas"
				elif anim.contains("sleeping"):
					kinds = ["rest", "sit", "interact"]
					category = "camas"
				elif obj_id.contains("Dining") or obj_id.contains("Sofa") or obj_id.contains("Bench") or obj_id.contains("Library"):
					kinds = ["sit", "interact"]
					if obj_id.contains("Library"):
						kinds.append("read")
					category = "assentos"
				elif obj_id.contains("Piano"):
					kinds = ["interact", "play"]
					category = "decoracao"
				var occupant: Variant = _object_occupancy.get(obj_id, null)
				var entry := {
					"id": obj_id,
					"asset_id": obj_id.to_lower(),
					"name": str(wi.title),
					"category": category,
					"floor": floor_idx,
					"room_id": room_id,
					"position": {"x": pos.x, "y": pos.y, "z": pos.z},
					"rotation_deg": 0.0,
					"interaction_kinds": kinds,
					"occupied_by": occupant,
					"available": occupant == null,
					"source": "estate",
				}
				if wi.has_meta("workstation_tier"):
					entry["workstation_tier"] = str(wi.get_meta("workstation_tier"))
				if wi.has_meta("workstation_id"):
					entry["workstation_id"] = str(wi.get_meta("workstation_id"))
				out.append(entry)
		_scan_estate_interactables(child, out)

func _collect_workstations(objects: Array) -> Array:
	var out: Array = []
	var seen_ids: Dictionary = {}
	var reg_ws_by_anchor: Dictionary = {}
	var reg_ws_list: Array[Dictionary] = _zone_registry.get_workstations() if _zone_registry != null else ([] as Array[Dictionary])
	for rws in reg_ws_list:
		var aid_key := str(rws.get("anchor_id", rws.get("id", "")))
		if aid_key != "":
			reg_ws_by_anchor[aid_key] = rws
		reg_ws_by_anchor[str(rws.get("id", ""))] = rws

	for raw in objects:
		var o := raw as Dictionary
		var kinds: Array = o.get("interaction_kinds", [])
		var oid := str(o.get("id", ""))
		var aid := str(o.get("asset_id", ""))
		var is_ws := kinds.has("use_workstation") or oid.contains("TechDesk") or aid.contains("workstation")
		if not is_ws:
			continue
		var assigned: Variant = "hermes" if oid == "Anchor_TechDesk" else null
		var tier := str(o.get("workstation_tier", ""))
		if tier == "":
			if oid == "Anchor_TechDesk":
				tier = "mansion"
			elif oid.contains("ceo"):
				tier = "chief"
			elif oid.contains("mgr"):
				tier = "manager"
			elif oid.contains("qa"):
				tier = "reviewer"
			elif oid.contains("focus"):
				tier = "focus"
			elif oid.contains("reception"):
				tier = "reception"
			else:
				tier = "open_space"

		var rws_match: Dictionary = reg_ws_by_anchor.get(oid, {}) as Dictionary
		var room_id := str(rws_match.get("room_id", o.get("room_id", "grand_hall")))
		var zone_info: Dictionary = _zone_registry.get_zone(room_id) if _zone_registry != null else {}
		var bld_id := str(rws_match.get("building_id", zone_info.get("building_id", "office_hq" if room_id.begins_with("office_") else "mansion")))
		var zt := str(rws_match.get("zone_type", zone_info.get("zone_type", "open_office")))
		var ch := str(rws_match.get("owner_channel_id", zone_info.get("owner_channel_id", "")))

		seen_ids[oid] = true
		if not rws_match.is_empty():
			seen_ids[str(rws_match.get("id", oid))] = true

		out.append({
			"id": oid,
			"object_id": oid,
			"label": str(o.get("name", oid)),
			"room_id": room_id,
			"floor": int(o.get("floor", 0)),
			"position": o["position"],
			"interaction_kind": "use_workstation",
			"tier": tier,
			"building_id": bld_id,
			"zone_type": zt,
			"owner_channel_id": ch,
			"occupied_by": o.get("occupied_by", null),
			"available": bool(o.get("available", true)),
			"assigned_character_id": assigned,
		})

	for rws in reg_ws_list:
		var rid_ws := str(rws.get("id", ""))
		var aid_ws := str(rws.get("anchor_id", rid_ws))
		if rid_ws == "" or seen_ids.has(rid_ws) or seen_ids.has(aid_ws):
			continue
		seen_ids[rid_ws] = true
		var occ: Variant = _object_occupancy.get(rid_ws, null)
		out.append({
			"id": rid_ws,
			"object_id": rid_ws,
			"label": str(rws.get("label", rid_ws)),
			"room_id": str(rws.get("room_id", "")),
			"floor": int(rws.get("floor", 0)),
			"position": rws.get("position", {"x": 0.0, "y": 0.0, "z": 0.0}),
			"interaction_kind": "use_workstation",
			"tier": str(rws.get("tier", "open_space")),
			"building_id": str(rws.get("building_id", "mansion")),
			"zone_type": str(rws.get("zone_type", "open_office")),
			"owner_channel_id": str(rws.get("owner_channel_id", "")),
			"occupied_by": occ,
			"available": occ == null,
			"assigned_character_id": rws.get("assigned_character_id", null),
		})

	return out

func _collect_occupancy() -> Array:
	var out: Array = []
	for eid in _actors.keys():
		var info := _actors[eid] as Dictionary
		var node := info.get("node") as Node3D
		if node == null or not is_instance_valid(node):
			continue
		var pos := node.global_position
		var kind := str(info.get("kind", "agent"))
		var op_status := ""
		if node.has_method("get"):
			var raw_op: Variant = node.get("operational_status")
			if raw_op != null:
				op_status = str(raw_op)
		var entry := {
			"entity_id": str(eid),
			"kind": kind,
			"floor": EstateBuilderScript.get_floor_index_for_position(pos),
			"room_id": EstateBuilderScript.get_room_id_for_position(pos),
			"position": {"x": pos.x, "y": pos.y, "z": pos.z},
			"anchor_id": _entity_anchors.get(str(eid), null),
		}
		if op_status != "":
			entry["operational_status"] = op_status
		out.append(entry)
	return out

func _infer_builder_interactions(asset_id: String, category: String, meta: Dictionary) -> Array[String]:
	if meta.has("interactions") and meta["interactions"] is Array:
		var res: Array[String] = []
		for k in meta["interactions"]:
			res.append(str(k))
		if not res.is_empty():
			return res
	if category == "assentos":
		return ["sit", "interact"]
	if asset_id.contains("workstation") or asset_id.contains("computer") or asset_id.contains("office_desk"):
		return ["use_workstation", "sit", "interact"]
	if category == "camas":
		return ["rest", "sit", "interact"]
	if asset_id.contains("bookshelf"):
		return ["read", "interact"]
	return ["interact"]

func _get_active_floor() -> int:
	if _floor_manager != null and _floor_manager.has_method("get"):
		var f: Variant = _floor_manager.get("active_floor")
		if f != null:
			return int(f)
	return 0

func _get_view_mode_label() -> String:
	if _floor_manager != null and _floor_manager.has_method("get_view_mode_label"):
		return str(_floor_manager.call("get_view_mode_label"))
	return "Térreo"

func _get_builder_walls() -> Array:
	if _builder_world != null and _builder_world.has_method("get_all_walls"):
		return _builder_world.call("get_all_walls", -1)
	return []

func _get_builder_stairs() -> Array:
	if _builder_world != null and _builder_world.has_method("get_all_stairs"):
		return _builder_world.call("get_all_stairs")
	return []

func _get_builder_objects() -> Array:
	if _builder_world != null and _builder_world.has_method("get_all_objects"):
		return _builder_world.call("get_all_objects")
	return []

func _get_void_zones() -> Array:
	if _builder_world != null and _builder_world.has_method("get_void_zones_array"):
		return _builder_world.call("get_void_zones_array")
	return []

func _get_navigation_map() -> RID:
	if _nav_region != null and _nav_region.is_inside_tree():
		return _nav_region.get_world_3d().navigation_map
	return RID()

func _format_compact_summary(snap: Dictionary) -> String:
	var rooms: Array = snap.get("rooms", [])
	var r_strs: Array[String] = []
	for raw_r in rooms:
		var r := raw_r as Dictionary
		var b: Dictionary = r.get("bounds", {})
		r_strs.append("%s[p%d,%.1fx%.1fm,%s]" % [
			str(r.get("id", "")),
			int(r.get("floor", 0)),
			float(b.get("width_m", 0.0)),
			float(b.get("depth_m", 0.0)),
			"ok" if bool(r.get("accessible", true)) else "bloqueado",
		])
	var ws_list: Array = snap.get("workstations", [])
	var ws_strs: Array[String] = []
	for raw_w in ws_list:
		var w := raw_w as Dictionary
		var occ: Variant = w.get("occupied_by", null)
		ws_strs.append("%s(%s,%s)" % [
			str(w.get("id", "")),
			str(w.get("room_id", "")),
			"livre" if occ == null else "ocupado:%s" % str(occ),
		])
	var occ_list: Array = snap.get("occupancy", [])
	var occ_strs: Array[String] = []
	for raw_o in occ_list:
		var o := raw_o as Dictionary
		occ_strs.append("%s@%s(p%d)" % [str(o.get("entity_id", "")), str(o.get("room_id", "")), int(o.get("floor", 0))])
	return "Ambiente %s rev=%d | Cômodos(%d): %s | Estações: %s | Ocupação: %s" % [
		environment_id,
		revision,
		rooms.size(),
		", ".join(r_strs),
		", ".join(ws_strs),
		", ".join(occ_strs),
	]

func _now_ms() -> int:
	return int(round(Time.get_unix_time_from_system() * 1000.0))
