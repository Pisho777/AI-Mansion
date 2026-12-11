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


## Seconds of the cross-fade when a level is shown or hidden (VIS-AFK-02). The logical
## state (`visibility_state`, `is_shown()`) changes at once; only the picture fades.
const FADE_TIME := 0.32
## Global switch; also off in headless runs, where there is nothing to look at and the
## test suites expect the node visibility to follow the state immediately.
static var fade_enabled: bool = true

var _fade_tween: Tween = null
var _fade_targets: Array[GeometryInstance3D] = []


## Logical visibility decided by SmartWallSystem (true while fading in, false while
## fading out).
func is_shown() -> bool:
	return visibility_state == "visible"


func is_fading() -> bool:
	return _fade_tween != null and _fade_tween.is_valid() and _fade_tween.is_running()


func set_level_visible(show: bool) -> void:
	var next := "visible" if show else "hidden"
	if next == visibility_state and visible == show and not is_fading():
		return
	if next == visibility_state and is_fading():
		return
	visibility_state = next
	_stop_fade()
	if not _can_fade():
		visible = show
		return
	_fade_targets = _collect_geometry()
	if show:
		_set_fade(1.0)
		visible = true
		_fade_tween = create_tween()
		_fade_tween.set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT)
		_fade_tween.tween_method(_set_fade, 1.0, 0.0, FADE_TIME)
		_fade_tween.finished.connect(_end_fade)
	else:
		_set_fade(0.0)
		_fade_tween = create_tween()
		_fade_tween.set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN)
		_fade_tween.tween_method(_set_fade, 0.0, 1.0, FADE_TIME)
		_fade_tween.finished.connect(_end_fade)


func _can_fade() -> bool:
	return fade_enabled and is_inside_tree() and DisplayServer.get_name() != "headless"


func _collect_geometry() -> Array[GeometryInstance3D]:
	var out: Array[GeometryInstance3D] = []
	var stack: Array[Node] = [self]
	while not stack.is_empty():
		var n: Node = stack.pop_back()
		if n is GeometryInstance3D:
			out.append(n as GeometryInstance3D)
		stack.append_array(n.get_children())
	return out


func _set_fade(amount: float) -> void:
	for g in _fade_targets:
		if is_instance_valid(g):
			g.transparency = amount


## Back to fully opaque geometry (transparency 0 keeps the opaque render path) and
## the final node visibility for the logical state.
func _end_fade() -> void:
	_set_fade(0.0)
	_fade_targets.clear()
	_fade_tween = null
	visible = is_shown()


func _stop_fade() -> void:
	if _fade_tween != null and _fade_tween.is_valid():
		_fade_tween.kill()
	_fade_tween = null
	_set_fade(0.0)
	_fade_targets.clear()
