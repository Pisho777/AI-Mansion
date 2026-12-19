class_name NpcPathPlanner
extends RefCounted

## Route planning shared by every walking NPC (NPC-NAV-01).
##
## The estate navigation mesh covers floors only. Storeys are joined here by the stair
## flights of MansionPlan and by the elevator, comparing the real walking distance of each
## option (the engine's own search over links does not return the shortest one). The flights
## are NavigationLink3D as well, for agents that use a plain NavigationAgent3D.
## A route is a plain list of points. A long vertical segment is a stair (the ends are far
## apart in XZ) or an elevator ride (same XZ), so callers need no extra metadata.

## Floors and stair links: what a plain NavigationAgent3D / map_get_path uses.
const LAYER_DEFAULT := 1
## Floors only, so that a query can leave the stairs out.
const LAYER_FLOOR := 4

const ELEVATOR_GROUP := "elevators"
## Waiting for the cabin costs about as much as walking this many metres.
const ELEVATOR_COST := 12.0
## Extra metres for a flight that is already full of people.
const STAIR_CROWD_COST := 14.0
const LANDING_DIST := 2.6 # shaft centre -> call point on the landing
const STAIR_CROWD := 5
const ELEVATOR_CROWD := 5
## Headroom needed under a flight; the floor below a lower part is carved out.
const UNDER_STAIR_HEADROOM := 1.6
const BODY_RADIUS := 0.26


# ---------------------------------------------------------------- stairs

static func stair_info(st: Array) -> Dictionary:
	var start: Vector3 = st[2]
	var dir: Vector3 = (st[3] as Vector3).normalized()
	var run := float(st[4])
	var width := float(st[5])
	var wide := width >= 2.0
	var base := Vector3(start.x, WorldLevels.storey_elevation(int(st[1])), start.z)
	return {
		"name": str(st[0]),
		"base": base,
		"dir": dir,
		"run": run,
		"width": width,
		"foot": base - dir * (0.6 if wide else 0.4),
		"top": base + dir * (run + (0.7 if wide else 0.5)) + Vector3(0.0, WorldLevels.STOREY_HEIGHT, 0.0),
		# Keep-right lane, so people going up and down pass each other.
		"lane": 0.55 if wide else 0.27,
	}


static func stairs() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for st in MansionPlan.STAIRS:
		out.append(stair_info(st))
	return out


## The flight somebody is standing on ({} when on a floor).
static func stair_at(pos: Vector3) -> Dictionary:
	for s in stairs():
		var rel: Vector3 = pos - (s["base"] as Vector3)
		var dir: Vector3 = s["dir"]
		var along := rel.dot(dir)
		var side := absf(rel.dot(dir.cross(Vector3.UP)))
		var run := float(s["run"])
		if along < 0.1 or along > run - 0.05 or side > float(s["width"]) * 0.5:
			continue
		if absf(rel.y - along / run * WorldLevels.STOREY_HEIGHT) <= 0.6:
			return s
	return {}


static func is_stair_segment(a: Vector3, b: Vector3) -> bool:
	return absf(a.y - b.y) > 1.5 and Vector2(a.x - b.x, a.z - b.z).length() > 1.5


static func is_elevator_segment(a: Vector3, b: Vector3) -> bool:
	return absf(a.y - b.y) > 1.5 and Vector2(a.x - b.x, a.z - b.z).length() <= 1.5


# ---------------------------------------------------------------- world set-up

