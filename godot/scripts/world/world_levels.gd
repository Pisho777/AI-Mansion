class_name WorldLevels
extends RefCounted

## Official spatial contract for AI MANSION (see docs/Planejamento/Contrato-Espacial-Niveis.md).
##
## - 1 Godot unit = 1 m, +Y up, north = -Z, garden/south = +Z, east = +X.
## - Origin (0,0,0) = Grand Hall axis at the Solo (ground) elevation.
## - Vertical hierarchy: basement_n < ground < foundation < floor_1 < floor_2 < ... < roof.
## - Storeys use one formula for any index (negative = basement): there is no 2-floor limit.
## - The builder's floor_index IS the storey index (0 = first floor, 1 = second...).

const GROUND_ELEVATION: float = 0.0
const FOUNDATION_HEIGHT: float = 0.50
const STOREY_HEIGHT: float = 4.00
const SLAB_THICKNESS: float = 0.30
const CLEAR_HEIGHT: float = STOREY_HEIGHT - SLAB_THICKNESS # 3.70 m wall height per storey
const STRUCTURAL_GRID: float = 0.50

## Feet clearance used when deciding which storey a body stands on.
const LEVEL_PROBE_CLEARANCE: float = 0.35
## Hysteresis band around a storey boundary to avoid visibility flicker on stairs.
const LEVEL_HYSTERESIS: float = 0.25

const LEVEL_GROUND := "ground"
const LEVEL_FOUNDATION := "foundation"
const LEVEL_ROOF := "roof"

## Kinds, ordered from bottom to top (used for sorting and documentation).
enum Kind { BASEMENT, GROUND, FOUNDATION, STOREY, ROOF }

## Footprints of buildings that stand on a foundation (Rect2 in XZ: x, z, w, d).
## The Mansion and Office HQ stand here; future city buildings register at runtime.
static var _building_footprints: Array[Rect2] = _initial_footprints()


static func _initial_footprints() -> Array[Rect2]:
	var out: Array[Rect2] = MansionPlan.FOOTPRINTS.duplicate()
	out.append(OfficeHQPlan.FOOTPRINT)
	return out


static func storey_elevation(storey: int) -> float:
	return GROUND_ELEVATION + FOUNDATION_HEIGHT + STOREY_HEIGHT * float(storey)


static func storey_ceiling(storey: int) -> float:
	return storey_elevation(storey) + CLEAR_HEIGHT


static func storey_level_id(storey: int) -> String:
	if storey < 0:
		return "basement_%d" % (-storey)
	return "floor_%d" % (storey + 1)


static func storey_display_name(storey: int) -> String:
	if storey < 0:
		return "Subterrâneo" if storey == -1 else "Subterrâneo %d" % (-storey)
	match storey:
		0:
			return "Primeiro andar"
		1:
			return "Segundo andar"
		_:
			return "%dº andar" % (storey + 1)


static func level_display_name(level_id: String) -> String:
	match level_id:
		LEVEL_GROUND:
			return "Solo"
		LEVEL_FOUNDATION:
			return "Fundação"
		LEVEL_ROOF:
			return "Telhado"
	var s := storey_from_level_id(level_id)
	return storey_display_name(s)


## Returns the storey of a level id ("floor_2" -> 1, "basement_1" -> -1).
## Non-storey levels return a sentinel: ground -> -1000, foundation -> -999, roof -> 1000.
static func storey_from_level_id(level_id: String) -> int:
	if level_id.begins_with("floor_"):
		return int(level_id.trim_prefix("floor_")) - 1
	if level_id.begins_with("basement_"):
		return -int(level_id.trim_prefix("basement_"))
	match level_id:
		LEVEL_GROUND:
			return -1000
		LEVEL_FOUNDATION:
			return -999
		LEVEL_ROOF:
			return 1000
	return -1000


## A body (or camera focus) inside a footprint only counts as being in the basement
## once it is this far below the first-floor surface. Between the Solo and the
## foundation (doorways, porch edges, a free-camera pivot left at garden height) the
## storey is the first floor, never the basement (fix VIS-LVL-01).
const BASEMENT_ENTRY_DEPTH: float = 1.2


