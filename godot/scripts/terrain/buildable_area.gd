class_name BuildableArea
extends RefCounted

## Logical representation of a preparable/buildable lot inside a TerrainRegion.
## Independent of visual meshes and collision shapes.

var id: String = ""
var region_id: String = ""
var label: String = ""
var bounds: Rect2 = Rect2()
var is_prepared: bool = false
var reference_height: float = 0.0
var original_max_delta: float = 0.0
var compatible_with_building: bool = true
var obstacles: Array[String] = []


func _init(
	p_id: String = "",
	p_region_id: String = "",
	p_label: String = "",
	p_bounds: Rect2 = Rect2()
) -> void:
	id = p_id
	region_id = p_region_id
	label = p_label
	bounds = p_bounds


func contains_rect(rect: Rect2, tolerance: float = 0.01) -> bool:
	return (
		rect.position.x >= bounds.position.x - tolerance
		and rect.position.y >= bounds.position.y - tolerance
		and rect.end.x <= bounds.end.x + tolerance
		and rect.end.y <= bounds.end.y + tolerance
	)


func to_dict() -> Dictionary:
	return {
		"id": id,
		"region_id": region_id,
		"label": label,
		"bounds": [bounds.position.x, bounds.position.y, bounds.size.x, bounds.size.y],
		"is_prepared": is_prepared,
		"reference_height": reference_height,
		"original_max_delta": original_max_delta,
		"compatible_with_building": compatible_with_building,
		"obstacles": obstacles.duplicate(),
	}


static func from_dict(data: Dictionary) -> BuildableArea:
	var b_arr: Array = data.get("bounds", [0.0, 0.0, 4.0, 4.0])
	var rect := Rect2(
		float(b_arr[0]),
		float(b_arr[1]),
		float(b_arr[2]),
		float(b_arr[3])
	)
	var area := BuildableArea.new(
		str(data.get("id", "")),
		str(data.get("region_id", "")),
		str(data.get("label", "")),
		rect
	)
	area.is_prepared = bool(data.get("is_prepared", false))
	area.reference_height = float(data.get("reference_height", 0.0))
	area.original_max_delta = float(data.get("original_max_delta", 0.0))
	area.compatible_with_building = bool(data.get("compatible_with_building", true))
	var obs_raw: Array = data.get("obstacles", [])
	for o in obs_raw:
		area.obstacles.append(str(o))
	return area
