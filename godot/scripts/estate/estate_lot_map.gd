class_name EstateLotMap
extends RefCounted

## Logical lot grid of the main AI MANSION map (GODOT-LOTS-A).
## Pure data + rules: no nodes. EstateLotWorld renders it.
##
## Grid contract (docs/Planejamento/Contrato-Espacial-Lotes.md):
##   1 unit = 1 m, lot = 12 x 12 m, corner of lot (0,0) at X = -18, Z = -18.
##   Every lot edge lies on the 0.5 m structural grid shared with the Builder.

signal lot_unlocked(lot_id: String)

const SCHEMA_VERSION: int = 1
const DEFAULT_SAVE_PATH := "user://estate_lots.json"

const LOT_SIZE: float = 12.0
const GRID_ORIGIN := Vector2(-18.0, -18.0)
## Inclusive grid ranges of the whole city map: 15 x 11 = 165 lots (180 x 132 m).
const MAP_MIN := Vector2i(-4, -3)
const MAP_MAX := Vector2i(10, 7)
## Inclusive grid ranges of the initial city campus (Mansion + Alameda + Office HQ + Avenida Sul):
## 9 x 6 = 54 lots (X -30..78, Z -30..42).
const CORE_MIN := Vector2i(-1, -1)
const CORE_MAX := Vector2i(7, 4)

const CARDINAL_SIDES := {
	"north": Vector2i(0, -1),
	"south": Vector2i(0, 1),
	"east": Vector2i(1, 0),
	"west": Vector2i(-1, 0),
}

## The lot map the running game uses. The Builder validators read it through the static
## helpers below; when it is null (unit tests of other systems) everything is buildable.
static var active: EstateLotMap = null

var lots: Dictionary = {}  # id -> EstateLot
var _by_coords: Dictionary = {}  # Vector2i -> EstateLot
var _obstacles: Dictionary = {}  # id -> {"rect": Rect2, "reason": String}
var custom_blocker_check: Callable = Callable()
## On the main map only these places can be built on (WORLD-MAP-01); empty = unlocked lots.
var build_area: Array[Rect2] = []
## Vector2 -> bool: ground outside build_area where people may still go.
var reachable_check: Callable = Callable()


func setup_default() -> void:
	lots.clear()
	_by_coords.clear()
	_obstacles.clear()
	for j in range(MAP_MIN.y, MAP_MAX.y + 1):
		for i in range(MAP_MIN.x, MAP_MAX.x + 1):
			var c := Vector2i(i, j)
			var lot := EstateLot.new(
				EstateLot.make_id(c),
				_default_name(c),
				c,
				lot_rect(c),
				_is_core(c),
				_default_environment(c),
				1000 + (j - MAP_MIN.y) * 37 + (i - MAP_MIN.x)
			)
			lot.is_core = _is_core(c)
			lot.surface = lot.environment_type
			lot.requirements.append({"type": "adjacent_unlocked"})
			# Proposed initial economy: free while the wallet has no lot purchase.
			lot.cost_credits = 0
			lots[lot.id] = lot
			_by_coords[c] = lot
	_rebuild_connections()


# ------------------------------------------------------------------------------
# Grid / coordinates
# ------------------------------------------------------------------------------

static func lot_rect(c: Vector2i) -> Rect2:
	return Rect2(GRID_ORIGIN + Vector2(c) * LOT_SIZE, Vector2(LOT_SIZE, LOT_SIZE))


static func coords_for_position(x: float, z: float) -> Vector2i:
	return Vector2i(
		int(floorf((x - GRID_ORIGIN.x) / LOT_SIZE)),
		int(floorf((z - GRID_ORIGIN.y) / LOT_SIZE))
	)


static func _is_core(c: Vector2i) -> bool:
	return c.x >= CORE_MIN.x and c.x <= CORE_MAX.x and c.y >= CORE_MIN.y and c.y <= CORE_MAX.y


static func _default_environment(c: Vector2i) -> String:
	if _is_core(c):
		if c.y == 4:
			return "city_avenue"
		if c.x == 4:
			return "alameda_central"
		if c.x >= 5:
			return "office_hq"
		return "estate_core"
	if c.y < CORE_MIN.y:
		return "north_grove"
	if c.y > CORE_MAX.y:
		return "south_meadow"
	return "west_orchard" if c.x < CORE_MIN.x else "east_fields"


