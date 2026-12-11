@tool
class_name SurfaceFamilyConfig
extends Resource

## Native Godot Resource defining a modular surface/floor family.
## Decouples logical configuration from visual .glb models and .tres materials
## so artists can swap textures/models in Blender or Godot without editing scripts.

const ALL_VARIANTS: Array[String] = [
	"center",
	"edge_straight",
	"corner_outer",
	"corner_inner",
	"edge_diagonal",
	"end_cap",
	"transition",
]

@export var id: String = ""
@export var display_name: String = ""
@export var category: String = "exterior" # "exterior" | "interior" | "path"
@export var tile_size_meters: Vector2 = Vector2(1.0, 1.0)
@export var layer_index: int = 0
@export var rotatable_90: bool = true
@export var compatible_families: PackedStringArray = PackedStringArray()
@export var allowed_floors: PackedInt32Array = PackedInt32Array([0, 1])

@export_group("Visual Resources (Editable External Assets)")
@export var material_resource: Material = null
## Maps variant key ("center", "edge_straight", "corner_outer", "corner_inner",
## "edge_diagonal", "end_cap", "transition") -> PackedScene or res:// path.
@export var variant_scenes: Dictionary = {}

func get_grid_span(grid_step: float = 0.50) -> Vector2i:
	return Vector2i(
		maxi(1, int(round(tile_size_meters.x / grid_step))),
		maxi(1, int(round(tile_size_meters.y / grid_step)))
	)

func supports_floor(floor_idx: int) -> bool:
	if allowed_floors.is_empty():
		return true
	return floor_idx in allowed_floors

func is_compatible_with(other_family_id: String) -> bool:
	if other_family_id == id:
		return true
	return other_family_id in compatible_families

func get_variant_scene(variant_key: String) -> PackedScene:
	var val: Variant = variant_scenes.get(variant_key, null)
	if val is PackedScene:
		return val as PackedScene
	if val is String and str(val) != "" and ResourceLoader.exists(str(val)):
		return load(str(val)) as PackedScene
	return null

func get_missing_variants() -> Array[String]:
	var missing: Array[String] = []
	for vk in ALL_VARIANTS:
		if get_variant_scene(vk) == null:
			missing.append(vk)
	return missing
