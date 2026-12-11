class_name TerrainRegion
extends RefCounted

## Logical rectangular progression region of the AI MANSION Property.
## Distinct from TerrainChunk (rendering/update unit).

var id: String = ""
var display_name: String = ""
var grid_coords: Vector2i = Vector2i.ZERO
var world_bounds: Rect2 = Rect2()
var unlocked: bool = false
var environment_type: String = "meadow"
var connections: Array[String] = []
var chunk_ids: Array[String] = []
var buildable_areas: Array[BuildableArea] = []
var occupied_structure_ids: Array[String] = []
var props_seed: int = 1001


func _init(
	p_id: String = "",
	p_name: String = "",
	p_coords: Vector2i = Vector2i.ZERO,
	p_bounds: Rect2 = Rect2(),
	p_unlocked: bool = false,
	p_env_type: String = "meadow",
	p_seed: int = 1001
) -> void:
	id = p_id
	display_name = p_name
	grid_coords = p_coords
	world_bounds = p_bounds
	unlocked = p_unlocked
	environment_type = p_env_type
	props_seed = p_seed


func add_connection(other_region_id: String) -> void:
	if not connections.has(other_region_id):
		connections.append(other_region_id)


func to_dict() -> Dictionary:
	var areas_arr: Array[Dictionary] = []
	for area in buildable_areas:
		areas_arr.append(area.to_dict())
	return {
		"id": id,
		"display_name": display_name,
		"grid_coords": [grid_coords.x, grid_coords.y],
		"world_bounds": [world_bounds.position.x, world_bounds.position.y, world_bounds.size.x, world_bounds.size.y],
		"unlocked": unlocked,
		"environment_type": environment_type,
		"connections": connections.duplicate(),
		"chunk_ids": chunk_ids.duplicate(),
		"buildable_areas": areas_arr,
		"occupied_structure_ids": occupied_structure_ids.duplicate(),
		"props_seed": props_seed,
	}


static func from_dict(data: Dictionary) -> TerrainRegion:
	var gc: Array = data.get("grid_coords", [0, 0])
	var wb: Array = data.get("world_bounds", [-8.0, -8.0, 16.0, 16.0])
	var region := TerrainRegion.new(
		str(data.get("id", "")),
		str(data.get("display_name", "")),
		Vector2i(int(gc[0]), int(gc[1])),
		Rect2(float(wb[0]), float(wb[1]), float(wb[2]), float(wb[3])),
		bool(data.get("unlocked", false)),
		str(data.get("environment_type", "meadow")),
		int(data.get("props_seed", 1001))
	)
	for c in data.get("connections", []):
		region.connections.append(str(c))
	for cid in data.get("chunk_ids", []):
		region.chunk_ids.append(str(cid))
	for a_dict in data.get("buildable_areas", []):
		if a_dict is Dictionary:
			region.buildable_areas.append(BuildableArea.from_dict(a_dict as Dictionary))
	for sid in data.get("occupied_structure_ids", []):
		region.occupied_structure_ids.append(str(sid))
	return region
