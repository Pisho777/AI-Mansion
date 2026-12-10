class_name EstateLot
extends TerrainRegion

## One unlockable lot of the main AI MANSION map (GODOT-LOTS-A).
## Reuses TerrainRegion (id, grid_coords, world_bounds, unlocked, environment_type,
## connections, buildable_areas, occupied_structure_ids) and adds what the main
## world needs: availability, unlock requirements, optional cost and terrain data.
##
## A lot is an XZ column: it is valid for every vertical level (underground,
## ground, foundation, floors, roof) defined by the level contract.

enum State { LOCKED, AVAILABLE, UNLOCKED }

## "core" lots belong to the original estate and start unlocked.
var is_core: bool = false
## Cost in store credits. Informational until the backend wallet exposes a lot purchase
## (see docs/Planejamento/Contrato-Espacial-Lotes.md). 0 = free.
var cost_credits: int = 0
## Extensible requirement list. Supported today:
##   {"type": "adjacent_unlocked"}            -> touches an unlocked lot (always enforced)
##   {"type": "min_unlocked_lots", "count": N} -> at least N lots unlocked in total
var requirements: Array[Dictionary] = []
## Terrain data of the lot surface (Solo level).
var ground_height: float = -0.06
var surface: String = "meadow"
## Unix time of the unlock (0 for core / never).
var unlocked_at: int = 0


func get_grid_key() -> Vector2i:
	return grid_coords


func to_dict() -> Dictionary:
	var d := super.to_dict()
	d["is_core"] = is_core
	d["cost_credits"] = cost_credits
	d["requirements"] = requirements.duplicate(true)
	d["ground_height"] = ground_height
	d["surface"] = surface
	d["unlocked_at"] = unlocked_at
	return d


static func make_id(coords: Vector2i) -> String:
	return "lot_%d_%d" % [coords.x, coords.y]