static func _default_name(c: Vector2i) -> String:
	if _is_core(c):
		if c.y == 4:
			return "Avenida Principal"
		if c.x == 4:
			return "Alameda Central"
		if c.x >= 5:
			return "Sede Corporativa (Escritório HQ)"
		return "Propriedade da Mansão"
	var names := {
		"north_grove": "Bosque Norte",
		"south_meadow": "Campina Sul",
		"west_orchard": "Pomar Oeste",
		"east_fields": "Campos Leste",
	}
	return "%s (%d, %d)" % [str(names.get(_default_environment(c), "Lote")), c.x, c.y]


func get_lot(lot_id: String) -> EstateLot:
	return lots.get(lot_id, null) as EstateLot


func get_lot_by_coords(c: Vector2i) -> EstateLot:
	return _by_coords.get(c, null) as EstateLot


func get_lot_at(x: float, z: float) -> EstateLot:
	return get_lot_by_coords(coords_for_position(x, z))


# ------------------------------------------------------------------------------
# State
# ------------------------------------------------------------------------------

func get_state(lot: EstateLot) -> int:
	if lot == null:
		return EstateLot.State.LOCKED
	if lot.unlocked:
		return EstateLot.State.UNLOCKED
	if not _has_unlocked_neighbor(lot.grid_coords):
		return EstateLot.State.LOCKED
	if not get_block_reason(lot).is_empty():
		return EstateLot.State.LOCKED
	return EstateLot.State.AVAILABLE


func register_obstacle(id: String, rect: Rect2, reason: String = "Obstáculo bloqueia a expansão deste lado.") -> void:
	_obstacles[id] = {"rect": rect, "reason": reason}


func unregister_obstacle(id: String) -> void:
	_obstacles.erase(id)


func clear_obstacles() -> void:
	_obstacles.clear()


static func _shared_border_strip(bounds: Rect2, neighbor_delta: Vector2i) -> Rect2:
	if neighbor_delta == Vector2i(0, -1):
		return Rect2(bounds.position.x + 0.1, bounds.position.y - 0.5, bounds.size.x - 0.2, 1.0)
	if neighbor_delta == Vector2i(0, 1):
		return Rect2(bounds.position.x + 0.1, bounds.end.y - 0.5, bounds.size.x - 0.2, 1.0)
	if neighbor_delta == Vector2i(-1, 0):
		return Rect2(bounds.position.x - 0.5, bounds.position.y + 0.1, 1.0, bounds.size.y - 0.2)
	return Rect2(bounds.end.x - 0.5, bounds.position.y + 0.1, 1.0, bounds.size.y - 0.2)


func get_block_reason(lot: EstateLot) -> String:
	if lot == null:
		return "Lote não encontrado."
	var inner := lot.world_bounds.grow(-0.01)
	for obs_v in _obstacles.values():
		var obs := obs_v as Dictionary
		var obs_rect: Rect2 = obs["rect"]
		if obs_rect.intersects(inner):
			return str(obs.get("reason", "Obstáculo ocupa a área do lote."))

	var unlocked_neighbors := 0
	var first_border_reason := ""
	var open_border := false
	for side_name in CARDINAL_SIDES.keys():
		var delta: Vector2i = CARDINAL_SIDES[side_name]
		if not is_coords_unlocked(lot.grid_coords + delta):
			continue
		unlocked_neighbors += 1
		var strip := _shared_border_strip(lot.world_bounds, delta)
		var border_reason := ""
		for obs_v in _obstacles.values():
			var obs := obs_v as Dictionary
			var obs_rect: Rect2 = obs["rect"]
			if obs_rect.intersects(strip):
				border_reason = str(obs.get("reason", "Obstáculo bloqueia a borda de transição."))
				break
		if border_reason.is_empty():
			open_border = true
		elif first_border_reason.is_empty():
			first_border_reason = border_reason
	if unlocked_neighbors > 0 and not open_border and not first_border_reason.is_empty():
		return first_border_reason

	if custom_blocker_check.is_valid():
		var custom_reason := str(custom_blocker_check.call(lot))
		if not custom_reason.is_empty():
			return custom_reason
	return ""


