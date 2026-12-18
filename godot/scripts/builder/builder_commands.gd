class_name BuilderCommandStack
extends RefCounted

## Reversible command stack for the AI MANSION Builder.
## Operates on an untyped `world: Node` via `world.call(...)` to avoid circular
## class_name dependencies on BuilderWorld.

signal stack_changed(can_undo: bool, can_redo: bool)

var _undo_stack: Array[BuilderCommand] = []
var _redo_stack: Array[BuilderCommand] = []


func execute_command(cmd: BuilderCommand, world: Node) -> bool:
	if cmd == null or world == null:
		return false
	if not cmd.execute(world):
		return false
	_undo_stack.append(cmd)
	_redo_stack.clear()
	stack_changed.emit(can_undo(), can_redo())
	return true


func undo(world: Node) -> bool:
	if _undo_stack.is_empty() or world == null:
		return false
	var cmd: BuilderCommand = _undo_stack.back()
	if not cmd.undo(world):
		return false
	_undo_stack.pop_back()
	_redo_stack.append(cmd)
	stack_changed.emit(can_undo(), can_redo())
	return true


func redo(world: Node) -> bool:
	if _redo_stack.is_empty() or world == null:
		return false
	var cmd: BuilderCommand = _redo_stack.back()
	if not cmd.execute(world):
		return false
	_redo_stack.pop_back()
	_undo_stack.append(cmd)
	stack_changed.emit(can_undo(), can_redo())
	return true


func can_undo() -> bool:
	return not _undo_stack.is_empty()


func can_redo() -> bool:
	return not _redo_stack.is_empty()


func clear() -> void:
	_undo_stack.clear()
	_redo_stack.clear()
	stack_changed.emit(false, false)


func get_undo_count() -> int:
	return _undo_stack.size()


func get_redo_count() -> int:
	return _redo_stack.size()


class BuilderCommand extends RefCounted:
	static func _to_vec3(value: Variant) -> Vector3:
		if value is Vector3:
			return value
		if value is Array:
			var arr: Array = value as Array
			if arr.size() >= 3:
				return Vector3(float(arr[0]), float(arr[1]), float(arr[2]))
		if value is Dictionary:
			var dict: Dictionary = value as Dictionary
			return Vector3(float(dict.get("x", 0.0)), float(dict.get("y", 0.0)), float(dict.get("z", 0.0)))
		return Vector3.ZERO

	func execute(_world: Node) -> bool:
		return false

	func undo(_world: Node) -> bool:
		return false

	func get_label() -> String:
		return "Builder Command"


class AddWallCommand extends BuilderCommand:
	var wall_id: String
	var floor_idx: int
	var start_pt: Vector3
	var end_pt: Vector3
	var thickness: float

	func _init(
		p_floor_idx: int,
		p_start_pt: Vector3,
		p_end_pt: Vector3,
		p_thickness: float = 0.26,
		p_wall_id: String = ""
	) -> void:
		wall_id = p_wall_id
		floor_idx = p_floor_idx
		start_pt = p_start_pt
		end_pt = p_end_pt
		thickness = p_thickness

	func execute(world: Node) -> bool:
		var created_id: String = str(world.call("create_wall_data", wall_id, floor_idx, start_pt, end_pt, thickness))
		if created_id.is_empty():
			return false
		wall_id = created_id
		return true

	func undo(world: Node) -> bool:
		if wall_id.is_empty():
			return false
		var removed: Variant = world.call("remove_wall_by_id", wall_id)
		return removed is Dictionary and not (removed as Dictionary).is_empty()

	func get_label() -> String:
		return "Add Wall"