## Raw storey for a height inside a building, without hysteresis.
static func storey_for_height(y: float) -> int:
	var s := int(floor((y - storey_elevation(0) + LEVEL_PROBE_CLEARANCE) / STOREY_HEIGHT))
	if s == -1 and y >= storey_elevation(0) - BASEMENT_ENTRY_DEPTH:
		return 0
	return s


## Height that separates `upper` from the storey below it.
static func storey_boundary(upper: int) -> float:
	if upper == 0:
		return storey_elevation(0) - BASEMENT_ENTRY_DEPTH
	return storey_elevation(upper) - LEVEL_PROBE_CLEARANCE


## Storey for a height with hysteresis: keeps `previous` while the body is within
## LEVEL_HYSTERESIS of the boundary that separates it from the candidate storey.
static func storey_for_height_stable(y: float, previous: int) -> int:
	var candidate := storey_for_height(y)
	if candidate == previous:
		return candidate
	if absi(candidate - previous) > 1:
		return candidate
	var boundary := storey_boundary(maxi(candidate, previous))
	if absf(y - boundary) < LEVEL_HYSTERESIS:
		return previous
	return candidate


static func register_building_footprint(rect: Rect2) -> void:
	for r in _building_footprints:
		if r.is_equal_approx(rect):
			return
	_building_footprints.append(rect)


static func get_building_footprints() -> Array[Rect2]:
	return _building_footprints.duplicate()


static func is_inside_building(pos: Vector3, margin: float = 0.0) -> bool:
	var p := Vector2(pos.x, pos.z)
	for r in _building_footprints:
		if r.grow(margin).has_point(p):
			return true
	return false


## Level id for a world position. Inside a building footprint the storey comes from
## the height (with hysteresis when `previous_storey` is given); outside it is "ground".
static func level_for_position(pos: Vector3, previous_storey: int = -1000) -> String:
	if not is_inside_building(pos):
		return LEVEL_GROUND
	var s := storey_for_height(pos.y) if previous_storey <= -1000 else storey_for_height_stable(pos.y, previous_storey)
	return storey_level_id(s)


## Storey used by the camera/visibility for a position. Ground (outside) returns
## GROUND_STOREY so callers can treat "outside" explicitly.
const GROUND_STOREY: int = -1000

static func storey_for_position(pos: Vector3, previous_storey: int = GROUND_STOREY) -> int:
	if not is_inside_building(pos):
		return GROUND_STOREY
	if previous_storey == GROUND_STOREY:
		return storey_for_height(pos.y)
	return storey_for_height_stable(pos.y, previous_storey)


## Elevation the builder places things at for `storey` at XZ position `pos`.
## Storey 0 rests on the foundation inside a building and on the Solo outside it.
static func build_elevation(storey: int, pos: Vector3) -> float:
	if storey == 0 and not is_inside_building(pos, -0.05):
		return GROUND_ELEVATION
	return storey_elevation(storey)


## Height a body should stand at when spawned at `pos` on the given storey
## (used to repair positions saved before the foundation existed).
static func walkable_height_at(pos: Vector3, storey: int = 0) -> float:
	return build_elevation(storey, pos)


static func snap_xz(pos: Vector3, step: float = STRUCTURAL_GRID) -> Vector3:
	return Vector3(snappedf(pos.x, step), pos.y, snappedf(pos.z, step))


## Repairs positions saved before the foundation existed (first floor used to be at
## Y = 0.0): a body inside a building footprint below the first-floor surface is
## lifted onto it. Positions outside buildings, in the basement or upstairs are kept.
static func repair_legacy_height(pos: Vector3) -> Vector3:
	if is_inside_building(pos) and pos.y > -0.5 and pos.y < storey_elevation(0) - 0.05:
		return Vector3(pos.x, storey_elevation(0) + 0.02, pos.z)
	return pos
