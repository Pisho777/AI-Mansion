class_name BuildingLevel
extends Node3D

## One structurally independent vertical level of a building (or the Solo terrain).
## Holds its own geometry, collisions, objects and limits, and exposes a visibility
## state driven by SmartWallSystem. Positioned at its floor elevation: children use
## coordinates relative to the floor (y = 0 is the walking surface).
##
## Layout:
##   BuildingLevel (Node3D at y = elevation)
##     Structure  — slabs, walls (wall pivots are registered as occluders), stairs, roofs
##     Objects    — furniture, decor, lights, interactables
##     (collision bodies live next to their meshes; hiding a level never removes them)

@export var level_id: String = "floor_1"
@export var storey: int = 0
@export var kind: int = WorldLevels.Kind.STOREY
@export var display_name: String = ""
## Rect2 footprints in XZ (x, z, w, d) that this level occupies.
var footprints: Array[Rect2] = []
## Ids of levels this level connects to through stairs, ladders or ramps.
var connections: Array[String] = []

var structure: Node3D
var objects: Node3D

var visibility_state: String = "visible" # visible | hidden


static func create(p_level_id: String, p_storey: int, p_kind: int, elevation: float) -> BuildingLevel:
	var lv := BuildingLevel.new()
	lv.level_id = p_level_id
	lv.storey = p_storey
	lv.kind = p_kind
	lv.display_name = WorldLevels.level_display_name(p_level_id)
	lv.name = "Level_" + p_level_id
	lv.position = Vector3(0.0, elevation, 0.0)
	lv.structure = Node3D.new()
	lv.structure.name = "Structure"
	lv.add_child(lv.structure)
	lv.objects = Node3D.new()
	lv.objects.name = "Objects"
	lv.add_child(lv.objects)
	lv.set_meta("level_id", p_level_id)
	lv.set_meta("storey", p_storey)
	lv.add_to_group("building_levels")
	return lv


func get_elevation() -> float:
	return position.y


func add_footprint(rect: Rect2) -> void:
	footprints.append(rect)


func contains_xz(pos: Vector3, margin: float = 0.0) -> bool:
	var p := Vector2(pos.x, pos.z)
	for r in footprints:
		if r.grow(margin).has_point(p):
			return true
	return false


func add_connection(other_level_id: String) -> void:
	if not connections.has(other_level_id):
		connections.append(other_level_id)


func set_level_visible(show: bool) -> void:
	var next := "visible" if show else "hidden"
	if next == visibility_state and visible == show:
		return
	visibility_state = next
	visible = show