class RemoveWallCommand extends BuilderCommand:
	var wall_id: String
	var _saved_wall_data: Dictionary = {}
	var _saved_openings: Array = []

	func _init(p_wall_id: String) -> void:
		wall_id = p_wall_id

	func execute(world: Node) -> bool:
		if wall_id.is_empty():
			return false
		var pre_snapshot: Dictionary = {}
		if world.has_method("get_wall_data"):
			var snap: Variant = world.call("get_wall_data", wall_id)
			if snap is Dictionary:
				pre_snapshot = (snap as Dictionary).duplicate(true)

		var removed: Variant = world.call("remove_wall_by_id", wall_id)
		if not (removed is Dictionary) or (removed as Dictionary).is_empty():
			return false

		_saved_wall_data = (removed as Dictionary).duplicate(true)
		var openings_val: Variant = _saved_wall_data.get("openings", pre_snapshot.get("openings", []))
		if openings_val is Array:
			_saved_openings = (openings_val as Array).duplicate(true)
		else:
			_saved_openings = []
		return true

	func undo(world: Node) -> bool:
		if _saved_wall_data.is_empty():
			return false
		var restore_id: String = str(_saved_wall_data.get("id", wall_id))
		var floor_idx: int = int(_saved_wall_data.get("floor_idx", _saved_wall_data.get("floor", 0)))
		var start_pt: Vector3 = _to_vec3(
			_saved_wall_data.get("start_pt", _saved_wall_data.get("start", Vector3.ZERO))
		)
		var end_pt: Vector3 = _to_vec3(
			_saved_wall_data.get("end_pt", _saved_wall_data.get("end", Vector3.ZERO))
		)
		var thickness: float = float(_saved_wall_data.get("thickness", 0.26))

		var restored_id: String = str(world.call("create_wall_data", restore_id, floor_idx, start_pt, end_pt, thickness))
		if restored_id.is_empty():
			return false
		wall_id = restored_id

		for opening in _saved_openings:
			if opening is Dictionary:
				world.call("add_opening_to_wall", wall_id, (opening as Dictionary).duplicate(true))
		return true

	func get_label() -> String:
		return "Remove Wall"


class AddOpeningCommand extends BuilderCommand:
	var wall_id: String
	var opening_data: Dictionary
	var opening_id: String

	func _init(p_wall_id: String, p_opening_data: Dictionary) -> void:
		wall_id = p_wall_id
		opening_data = p_opening_data.duplicate(true)
		opening_id = str(opening_data.get("id", ""))

	func execute(world: Node) -> bool:
		if wall_id.is_empty():
			return false
		var data_to_add: Dictionary = opening_data.duplicate(true)
		if not opening_id.is_empty():
			data_to_add["id"] = opening_id
		var created_id: String = str(world.call("add_opening_to_wall", wall_id, data_to_add))
		if created_id.is_empty():
			return false
		opening_id = created_id
		opening_data["id"] = created_id
		return true

	func undo(world: Node) -> bool:
		if wall_id.is_empty() or opening_id.is_empty():
			return false
		var removed: Variant = world.call("remove_opening_from_wall", wall_id, opening_id)
		return removed is Dictionary and not (removed as Dictionary).is_empty()

	func get_label() -> String:
		return "Add Opening"


class RemoveOpeningCommand extends BuilderCommand:
	var wall_id: String
	var opening_id: String
	var _saved_opening_data: Dictionary = {}

	func _init(p_wall_id: String, p_opening_id: String) -> void:
		wall_id = p_wall_id
		opening_id = p_opening_id

	func execute(world: Node) -> bool:
		if wall_id.is_empty() or opening_id.is_empty():
			return false
		var removed: Variant = world.call("remove_opening_from_wall", wall_id, opening_id)
		if not (removed is Dictionary) or (removed as Dictionary).is_empty():
			return false
		_saved_opening_data = (removed as Dictionary).duplicate(true)
		return true

	func undo(world: Node) -> bool:
		if wall_id.is_empty() or _saved_opening_data.is_empty():
			return false
		var data_to_restore: Dictionary = _saved_opening_data.duplicate(true)
		if not opening_id.is_empty() and not data_to_restore.has("id"):
			data_to_restore["id"] = opening_id
		var restored_id: String = str(world.call("add_opening_to_wall", wall_id, data_to_restore))
		if restored_id.is_empty():
			return false
		opening_id = restored_id
		return true

	func get_label() -> String:
		return "Remove Opening"