## Adds the stair links and carves the floor under the flights. `region` bakes floors only:
## the ramps themselves are moved out of it by MansionEnvironmentBuilder.
static func build_stair_links(root: Node3D, region: NavigationRegion3D) -> void:
	region.navigation_layers = LAYER_DEFAULT | LAYER_FLOOR
	for s in stairs():
		root.add_child(_link("NavLink_%s" % s["name"], s["foot"], s["top"], LAYER_DEFAULT))
		var dir: Vector3 = s["dir"]
		var side := dir.cross(Vector3.UP) * (float(s["width"]) * 0.5 + 0.12 + BODY_RADIUS)
		var low_run := UNDER_STAIR_HEADROOM / WorldLevels.STOREY_HEIGHT * float(s["run"])
		var far := dir * (low_run + BODY_RADIUS)
		var base: Vector3 = s["base"]
		var obstacle := NavigationObstacle3D.new()
		obstacle.name = "UnderStair_%s" % s["name"]
		obstacle.avoidance_enabled = false
		obstacle.affect_navigation_mesh = true
		obstacle.carve_navigation_mesh = true
		obstacle.height = 1.2
		obstacle.vertices = PackedVector3Array([side, side + far, -side + far, -side])
		obstacle.position = base - Vector3(0.0, 0.3, 0.0)
		region.add_child(obstacle)


static func _link(link_name: String, a: Vector3, b: Vector3, layers: int) -> NavigationLink3D:
	var link := NavigationLink3D.new()
	link.name = link_name
	link.start_position = a
	link.end_position = b
	link.bidirectional = true
	link.navigation_layers = layers
	return link


static func elevator_landing(elevator: ElevatorSystem, storey: int) -> Vector3:
	var c := elevator.shaft_center_xz
	return Vector3(c.x, elevator.get_floor_elevation(storey), c.y) + elevator.door_dir * LANDING_DIST


## Elevator whose shaft serves this landing point.
static func elevator_near(tree: SceneTree, pos: Vector3) -> ElevatorSystem:
	if tree == null:
		return null
	for n in tree.get_nodes_in_group(ELEVATOR_GROUP):
		var e := n as ElevatorSystem
		if e != null and Vector2(pos.x, pos.z).distance_to(e.shaft_center_xz) <= LANDING_DIST + 1.5:
			return e
	return null


static func elevator_containing(tree: SceneTree, pos: Vector3) -> ElevatorSystem:
	if tree == null:
		return null
	for n in tree.get_nodes_in_group(ELEVATOR_GROUP):
		var e := n as ElevatorSystem
		if e == null:
			continue
		var d := Vector2(pos.x, pos.z) - e.shaft_center_xz
		if maxf(absf(d.x), absf(d.y)) <= ElevatorSystem.SHAFT_HALF:
			return e
	return null


# ---------------------------------------------------------------- queries

## Points to walk from `from_pos` to `to_pos`, or [] when there is no complete route.
static func plan(tree: SceneTree, nav_map: RID, from_pos: Vector3, to_pos: Vector3, allow_elevator: bool = true) -> Array[Vector3]:
	var best: Array[Vector3] = []
	if not nav_map.is_valid() or NavigationServer3D.map_get_iteration_id(nav_map) == 0:
		return best
	# From the water the way on land starts at the top of the pool stairs (PoolVisit gets there).
	var in_pool := PoolStructure.pool_at(tree, from_pos)
	if in_pool != null and from_pos.y < in_pool.rim_y() and not in_pool.stair_ways().is_empty():
		from_pos = in_pool.stair_ways()[0]["dry"]
	var p_to := NavigationServer3D.map_get_closest_point(nav_map, to_pos)
	if Vector2(p_to.x - to_pos.x, p_to.z - to_pos.z).length() > 1.75 or absf(p_to.y - to_pos.y) > 1.25:
		return best

	# Half-way up a flight the nearest floor may be behind the handrail: leave by either end.
	var starts: Array[Vector3] = []
	var on_stair := stair_at(from_pos)
	var cabin: ElevatorSystem = elevator_containing(tree, from_pos) if on_stair.is_empty() else null
	if not on_stair.is_empty():
		starts.append(on_stair["foot"])
		starts.append(on_stair["top"])
	elif cabin != null:
		starts.append(elevator_landing(cabin, cabin.current_storey))
	else:
		starts.append(from_pos)
	var detour := not on_stair.is_empty() or cabin != null

	var best_len := INF
	for s in starts:
		var leg := _route(tree, nav_map, s, p_to, allow_elevator)
		if leg.is_empty():
			continue
		if detour:
			leg.push_front(s)
		var l := route_length(from_pos, leg)
		if l < best_len:
			best_len = l
			best = leg
	if best.is_empty():
		return best

	# Finish on the exact spot only when already beside it (never off the mesh).
	var last := best[best.size() - 1]
	if Vector2(last.x - to_pos.x, last.z - to_pos.z).length() <= 0.15 and absf(last.y - to_pos.y) <= 0.45:
		best[best.size() - 1] = Vector3(to_pos.x, last.y, to_pos.z)
	_apply_lanes(best)
	return best


