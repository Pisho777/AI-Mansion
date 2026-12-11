class_name TerrainConstants
extends RefCounted

## Core metric constants for the AI MANSION expandable terrain system.
## Rule: 1 Godot Unit = 1.0 meter.

const STRUCTURAL_GRID: float = 0.50
const VERTEX_SPACING: float = 0.50
const CHUNK_SIZE_METERS: float = 8.0
const CHUNK_RESOLUTION: int = 16  # 16x16 cells = 17x17 vertices at 0.5m spacing
const REGION_SIZE_METERS: float = 16.0  # 2x2 chunks per region
const LEVEL_BLEND_MARGIN: float = 1.50  # Smooth cosine skirt outside prepared area
const FOUNDATION_CLEARANCE: float = 0.45
const FOUNDATION_MIN_PILLAR_DEPTH: float = 0.80

static func snap_to_grid(val: float, step: float = STRUCTURAL_GRID) -> float:
	return snappedf(val, step)

static func snap_vec2(pos: Vector2, step: float = STRUCTURAL_GRID) -> Vector2:
	return Vector2(snappedf(pos.x, step), snappedf(pos.y, step))
