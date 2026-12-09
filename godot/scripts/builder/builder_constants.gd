class_name BuilderConstants
extends RefCounted

## Core metric constants and fixed floor definitions for the AI MANSION Builder.
## Rule: 1 Godot Unit = 1.0 meter.

const STRUCTURAL_GRID: float = 0.50
const SUB_GRID: float = 0.25

const FLOOR_0_INDEX: int = 0
const FLOOR_0_ELEVATION: float = 0.00
const FLOOR_0_CEILING_HEIGHT: float = 4.20
const INTERMEDIATE_SLAB_THICKNESS: float = 0.30

const FLOOR_1_INDEX: int = 1
const FLOOR_1_ELEVATION: float = 4.50
const FLOOR_1_CEILING_HEIGHT: float = 3.60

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
}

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

static func get_floor_elevation(floor_index: int) -> float:
	return FLOOR_1_ELEVATION if floor_index == FLOOR_1_INDEX else FLOOR_0_ELEVATION

static func get_floor_ceiling_height(floor_index: int) -> float:
	return FLOOR_1_CEILING_HEIGHT if floor_index == FLOOR_1_INDEX else FLOOR_0_CEILING_HEIGHT

static func snap_scalar(value: float, step: float = STRUCTURAL_GRID) -> float:
	return roundf(value / step) * step

static func snap_vec3_to_grid(pos: Vector3, floor_index: int, step: float = STRUCTURAL_GRID) -> Vector3:
	return Vector3(
		snap_scalar(pos.x, step),
		get_floor_elevation(floor_index),
		snap_scalar(pos.z, step)
	)