## Evaluates each cardinal side ("north", "south", "east", "west") around `coords` independently.
func evaluate_expansion_sides(coords: Vector2i) -> Dictionary:
	var origin_lot := get_lot_by_coords(coords)
	var out := {}
	for side_name in ["north", "south", "east", "west"]:
		var delta: Vector2i = CARDINAL_SIDES[side_name]
		var nc: Vector2i = coords + delta
		var nlot := get_lot_by_coords(nc)
		if nlot == null:
			out[side_name] = {
				"side": side_name,
				"coords": nc,
				"lot_id": "",
				"in_bounds": false,
				"state": EstateLot.State.LOCKED,
				"state_name": "out_of_bounds",
				"unlocked": false,
				"available": false,
				"blocked": true,
				"reason": "Fora dos limites do mapa.",
				"connected": false,
			}
			continue
		var reason := "" if nlot.unlocked else get_block_reason(nlot)
		var st := get_state(nlot)
		var connected := origin_lot != null and origin_lot.unlocked and nlot.unlocked and origin_lot.connections.has(nlot.id)
		out[side_name] = {
			"side": side_name,
			"coords": nc,
			"lot_id": nlot.id,
			"in_bounds": true,
			"state": st,
			"state_name": get_state_name(nlot),
			"unlocked": nlot.unlocked,
			"available": st == EstateLot.State.AVAILABLE,
			"blocked": not nlot.unlocked and not reason.is_empty(),
			"reason": reason,
			"connected": connected,
		}
	return out


## Evaluates all 4 cardinal expansion sides across the entire unlocked boundary.
func evaluate_all_expansion_sides() -> Dictionary:
	var out := {
		"north": [],
		"south": [],
		"east": [],
		"west": [],
	}
	var ids := lots.keys()
	ids.sort()
	for id in ids:
		var lot := lots[id] as EstateLot
		if not lot.unlocked:
			continue
		var sides := evaluate_expansion_sides(lot.grid_coords)
		for side_name in ["north", "south", "east", "west"]:
			var entry: Dictionary = (sides[side_name] as Dictionary).duplicate()
			if not bool(entry["in_bounds"]) or bool(entry["unlocked"]):
				continue
			entry["from_lot_id"] = lot.id
			(out[side_name] as Array).append(entry)
	return out


func get_state_name(lot: EstateLot) -> String:
	match get_state(lot):
		EstateLot.State.UNLOCKED:
			return "unlocked"
		EstateLot.State.AVAILABLE:
			return "available"
	return "locked"


func get_lots_in_state(state: int) -> Array[EstateLot]:
	var out: Array[EstateLot] = []
	for lot_v in lots.values():
		var lot := lot_v as EstateLot
		if get_state(lot) == state:
			out.append(lot)
	out.sort_custom(func(a: EstateLot, b: EstateLot) -> bool: return a.id < b.id)
	return out


func is_coords_unlocked(c: Vector2i) -> bool:
	var lot := get_lot_by_coords(c)
	return lot != null and lot.unlocked


func is_point_unlocked(x: float, z: float) -> bool:
	return is_coords_unlocked(coords_for_position(x, z))


## True when the whole XZ rectangle lies in unlocked lots (edges shared by two unlocked
## lots are fine). Used by the Builder for footprints and wall segments.
func is_rect_unlocked(rect: Rect2) -> bool:
	var eps := 0.001
	var c0 := coords_for_position(rect.position.x + eps, rect.position.y + eps)
	var c1 := coords_for_position(maxf(rect.end.x - eps, rect.position.x + eps), maxf(rect.end.y - eps, rect.position.y + eps))
	for j in range(c0.y, c1.y + 1):
		for i in range(c0.x, c1.x + 1):
			if not is_coords_unlocked(Vector2i(i, j)):
				return false
	return true


func _has_unlocked_neighbor(c: Vector2i) -> bool:
	for d in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
		if is_coords_unlocked(c + d):
			return true
	return false


func count_unlocked() -> int:
	var n := 0
	for lot_v in lots.values():
		if (lot_v as EstateLot).unlocked:
			n += 1
	return n