## `p_to` must already be on the mesh. The search runs from the destination: when there is no
## route it is usually the destination that is closed in, and a small room is soon exhausted.
static func _query(nav_map: RID, from_pos: Vector3, p_to: Vector3, layers: int) -> Array[Vector3]:
	var pts: Array[Vector3] = []
	var p_from := NavigationServer3D.map_get_closest_point(nav_map, from_pos)
	var path := NavigationServer3D.map_get_path(nav_map, p_to, p_from, true, layers)
	if path.is_empty():
		return pts
	var last := path[path.size() - 1]
	# The engine answers an unreachable target with the nearest point it can get to, which may
	# be the other side of a wall.
	if Vector2(last.x - p_from.x, last.z - p_from.z).length() > 0.3 or absf(last.y - p_from.y) > 0.9:
		return pts
	path.reverse()
	for p in path:
		if pts.is_empty() or pts[pts.size() - 1].distance_to(p) > 0.15:
			pts.append(p)
	return pts


static func route_length(from_pos: Vector3, pts: Array[Vector3]) -> float:
	var total := 0.0
	var prev := from_pos
	for p in pts:
		total += prev.distance_to(p)
		prev = p
	return total


static func storey_of(pos: Vector3) -> int:
	return clampi(WorldLevels.storey_for_height(pos.y), -1, 1) if WorldLevels.is_inside_building(pos) else 0


## Storey changes available from `from_storey` towards `to_storey`: {enter, leave, cost}.
static func _connections(tree: SceneTree, from_storey: int, to_storey: int, allow_elevator: bool) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	var step := signi(to_storey - from_storey)
	var lower := mini(from_storey, from_storey + step)
	for st in MansionPlan.STAIRS:
		if int(st[1]) != lower:
			continue
		var s := stair_info(st)
		var cost := float(s["run"]) + WorldLevels.STOREY_HEIGHT * 0.5
		if stair_users(tree, str(s["name"])) >= STAIR_CROWD:
			cost += STAIR_CROWD_COST
		out.append({
			"enter": s["foot"] if step > 0 else s["top"],
			"leave": s["top"] if step > 0 else s["foot"],
			"cost": cost,
			"storey": from_storey + step,
		})
	if allow_elevator and tree != null:
		for n in tree.get_nodes_in_group(ELEVATOR_GROUP):
			var e := n as ElevatorSystem
			if e == null or e.npc_queue_size() >= ELEVATOR_CROWD:
				continue
			if not e.has_storey(from_storey) or not e.has_storey(to_storey):
				continue
			out.append({
				"enter": elevator_landing(e, from_storey),
				"leave": elevator_landing(e, to_storey),
				"cost": ELEVATOR_COST + 3.0 * float(e.npc_queue_size()),
				"storey": to_storey,
			})
	return out