class AddStairCommand extends BuilderCommand:
	var stair_data: Dictionary
	var stair_id: String

	func _init(p_stair_data: Dictionary) -> void:
		stair_data = p_stair_data.duplicate(true)
		stair_id = str(stair_data.get("id", ""))

	func execute(world: Node) -> bool:
		var data_to_add: Dictionary = stair_data.duplicate(true)
		if not stair_id.is_empty():
			data_to_add["id"] = stair_id
		var created_id: String = str(world.call("create_stair_data", data_to_add))
		if created_id.is_empty():
			return false
		stair_id = created_id
		stair_data["id"] = created_id
		return true

	func undo(world: Node) -> bool:
		if stair_id.is_empty():
			return false
		var removed: Variant = world.call("remove_stair_by_id", stair_id)
		return removed is Dictionary and not (removed as Dictionary).is_empty()

	func get_label() -> String:
		return "Add Stair"


class RemoveStairCommand extends BuilderCommand:
	var stair_id: String
	var _saved_stair_data: Dictionary = {}

	func _init(p_stair_id: String) -> void:
		stair_id = p_stair_id

	func execute(world: Node) -> bool:
		if stair_id.is_empty():
			return false
		var removed: Variant = world.call("remove_stair_by_id", stair_id)
		if not (removed is Dictionary) or (removed as Dictionary).is_empty():
			return false
		_saved_stair_data = (removed as Dictionary).duplicate(true)
		return true

	func undo(world: Node) -> bool:
		if _saved_stair_data.is_empty():
			return false
		var data_to_restore: Dictionary = _saved_stair_data.duplicate(true)
		if not stair_id.is_empty() and not data_to_restore.has("id"):
			data_to_restore["id"] = stair_id
		var restored_id: String = str(world.call("create_stair_data", data_to_restore))
		if restored_id.is_empty():
			return false
		stair_id = restored_id
		return true

	func get_label() -> String:
		return "Remove Stair"


class PlaceObjectCommand extends BuilderCommand:
	var object_data: Dictionary
	var object_id: String

	func _init(p_object_data: Dictionary) -> void:
		object_data = p_object_data.duplicate(true)
		object_id = str(object_data.get("id", ""))

	func execute(world: Node) -> bool:
		var data_to_add: Dictionary = object_data.duplicate(true)
		if not object_id.is_empty():
			data_to_add["id"] = object_id
		var created_id: String = str(world.call("place_object_data", data_to_add))
		if created_id.is_empty():
			return false
		object_id = created_id
		object_data["id"] = created_id
		return true

	func undo(world: Node) -> bool:
		if object_id.is_empty():
			return false
		var removed: Variant = world.call("remove_object_by_id", object_id)
		return removed is Dictionary and not (removed as Dictionary).is_empty()

	func get_label() -> String:
		return "Place Object"


class MoveRotateObjectCommand extends BuilderCommand:
	var object_id: String
	var old_pos: Vector3
	var old_rot_deg: float
	var old_parent_id: String
	var old_connections: Array
	var new_pos: Vector3
	var new_rot_deg: float
	var new_parent_id: String
	var new_connections: Array

	func _init(
		p_object_id: String,
		p_old_pos: Vector3,
		p_old_rot_deg: float,
		p_new_pos: Vector3,
		p_new_rot_deg: float,
		p_old_parent_id: String = "",
		p_new_parent_id: String = "",
		p_old_connections: Array = [],
		p_new_connections: Array = []
	) -> void:
		object_id = p_object_id
		old_pos = p_old_pos
		old_rot_deg = p_old_rot_deg
		new_pos = p_new_pos
		new_rot_deg = p_new_rot_deg
		old_parent_id = p_old_parent_id
		new_parent_id = p_new_parent_id
		old_connections = p_old_connections.duplicate(true)
		new_connections = p_new_connections.duplicate(true)

	func execute(world: Node) -> bool:
		if object_id.is_empty():
			return false
		world.call("update_object_transform", object_id, new_pos, new_rot_deg, new_parent_id, new_connections.duplicate(true))
		return true

	func undo(world: Node) -> bool:
		if object_id.is_empty():
			return false
		world.call("update_object_transform", object_id, old_pos, old_rot_deg, old_parent_id, old_connections.duplicate(true))
		return true

	func get_label() -> String:
		return "Move/Rotate Object"