## Bounding rectangle of every unlocked lot (camera limits, overview framing).
func get_unlocked_bounds() -> Rect2:
	var out := Rect2()
	var first := true
	for lot_v in lots.values():
		var lot := lot_v as EstateLot
		if not lot.unlocked:
			continue
		out = lot.world_bounds if first else out.merge(lot.world_bounds)
		first = false
	return out


static func get_map_bounds() -> Rect2:
	return lot_rect(MAP_MIN).merge(lot_rect(MAP_MAX))


# ------------------------------------------------------------------------------
# Unlock
# ------------------------------------------------------------------------------

func check_requirements(lot_id: String) -> Dictionary:
	var lot := get_lot(lot_id)
	if lot == null:
		return {"ok": false, "reason": "Lote não encontrado: %s" % lot_id}
	if lot.unlocked:
		return {"ok": false, "reason": "Lote já desbloqueado."}
	for req in lot.requirements:
		match str(req.get("type", "")):
			"adjacent_unlocked":
				if not _has_unlocked_neighbor(lot.grid_coords):
					return {"ok": false, "reason": "O lote precisa tocar a propriedade já desbloqueada."}
			"min_unlocked_lots":
				var need := int(req.get("count", 0))
				if count_unlocked() < need:
					return {"ok": false, "reason": "Exige %d lotes desbloqueados." % need}
			_:
				return {"ok": false, "reason": "Requisito desconhecido: %s" % str(req.get("type", ""))}
	var block_reason := get_block_reason(lot)
	if not block_reason.is_empty():
		return {"ok": false, "reason": block_reason, "blocked": true}
	return {"ok": true, "reason": ""}


func unlock(lot_id: String) -> Dictionary:
	var check := check_requirements(lot_id)
	if not bool(check.get("ok", false)):
		return check
	var lot := get_lot(lot_id)
	lot.unlocked = true
	lot.unlocked_at = int(Time.get_unix_time_from_system())
	_rebuild_connections()
	lot_unlocked.emit(lot.id)
	return {"ok": true, "lot_id": lot.id, "connections": lot.connections.duplicate()}


func _rebuild_connections() -> void:
	for lot_v in lots.values():
		(lot_v as EstateLot).connections.clear()
	for lot_v in lots.values():
		var lot := lot_v as EstateLot
		if not lot.unlocked:
			continue
		for d in [Vector2i(1, 0), Vector2i(0, 1)]:
			var other := get_lot_by_coords(lot.grid_coords + d)
			if other != null and other.unlocked:
				lot.add_connection(other.id)
				other.add_connection(lot.id)


# ------------------------------------------------------------------------------
# Boundary of the usable area
# ------------------------------------------------------------------------------

## Edges where an unlocked lot meets a non-unlocked lot (or the map edge).
## Each entry: {"a": Vector2, "b": Vector2, "outward": Vector2, "neighbor_id": String,
## "neighbor_state": int (-1 = outside the map)}
func get_boundary_edges() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	var dirs := [
		{"d": Vector2i(0, -1), "a": Vector2(0, 0), "b": Vector2(1, 0)},
		{"d": Vector2i(0, 1), "a": Vector2(0, 1), "b": Vector2(1, 1)},
		{"d": Vector2i(-1, 0), "a": Vector2(0, 0), "b": Vector2(0, 1)},
		{"d": Vector2i(1, 0), "a": Vector2(1, 0), "b": Vector2(1, 1)},
	]
	var ids := lots.keys()
	ids.sort()
	for id in ids:
		var lot := lots[id] as EstateLot
		if not lot.unlocked:
			continue
		var origin := lot.world_bounds.position
		for e in dirs:
			var nc: Vector2i = lot.grid_coords + (e["d"] as Vector2i)
			var nlot := get_lot_by_coords(nc)
			if nlot != null and nlot.unlocked:
				continue
			out.append({
				"a": origin + (e["a"] as Vector2) * LOT_SIZE,
				"b": origin + (e["b"] as Vector2) * LOT_SIZE,
				"outward": Vector2(e["d"] as Vector2i),
				"neighbor_id": nlot.id if nlot != null else "",
				"neighbor_state": get_state(nlot) if nlot != null else -1,
			})
	return out