## Shortest route over floors, stairs and elevator. Options are tried from the most
## promising and dropped once the straight-line distance alone is worse than the best found.
static func _route(tree: SceneTree, nav_map: RID, from_pos: Vector3, p_to: Vector3, allow_elevator: bool) -> Array[Vector3]:
	var s0 := storey_of(from_pos)
	var s1 := storey_of(p_to)
	if s0 == s1:
		var flat := _query(nav_map, from_pos, p_to, LAYER_FLOOR)
		# Some rooms only connect through another storey.
		return flat if not flat.is_empty() else _query(nav_map, from_pos, p_to, LAYER_DEFAULT)

	var options := _connections(tree, s0, s1, allow_elevator)
	options = options.filter(func(o: Dictionary) -> bool: return _landing(nav_map, o["enter"]).is_finite() and _landing(nav_map, o["leave"]).is_finite())
	for o in options:
		o["bound"] = from_pos.distance_to(o["enter"]) + float(o["cost"]) + (o["leave"] as Vector3).distance_to(p_to)
	options.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return float(a["bound"]) < float(b["bound"]))
	var best: Array[Vector3] = []
	var best_len := INF
	for o in options:
		if float(o["bound"]) >= best_len:
			break
		var leg1 := _query(nav_map, from_pos, _landing(nav_map, o["enter"]), LAYER_FLOOR)
		if leg1.is_empty():
			continue
		if route_length(from_pos, leg1) + float(o["cost"]) + (o["leave"] as Vector3).distance_to(p_to) >= best_len:
			continue
		var leg2 := _route(tree, nav_map, o["leave"], p_to, allow_elevator and int(o["storey"]) == s1)
		if leg2.is_empty():
			continue
		var l := route_length(from_pos, leg1) + float(o["cost"]) + route_length(o["leave"], leg2)
		if l >= best_len:
			continue
		best_len = l
		best = leg1
		_append(best, o["enter"])
		_append(best, o["leave"])
		for p in leg2:
			_append(best, p)
	return best if not best.is_empty() else _query(nav_map, from_pos, p_to, LAYER_DEFAULT)


static var _landings: Dictionary = {}
static var _landings_key: Array = []


## Mesh point of a stair or elevator landing, cached until the map changes. INF for a landing
## with no walkable floor of its own: the nearest one may be behind a wall.
static func _landing(nav_map: RID, p: Vector3) -> Vector3:
	var key := [nav_map, NavigationServer3D.map_get_iteration_id(nav_map)]
	if key != _landings_key:
		_landings_key = key
		_landings.clear()
	if not _landings.has(p):
		var q := NavigationServer3D.map_get_closest_point(nav_map, p)
		var ok := Vector2(q.x - p.x, q.z - p.z).length() <= 0.35 and absf(q.y - p.y) <= 0.6
		_landings[p] = q if ok else Vector3.INF
	return _landings[p]


## The connection's own point wins over a mesh point beside it.
static func _append(pts: Array[Vector3], p: Vector3) -> void:
	if not pts.is_empty() and absf(pts[pts.size() - 1].y - p.y) < 0.6 and Vector2(pts[pts.size() - 1].x - p.x, pts[pts.size() - 1].z - p.z).length() < 0.3:
		if pts.size() < 2 or absf(pts[pts.size() - 2].y - p.y) < 1.5:
			pts[pts.size() - 1] = p
		return
	pts.append(p)


static func stair_users(tree: SceneTree, stair_name: String) -> int:
	if tree == null:
		return 0
	var users := 0
	for a in NpcMover.actors(tree):
		if str(stair_at(a["pos"]).get("name", "")) == stair_name:
			users += 1
	return users


## Shifts each stair crossing to the right-hand side of the flight.
static func _apply_lanes(pts: Array[Vector3]) -> void:
	for i in range(1, pts.size()):
		var a := pts[i - 1]
		var b := pts[i]
		if not is_stair_segment(a, b):
			continue
		var s := stair_at((a + b) * 0.5)
		if s.is_empty():
			continue
		var going_up := b.y > a.y
		var enter: Vector3 = s["foot"] if going_up else s["top"]
		var leave: Vector3 = s["top"] if going_up else s["foot"]
		var dir := Vector3(leave.x - enter.x, 0.0, leave.z - enter.z).normalized()
		var right := dir.cross(Vector3.UP) * float(s["lane"])
		pts[i - 1] = enter + right
		pts[i] = leave + right
