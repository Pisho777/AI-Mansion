class_name BuilderConstants
extends RefCounted

## Core metric constants for the AI MANSION Builder.
## Rule: 1 Godot Unit = 1.0 meter. Floor heights come from the WorldLevels contract
## (docs/Planejamento/Contrato-Espacial-Niveis.md): floor_index == storey.

const STRUCTURAL_GRID: float = 0.50
const SUB_GRID: float = 0.25

const FLOOR_0_INDEX: int = 0
## Storey 0 rests on the Solo (0.00) outside buildings and on the foundation (0.50)
## inside them: use get_floor_elevation_at() when a position is known.
const FLOOR_0_ELEVATION: float = 0.00
const FLOOR_0_CEILING_HEIGHT: float = 3.70
const INTERMEDIATE_SLAB_THICKNESS: float = 0.30

const FLOOR_1_INDEX: int = 1
const FLOOR_1_ELEVATION: float = 4.50
const FLOOR_1_CEILING_HEIGHT: float = 3.70

const MIN_STOREY: int = -1
const MAX_STOREY: int = 2

const DEFAULT_WALL_THICKNESS: float = 0.26

const SNAP_RADIUS: float = 0.65

enum ToolMode {
	SELECT,
	WALL,
	DOOR,
	WINDOW,
	STAIR,
	OBJECT,
	SURFACE,
	VOID_ZONE,
	REMOVE,
	POOL,
	POOL_STAIR,
}

## Pools (ENV-POOL): depth step for [+]/[-] while a pool tool is active.
const POOL_DEPTH_STEP: float = 0.1

enum FloorViewMode {
	FLOOR_0_ONLY,
	FLOOR_1_ONLY,
	OVERVIEW,
}

enum PreviewState {
	VALID,
	SNAPPED,
	INVALID_COLLISION,
	INVALID_FLOOR,
	INVALID_CONNECTION,
}

const CATALOG_CATEGORIES: Array[String] = [
	"mobiliario",
	"assentos",
	"mesas",
	"camas",
	"armarios",
	"iluminacao",
	"decoracao",
	"quadros",
	"plantas",
	"equipamentos",
	"portas",
	"janelas",
	"escadas",
	"arquitetura",
	"cerca_viva",
]

## Elevation of a storey without a position (storey 0 -> Solo, 0.00).
static func get_floor_elevation(floor_index: int) -> float:
	if floor_index == FLOOR_0_INDEX:
		return FLOOR_0_ELEVATION
	return WorldLevels.storey_elevation(floor_index)

## Elevation of a storey at an XZ position (storey 0 on a foundation -> 0.50).
static func get_floor_elevation_at(floor_index: int, pos: Vector3) -> float:
	return WorldLevels.build_elevation(floor_index, pos)

static func get_floor_ceiling_height(_floor_index: int) -> float:
	return WorldLevels.CLEAR_HEIGHT

static func snap_scalar(value: float, step: float = STRUCTURAL_GRID) -> float:
	return roundf(value / step) * step

static func snap_vec3_to_grid(pos: Vector3, floor_index: int, step: float = STRUCTURAL_GRID) -> Vector3:
	var snapped := Vector3(snap_scalar(pos.x, step), 0.0, snap_scalar(pos.z, step))
	snapped.y = get_floor_elevation_at(floor_index, snapped)
	return snapped