# ------------------------------------------------------------------------------
# Builder hooks (static, read the active map)
# ------------------------------------------------------------------------------

static func is_rect_buildable(rect: Rect2) -> bool:
	if active == null:
		return true
	if not active.build_area.is_empty():
		return active.build_area.any(func(r: Rect2) -> bool: return r.encloses(rect))
	return active.is_rect_unlocked(rect)


static func is_point_buildable(x: float, z: float) -> bool:
	if active == null:
		return true
	if not active.build_area.is_empty():
		return active.build_area.any(func(r: Rect2) -> bool: return r.has_point(Vector2(x, z)))
	return active.is_point_unlocked(x, z)


## Somebody may stand here: where it is possible to build, and the paths of the map.
static func is_point_reachable(x: float, z: float) -> bool:
	return is_point_buildable(x, z) or (active.reachable_check.is_valid() and active.reachable_check.call(Vector2(x, z)))


# ------------------------------------------------------------------------------
# Persistence
# ------------------------------------------------------------------------------

func export_dict() -> Dictionary:
	var unlocked := {}
	var ids := lots.keys()
	ids.sort()
	for id in ids:
		var lot := lots[id] as EstateLot
		if lot.unlocked and not lot.is_core:
			unlocked[lot.id] = lot.unlocked_at
	return {
		"version": SCHEMA_VERSION,
		"lot_size": LOT_SIZE,
		"grid_origin": [GRID_ORIGIN.x, GRID_ORIGIN.y],
		"unlocked": unlocked,
	}


## Restores unlocked lots. Lot definitions come from setup_default(); the save only
## records which non-core lots were bought and when, so future map growth keeps saves valid.
func import_dict(data: Dictionary) -> Dictionary:
	if int(data.get("version", 0)) != SCHEMA_VERSION:
		return {"ok": false, "error": "Versão de lotes incompatível."}
	var origin: Array = data.get("grid_origin", [GRID_ORIGIN.x, GRID_ORIGIN.y])
	if not is_equal_approx(float(data.get("lot_size", LOT_SIZE)), LOT_SIZE) \
			or not is_equal_approx(float(origin[0]), GRID_ORIGIN.x) \
			or not is_equal_approx(float(origin[1]), GRID_ORIGIN.y):
		return {"ok": false, "error": "Grade de lotes salva difere da atual."}
	var unlocked: Dictionary = data.get("unlocked", {})
	var restored: Array[String] = []
	for id in unlocked.keys():
		var lot := get_lot(str(id))
		if lot == null:
			continue
		lot.unlocked = true
		lot.unlocked_at = int(unlocked[id])
		restored.append(lot.id)
	# Ensure every current city-core lot stays unlocked when migrating older saves.
	for lot_v in lots.values():
		var l := lot_v as EstateLot
		if l.is_core:
			l.unlocked = true
	_rebuild_connections()
	return {"ok": true, "restored": restored}


func save(path: String = DEFAULT_SAVE_PATH) -> Dictionary:
	var base_dir := path.get_base_dir()
	if not base_dir.is_empty():
		DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(base_dir))
	var tmp := path + ".tmp"
	var f := FileAccess.open(tmp, FileAccess.WRITE)
	if f == null:
		return {"ok": false, "error": "Falha ao abrir '%s' (%d)." % [tmp, FileAccess.get_open_error()]}
	f.store_string(JSON.stringify(export_dict(), "\t"))
	f.close()
	var err := DirAccess.rename_absolute(ProjectSettings.globalize_path(tmp), ProjectSettings.globalize_path(path))
	if err != OK:
		return {"ok": false, "error": "Falha ao gravar '%s' (%d)." % [path, err]}
	return {"ok": true, "path": path}


func load_from(path: String = DEFAULT_SAVE_PATH) -> Dictionary:
	if not FileAccess.file_exists(path):
		return {"ok": false, "error": "missing"}
	var raw := FileAccess.get_file_as_string(path)
	var json := JSON.new()
	if json.parse(raw) != OK or not (json.data is Dictionary):
		return {"ok": false, "error": "JSON inválido em '%s'." % path}
	return import_dict(json.data as Dictionary)