class RemoveObjectCommand extends BuilderCommand:
	var object_id: String
	var _saved_object_data: Dictionary = {}

	func _init(p_object_id: String) -> void:
		object_id = p_object_id

	func execute(world: Node) -> bool:
		if object_id.is_empty():
			return false
		var removed: Variant = world.call("remove_object_by_id", object_id)
		if not (removed is Dictionary) or (removed as Dictionary).is_empty():
			return false
		_saved_object_data = (removed as Dictionary).duplicate(true)
		return true

	func undo(world: Node) -> bool:
		if _saved_object_data.is_empty():
			return false
		var data_to_restore: Dictionary = _saved_object_data.duplicate(true)
		if not object_id.is_empty() and not data_to_restore.has("id"):
			data_to_restore["id"] = object_id
		var restored_id: String = str(world.call("place_object_data", data_to_restore))
		if restored_id.is_empty():
			return false
		object_id = restored_id
		return true

	func get_label() -> String:
		return "Remove Object"


class ToggleVoidZoneCommand extends BuilderCommand:
	var zone_id: String
	var rect_xz: Rect2
	var new_enabled: bool
	var old_enabled: bool

	func _init(
		p_zone_id: String,
		p_rect_xz: Rect2,
		p_new_enabled: bool,
		p_old_enabled: bool = false
	) -> void:
		zone_id = p_zone_id
		rect_xz = p_rect_xz
		new_enabled = p_new_enabled
		old_enabled = p_old_enabled

	func execute(world: Node) -> bool:
		if zone_id.is_empty():
			return false
		world.call("set_void_zone", zone_id, rect_xz, new_enabled)
		return true

	func undo(world: Node) -> bool:
		if zone_id.is_empty():
			return false
		world.call("set_void_zone", zone_id, rect_xz, old_enabled)
		return true

	func get_label() -> String:
		return "Toggle Void Zone"


class PlaceSurfaceTileCommand extends BuilderCommand:
	var family_id: String
	var floor_idx: int
	var cell: Vector2i
	var rotation_deg: float
	var tile_id: String = ""

	func _init(p_family_id: String, p_floor: int, p_cell: Vector2i, p_rot: float = 0.0) -> void:
		family_id = p_family_id
		floor_idx = p_floor
		cell = p_cell
		rotation_deg = p_rot

	func execute(world: Node) -> bool:
		var tid: String = str(world.call("place_surface_tile", family_id, floor_idx, cell, rotation_deg, tile_id))
		if tid.is_empty():
			return false
		tile_id = tid
		return true

	func undo(world: Node) -> bool:
		if tile_id.is_empty():
			return false
		var rem: Variant = world.call("remove_surface_tile_by_id", tile_id)
		return rem is Dictionary and not (rem as Dictionary).is_empty()

	func get_label() -> String:
		return "Place Surface Tile"


class RemoveSurfaceTileCommand extends BuilderCommand:
	var tile_id: String
	var _saved: Dictionary = {}

	func _init(p_tile_id: String) -> void:
		tile_id = p_tile_id

	func execute(world: Node) -> bool:
		var rem: Variant = world.call("remove_surface_tile_by_id", tile_id)
		if rem is Dictionary and not (rem as Dictionary).is_empty():
			_saved = (rem as Dictionary).duplicate(true)
			return true
		return false

	func undo(world: Node) -> bool:
		if _saved.is_empty():
			return false
		var tid: String = str(world.call(
			"place_surface_tile",
			str(_saved.get("family_id", "")),
			int(_saved.get("floor", 0)),
			_saved.get("cell", Vector2i.ZERO),
			float(_saved.get("rotation_deg", 0.0)),
			tile_id
		))
		return not tid.is_empty()

	func get_label() -> String:
		return "Remove Surface Tile"



## Any pool edit (create, reshape, depth, stairs, remove): the full pool data before
## and after. Empty data means "no pool" (ENV-POOL).
class SetPoolCommand extends BuilderCommand:
	var pool_id: String
	var before: Dictionary
	var after: Dictionary
	var label: String

	func _init(p_pool_id: String, p_before: Dictionary, p_after: Dictionary, p_label: String = "Pool") -> void:
		pool_id = p_pool_id
		before = p_before.duplicate(true)
		after = p_after.duplicate(true)
		label = p_label

	func execute(world: Node) -> bool:
		if pool_id.is_empty():
			return false
		world.call("set_pool_data", pool_id, after)
		return true

	func undo(world: Node) -> bool:
		if pool_id.is_empty():
			return false
		world.call("set_pool_data", pool_id, before)
		return true

	func get_label() -> String:
		return label
