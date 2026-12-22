class_name WorldMap
extends Node3D

## The main map in the game (WORLD-MAP-01): the land and what stands on it. Built once and
## kept while the houses are built again; `attach` joins it to the houses.

const NO_GRASS := &"no_ground_cover" # GroundCoverMask does not look for lawn in here
const NAV_LAYER := 1 << 8 # layer 9: only the navigation bake sees it, no body does
const RESCUE_EVERY := 0.5

static var active: WorldMap

var land := WorldLand.new()
var places := WorldPlaces.new()
var build_ms := 0

var _floors: ConcavePolygonShape3D
var _watch := 0.0
var _last_good := Vector3.INF


func build(mats: MansionMaterials) -> void:
	var t := Time.get_ticks_msec()
	name = "WorldMap"
	set_meta(NO_GRASS, true)
	add_child(land)
	land.build()
	add_child(places)
	places.build(land, mats)
	var up := PackedVector3Array()
	var f := places.floors
	for i in range(0, f.size(), 3):
		# Every floor faces up, whatever the order of its corners.
		var over := (f[i + 1] - f[i]).cross(f[i + 2] - f[i]).y < 0.0
		up.append_array([f[i], f[i + 1], f[i + 2]] if over else [f[i], f[i + 2], f[i + 1]])
	_floors = WorldLand.shape_of(up)
	build_ms = Time.get_ticks_msec() - t


func _enter_tree() -> void:
	active = self


func _exit_tree() -> void:
	if active == self:
		active = null


## Joins the map to newly built houses: routes over the paths and openings in the ground.
func attach(nav_region: NavigationRegion3D, lots: EstateLotWorld) -> void:
	if lots != null:
		lots.ground_rebuilt.connect(func(cutouts: Array[Rect2]) -> void:
			var holes := WorldLevels.get_building_footprints()
			holes.append_array(cutouts)
			land.set_holes(holes))
	if nav_region == null:
		return
	nav_region.navigation_mesh.geometry_collision_mask |= NAV_LAYER
	var body := StaticBody3D.new()
	body.name = "WorldPathFloors"
	body.set_meta(NO_GRASS, true)
	body.collision_layer = NAV_LAYER
	body.collision_mask = 0
	var cs := CollisionShape3D.new()
	cs.shape = _floors
	body.add_child(cs)
	nav_region.add_child(body)


## Height of the ground outside the houses.
func height(p: Vector2) -> float:
	return WorldLandMaker.YARD_Y if WorldMapLayout.in_yard(p) else land.height(p)


## Where the maids may go: yards, paths, squares, the bridge and the pavilions.
func is_reachable(p: Vector2) -> bool:
	if WorldMapLayout.in_yard(p):
		return true
	if not WorldMapLayout.is_walkable_area(p):
		return false
	return land.maker.net.inside(p) > 0.0 or WorldMapLayout.place_id(p) == "bridge" or WorldMapLayout.PIER.has_point(p) \
		or p.distance_to(WorldMapLayout.HILL) < 5.0 or p.distance_to(WorldMapLayout.KIOSK) < 4.0


## Whoever ends up under the ground or in the river goes back to the last firm step.
func watch(body: CharacterBody3D, delta: float) -> void:
	if body == null:
		return
	places.uncover(body.global_position, delta)
	_watch += delta
	if _watch < RESCUE_EVERY:
		return
	_watch = 0.0
	var at := body.global_position
	var p := Vector2(at.x, at.z)
	if WorldLevels.is_inside_building(at, 1.0) or MansionPlan.ESTATE_BOUNDS.has_point(p):
		_last_good = at if body.is_on_floor() else _last_good
		return
	var lost := not WorldMapLayout.is_walkable_area(p) or at.y < height(p) - 1.0 or (at.y < WorldLandMaker.WATER + 0.15 and land.data.grid(land.data.past, p) < 0.0)
	if not lost:
		if body.is_on_floor():
			_last_good = at
		return
	body.global_position = (_last_good if _last_good != Vector3.INF else Vector3(0.0, 0.1, 18.6)) + Vector3(0, 0.1, 0)
	body.velocity = Vector3.ZERO
