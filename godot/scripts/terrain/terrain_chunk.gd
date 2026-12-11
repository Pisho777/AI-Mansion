class_name TerrainChunk
extends RefCounted

## Technical subdivision of terrain (8x8m, 16x16 cells at 0.5m vertex spacing).
## Keeps natural base_heights separate from leveled current_heights so
## original terrain data is never destructively lost.

var id: String = ""
var region_id: String = ""
var chunk_coords: Vector2i = Vector2i.ZERO
var bounds: Rect2 = Rect2()
var resolution: int = TerrainConstants.CHUNK_RESOLUTION
var vertex_count_x: int = TerrainConstants.CHUNK_RESOLUTION + 1
var base_heights: PackedFloat32Array = PackedFloat32Array()
var current_heights: PackedFloat32Array = PackedFloat32Array()
var surface_weights: PackedColorArray = PackedColorArray()  # R=grass, G=dirt, B=rock
var dirty: bool = true


func _init(
	p_id: String = "",
	p_region_id: String = "",
	p_coords: Vector2i = Vector2i.ZERO,
	p_bounds: Rect2 = Rect2()
) -> void:
	id = p_id
	region_id = p_region_id
	chunk_coords = p_coords
	bounds = p_bounds
	var total := vertex_count_x * vertex_count_x
	base_heights.resize(total)
	current_heights.resize(total)
	surface_weights.resize(total)


func vertex_index(vx: int, vz: int) -> int:
	return vz * vertex_count_x + vx


func vertex_world_xz(vx: int, vz: int) -> Vector2:
	return Vector2(
		bounds.position.x + float(vx) * TerrainConstants.VERTEX_SPACING,
		bounds.position.y + float(vz) * TerrainConstants.VERTEX_SPACING
	)


func get_height_at_local(local_x: float, local_z: float) -> float:
	var fx := clampf(local_x / TerrainConstants.VERTEX_SPACING, 0.0, float(resolution))
	var fz := clampf(local_z / TerrainConstants.VERTEX_SPACING, 0.0, float(resolution))
	var x0 := mini(int(floorf(fx)), resolution - 1)
	var z0 := mini(int(floorf(fz)), resolution - 1)
	var tx := fx - float(x0)
	var tz := fz - float(z0)

	var h00 := current_heights[vertex_index(x0, z0)]
	var h10 := current_heights[vertex_index(x0 + 1, z0)]
	var h01 := current_heights[vertex_index(x0, z0 + 1)]
	var h11 := current_heights[vertex_index(x0 + 1, z0 + 1)]

	var hx0 := lerpf(h00, h10, tx)
	var hx1 := lerpf(h01, h11, tx)
	return lerpf(hx0, hx1, tz)


func has_modified_heights(epsilon: float = 0.001) -> bool:
	for i in range(current_heights.size()):
		if absf(current_heights[i] - base_heights[i]) > epsilon:
			return true
	return false


func to_dict() -> Dictionary:
	var deltas: Dictionary = {}
	for i in range(current_heights.size()):
		if absf(current_heights[i] - base_heights[i]) > 0.0005:
			deltas[str(i)] = snappedf(current_heights[i], 0.001)
	return {
		"id": id,
		"region_id": region_id,
		"chunk_coords": [chunk_coords.x, chunk_coords.y],
		"deltas": deltas,
	}


func apply_saved_deltas(deltas: Dictionary) -> void:
	for key in deltas.keys():
		var idx := int(key)
		if idx >= 0 and idx < current_heights.size():
			current_heights[idx] = float(deltas[key])
	dirty = true
